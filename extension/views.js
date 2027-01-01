/**
 * The Compete, Track and Settings views of the side panel.
 *  Compete:  a home screen (where you rank, suggested keywords) and three tools, each opened on its own with a
 *            "‹ Compete" link back: why the pages on a Google results page outrank you, keyword ideas, and a
 *            Google Business Profile audit (Maps place page or the panel beside search results).
 *  Track:    websites you follow, their score history, keyword positions, hosting and tech; "Track new site" walks
 *            through adding one step by step.
 *  Settings: SEO God Mode on Google results, reminders, updates, and your data (export/import).
 */
import { readGoogle } from "./lib/google.js";
import { auditBusiness, detectTargets, keywordIdeas, notABusiness, sameDomain, whyTheyRank } from "./lib/compete.js";
import { rateSite, siteOrigins } from "./lib/siterate.js";
import { history, saveScan } from "./lib/proof.js";
import { getSettings, overlayRegistered, gsc, keepLog, promptData, refreshGsc, runDaily, runWatch, saveSettings, siteMoves, syncOverlay } from "./lib/daily.js";
import { bindGsc, connectHtml, gscHtml } from "./lib/gsc.js";
import { monthData, monthsWith, reportFile, reportForm, reportHtml, reportPdf } from "./lib/clientreport.js";
import { movePrompt } from "./lib/growth.js";
import { DONE, hideMove, LATER, movesHtml } from "./lib/moves.js";
import { techBlock, techProfile } from "./lib/tech.js";
import { breakdown, OFF_PAGE } from "./lib/breakdown.js";
import * as T from "./lib/track.js";
import * as K from "./lib/kwcheck.js";
import { beatPrompt, bigRivals, bigRivalsHtml, studyRival } from "./lib/bigrivals.js";
import * as U from "./lib/update.js";
import { cloud } from "./lib/sync.js";
import { newCode } from "./lib/cloud.js";
import { qrSvg } from "./lib/qr.js";
import { detectBusiness, locationsOf, lookupOnGoogle, mergeBiz, runBusinessAudit } from "./lib/business.js";
import { auditHtml, auditPrompt, bindAudit, bindBizEditor, bizEditor } from "./lib/businessview.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const when = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const ago = (t) => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const ALL_SITES = ["https://*/*", "http://*/*"];
const GOOGLE = ["https://www.google.com/*", "https://google.com/*", "https://maps.google.com/*"];
const v = { sub: null, google: null, rank: null, ideas: null, biz: null, kw: "", detail: null, detected: {}, wizard: null, focus: null, bd: {} };
let ui; // helpers passed in by sidepanel.js: toast, copy, notice, download, activeTab, setMode

const status = (n) => (n == null ? "" : n >= 85 ? "s-pass" : n >= 65 ? "s-part" : "s-fail");
const posCls = (p) => (!p ? "" : p <= 3 ? "s-pass" : p <= 10 ? "s-part" : "s-fail");
const okCls = (ok) => (ok === true ? "s-pass" : ok === false ? "s-fail" : "");
const busy = (on, label) => { document.body.classList.toggle("busy", on); const b = document.querySelector("#view .run"); if (b) { b.disabled = on; if (label) b.textContent = label; } };

async function access(origins, why) {
  if (await chrome.permissions.contains({ origins })) return true;
  if (await chrome.permissions.request({ origins })) return true;
  ui.notice(esc(why));
  return false;
}

/** The business Compete works for: one you own or manage, never a competitor. */
async function mySite() {
  const list = (await T.trackedSites()).filter(T.isOwned);
  const { mySite: picked } = await chrome.storage.local.get("mySite");
  return list.find((s) => s.origin === picked) || list[0] || null;
}

const siteSelect = async () => {
  const list = (await T.trackedSites()).filter(T.isOwned), me = await mySite();
  if (!list.length) return `<div class="field"><label for="mysite">Your website</label><div class="row2"><input id="mysite" class="search" placeholder="yourbusiness.com"><button id="savesite">Save</button></div></div>`;
  return `<div class="field"><label for="mysel">Working on</label><select id="mysel" class="search">${list.map((s) => `<option value="${esc(s.origin)}" ${s.origin === me?.origin ? "selected" : ""}>${esc(s.name)}${s.role === "client" ? " (client)" : ""}</option>`).join("")}</select></div>`;
};
function bindSite(rerender) {
  const sel = $("mysel");
  if (sel) sel.onchange = async () => { await chrome.storage.local.set({ mySite: sel.value }); rerender(); };
  const save = $("savesite");
  if (save) save.onclick = async () => { const val = $("mysite").value.trim(); if (!val) return; const o = await T.trackSite(val); await chrome.storage.local.set({ mySite: o }); ui.toast("Saved and tracking"); rerender(); };
}

/** Every search recorded for a site, newest reading per search: [{q, pos, prev, t, of}] best first. */
async function rankings(origin) {
  const rows = await T.positionHistory(origin), by = new Map();
  for (const r of rows) { const cur = by.get(r.q); by.set(r.q, { q: r.q, pos: r.pos, biz: r.biz, of: r.of, t: r.t, prev: cur ? cur.pos : undefined }); }
  return [...by.values()].sort((a, b) => (a.pos ?? 999) - (b.pos ?? 999) || new Date(b.t) - new Date(a.t));
}

// ====================================================================== COMPETE
const TOOLS = { audit: ["Complete business audit", "Business Score: website, Google profile, listings, details, reviews and competitors"], rank: ["Why they rank", "Who ranks for a search, why, and what to change"], ideas: ["Keyword ideas", "How people search it and the questions to answer"], biz: ["Business profile", "Reviews, category, photos and hours on Google"] };

export async function renderCompete(helpers) {
  ui = helpers;
  const el = $("view");
  const tab = await ui.activeTab();
  const onGoogle = /^https:\/\/(www\.)?google\.[a-z.]+\/(search|maps)/.test(tab?.url || "");
  // While a business audit runs it searches Google in its own tab: stay on the audit.
  if (onGoogle && !v.auditing && (!v.google || v.google.url !== tab.url) && (await chrome.permissions.contains({ origins: GOOGLE }))) {
    try { v.google = (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readGoogle }))[0].result; } catch { v.google = null; }
    if (v.google?.kind === "serp") { T.recordPositions(v.google); v.sub = v.focus ? "result" : "rank"; }
    if (v.google?.kind === "maps") v.sub = "biz";
  }
  // Leaving Google keeps the last search, so you can still open its results (for example after clicking through to #1).
  v.stale = !onGoogle && !!v.google;
  if (!v.sub || (v.sub === "result" && !v.focus)) v.sub = "home";
  if (v.sub === "home") return renderCompeteHome(onGoogle);
  if (v.sub === "result") return renderResult();
  el.innerHTML = `<nav class="crumb"><button class="back" data-sub="home">‹ Compete</button><span>${TOOLS[v.sub][0]}</span></nav><div id="sub"></div>`;
  bindSubs(el);
  if (v.sub === "rank") await renderRank(onGoogle, tab);
  else if (v.sub === "ideas") await renderIdeas();
  else if (v.sub === "audit") await renderAudit();
  else await renderBiz(onGoogle, tab);
}
const bindSubs = (root) => root.querySelectorAll("[data-sub]").forEach((b) => (b.onclick = () => { v.sub = b.dataset.sub; if (v.sub !== "result") v.focus = null; renderCompete(ui); window.scrollTo(0, 0); }));

/** Open the full breakdown of one result (from a hover card's "See full breakdown" or a click in the results list). */
export function focusResult(url) { v.focus = url; v.sub = "result"; }

async function renderCompeteHome(onGoogle) {
  const el = $("view");
  const me = await mySite();
  const serp = v.google?.kind === "serp" ? v.google : null;
  const ranks = me ? await rankings(me.origin) : [];
  const rankRow = (r) => { const d = r.pos && r.prev ? r.prev - r.pos : null;
    return `<tr><td>${esc(r.q)}</td><td class="num ${posCls(r.pos)}">${r.pos ? "#" + r.pos : `<span class="muted">not top ${r.of || 10}</span>`}</td><td class="num ${d > 0 ? "up" : d < 0 ? "down" : ""}">${d ? (d > 0 ? "▲" : "▼") + Math.abs(d) : ""}</td><td class="muted">${ago(r.t)}</td><td><button class="linkish" data-search="${esc(r.q)}">Search</button></td></tr>`; };
  el.innerHTML = `<p class="lede">Choose a tool. Each one opens by itself; “‹ Compete” brings you back here.</p>
    ${await siteSelect()}
    <div class="tiles">${Object.entries(TOOLS).map(([id, [t, d]]) => `<button class="tile" data-sub="${id}"><b>${t}</b><small>${id === "rank" && serp ? `For “${esc(serp.query)}”, open in this tab` : d}</small></button>`).join("")}</div>
    ${me ? `<h2 class="sec">Where ${esc(me.name)} ranks <small>${ranks.length} search${ranks.length === 1 ? "" : "es"}</small></h2>
      ${ranks.length ? `<table class="mini ranks"><tr><th>Search</th><th>Now</th><th></th><th>Checked</th><th></th></tr>${ranks.slice(0, 8).map(rankRow).join("")}</table>
        ${ranks.length > 8 ? `<details class="fold"><summary>All ${ranks.length} searches</summary><table class="mini ranks">${ranks.slice(8).map(rankRow).join("")}</table></details>` : ""}`
        : `<p class="unknowns">No searches recorded yet. Search on Google (with SEO God Mode on in Settings) and each search you make records where ${esc(me.name)} ranks.</p>`}` : ""}
    ${await detectedBlock(me, "rank")}`;
  bindSubs(el); bindSite(() => renderCompete(ui)); bindDetected(me, () => v.sub === "home" && renderCompete(ui));
}

/** Keywords the site seems to target, detected from its own pages, minus the ones you already track or have searched. */
async function detectedBlock(me, mode) {
  if (!me) return `<p class="unknowns">Add your website to get keyword suggestions worked out from its pages.</p>`;
  const d = v.detected[me.origin];
  if (!d) return `<div id="detected" class="detected"><p class="lede">Reading ${esc(me.name)} to work out what it's trying to rank for…</p></div>`;
  if (!d.keywords?.length) return `<div class="detected"><p class="unknowns">Couldn't work out target keywords for ${esc(me.name)}${d.error ? ` (${esc(d.error)})` : ""}.</p></div>`;
  const have = new Set([...me.keywords, ...(await T.positionHistory(me.origin)).map((p) => p.q)].map((k) => k.toLowerCase()));
  const fresh = d.keywords.filter((k) => !have.has(k.keyword.toLowerCase()));
  const hidden = d.keywords.length - fresh.length;
  return `<div class="detected"><h2 class="sec">Suggested keywords <small>new to you</small></h2>
    ${fresh.length ? `<ul class="ideas">${fresh.map((k) => `<li><span title="${esc(k.why)}">${esc(k.keyword)}</span><span class="acts">
      ${mode === "ideas" ? `<button class="linkish" data-use="${esc(k.keyword)}">Ideas</button>` : `<button class="linkish" data-search="${esc(k.keyword)}">Search</button>`}
      <button class="linkish" data-trackkw="${esc(k.keyword)}">+ Track</button></span></li>`).join("")}</ul>` : `<p class="lede">You already track every keyword we found.</p>`}
    <p class="unknowns">From ${d.pagesRead} page${d.pagesRead === 1 ? "" : "s"} of ${esc(me.name)}: titles, headings and schema${d.places.length ? ` (${esc(d.places.join(", "))})` : ""}.${hidden ? ` ${hidden} you already track or have searched ${hidden === 1 ? "is" : "are"} left out.` : ""} No search volumes.</p></div>`;
}
function bindDetected(me, rerender) {
  const box = $("view");
  box.querySelectorAll("[data-use]").forEach((b) => (b.onclick = () => { $("kw").value = b.dataset.use; $("kwf").requestSubmit(); }));
  box.querySelectorAll("[data-search]").forEach((b) => (b.onclick = async () => { const tab = await ui.activeTab(); chrome.tabs.update(tab.id, { url: "https://www.google.com/search?q=" + encodeURIComponent(b.dataset.search) }); }));
  box.querySelectorAll("[data-trackkw]").forEach((b) => (b.onclick = async () => { await T.setKeywords(me.origin, [...me.keywords, b.dataset.trackkw]); me.keywords.push(b.dataset.trackkw); b.closest("li").remove(); ui.toast(`Tracking “${b.dataset.trackkw}”`); }));
  if (me && !v.detected[me.origin] && $("detected")) {
    v.detected[me.origin] = null;
    (async () => {
      if (!(await chrome.permissions.contains({ origins: siteOrigins(me.origin + "/") }))) { v.detected[me.origin] = { keywords: [], error: "no access to the site yet; rescan it once in Track" }; return rerender(); }
      v.detected[me.origin] = await detectTargets(me.origin).catch((e) => ({ keywords: [], error: e.message }));
      rerender();
    })();
  }
}

function searchBox(label, placeholder, value = "") {
  return `<form id="gsearch" class="field"><label for="gq">${label}</label><div class="row2"><input id="gq" class="search" placeholder="${esc(placeholder)}" value="${esc(value)}"><button class="primary">Search Google</button></div></form>`;
}
function bindSearch(prefix = "") {
  const f = $("gsearch");
  if (f) f.onsubmit = async (e) => { e.preventDefault(); const q = $("gq").value.trim(); if (!q) return;
    const tab = await ui.activeTab(); await chrome.tabs.update(tab.id, { url: (prefix || "https://www.google.com/search?q=") + encodeURIComponent(q) }); };
}

async function renderRank(onGoogle, tab) {
  const s = $("sub");
  const me = await mySite();
  const g = v.google;
  if (!g || g.kind !== "serp") {
    s.innerHTML = `<p class="lede">Search what you want to rank for. This then shows who ranks, why, and what to change. It reads the results page you open; it never searches on its own.</p>
      ${searchBox("What do you want to rank for?", "roof repair york pa", v.kw)}${await siteSelect()}
      ${onGoogle && !(await chrome.permissions.contains({ origins: GOOGLE })) ? `<button id="allowg" class="primary run">Allow reading Google results</button>` : ""}`;
    bindSearch(); bindSite(() => renderCompete(ui));
    const ag = $("allowg"); if (ag) ag.onclick = async () => { if (await access(GOOGLE, "Allow access to google.com so the extension can read the results you open.")) { v.google = null; renderCompete(ui); } };
    return;
  }
  v.kw = g.query;
  const pos = me ? g.organic.find((o) => sameDomain(o.url, me.origin)) : null;
  const r = v.rank?.query === g.query && v.rank?.site === me?.origin ? v.rank : null;
  s.innerHTML = `<div class="serphead"><div><span>${v.stale ? "Last search you opened" : "Search"}</span><b>${esc(g.query)}</b></div>
      <div class="pos ${pos ? posCls(pos.position) : me ? "s-fail" : ""}"><span>${me ? esc(me.name) : "Your site"}</span><b>${pos ? "#" + pos.position : me ? "Not in top " + g.organic.length : "–"}</b></div></div>
    ${g.blocked ? `<p class="notice">Google is showing a robot check. Solve it in the tab, then press Compare again.</p>` : ""}
    ${await siteSelect()}
    <p class="lede">Tap a result to see why it ranks there and what it does differently from the pages above it.</p>
    <ol class="serplist">${g.organic.slice(0, 10).map((o) => `<li class="${me && sameDomain(o.url, me.origin) ? "me" : notABusiness(o.url, o.title) ? "dir" : ""}"><span>${o.position}</span><button class="rowbtn" data-focus="${esc(o.url)}"><b>${esc(o.title)}</b><small>${esc(hostOf(o.url))}${me && sameDomain(o.url, me.origin) ? " · you" : ""}${notABusiness(o.url, o.title) ? " · not a business" : ""} · why it ranks ›</small></button>${me && !sameDomain(o.url, me.origin) && !notABusiness(o.url, o.title) ? `<button class="linkish addcomp" data-comp="${esc(new URL(o.url).origin)}" title="Track as a competitor of ${esc(me.name)}">+ Track</button>` : ""}</li>`).join("")}</ol>
    ${g.local?.length ? `<details class="fold"><summary>Map pack <small>${g.local.length}</small></summary><table class="mini"><tr><th>Business</th><th>Rating</th><th>Reviews</th></tr>${g.local.map((l) => `<tr><td>${esc(l.name)}</td><td>${l.rating ?? "–"}</td><td>${l.reviews ?? "–"}</td></tr>`).join("")}</table></details>` : ""}
    <div class="stack"><button id="cmp" class="primary run">${r ? "Compare again" : `Compare the top ${Math.min(8, g.organic.filter((o) => !notABusiness(o.url, o.title)).length)} pages with mine`}</button></div>
    <div id="rankout"></div>`;
  bindSite(() => renderCompete(ui));
  s.querySelectorAll("[data-focus]").forEach((b) => (b.onclick = () => { focusResult(b.dataset.focus); renderCompete(ui); window.scrollTo(0, 0); }));
  const tracked = new Set((await T.trackedSites()).map((x) => x.origin));
  s.querySelectorAll("[data-comp]").forEach((b) => {
    if (tracked.has(b.dataset.comp)) { b.textContent = "Tracked"; b.disabled = true; return; }
    b.onclick = async () => {
      await T.trackSite(b.dataset.comp, hostOf(b.dataset.comp), "competitor", me.origin);
      b.textContent = "Tracked"; b.disabled = true; ui.toast(`Tracking ${hostOf(b.dataset.comp)} as a competitor of ${me.name}; scanning it now`);
      rescan([b.dataset.comp], { quiet: true });
    };
  });
  if (!$("cmp")) return; // the panel moved on while this drew
  $("cmp").onclick = async () => {
    if (!me) return ui.notice("Add your website first (the box above), so there's something to compare.");
    if (!(await access(ALL_SITES, "Comparing needs permission to read the ranking websites. Press Compare again and choose Allow."))) return;
    busy(true, "Reading the ranking pages…");
    try { v.rank = { ...(await whyTheyRank(g, me.origin + "/", { onProgress: (t) => busy(true, t) })), site: me.origin }; }
    catch (e) { ui.notice(esc(e.message || e)); }
    busy(false); renderRank(onGoogle, tab);
  };
  if (r) $("rankout").innerHTML = rankReport(r);
  $("rankout").querySelectorAll("[data-copy]").forEach((b) => (b.onclick = () => ui.copy(b.dataset.copy === "brief" ? briefPrompt(r) : rankPrompt(r), b.dataset.copy === "brief" ? "Brief copied" : "Fix prompt copied")));
}

/** Full breakdown of one result: same engine and numbers as the Google hover card. */
async function renderResult() {
  const el = $("view"), g = v.google?.kind === "serp" ? v.google : null;
  if (!g) { v.sub = "home"; v.focus = null; return renderCompete(ui); }
  const url = v.focus, hit = g.organic.find((o) => o.url === url) || g.organic.find((o) => sameDomain(o.url, url));
  const key = g.query + "|" + url;
  el.innerHTML = `<nav class="crumb"><button class="back" data-sub="rank">‹ Why they rank</button><span>${hit ? "#" + hit.position + " " : ""}${esc(hostOf(url))}</span></nav><div id="sub"></div>`;
  bindSubs(el);
  const s = $("sub");
  const b = v.bd[key];
  if (!b) {
    if (!(await chrome.permissions.contains({ origins: ALL_SITES }))) {
      s.innerHTML = `<p class="lede">The breakdown reads this page and the pages above it.</p><button id="allowall" class="primary run">Allow reading websites</button>`;
      $("allowall").onclick = async () => { if (await access(ALL_SITES, "The breakdown needs permission to read the ranking websites.")) renderResult(); };
      return;
    }
    s.innerHTML = `<p class="lede">Reading ${esc(hostOf(url))} and the pages ranking above it for “${esc(g.query)}”…</p>`;
    v.bd[key] = await breakdown(g, url).catch((e) => ({ error: String(e.message || e) }));
    if (v.focus === url && v.sub === "result" && document.body.dataset.mode === "compete") renderResult();
    return;
  }
  if (b.error) { s.innerHTML = `<p class="notice">Couldn't read ${esc(b.host || hostOf(url))}: ${esc(b.error)}.</p>`; return; }
  const me = await mySite();
  const tracked = await T.trackedFor(b.url);
  const scan = (await history(new URL(b.url).origin + "/", "site")).list[0];
  const vs = b.relation === "above" ? `the ${b.rivals.length === 1 ? "page" : b.rivals.length + " pages"} ranking above it` : "the next results";
  const diff = b.gaps.filter((x) => x.behind), other = b.gaps.filter((x) => !x.behind);
  if (!s.isConnected) return; // a newer redraw replaced this one while it was loading
  s.innerHTML = `<div class="bizhead"><div class="ring ${status(b.score)}"><b>${b.score}</b><span>on-page</span></div><div><b>${esc(b.host)}</b>
      <small>${b.position ? `#${b.position}` : "Not in the results"} for “${esc(g.query)}”</small><small>${esc(b.title.slice(0, 90))}</small>${b.tech?.line ? `<small>${esc(b.tech.line)}</small>` : ""}</div></div>
    ${b.verdict ? `<p class="verdict">${esc(b.verdict)}</p>` : ""}
    <p class="lede">On-page score ${b.score}/100 for this search, on the same yardstick as ${vs}: ${b.rivals.map((r, i) => `#${r.position} ${esc(r.host)} ${b.others?.[i] ?? "?"}`).join(", ") || "none readable"}. The hover card on Google shows the same numbers.</p>
    <div class="upd"><p>${scan ? `<b>Full site rating ${scan.scores.overall}/100</b> (SEO ${scan.scores.seo}, AEO ${scan.scores.aeo}, GEO ${scan.scores.geo}), scanned ${when(scan.page.scannedAt)}.` : "<b>No full site rating yet.</b> It crawls the site and runs all 39 checks."}</p>
      <div class="btns"><button id="ratesite">${scan ? "Rate the whole site again" : "Rate the whole site"}</button>${!tracked && me && !sameDomain(b.url, me.origin) ? `<button id="trackcomp">Track as competitor</button>` : ""}</div></div>
    <h2 class="sec">Why it ranks here</h2>
    ${b.why.length ? `<ul class="qs">${b.why.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : `<p class="lede">Nothing on the page stands out against the others. ${OFF_PAGE}</p>`}
    ${diff.length || other.length ? `<h2 class="sec">${diff.length ? "What the pages above it do differently" : "To rank higher"} <small>most important first</small></h2>
      <div class="list">${(diff.length ? diff : other).slice(0, 8).map((x) => `<div class="factor"><span class="dot s-fail"></span><div><b>${esc(x.label)}</b><small>This page: ${esc(x.mine)} · ${b.relation === "above" ? "above it" : "others"}: ${esc(x.them.join(" / ") || "–")}</small><p>${esc(x.fix)}</p></div></div>`).join("")}</div>` : `<p class="lede">It matches the others on every on-page factor measured. ${OFF_PAGE}</p>`}
    <div class="btns stack"><button id="bdcopy" class="primary">Copy fix prompt</button></div>
    ${fold("Every factor side by side", b.rows.length, `<table class="mini"><tr><th>Factor</th><th>This</th>${b.rivals.map((r) => `<th title="${esc(r.host)}">#${r.position}</th>`).join("")}</tr>${b.rows.map((r) => `<tr class="${r.behind ? "bad" : ""}"><td>${esc(r.label)}</td><td class="num">${esc(r.mine)}</td>${r.them.map((t) => `<td>${esc(t)}</td>`).join("")}</tr>`).join("")}</table>`, true)}
    ${diff.length && other.length ? fold("Other improvements", other.length, `<div class="list">${other.map((x) => `<div class="factor"><span class="dot s-part"></span><div><b>${esc(x.label)}</b><p>${esc(x.fix)}</p></div></div>`).join("")}</div>`) : ""}
    <p class="unknowns">Not measured: ${b.notMeasured.map(esc).join("; ")}.</p>`;
  s.querySelector("#bdcopy").onclick = () => ui.copy(b.prompt, "Fix prompt copied");
  s.querySelector("#ratesite").onclick = () => rateWholeSite(b.url);
  const tc = s.querySelector("#trackcomp"); if (tc) tc.onclick = async () => { const o = await T.trackSite(b.url, "", "competitor", me.origin); tc.replaceWith(Object.assign(document.createElement("small"), { textContent: "Tracked" })); ui.toast(`Tracking ${hostOf(o)}; scanning it now`); rescan([o], { quiet: true }); };
}

/** Open the site in a new tab and run the whole-site rating there (access is asked while the click still counts). */
async function rateWholeSite(url) {
  const origin = new URL(url).origin;
  if (!(await chrome.permissions.request({ origins: siteOrigins(origin + "/") }))) return ui.notice("Rating the site needs access to it. Press the button again and choose Allow.");
  const tab = await chrome.tabs.create({ url: origin + "/", active: true });
  await new Promise((res) => { const l = (id, info) => { if (id === tab.id && info.status === "complete") { chrome.tabs.onUpdated.removeListener(l); res(); } }; chrome.tabs.onUpdated.addListener(l); setTimeout(res, 20000); });
  await ui.setMode("site");
  document.getElementById("scan").click();
}

const fold = (title, n, body, open = false) => body ? `<details class="fold" ${open ? "open" : ""}><summary>${title}${n != null ? ` <small>${n}</small>` : ""}</summary>${body}</details>` : "";

function rankReport(r) {
  const me = r.me;
  if (!me) return `<p class="notice">Couldn't read your page (${esc(r.myUrl)}). Check the address and that the site is up.</p>`;
  const qs = [...r.paa.map((q) => [q, "People also ask"]), ...r.rivalQuestions.map((q) => [q, "competitor heading"])].slice(0, 12);
  return `<h2 class="sec">Where they're ahead <small>${r.rivals.length} pages compared</small></h2>
    ${r.behind.length ? `<div class="list">${r.behind.map((f) => `<div class="factor"><span class="dot s-fail"></span><div><b>${esc(f.label)}</b><small>Top pages: ${esc(f.display[0])} · You: ${esc(f.display[1])}</small><p>${esc(f.fix)}</p></div></div>`).join("")}</div>` : `<p class="lede">You match or beat the top pages on every on-page factor measured. The gap is likely off-page (links, reviews, brand). See "Not measured".</p>`}
    <div class="btns stack"><button data-copy="fix" class="primary">Copy fix prompt</button><button data-copy="brief">Copy content brief</button></div>
    ${fold("Questions to answer", qs.length, qs.length ? `<ul class="qs">${qs.map(([q, src]) => `<li>${esc(q)} <small>${src}</small></li>`).join("")}</ul>` : "")}
    ${fold("Topics they cover, you don't", r.topicGaps.length, r.topicGaps.length ? `<div class="chips">${r.topicGaps.map((t) => `<span class="chip">${esc(t.topic)} <b>${t.rivals}</b></span>`).join("")}</div>` : "")}
    ${fold("Content brief", null, `<div class="brief"><p>Aim for about <b>${r.brief.targetWords ?? "?"}</b> words in <b>${r.brief.sections ?? "?"}</b> sections (the median of the top pages).</p>
      ${r.brief.outline.length ? `<p>Cover: ${r.brief.outline.map(esc).join(", ")}.</p>` : ""}${r.brief.schema.length ? `<p>Schema they use that you don't: ${r.brief.schema.map(esc).join(", ")}.</p>` : ""}</div>`)}
    ${fold("Every factor", r.rows.length, `<table class="mini"><tr><th>Factor</th><th>Top pages</th><th>You</th></tr>${r.rows.map((f) => `<tr class="${f.behind ? "bad" : ""}"><td>${esc(f.label)}</td><td>${esc(f.display[0])}</td><td>${esc(f.display[1])}</td></tr>`).join("")}</table>`)}
    ${fold("Top pages", r.rivals.length, `<table class="mini"><tr><th>#</th><th>Site</th><th>Words</th><th>Title</th></tr>${r.rivals.map((x) => `<tr><td>${x.position}</td><td>${esc(x.host)}</td><td>${x.words}</td><td>${esc(x.title.slice(0, 60))}</td></tr>`).join("")}
      <tr class="me"><td>${r.myPosition ?? "–"}</td><td>you</td><td>${me.words}</td><td>${esc(me.title.slice(0, 60))}</td></tr></table>`)}
    ${r.failed.length ? `<p class="unknowns">Couldn't read: ${r.failed.map(esc).join(", ")}.</p>` : ""}
    <p class="unknowns">Not measured: ${r.notMeasured.map(esc).join("; ")}.</p>`;
}

const RULES = `Rules: use only facts that are on the site or that I confirm, and write [CONFIRM: ...] for anything you'd have to guess. Don't copy competitors' text, photos, reviews or claims; use their coverage as a checklist and write original content. Keep the design. Verify the live page after deploying. Don't promise rankings.`;

function rankPrompt(r) {
  return `Help my page rank for "${r.query}". My page: ${r.myUrl} (currently ${r.myPosition ? "#" + r.myPosition : "not in the top " + (r.rivals.length + r.skipped.length)}).
I compared it with the ${r.rivals.length} pages ranking above it (SEO God Mode, ${new Date().toISOString().slice(0, 10)}). On-page factors where they're ahead (OBSERVED):
${r.behind.map((f, i) => `${i + 1}. ${f.label}: top pages ${f.display[0]}, mine ${f.display[1]}. ${f.fix}`).join("\n") || "- None on the page. " + OFF_PAGE}
${r.topicGaps.length ? `\nTopics the top pages cover that mine doesn't (only add what we really offer): ${r.topicGaps.map((t) => t.topic).join(", ")}.` : ""}
${r.paa.length || r.rivalQuestions.length ? `\nQuestions to answer as headings with a 40–60 word direct answer: ${[...r.paa, ...r.rivalQuestions].slice(0, 8).map((q) => `"${q}"`).join(", ")}.` : ""}
Target depth: about ${r.brief.targetWords ?? "?"} words in ${r.brief.sections ?? "?"} sections.${r.brief.schema.length ? ` Schema the top pages use: ${r.brief.schema.join(", ")} (add only where it matches visible content).` : ""}

${RULES}
Not measured here: ${r.notMeasured.join("; ")}. Tell me which of those to work on next.`;
}

function briefPrompt(r) {
  return `Content brief for "${r.query}" (from the top ${r.rivals.length} ranking pages, SEO God Mode)
Length: about ${r.brief.targetWords ?? "?"} words, ${r.brief.sections ?? "?"} H2 sections.
Title examples ranking now (don't copy): ${r.brief.titleIdeas.map((t) => `"${t}"`).join("; ")}
Sections to cover: ${r.brief.outline.join(", ") || "(none shared by 2+ pages)"}
Questions to answer: ${r.brief.questions.map((q) => `"${q}"`).join(", ") || "(none found)"}
Schema to consider: ${r.brief.schema.join(", ") || "none"}
Write it in our own words from our real services, prices and proof. ${RULES}`;
}

async function renderIdeas() {
  const s = $("sub");
  const me = await mySite();
  const g = v.google?.kind === "serp" ? v.google : null;
  const kw = v.kw || g?.query || "";
  const r = v.ideas;
  s.innerHTML = `<p class="lede">Type what you want to rank for. You get the ways people search it, questions to answer, and the changes your page needs.</p>
    <form id="kwf" class="field"><label for="kw">Keyword</label><input id="kw" class="search" placeholder="roof repair york pa" value="${esc(kw)}">
    <label for="kwpage">Your page for it</label><input id="kwpage" class="search" placeholder="https://yoursite.com/roof-repair/" value="${esc(r?.myUrl || (me ? me.origin + "/" : ""))}">
    <button class="primary run">Find keyword ideas</button></form>${r ? "" : await detectedBlock(me, "ideas")}<div id="ideasout"></div>`;
  bindDetected(me, () => v.sub === "ideas" && renderCompete(ui));
  $("kwf").onsubmit = async (e) => {
    e.preventDefault();
    const k = $("kw").value.trim(), page = $("kwpage").value.trim();
    if (!k) return;
    if (!(await access(ALL_SITES, "Keyword ideas need permission to ask Google autocomplete and read your page. Press the button again and choose Allow."))) return;
    v.kw = k; busy(true, "Finding ideas…");
    const extra = g && g.query.toLowerCase() === k.toLowerCase() ? [...g.paa.map((q) => ({ phrase: q, source: "People also ask" })), ...g.related.map((q) => ({ phrase: q, source: "related searches" }))] : [];
    try { v.ideas = await keywordIdeas(k, page ? (/^https?:/.test(page) ? page : "https://" + page) : "", { extra, onProgress: (t) => busy(true, t) }); }
    catch (err) { ui.notice(esc(err.message || err)); }
    busy(false); renderIdeas();
  };
  if (!r) return;
  // Leave out what you already track or have searched, so every idea is new.
  const have = new Set(me ? [...me.keywords, ...(await T.positionHistory(me.origin)).map((p) => p.q)].map((k) => k.toLowerCase()) : []);
  const ideas = r.ideas.filter((i) => !have.has(i.phrase.toLowerCase()));
  const hidden = r.ideas.length - ideas.length;
  const dot = (on) => `<i class="cov ${on == null ? "" : on ? "s-pass" : "s-fail"}"></i>`;
  const group = (kind, title) => { const xs = ideas.filter((i) => i.kind === kind); return xs.length ? fold(title, xs.length, `<ul class="ideas">${xs.slice(0, 15).map((i) =>
    `<li><a href="https://www.google.com/search?q=${encodeURIComponent(i.phrase)}" target="_blank" rel="noopener">${esc(i.phrase)}</a><span class="acts">${i.on ? `<span title="title / headings / body">${dot(i.on.title)}${dot(i.on.headings)}${dot(i.on.body)}</span>` : ""}${me ? `<button class="linkish" data-trackidea="${esc(i.phrase)}">+ Track</button>` : ""}</span></li>`).join("")}</ul>`, kind === "question") : ""; };
  $("ideasout").innerHTML = `${r.me ? "" : `<p class="notice">Couldn't read your page, so coverage isn't shown.</p>`}
    ${r.changes.length ? `<h2 class="sec">Changes for “${esc(r.keyword)}”</h2><div class="list">${r.changes.map((c) => `<div class="factor"><span class="dot s-part"></span><div><b>${esc(c.what)}</b><small>Now: ${esc(c.now)}</small><p>${esc(c.do)}</p></div></div>`).join("")}</div>` : r.me ? `<p class="lede">Your page already targets “${esc(r.keyword)}” well. Work on the questions below.</p>` : ""}
    <div class="btns stack"><button id="kwcopy" class="primary">Copy fix prompt</button>${me && !have.has(r.keyword.toLowerCase()) ? `<button id="kwtrack">Track “${esc(r.keyword)}”</button>` : ""}</div>
    ${group("question", "Questions people ask")}${group("buyer", "Buyer searches")}${group("comparison", "Comparisons")}${group("related", "Related")}
    <p class="unknowns">Dots: in your title, headings, body. Ideas come from Google autocomplete${r.sources.extra ? " and the results page" : ""}; they show what people type, not how often (no volumes).${hidden ? ` ${hidden} you already track or have searched ${hidden === 1 ? "is" : "are"} left out.` : ""}</p>`;
  $("kwcopy").onclick = () => ui.copy(ideasPrompt(r), "Fix prompt copied");
  const tk = $("kwtrack"); if (tk) tk.onclick = async () => { const site = await mySite(); await T.setKeywords(site.origin, [...site.keywords, r.keyword]); tk.remove(); ui.toast("Keyword tracked"); };
  $("ideasout").querySelectorAll("[data-trackidea]").forEach((b) => (b.onclick = async () => { const site = await mySite(); await T.setKeywords(site.origin, [...site.keywords, b.dataset.trackidea]); b.closest("li").remove(); ui.toast(`Tracking “${b.dataset.trackidea}”`); }));
}

function ideasPrompt(r) {
  const qs = r.ideas.filter((i) => i.kind === "question" && !i.on?.headings).slice(0, 8).map((i) => `"${i.phrase}"`);
  const buy = r.ideas.filter((i) => i.kind === "buyer" && !i.on?.body).slice(0, 8).map((i) => i.phrase);
  return `Optimize ${r.myUrl || "my page"} for "${r.keyword}" (SEO God Mode keyword ideas, ${new Date().toISOString().slice(0, 10)}).
${r.changes.length ? "Changes:\n" + r.changes.map((c, i) => `${i + 1}. ${c.what} (now: ${c.now}): ${c.do}`).join("\n") : "The basics already target this keyword."}
${qs.length ? `\nAdd these questions as H2/H3 headings with a 40–60 word direct answer each: ${qs.join(", ")}.` : ""}
${buy.length ? `\nBuyer searches not covered yet (cover only what's true for us): ${buy.join(", ")}.` : ""}
Use the keyword naturally; no stuffing. ${RULES}`;
}

/**
 * Complete business audit for the business Compete works on: confirm its name, town and trade, then Google is
 * searched in a background tab (profile, competitors, listings) and competitors' sites are rated. Saved per site.
 */
async function renderAudit() {
  const s = $("sub"), me = await mySite();
  if (!me) { s.innerHTML = `<p class="lede">Track your business first (Track › Track new site), then run its audit here.</p>`; return; }
  const key = "baudit:" + me.origin;
  const { [key]: last, ["sitescans:" + me.origin]: scans = [] } = await chrome.storage.local.get([key, "sitescans:" + me.origin]);
  const ent = scans[0]?.entity || {}, infoKey = "binfo:" + me.origin;
  const { [infoKey]: saved } = await chrome.storage.local.get(infoKey);
  const base = saved || last?.biz || {};
  const b = { name: base.name || ent.name || me.name, category: base.category || "", locations: locationsOf(base).length ? locationsOf(base) : [ent.city].filter(Boolean),
    services: base.services || [], areas: base.areas || [], phone: base.phone || null };
  const form = `<form id="baform" class="ba-form">${bizEditor(b, "ba", { canLookup: true })}</form>
    <div class="btns stack"><button id="barun" class="primary run">${last ? "Run the audit again" : "Run complete business audit"}</button></div>
    <p class="unknowns">Searches Google 6–10 times in a background tab (a few seconds apart) and rates up to 4 competitors' websites. Takes 2–4 minutes. ${scans[0] ? "" : "Rate the whole site first (Track) to include the website score."}</p>`;
  s.innerHTML = `${siteSelectNote(me)}
    ${last ? `<div id="baout">${auditHtml(last, { tracked: new Set((await T.trackedSites()).map((x) => x.origin)) })}</div><div class="btns stack"><button id="bacopy" class="primary">Copy fix prompt</button></div>
      <details class="fold"><summary>Run the audit again</summary><div class="pad">${form}</div></details>` : form}`;
  // Another screen was drawn while this one was loading: it's no longer on screen, so there's nothing to bind.
  if (!s.isConnected) return;
  if (last) {
    bindAudit($("baout"), last, { onTrack: async (o, name) => { await T.trackSite(o, name, "competitor", me.origin); ui.toast(`Tracking ${name} as a competitor`); } });
    $("bacopy").onclick = () => ui.copy(auditPrompt(last), "Fix prompt copied");
  }
  $("baform").onsubmit = (e) => { e.preventDefault(); $("barun").click(); };
  const save = (x) => chrome.storage.local.set({ [infoKey]: { name: x.name, category: x.category, locations: locationsOf(x), services: x.services, areas: x.areas, phone: x.phone || null } });
  const editor = bindBizEditor($("baform"), "ba", b, {
    onDetect: async (cur) => { const found = await detectBusiness(me.origin); const merged = mergeBiz(cur, found, { prefer: ["category", "services"] }); await save(merged);
      return { merged, note: found.category ? `Filled in from your website: ${found.category}. Check it, and add anything missing.` : "Filled in from your website, but it doesn't say what the business does. Type it, or look it up on Google." }; },
    onGoogle: async (cur) => { if (!cur.name) throw new Error("Add the business name first.");
      if (!(await access(GOOGLE, "Looking it up needs permission to read Google. Press it again and choose Allow."))) return null;
      const g = await lookupOnGoogle({ ...cur, origin: me.origin }, async (qs) => (await K.googleSearch(qs)).results);
      if (g.none) throw new Error(g.none); const merged = mergeBiz(cur, g, { prefer: ["category"] }); await save(merged); return { merged, note: `Found on Google: ${[g.category, g.locations[0]].filter(Boolean).join(", ")}` }; },
  });
  // First time here: fill in from the website (typed details are never replaced).
  if (!saved && !last) $("badetect").click();
  $("barun").onclick = async () => {
    const biz = { ...editor.get(), origin: me.origin };
    await save(biz);
    if (!biz.name) return ui.notice("Add the business name.");
    if (!(await access([...GOOGLE, ...ALL_SITES], "The audit needs to read Google and competitors' websites. Press Run again and choose Allow."))) return;
    busy(true, "Auditing…");
    v.auditing = true;
    try {
      const trend = (await chrome.storage.local.get("trend:" + me.origin))["trend:" + me.origin] || [];
      const r = await runBusinessAudit({ biz, scan: scans[0] || null, websiteScore: trend.at(-1)?.overall ?? null,
        search: async (qs) => { const { results, blocked } = await K.googleSearch(qs, { onProgress: (t) => busy(true, t) });
          if (blocked) ui.notice("Google asked for a robot check, so the audit stopped searching. Solve it in the tab that opened, then run it again.");
          return qs.map((q) => results.find((x) => x.q === q) || { q, serp: null }); },
        ownBusinesses: (await T.trackedSites()).filter((x) => T.isOwned(x) && x.origin !== me.origin).map((x) => ({ origin: x.origin, name: x.name })),
        searchProfile: async (q) => (await K.googleSearch([q], { onProgress: (t) => busy(true, t) })).results[0]?.serp || null,
        rate: (o, opt) => rateSite(o + "/", { signal: opt?.signal }),
        onProgress: (t) => busy(true, t) });
      await chrome.storage.local.set({ [key]: r });
      ui.toast(`Business Score ${r.score ?? "–"}`);
    } catch (e) { ui.notice(esc(e.message || e)); }
    v.auditing = false;
    busy(false);
    if (v.sub === "audit" && $("sub")) renderAudit();
  };
}
const siteSelectNote = (me) => `<p class="lede">Auditing <b>${esc(me.name)}</b>. Change it in the Working on list on the Compete page.</p>`;

async function renderBiz(onGoogle, tab) {
  const s = $("sub");
  const g = v.google;
  const me = await mySite();
  const b = g?.business || null;
  if (!b) {
    s.innerHTML = `<p class="lede">Open your business on Google Maps, or search its name on Google so the business panel shows on the right. Then this checks your reviews, category, description, photos, hours and more.</p>
      ${searchBox("Business name and town", "Summit Ridge Roofing York PA", me?.name || "")}
      ${onGoogle ? `<p class="notice">${await chrome.permissions.contains({ origins: GOOGLE }) ? "No business panel found on this page. Open the business itself on Maps, or search its exact name." : ""}</p>` : ""}
      ${onGoogle && !(await chrome.permissions.contains({ origins: GOOGLE })) ? `<button id="allowg" class="primary run">Allow reading Google</button>` : ""}`;
    bindSearch("https://www.google.com/maps/search/");
    const ag = $("allowg"); if (ag) ag.onclick = async () => { if (await access(GOOGLE, "Allow access to Google so the extension can read the business panel.")) { v.google = null; renderCompete(ui); } };
    return;
  }
  const a = auditBusiness(b, { keyword: v.kw || b.category || "", mySite: me?.origin || "", local: g.local || [] });
  v.biz = a;
  s.innerHTML = `<div class="bizhead"><div class="ring ${status(a.score)}"><b>${a.score ?? "?"}</b><span>profile</span></div><div><b>${esc(b.name)}</b>
      <small>${[b.category, b.rating != null ? `${b.rating}★` : "", b.reviews != null ? `${b.reviews} reviews` : ""].filter(Boolean).map(esc).join(" · ")}</small>
      <small>${a.measured} of ${a.total} things visible on this page</small></div></div>
    <div class="list">${a.checks.map((c) => `<div class="factor"><span class="dot ${okCls(c.ok)}"></span><div><b>${esc(c.label)}</b><small>${esc(c.detail)}</small>${c.ok === false ? `<p>${esc(c.fix)}</p>` : ""}</div></div>`).join("")}</div>
    <div class="btns stack"><button id="bizcopy" class="primary">Copy fix prompt</button></div>
    ${a.peers.length ? fold("Map pack on this search", a.peers.length, `<table class="mini"><tr><th>Business</th><th>Rating</th><th>Reviews</th></tr>${a.peers.map((l) => `<tr><td>${esc(l.name)}</td><td>${l.rating ?? "–"}</td><td>${l.reviews ?? "–"}</td></tr>`).join("")}</table>`) : ""}
    <p class="unknowns">Read from what Google shows on screen. Grey marks weren't visible here (for example the description sits on the About tab). Profile edits happen at business.google.com.</p>`;
  $("bizcopy").onclick = () => ui.copy(`Improve the Google Business Profile for ${b.name} (SEO God Mode audit, ${new Date().toISOString().slice(0, 10)}; score ${a.score}/100 from what's visible).
${a.checks.filter((c) => c.ok === false).map((c, i) => `${i + 1}. ${c.label}: ${c.detail}. ${c.fix}`).join("\n") || "Nothing failing among what was visible."}
${a.checks.filter((c) => c.ok == null).length ? `\nCouldn't see (check by hand): ${a.checks.filter((c) => c.ok == null).map((c) => c.label).join(", ")}.` : ""}
Write the profile description and posts for me to paste (I make the edits at business.google.com). Never invent reviews, awards, years or prices; use [CONFIRM: ...]. Keep the business name exactly as it is legally.`, "Fix prompt copied");
}

// ====================================================================== TRACK
const roleSelect = (id, role, owned, competitorOf) => `<div class="field"><label for="${id}">This site is</label>
  <select id="${id}" class="search">${Object.entries(T.ROLES).map(([k, l]) => `<option value="${k}" ${k === role ? "selected" : ""}>${l}</option>`).join("")}</select>
  <div class="field vs" ${T.canLink(role) ? "" : "hidden"}><label for="${id}-of">Competitor of, or linked to</label><select id="${id}-of" class="search">
  <option value="">(not linked)</option>${owned.map((o) => `<option value="${esc(o.origin)}" ${o.origin === competitorOf ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select></div></div>`;
const bindRole = (id) => { const sel = $(id); if (sel) sel.addEventListener("change", () => (sel.parentElement.querySelector(".vs").hidden = !T.canLink(sel.value))); };

async function card(s, list) {
  const h = await T.scoreHistory(s.origin);
  const last = h[h.length - 1], prev = h[h.length - 2];
  const d = last && prev ? last.overall - prev.overall : null;
  const rivals = T.competitorsOf(s.origin, list).length;
  const of = s.competitorOf && list.find((x) => x.origin === s.competitorOf);
  return `<div class="tcard"><button class="topen" data-open="${esc(s.origin)}"><div class="thead"><div><b>${esc(s.name)}</b><small>${last ? "Scanned " + when(last.t) : "Not scanned yet"} · ${s.keywords.length} keyword${s.keywords.length === 1 ? "" : "s"}${rivals ? ` · ${rivals} competitor${rivals === 1 ? "" : "s"}` : ""}${of ? ` · vs ${esc(of.name)}` : ""}</small></div>
    <div class="tscore ${status(last?.overall)}">${last ? last.overall : "–"}${d ? `<i class="${d > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${d}</i>` : ""}</div></div>
    ${h.length > 1 ? T.lineChart([{ name: "Overall", cls: "main", points: h.map((p) => ({ t: p.t, v: p.overall })) }], { height: 54, label: s.name + " score history" }) : ""}</button>
    <button class="tdel" data-del="${esc(s.origin)}" data-name="${esc(s.name)}" title="Stop tracking ${esc(s.name)}" aria-label="Stop tracking ${esc(s.name)}">×</button></div>`;
}

/** Done and Remind me on a list of next moves. */
function bindMoves(el, redraw) {
  const hide = async (id, ms) => { await chrome.storage.local.set({ movesHidden: hideMove((await chrome.storage.local.get("movesHidden")).movesHidden, id, ms) }); redraw(); };
  el.querySelectorAll("[data-mvcopy]").forEach((b) => (b.onclick = async () => { const id = b.dataset.mvcopy, o = id.split("|")[0], site = (await T.trackedSites()).find((x) => x.origin === o), m = site && (await siteMoves(site, { hidden: {} })).find((x) => x.id === id); if (m) ui.copy(movePrompt(m, await promptData(o)), "Prompt copied"); }));
  el.querySelectorAll("[data-mvdone]").forEach((b) => (b.onclick = () => hide(b.dataset.mvdone, DONE)));
  el.querySelectorAll("[data-mvlater]").forEach((b) => (b.onclick = () => { ui.toast("Back in a week"); hide(b.dataset.mvlater, LATER); }));
}

export async function renderTrack(helpers) {
  ui = helpers;
  const el = $("view");
  const list = await T.trackedSites();
  if (v.wizard) return renderWizard();
  if (v.detail && list.some((s) => s.origin === v.detail)) return renderSiteDetail(v.detail);
  const groups = [["mine", "Your businesses"], ["client", "Clients you manage"], ["competitor", "Competitors"], ["general", "General"]];
  const sections = (await Promise.all(groups.map(async ([role, title]) => {
    const xs = list.filter((s) => s.role === role);
    return xs.length ? `<h2 class="sec">${title} <small>${xs.length}</small></h2><div class="tlist">${(await Promise.all(xs.map((s) => card(s, list)))).join("")}</div>` : "";
  }))).join("");
  // Next moves across every business and client, at most two each so one can't fill the list.
  const biz = list.filter(T.isOwned), moves = (await Promise.all(biz.map((s) => siteMoves(s)))).flatMap((ms) => ms.slice(0, biz.length > 1 ? 2 : 4)).sort((a, b) => b.weight - a.weight);
  const { phoneAdded = [] } = await chrome.storage.local.get("phoneAdded");
  const fromPhone = list.filter((s) => phoneAdded.includes(s.origin));
  el.innerHTML = `${fromPhone.length ? `<div class="upd"><p><b>Added on your phone:</b> ${fromPhone.map((s) => esc(s.name)).join(", ")}.</p><div class="btns"><button id="scanphone" class="primary run">Scan ${fromPhone.length === 1 ? "it" : `all ${fromPhone.length}`} now</button><button id="skipphone">Later</button></div></div>` : ""}${movesHtml(moves, { max: 3, sites: biz.length > 1 })}<div class="trackhead"><p class="lede">Your businesses, the clients you manage, and their competitors. Each scan adds a point to the chart; each Google search records where they rank.</p>
      <button id="tracknew" class="primary">Track new site</button></div>
    ${list.length ? sections + `<div class="btns stack"><button id="rescanall" class="run">Rescan all ${list.length}</button></div>`
      : `<div class="emptybox"><b>Nothing tracked yet</b><p>Add your own site first, then its competitors. History, rankings and hosting details build up from there.</p></div>`}`;
  bindMoves(el, () => renderTrack(ui));
  $("tracknew").onclick = () => startWizard();
  el.querySelectorAll("[data-open]").forEach((c) => (c.onclick = () => { v.detail = c.dataset.open; renderTrack(ui); }));
  el.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => confirmRemove(b.closest(".tcard"), b.dataset.del, b.dataset.name, () => renderTrack(ui))));
  const ra = $("rescanall"); if (ra) ra.onclick = () => rescan(list.map((s) => s.origin));
  const sp = $("scanphone"); if (sp) sp.onclick = async () => { await chrome.storage.local.set({ phoneAdded: [] }); rescan(fromPhone.map((s) => s.origin)); };
  const kp = $("skipphone"); if (kp) kp.onclick = async () => { await chrome.storage.local.set({ phoneAdded: [] }); renderTrack(ui); };
}

/** Redraw Track when the phone added or changed sites (only if nothing is being typed). */
export function trackChanged() { if (document.body.dataset.mode === "track" && !v.wizard && !v.editing && ui) v.detail ? renderSiteDetail(v.detail) : renderTrack(ui); }

// ---------------------------------------------------------------------- Track new: step by step
/** opts.role / opts.of fix those answers (for "Add competitor" on a business). back: where Cancel returns. */
function startWizard(opts = {}) {
  v.wizard = newWizard(opts);
  renderTrack(ui);
}
const newWizard = (opts) => ({ step: 0, url: opts.url || "", role: opts.role || null, of: opts.of ?? null, fixed: !!opts.role, kws: new Set(), detected: null, back: opts.back || null });

/** Header "Quick add": track the site in the current tab as a client, your own website or a competitor (asks whose). */
export async function quickAdd(role, helpers) {
  ui = helpers;
  const tab = await helpers.activeTab().catch(() => null);
  const url = /^https?:/i.test(tab?.url || "") ? new URL(tab.url).origin : "";
  v.detail = null;
  v.wizard = newWizard({ role, url });
  await helpers.setMode("track");
}
async function wizardSteps() {
  const w = v.wizard, owned = (await T.trackedSites()).filter(T.isOwned);
  return ["url", ...(w.fixed ? [] : ["role"]), ...(w.role === "competitor" && owned.length && !(w.fixed && w.of) ? ["of"] : []), ...(w.role && w.role !== "competitor" ? ["kw"] : [])];
}
async function renderWizard() {
  const el = $("view"), w = v.wizard;
  const steps = await wizardSteps(), step = steps[w.step] || "url";
  const last = w.step === steps.length - 1 && (step !== "role" || w.role === "competitor") && !(step === "role" && !w.role);
  const owned = (await T.trackedSites()).filter(T.isOwned);
  const head = `<nav class="crumb"><button class="back" id="wz-cancel">‹ ${w.back ? "Back to site" : "Track"}</button><span>Track new site</span></nav>
    <div class="steps" aria-label="Step ${w.step + 1} of ${steps.length}">${steps.map((_, i) => `<i class="${i < w.step ? "done" : i === w.step ? "on" : ""}"></i>`).join("")}</div>
    <p class="stepno">Step ${w.step + 1} of ${steps.length}</p>`;
  const opt = (attr, val, title, desc, on) => `<button class="tile ${on ? "on" : ""}" ${attr}="${esc(val)}" aria-pressed="${on}"><b>${title}</b><small>${desc}</small></button>`;
  let body = "";
  if (step === "url") body = `<h2 class="q">Which website?</h2><form id="wz-form" class="field"><label for="wz-url">Website address</label><input id="wz-url" class="search big" placeholder="example.com" value="${esc(w.url)}" autocomplete="off" autofocus></form>`;
  if (step === "role") body = `<h2 class="q">What is ${esc(hostOf(w.url))} to you?</h2><div class="tiles">
    ${opt("data-role", "mine", "My business", "A site you own. Compete and the charts work for it.", w.role === "mine")}
    ${opt("data-role", "client", "A client I manage", "You do its SEO. Same tools, listed under Clients.", w.role === "client")}
    ${opt("data-role", "competitor", "A competitor", "Compared side by side with one of your businesses.", w.role === "competitor")}
    ${opt("data-role", "general", "Just in general", "Any other site you want a snapshot of.", w.role === "general")}</div>`;
  if (step === "of") body = `<h2 class="q">Whose competitor is it?</h2><div class="tiles">${owned.map((o) => opt("data-of", o.origin, esc(o.name), o.role === "client" ? "Client" : "Your business", w.of === o.origin)).join("")}
    ${opt("data-of", "", "Not linked", "Track it on its own.", w.of === "")}</div>`;
  if (step === "kw") {
    const d = w.detected;
    body = `<h2 class="q">Which searches should it rank for?</h2>
      ${d === null ? `<p class="lede" id="wz-reading">Reading ${esc(hostOf(w.url))} to suggest keywords…</p>` : d.keywords?.length
        ? `<p class="lede">Worked out from its titles, headings and schema. Tick the ones that matter.</p><div class="checks">${d.keywords.map((k) => `<label class="check"><input type="checkbox" data-kw="${esc(k.keyword)}" ${w.kws.has(k.keyword) ? "checked" : ""}><span>${esc(k.keyword)}</span></label>`).join("")}</div>`
        : `<p class="lede">Couldn't suggest any${d.error ? ` (${esc(d.error)})` : ""}. Type some below, or skip.</p>`}
      <div class="field"><label for="wz-kw">Add your own (comma separated)</label><input id="wz-kw" class="search" placeholder="roof repair york pa, metal roofing" value="${esc(w.typed || "")}"></div>`;
  }
  el.innerHTML = `${head}<div class="wizard">${body}</div>
    <div class="wznav">${w.step ? `<button id="wz-prev">Back</button>` : "<span></span>"}<button id="wz-next" class="primary run" ${step === "role" && !w.role || step === "of" && w.of == null ? "disabled" : ""}>${last ? "Track and scan" : "Next"}</button></div>`;
  $("wz-cancel").onclick = () => { const back = w.back; v.wizard = null; v.detail = back; renderTrack(ui); };
  const prev = $("wz-prev"); if (prev) prev.onclick = () => { w.step--; renderWizard(); };
  el.querySelectorAll("[data-role]").forEach((b) => (b.onclick = () => { w.role = b.dataset.role; if (w.role !== "competitor") w.of = null; renderWizard(); }));
  el.querySelectorAll("[data-of]").forEach((b) => (b.onclick = () => { w.of = b.dataset.of; renderWizard(); }));
  el.querySelectorAll("[data-kw]").forEach((c) => (c.onchange = () => c.checked ? w.kws.add(c.dataset.kw) : w.kws.delete(c.dataset.kw)));
  // Kept in the wizard's state, so suggestions arriving mid-typing (which redraws this step) don't erase it.
  const typedBox = $("wz-kw"); if (typedBox) { typedBox.oninput = () => (w.typed = typedBox.value); if (document.activeElement === document.body && w.typed) typedBox.focus(); }
  const form = $("wz-form"); if (form) form.onsubmit = (e) => { e.preventDefault(); $("wz-next").click(); };
  if (step === "kw" && d0()) detectForWizard();
  $("wz-next").onclick = async () => {
    if (step === "url") {
      const raw = $("wz-url").value.trim();
      let o; try { o = new URL(/^https?:/i.test(raw) ? raw : "https://" + raw); if (!o.hostname.includes(".")) throw 0; } catch { return ui.notice("That doesn't look like a website address. Try something like example.com."); }
      const exists = (await T.trackedSites()).find((s) => s.origin === o.origin);
      if (exists) { ui.notice(`${esc(exists.name)} is already tracked. Opening it.`); v.wizard = null; v.detail = exists.origin; return renderTrack(ui); }
      w.url = o.origin; ui.notice("");
    }
    // Ask for access to the site while the click still counts, so the scan and keyword suggestions can read it.
    if (step === "role" && w.role !== "competitor") await chrome.permissions.request({ origins: siteOrigins(w.url + "/") }).catch(() => false);
    if (!last) { w.step++; return renderWizard(); }
    await chrome.permissions.request({ origins: siteOrigins(w.url + "/") }).catch(() => false);
    await finishWizard();
  };
}
const d0 = () => v.wizard?.detected === null && !v.wizard.reading;
async function detectForWizard() {
  const w = v.wizard; w.reading = true;
  if (!(await chrome.permissions.contains({ origins: siteOrigins(w.url + "/") }))) w.detected = { keywords: [], error: "no access to the site" };
  else w.detected = await detectTargets(w.url).catch((e) => ({ keywords: [], error: e.message }));
  // Pre-tick the three strongest phrases; single words are too vague to track by default.
  w.detected.keywords?.filter((k) => k.keyword.includes(" ")).slice(0, 3).forEach((k) => w.kws.add(k.keyword));
  w.reading = false;
  if (v.wizard === w && document.body.dataset.mode === "track") renderWizard();
}
async function finishWizard() {
  const w = v.wizard;
  const typed = ($("wz-kw")?.value ?? w.typed ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const o = await T.trackSite(w.url, "", w.role, w.role === "competitor" ? w.of || null : null);
  await T.setRole(o, w.role, w.role === "competitor" ? w.of || null : null);
  const site = (await T.trackedSites()).find((s) => s.origin === o);
  if (w.kws.size || typed.length) await T.setKeywords(o, [...site.keywords, ...w.kws, ...typed]);
  if (T.isOwned({ role: w.role }) && !(await chrome.storage.local.get("mySite")).mySite) await chrome.storage.local.set({ mySite: o });
  v.wizard = null; v.detail = w.back;
  ui.toast(`Tracking ${hostOf(o)} as ${T.ROLES[w.role].toLowerCase()}; scanning it now`);
  await renderTrack(ui);
  rescan([o]);
}

/** Rescan tracked sites. quiet: run in the background without redrawing the view (used right after adding a site elsewhere). */
async function rescan(origins, { quiet = false } = {}) {
  if (!(await access(origins.flatMap((o) => siteOrigins(o + "/")), "Scanning needs access to these sites. Press the button again and choose Allow."))) return;
  const show = (on, t) => !quiet && busy(on, t);
  for (const [i, o] of origins.entries()) {
    show(true, `Scanning ${hostOf(o)} (${i + 1}/${origins.length})…`);
    try {
      const r = await rateSite(o + "/", { onProgress: (t) => show(true, `${hostOf(o)}: ${t}`) });
      const page = { url: r.site, origin: new URL(r.site).origin, platform: "Unknown", scannedAt: new Date().toISOString(), jsonld: [], pageless: true };
      const scan = await saveScan({ mode: "site", page, site: null, scores: r.scores, results: r.checks, priority: r.priority, kits: r.kits, unknown: r.unknown,
        pagesRated: r.pages_rated, hitLimit: r.hit_page_limit, rubricVersion: r.rubric_version, pages: r.pages, entity: r.entity });
      await T.addScorePoint(o, scan);
    } catch (e) { ui.notice(`${esc(hostOf(o))}: ${esc(e.message || e)}`); }
  }
  if (quiet) return ui.toast(`Scanned ${origins.map(hostOf).join(", ")}`);
  busy(false); ui.toast("Rescan done");
  if (document.body.dataset.mode === "track" && !v.wizard && !v.editing) v.detail ? renderSiteDetail(v.detail) : renderTrack(ui);
}

/** Latest full whole-site scan saved for an origin (from a Site scan or a Track rescan). */
const latestScan = async (origin) => (await history(origin + "/", "site")).list[0] || null;

/** A business next to its competitors: scores, history, keyword positions, and the checks where they're ahead. */
async function compareBlock(s, list) {
  const rivals = T.competitorsOf(s.origin, list);
  const all = [s, ...rivals];
  const hist = await Promise.all(all.map((x) => T.scoreHistory(x.origin)));
  const scans = await Promise.all(all.map((x) => latestScan(x.origin)));
  const pos = await Promise.all(all.map((x) => T.positionHistory(x.origin)));
  const last = (h) => h[h.length - 1];
  const rows = all.map((x, i) => ({ x, p: last(hist[i]) })).sort((a, b) => (b.p?.overall ?? -1) - (a.p?.overall ?? -1));
  const cell = (n, mine) => `<td class="${n == null || mine == null ? "" : n > mine ? "down" : ""}">${n ?? "–"}</td>`;
  const me = last(hist[0]);
  const cls = ["main", "k1", "k2", "k3", "k4"];
  const chart = T.lineChart(all.slice(0, 5).map((x, i) => ({ name: x.name, cls: cls[i], points: hist[i].map((p) => ({ t: p.t, v: p.overall })) })), { label: "Overall score: you and competitors" });
  const kws = [...new Set([...s.keywords, ...pos[0].map((p) => p.q)])].slice(0, 15);
  const posOf = (i, q) => { const r = [...pos[i]].reverse().find((p) => p.q === q); return r ? (r.pos ? "#" + r.pos : "–") : "?"; };
  // Check-level gaps from the latest full scans: where a competitor scores 20+ points higher on a check.
  const mine = scans[0] ? Object.fromEntries(scans[0].results.map((r) => [r.id, r])) : {};
  const gaps = [];
  scans.slice(1).forEach((sc, i) => sc && sc.results.forEach((r) => { const m = mine[r.id];
    if (m && r.ratio != null && m.ratio != null && r.ratio - m.ratio >= 0.2) gaps.push({ id: r.id, name: r.name, who: rivals[i].name, them: r.ratio, you: m.ratio, gain: m.gain || 0, tip: m.tip }); }));
  const byCheck = Object.values(gaps.reduce((a, g) => { (a[g.id] ||= { ...g, who: [] }).who.push(g.who); return a; }, {})).sort((a, b) => b.who.length - a.who.length || b.gain - a.gain);
  v.cmp = { s, rivals, byCheck, me };
  const theirs = rows.filter(({ x }) => x.origin !== s.origin).map(({ p }) => p?.overall).filter((n) => n != null);
  const ahead = me?.overall != null && theirs.length && theirs.every((n) => n <= me.overall);
  return `${await bigRivalsBlock(s, list)}<h2 class="sec">You vs competitors <small>${rivals.length}</small></h2>
    ${ahead ? `<p class="verdict">${esc(s.name)} scores ${me.overall}, at or above every tracked competitor (best of theirs ${Math.max(...theirs)}). ${OFF_PAGE}</p>` : ""}
    ${rivals.length ? `<table class="mini"><tr><th>Site</th><th>Overall</th><th>SEO</th><th>AEO</th><th>GEO</th></tr>${rows.map(({ x, p }) => `<tr class="${x.origin === s.origin ? "me" : ""}"><td>${esc(x.name)}</td>${x.origin === s.origin ? `<td>${p?.overall ?? "–"}</td><td>${p?.seo ?? "–"}</td><td>${p?.aeo ?? "–"}</td><td>${p?.geo ?? "–"}</td>` : cell(p?.overall, me?.overall) + cell(p?.seo, me?.seo) + cell(p?.aeo, me?.aeo) + cell(p?.geo, me?.geo)}</tr>`).join("")}</table>
      ${hist.some((h) => h.length) ? chart : ""}
      ${byCheck.length ? `<h2 class="sec">Where they're ahead</h2><div class="list">${byCheck.slice(0, 10).map((g) => `<div class="factor"><span class="dot s-fail"></span><div><b>${esc(g.name)}</b><small>${esc(g.who.join(", "))} ${g.who.length === 1 ? "beats" : "beat"} you here${g.gain ? ` · +${g.gain} pts for you` : ""}</small>${g.tip ? `<p>${esc(g.tip)}</p>` : ""}</div></div>`).join("")}</div>
        <div class="btns stack"><button id="cmpcopy" class="primary">Copy fix prompt</button></div>` : scans.slice(1).some(Boolean) ? `<p class="lede">No check where a competitor is clearly ahead. Compare search positions below and use Compete for single searches.</p>` : `<p class="lede">Rescan to compare check by check.</p>`}
      ${kws.length ? fold("Search positions side by side", kws.length, `<table class="mini"><tr><th>Keyword</th>${all.map((x) => `<th>${esc(x.name.slice(0, 14))}</th>`).join("")}</tr>${kws.map((q) => `<tr><td>${esc(q)}</td>${all.map((_, i) => `<td>${posOf(i, q)}</td>`).join("")}</tr>`).join("")}</table>`) : ""}
      <div class="btns stack"><button id="rescangroup" class="run">Rescan ${esc(s.name)} and ${rivals.length} competitor${rivals.length === 1 ? "" : "s"}</button></div>`
    : `<p class="lede">No competitors linked yet. Add one, or use “+ Track” on a Google results page in Compete.</p>`}
    <div class="btns"><button id="addcomp">Add a competitor</button></div>`;
}

/** The biggest competitors, from the area map, the business audit and the ones you track, with a plan for each. */
async function bigRivalsBlock(s, list) {
  const o = s.origin, d = await chrome.storage.local.get(["area:" + o, "baudit:" + o, "binfo:" + o, "rivals:" + o]), tracked = T.competitorsOf(o, list), said = d["rivals:" + o] || {};
  const big = bigRivals({ origin: o, area: d["area:" + o], audit: d["baudit:" + o], tracked, not: said.not || [], own: list.filter((x) => T.isOwned(x) && x.origin !== o).flatMap((x) => [x.origin, x.name]) });
  const last = async (x) => (x ? (await history(x + "/", "site")).list[0] || null : null), scans = Object.fromEntries(await Promise.all(big.filter((x) => x.origin).map(async (x) => [x.origin, await last(x.origin)])));
  const base = { area: d["area:" + o], audit: d["baudit:" + o], scan: await last(o) }, ctx = (x) => ({ theirs: scans[x.origin] || null, study: said.study?.[x.origin] || null });
  v.big = { o, big, base, ctx, biz: d["binfo:" + o] || {} };
  return bigRivalsHtml(big, base, ctx, { busy: v.studying?.of === o ? v.studying.text : null, open: v.brOpen || null });
}
function bindBigRivals(el, s) {
  const b = v.big; if (!b || b.o !== s.origin) return;
  const each = (k, fn) => el.querySelectorAll(`[data-br-${k}]`).forEach((x) => (x.onclick = () => { const r = b.big[+x.getAttribute(`data-br-${k}`)]; if (r) fn(r); }));
  const again = () => { if (v.detail === s.origin && document.body.dataset.mode === "track") renderSiteDetail(s.origin); };
  const save = async (change) => { const k = "rivals:" + s.origin, was = (await chrome.storage.local.get(k))[k] || {}; await chrome.storage.local.set({ [k]: { list: {}, ...was, ...change(was) } }); };
  el.querySelectorAll("[data-br]").forEach((d) => (d.ontoggle = () => { if (d.open) v.brOpen = d.dataset.br; else if (v.brOpen === d.dataset.br) v.brOpen = null; }));
  each("copy", (x) => ui.copy(beatPrompt({ name: s.name, origin: s.origin }, x, b.base, b.ctx(x)), "Plan copied"));
  each("track", async (x) => { await T.trackSite(x.origin, x.name, "competitor", s.origin); ui.toast(`Tracking ${x.name} as a competitor`); again(); });
  each("not", async (x) => { await save((r) => ({ not: [...new Set([...(r.not || []), ...(x.origin ? [x.origin] : []), x.name])] })); ui.toast(`${x.name} won't be suggested again`); again(); });
  each("study", async (x) => {
    if (v.studying) return;
    // The pages that link to them are on any website, so reading them needs access to all sites.
    if (!(await access(["https://*/*", "http://*/*"], "Reading their pages and the websites that link to them needs access to all sites. Press the button again and choose Allow."))) return;
    const say = (t) => { if (v.studying) v.studying.text = t; const p = $("brprog"); if (p) p.lastChild.textContent = t; };
    v.studying = { of: s.origin, text: "Starting…" }; v.brOpen = x.origin; again();
    try {
      const town = locationsOf(b.biz)[0] || b.base.area?.home?.label || "";
      const st = await studyRival({ name: x.name, origin: x.origin, town }, { name: b.biz.name || s.name, origin: s.origin, town }, { onProgress: say, search: async (qs) => { const { results } = await K.googleSearch(qs, { onProgress: say }); return qs.map((q) => results.find((r) => r.q === q) || { q, serp: null }); } });
      if (!st.pages && !st.links) throw new Error(`Couldn't read ${hostOf(x.origin)} or Google. Try again later.`);
      await save((r) => ({ study: { ...(r.study || {}), [x.origin]: st } })); ui.toast(`${x.name}: done`);
    } catch (e) { ui.toast(String(e.message || e)); }
    finally { v.studying = null; again(); }
  });
}

function comparePrompt(c) {
  return `Help ${c.s.name} (${c.s.origin}) catch up with its competitors: ${c.rivals.map((r) => `${r.name} (${r.origin})`).join(", ")}.
Latest SEO God Mode whole-site scores: ${c.s.name} ${c.me?.overall ?? "?"}/100. Checks where competitors score clearly higher (OBSERVED):
${c.byCheck.map((g, i) => `${i + 1}. ${g.name}: ${g.who.join(", ")} ahead; worth about +${g.gain} pts. ${g.tip || ""}`).join("\n")}
Once these are done, the website side is as strong as theirs; the next biggest wins are more Google reviews, a stronger Google Business Profile and links from other websites.
Learn from what they do, but write our own content from our real facts; never copy their text, photos, reviews or claims. Use [CONFIRM: ...] for anything you'd have to guess. Verify the live site after each change.`;
}

async function renderSiteDetail(origin) {
  const el = $("view");
  const list = await T.trackedSites();
  const s = list.find((x) => x.origin === origin);
  const owned = list.filter((x) => T.isOwned(x) && x.origin !== origin);
  const h = await T.scoreHistory(origin), pos = await T.positionHistory(origin);
  const ranks = await rankings(origin);
  const kws = [...new Set([...ranks.map((r) => r.q), ...s.keywords])];
  const byQ = Object.fromEntries(ranks.map((r) => [r.q, r]));
  const maxPos = Math.max(10, ...pos.map((p) => p.pos || 0));
  const topK = ranks.filter((r) => r.pos).slice(0, 5).map((r) => r.q);
  const cls = ["main", "k1", "k2", "k3", "k4"];
  const of = s.competitorOf && list.find((x) => x.origin === s.competitorOf);
  const lastScan = h[h.length - 1];
  el.innerHTML = `<nav class="crumb"><button class="back" id="back">‹ Track</button><span>${esc(s.name)}</span></nav>
    <div class="hero"><div><b>${esc(s.name)}</b><small>${esc(T.ROLES[s.role])}${of ? ` of <button class="linkish" id="goof">${esc(of.name)}</button>` : ""} · since ${when(s.addedAt)}</small>
      <small><a href="${esc(origin)}/" target="_blank" rel="noopener">${esc(hostOf(origin))}</a></small></div>
      <div class="bignum ${status(lastScan?.overall)}"><b>${lastScan?.overall ?? "–"}</b><span>${lastScan ? "overall, " + ago(lastScan.t) : "not scanned"}</span></div></div>
    <div class="btns"><button id="rescan1" class="primary run">Rescan now</button>${T.isOwned(s) ? `<button id="monthly">Monthly report</button>` : ""}<button id="opensite">Open site</button><button id="editbtn">Edit</button><button id="removesite" class="danger">Stop tracking</button></div>
    ${T.isOwned(s) ? movesHtml(await siteMoves(s)) : ""}
    <div id="removebox"></div>
    <div id="monthbox"></div>
    ${T.isOwned(s) ? `<h2 class="sec">Google Search Console <small id="gscwhen"></small></h2><div id="gscbox"></div>` : ""}
    <div id="editbox" ${v.editing === origin ? "" : "hidden"}><div class="field"><label for="rename">Name</label><input id="rename" class="search" value="${esc(s.name)}"></div>
      ${roleSelect("editrole", s.role, owned, s.competitorOf)}<div class="btns"><button id="saverole" class="primary">Save</button></div></div>
    <h2 class="sec">Score history <small>${h.length} scan${h.length === 1 ? "" : "s"}</small></h2>
    ${T.lineChart([{ name: "Overall", cls: "main", points: h.map((p) => ({ t: p.t, v: p.overall })) }, { name: "SEO", cls: "k1", points: h.map((p) => ({ t: p.t, v: p.seo })) },
      { name: "AEO", cls: "k2", points: h.map((p) => ({ t: p.t, v: p.aeo })) }, { name: "GEO", cls: "k3", points: h.map((p) => ({ t: p.t, v: p.geo })) }], { label: "Score history" })}
    <h2 class="sec">What it ranks for <small>lower is better</small></h2>
    ${topK.length ? T.lineChart(topK.map((q, i) => ({ name: q, cls: cls[i], points: pos.filter((p) => p.q === q).map((p) => ({ t: p.t, v: p.pos })) })), { min: 1, max: maxPos, invert: true, label: "Keyword positions" }) : ""}
    ${kws.length ? `<div class="btns"><button id="checkall" class="primary">Check ${kws.length > 1 ? `all ${Math.min(kws.length, CHECK_MAX)} keywords` : "this keyword"} on Google</button></div><p id="kwstatus" class="lede" hidden></p>` : ""}
    ${kws.length ? `<table class="mini ranks"><tr><th>Search</th><th>Now</th><th></th><th></th><th></th></tr>${kws.map((q) => { const r = byQ[q]; const d = r?.pos && r?.prev ? r.prev - r.pos : null;
      return `<tr><td>${esc(q)}</td><td class="num ${posCls(r?.pos)}">${r ? (r.pos ? "#" + r.pos : "–") : "?"}${r?.biz && r.biz < r.pos ? `<small class="muted" title="Forums, directories and big stores above you aren't counted">#${r.biz} of businesses</small>` : ""}</td><td class="num ${d > 0 ? "up" : d < 0 ? "down" : ""}">${d ? (d > 0 ? "▲" : "▼") + Math.abs(d) : ""}</td><td><button class="linkish" data-checkkw="${esc(q)}" title="Search “${esc(q)}” on Google now and update the position">Check</button></td><td><button class="kwdel" data-delkw="${esc(q)}" title="Stop tracking “${esc(q)}”" aria-label="Stop tracking ${esc(q)}">×</button></td></tr>`; }).join("")}</table>`
      : `<p class="lede">No searches yet. Search one on Google, or add keywords below.</p>`}
    <form id="kwadd" class="field"><label for="kwnew">Add keywords (comma separated)</label><div class="row2"><input id="kwnew" class="search" placeholder="roof repair york pa, metal roofing"><button>Add</button></div></form>
    <p class="unknowns">“?” not checked yet, “–” not in the results shown. Check searches Google in a background tab, one keyword every few seconds, only when you press it. Searching on Google yourself updates positions too. Results vary by location.</p>
    ${await kwReportBlock(origin)}
    <h2 class="sec">Hosting and tech</h2><div id="techout"><p class="lede">Looking it up…</p></div>
    ${T.isOwned(s) ? await compareBlock(s, list) : ""}
    ${h.length ? fold("All scans", h.length, `<table class="mini"><tr><th>Date</th><th>Overall</th><th>SEO</th><th>AEO</th><th>GEO</th><th>Pages</th></tr>${[...h].reverse().slice(0, 30).map((p) => `<tr><td>${when(p.t)}</td><td>${p.overall}</td><td>${p.seo}</td><td>${p.aeo}</td><td>${p.geo}</td><td>${p.pages ?? ""}</td></tr>`).join("")}</table>`) : ""}`;
  bindRole("editrole");
  bindMoves(el, () => renderSiteDetail(origin));
  $("back").onclick = () => { v.detail = null; renderTrack(ui); };
  // Remembered, so a scan finishing in the background (which redraws this page) doesn't close it.
  $("editbtn").onclick = () => { v.editing = v.editing === origin ? null : origin; $("editbox").hidden = v.editing !== origin; };
  const go = $("goof"); if (go) go.onclick = () => { v.detail = of.origin; renderSiteDetail(of.origin); };
  $("saverole").onclick = async () => { const role = $("editrole").value;
    await T.renameSite(origin, $("rename").value); await T.setRole(origin, role, T.canLink(role) ? $("editrole-of").value || null : null); v.editing = null; ui.toast("Saved"); renderSiteDetail(origin); };
  $("rescan1").onclick = () => rescan([origin]);
  const rg = $("rescangroup"); if (rg) rg.onclick = () => rescan([origin, ...T.competitorsOf(origin, list).map((r) => r.origin)]);
  const cc = $("cmpcopy"); if (cc) cc.onclick = () => ui.copy(comparePrompt(v.cmp), "Fix prompt copied");
  const ac = $("addcomp"); if (ac) ac.onclick = () => startWizard({ role: "competitor", of: origin, back: origin });
  bindBigRivals(el, s);
  $("opensite").onclick = () => chrome.tabs.create({ url: origin + "/" });
  $("kwadd").onsubmit = async (e) => { e.preventDefault(); await T.setKeywords(origin, [...s.keywords, ...$("kwnew").value.split(",")]); renderSiteDetail(origin); };
  $("removesite").onclick = () => confirmRemove($("removebox"), origin, s.name, () => { v.detail = null; renderTrack(ui); });
  const ca = $("checkall"); if (ca) ca.onclick = () => checkKeywords(origin, kws.slice(0, CHECK_MAX));
  el.querySelectorAll("[data-checkkw]").forEach((b) => (b.onclick = () => checkKeywords(origin, [b.dataset.checkkw])));
  el.querySelectorAll("[data-checknew]").forEach((b) => (b.onclick = async () => { const q = b.dataset.checknew; await T.setKeywords(origin, [...s.keywords, q]); checkKeywords(origin, [q]); }));
  el.querySelectorAll("[data-trackkw]").forEach((b) => (b.onclick = async () => { await T.setKeywords(origin, [...s.keywords, b.dataset.trackkw]); ui.toast(`Tracking “${b.dataset.trackkw}”`); renderSiteDetail(origin); }));
  const kp = $("kwprompt"); if (kp) kp.onclick = async () => ui.copy(K.keywordPrompt(origin, await K.getReport(origin)), "Fix prompt copied");
  el.querySelectorAll("[data-delkw]").forEach((b) => (b.onclick = async () => { await T.removeKeyword(origin, b.dataset.delkw); ui.toast(`Stopped tracking “${b.dataset.delkw}”`); renderSiteDetail(origin); }));
  showTech($("techout"), origin);
  if ($("gscbox")) drawGsc(origin);
  if ($("monthly")) $("monthly").onclick = () => ($("monthbox").innerHTML ? ($("monthbox").innerHTML = "") : monthlyReport(s, list));
}

/** Search Console numbers for one business: charts and lists, or how to get them. */
async function drawGsc(origin) {
  const box = $("gscbox"); if (!box) return;
  const d = await chrome.storage.local.get(["gsc:" + origin, "gscState"]), g = d["gsc:" + origin], on = await gsc.email(), why = d.gscState?.missing?.[origin] || d.gscState?.error;
  if (!box.isConnected) return;
  if ($("gscwhen")) $("gscwhen").textContent = g ? `read ${ago(g.t)}` : "";
  box.innerHTML = g ? `${on && why ? `<p class="unknowns">Couldn't read newer numbers: ${esc(why)}</p>` : ""}${gscHtml(g, v.gsc || {})}${on ? `<div class="btns"><button id="gscread">Read again</button></div>` : ""}`
    : on ? `<p class="lede">${why ? esc(why) : "Not read yet."}</p>${why && /added|Add it/.test(why) ? `<p class="unknowns">The address to add: <b class="gmail">${esc(on)}</b></p>` : ""}<div class="btns"><button id="gscread" class="primary">${why ? "Try again" : "Read the numbers"}</button></div>`
    : `<p class="lede">Connect it to see real clicks, how often Google shows this site, and to be told when a page drops.</p><div class="btns"><button id="gscgo" class="primary">Connect Search Console</button></div>`;
  bindGsc(box, (p) => { v.gsc = { ...v.gsc, ...p }; drawGsc(origin); });
  const go = $("gscgo"); if (go) go.onclick = async () => { document.querySelector('#mode [data-mode="google"]').click(); for (let i = 0; i < 20 && !$("gscsetup"); i++) await new Promise((r) => setTimeout(r, 50)); $("gscsetup")?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const rd = $("gscread"); if (rd) rd.onclick = async () => { rd.disabled = true; rd.textContent = "Reading…"; await refreshGsc({ force: true, only: origin }); if (v.detail === origin && box.isConnected) renderSiteDetail(origin); };
}

/** The monthly client report: pick the month, add a note, then a PDF to send or a web page to open. */
async function monthlyReport(s, list) {
  const o = s.origin, box = $("monthbox");
  await keepLog().catch(() => {});
  const got = await chrome.storage.local.get(["gsc:" + o, "log:" + o, "area:" + o, "ai:" + o, "reportBy"]);
  const d = { site: s, trend: await T.scoreHistory(o), kwpos: await T.positionHistory(o), gsc: got["gsc:" + o] || null, log: got["log:" + o] || [], area: got["area:" + o] || null, ai: got["ai:" + o] || null, moves: await siteMoves(s, { hidden: {} }),
    rivals: await Promise.all(T.competitorsOf(o, list).map(async (r) => ({ name: r.name, trend: await T.scoreHistory(r.origin) }))) };
  const months = monthsWith(d);
  if (!months.length) return ui.notice("Scan the site first, so there is something to report.");
  box.innerHTML = `<div class="upd"><h2 class="sec first">Monthly report</h2>${reportForm(months, months[0], { by: got.reportBy })}
    <div class="btns"><button id="crpdf" class="primary">Save as PDF</button><button id="crhtml">Save as web page</button><button id="crno">Close</button></div></div>`;
  const make = () => { const by = $("crby").value.trim(); chrome.storage.local.set({ reportBy: by }); return [monthData(d, $("crm").value), { by, note: $("crnote").value }]; };
  $("crno").onclick = () => (box.innerHTML = "");
  $("crhtml").onclick = () => { const [x, opts] = make(); ui.download(reportHtml(x, opts), reportFile(s, x.m, "html"), "text/html"); };
  $("crpdf").onclick = async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = "Making the PDF…";
    try { const [x, opts] = make(); ui.download(await reportPdf(x, opts), reportFile(s, x.m, "pdf"), "application/pdf"); ui.toast("Saved the report"); } catch (err) { ui.notice(esc(err.message || err)); }
    b.disabled = false; b.textContent = "Save as PDF"; };
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

const CHECK_MAX = 15;

/**
 * Press Check: search the keywords on Google (background tab), record the positions, then compare the pages for the
 * keywords not in the top 3 and suggest new ones. Asks for Google (to search) and other sites (to compare) in one go.
 */
async function checkKeywords(origin, qs) {
  if (v.checking) return;
  const want = [...GOOGLE, "https://*/*", "http://*/*"];
  if (!(await chrome.permissions.contains({ origins: want }))) await chrome.permissions.request({ origins: want }).catch(() => false);
  if (!(await chrome.permissions.contains({ origins: GOOGLE }))) return ui.notice("Checking needs access to google.com to read the results. Press Check again and choose Allow.");
  const canRead = await chrome.permissions.contains({ origins: ["https://*/*", "http://*/*"] });
  v.checking = true;
  const say = (t) => { const st = $("kwstatus"); if (st) { st.hidden = false; st.textContent = t; } };
  document.querySelectorAll("#checkall, [data-checkkw], [data-checknew]").forEach((b) => (b.disabled = true));
  document.body.classList.add("busy");
  try {
    const { results, blocked } = await K.searchKeywords(qs, { origin, onProgress: say });
    if (results.some((r) => !r.error)) await K.buildReport(origin, results, { canRead, onProgress: say });
    if (blocked) ui.notice("Google is showing a robot check in the tab that just opened. Solve it there, then press Check again.");
    const done = results.filter((r) => !r.error);
    ui.toast(done.length === 1 ? `“${done[0].q}”: ${done[0].pos ? "#" + done[0].pos : "not in the top " + done[0].of}` : `Checked ${done.length} keyword${done.length === 1 ? "" : "s"}`);
  } catch (e) { ui.notice(esc(e.message || e)); }
  finally {
    v.checking = false; document.body.classList.remove("busy");
    if (document.body.dataset.mode === "track" && v.detail === origin && !v.editing) renderSiteDetail(origin);
  }
}

/** The saved keyword report: where the site is top 3 and where it isn't, why, a fix prompt, and new keywords to try. */
async function kwReportBlock(origin) {
  const r = await K.getReport(origin);
  if (!r?.rows.length) return "";
  const by = { top: [], close: [], behind: [] };
  r.rows.forEach((x) => by[K.group(x.pos)].push(x));
  const sortPos = (a, b) => (a.pos ?? 99) - (b.pos ?? 99);
  const tops = (x) => x.top.map((t) => `#${t.position} ${esc(t.host)}`).join(", ");
  const weak = [...by.close, ...by.behind].sort(sortPos);
  const cls = { close: "s-part", behind: "s-fail" };
  return `<h2 class="sec">Keyword report <small>checked ${esc(when(r.t))}</small></h2>
    <div class="kwsum"><span class="s-pass"><b>${by.top.length}</b> top 3</span><span class="s-part"><b>${by.close.length}</b> page 1</span><span class="s-fail"><b>${by.behind.length}</b> not on page 1</span></div>
    ${by.top.length ? `<p class="lede"><b>Ranking well:</b> ${by.top.sort(sortPos).map((x) => `“${esc(x.q)}” #${x.pos}`).join(", ")}.</p>` : ""}
    ${weak.length ? `<div class="list">${weak.map((x) => `<div class="factor"><span class="dot ${cls[K.group(x.pos)]}"></span><div>
      <b>${esc(x.q)} · ${x.pos ? "#" + x.pos : "not in the top " + (x.of || 10)}</b>
      <small>Top: ${tops(x)}${x.score != null ? ` · on-page ${x.score} vs ${(x.others || []).join(", ") || "–"}` : ""}</small>
      ${x.verdict ? `<p>${esc(x.verdict)}</p>` : ""}
      ${x.gaps?.length ? `<ul class="kwgaps">${x.gaps.map((g) => `<li><b>${esc(g.label)}</b> (you ${esc(g.mine)}, them ${esc(g.them.join(" / ") || "–")}): ${esc(g.fix)}</li>`).join("")}</ul>`
        : x.error ? `<p>Couldn't compare the pages (${esc(x.error)}).</p>` : x.score == null ? `<p>Allow reading other websites (press Check again and choose Allow) to see what the top pages do differently.</p>` : ""}
    </div></div>`).join("")}</div>` : `<p class="lede">Every checked keyword is in the top 3.</p>`}
    <div class="btns stack"><button id="kwprompt" class="primary">Copy fix prompt</button></div>
    ${r.ideas.length ? `<h2 class="sec">New keywords to try <small>from Google's questions and related searches</small></h2>
      <ul class="ideas">${r.ideas.map((x) => `<li><span>${esc(x.q)} <small>${x.kind === "question" ? "question" : "related"}</small></span><span class="acts">
        <button class="linkish" data-checknew="${esc(x.q)}">Check</button><button class="linkish" data-trackkw="${esc(x.q)}">+ Track</button></span></li>`).join("")}</ul>` : ""}`;
}

/** Hosting and tech for a site, into el. Asks for access only when the user presses the button. */
export async function showTech(el, origin) {
  if (!el) return;
  if (!(await chrome.permissions.contains({ origins: siteOrigins(origin + "/") }))) {
    el.innerHTML = `<button id="techgo">Look up hosting and tech</button>`;
    el.querySelector("#techgo").onclick = async () => { if (await chrome.permissions.request({ origins: siteOrigins(origin + "/") })) showTech(el, origin); };
    return;
  }
  const t = await techProfile(origin + "/");
  if (!el.isConnected) return;
  el.innerHTML = techBlock(t, esc) + `<p class="unknowns">From the homepage's headers and code, and public DNS records (looked up at dns.google). “Probably” is inferred.</p>`;
}

// ====================================================================== SETTINGS (On Google, reminders, updates, data)
export async function renderGoogle(helpers) {
  ui = helpers;
  const el = $("view");
  const s = await getSettings();
  const registered = await overlayRegistered();
  const notifyOk = await chrome.permissions.contains({ permissions: ["notifications"] });
  const tog = (id, on, title, desc, disabled = false) => `<label class="settog"><span><b>${title}</b><small>${desc}</small></span><input type="checkbox" role="switch" id="${id}" ${on ? "checked" : ""} ${disabled ? "disabled" : ""}></label>`;
  el.innerHTML = `<h2 class="sec first">On Google</h2>
    <p class="lede">Search anything and each result gets a hover card: a quick rating, the keywords that page targets, why it shows up, and its hosting. Your businesses, clients and competitors are labelled with their position.</p>
    <div class="settings">
      ${tog("s-overlay", s.overlay && registered, "Show on Google results", "Labels, hover cards and a button that opens the full comparison. Needs access to google.com and the sites you hover.")}
      ${tog("s-hover", s.hover, "Hover cards", "Quick rating, keywords, why it shows, hosting and gaps for the result under your mouse.", !s.overlay)}
      ${tog("s-pos", s.autoPositions, "Record my positions", "Every Google search saves where your tracked sites rank.", !s.overlay)}
    </div>
    <div class="btns"><button id="trygoogle">Try it on Google</button></div>
    <h2 class="sec">Reminders</h2>
    <div class="settings">
      ${tog("s-notify", s.notify && notifyOk, "Notify me", "When one of your sites is down, a town or keyword drops, a new version is out, or a rescan is due. The icon shows a badge too.")}
      ${tog("s-watch", s.watch, "Watch my websites", "Opens each business's and client's homepage every 6 hours while Chrome is open. Says if one is down or hidden from Google.")}
      <label class="settog"><span><b>Rescan reminder</b><small>When a tracked site hasn't been scanned for</small></span>
        <select id="s-days" class="search">${[3, 7, 14, 30].map((d) => `<option value="${d}" ${d === s.rescanDays ? "selected" : ""}>${d} days</option>`).join("")}</select></label>
    </div>
    <h2 class="sec" id="gscsetup">Google Search Console</h2><div id="gscconnect"></div>
    <h2 class="sec">Sync with your phone</h2><div id="syncbox"></div>
    <div id="updatecard"></div>
    <h2 class="sec">Your data</h2><div class="btns"><button id="export">Export history</button><label class="btn">Import history<input id="import" type="file" accept="application/json" hidden></label></div>
    <p class="unknowns">History is saved in Chrome on this computer and survives updates. Export it to back it up or move it to another computer.</p>
    <div class="btns"><button id="deleteall" class="danger">Delete all tracked sites and history</button></div><div id="deletebox"></div>`;
  $("s-overlay").onchange = async (e) => {
    if (e.target.checked && !(await access([...GOOGLE, ...ALL_SITES], "Turning this on needs access to Google and the sites you hover. Turn it on again and choose Allow."))) { e.target.checked = false; return; }
    await saveSettings({ overlay: e.target.checked });
    const on = await syncOverlay(e.target.checked).catch((err) => { ui.notice(esc(err.message || err)); return false; });
    ui.toast(on ? "On. Search on Google to see it" : "Off");
    renderGoogle(ui);
  };
  $("s-hover").onchange = (e) => saveSettings({ hover: e.target.checked });
  $("s-pos").onchange = (e) => saveSettings({ autoPositions: e.target.checked });
  $("s-notify").onchange = async (e) => {
    if (e.target.checked && !(await chrome.permissions.request({ permissions: ["notifications"] }))) { e.target.checked = false; return; }
    await saveSettings({ notify: e.target.checked });
  };
  $("s-watch").onchange = async (e) => { await saveSettings({ watch: e.target.checked }); runWatch().catch(() => {}); };
  $("s-days").onchange = (e) => saveSettings({ rescanDays: Number(e.target.value) });
  $("trygoogle").onclick = async () => { const me = await mySite(); const kw = me?.keywords?.[0] || v.detected[me?.origin]?.keywords?.[0]?.keyword || "seo audit";
    const tab = await ui.activeTab(); chrome.tabs.update(tab.id, { url: "https://www.google.com/search?q=" + encodeURIComponent(kw) }); };
  $("export").onclick = async () => ui.download(await T.exportAll(), `seo-god-mode-history-${new Date().toISOString().slice(0, 10)}.json`, "application/json");
  $("import").onchange = async (e) => { const f = e.target.files[0]; if (!f) return;
    try { const n = await T.importAll(await f.text()); ui.toast(`Imported ${n} item${n === 1 ? "" : "s"}`); } catch (err) { ui.notice(esc(err.message)); } };
  $("deleteall").onclick = () => {
    const box = $("deletebox");
    box.innerHTML = `<div class="confirm"><p><b>Delete every tracked site and all history?</b> Scores, positions and saved scans go. Settings stay. Export first if you might want it back.</p><div class="btns"><button id="delyes" class="danger solid">Delete everything</button><button id="delno">Cancel</button></div></div>`;
    box.querySelector("#delno").onclick = () => (box.innerHTML = "");
    box.querySelector("#delyes").onclick = async () => { await T.deleteAll(); v.detail = null; ui.toast("Deleted all tracking data"); box.innerHTML = ""; };
  };
  renderUpdateCard($("updatecard"));
  renderSync($("syncbox"));
  renderGscSetup();
}

/** Connect Search Console: pick the key file, then see which sites it can read. */
async function renderGscSetup() {
  const box = $("gscconnect"), email = await gsc.email(); if (!box) return;
  const { gscState } = await chrome.storage.local.get("gscState"), owned = (await T.trackedSites()).filter(T.isOwned), miss = gscState?.missing || {};
  box.innerHTML = connectHtml(email) + (email ? `${gscState?.error ? `<p class="lede">${esc(gscState.error)}</p>` : ""}${owned.length && gscState && !gscState.error ? `<ul class="gsites">${owned.map((s) => `<li><span class="dot ${miss[s.origin] ? "s-fail" : "s-pass"}"></span><span><b>${esc(s.name)}</b>${miss[s.origin] ? `<small>${esc(miss[s.origin])}</small>` : ""}</span></li>`).join("")}</ul>` : ""}` : "");
  const read = async () => { ui.toast("Reading Search Console…"); const b = $("gscnow"); if (b) { b.disabled = true; b.textContent = "Reading…"; } const r = await refreshGsc({ force: true }); await keepLog().catch(() => {}); if ($("gscconnect")) renderGscSetup(); if (r?.read) ui.toast(`Read ${r.read} site${r.read === 1 ? "" : "s"}`); };
  const f = $("gscfile"); if (f) f.onchange = async () => { const file = f.files[0]; if (!file) return; try { await gsc.connect(await file.text()); ui.notice(""); await renderGscSetup(); read(); } catch (e) { f.value = ""; ui.notice(esc(e.message || e)); } };
  if ($("gsccopy")) $("gsccopy").onclick = () => ui.copy(email, "Address copied");
  if ($("gscnow")) $("gscnow").onclick = read;
  if ($("gscoff")) $("gscoff").onclick = async () => { await gsc.disconnect(); ui.toast("Disconnected. Saved numbers stay"); renderGscSetup(); };
}

/** Two-step remove for a tracked site: the first click shows what goes, the second deletes it. */
function confirmRemove(box, origin, name, done) {
  const keep = box.innerHTML;
  const panel = document.createElement("div");
  panel.className = "confirm";
  panel.innerHTML = `<p><b>Stop tracking ${esc(name)}?</b> Its score history, keyword positions and saved scans are deleted. Competitors linked to it stay, unlinked.</p><div class="btns"><button class="danger solid" data-yes>Stop tracking and delete</button><button data-no>Cancel</button></div>`;
  if (box.classList.contains("tcard")) { box.innerHTML = ""; box.append(panel); } else box.replaceChildren(panel);
  panel.querySelector("[data-no]").onclick = () => { if (box.classList.contains("tcard")) done(); else box.innerHTML = keep; };
  panel.querySelector("[data-yes]").onclick = async () => { await T.untrackSite(origin); ui.toast(`Stopped tracking ${name}`); done(); };
}

// ====================================================================== updates
/** Update status. "Check again" asks GitHub (skipping the cache) and recounts sites due a rescan, right here in the panel. */
export const APP_DL = "https://github.com/F0rger123/CLAUDE-SEO-GOD-MODE/releases/download/android-app/SEO-God-Mode.apk";

/**
 * Settings: sync with the Android app using a sync code (no account, no email needed). An account (username +
 * password, no email) is optional and only remembers the code, so signing in on another device finds the same sites.
 * mode: "" (start), "join" (type a code) or "account" (sign in or create an account).
 */
let pairPoll = null;
async function renderSync(el, mode = "") {
  if (!el) return;
  const s = await cloud.current();
  const { syncStatus: st, accountAgain } = await chrome.storage.local.get(["syncStatus", "accountAgain"]);
  // The panel may have moved on while this read storage.
  if (!el.isConnected) return;
  const start = async (msg) => {
    ui.toast(msg);
    const r = await chrome.runtime.sendMessage({ type: "syncStart" });
    if (!r?.ok) ui.notice(esc(r?.error || "Sync failed"));
    renderSync(el);
  };
  if (mode === "account") {
    el.innerHTML = `<p class="lede">${s?.code ? "Save your sync code to an account, so signing in on another computer or your phone finds these sites without the code." : "Sign in to get your sites from another device, or create an account to keep them. Just a username and password: no email."}</p>
      <form id="acctform" class="field"><label for="acctuser">Username</label><input id="acctuser" class="search big" autocomplete="username" autocapitalize="none" spellcheck="false">
        <label for="acctpw">Password (8 characters or more)</label><input id="acctpw" class="search big" type="password" autocomplete="current-password"></form>
      <p class="unknowns">There's no password reset (no email), so keep your password, or your sync code, somewhere safe.</p>
      <div class="btns"><button id="acctin" class="primary">Sign in</button><button id="acctup">Create account</button><button id="syncback">Back</button></div>`;
    const go = async (kind) => {
      try {
        const r = await cloud.account(kind, $("acctuser").value, $("acctpw").value);
        await start(r.switched ? "Signed in. Now showing this account's sites, merged with this computer's" : kind === "signup" ? "Account made. Sync is on" : "Signed in. Sync is on");
      } catch (e) { ui.notice(esc(e.message || e)); }
    };
    $("acctform").onsubmit = (e) => { e.preventDefault(); go("signin"); };
    $("acctin").onclick = () => go("signin");
    $("acctup").onclick = () => go("signup");
    $("syncback").onclick = () => renderSync(el);
    return;
  }
  if (s?.code) {
    const { phoneSeen } = await chrome.storage.local.get("phoneSeen");
    if (!el.isConnected) return;
    el.innerHTML = `<div class="upd on"><p><b>On.</b> ${st?.paused ? esc(st.error) : st?.error ? `Last try failed: ${esc(st.error)}.` : st ? `Last synced ${ago(st.at)}.` : "Syncing…"}</p>
      ${s.user ? `<p>Signed in as <b id="acctname">${esc(s.user)}</b>. Sign in with it on your phone or another computer to see the same sites.</p>` : accountAgain ? `<p id="acctagain">Sync moved to a new online database, and your sites moved with it. To sign in as <b>${esc(accountAgain)}</b> again, press <b>Save to an account</b> and make the account once more.</p>` : ""}
      <h3 class="pairhead">Pair your phone in 3 steps</h3>
      <ol class="steps">
        <li><b>Get the Android app.</b> Scan this with your phone's camera to download it, then open the download and tap Install.
          <details class="fold"><summary>Show the download QR code</summary><div class="pad"><div id="appqr">${qrSvg(APP_DL, "QR code to download the Android app")}</div></div></details></li>
        <li><b>In the app, open Account and press Connect your computer.</b></li>
        <li><b>Press Scan QR code and point your phone at this one.</b> Sites already on the phone come along.
          <div id="syncqr">${qrSvg(s.code, "QR code of your sync code")}</div></li>
      </ol>
      <p id="pairwait" class="pairwait ${phoneSeen ? "done" : ""}">${phoneSeen ? `<b>Your phone is connected.</b> Last seen ${ago(new Date(phoneSeen.at).getTime())}.` : `<i></i>Waiting for your phone…`}</p>
      <p>Your sync code:</p><p class="synccode" id="code">${esc(s.code)}</p>
      <p class="unknowns">Can't scan? In the app, press <b>Type the code instead</b> and type this. It also works in another computer's extension. Anyone with the code can see and change your tracked sites, so keep it private${s.user ? "" : ", and write it down: it's how you get your data back on a new computer (or save it to an account)"}.</p>
      <div class="btns"><button id="copycode" class="primary">Copy code</button><a class="btn" id="mailcode" href="mailto:?subject=${encodeURIComponent("SEO God Mode sync code")}&body=${encodeURIComponent(`My SEO God Mode sync code: ${s.code}\n\nAndroid app: ${APP_DL}`)}">Email it to myself</a>${s.user ? "" : `<button id="acctsave">Save to an account</button>`}<a class="btn" href="${APP_DL}" target="_blank" rel="noopener">Get the Android app</a></div>
      <div class="btns"><button id="syncnow">Sync now</button><button id="syncoff">${s.user ? "Sign out and turn off sync here" : "Turn off sync on this computer"}</button></div>
      <p class="unknowns">Your tracked sites, competitors, keywords, scores, positions, keyword reports and newest whole-site scans are kept in SEO God Mode's online database under this code. Changes go both ways every couple of minutes.</p></div>`;
    $("copycode").onclick = () => ui.copy(s.code, "Sync code copied");
    // While the steps show and the phone hasn't connected yet, sync every few seconds to notice it.
    clearInterval(pairPoll);
    if (!phoneSeen) pairPoll = setInterval(async () => {
      if (!el.isConnected || !$("pairwait")) return clearInterval(pairPoll);
      await chrome.runtime.sendMessage({ type: "syncNow" });
      if ((await chrome.storage.local.get("phoneSeen")).phoneSeen) { clearInterval(pairPoll); ui.toast("Your phone is connected"); renderSync(el); }
    }, 4000);
    if (!s.user) $("acctsave").onclick = () => renderSync(el, "account");
    $("syncnow").onclick = async () => { const r = await chrome.runtime.sendMessage({ type: "syncNow", force: true }); ui.toast(r?.ok ? "Synced" : r?.paused ? "Sync is paused for now" : "Sync failed"); renderSync(el); };
    $("syncoff").onclick = async () => { await chrome.runtime.sendMessage({ type: "syncStop" }); ui.toast("Sync is off here. Your data stays on this computer"); renderSync(el); };
    return;
  }
  el.innerHTML = `<p class="lede">See and add your sites on your phone. Press <b>Pair your phone</b>: it shows 3 short steps and a QR code to scan with the app. No account or email needed.</p>
    ${mode === "join" ? `<form id="syncform" class="field"><label for="synccode">Sync code from your phone (Account in the app) or other computer</label><input id="synccode" class="search big" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"></form>
      <div class="btns"><button id="syncjoin" class="primary">Use this code</button><button id="syncback">Back</button></div>`
    : `<div class="btns"><button id="syncnew" class="primary">Pair your phone</button><button id="syncjoin">I have a code</button><button id="syncacct">Sign in or create account</button><a class="btn" href="${APP_DL}" target="_blank" rel="noopener">Get the Android app</a></div>`}
    <p class="unknowns">Off until you turn it on. Nothing leaves this computer while it's off.</p>`;
  const go = async (code) => {
    try { await cloud.use(code); await start("Sync is on. Sending your sites…"); } catch (e) { ui.notice(esc(e.message || e)); }
  };
  if (mode !== "join") {
    $("syncnew").onclick = () => go(newCode());
    $("syncjoin").onclick = () => renderSync(el, "join");
    $("syncacct").onclick = () => renderSync(el, "account");
    return;
  }
  $("syncback").onclick = () => renderSync(el);
  $("syncform").onsubmit = (e) => { e.preventDefault(); $("syncjoin").click(); };
  $("syncjoin").onclick = () => go($("synccode").value);
}

export async function renderUpdateCard(el, force = false) {
  if (!el) return;
  let due = null;
  if (force) {
    const b = el.querySelector("#upcheck"); if (b) { b.disabled = true; b.textContent = "Checking GitHub…"; }
    const r = await runDaily(true).catch((e) => ({ error: String(e.message || e) }));
    due = r.due || null;
  } else due = (await chrome.storage.local.get("lastDaily")).lastDaily?.due || null;
  const u = await U.checkUpdate(false);
  const checked = u.at ? `Checked ${ago(u.at)}${u.latest ? ` · newest release on GitHub: ${esc(u.latest)}` : ""}.` : "";
  const dueLine = due ? (due.length ? `${due.length} tracked site${due.length === 1 ? " is" : "s are"} due a rescan: ${due.map(esc).join(", ")}.` : "No tracked site is due a rescan.") : "";
  const store = u.installType === "normal";
  if (store) { el.innerHTML = `<h2 class="sec">Updates <small>version ${esc(u.current)}</small></h2><div class="upd"><p>Installed from the Chrome Web Store, so Chrome updates it automatically.${dueLine ? `<br>${dueLine}` : ""}</p></div>`; return; }
  const helper = await U.helperStatus();
  el.innerHTML = `<h2 class="sec">Updates <small>version ${esc(u.current)}</small></h2>
    <div class="upd ${u.available ? "on" : ""}" aria-live="polite"><p>${u.available ? `<b>Version ${esc(u.latest)} is out.</b>` : u.error ? `<b>${esc(u.error)}</b>` : `<b>You're up to date (${esc(u.current)}).</b>`}<br><small class="muted">${checked}</small>${dueLine ? `<br><small class="muted">${dueLine}</small>` : ""}</p>
    <div class="btns">${u.available && helper.installed ? `<button id="upnow" class="primary">Update now</button>` : ""}
      ${u.available && !helper.installed ? `<a class="btn primary" href="${U.ZIP}" target="_blank" rel="noopener">Download update</a>` : ""}
      <button id="upcheck">Check again</button><button id="reload">Reload extension</button></div>
    ${u.available && !helper.installed ? `<p class="unknowns">Manual update: unzip the download over your extension folder (replace files), then press Reload extension. Your history is kept.</p>` : ""}
    ${!helper.installed ? `<details class="fold"><summary>Turn on one-click updates</summary><div class="pad"><p class="lede">One time: ${helper.permission ? "" : "allow the updater, then "}paste this into a terminal (needs Python 3). After that, “Update now” downloads, checks and installs new versions for you.</p>
      ${helper.permission ? `<pre>${esc(U.installCommand())}</pre><button id="copycmd">Copy command</button>` : `<button id="allowhelper" class="primary">Allow the updater</button>`}</div></details>` : `<p class="unknowns">One-click updates are on (${esc(helper.folder || "")}).</p>`}</div>`;
  const b = (id, fn) => { const x = el.querySelector("#" + id); if (x) x.onclick = fn; };
  b("upcheck", async () => { await renderUpdateCard(el, true); ui.toast("Checked for updates"); });
  b("reload", () => chrome.runtime.reload());
  b("copycmd", () => ui.copy(U.installCommand(), "Command copied"));
  b("allowhelper", async () => { if (await U.askHelperPermission()) renderUpdateCard(el); });
  b("upnow", async (ev) => { ev.target.disabled = true; ev.target.textContent = "Downloading and checking…";
    try { const r = await U.runOneClickUpdate(); ui.toast(r.updated ? `Updated to ${r.version}${r.verified ? " (checksum verified)" : ""}. Reloading…` : "Already up to date"); }
    catch (e) { ui.notice(esc(e.message)); ev.target.disabled = false; ev.target.textContent = "Update now"; } });
}

/** Small header banner when an update is out (checked at most once a day). */
export async function updateBanner(el, helpers) {
  ui = ui || helpers;
  const u = await U.checkUpdate().catch(() => null);
  if (!u?.available || u.installType === "normal") { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `Version ${esc(u.latest)} is out. <button class="linkish" id="goupd">Update</button>`;
  el.querySelector("#goupd").onclick = () => helpers.setMode("google").then(() => document.getElementById("updatecard")?.scrollIntoView({ behavior: "smooth" }));
}
