/**
 * SEO God Mode for Android: your tracked sites, scores, positions and competitors, synced with the Chrome extension.
 *  - Opens ready to use and works entirely on the phone, with no computer, account or sync. Sync is optional, in Account:
 *    turn it on, pair with the extension by QR code or sync code, or sign in (username + password, no email). Doing
 *    any of those later keeps the sites already on the phone.
 *  - Sites: everything you track, grouped like the extension's Track view. Paste a link to look it up or add it.
 *  - A site: scores, history, summary and fix prompt from its newest whole-site scan, keyword positions and report,
 *    and its competitors side by side. Add or remove keywords and competitors; change what it is to you.
 *  - Compare: a business next to its competitors, scores and positions.
 *  - Quick add: a client, a website of yours, a competitor (then whose), or a site in general (optionally linked).
 *  - Rate any website right here: the same whole-site crawl, checks and scores as the extension (lib/siterate.js),
 *    with no account or database needed. Scans of tracked sites sync to the extension.
 *  - Check Google positions here too: a browser window on the phone searches each keyword (native.js), then the same
 *    keyword report as the extension: where the site ranks, what to change, new keyword ideas.
 *  - Prospect: pick a trade and a town; the businesses on Google Maps there with weak or no websites, and a message
 *    to send each one (prospect.js).
 *  - Share a link from Chrome or a place from Google Maps into the app and it gets rated.
 *  - A weekly check rescans your businesses and clients and says what changed; a home-screen widget shows the main
 *    business's score; a report picture (before, or before and after) goes to a client in one tap (report.js).
 * Everything is saved on the phone first and synced only if sync is on.
 */
import { setSleep } from "./lib/map.js";
import { cleanCode, EPOCH, makeCloud, mergeReadings, newCode, siteFromRow, siteRow } from "./lib/cloud.js";
import { qrSvg } from "./lib/qr.js";
import { lineChart } from "./lib/track.js";
import { summaryText } from "./lib/summary.js";
import { fixAllPrompt, plainPrompt } from "./lib/prompts.js";
import { areasPrompt, bothPrompt, jobPrompt, movePrompt, townPrompt, websitePrompt } from "./lib/growth.js";
import { bestHtml, bindBest, findBest, townsToCheck } from "./lib/bestareas.js";
import { autopilotHtml, autopilotRows, goalsForm, readGoals, setupPrompt, turnOff, turnOn } from "./lib/autopilot.js";
import { bindTarget, targetHtml } from "./lib/targetarea.js";
import { group, keywordPrompt, mergeReport } from "./lib/kwcheck.js";
import { readGoogle } from "./lib/google.js";
import { addReading } from "./lib/track.js";
import { OFF_PAGE } from "./lib/breakdown.js";
import { rateSite } from "./lib/siterate.js";
import { SB_URL } from "./lib/cloud.js";
import { askChatGPT, cancelBrowse, canKeepRunning, getWatch, setWatch, canLiveUpdate, canScan, canSearch, canWidget, haptic, installNativeFetch, isNative, jobNotice, keepRunning, nap, keptRunning, liveApply, onBack, liveDownload, liveReady, newerBuild, notify, unnotify, onNotificationTap, onShared, onWidgetTap, pinWidget, saveImage, scanQR, searchGoogle, searchMaps, setWidget, shareImage, stopAll, stopKeepRunning, weeklyReminder } from "./native.js";
import { findProspects, pitchText } from "./prospect.js";
import { areaImage, reportImage } from "./report.js";
import { readChat } from "./readers.js";
import { detectBusiness, locationsOf, marketsOf, lookupOnGoogle, mergeBiz, namesBusiness, runBusinessAudit } from "./lib/business.js";
import { sameDomain } from "./lib/compete.js";
import { auditHtml, auditPrompt, bindAudit, bindBizEditor, bizEditor } from "./lib/businessview.js";
import { drawMap, geocode } from "./lib/map.js";
import { bindGsc, connectHtml, gscHtml, makeGsc } from "./lib/gsc.js";
import { keepSaid, logMoves, lookAtRivals, rivalsDue, rivalsOf } from "./lib/rivals.js";
import { askAbout, beatPrompt, bigRivals, bigRivalsHtml, studyRival } from "./lib/bigrivals.js";
import { monthData, monthsWith, reportFile, reportForm, reportPdf } from "./lib/clientreport.js";
import { areaMark, DONE, hideMove, keepWas, LATER, movesFor, movesHtml, freshMoves, newsLine, scanMark, visibleMoves } from "./lib/moves.js";
import { areaSummary, keepTowns, mergeTowns, mentionAt, scanArea, suggestSearches, townNames } from "./lib/localscan.js";
import { checkBusiness } from "./lib/realbiz.js";
import { readUpdates } from "./lib/gupdates.js";
import { placeFromEntity, scoreMapHtml, showScoreMap, withArea } from "./lib/scoremap.js";

installNativeFetch([SB_URL]);

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const when = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : when(new Date(t).toISOString()); };
const status = (n) => (n == null ? "" : n >= 85 ? "s-pass" : n >= 65 ? "s-part" : "s-fail");
const posStatus = (p) => (p == null ? "s-fail" : p <= 3 ? "s-pass" : p <= 10 ? "s-part" : "s-fail");
const ROLES = { mine: "My business", client: "Client", competitor: "Competitor", general: "General" };
const owned = () => [...S.sites.values()].filter((s) => s.role === "mine" || s.role === "client");
const canLink = (role) => role === "competitor" || role === "general";
const competitorsOf = (o) => [...S.sites.values()].filter((s) => s.role === "competitor" && s.competitorOf === o);
const linkedTo = (o) => [...S.sites.values()].filter((s) => s.role === "general" && s.competitorOf === o);
// Links shown in the app only ever open web pages (a synced value can't become a script link).
const safeHref = (u) => (/^https?:\/\//i.test(String(u || "")) ? esc(u) : "#");
const originOf = (raw) => { const u = new URL(/^https?:/i.test(raw.trim()) ? raw.trim() : "https://" + raw.trim()); if (!u.hostname.includes(".")) throw new Error(); return u.origin; };

// ------------------------------------------------------------------ storage: session in localStorage, data in IndexedDB
const cloud = makeCloud({
  load: async () => { try { return JSON.parse(localStorage.getItem("sgm.sync") || "null"); } catch { return null; } },
  save: async (s) => (s ? localStorage.setItem("sgm.sync", JSON.stringify(s)) : localStorage.removeItem("sgm.sync")),
});
const dbp = new Promise((res, rej) => { const r = indexedDB.open("sgm", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idb = async (mode, fn) => { const d = await dbp; return new Promise((res, rej) => { const tx = d.transaction("kv", mode); const q = fn(tx.objectStore("kv")); tx.oncomplete = () => res(q?.result); tx.onerror = () => rej(tx.error); }); };
const getK = (k) => idb("readonly", (s) => s.get(k));
const setK = (k, v) => idb("readwrite", (s) => s.put(v, k));

// Data keys changed since the last save: saving writes only those, not everything every time.
const dirty = new Set();
class DataMap extends Map {
  set(k, v) { dirty.add(k); return super.set(k, v); }
  delete(k) { dirty.add(k); return super.delete(k); }
}
// Every key a site's data is kept under (removed with the site when it stops being tracked).
const SITE_KEYS = ["scan:", "trend:", "kwpos:", "kwreport:", "baudit:", "binfo:", "area:", "geo:", "ai:", "target:", "gsc:", "rivals:", "log:", "best:", "auto:", "autolog:"];
/** Every data record ([key, value]) saved on the phone. */
const allData = async () => { const d = await dbp; return new Promise((res, rej) => {
  const out = [], c = d.transaction("kv").objectStore("kv").openCursor(IDBKeyRange.bound("d:", "d:\uffff"));
  c.onsuccess = () => { const cur = c.result; if (!cur) return res(out); out.push([cur.key.slice(2), cur.value]); cur.continue(); };
  c.onerror = () => rej(c.error);
}); };

// Map lookups wait between calls with the app's native timer, so they keep pace with the screen off.
setSleep(nap);
const S = { sites: new Map(), data: new DataMap(), cursor: { sites: EPOCH, data: EPOCH }, tab: "sites", open: null, lastSync: 0, error: null, busy: false,
  // Changes saved here but not sent yet: site rows by origin, and data keys.
  pending: { sites: {}, keys: [] }, scanning: null, lookup: null };
const trend = (o) => S.data.get("trend:" + o) || [];
const kwpos = (o) => S.data.get("kwpos:" + o) || [];
const scanOf = (o) => S.data.get("scan:" + o) || null;
// Competitors a business audit found (not tracked): their scores and places, so Compare can rank them too.
const AUTO = new Map();
const lastPoint = (o) => { const h = trend(o); return h[h.length - 1] || AUTO.get(o)?.point || null; };
function autoRivals(o) {
  const r = S.data.get("baudit:" + o), a = S.data.get("area:" + o), out = new Map();
  // The business audit's competitors, then the area scan's (newer ratings, and it knows where each one is).
  for (const c of (r?.competitors || []).filter((c) => c.origin && !S.sites.has(c.origin))) {
    AUTO.set(c.origin, { point: c.scores ? { ...c.scores, t: r.t } : null, place: c.place || null });
    out.set(c.origin, { origin: c.origin, name: c.name, auto: true, keywords: [] });
  }
  for (const c of (a?.competitors || []).filter((c) => c.origin && !S.sites.has(c.origin))) {
    const was = AUTO.get(c.origin);
    AUTO.set(c.origin, { point: c.scores ? { ...c.scores, t: a.t } : was?.point || null, place: c.lat != null ? { lat: c.lat, lng: c.lng } : was?.place || null });
    out.set(c.origin, { origin: c.origin, name: c.name, auto: true, keywords: [] });
  }
  return [...out.values()];
}
const latestPos = (o, q) => [...kwpos(o)].reverse().find((r) => r.q === q) || null;

async function loadCache() {
  S.sites = new Map((await getK("sites") || []).map((s) => [s.origin, s]));
  // Saved in one big record before: moved to one record per key, once.
  const old = await getK("data");
  if (old) await idb("readwrite", (st) => { for (const [k, v] of Object.entries(old)) st.put(v, "d:" + k); st.delete("data"); });
  S.data = new DataMap(old ? Object.entries(old) : await allData());
  dirty.clear();
  S.recent = (await getK("recent")) || [];
  S.cursor = (await getK("cursor")) || { sites: EPOCH, data: EPOCH };
  S.lastSync = (await getK("lastSync")) || 0;
  S.pending = (await getK("pending")) || { sites: {}, keys: [] };
}
/** Save what changed on the phone. If the phone's storage is full, says so (and keeps the changes to save later). */
async function saveCache() {
  const keys = [...dirty]; dirty.clear();
  try {
    await idb("readwrite", (st) => {
      st.put([...S.sites.values()], "sites"); st.put(S.cursor, "cursor"); st.put(S.lastSync, "lastSync"); st.put(S.pending, "pending");
      for (const k of keys) S.data.has(k) ? st.put(S.data.get(k), "d:" + k) : st.delete("d:" + k);
    });
  } catch (e) {
    keys.forEach((k) => dirty.add(k));
    if (/quota/i.test(`${e?.name} ${e?.message}`)) notice("This phone's storage is full, so the newest changes couldn't be saved. Free up some space, or stop tracking sites you don't need.");
    throw e;
  }
}
// How many times each data key changed: a key leaves the waiting list only if it didn't change while it was being sent.
const ver = new Map();
const pendingCount = () => Object.keys(S.pending.sites).length + S.pending.keys.length;

/** Send what's waiting. Throws (and keeps it waiting) if the server can't take it. */
async function flush() {
  const sites = Object.values(S.pending.sites), keys = [...S.pending.keys], sent = new Map(keys.map((k) => [k, ver.get(k) || 0]));
  // General sites go last and separately, so a server without that site type yet still takes everything else.
  const general = sites.filter((r) => r.role === "general"), rest = sites.filter((r) => r.role !== "general");
  if (rest.length) await cloud.putSites(rest);
  S.oldServer = false;
  if (general.length) await cloud.putSites(general).catch((e) => { if (!e.needsUpdate) throw e; S.oldServer = true; });
  if (keys.length) await cloud.putData(keys.map((key) => { const value = S.data.get(key) ?? null; return { key, value, deleted_at: value == null ? new Date().toISOString() : null }; }));
  for (const r of S.oldServer ? rest : sites) if (S.pending.sites[r.origin] === r) delete S.pending.sites[r.origin];
  S.pending.keys = S.pending.keys.filter((k) => !sent.has(k) || (ver.get(k) || 0) !== sent.get(k));
  await saveCache();
}

/** Fetch everything changed since the last sync. */
/** Same value? The server gives keys back in another order. */
const same = (a, b) => { const j = (v) => JSON.stringify(v ?? null, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x)); return j(a) === j(b); };
const siteSame = (a, b) => !!a && a.name === b.name && a.role === b.role && (a.competitorOf || null) === (b.competitorOf || null) && same(a.keywords || [], b.keywords || []);
async function pull({ quiet = true } = {}) {
  // Already syncing: go again right after, so a change saved meanwhile isn't left waiting.
  if (S.busy) { S.again = true; return; }
  // Sync is off: everything stays on this phone.
  S.local = !(await cloud.current());
  if (S.local) { if (!quiet) render(); return paintStatus(); }
  // Paused by the database host: check again at most every 30 minutes (or when Sync is pressed).
  if (quiet && S.error === "paused" && Date.now() - (S.pausedAt || 0) < 30 * 60e3) return;
  S.busy = true; paintStatus();
  try {
    // Fetch first, send after: readings made on two devices are put together before either is sent.
    const sites = await cloud.changes("sites", S.cursor.sites);
    // This phone's own changes come back too: they are not news, so the screen isn't drawn again for them.
    let news = 0;
    for (const r of sites) {
      if (S.pending.sites[r.origin]) continue;
      if (r.deleted_at) { if (S.sites.delete(r.origin)) news++; continue; }
      const s = siteFromRow(r); if (!siteSame(S.sites.get(r.origin), s)) { S.sites.set(r.origin, s); news++; }
    }
    if (sites.length) S.cursor.sites = sites[sites.length - 1].updated_at;
    const data = await cloud.changes("site_data", S.cursor.data);
    for (const r of data) {
      const mine = S.data.get(r.key), gone = r.deleted_at || r.value == null, stamp = (x) => String(x?.page?.scannedAt || x?.t || x?.at || "");
      if (gone ? mine == null : same(mine, r.value)) continue;
      news++;
      // Changed on both: scores and positions keep both devices' readings, anything else the newer one.
      if (S.pending.keys.includes(r.key) && !gone && stamp(r.value) && stamp(r.value) > stamp(mine) && !Array.isArray(r.value)) S.pending.keys = S.pending.keys.filter((k) => k !== r.key);
      if (!S.pending.keys.includes(r.key)) { gone ? S.data.delete(r.key) : S.data.set(r.key, r.value); continue; }
      const both = gone ? null : mergeReadings(r.key, mine, r.value);
      if (both) { S.data.set(r.key, both); ver.set(r.key, (ver.get(r.key) || 0) + 1); }
    }
    if (data.length) S.cursor.data = data[data.length - 1].updated_at;
    await saveCache();
    await flush();
    S.lastSync = Date.now(); S.error = null;
    await saveCache();
    if (news) updateWidget();
    if (news || !quiet) quiet ? softRender() : render();
  } catch (e) {
    S.error = e.notReady ? "notready" : e.paused ? "paused" : String(e.message || e);
    if (e.paused) S.pausedAt = Date.now();
    if (e.signedOut) return start();
  } finally {
    S.busy = false; paintStatus();
    if (S.again) { S.again = false; pull(); }
  }
}

/** Save one site (new or changed) on the phone, then send it when it can. */
async function putSite(site, deleted = false) {
  S.pending.sites[site.origin] = siteRow(site, deleted);
  deleted ? S.sites.delete(site.origin) : S.sites.set(site.origin, site);
  // Stopped tracking: its scans, scores, positions and audits go too (here and, at the next sync, everywhere).
  if (deleted) {
    const keys = SITE_KEYS.map((p) => p + site.origin).filter((k) => S.data.has(k));
    keys.forEach((k) => { S.data.delete(k); ver.set(k, (ver.get(k) || 0) + 1); });
    S.pending.keys = [...new Set([...S.pending.keys, ...keys])];
  }
  await saveCache();
  if (canWidget()) syncWatch();
  render();
  pull();
}
/** Save data keys (already set in S.data) on the phone, then send them when it can. */
async function putData(keys) {
  keys.forEach((k) => ver.set(k, (ver.get(k) || 0) + 1));
  S.pending.keys = [...new Set([...S.pending.keys, ...keys])];
  await saveCache();
  pull();
}

// ------------------------------------------------------------------ UI helpers
let toastT;
function toast(t) { haptic("ok"); const el = $("toast"); el.textContent = t; el.classList.remove("on"); void el.offsetWidth; el.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("on"), 2200); }
function notice(html) {
  if (html) haptic("warn");
  const n = $("notice"); n.hidden = !html;
  n.innerHTML = html ? `<span>${html}</span><button class="ndismiss" aria-label="Dismiss">×</button>` : "";
  n.classList.remove("shake");
  if (html) { n.querySelector(".ndismiss").onclick = () => notice(""); void n.offsetWidth; n.classList.add("shake"); }
}
async function copy(text, msg) {
  const b = document.activeElement?.closest?.("button");
  try { await navigator.clipboard.writeText(text); toast(msg); copied(b); } catch { notice("Couldn't copy. Long-press the text below to copy it."); }
}
/** The button that copied says so for a moment, with a tick that draws itself. */
function copied(b) {
  if (!b || b.classList.contains("copied")) return;
  const was = b.innerHTML, w = b.offsetWidth;
  b.style.minWidth = w + "px";
  b.classList.add("copied");
  b.innerHTML = `<svg class="ctick" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9"/></svg>Copied`;
  setTimeout(() => { if (!b.isConnected) return; b.classList.remove("copied"); b.innerHTML = was; b.style.minWidth = ""; }, 1600);
}
function paintStatus() {
  const el = $("status");
  if (!el || $("mode").hidden) return;
  const waiting = pendingCount(), btn = $("syncbtn");
  btn.hidden = !!S.local; btn.classList.toggle("busy", !!S.busy); btn.disabled = !!S.busy;
  btn.onclick = () => pull({ quiet: false });
  el.className = `url ${S.busy ? "busy" : S.local || !S.error && !S.oldServer ? "ok" : "wait"}`;
  if (S.local) { el.innerHTML = `<i class="syncdot"></i>Saved on this phone`; return; }
  el.innerHTML = `<i class="syncdot"></i>${S.busy ? "Syncing…" : S.oldServer ? "Synced, except General sites: the sync server needs an update" : S.error === "notready" ? "Saved on this phone. Sync isn't available yet"
    : S.error === "paused" ? `Saved on this phone${waiting ? ` (${waiting} to send later)` : ""}. Sync paused`
    : S.error ? `Saved on this phone${waiting ? ` (${waiting} to send)` : ""}. Can't reach sync right now` : S.lastSync ? `Synced ${ago(S.lastSync)}` : "Not synced yet"}`;
  // The reason, in words, when the line is tapped (a phone has no hover).
  const why = S.error === "paused" ? "The online database used up its free monthly allowance, so phone and computer don't share changes for now. Everything stays saved on this phone and sends once sync is back."
    : S.oldServer ? "General sites stay on this phone for now: the online database is missing its newest setup step. Everything else syncs."
    : S.error === "notready" ? "The online database for sync isn't set up yet. Everything is saved on this phone and you can keep using the app."
    : S.error ? `Couldn't reach sync: ${S.error}. Everything stays saved on this phone and sends once it's back.` : "";
  el.title = why;
  el.onclick = (e) => { if (why && !e.target.closest("button")) notice(esc(why)); };
}

// ------------------------------------------------------------------ pair with the extension (or another phone)
/** Scan button (Android app) and a box to type the code. p: id prefix. */
const typeForm = (p) => `<form id="${p}form" class="field"><label for="${p}code">Sync code (under the QR code in the extension)</label><input id="${p}code" class="search big" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"></form>
  <div class="btns stack"><button id="${p}go">Connect</button></div>`;
function bindPair(p) {
  const go = async (text) => {
    notice("");
    try {
      const was = S.pairing;
      await joinCode(text);
      if (was) { S.pairing = false; S.paired = { at: Date.now() }; S.tab = "account"; render(); }
    } catch (e) { notice(esc(e.message || e)); }
  };
  $(p + "form").onsubmit = (e) => { e.preventDefault(); go($(p + "code").value); };
  $(p + "go").onclick = () => go($(p + "code").value);
  if ($(p + "scan")) $(p + "scan").onclick = async () => {
    notice("");
    try { const text = await scanQR(); if (text) await go(text); } catch (e) { notice(esc(e.message || e)); }
  };
}
/** Use a scanned or typed sync code, keeping this phone's sites. */
async function joinCode(text) {
  const code = cleanCode(String(text || "").match(/[0-9A-Za-z]{4}(?:[- ]?[0-9A-Za-z]{4}){4}/)?.[0]);
  if (!code) throw new Error("That isn't a sync code. It looks like XXXX-XXXX-XXXX-XXXX-XXXX.");
  if ((await cloud.current())?.code === code) return toast("This phone already uses that code");
  await switchKeeping(() => cloud.use(code), "Paired");
}

/**
 * Move this phone to another sync code (a scanned or typed one, or an account's), keeping what's on it: after the
 * other side's sites arrive, any of this phone's sites and data it doesn't have yet are sent there. Nothing there is
 * overwritten. If the sync server can't be reached, the phone stays as it was.
 */
async function switchKeeping(change, done) {
  const before = localStorage.getItem("sgm.sync");
  await loadCache();
  const mine = { sites: [...S.sites.values()], data: [...S.data] };
  const r = await change();
  // Same code as before (an account made from this phone's code): nothing moves.
  if (before && r?.switched === false) { toast(done); return start(); }
  const unsent = { pending: structuredClone(S.pending), cursor: { ...S.cursor }, recent: [...(S.recent || [])] };
  await clearCache({ keepKey: true });
  await pull({ quiet: false });
  if (S.error) {
    const why = S.error === "notready" ? "the sync server isn't set up yet" : S.error;
    if (before) localStorage.setItem("sgm.sync", before); else await cloud.signOut();
    S.sites = new Map(mine.sites.map((s) => [s.origin, s])); S.data = new DataMap(mine.data);
    Object.assign(S, unsent); // what this phone hadn't sent yet is still waiting to go
    await saveCache();
    notice(`Couldn't connect (${esc(why)}), so this phone stays as it was. Try again when you're online.`);
    return start();
  }
  // Both sides are put together: score history and positions keep every reading of both; a scan, map or audit keeps
  // the newer one. What has no date (business details) is this phone's.
  const add = mine.sites.filter((s) => !S.sites.has(s.origin));
  for (const s of mine.sites) { S.sites.set(s.origin, s); S.pending.sites[s.origin] = siteRow(s); }
  const keys = mine.data.filter(([k]) => k !== "device:phone").flatMap(([k, v]) => {
    const theirs = S.data.get(k), stamp = (x) => String(x?.page?.scannedAt || x?.t || x?.at || "");
    const both = mergeReadings(k, v, theirs);
    if (!both && stamp(theirs) && stamp(theirs) > stamp(v)) return [];
    S.data.set(k, both || v);
    return [k];
  });
  // Say hello, so the extension's pairing steps can show this phone connected.
  S.data.set("device:phone", { at: new Date().toISOString(), sites: S.sites.size });
  S.pending.keys = [...new Set([...S.pending.keys, ...keys, "device:phone"])];
  await saveCache();
  toast(mine.sites.length ? `${done}. Brought ${add.length} new site${add.length === 1 ? "" : "s"} from this phone; history from both is kept` : done);
  S.tab = S.pairing ? "account" : "sites"; S.open = null;
  await start();
}

// Optional account (username + password, no email): it only remembers the sync code. Sign in on a new phone to get the same sites.
function renderAccountForm() {
  const connected = !S.local;
  $("view").innerHTML = `<h1 class="q">${connected ? "Save to an account" : "Sign in"}</h1>
      <p class="lede">${connected ? "Keep your sync code in an account, so signing in on another phone or computer finds these sites." : "Sign in to get your sites, or create an account to keep them. Works without a computer. Just a username and password: no email."}</p>
      <form id="aform" class="field"><label for="auser">Username</label><input id="auser" class="search big" autocomplete="username" autocapitalize="none" spellcheck="false">
        <label for="apw">Password (8 characters or more)</label><input id="apw" class="search big" type="password" autocomplete="current-password"></form>
      <p class="unknowns">There's no password reset (no email), so keep your password, or your sync code, somewhere safe.</p>
      <div class="btns stack"><button id="ain" class="primary">Sign in</button><button id="aup">Create account</button><button id="aback">Back</button></div>`;
  const go = async (kind) => {
    notice("");
    try { await switchKeeping(() => cloud.account(kind, $("auser").value, $("apw").value), kind === "signup" ? "Account made" : "Signed in"); }
    catch (e) { notice(esc(e.message || e)); }
  };
  $("aform").onsubmit = (e) => { e.preventDefault(); go("signin"); };
  $("ain").onclick = once($("ain"), () => go("signin"));
  $("aup").onclick = once($("aup"), () => go("signup"));
  $("aback").onclick = () => renderAccount();
}

/** Forget everything on this phone. The Search Console key goes too, unless you are only switching how it syncs. */
async function clearCache({ keepKey = false } = {}) {
  const key = keepKey ? await getK("gscKey") : null;
  await idb("readwrite", (st) => st.clear());
  if (key) await setK("gscKey", key);
  S.sites.clear(); S.data = new DataMap(); dirty.clear(); S.cursor = { sites: EPOCH, data: EPOCH }; S.lastSync = 0; S.tab = "sites"; S.open = null; S.compare = null;
  S.pending = { sites: {}, keys: [] }; S.recent = [];
}

// ------------------------------------------------------------------ rate a website on the phone
/** A whole-site scan in the extension's format (like a Track rescan), so summaries, prompts and sync all work. */
function scanFrom(r, origin) {
  const scannedAt = new Date().toISOString();
  return { id: scannedAt, mode: "site", page: { url: r.site, origin, platform: "Unknown", scannedAt, jsonld: [], pageless: true }, site: null,
    scores: r.scores, results: r.checks, priority: r.priority, kits: r.kits, unknown: r.unknown, pagesRated: r.pages_rated,
    hitLimit: r.hit_page_limit, rubricVersion: r.rubric_version, pages: r.pages, entity: r.entity || null };
}
/** Keep a scan for a tracked site: newest scan and a point on its score history, then sync. */
async function keepScan(origin, scan) {
  if (!scan?.scores) return;
  // A competitor's or general site's scan keeps only its first pages (the scores and checks are all there).
  if (["competitor", "general"].includes(S.sites.get(origin)?.role) && scan.pages?.length > 5) scan = { ...scan, pages: scan.pages.slice(0, 5) };
  const s = scan.scores, h = trend(origin), old = scanOf(origin);
  if (old) scan = { ...scan, was: keepWas(old, scanMark(old)) };
  S.data.set("scan:" + origin, scan);
  S.data.set("trend:" + origin, [...h, { t: scan.page.scannedAt, overall: s.overall, seo: s.seo, aeo: s.aeo, geo: s.geo, potential: s.potential_after_top5 ?? null,
    pages: scan.pagesRated ?? null, failing: scan.results.filter((r) => r.ratio != null && r.ratio < 0.999).length }].slice(-1000));
  await putData(["scan:" + origin, "trend:" + origin]);
  updateWidget();
}
/** Rate a site (tracked or not). Shows progress in #scanprog while it runs. */
async function scanSite(origin, { quiet = false } = {}) {
  if (S.scanning) return notice("A scan is already running. Wait for it to finish, or press Stop.");
  const me = { origin, text: "Starting…", t0: Date.now(), pages: 0, step: 0 };
  S.scanning = me;
  const show = () => { if (S.scanning === me) paintScan(me); else { const box = $("bastatus"); if (box && S.setup === origin) box.outerHTML = auditProgress(origin); } };
  render();
  await keepRunning(`Rating ${hostOf(origin)}`, "Keeps going in the background. This goes away when it's done.");
  try {
    // Stop ends the crawl itself, not just the wait for it.
    me.abort = new AbortController();
    const r = await stoppable(rateSite(origin + "/", { signal: me.abort.signal, onProgress: (text) => { if (S.scanning !== me) return; me.text = text; scanStep(me, text); show(); const box = $("bastatus"); if (box && S.setup === origin) box.outerHTML = auditProgress(origin); } }), me);
    const scan = scanFrom(r, origin);
    if (S.sites.has(origin)) await keepScan(origin, scan);
    else { S.lookup = { origin, scan }; remember(origin, scan); }
    S.fresh = origin; // the next draw celebrates the new score once
    setTimeout(() => { if (S.fresh === origin) S.fresh = null; }, 4000);
    if (!quiet) { toast(`${hostOf(origin)} scored ${scan.scores.overall}`); if (document.hidden) notify(`${hostOf(origin)} scored ${scan.scores.overall}`, "The website scan is done. Tap to see what to fix."); }
    return scan;
  } catch (e) {
    if (!S.sites.has(origin) && !e.stopped) S.lookup = { origin, scan: null };
    if (!quiet) fail(e);
  } finally { if (S.scanning === me) S.scanning = null; stopKeepRunning(); lastScreen = null; render(); }
}
/** Keep the last 10 ratings of sites that aren't tracked, so going back to one doesn't scan it again. */
function remember(origin, scan) {
  S.recent = [{ origin, scan, t: scan.page.scannedAt }, ...(S.recent || []).filter((r) => r.origin !== origin)].slice(0, 10);
  setK("recent", S.recent).catch(() => {});
}

function renderLookup(o) {
  const scan = S.lookup?.origin === o ? S.lookup.scan : null, running = S.scanning?.origin === o;
  const shareable = scan && !running;
  const failed = scan ? scan.results.filter((r) => r.ratio != null && r.ratio < 0.999 && r.cat !== "info").sort((a, b) => (b.gain || 0) - (a.gain || 0)) : [];
  $("view").innerHTML = `<nav class="crumb"><button class="back" id="back">‹ Sites</button></nav>
    <div class="hero"><div><b>${esc(hostOf(o))}</b><small>Not tracked · <a href="${safeHref(o)}" target="_blank" rel="noopener">${esc(o)}</a></small></div></div>
    ${running ? scanStage(S.scanning)
      : scan ? `${scoreBoxes(scan.scores, null, S.fresh === o)}<h2 class="sec">SEO snapshot <small>${scan.pagesRated} pages, ${when(scan.page.scannedAt)}</small></h2><div class="summarytext">${summaryText(scan).split("\n").map((l) => `<p>${esc(l)}</p>`).join("")}</div>
        ${mapSection(hostOf(o), o)}
        ${failed.length ? `<h2 class="sec">Top fixes <small>${failed.length}</small></h2><div class="list">${failed.slice(0, 6).map(fixRow).join("")}</div>` : ""}
        <div class="btns stack">${failed.length ? `<button id="copyfix">Copy fix prompt</button><button id="plainprompt">Copy plain-English prompt</button>` : ""}<button id="report">Send report picture</button><button id="track" class="primary">Keep this site</button><button id="rescan">Scan again</button></div>`
      : `<div class="emptybox"><b>Couldn't rate it</b><p>Check the address and your connection, then try again.</p></div><div class="btns stack"><button id="rescan" class="primary">Try again</button></div>`}`;
  $("back").onclick = () => { S.open = null; render(); };
  if ($("copyfix")) $("copyfix").onclick = () => copy(fixAllPrompt(scan), "Fix prompt copied");
  if ($("plainprompt")) $("plainprompt").onclick = () => copy(plainPrompt({ biz: { name: hostOf(o), origin: o }, scan }), "Plain-English prompt copied");
  if ($("track")) $("track").onclick = () => quickAdd({ url: o });
  if ($("report") && shareable) $("report").onclick = () => reportSheet({ name: hostOf(o), origin: o, scan, points: [pointOf(scan)] });
  if ($("rescan")) $("rescan").onclick = () => scanSite(o);
  if (scan && !running) siteMap(null, o, scan);
}

/**
 * Fill the score map for a scanned site: it (placed from a location set for it, else its own schema, looked up once
 * and kept), its competitors and the business audit's and area scan's, coloured by the chosen score.
 */
async function siteMap(s, o, scan) {
  // Any site: its linked competitors, and for your businesses the ones the business audit found; the area scan's for all.
  const owns = s && (s.role === "mine" || s.role === "client");
  const all = s ? [...competitorsOf(o), ...(owns ? autoRivals(o) : [])] : [];
  let g = S.data.get("geo:" + o) || GEO.get(o);
  // Looked up once per site: a place that couldn't be found isn't looked up again on every redraw.
  if (!g && !GEO.has(o)) {
    const p = await placeFromEntity(scan?.entity).catch(() => null);
    GEO.set(o, p ? { ...p, src: "site", t: new Date().toISOString() } : null);
    if (p) { g = GEO.get(o); if (s) { S.data.set("geo:" + o, g); await putData(["geo:" + o]); } }
  }
  if (!$("sitemap")) return;
  const area = S.data.get("area:" + o) || null, mine = { origin: o, name: s?.name || hostOf(o), scores: scan?.scores || lastPoint(o) };
  const placed = all.map((x) => ({ x, g: S.data.get("geo:" + x.origin) || AUTO.get(x.origin)?.place }));
  const pins = [...(g ? [{ ...mine, lat: g.lat, lng: g.lng, me: true }] : []),
    ...placed.filter((r) => r.g).map(({ x, g: at }) => ({ origin: x.origin, name: x.name, lat: at.lat, lng: at.lng, scores: lastPoint(x.origin) }))];
  showScoreMap(document, "sitemap", { pins: withArea(pins, area, mine), area, metric: S.metric, view: S.mapView, search: S.mapSearch ?? -1, onSearch: (i) => (S.mapSearch = i), missing: placed.filter((r) => !r.g).map((r) => r.x.name), approx: g?.approx,
    onMetric: (k) => (S.metric = k), onView: (v) => (S.mapView = v), onOpen: (x) => S.sites.has(x) && openSite(x), onTown: area ? (t) => openTown(o, t.label) : null });
}
const GEO = new Map();
const fixRow = (r) => `<div class="factor"><span class="dot ${r.ratio > 0.5 ? "s-part" : "s-fail"}"></span><div><b>${esc(r.name)}</b><small>${esc(r.detail || "")}${r.gain ? ` · <i class="gain">+${Math.round(r.gain)} pts</i>` : ""}</small></div></div>`;


// ------------------------------------------------------------------ sites
function card(s) {
  const h = trend(s.origin), last = h[h.length - 1], prev = h[h.length - 2];
  const d = last && prev ? last.overall - prev.overall : null;
  const rivals = competitorsOf(s.origin).length;
  const of = s.competitorOf && S.sites.get(s.competitorOf);
  return `<div class="tcard"><button class="topen" data-open="${esc(s.origin)}"><div class="thead"><div><b>${esc(s.name)}</b><small>${last ? "Scanned " + when(last.t) : "Not scanned yet"} · ${s.keywords.length} keyword${s.keywords.length === 1 ? "" : "s"}${rivals ? ` · ${rivals} competitor${rivals === 1 ? "" : "s"}` : ""}${of ? ` · ${s.role === "general" ? "linked to" : "vs"} ${esc(of.name)}` : ""}</small></div>
    <div class="tscore">${ring(last?.overall)}${d ? `<i class="${d > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${d}</i>` : ""}</div></div>
    ${h.length > 1 ? lineChart([{ name: "Overall", cls: "main", points: h.map((p) => ({ t: p.t, v: p.overall })) }], { height: 54, label: s.name + " score history" }) : ""}</button></div>`;
}

const ICON = {
  area: '<path d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
  best: '<path d="M3 11l9-7 9 7M5.500 9.500V20h13V9.500M12 11.500l1.200 2.400 2.600.400-1.900 1.800.500 2.600-2.400-1.200-2.400 1.200.500-2.600-1.900-1.800 2.600-.400z"/>',
  prompt: '<rect x="8" y="8" width="12" height="12" rx="2.500"/><path d="M16 8V6.500A2.500 2.500 0 0 0 13.500 4h-7A2.500 2.500 0 0 0 4 6.500v7A2.500 2.500 0 0 0 6.500 16H8"/>',
  job: '<path d="M4 8h3l1.500-2.500h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>',
  keys: '<path d="M4 6h16M4 12h10M4 18h6M17 15v5M14.500 17.500h5"/>',
  rivals: '<path d="M4 20V13h4v7M10 20V5h4v15M16 20v-9h4v9"/>',
};
/** The tools on the home screen: each asks which business when there are several. */
const TOOLS = [
  ["area", "Scan an area", (o) => { openSite(o); S.stab = "areas"; render(); findCompetitors(o); }, () => canSearch()],
  ["best", "Best areas", (o) => { S.open = o; S.tab = "sites"; S.stab = "areas"; render(); scrollTo(0, 0); }],
  ["prompt", "Get a prompt", (o) => promptSheet(S.sites.get(o))],
  ["job", "Finished job", (o) => jobSheet(S.sites.get(o))],
  ["keys", "Keywords", (o) => { S.open = o; S.tab = "sites"; S.stab = "keywords"; render(); scrollTo(0, 0); }],
  ["rivals", "Competitors", (o) => { S.open = o; S.tab = "sites"; S.stab = "competitors"; render(); scrollTo(0, 0); }],
];
const toolsHtml = () => (owned().length ? `<section class="hometools" aria-label="Tools">${TOOLS.filter((t) => !t[3] || t[3]()).map(([k, l]) => `<button data-tool="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>${l}</button>`).join("")}</section>` : "");
/** Which business? One: no question. */
function pickSite(title, go) {
  const biz = owned();
  if (biz.length === 1) return go(biz[0].origin);
  const sheet = $("sheet"), box = sheet.querySelector(".sheetbox");
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">${esc(title)}: which business?</h2><button id="pkclose" class="linkish">Close</button></div><div class="tlist">${biz.map((s) => `<div class="tcard"><button class="topen" data-pk="${esc(s.origin)}"><div class="thead"><div><b>${esc(s.name)}</b><small>${esc(hostOf(s.origin))}</small></div><div class="tscore">${ring(lastPoint(s.origin)?.overall)}</div></div></button></div>`).join("")}</div>`;
  sheet.onclick = (e) => { if (e.target === sheet) closeSheet(); };
  $("pkclose").onclick = closeSheet;
  box.querySelectorAll("[data-pk]").forEach((b) => (b.onclick = () => { closeSheet(); go(b.dataset.pk); }));
  openSheet({});
}
/** Your sites that match what's typed in the search at the top, by name or address. */
const findSites = (q) => { const t = q.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, ""); return t ? [...S.sites.values()].filter((s) => s.name.toLowerCase().includes(t) || hostOf(s.origin).includes(t)).slice(0, 5) : []; };
const isAddress = (q) => { try { originOf(q); return !/\s/.test(q.trim()); } catch { return false; } };
function paintFind() {
  const q = $("pasteurl").value, out = $("findout"), hits = findSites(q);
  out.hidden = !q.trim() || !hits.length;
  out.innerHTML = out.hidden ? "" : hits.map((s) => `<button type="button" data-find="${esc(s.origin)}"><b>${esc(s.name)}</b><small>${esc(hostOf(s.origin))}</small></button>`).join("");
  out.querySelectorAll("[data-find]").forEach((b) => (b.onclick = () => { $("pasteurl").value = ""; $("pasteurl").blur(); openSite(b.dataset.find); }));
}

/** Home, top to bottom: the search (it stays at the top), the tools, what to do next, your businesses, everything else. */
function renderSites() {
  const list = [...S.sites.values()], of = (role) => list.filter((s) => s.role === role);
  const group = (role, title) => { const xs = of(role); return xs.length ? `<h2 class="sec">${title} <small>${xs.length}</small></h2><div class="tlist">${xs.map(card).join("")}</div>` : ""; };
  const folded = (role, title) => { const xs = of(role); return xs.length > 2 ? `<details class="fold homefold"><summary><b>${title}</b> <small>${xs.length}</small></summary><div class="tlist">${xs.map(card).join("")}</div></details>` : group(role, title); };
  $("view").innerHTML = `<div class="findwrap"><form id="paste" class="findbar" role="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/></svg><input id="pasteurl" inputmode="url" enterkeyhint="go" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search your sites, or type any website to rate it" placeholder="Search or rate a website"><button class="primary">Rate it</button></form><div id="findout" class="findout" hidden></div></div>
    ${toolsHtml()}${updateCard()}${autopilotRows(owned().map((s) => ({ site: s, cfg: autoOf(s.origin), log: S.data.get("autolog:" + s.origin), d: autoOf(s.origin) ? promptData(s.origin) : {} })))}${homeMoves()}
    ${list.length ? group("mine", "Your businesses") + group("client", "Clients you manage") + folded("competitor", "Competitors") + folded("general", "General")
      : `<div class="emptybox"><div class="empty-art" aria-hidden="true"><span></span><span></span><span></span></div><b>Nothing tracked yet</b><p>Type a website above to rate it, or press + Quick add to keep one here. You can also share a link from Chrome or a place from Google Maps into this app. Everything works on this phone, with no computer needed.</p></div>`}
    ${weeklyCard()}
    ${S.recent?.length ? `<h2 class="sec">Recent ratings <small>not tracked</small></h2><div class="tlist">${S.recent.filter((r) => !S.sites.has(r.origin)).map((r) => `<div class="tcard"><button class="topen" data-recent="${esc(r.origin)}"><div class="thead"><div><b>${esc(hostOf(r.origin))}</b><small>Rated ${when(r.t)}</small></div><div class="tscore">${ring(r.scan?.scores?.overall)}</div></div></button></div>`).join("")}</div>` : ""}`;
  $("pasteurl").oninput = paintFind;
  document.querySelectorAll("[data-tool]").forEach((b) => (b.onclick = () => { const t = TOOLS.find((x) => x[0] === b.dataset.tool); pickSite(t[1], t[2]); }));
  if ($("updgo")) $("updgo").onclick = () => rescanAll();
  if ($("updno")) $("updno").onclick = () => { localStorage.setItem("sgm.updateSeen", UPDATE.id); render(); };
  $("paste").onsubmit = (e) => {
    e.preventDefault();
    const q = $("pasteurl").value, hits = findSites(q);
    if (!isAddress(q) && hits.length) return openSite(hits[0].origin);
    let o; try { o = originOf(q); } catch { return notice("That doesn't look like a website address. Try something like example.com."); }
    notice("");
    if (S.sites.has(o)) return openSite(o);
    const had = S.recent?.find((r) => r.origin === o);
    S.lookup = had ? { origin: o, scan: had.scan } : null; S.open = o; scrollTo(0, 0);
    had ? render() : scanSite(o);
  };
  document.querySelectorAll("[data-recent]").forEach((b) => (b.onclick = () => { const r = S.recent.find((x) => x.origin === b.dataset.recent); S.lookup = { origin: r.origin, scan: r.scan }; S.open = r.origin; render(); scrollTo(0, 0); }));
  if ($("weeklyhide")) $("weeklyhide").onclick = () => { localStorage.removeItem("sgm.weeklyResult"); render(); };
  bindOpen();
}
const bindOpen = () => { document.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => openSite(b.dataset.open))); bindMoves(); };

// ------------------------------------------------------------------ next moves (lib/moves.js): what changed, what to do
const hiddenMoves = () => { try { return JSON.parse(localStorage.getItem("sgm.moves") || "{}"); } catch { return {}; } };
const allMoves = (o) => { const s = S.sites.get(o); return s ? movesFor({ site: s, scan: scanOf(o), trend: trend(o), area: S.data.get("area:" + o), kwpos: kwpos(o), ai: S.data.get("ai:" + o), biz: bizInfo(o), watch: S.watch?.[o], gsc: S.data.get("gsc:" + o), rivals: S.data.get("rivals:" + o), updates: googleUpdates(), suggest: askAbout(biggest(o), competitorsOf(o)), best: S.data.get("best:" + o) || null }) : []; };
/** The biggest competitors of one of your businesses, from its area map, its audit and the ones you track. */
const biggest = (o) => bigRivals({ origin: o, area: S.data.get("area:" + o), audit: S.data.get("baudit:" + o), tracked: competitorsOf(o), not: S.data.get("rivals:" + o)?.not || [], own: owned().filter((x) => x.origin !== o).flatMap((x) => [x.origin, x.name]) });
/** Google's ranking updates, read from its status page twice a day. */
const googleUpdates = () => { try { return JSON.parse(localStorage.getItem("sgm.updates") || "null"); } catch { return null; } };
async function refreshUpdates() { const was = googleUpdates(), u = await readUpdates(was); if (u && u !== was) localStorage.setItem("sgm.updates", JSON.stringify(u)); }
/** One business's moves, without the ones marked done or put off. Only for businesses and clients. */
const siteMoves = (o) => (["mine", "client"].includes(S.sites.get(o)?.role) ? visibleMoves(allMoves(o), hiddenMoves()) : []);
/** The home screen: the most important across every business, at most two each so one can't fill the list. */
function homeMoves() {
  const biz = owned(), each = biz.map((s) => siteMoves(s.origin).filter((m) => m.kind !== "win" || m.weight >= 35).slice(0, biz.length > 1 ? 2 : 4));
  return movesHtml(each.flat().sort((a, b) => b.weight - a.weight), { max: 3, sites: biz.length > 1 });
}
// ------------------------------------------------------------------ Search Console, competitors and the monthly report
// The key stays on this phone: it isn't synced.
const gsc = makeGsc({ load: async () => (await getK("gscKey")) || null, save: (k) => setK("gscKey", k) });
const gscMiss = () => { try { return JSON.parse(localStorage.getItem("sgm.gsc") || "{}"); } catch { return {}; } };
/** Read the numbers of your businesses and clients: once a day, or now (force). */
async function refreshGsc({ force = false, only = null } = {}) {
  if (!(await gsc.email())) return null;
  const missing = { ...(gscMiss().missing || {}) }; let read = 0, error = null;
  try {
    const list = await gsc.sites();
    for (const s of owned().filter((x) => !only || x.origin === only)) {
      const k = "gsc:" + s.origin, was = S.data.get(k) || null;
      if (!force && was && Date.now() - Date.parse(was.t) < 20 * 3600e3) continue;
      try { const g = await gsc.read(s.origin, { was, list }); if (S.sites.has(s.origin)) { S.data.set(k, g); await putData([k]); } delete missing[s.origin]; read++; }
      catch (e) { missing[s.origin] = String(e.message || e); }
    }
  } catch (e) { error = String(e.message || e); }
  localStorage.setItem("sgm.gsc", JSON.stringify({ at: Date.now(), error, missing }));
  return { read, missing, error };
}
/** Look at each business's competitors every 3 days: new pages, a new title, a new website. */
async function refreshRivals() {
  for (const s of owned()) {
    const k = "rivals:" + s.origin, was = S.data.get(k) || null, watched = rivalsOf(s.origin, competitorsOf(s.origin), S.data.get("area:" + s.origin), S.data.get("baudit:" + s.origin)), list = rivalsDue(watched, was);
    if (!list.length) continue;
    const got = await lookAtRivals(list, was, { watched });
    if (got && S.sites.has(s.origin)) { S.data.set(k, { ...got, ...keepSaid(S.data.get(k)) }); await putData([k]); }
  }
}
/** Write down what happened to each business, for the monthly report. */
async function keepLog() {
  for (const s of owned()) { const k = "log:" + s.origin, log = logMoves(S.data.get(k), allMoves(s.origin)); if (log) { S.data.set(k, log); await putData([k]); } }
}
/** Once in a while when the app is open and nothing else runs. One failing doesn't stop the others. */
let freshAt = 0;
async function refreshAll() {
  if (Date.now() - freshAt < 3600e3 || navigator.onLine === false || S.job || S.scanning || S.weekly || S.setup) return;
  freshAt = Date.now();
  for (const f of [refreshUpdates, refreshGsc, refreshRivals, keepLog]) await f().catch(() => {});
  softRender();
}
/** The Google tab of a site: charts and lists, or how to get them. */
function siteGoogle(s, o) {
  const g = S.data.get("gsc:" + o), st = gscMiss(), why = st.missing?.[o] || st.error;
  const read = S.gscEmail ? `<div class="btns stack"><button id="gscread"${g ? "" : ` class="primary"`}>${g ? "Read again" : why ? "Try again" : "Read the numbers"}</button></div>` : "";
  if (g) return `<p class="unknowns">Google Search Console, read ${ago(Date.parse(g.t))}.${S.gscEmail && why ? ` Couldn't read newer numbers: ${esc(why)}` : ""}</p>${gscHtml(g, S.gscUi || {})}${read}`;
  return S.gscEmail ? `<p class="lede">${why ? esc(why) : "Not read yet."}</p>${why && /added|Add it/.test(why) ? `<p class="unknowns">The address to add: <b class="gmail">${esc(S.gscEmail)}</b></p>` : ""}${read}`
    : `<p class="lede">See real clicks, how often Google shows this site, and get told when a page drops. Connect it on your computer and the numbers sync here, or connect it on this phone.</p><div class="btns stack"><button id="gscgo" class="primary">Connect Search Console</button></div>`;
}
/** Connect Search Console, in Account. */
async function renderGscSetup() {
  const email = (S.gscEmail = await gsc.email()), box = $("gscconnect"); if (!box) return;
  const st = gscMiss(), miss = st.missing || {};
  box.innerHTML = connectHtml(email) + (email ? `${st.error ? `<p class="lede">${esc(st.error)}</p>` : st.at && owned().length ? `<ul class="gsites">${owned().map((s) => `<li><span class="dot ${miss[s.origin] ? "s-fail" : "s-pass"}"></span><span><b>${esc(s.name)}</b>${miss[s.origin] ? `<small>${esc(miss[s.origin])}</small>` : ""}</span></li>`).join("")}</ul>` : ""}` : "");
  const read = async () => { toast("Reading Search Console…"); const b = $("gscnow"); if (b) { b.disabled = true; b.textContent = "Reading…"; } const r = await refreshGsc({ force: true }); await keepLog(); renderGscSetup(); if (r?.read) toast(`Read ${r.read} site${r.read === 1 ? "" : "s"}`); };
  const f = $("gscfile"); if (f) f.onchange = async () => { const file = f.files[0]; if (!file) return; try { await gsc.connect(await file.text()); notice(""); await renderGscSetup(); read(); } catch (e) { f.value = ""; notice(esc(e.message || e)); } };
  if ($("gsccopy")) $("gsccopy").onclick = () => copy(email, "Address copied");
  if ($("gscnow")) $("gscnow").onclick = read;
  if ($("gscoff")) $("gscoff").onclick = async () => { await gsc.disconnect(); localStorage.removeItem("sgm.gsc"); toast("Disconnected. Saved numbers stay"); renderGscSetup(); };
}
/** The monthly client report: pick the month, add a note, then send the PDF. */
async function monthSheet(s) {
  await keepLog();
  const o = s.origin, d = { site: s, trend: trend(o), kwpos: kwpos(o), gsc: S.data.get("gsc:" + o) || null, log: S.data.get("log:" + o) || [], area: S.data.get("area:" + o) || null, ai: S.data.get("ai:" + o) || null, moves: allMoves(o), rivals: competitorsOf(o).map((r) => ({ name: r.name, trend: trend(r.origin) })) };
  const months = monthsWith(d), box = $("sheet").querySelector(".sheetbox");
  if (!months.length) return notice("Scan the site first, so there is something to report.");
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Monthly report</h2><button id="crno" class="linkish">Close</button></div>
    <p class="lede">A PDF for ${esc(s.name)}: clicks, rankings, what was won, what competitors did and what comes next.</p>
    ${reportForm(months, months[0], { by: localStorage.getItem("sgm.reportBy") || "" })}<div class="btns stack"><button id="crpdf" class="primary">Make and send</button></div>`;
  $("sheet").onclick = (e) => { if (e.target === $("sheet")) closeSheet(); };
  $("crno").onclick = closeSheet;
  $("crpdf").onclick = once($("crpdf"), async () => {
    const b = $("crpdf"), by = $("crby").value.trim(), x = monthData(d, $("crm").value); localStorage.setItem("sgm.reportBy", by); b.textContent = "Making the PDF…";
    try {
      const pdf = await reportPdf(x, { by, note: $("crnote").value });
      const url = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => no(f.error); f.readAsDataURL(pdf); });
      if ((await shareImage(url, reportFile(s, x.m, "pdf"), `${s.name}: monthly report`)) === "downloaded") toast("Saved the report");
    } catch (e) { fail(e); } finally { if (b.isConnected) b.textContent = "Make and send"; }
  });
  openSheet({});
}
function bindMoves() {
  const hide = (id, ms) => { try { localStorage.setItem("sgm.moves", JSON.stringify(hideMove(hiddenMoves(), id, ms))); } catch {} const y = scrollY; render(); scrollTo(0, y); };
  document.querySelectorAll("[data-mvcopy]").forEach((b) => (b.onclick = () => { const o = b.dataset.mvcopy.split("|")[0], m = allMoves(o).find((x) => x.id === b.dataset.mvcopy); if (m) copy(movePrompt(m, promptData(o)), "Prompt copied"); }));
  document.querySelectorAll("[data-mvdone]").forEach((b) => (b.onclick = () => hide(b.dataset.mvdone, DONE)));
  document.querySelectorAll("[data-mvlater]").forEach((b) => (b.onclick = () => { hide(b.dataset.mvlater, LATER); toast("Back in a week"); }));
}
// The site watch (native, runs with the app closed): which homepages to look at, and what it found.
const watchOn = () => localStorage.getItem("sgm.watch") !== "off";
let watched = null;
async function syncWatch() {
  const list = watchOn() ? owned().map((s) => ({ origin: s.origin, name: s.name })) : [], key = JSON.stringify(list);
  if (key !== watched) { watched = key; await setWatch(list); }
  const was = JSON.stringify(S.watch || {});
  S.watch = watchOn() ? await getWatch() : {};
  if (JSON.stringify(S.watch) !== was) softRender();
}
function openSite(o) { S.open = o; S.tab = "sites"; S.stab = "overview"; render(); scrollTo(0, 0); }

/** A score ring: fills up and counts up when its screen opens. */
const ring = (n, size = "") => `<span class="sring ${size} ${status(n)}"><svg viewBox="0 0 40 40" aria-hidden="true"><circle class="trk" cx="20" cy="20" r="17" pathLength="100"/>${n == null ? "" : `<circle class="val" cx="20" cy="20" r="17" pathLength="100" style="--v:${n}"/>`}</svg><b ${n == null ? "" : `data-n="${n}"`}>${n ?? "–"}</b></span>`;
function scoreBoxes(p, prev = null, fresh = false) {
  const d = p?.overall != null && prev?.overall != null ? p.overall - prev.overall : null;
  return `<div class="scorebox${fresh ? " fresh" : ""}"><div class="big">${ring(p?.overall, "lg")}<span>Overall${d ? ` <i class="delta ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${d}</i>` : ""}</span></div><div class="three">${[["SEO", p?.seo], ["AEO", p?.aeo], ["GEO", p?.geo]].map(([k, n]) => `<div>${ring(n)}<span>${k}</span></div>`).join("")}</div></div>`;
}
/** The time left on a job, from how long its steps took so far: "About 6 min left". Empty until two steps are done. */
// Time spent waiting (a robot check you haven't solved yet) isn't work: a gap counts for 30 seconds at most.
const pace = { t0: 0, at: 0, spent: 0 };
function timeLeft(t0, done, total) {
  if (pace.t0 !== t0) Object.assign(pace, { t0, at: t0, spent: 0 });
  pace.spent += Math.min(3e4, Date.now() - pace.at); pace.at = Date.now();
  if (!total || done < 2 || done >= total) return "";
  const min = Math.round((pace.spent / done) * (total - done) / 60000);
  return min < 1 ? "Less than a minute left" : min >= 90 ? `About ${Math.round(min / 60)} h left` : `About ${min} min left`;
}
/** A progress bar with the time left under it (ids id + "bar" and id + "left"); filled in place by paintBar. */
const jobBar = (id) => `<div class="jobbar" aria-hidden="true"><i id="${id}bar"></i></div><small class="jobleft" id="${id}left">Working out the time left…</small>${/^(areaprog|fprog)$/.test(id) ? liveTowns() : ""}`;
function paintBar(id, pct, left) {
  const bar = $(id + "bar"), l = $(id + "left");
  if (bar) bar.style.width = (pct >= 0 ? pct : 3) + "%";
  if (l) l.textContent = left || "Working out the time left…";
}
/** The towns an area scan has read so far, with your spot in each: it fills in while the scan runs. */
const liveTowns = () => `<div class="livetowns" aria-hidden="true">${(S.liveTowns || []).map((t) => `<span class="${t.rank ? (t.rank <= 3 ? "s-pass" : t.rank <= 10 ? "s-part" : "s-fail") : "s-none"}">${esc(t.name)} <b>${t.rank ? "#" + t.rank : "–"}</b></span>`).join("")}</div>`;
function paintTowns(list) { S.liveTowns = list; document.querySelectorAll(".livetowns").forEach((el) => (el.outerHTML = liveTowns())); }
const scanBox = (title, id, text, sub = "", stop = true) => `<div class="scanbox"><span class="sweep" aria-hidden="true"></span><div><b>${title}</b><p id="${id}">${esc(text)}</p>${sub ? `<small>${sub}</small>` : ""}</div>${stop ? `<button class="stopjob linkish">Stop</button>` : ""}<i class="scanbar" aria-hidden="true"></i></div>`;

// ------------------------------------------------------------------ rating a website: the scan stage
// The steps a whole-site rating goes through (lib/siterate.js progress), in order, and how far along each one is.
const STAGES = [["Homepage", /homepage/i, 4], ["Robots and sitemap", /robots|sitemap/i, 10], ["Reading pages", /crawling page/i, 14], ["Answers and AI access", /answers|ai crawler/i, 66], ["Speed", /timing the server/i, 78], ["Scoring", /scoring|treats ai/i, 92]];
function scanStep(me, text) {
  const i = STAGES.findIndex(([, re]) => re.test(text));
  if (i > me.step) me.step = i;
  const m = text.match(/crawling page (\d+) of up to (\d+)/i);
  if (m) { me.pages = Math.max(me.pages, +m[1] - 1); me.max = +m[2]; }
  if (me.step > 2) me.pages = Math.max(me.pages, me.reached || 0);
  if (me.step === 2) me.reached = me.pages;
}
const stagePct = (me) => me.step === 2 ? 14 + Math.round(48 * me.pages / (me.max || 30)) : STAGES[me.step]?.[2] ?? 0;
/**
 * A site being rated: a page being read by a moving beam, a tile lighting up for each page read, the steps ticking off
 * and a bar that fills. It all updates in place (paintScan), so nothing redraws while it runs.
 */
function scanStage(me) {
  const max = me.max || 30;
  return `<section class="stage" id="stage" aria-label="Rating ${esc(hostOf(me.origin))}">
    <div class="st-top"><div><small>Rating the whole site</small><b>${esc(hostOf(me.origin))}</b></div><span class="st-time" id="stagetime">${Math.round((Date.now() - me.t0) / 1000)}s</span><button class="stopjob linkish">Stop</button></div>
    <div class="st-screen" aria-hidden="true">
      <div class="st-page"><i class="st-nav"></i><i class="st-hero"></i>${[92, 78, 85, 60, 88, 70, 50].map((w, k) => `<i class="st-line" style="--w:${w}%;--k:${k}"></i>`).join("")}</div>
      <div class="st-beam"></div>
      <div class="st-count"><b id="stpages">${me.pages}</b><small>pages read</small></div>
    </div>
    <div class="st-tiles" aria-hidden="true">${Array.from({ length: max }, (_, k) => `<i class="${k < me.pages ? "on" : ""}" style="--k:${k}"></i>`).join("")}</div>
    <ol class="st-steps" id="ststeps">${STAGES.map(([label], i) => `<li class="${i < me.step ? "done" : i === me.step ? "now" : ""}"><i></i>${label}</li>`).join("")}</ol>
    <div class="st-meter" aria-hidden="true"><i id="stmeter" style="--p:${stagePct(me)}%"></i></div>
    <p class="st-now" id="scanprog" aria-live="polite">${esc(me.text)}</p>
  </section>`;
}
function paintScan(me) {
  const pct = stagePct(me);
  jobNotice({ text: me.text, pct, left: timeLeft(me.t0, pct, 100) });
  if (!$("stage")) return;
  $("scanprog").textContent = me.text;
  $("stpages").textContent = me.pages;
  $("stmeter").style.setProperty("--p", stagePct(me) + "%");
  document.querySelectorAll("#ststeps li").forEach((li, i) => (li.className = i < me.step ? "done" : i === me.step ? "now" : ""));
  const tiles = document.querySelectorAll(".st-tiles i");
  tiles.forEach((t, k) => t.classList.toggle("on", k < me.pages));
}

// ------------------------------------------------------------------ one job at a time, and Stop
const stopErr = () => Object.assign(new Error("Stopped"), { stopped: true });
/** p, but it ends with "Stopped" as soon as Stop is pressed (owner.stop). */
const stoppable = (p, owner) => new Promise((res, rej) => { owner.stop = () => rej(stopErr()); p.then(res, rej); });
/**
 * Run a job that uses the phone's Google or ChatGPT window. Only one at a time: they share that window. fn(job) gets
 * job.alive() (false once stopped) and job.guard(f) (f, refused once stopped, so a stopped job opens nothing new).
 */
async function withBrowser(label, fn) {
  if (S.job) { notice(`${esc(S.job.label)} is still running. Wait for it to finish, or press Stop.`); return; }
  if (navigator.onLine === false) { notice("This phone is offline. Connect to the internet, then try again."); return; }
  const job = { label, stopped: false };
  job.alive = () => S.job === job && !job.stopped;
  job.guard = (f) => (...a) => (job.alive() ? f(...a) : Promise.reject(stopErr()));
  S.job = job; paintBusy();
  try { return await fn(job); } finally { if (S.job === job) S.job = null; paintBusy(); }
}
/** The buttons that start a Google or ChatGPT job are off while one runs. */
const paintBusy = () => document.querySelectorAll(".needsweb").forEach((b) => { b.disabled = !!S.job; b.title = S.job ? `${S.job.label} is running` : ""; });
function stopJob() {
  S.stoppedAt = Date.now();
  const j = S.job;
  if (j) { j.stopped = true; j.stop?.(); }
  cancelBrowse();
  S.scanning?.abort?.abort(); S.scanning?.stop?.();
  if (S.weekly) S.weekly.stopped = true;
  if (S.setup) S.setupStopped = true;
  toast("Stopping…");
}
/** fn with the button off while it runs, so a second tap can't run it twice. */
const once = (b, fn) => async (...a) => { if (!b || b.disabled) return; b.disabled = true; try { return await fn(...a); } finally { if (b.isConnected) b.disabled = false; } };

// ------------------------------------------------------------------ report picture (before, or before and after)
const pointOf = (scan) => ({ t: scan.page.scannedAt, overall: scan.scores.overall, seo: scan.scores.seo, aeo: scan.scores.aeo, geo: scan.scores.geo,
  failing: scan.results.filter((r) => r.ratio != null && r.ratio < 0.999).length });
/** Pick a report (before, or before and after), see it, then send it through the phone's share menu. */
function reportSheet({ name, origin, scan, points }) {
  const first = points[0], last = points[points.length - 1];
  if (!last) return notice("Scan the site first.");
  const canCompare = points.length > 1 && first.t !== last.t;
  const sheet = $("sheet"), box = sheet.querySelector(".sheetbox"), me = {};
  const close = () => closeSheet();
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  const area = S.data.get("area:" + origin), areaLine = area ? areaSummary(area).headline.replace(/^You /, "Shows ") : "";
  const fixes = (scan || scanOf(origin))?.results?.filter((r) => r.ratio != null && r.ratio < 0.999 && r.cat !== "info").sort((a, b) => (b.gain || 0) - (a.gain || 0)).map((r) => ({ name: r.name, gain: r.gain })) || [];
  const pick = () => {
    box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Send a report picture</h2><button id="rclose" class="linkish">Close</button></div>
      <p class="lede">A picture of ${esc(name)}'s scores to send a client in a text, email or chat.</p>
      <div class="tiles"><button class="tile" data-rk="before"><b>Before</b><small>Where it stands now: the scores and the top fixes (${when(last.t)}).</small></button>
      <button class="tile" data-rk="compare" ${canCompare ? "" : "disabled"}><b>Before &amp; after</b><small>${canCompare ? `First scan (${when(first.t)}) next to the newest (${when(last.t)}).` : "Needs two scans: scan the site again after the fixes."}</small></button></div>`;
    $("rclose").onclick = close;
    box.querySelectorAll("[data-rk]").forEach((b) => (b.onclick = () => make(b.dataset.rk)));
  };
  const make = async (kind) => {
    box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Making the picture…</h2></div><div class="rprev wait"></div>`;
    let url;
    try { url = await reportImage({ kind, name, host: hostOf(origin), first, last, fixes, areaLine }); } catch (e) { return fail(e); }
    if (S.sheetOwner !== me) return;
    const file = `${hostOf(origin).replace(/[^a-z0-9]+/gi, "-")}-${kind === "compare" ? "before-after" : "report"}-${last.t.slice(0, 10)}.png`;
    box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">${kind === "compare" ? "Before &amp; after" : "Before"}</h2><button id="rclose" class="linkish">Close</button></div>
      <img class="rprev" src="${url}" alt="Report picture for ${esc(name)}">
      <div class="btns stack"><button id="rsend" class="primary">Send</button><button id="rback">Pick another</button></div>`;
    $("rclose").onclick = close; $("rback").onclick = pick;
    $("rsend").onclick = once($("rsend"), async () => {
      const how = await shareImage(url, file, `${name}: SEO report from SEO God Mode`).catch(fail);
      if (how === "downloaded") toast("Saved the picture");
    });
  };
  pick();
  openSheet(me);
}

// ------------------------------------------------------------------ the weekly check
const weeklyAreas = () => localStorage.getItem("sgm.weeklyAreas") !== "off";
const weeklyOn = () => localStorage.getItem("sgm.weekly") !== "off";
const WEEK = 6.5 * 864e5;
/**
 * Rescan every business and client scanned more than a week ago (all of them when asked), then say what changed: a
 * notification, a card on Sites and the widget. Runs when the reminder is tapped or the app opens a week after the last.
 */
async function weeklyCheck({ asked = false, fromReminder = false } = {}) {
  if (!asked && !weeklyOn()) return;
  if (S.weekly || S.scanning || S.job || S.auditing || S.setup) { if (asked) notice("Something is still running. Run the weekly check once it's done."); return; }
  const last = +localStorage.getItem("sgm.weeklyLast") || 0;
  // The first time: start counting from now (and set up the reminder), so nothing rescans right after installing.
  if (!last && !asked) { localStorage.setItem("sgm.weeklyLast", String(Date.now())); weeklyReminder(true); return; }
  if (!asked && !fromReminder && Date.now() - last < WEEK) return;
  const due = owned().filter((s) => { const p = trend(s.origin).at(-1); return p && (asked || Date.now() - Date.parse(p.t) > WEEK); });
  if (navigator.onLine === false) { if (asked || fromReminder) notice("This phone is offline. The weekly check runs next time you open the app online."); return; }
  if (!due.length) {
    localStorage.setItem("sgm.weeklyLast", String(Date.now()));
    if (asked) toast(owned().length ? "Scan your businesses once first, then the weekly check rescans them" : "Add your business or a client first"); return; }
  const me = (S.weekly = { i: 0, n: due.length, name: "" }), rows = [];
  render();
  await keepRunning("Weekly check", `Rescanning ${due.length} site${due.length === 1 ? "" : "s"}. This goes away when it's done.`);
  try {
    for (const [i, s] of due.entries()) {
      if (me.stopped) break;
      me.i = i + 1; me.name = s.name; paintWeekly();
      const before = trend(s.origin).at(-1);
      const scan = await scanSite(s.origin, { quiet: true });
      if (scan) rows.push({ name: s.name, origin: s.origin, before: before?.overall ?? null, after: scan.scores.overall });
    }
    // Then the area maps that are a week old, or never made: where each business ranks, town by town.
    const maps = weeklyAreas() && canSearch() ? due.filter((s) => { const a = S.data.get("area:" + s.origin); return !a || Date.now() - Date.parse(a.t) > WEEK; }) : [];
    if (maps.length && !me.stopped) await withBrowser("Weekly check", async (job) => {
      for (const [i, s] of maps.entries()) {
        if (!job.alive()) break;
        me.name = s.name; me.i = i + 1; me.n = maps.length;
        await refreshArea(s, job, (t) => { me.text = `Area map of ${s.name} (${i + 1} of ${maps.length}): ${t}`; paintWeekly(); jobNotice({ text: me.text }); }).catch((e) => { if (e?.stopped) throw e; });
      }
    }).catch((e) => { if (!e?.stopped) throw e; });
  } catch (e) { if (!e?.stopped) fail(e); }
  finally { S.weekly = null; stopKeepRunning(); }
  await refreshAll();
  // Nothing could be read: say so, and try again next time instead of waiting another week.
  if (!rows.length) { if (!me.stopped) notify("Weekly check didn't work", `Couldn't read ${due.map((s) => s.name).join(", ")}. It tries again next time you open the app.`); return render(); }
  localStorage.setItem("sgm.weeklyLast", String(Date.now()));
  rows.sort((a, b) => (a.after - (a.before ?? a.after)) - (b.after - (b.before ?? b.after)));
  localStorage.setItem("sgm.weeklyResult", JSON.stringify({ t: new Date().toISOString(), rows }));
  const line = (r) => { const d = r.before == null ? null : r.after - r.before; return `${r.name} ${r.after}${d ? ` (${d > 0 ? "+" : "−"}${Math.abs(d)})` : ""}`; };
  // Say what happened (a town lost, a check that broke), not just the scores.
  // Each thing is announced once.
  const all = due.flatMap((s) => siteMoves(s.origin)), told = (() => { try { return JSON.parse(localStorage.getItem("sgm.told") || "null"); } catch { return null; } })();
  const said = freshMoves(all.filter((m) => m.kind !== "do"), told), news = newsLine(said.fresh);
  localStorage.setItem("sgm.told", JSON.stringify(said.told));
  notify(news ? `Weekly check: ${news.title[0].toLowerCase()}${news.title.slice(1)}` : "Weekly check: nothing new got worse", news ? news.body : rows.map(line).join(", ") + (rows.length < due.length && !me.stopped ? `. Couldn't read ${due.filter((s) => !rows.some((r) => r.origin === s.origin)).map((s) => s.name).join(", ")}` : ""));
  toast(`Weekly check done: ${rows.length} rescanned`);
  updateWidget(); render();
}
const paintWeekly = () => { const el = $("weeklyprog"); if (el && S.weekly) el.textContent = S.weekly.text || `Rescanning ${S.weekly.name} (${S.weekly.i} of ${S.weekly.n})…`; };
function weeklyCard() {
  if (S.weekly) return scanBox("Weekly check", "weeklyprog", S.weekly.text || `Rescanning ${S.weekly.name || "…"} (${S.weekly.i} of ${S.weekly.n})…`, "Each business and client, one after another.");
  let r; try { r = JSON.parse(localStorage.getItem("sgm.weeklyResult") || "null"); } catch {}
  if (!r?.rows?.length) return "";
  return `<div class="weekly"><div class="sheethead"><b>Weekly check <small>${when(r.t)}</small></b><button id="weeklyhide" class="linkish">Hide</button></div>
    ${r.rows.map((x) => { const d = x.before == null ? null : x.after - x.before; return `<button class="wrow" data-open="${esc(x.origin)}"><span>${esc(x.name)}</span><span><b class="${status(x.after)}">${x.after}</b>${d ? ` <i class="delta ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${d}</i>` : d === 0 ? ` <small>no change</small>` : ""}</span></button>`; }).join("")}</div>`;
}

// ------------------------------------------------------------------ the home-screen widget
function widgetSite() { const biz = owned(), want = localStorage.getItem("sgm.widgetSite"); return biz.find((b) => b.origin === want) || biz.find((b) => b.role === "mine") || biz[0] || null; }
/**
 * What the home-screen widgets show: every business and client (scores, the last scans' overall scores, when), which one
 * is the main one (the one chosen in Account, else your first), and the main one's area map (each town as km east and
 * north of the business, with your rank there).
 */
function updateWidget() {
  if (!canWidget()) return;
  syncWatch();
  const main = widgetSite();
  const list = owned().sort((a, b) => (a === main ? -1 : b === main ? 1 : a.role === b.role ? 0 : a.role === "mine" ? -1 : 1));
  const sites = list.slice(0, 12).map((s) => {
    const h = trend(s.origin), p = h.at(-1);
    return { o: s.origin, name: s.name, role: s.role, overall: p?.overall ?? null, seo: p?.seo ?? null, aeo: p?.aeo ?? null, geo: p?.geo ?? null,
      hist: h.slice(-12).map((x) => x.overall).filter((x) => x != null), t: p ? Date.parse(p.t) || 0 : 0 };
  });
  const area = main && (S.data.get("area:" + main.origin) || list.map((s) => S.data.get("area:" + s.origin)).find(Boolean));
  const areaOf = area && (S.data.get("area:" + main.origin) ? main : list.find((s) => S.data.get("area:" + s.origin) === area));
  const home = area?.home, cos = home ? Math.cos((home.lat * Math.PI) / 180) : 1;
  setWidget({ main: main?.origin || null, sites,
    area: area && home ? { o: areaOf.origin, name: areaOf.name, keyword: area.keyword || "", reach: area.reachKm || 0,
      towns: area.towns.filter((t) => t.lat != null && t.lng != null).slice(0, 40).map((t) => ({ n: String(t.label || "").split(",")[0], rank: t.read ? t.rank || null : null, read: !!t.read,
        x: +((t.lng - home.lng) * 111.32 * cos).toFixed(2), y: +((t.lat - home.lat) * 110.57).toFixed(2) })) } : null });
}
/** A widget tap: open the page it's for. */
function widgetAction(a) {
  const [what, origin] = [String(a).split(":")[0], String(a).slice(String(a).indexOf(":") + 1)];
  S.pairing = false; S.paired = null; if (!$("sheet")?.hidden) closeSheet();
  if (what === "open" && S.sites.has(origin)) return openSite(origin);
  if (what === "map" && S.sites.has(origin)) { S.tab = "compare"; S.compare = origin; S.ctab = "map"; S.open = null; render(); return scrollTo(0, 0); }
  if (what === "prospect") { S.tab = "prospect"; S.open = null; render(); return scrollTo(0, 0); }
  S.tab = "sites"; S.open = null; render(); scrollTo(0, 0);
  if (what === "rate") setTimeout(() => $("pasteurl")?.focus(), 150);
  if (what === "rescan") { if (owned().length) rescanAll(); else notice("Add your business or a client first, then rescan."); }
}

// ------------------------------------------------------------------ shared into the app
const MAPS = /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)/i;
const SOCIAL = /(^|\.)(facebook|instagram|yelp|linktr|nextdoor|tiktok)\.[a-z.]+$/i;
/** A link from Chrome is rated; a place from Google Maps is read, then its website rated (or, with none, it's a prospect). */
async function handleShared(text) {
  const url = String(text).match(/https?:\/\/[^\s<>"']+/i)?.[0];
  notice(""); S.tab = "sites"; S.pairing = false; S.paired = null;
  if (!url) { render(); return notice("That share has no web link in it. Share a page from Chrome, or a place from Google Maps."); }
  if (MAPS.test(url)) return sharedPlace(url, String(text).replace(url, "").trim());
  let o; try { o = originOf(url); } catch { return notice("That link isn't a website address."); }
  if (S.sites.has(o)) return openSite(o);
  const had = S.recent?.find((r) => r.origin === o);
  S.open = o; S.lookup = had ? { origin: o, scan: had.scan } : null; scrollTo(0, 0);
  if (had) return render();
  if (S.scanning) { render(); return notice("A scan is already running. Wait for it to finish, then share the link again."); }
  scanSite(o);
}
async function sharedPlace(url, label) {
  render();
  if (!canSearch()) return notice("Opening a Google Maps place needs the Android app.");
  const name = label.split("\n")[0].trim();
  toast(`Opening ${name || "the place"} on Google Maps…`);
  const r = await withBrowser("Reading a Google Maps place", (job) => stoppable(searchMaps(url, readGoogle), job)).catch((e) => (fail(e), undefined));
  if (r === undefined) return;
  const b = r?.business;
  if (!b) return notice("Couldn't read that place on Google Maps. Open it in Maps and share it again.");
  let site = null; try { site = b.website ? originOf(b.website) : null; } catch {}
  if (site && !SOCIAL.test(hostOf(site))) { if (S.sites.has(site)) return openSite(site); S.open = site; S.lookup = null; scrollTo(0, 0); return scanSite(site); }
  // No website of its own: a prospect.
  const town = (b.address || "").split(",").slice(-2).join(",").replace(/\d{5}(-\d{4})?/, "").trim();
  const p = { name: b.name || name, category: b.category || null, rating: b.rating ?? null, reviews: b.reviews ?? null, address: b.address || null, phone: b.phone || null, noSite: true,
    socialOnly: site ? hostOf(site).split(".")[0].replace(/^./, (c) => c.toUpperCase()) : null };
  const sheet = $("sheet"), box = sheet.querySelector(".sheetbox");
  sheet.onclick = (e) => { if (e.target === sheet) closeSheet(); };
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">${esc(p.name)} has no website</h2><button id="spclose" class="linkish">Close</button></div>
    <p class="lede">Its Google Maps page ${p.socialOnly ? `links to a ${esc(p.socialOnly)} page, not a website of its own` : "doesn't link to a website"}. That makes it a prospect.${p.reviews != null ? ` ${p.reviews} Google reviews${p.rating != null ? `, ${p.rating}★` : ""}.` : ""}</p>
    <div class="btns stack"><button id="sppitch" class="primary">Copy a message to send them</button><button id="spmore">Find more like it</button></div>`;
  $("spclose").onclick = () => closeSheet();
  $("sppitch").onclick = () => copy(pitchText(p, { trade: (p.category || "businesses").toLowerCase(), town: town || "your area" }), "Message copied");
  $("spmore").onclick = () => { closeSheet(); S.tab = "prospect"; S.open = null; S.prospectPre = { trade: (p.category || "").toLowerCase(), town }; render(); };
  openSheet({});
}

// ------------------------------------------------------------------ prospecting
function renderProspect() {
  const last = S.data.get("prospects:last"), run = S.prospecting, pre = S.prospectPre || {};
  $("view").innerHTML = `<form id="pform" class="ratehero prospecthero"><label for="ptrade">Find businesses to help</label>
      <small>Pick a trade and a town. You get the businesses Google Maps shows there, weakest websites first, and a message to send each one.</small>
      <input id="ptrade" class="search big" placeholder="Trade, like roofer" autocomplete="off" value="${esc(pre.trade ?? last?.trade ?? "")}" aria-label="Trade">
      <div class="row"><input id="ptown" class="search big" placeholder="Town, like York, PA" autocomplete="off" value="${esc(pre.town ?? last?.town ?? "")}" aria-label="Town"><button class="primary needsweb"${canSearch() ? "" : " disabled"}>Find</button></div></form>
    ${canSearch() ? "" : `<p class="unknowns">Prospecting needs the Android app: it searches Google Maps on the phone.</p>`}
    ${run ? scanBox("Finding prospects…", "pprog", run.text, "Reads Google Maps, opens the ones with no website to make sure, then rates the websites. A few minutes; you can leave the app.") : ""}
    ${last && !run ? prospectList(last) : !run ? `<div class="emptybox"><b>No prospects yet</b><p>Try a trade you know well in a town near you. You can also share a place from Google Maps into this app to check just that one.</p></div>` : ""}`;
  $("pform").onsubmit = (e) => { e.preventDefault(); prospect($("ptrade").value.trim(), $("ptown").value.trim()); };
  const list = last?.list || [];
  document.querySelectorAll("[data-pitch]").forEach((b) => (b.onclick = () => copy(pitchText(list[+b.dataset.pitch], last), "Message copied")));
  document.querySelectorAll("[data-ptrack]").forEach((b) => (b.onclick = () => quickAdd({ role: "client", url: list[+b.dataset.ptrack].origin })));
}
function prospectList(r) {
  const none = r.list.filter((p) => p.noSite === true).length, weak = r.list.filter((p) => p.scores?.overall != null && p.scores.overall < 65).length;
  const tel = (n) => String(n || "").replace(/[^\d+]/g, "");
  return `<h2 class="sec">${r.list.length} ${esc(r.trade)} in ${esc(r.town)} <small>${when(r.t)}</small></h2>
    <p class="lede">${none} with no website, ${weak} with a weak one (under 65).</p>
    <div class="list plist">${r.list.map((p, i) => `<div class="prow">
      <div class="phead"><div><b>${esc(p.name)}</b><small>${esc([p.category, p.rating != null ? `${p.rating}★` : "", p.reviews != null ? `${p.reviews} reviews` : "", p.origin ? hostOf(p.origin) : ""].filter(Boolean).join(" · "))}</small></div>
        ${p.scores ? ring(p.scores.overall) : `<span class="ptag ${p.noSite ? "s-fail" : "s-none"}">${p.noSite ? "No site" : "Not rated"}</span>`}</div>
      ${p.why?.length ? `<div class="pwhy">${p.why.map((w) => `<span>${esc(w)}</span>`).join("")}</div>` : ""}
      <div class="btns"><button data-pitch="${i}" class="primary">Copy message</button>${p.origin ? `<button data-ptrack="${i}">Add as client</button>` : ""}${tel(p.phone) ? `<a class="btn" href="tel:${esc(tel(p.phone))}">Call</a>` : ""}<a class="btn" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(`${p.name} ${p.address || r.town}`)}" target="_blank" rel="noopener">Maps</a></div></div>`).join("")}</div>
    <p class="unknowns">Only what Google Maps showed and the website checks found. “No website” means its Google page was opened and shows none.</p>`;
}
async function prospect(trade, town) {
  if (!trade || !town) return notice("Type a trade (like roofer) and a town (like York, PA).");
  if (S.job) return notice(`${esc(S.job.label)} is still running. Wait for it to finish, or press Stop.`);
  S.prospectPre = { trade, town };
  S.prospecting = { text: "Starting…" }; render();
  const progress = (t) => { if (!t || !S.prospecting) return; S.prospecting.text = t; jobNotice({ text: t }); const el = $("pprog"); if (el) el.textContent = t; };
  await keepRunning(`Finding ${trade} in ${town}`, "Keeps going in the background. This goes away when it's done.");
  try {
    const r = await withBrowser(`Prospecting ${trade} in ${town}`, (job) => stoppable(findProspects({ trade, town, alive: job.alive, onProgress: progress,
      searchMaps: job.guard((q, { list }) => searchMaps(q, readGoogle, progress, null, { list })),
      rate: job.guard((o) => rateSite(o + "/", { maxPages: 10 })) }), job));
    if (r) {
      S.data.set("prospects:last", r); await putData(["prospects:last"]);
      toast(r.list.length ? `Found ${r.list.length} ${trade} in ${town}` : `Google Maps showed no ${trade} in ${town}`);
    }
  } catch (e) { fail(e); }
  finally { S.prospecting = null; stopKeepRunning(); lastScreen = null; render(); }
}

const SITE_TABS = { overview: "Overview", areas: "Areas", google: "Google", audit: "Business audit", keywords: "Keywords", competitors: "Competitors", settings: "Edit" };
/** A row of section buttons; the chosen one is filled. */
const segs = (attr, tabs, on) => `<div class="segs" role="tablist">${Object.entries(tabs).map(([k, l]) => `<button role="tab" ${attr}="${k}" aria-selected="${k === on}">${l}</button>`).join("")}</div>`;

function renderSite(o) {
  const s = S.sites.get(o);
  if (!s) return S.lookup?.origin === o || S.scanning?.origin === o ? renderLookup(o) : ((S.open = null), renderSites());
  const owns = s.role === "mine" || s.role === "client";
  const tabs = owns ? SITE_TABS : { overview: "Overview", keywords: "Keywords", settings: "Edit" };
  const tab = tabs[S.stab] ? S.stab : "overview";
  const h = trend(o), p = h[h.length - 1] || null;
  const of = s.competitorOf && S.sites.get(s.competitorOf);
  const body = { overview: siteOverview, areas: siteAreas, google: siteGoogle, audit: siteAudit, keywords: siteKeywords, competitors: siteCompetitors, settings: siteSettings }[tab](s, o);
  $("view").innerHTML = `<nav class="crumb"><button class="back" id="back">‹ Sites</button></nav>
    <div class="hero"><div><b>${esc(s.name)}</b><small>${ROLES[s.role]}${of ? ` ${s.role === "general" ? "linked to" : "of"} <button class="linkish" data-open="${esc(of.origin)}">${esc(of.name)}</button>` : ""} · <a href="${safeHref(o)}" target="_blank" rel="noopener">${esc(hostOf(o))}</a></small></div>${tab === "settings" ? "" : `<button id="editsite" class="linkish">Edit</button>`}</div>
    ${tab === "audit" ? "" : scoreBoxes(p, S.fresh === o ? h[h.length - 2] : null, S.fresh === o)}
    ${segs("data-stab", tabs, tab)}
    <div class="segbody">${body}</div>`;
  $("back").onclick = () => { S.open = null; render(); };
  if ($("editsite")) $("editsite").onclick = () => { S.stab = "settings"; render(); };
  document.querySelectorAll("[data-stab]").forEach((b) => (b.onclick = () => { S.stab = b.dataset.stab; render(); }));
  bindOpen();
  bindSite(s, o);
}

function siteOverview(s, o) {
  const running = S.scanning?.origin === o, h = trend(o), scan = scanOf(o), area = S.data.get("area:" + o), owns = ["mine", "client"].includes(s.role);
  const failed = scan ? scan.results.filter((r) => r.ratio != null && r.ratio < 0.999 && r.cat !== "info").sort((a, b) => (b.gain || 0) - (a.gain || 0)) : [];
  const anyData = scan || S.data.get("baudit:" + o) || area;
  // In order: what to do, where it ranks, what to fix, the summary, then the history.
  return `${running ? scanStage(S.scanning) : ""}
    ${owns ? autopilotHtml(promptData(o), autoOf(o), S.data.get("autolog:" + o)) : ""}
    ${anyData ? promptCard(owns) : ""}
    <div class="actions">
      ${running ? "" : `<button id="scannow"${scan ? "" : ` class="primary wide"`}>${scan ? "Scan the site again" : "Scan the site"}</button>`}
      ${canSearch() ? `<button id="sitearea" class="needsweb">${area ? "Scan the area again" : "Scan the area"}</button>` : ""}
      <button id="planarea">Plan where to rank</button>
      ${h.length ? `<button id="report">Send report picture</button>` : ""}
      ${owns && (h.length || S.data.get("gsc:" + o)) ? `<button id="monthly">Monthly report</button>` : ""}
    </div>
    ${running ? "" : movesHtml(siteMoves(o))}
    ${running ? "" : mapSection(s.name, o)}
    ${failed.length ? `<h2 class="sec">Top fixes <small>${failed.length} · points each adds</small></h2><div class="list">${failed.slice(0, 6).map(fixRow).join("")}</div>
      <div class="btns stack"><button id="copyfix">Copy fix prompt${failed.length > 6 ? ` (all ${failed.length})` : ""}</button></div>` : ""}
    ${scan ? `<details class="fold"><summary>Summary <small>scanned ${when(scan.page.scannedAt)}</small></summary><div class="pad summarytext">${summaryText(scan).split("\n").map((l) => `<p>${esc(l)}</p>`).join("")}</div></details>`
      : running ? "" : `<div class="emptybox"><b>Not scanned yet</b><p>Press Scan the site to rate it on this phone. Scans from the Chrome extension show up here too.</p></div>`}
    ${h.length > 1 ? `<h2 class="sec">Score history</h2>${lineChart([{ name: "Overall", cls: "main", points: h.map((x) => ({ t: x.t, v: x.overall })) }], { label: s.name + " score history" })}` : ""}`;
}
/** Everything measured about a business, for its prompts (lib/growth.js). */
const promptData = (o) => ({ biz: { ...bizInfo(o), name: S.sites.get(o)?.name || bizInfo(o).name, origin: o }, scan: scanOf(o), audit: S.data.get("baudit:" + o) || null, area: S.data.get("area:" + o) || null,
  best: S.data.get("best:" + o) || null, report: S.data.get("kwreport:" + o) || null, gsc: S.data.get("gsc:" + o) || null, ai: S.data.get("ai:" + o) || null, rivals: ["mine", "client"].includes(S.sites.get(o)?.role) ? biggest(o) : [] });
/** The prompts for a site: website and areas in one, or each on its own. */
const promptCard = (areas) => `<section class="promptcard" aria-label="Prompts"><b>Prompts for your AI assistant</b><p>Built from everything scanned so far. Paste one with the website's code open.</p>
  <button id="bizprompt" class="primary">Website and areas in one</button>
  <div class="pcrow"><button id="webprompt">Website only</button>${areas ? `<button id="townsprompt">Areas only</button>` : ""}</div>
  <button id="plainprompt" class="linkish">Plain-English version, for someone who doesn't code</button></section>`;
function bindPrompts(o, after = () => {}) {
  const on = (id, make, said) => { if ($(id)) $(id).onclick = () => { copy(make(promptData(o)), said); after(); }; };
  on("bizprompt", bothPrompt, "Website and area prompt copied");
  on("webprompt", websitePrompt, "Website prompt copied");
  on("townsprompt", areasPrompt, "Area prompt copied");
  on("plainprompt", plainPrompt, "Plain-English prompt copied");
}
/** The prompts from the home screen, in a sheet. */
function promptSheet(s) {
  const o = s.origin, box = $("sheet").querySelector(".sheetbox"), weak = S.data.get("kwreport:" + o)?.rows?.some((r) => group(r.pos) !== "top"), d = promptData(o);
  const not = [!d.scan && "website scan", !d.area && "area scan", !d.report && "keyword check", !d.gsc && "Search Console"].filter(Boolean);
  // The site's own page may be drawn behind the sheet with the same buttons: these are the only ones while it's open.
  if (S.open) { S.open = null; render(); }
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">${esc(s.name)}</h2><button id="prclose" class="linkish">Close</button></div>${promptCard(true)}
    <div class="btns stack">${weak ? `<button id="prkw">Keywords not in the top 3</button>` : ""}<button id="prjob">A finished job, turned into a page</button></div>
    ${not.length ? `<p class="unknowns">Not run yet: ${not.join(", ")}. The prompt says so and still works; each one makes it more exact.</p>` : ""}`;
  $("sheet").onclick = (e) => { if (e.target === $("sheet")) closeSheet(); };
  $("prclose").onclick = closeSheet;
  bindPrompts(o);
  if ($("prkw")) $("prkw").onclick = () => copy(keywordPrompt(o, S.data.get("kwreport:" + o)), "Keyword prompt copied");
  $("prjob").onclick = () => jobSheet(s);
  openSheet({});
}
// ------------------------------------------------------------------ Autopilot (lib/autopilot.js): goals here, the work in an AI chat
const autoOf = (o) => S.data.get("auto:" + o) || null;
const saveAuto = async (o, cfg) => { S.data.set("auto:" + o, cfg); await putData(["auto:" + o]); };
function autopilotSheet(s) {
  const o = s.origin, box = $("sheet").querySelector(".sheetbox");
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Goals for ${esc(s.name)}</h2><button id="apclose" class="linkish">Close</button></div>${goalsForm(promptData(o), autoOf(o), biggest(o).map((x) => x.name))}`;
  $("sheet").onclick = (e) => { if (e.target === $("sheet")) closeSheet(); };
  $("apclose").onclick = closeSheet;
  $("apform").onsubmit = async (e) => {
    e.preventDefault();
    const got = readGoals(box); if (got.error) return toast(got.error);
    await saveAuto(o, turnOn(autoOf(o), got, promptData(o))); closeSheet(); render(); toast("Autopilot is on");
  };
  if ($("apoff")) $("apoff").onclick = async () => { await saveAuto(o, turnOff(autoOf(o))); closeSheet(); render(); toast("Autopilot is off"); };
  openSheet({});
}
/** A finished job: where and what, then a prompt that makes the page, the Google post and the review request. */
function jobSheet(s) {
  const o = s.origin, box = $("sheet").querySelector(".sheetbox"), area = S.data.get("area:" + o), best = S.data.get("best:" + o);
  const towns = [...new Set([...(best?.areas || []).map((a) => a.label), ...(area?.towns || []).filter((t) => t.read && !(t.rank === 1)).map((t) => t.label)])].slice(0, 30);
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Finished a job?</h2><button id="jbclose" class="linkish">Close</button></div>
    <p class="lede">A real job is the best way to rank in its town. This makes one prompt for a page about it, a Google post and a text asking for a review.</p>
    <form id="jbform"><div class="field"><label for="jbtown">Town</label><input id="jbtown" class="search" list="jbtowns" autocomplete="off" placeholder="${esc(towns[0] || "York, PA")}"><datalist id="jbtowns">${towns.map((t) => `<option value="${esc(t)}">`).join("")}</datalist></div>
    <div class="field"><label for="jbwhat">What was done</label><input id="jbwhat" class="search" autocomplete="off" placeholder="${esc(bizInfo(o).services[0] || "What you did, in a few words")}"></div>
    <div class="btns stack"><button class="primary">Copy the prompt</button></div></form>`;
  $("sheet").onclick = (e) => { if (e.target === $("sheet")) closeSheet(); };
  $("jbclose").onclick = closeSheet;
  $("jbform").onsubmit = (e) => { e.preventDefault(); const town = $("jbtown").value.trim(), what = $("jbwhat").value.trim(); if (!town || !what) return toast("Add the town and what was done"); copy(jobPrompt(promptData(o), { town, what }), "Job prompt copied"); };
  openSheet({});
}
/** The Areas tab: the best areas to win, then every town scanned, each with its own prompt. */
function siteAreas(s, o) {
  const area = S.data.get("area:" + o), best = S.data.get("best:" + o) || null, running = S.areaRunning === o && S.areaText;
  const busy = running ? `${scanBox("Checking the towns on Google", "areaprog", S.areaText, "Keeps going with the screen off.")}${jobBar("areaprog")}` : null;
  return `${bestHtml(best, area, { canCheck: canSearch(), busy, town: locationsOf(bizInfo(o))[0] || area?.home?.label || "" })}
    <h2 class="sec">Every town <small>${area ? `scanned ${when(area.t)}` : "not scanned"}</small></h2>
    ${area ? `<div class="btns stack"><button id="townsprompt" class="primary">Copy the area prompt</button>${canSearch() ? `<button id="sitearea" class="needsweb">Scan the area again</button>` : ""}</div><p class="unknowns">The area prompt covers every town below and says what to do in each. Tap a town for a prompt about only that one.</p>${areaTowns(area, o)}`
      : `<p class="lede">Scan the area to see where this business shows up in each town around it, who is above it, and get a prompt for each town.</p>${canSearch() ? `<div class="btns stack"><button id="sitearea" class="needsweb">Scan the area</button></div>` : `<p class="unknowns">Scanning needs the Android app.</p>`}`}`;
}
function bindAreas(s, o) {
  bindBest($("view"), {
    onFind: async ({ goal, miles, home }) => { try { const r = await findBest({ home, goal, miles }); S.data.set("best:" + o, r); await putData(["best:" + o]); const y = scrollY; render(); scrollTo(0, y); } catch (e) { fail(e); } },
    onCheck: () => checkBest(o),
    onCopy: (i) => { const d = promptData(o), a = i == null ? null : d.best?.areas[i]; copy(a ? townPrompt(d, a.label, a) : areasPrompt(d), a ? `Prompt for ${a.label} copied` : "Area prompt copied"); },
  });
}
/** Search Google in the best areas' towns that weren't scanned yet, and add them to the map. */
async function checkBest(o) {
  const s = S.sites.get(o), best = S.data.get("best:" + o), old = S.data.get("area:" + o), towns = townsToCheck(best, old);
  if (!towns.length || S.areaRunning) return;
  if (S.job) return notice(`${esc(S.job.label)} is still running. Wait for it to finish, or press Stop.`);
  S.areaRunning = o; S.areaText = "Starting…"; render();
  await keepRunning(`Checking ${s.name}'s best areas`, "Searches Google in each town. This goes away when it's done.");
  let done = "";
  try {
    await withBrowser(`Checking ${s.name}'s best areas`, async (job) => {
      const t0 = Date.now();
      const progress = (t, p) => { S.areaText = t; const el = $("areaprog"); if (el) el.textContent = t; const pct = p?.total ? Math.min(99, (100 * p.done) / p.total) : -1, left = p ? timeLeft(t0, p.done, p.total) : ""; paintBar("areaprog", pct, left); jobNotice({ text: t, pct, left }); };
      // No map yet: a full scan, which includes these towns. Otherwise only these, added to the map there is.
      if (!old) { await refreshArea(s, job, progress); done = areaSummary(S.data.get("area:" + o)).headline; return; }
      const more = await areaScanRun(o, bizInfo(o), old.searches?.[0] || old.keyword, job, progress, old.searches || null, false, towns);
      const got = more.towns.filter((t) => towns.some((x) => x.name === t.name) && t.read);
      done = `${got.length} town${got.length === 1 ? "" : "s"} checked, you show up in ${got.filter((t) => t.rank).length}`;
    });
    if (done) { toast(done); notify(`${s.name}: best areas checked`, `${done}.`); }
  } catch (e) { fail(e); }
  finally { S.areaRunning = null; S.areaText = ""; stopKeepRunning(); render(); }
}
/** Where a site ranks: the score map, then the Google Maps ranks town by town (folded) when its area was scanned. */
const mapSection = (name, o) => {
  const area = S.data.get("area:" + o);
  if (!area && S.areaRunning === o && S.areaText) return `<h2 class="sec">Where it ranks</h2>${scanBox("Scanning the area", "areaprog", S.areaText, "Google is searched in the towns around it. This keeps going with the screen off.", false)}${jobBar("areaprog")}`;
  return `<h2 class="sec">Where it ranks <small>${area ? `${area.towns.some((t) => t.src) ? "Google" : "Google Maps"}, ${when(area.t)}` : "by website score"}</small></h2>${scoreMapHtml("sitemap", name, { metric: S.metric, view: S.mapView, area, search: S.mapSearch ?? -1 })}
    ${area ? `<details class="fold"><summary>Town by town <small>${esc(areaSummary(area).headline)}</small></summary><div class="pad">${areaTowns(area, o)}</div></details>`
      : `<p class="unknowns">${canSearch() ? "Scan the area to see where it ranks on Google Maps in each town around it." : "Scanning where it ranks on Google Maps needs the Android app."}</p>`}`;
};

function siteKeywords(s, o) {
  const kws = s.keywords, report = S.data.get("kwreport:" + o);
  const weak = report ? report.rows.filter((r) => group(r.pos) !== "top") : [];
  return `${kws.length ? `<table class="mini"><tr><th>Search</th><th>Position</th><th></th></tr>${kws.map((q) => { const r = latestPos(o, q); return `<tr><td>${esc(q)}${r ? `<small class="when">${when(r.t)}</small>` : ""}</td><td class="${r ? posStatus(r.pos) : ""}"><b class="posn">${r ? (r.pos ? "#" + r.pos : "not top " + (r.of || 10)) : "not checked"}</b>${r?.biz && r.biz < r.pos ? `<small class="when">#${r.biz} among businesses</small>` : ""}</td><td><button class="tdel inline" data-rmkw="${esc(q)}" aria-label="Remove ${esc(q)}">×</button></td></tr>`; }).join("")}</table>
      ${S.checking?.origin === o ? scanBox("Checking Google…", "checkprog", S.checking.text)
        : canSearch() ? `<div class="btns stack"><button id="checkkw" class="primary needsweb">Check positions on Google</button></div><p class="unknowns">Opens Google on this phone and searches each keyword. If Google asks for a robot check, solve it there and the check carries on. These are automatic Google searches, which Google's rules don't allow without its permission. It may ask for a robot check or block searches for a while. For your own sites, Search Console shows your average spot without searching.</p>`
        : `<p class="unknowns">Checking positions needs the Android app.</p>`}` : `<p class="lede">Add the searches this site should show up for. Then check where it ranks on Google.</p>`}
    <form id="addkw" class="field"><label for="kwin">Add keywords (comma separated)</label><div class="row"><input id="kwin" class="search" placeholder="roof repair york pa"><button>Add</button></div></form>
    ${report?.rows?.length ? `<h2 class="sec">Keyword report <small>${when(report.t)}</small></h2>
      <div class="kwsum"><span class="s-pass"><b>${report.rows.filter((r) => group(r.pos) === "top").length}</b>top 3</span><span class="s-part"><b>${report.rows.filter((r) => group(r.pos) === "close").length}</b>rest of page 1</span><span class="s-fail"><b>${report.rows.filter((r) => group(r.pos) === "behind").length}</b>further down</span></div>
      ${weak.length ? `<div class="list">${weak.map((r) => `<div class="factor"><span class="dot ${posStatus(r.pos)}"></span><div><b>${esc(r.q)} · ${r.pos ? "#" + r.pos : "not in top " + (r.of || 10)}</b>${r.score != null ? `<small>on-page ${r.score} vs ${esc((r.others || []).join(", ") || "–")}</small>` : ""}${r.verdict ? `<p>${esc(r.verdict)}</p>` : ""}${r.gaps?.length ? `<small>${r.gaps.map((g) => esc(g.fix || g.label)).join(" ")}</small>` : ""}${r.top?.length ? `<small>Top: ${r.top.map((x) => esc(x.host)).join(", ")}</small>` : ""}</div></div>`).join("")}</div>
        <div class="btns stack"><button id="copykw" class="primary">Copy keyword fix prompt</button></div>` : `<p class="verdict">Every checked keyword is in the top 3. ${esc(OFF_PAGE)}</p>`}` : ""}
    ${report?.ideas?.length ? `<h2 class="sec">Keyword ideas <small>${report.ideas.length}</small></h2><div class="list">${report.ideas.map((x) => `<div class="factor idea"><div><b>${esc(x.q)}</b><small>${x.kind === "question" ? "People also ask" : "Related search"}</small></div><button data-addkw="${esc(x.q)}">Add</button></div>`).join("")}</div>` : ""}`;
}

function siteCompetitors(s, o) {
  const rivals = competitorsOf(o), linked = linkedTo(o), big = ["mine", "client"].includes(s.role) ? biggest(o) : [];
  return `${bigRivalsHtml(big, rivalBase(o), (x) => rivalCtx(o, x), { canStudy: canSearch(), busy: S.studying?.of === o ? S.studying.text : null, open: S.studying?.of === o ? S.studying.x : S.brOpen || null })}
    ${big.length ? `<h2 class="sec">Tracked <small>${rivals.length}</small></h2>` : ""}${rivals.length ? compareTable(s, rivals) : `<p class="lede">No competitors linked yet. Add the businesses you compete with to see who's ahead.</p>`}
    <div class="btns">${canSearch() ? `<button id="findcomp" class="primary needsweb">Find competitors automatically</button>` : ""}<button id="addcomp"${canSearch() ? "" : ` class="primary"`}>Add a competitor</button>${rivals.length ? `<button id="gocompare">Rankings and map</button>` : ""}</div>
    ${pickable(o).length ? `<div class="btns stack"><button id="areapick">Pick competitors from the area scan (${pickable(o).length})</button></div>` : ""}
    ${linked.length ? `<h2 class="sec">Linked sites <small>${linked.length}</small></h2><div class="tlist">${linked.map(card).join("")}</div>` : ""}`;
}

const rivalBase = (o) => ({ area: S.data.get("area:" + o), audit: S.data.get("baudit:" + o), scan: scanOf(o) });
const rivalCtx = (o, x) => ({ theirs: x.origin ? scanOf(x.origin) : null, study: x.origin ? S.data.get("rivals:" + o)?.study?.[x.origin] || null : null });
/** Change what's saved about a business's competitors (what you decided, what was studied). */
async function saveRivals(o, change) { const k = "rivals:" + o; S.data.set(k, { list: {}, ...(S.data.get(k) || {}), ...change(S.data.get(k) || {}) }); await putData([k]); }
/** Read one competitor's pages and the websites that link to it, next to yours. */
async function studyCompetitor(o, x) {
  if (S.studying) return;
  const reveal = (why) => { if (!why) return; haptic("warn"); say(why); };
  const b = bizInfo(o), s = S.sites.get(o), area = S.data.get("area:" + o), say = (t) => { if (S.studying) S.studying.text = t; const el = $("brprog"); if (el) el.lastChild.textContent = t; jobNotice({ text: t }); };
  S.studying = { of: o, x: x.origin, text: "Starting…" }; S.brOpen = x.origin; render();
  await keepRunning(`Looking at ${x.name}`, "Keeps going in the background. This goes away when it's done.");
  try {
    await withBrowser(`Looking at ${x.name}`, async (job) => {
      const town = b.locations?.[0] || area?.home?.label || "";
      const st = await stoppable(studyRival({ name: x.name, origin: x.origin, town }, { name: b.name || s.name, origin: o, town }, { onProgress: say,
        search: job.guard(async (qs) => { const got = await searchGoogle(qs, readGoogle, say, reveal); return qs.map((q) => ({ q, serp: got.find((g) => g.q === q)?.serp ?? null })); }) }), job);
      if (!st.pages && !st.links) throw new Error(`Couldn't read ${hostOf(x.origin)} or Google. Try again later.`);
      if (!S.sites.has(o)) return;
      await saveRivals(o, (r) => ({ study: { ...(r.study || {}), [x.origin]: st } }));
      toast(`${x.name}: done`);
    });
  } catch (e) { fail(e); }
  finally { S.studying = null; stopKeepRunning(); render(); }
}
function bindBigRivals(o) {
  const big = biggest(o), s = S.sites.get(o), each = (k, fn) => document.querySelectorAll(`[data-br-${k}]`).forEach((b) => (b.onclick = () => { const x = big[+b.getAttribute(`data-br-${k}`)]; if (x) fn(x); }));
  document.querySelectorAll("[data-br]").forEach((d) => (d.ontoggle = () => { if (d.open) S.brOpen = d.dataset.br; else if (S.brOpen === d.dataset.br) S.brOpen = null; }));
  each("study", (x) => studyCompetitor(o, x));
  each("track", (x) => trackRival(o, x.origin, x.name).then(() => render()).catch(fail));
  each("copy", (x) => copy(beatPrompt({ name: s.name, origin: o }, x, rivalBase(o), rivalCtx(o, x)), "Plan copied"));
  each("not", async (x) => { await saveRivals(o, (r) => ({ not: [...new Set([...(r.not || []), ...(x.origin ? [x.origin] : []), x.name])] })).catch(fail); toast(`${x.name} won't be suggested again`); render(); });
}

function siteSettings(s, o) {
  const g = S.data.get("geo:" + o), ent = scanOf(o)?.entity;
  return `<div class="field"><label for="sname">Name</label><input id="sname" class="search" value="${esc(s.name)}"></div>
    <div class="field"><label for="role">This site is</label><select id="role" class="search">${Object.entries({ mine: "My business", client: "A client I manage", competitor: "A competitor", general: "Just in general" }).map(([k, l]) => `<option value="${k}" ${k === s.role ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div class="field" id="ofwrap" ${canLink(s.role) ? "" : "hidden"}><label for="of">Competitor of, or linked to</label><select id="of" class="search"><option value="">(not linked)</option>${owned().filter((x) => x.origin !== o).map((x) => `<option value="${esc(x.origin)}" ${x.origin === s.competitorOf ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>
    <div class="btns"><button id="saverole" class="primary">Save</button></div>
    <h2 class="sec">Location <small>for the map</small></h2>
    <p class="lede">${g ? `On the map at ${esc(g.label || `${g.lat.toFixed(4)}, ${g.lng.toFixed(4)}`)} (${g.src === "you" ? "set by you" : "from the site's own address"}).` : ent?.address ? `The site gives its address as ${esc(ent.address)}; open the map in Compare to place it.` : "Not known yet: the site doesn't state its address in its schema. Type it here."}</p>
    <form id="locform" class="field"><label for="locin">Address or town</label><div class="row"><input id="locin" class="search" placeholder="1 Main St, York, PA" value="${esc(g?.src === "you" ? g.label : "")}"><button id="locsave">Set</button></div></form>
    <h2 class="sec">Stop tracking</h2>
    <div class="btns"><button id="untrack" class="danger">Stop tracking</button></div><div id="untrackbox"></div>`;
}

function bindSite(s, o) {
  const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  const scan = scanOf(o), report = S.data.get("kwreport:" + o);
  on("scannow", () => scanSite(o));
  bindPrompts(o);
  if (S.stab === "areas") bindAreas(s, o);
  on("apset", () => autopilotSheet(s));
  on("apcopy", () => copy(setupPrompt(promptData(o), autoOf(o)), "Setup message copied"));
  on("planarea", () => planArea(s, o));
  on("sitearea", () => findCompetitors(o));
  on("findcomp", () => findCompetitors(o));
  if (S.stab === "competitors") bindBigRivals(o);
  on("areapick", () => areaPicker(o, S.data.get("area:" + o)));
  on("monthly", () => monthSheet(s));
  if (S.stab === "google") bindGsc($("view"), (p) => { S.gscUi = { ...S.gscUi, ...p }; const y = scrollY; render(); scrollTo(0, y); });
  on("gscgo", async () => { S.open = null; S.tab = "account"; render(); for (let i = 0; i < 40 && !$("gscsetup"); i++) await new Promise((r) => setTimeout(r, 50)); $("gscsetup")?.scrollIntoView({ block: "start" }); });
  on("gscread", async () => { const b = $("gscread"); b.disabled = true; b.textContent = "Reading…"; await refreshGsc({ force: true, only: o }); if (S.open === o && S.stab === "google") render(); });
  on("report", () => reportSheet({ name: s.name, origin: o, scan, points: trend(o) }));
  if ($("sitemap")) siteMap(s, o, scan);
  if ($("baform")) {
    $("baform").onsubmit = (e) => { e.preventDefault(); auditSite(o); };
    editorFor = o;
    editor = bindBizEditor($("baform"), "ba", bizInfo(o), {
      onDetect: async (cur) => { const found = await detectBusiness(o); const merged = mergeBiz(cur, found, { prefer: ["category", "services"] }); await saveBizInfo(o, merged);
        return { merged, note: found.category ? `Filled in from your website: ${found.category}. Check it, and add anything missing.` : "Filled in from your website, but it doesn't say what the business does. Type it, or look it up on Google." }; },
      onGoogle: async (cur) => { if (!cur.name) throw new Error("Add the business name first."); const g = await withBrowser("Looking the business up on Google", () => lookupOnGoogle({ ...cur, origin: o }, async (qs) => [{ q: qs[0], serp: await searchMaps(qs[0], readGoogle) }]));
        if (!g) throw new Error("Wait for the job that's running to finish."); if (g.none) throw new Error(g.none); const merged = mergeBiz(cur, g, { prefer: ["category"] }); await saveBizInfo(o, merged); return { merged, note: `Found on Google: ${[g.category, g.locations[0]].filter(Boolean).join(", ")}` }; },
    });
    autoDetect(o);
    on("barun", () => auditSite(o));
    on("bacopy", () => copy(auditPrompt(S.data.get("baudit:" + o)), "Fix prompt copied"));
    const out = document.querySelector(".ba-out");
    if (out) bindAudit(out, S.data.get("baudit:" + o), { onTrack: (x, name) => trackRival(o, x, name).catch(fail), onOpenSite: (x) => (S.sites.has(x) ? openSite(x) : /^https?:/i.test(x) && window.open(x, "_blank", "noopener")) });
  }
  on("copyfix", () => copy(fixAllPrompt(scan), "Fix prompt copied"));
  on("copykw", () => copy(keywordPrompt(o, report), "Keyword fix prompt copied"));
  on("addcomp", () => quickAdd({ role: "competitor", of: o }));
  on("gocompare", () => { S.compare = o; S.open = null; S.tab = "compare"; render(); });
  on("checkkw", () => checkKeywords(o));
  // Each tap reads the site as it is now, so two quick taps both count.
  const now = () => S.sites.get(o) || s;
  document.querySelectorAll("[data-rmkw]").forEach((b) => (b.onclick = () => putSite({ ...now(), keywords: now().keywords.filter((k) => k !== b.dataset.rmkw) }).catch(fail)));
  document.querySelectorAll("[data-addkw]").forEach((b) => (b.onclick = () => putSite({ ...now(), keywords: [...new Set([...now().keywords, b.dataset.addkw.toLowerCase()])] }).then(() => toast("Keyword added")).catch(fail)));
  if ($("addkw")) $("addkw").onsubmit = (e) => {
    e.preventDefault();
    const add = $("kwin").value.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (add.length) putSite({ ...now(), keywords: [...new Set([...now().keywords, ...add])] }).then(() => toast("Keywords added")).catch(fail);
  };
  if ($("role")) $("role").onchange = () => ($("ofwrap").hidden = !canLink($("role").value));
  on("saverole", () => { const role = $("role").value; putSite({ ...now(), name: $("sname").value.trim() || s.name, role, competitorOf: canLink(role) ? $("of").value || null : null }).then(() => toast("Saved")).catch(fail); });
  if ($("locform")) $("locform").onsubmit = async (e) => {
    e.preventDefault();
    const text = $("locin").value.trim();
    if (!text) return;
    try {
      const hit = await geocode(text);
      if (!hit) return notice("Couldn't find that place. Try a fuller address, or just the town and state.");
      S.data.set("geo:" + o, { ...hit, label: text, src: "you", t: new Date().toISOString() });
      await putData(["geo:" + o]); toast("Location set"); render();
    } catch (err) { fail(err); }
  };
  on("untrack", () => {
    $("untrackbox").innerHTML = `<div class="confirm"><p><b>Stop tracking ${esc(s.name)}?</b> It's removed from the extension too at its next sync. Its history stays on the computer until then.</p><div class="btns"><button id="unyes" class="danger solid">Stop tracking</button><button id="unno">Keep it</button></div></div>`;
    $("untrackbox").scrollIntoView({ block: "center", behavior: "instant" }); // it opens at the end of the page, under the bar
    $("unno").onclick = () => ($("untrackbox").innerHTML = "");
    $("unyes").onclick = () => { S.open = null; putSite(s, true).then(() => toast(`Stopped tracking ${s.name}`)).catch(fail); };
  });
}

// ------------------------------------------------------------------ business audit and finding competitors
/** What the business is called, where it is and what it does: saved from the last audit or search, else from its schema. */
function bizInfo(o) {
  const s = S.sites.get(o), saved = S.data.get("binfo:" + o) || S.data.get("baudit:" + o)?.biz || {}, ent = scanOf(o)?.entity || {};
  return { name: saved.name || ent.name || s?.name || hostOf(o), category: saved.category || "", locations: locationsOf(saved).length ? locationsOf(saved) : [ent.city].filter(Boolean),
    services: saved.services || [], areas: saved.areas || [], phone: saved.phone || null, hours: saved.hours || null, origin: o };
}
async function saveBizInfo(o, info) {
  S.data.set("binfo:" + o, { name: info.name, category: info.category, locations: locationsOf(info), services: info.services || [], areas: info.areas || [], phone: info.phone || null, hours: info.hours || null });
  await putData(["binfo:" + o]);
}
const bizFields = (b, p) => `<div class="field"><label for="${p}name">Business name</label><input id="${p}name" class="search" value="${esc(b.name)}"></div>
  <div class="field"><label for="${p}city">Town and state</label><input id="${p}city" class="search" placeholder="York PA" value="${esc(b.locations[0] || "")}"></div>
  <div class="field"><label for="${p}cat">What it does</label><input id="${p}cat" class="search" placeholder="roofing contractor" value="${esc(b.category)}"></div>`;
const readBiz = (o, p) => ({ ...bizInfo(o), name: $(p + "name").value.trim(), locations: [$(p + "city").value.trim(), ...bizInfo(o).locations.slice(1)].filter(Boolean), category: $(p + "cat").value.trim(), origin: o });

function siteAudit(s, o) {
  const r = S.data.get("baudit:" + o), b = bizInfo(o), running = S.auditing?.origin === o;
  const form = `<form id="baform">${bizEditor(b, "ba", { canLookup: canSearch() })}</form>
    ${canSearch() ? `<div class="btns stack"><button id="barun" class="primary needsweb">${r ? "Run the audit again" : "Run complete business audit"}</button></div>` : `<p class="unknowns">The business audit needs the Android app (it searches Google on the phone).</p>`}`;
  if (running || S.scanning?.origin === o && S.setup === o) return auditProgress(o);
  if (!r) return `${S.detecting === o ? `<p class="unknowns">Reading your website to fill this in…</p>` : ""}<p class="lede">Checks the whole business, not just the website: its Google profile, listings on Yelp, Bing, Apple Maps, BBB and more, the same phone and hours everywhere, reviews, and competitors. Each problem comes with steps to fix it.</p>${form}`;
  return `<div class="ba-out">${auditHtml(r, { tracked: new Set(S.sites.keys()) })}</div>
    <div class="btns stack"><button id="bacopy" class="primary">Copy fix prompt</button></div>
    <details class="fold bafold"><summary>Run the audit again</summary><div class="pad">${form}</div></details>`;
}
/** Fill a business's details in from its website the first time its audit opens (nothing typed is replaced). */
async function autoDetect(o) {
  if (S.data.get("binfo:" + o) || S.detecting || S.detected?.has(o)) return;
  (S.detected = S.detected || new Set()).add(o);
  S.detecting = o; render();
  try {
    const found = await detectBusiness(o);
    await saveBizInfo(o, mergeBiz(bizInfo(o), found));
    // A site still named by its web address takes the business's own name.
    const s = S.sites.get(o);
    if (s && found.name && (s.name === hostOf(o) || !s.name)) await putSite({ ...s, name: found.name });
  } catch {}
  S.detecting = null; if (S.open === o && S.stab === "audit") softRender();
}
let editor = null;
// The steps of a full setup, in order, and the progress text that marks each one.
const AUDIT_STEPS = [["site", "Rating your website", /^Rating the whole site|^Crawl|^Reading|^Check|^Scor|^Fetch/i], ["profile", "Finding your Google profile", /^Looking up .* on Google|^Finding .* on Google Maps/],
  ["search", "Searching for competitors and listings", /^Searching Google/], ["rate", "Rating competitors' websites", /^Rating |^Looking up /], ["map", "Placing everyone on the map", /^Placing/], ["check", "Double-checking", /^Double-checking/]];
function auditProgress(o) {
  const a = S.auditing?.origin === o ? S.auditing : { text: S.scanning?.text || "Starting…", step: 0, t0: S.setupT0 || Date.now() };
  const now = a.step ?? 0, secs = Math.round((Date.now() - (a.t0 || Date.now())) / 1000);
  return `<div class="auditrun" id="bastatus">
    <div class="ar-head"><span class="sweep" aria-hidden="true"></span><div><b>${S.setup === o ? "Setting up your business" : "Auditing your business"}</b><small><span id="baclock" data-t0="${a.t0 || Date.now()}">${secs ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")} so far · ` : ""}</span>usually 2–4 minutes</small></div><button class="stopjob linkish">Stop</button></div>
    <ol class="ar-steps">${AUDIT_STEPS.map(([, label], i) => `<li class="${i < now ? "done" : i === now ? "now" : ""}"><i></i><span>${label}</span></li>`).join("")}</ol>
    <p class="ar-now" id="baprog">${esc(a.text)}</p>
    ${a.reveal ? `<p class="ar-alert">${esc(a.reveal)}</p>` : ""}
    <p class="unknowns">${canKeepRunning ? "You can leave the app: it keeps going, with a notification while it works. The results are here when you're back." : "Keep the app open until it finishes."}</p></div>`;
}
let editorFor = null;
async function auditSite(o, { auto = false } = {}) {
  if (S.auditing) return;
  const biz = { ...(!auto && editor && editorFor === o && $("baform") ? editor.get() : bizInfo(o)), origin: o };
  if (!biz.name) return notice("Add the business name.");
  await saveBizInfo(o, biz);
  const progress = (text) => {
    if (!text) return;
    const a = S.auditing;
    a.text = text;
    const i = AUDIT_STEPS.findIndex(([, , re], k) => k >= (a.step ?? 0) && re.test(text));
    if (i > a.step) a.step = i;
    jobNotice({ text, pct: (100 * a.step) / AUDIT_STEPS.length, left: timeLeft(a.t0, a.step, AUDIT_STEPS.length) });
    const box = $("bastatus");
    if (box && S.open === o) box.outerHTML = auditProgress(o);
  };
  const reveal = (why) => { S.auditing.reveal = why; progress(S.auditing.text); if (why) haptic("warn"); };
  if (S.job) return notice(`${esc(S.job.label)} is still running. Wait for it to finish, or press Stop.`);
  S.auditing = { origin: o, text: "Starting…", step: 1, t0: S.setupT0 || Date.now() };
  render();
  await keepRunning(`Auditing ${biz.name}`, "Keeps going in the background. This goes away when it's done.");
  try {
    await withBrowser(`The business audit of ${biz.name}`, async (job) => {
      const r = await stoppable(runBusinessAudit({ biz, scan: scanOf(o), websiteScore: lastPoint(o)?.overall ?? null,
        search: job.guard(async (qs) => { const got = await searchGoogle(qs, readGoogle, progress, reveal); return qs.map((q) => got.find((x) => x.q === q) || { q, serp: null }); }),
        searchProfile: job.guard((q) => searchMaps(q, readGoogle, progress, reveal)),
        rate: job.guard((x, opt) => rateSite(x + "/", { signal: opt?.signal })), onProgress: progress,
        ownBusinesses: owned().filter((x) => x.origin !== o).map((x) => ({ origin: x.origin, name: S.data.get("binfo:" + x.origin)?.name || x.name })) }), job);
      S.data.set("baudit:" + o, r);
      await putData(["baudit:" + o]);
      toast(`Business Score ${r.score ?? "–"}`);
    });
  } catch (e) { fail(e); }
  finally { stopKeepRunning(); S.auditing = null; S.setup = null; lastScreen = null; render(); }
}

/** A new business: rate its website, fill in its details, then run the full business audit, all by itself. */
async function autoSetup(o) {
  if (globalThis.sgmTestNoAutoSetup || S.auditing || S.scanning) return;
  S.setup = o; S.setupT0 = Date.now(); S.setupStopped = false; S.open = o; S.tab = "sites"; S.stab = "audit"; lastScreen = null; render();
  await keepRunning(`Setting up ${hostOf(o)}`, "Rating the website, then the business audit. Keeps going in the background.");
  try {
    if (!scanOf(o)) await scanSite(o);
    if (S.setupStopped) return;
    S.detected?.delete(o);
    await autoDetect(o);
    if (canSearch()) await auditSite(o, { auto: true });
  } finally { S.setup = null; S.setupT0 = null; stopKeepRunning(); render(); }
  // Then where it ranks, town by town, with no form to fill in.
  if (!S.setupStopped) await autoArea(o);
}
async function trackRival(of, origin, name) {
  if (!/^https?:\/\//i.test(origin)) return;
  await putSite({ origin, name: name || hostOf(origin), addedAt: new Date().toISOString(), keywords: [], role: "competitor", competitorOf: of });
  toast(`Tracking ${name || hostOf(origin)} as a competitor`);
}

/** A town's rank on Google Maps, as a badge: #1–3 green, #4–10 amber, lower or not in the list red. */
const rankBadge = (t) => !t.read ? `<span class="rankb s-none">not read</span>` : t.rank ? `<span class="rankb ${t.rank <= 3 ? "s-pass" : t.rank <= 10 ? "s-part" : "s-fail"}">#${t.rank}${t.viaMaps ? " on Maps" : ""}</span>` : `<span class="rankb s-fail">${t.src ? "not on page 1" : `not in top ${t.count || 40}`}</span>`;
const townTag = (t) => t.home ? "your town" : t.otherState ? `${t.state}, another state` : t.otherCounty && t.county ? t.county : t.km ? `${t.km} km` : "";
/** Which search found it, when it wasn't the main one; or how many searches were tried when none did. */
const townFound = (t, kw) => {
  if (t.kept) return ` · from ${when(t.kept)}, Google couldn't be read this time${townFound({ ...t, kept: null }, kw)}`;
  if (t.src) {
    const q = t.q && t.q.endsWith(" " + t.label) ? t.q.slice(0, -(t.label.length + 1)) : t.q;
    const bits = [t.ai ? `AI answer #${t.ai}` : t.aiNamed ? "named in AI answer" : "", t.site ? `website #${t.site}${t.gpos > t.site ? ` (Google result ${t.gpos})` : ""}` : "", t.pack ? `map box #${t.pack}` : "", t.maps?.read ? (t.maps.rank ? `Maps #${t.maps.rank}` : `not in Maps' first ${t.maps.count}`) : ""].filter(Boolean);
    return (t.rank && q && q !== kw ? ` · for “${q}”` : !t.rank && t.tried?.length > 1 ? ` · ${t.tried.length} searches tried` : "") + (bits.length ? " · " + bits.join(" · ") : "");
  }
  const main = t.results?.[0], best = t.q && t.q !== `${kw} ${t.label}` ? t.q.slice(0, -(t.label.length + 1)) : "";
  if (t.rank && best) return ` · #${t.rank} for “${best}”${main && main.q === `${kw} ${t.label}` ? ` (${main.rank ? "#" + main.rank : "not listed"} for “${kw}”)` : ""}`;
  return (!t.rank && t.tried?.length > 1 ? ` · ${t.tried.length} searches tried` : "") + (t.web && !t.web.read ? ` · Maps rank (${t.web.why || "Google couldn't be read"})` : "");
};
/**
 * One town of an area scan on a full page: every search made there, where you were in each, and the businesses Maps
 * listed above you, so a rank can be checked. Each search opens in Google Maps to compare with today's results.
 */
function openTown(o, label, back = null) {
  const a = S.data.get("area:" + o), t = a?.towns.find((x) => x.label === label);
  if (!t) return;
  const sheet = $("sheet"), box = sheet.querySelector(".sheetbox"), me = {};
  const close = () => { sheet.classList.remove("full"); back ? back() : closeSheet(); };
  const maps = (q) => `https://www.google.com/maps/search/${encodeURIComponent(q)}`;
  const kw = (q) => q.endsWith(" " + t.label) ? q.slice(0, -(t.label.length + 1)) : q;
  const list = (r) => !r.list?.length ? "" : `<ol class="proof">${r.list.map((p) => `<li class="${p.me ? "me" : ""}" value="${p.p}"><b>${esc(p.n)}</b>${p.me ? " <i>you</i>" : ""}<small>${[p.r != null ? `${p.r}★${p.v != null ? ` (${p.v})` : ""}` : "", p.w || ""].filter(Boolean).map(esc).join(" · ")}</small></li>`).join("")}</ol>`;
  const web = !!t.src, res = web ? t.maps?.results || [] : t.results || [];
  const g = (q) => `https://www.google.com/search?${new URLSearchParams({ q })}`;
  const badge = (r, none) => !r.read ? `<span class="rankb s-none">not read</span>` : r.rank ? `<span class="rankb ${r.rank <= 3 ? "s-pass" : r.rank <= 10 ? "s-part" : "s-fail"}">#${r.rank}</span>` : `<span class="rankb s-fail">${none}</span>`;
  const webSecs = !web ? "" : `<h2 class="sec">Google Search <small>what most customers see</small></h2>` + t.results.map((r, i) => `<section class="proofq"><div class="row"><b>${i === 0 ? "Main search" : `Search ${i + 1}`}: “${esc(kw(r.q))}”</b>${badge(r, "not on page 1")}</div>
      <small class="unknowns">${!r.read ? esc(r.why || "Not read") : `${r.aiList || r.aiNamed ? `AI answer: ${r.ai ? `#${r.ai} of ${r.aiList.length} businesses it lists` : r.aiNamed ? "names you" : "doesn't name you"}. ` : ""}Your website: ${r.site ? `#${r.site} of the businesses in the results${r.gpos > r.site ? ` (Google result ${r.gpos}: ${r.gpos - r.site} above it ${r.gpos - r.site === 1 ? "isn't another business" : "aren't other businesses"})` : ""}` : r.count ? `not in the top ${r.count}` : "the results under the map box couldn't be read"}. Map box: ${r.pack ? `#${r.pack} of ${r.box.length}` : r.box?.length ? "not in it" : "Google showed none"}.`} <a href="${g(r.q)}" target="_blank" rel="noopener">Check on Google</a></small>
      ${r.aiList?.length ? `<p class="unknowns">AI answer (top of the page):</p><ol class="proof">${r.aiList.map((p) => `<li class="${p.me ? "me" : ""}"><b>${esc(p.n)}</b>${p.me ? " <i>you</i>" : ""}</li>`).join("")}</ol>` : ""}
      ${r.box?.length ? `<p class="unknowns">${r.one ? "The one business Google shows beside the results:" : "Map box:"}</p><ol class="proof">${r.box.map((p) => `<li class="${p.me ? "me" : ""}"><b>${esc(p.n)}</b>${p.me ? " <i>you</i>" : ""}${p.r != null ? `<small>${p.r}★</small>` : ""}</li>`).join("")}</ol>` : ""}
      ${r.list?.length ? `<p class="unknowns">Results:</p><ol class="proof">${r.list.map((p) => `<li class="${p.me ? "me" : p.x ? "notbiz" : ""}" value="${p.p}"><b>${esc(p.n || p.w)}</b>${p.me ? " <i>you</i>" : ""}<small>${esc(p.w || "")}${p.x ? ` · ${esc(p.x)}, not counted` : ""}</small></li>`).join("")}</ol>` : ""}</section>`).join("")
    + `<h2 class="sec">Google Maps <small>${t.maps?.read ? (t.maps.rank ? `#${t.maps.rank}` : `not in the first ${t.maps.count}`) : "not read"}</small></h2>`;
  const verdict = web ? (!t.read ? "Google couldn't be read here, so this town is unknown, not a miss."
    : t.rank ? `On Google, your best spot here is #${t.rank}${t.rank === t.ai ? " in the AI answer at the top" : t.rank === t.pack ? " in the map box" : " in the results"}, for “${kw(t.q)}”.${t.site && t.pack ? ` Website #${t.site}, map box #${t.pack}.` : ""}${t.maps?.rank ? ` Google Maps: #${t.maps.rank}.` : ""}`
    : `Your website and listing weren't on the Google page for any of the ${t.tried?.length || 1} searches below.${t.maps?.rank ? ` Google Maps: #${t.maps.rank}.` : ""}`)
    : !t.read ? "Google Maps couldn't be read here, so this town is unknown, not a miss."
    : t.rank === 1 ? `You're #1 here for “${kw(t.q)}”.`
    : t.rank ? `Your best spot here is #${t.rank}, for “${kw(t.q)}”. ${t.ahead?.length ? `Listed above you: ${t.ahead.join(", ")}.` : ""}`
    : `You weren't in the ${t.count || 40} places Maps listed for any of the ${t.tried?.length || 1} searches below.`;
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">${esc(t.label)}</h2><button id="tclose" class="linkish">Close</button></div>
    <p class="lede">${esc(townTag(t))}${t.county && !t.home ? ` · ${esc(t.county)}` : ""} · searched ${when(a.t)}</p>
    <p class="verdict">${esc(verdict)}</p>
    <div class="btns stack"><button id="townprompt" class="primary">Copy the prompt for ${esc(t.label.split(",")[0])}</button></div>
    ${webSecs}${res.length ? res.map((r, i) => `<section class="proofq"><div class="row"><b>${i === 0 ? "Main search" : `Search ${i + 1}`}: “${esc(kw(r.q))}”</b>${!r.read ? `<span class="rankb s-none">not read</span>` : r.rank ? `<span class="rankb ${r.rank <= 3 ? "s-pass" : r.rank <= 10 ? "s-part" : "s-fail"}">#${r.rank}</span>` : `<span class="rankb s-fail">not in top ${r.count}</span>`}</div>
      <small class="unknowns">${!r.read ? esc(r.why || "Not read") : r.one ? "Maps went straight to one business for this search." : `Maps listed ${r.count} places (ads left out).`} <a href="${maps(r.q)}" target="_blank" rel="noopener">Check in Google Maps</a></small>
      ${list(r)}</section>`).join("")
    : `<p class="unknowns">This scan didn't keep the lists Maps showed. Run the area scan again to see the proof for each town. <a href="${maps(t.q || `${a.keyword} ${t.label}`)}" target="_blank" rel="noopener">Check in Google Maps</a></p>`}
    <p class="unknowns">Results change with time and with where the search is made from. Ads are left out of every position, and so are forums, directories, news and big stores: your place is among businesses.</p>`;
  openSheet(me);
  sheet.classList.add("full");
  $("townprompt").onclick = () => copy(townPrompt(promptData(o), t.label), `Prompt for ${t.label} copied`);
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  $("tclose").onclick = close;
}
document.addEventListener("click", (e) => { const r = e.target.closest?.("[data-town]"); if (r) tapTown(r); });
document.addEventListener("keydown", (e) => { const r = e.key === "Enter" && e.target.closest?.("[data-town]"); if (r) tapTown(r); });
/** Closing a town opened from the scan's results goes back to those results. */
function tapTown(r) { const o = r.dataset.o || S.open; openTown(o, r.dataset.town, r.closest("#sheet") ? () => areaPicker(o, S.data.get("area:" + o)) : null); }
/** Where a business shows up, town by town: its own county first, then the towns across a county or state line. */
function areaTowns(a, o) {
  const sum = areaSummary(a), qs = a.searches?.length > 1 ? a.searches : [];
  const row = (t) => `<div class="ba-row town" role="button" tabindex="0" data-o="${esc(o || "")}" data-town="${esc(t.label)}"><span class="nm"><b>${esc(t.label)}</b><small>${esc(townTag(t))}${t.ring ? " · further out" : ""}${esc(townFound(t, a.keyword))}${t.above?.length ? ` · ${t.rank ? "above you" : "top"}: ${t.above.map(esc).join(", ")}` : ""}</small></span>${rankBadge(t)}</div>`;
  const sort = (xs) => [...xs].sort((x, y) => (x.rank || 99) - (y.rank || 99) || x.km - y.km);
  const near = a.towns.filter((t) => t.home || (!t.otherCounty && !t.otherState)), far = a.towns.filter((t) => !near.includes(t));
  const google = a.towns.some((t) => t.src);
  return `<p class="lede"><b>${esc(sum.headline)}</b> on ${google ? "Google Search" : "Google Maps"}${qs.length ? `, best of ${qs.length} searches` : ` for “${esc(a.keyword)}”`}. Each town is searched the way customers there search, with the town in the search. ${google ? "Your spot is your best place on the page: the AI answer at the top, the map box, or your website in the results. Only businesses count: forums, directories and big stores above you are skipped." : ""}</p>
    ${sum.beyond ? `<p class="verdict">${esc(sum.beyond)}.</p>` : ""}
    ${sum.mapsOnly ? `<p class="unknowns">Google Search couldn't be read in ${sum.mapsOnly} of ${a.towns.length} towns, so those show the Google Maps rank. Tap a town to see why. Running the scan again usually gets them.</p>` : ""}
    <h2 class="sec">Your area <small>${esc(near[0]?.county || "your county")}</small></h2><div class="ba-list">${sort(near).map(row).join("")}</div>
    ${far.length ? `<h2 class="sec">Other counties and states <small>${far.filter((t) => t.rank).length} of ${far.length} show you</small></h2>
      <p class="unknowns">Customers searching from these towns${far.some((t) => t.rank) ? " can find you too" : " don't see you yet"}.</p><div class="ba-list">${sort(far).map(row).join("")}</div>` : ""}`;
}

/**
 * An area scan of one business, saved with it. job: the withBrowser job; progress(text, { done, total }).
 * only: search just these towns and add them to the map there is.
 * The competitors' full website ratings stay on the phone (S.areaScans) until one is tracked.
 */
async function areaScanRun(o, biz, keyword, job, progress, searches = null, confirmed = false, only = null) {
  const s = S.sites.get(o), full = { ...bizInfo(o), ...biz };
  // The towns it already shows up for: its Search Console searches and the towns its pages name.
  const evidence = { gsc: S.data.get("gsc:" + o) || null, places: full.areas || [] };
  const old = S.data.get("area:" + o), readOf = (a) => (a?.towns || []).filter((t) => t.read !== false && (t.read || t.rank)).length;
  // Pages already read by a scan that was cut short (Android closed the app, the phone restarted) aren't asked for again.
  const have = await partGet(o);
  const through = (kind, qs, step, search) => {
    const rest = qs.filter((q) => !have.has(kind + q)), at = qs.length - rest.length;
    if (at) step(at);
    if (!rest.length) return Promise.resolve([]);
    let k = 0;
    return search(rest, (x) => step(at + Math.min(k++, rest.length - 1), x), (i, v) => { have.set(kind + rest[i], v); partPut(o, kind, rest[i], v); });
  };
  const needsYou = () => notify("Google wants a quick check", `Open the app and solve it: ${s?.name || hostOf(o)}'s area scan is waiting, and carries on from where it is.`, 7005);
  if (!only) localStorage.setItem("sgm.areaScan", JSON.stringify({ o, keyword, searches, confirmed, t: Date.now() }));
  paintTowns([]);
  // The finished map is kept as soon as the towns are in; the competitors' ratings are added when they're done.
  const keep = async (res) => {
    // Google asked for a robot check: a scan that read nothing, or far less than the last one, never replaces it.
    if (!readOf(res) || (readOf(old) >= 4 && readOf(res) < readOf(old) / 2))
      throw new Error(`Google couldn't be read in ${readOf(res) ? "most" : "any"} of the towns (it asked for a robot check, or the connection dropped).${old ? " Your last map is kept." : ""} Try again in an hour or so.`);
    S.areaScans = new Map(res.competitors.filter((c) => c.rated).map((c) => [c.origin, c.rated]));
    res.competitors = res.competitors.map(({ rated, ...c }) => c);
    if (old) { keepTowns(res, old); res.was = keepWas(old, areaMark(old)); }
    if (confirmed) res.confirmed = true; // the searches were checked in the scan form: a rescan keeps them
    S.data.set("area:" + o, res);
    await putData(["area:" + o]);
    updateWidget();
    return res;
  };
  let res;
  try {
    res = await stoppable(scanArea({ biz: full, keyword, also: s?.keywords || [], searches, evidence, only, wanted: townsToCheck(S.data.get("best:" + o)), onProgress: progress, prev: old || null,
      onTowns: paintTowns, onMap: only ? null : async (part) => { if (job.alive()) { await keep({ ...part, towns: structuredClone(part.towns) }).catch(() => {}); if ($("sheet").hidden) { lastScreen = null; render(); } } },
      checkSite: job.guard((h, x) => checkBusiness(h, x)),
      searchMaps: job.guard((q, x = {}) => searchMaps(q, readGoogle, progress, null, { list: x.full !== false, needsYou })),
      // One quick Maps search a town, all in one window.
      searchMapsAll: job.guard(async (qs, step) => { const got = await through("m|", qs, step, (rest, say, done) => searchMaps(rest, readGoogle, say, null, { quick: true, list: 20, onResult: done, needsYou })); return got && qs.map((q) => have.get("m|" + q) || null); }),
      // All towns' Google searches share two windows; step(k, text) moves the progress bar with each one, and each page
      // is handed over as it's read.
      // A robot check on the first round waits for you to solve it. Later rounds only refine towns already read, so there
      // the scan ends its searches and finishes the map.
      searchGoogle: job.guard(async (qs, step, onPage, { first = true } = {}) => {
        qs.forEach((q, i) => have.has("g|" + q) && onPage?.(i, have.get("g|" + q)));
        const got = await through("g|", qs, step, (rest, say, done) => searchGoogle(rest, readGoogle, say, null, { quick: true, needsYou, wait: first, onResult: (i, v) => { done(i, v); onPage?.(qs.indexOf(rest[i]), v); } }));
        return qs.map((q) => have.get("g|" + q) || got.find((g) => g.q === q)?.serp || null); }),
      rate: only ? null : job.guard((x) => rateSite(x + "/")), maxRated: 10 }), job);
  } catch (e) {
    localStorage.removeItem("sgm.areaScan");
    if (e?.stopped) await partClear(o);
    throw e;
  } finally { S.liveTowns = null; unnotify(7005); }
  localStorage.removeItem("sgm.areaScan");
  await partClear(o);
  if (only) {
    if (!res.towns.some((t) => !t.home && t.read)) throw new Error("Google couldn't be read in any of the towns (it asked for a robot check, or the connection dropped). Your map is kept. Try again in an hour or so.");
    S.data.set("area:" + o, mergeTowns(old, res));
    await putData(["area:" + o]);
    return res;
  }
  return keep(res);
}
// The Google and Maps pages of a scan that's running, kept on this phone only until it finishes (or for 6 hours).
const PART_HOURS = 6;
const partRange = (o) => IDBKeyRange.bound(`part|${o}|`, `part|${o}|\uffff`);
const partPut = (o, kind, q, v) => setK(`part|${o}|${kind}${q}`, { t: Date.now(), v }).catch(() => {});
const partClear = (o) => idb("readwrite", (st) => st.delete(partRange(o))).catch(() => {});
async function partGet(o) {
  const out = new Map(), n = `part|${o}|`.length;
  try {
    const keys = await idb("readonly", (st) => st.getAllKeys(partRange(o))), vals = await idb("readonly", (st) => st.getAll(partRange(o)));
    keys.forEach((k, i) => { if (Date.now() - vals[i].t < PART_HOURS * 36e5) out.set(k.slice(n), vals[i].v); });
  } catch {}
  return out;
}
/** An area scan Android cut short (the app was swiped away or closed): carry on with it. Returns true if there is one. */
function resumeArea() {
  let was = null;
  try { was = JSON.parse(localStorage.getItem("sgm.areaScan") || "null"); } catch {}
  if (!was || S.job || !canSearch()) return false;
  if (!S.sites.has(was.o) || Date.now() - was.t > PART_HOURS * 36e5) { localStorage.removeItem("sgm.areaScan"); partClear(was.o); return false; }
  toast(`Carrying on with ${S.sites.get(was.o).name}'s area scan`);
  runArea(was.o, was);
  return true;
}

// ------------------------------------------------------------------ after an update that changes the results
/**
 * When an update makes scores or rankings more accurate, the home screen offers to rescan every business and client
 * once. To offer it again after a later update, give UPDATE a new id and say what changed.
 */
const UPDATE = { id: "2.15-businesses", title: "Rankings now count businesses only", text: "Forums, articles, directories and big stores no longer push you down the list. The area map finds your town and the towns around it by itself, and scores follow Google's December 2026 guidance. Rescan once: old and new numbers can't be compared." };
const updateDue = () => owned().length && localStorage.getItem("sgm.updateSeen") !== UPDATE.id;
function updateCard() {
  if (S.rescan) return scanBox("Rescanning after the update", "rescanprog", S.rescan.text || "Starting…", `${S.rescan.i} of ${S.rescan.n}: each site's score, then its area map where it has one. Keeps going with the app closed.`, false) + jobBar("rescanprog");
  if (!updateDue()) return "";
  const n = owned().length, areas = owned().filter((x) => S.data.get("area:" + x.origin)).length;
  return `<div class="updcard"><b>${esc(UPDATE.title)}</b><p>${esc(UPDATE.text)}</p>
    <small>${n} site${n === 1 ? "" : "s"}${areas ? `, ${areas} area map${areas === 1 ? "" : "s"}` : ""}. About ${((m) => `${m} minute${m === 1 ? "" : "s"}`)(Math.max(1, Math.round(n * 0.5 + areas * 5)))}.</small>
    <div class="btns"><button id="updgo" class="primary needsweb">Rescan all ${n}</button><button id="updno">Not now</button></div></div>`;
}
/**
 * A business's missing details, worked out: from its website, then (still no town) from its Google profile. Saved.
 * job: a withBrowser job, for the Google part.
 */
async function fillBiz(o, b, job = null) {
  try { b = mergeBiz(b, await detectBusiness(o)); } catch {}
  if (!b.locations.length && b.name && job && canSearch()) {
    const g = await stoppable(lookupOnGoogle(b, async (qs) => [{ q: qs[0], serp: await searchMaps(qs[0], readGoogle, () => {}, null, { quick: true }).catch(() => null) }]), job).catch((e) => { if (e?.stopped) throw e; return null; });
    if (g && !g.none) b = mergeBiz(b, g);
  }
  await saveBizInfo(o, b);
  return b;
}
/** The first area map of a new business, made on its own after its setup: nothing to fill in. Quiet when it can't. */
async function autoArea(o) {
  const s = S.sites.get(o);
  if (!s || !canSearch() || S.job || S.data.get("area:" + o) || !["mine", "client"].includes(s.role)) return;
  await runArea(o);
}
/** Make a business's area map in the background of the app. was: a scan that was cut short, with its searches. */
async function runArea(o, was = null) {
  const s = S.sites.get(o);
  S.areaRunning = o; S.areaText = "Working out where it is…"; render();
  await keepRunning(`Scanning ${s.name}'s area`, "Finds its towns and searches Google in each. This goes away when it's done.");
  let ok = false;
  try {
    await withBrowser(`The area scan of ${s.name}`, async (job) => {
      const t0 = Date.now();
      const progress = (t, p) => { S.areaText = t; const el = $("areaprog"); if (el) el.textContent = t; const pct = p?.total ? Math.min(99, (100 * p.done) / p.total) : -1, left = p ? timeLeft(t0, p.done, p.total) : ""; paintBar("areaprog", pct, left); jobNotice({ text: t, pct, left }); };
      await (was ? areaScanRun(o, bizInfo(o), was.keyword, job, progress, was.searches, was.confirmed) : refreshArea(s, job, progress));
      ok = true;
    });
    if (ok) { const line = areaSummary(S.data.get("area:" + o)).headline; toast(`Area scan done: ${line}`); notify(`${s.name}'s area map is ready`, `${line}.`); }
  } catch (e) { if (!e?.stopped) notice(`Couldn't make ${esc(s.name)}'s area map: ${esc(e.message || e)}`); }
  finally { S.areaRunning = null; S.areaText = ""; stopKeepRunning(); render(); }
  if (ok) autoAsk(o, { after: true });
}
/** Make a business's area map (again) with its saved details; what's missing is worked out. Throws if it couldn't. */
async function refreshArea(s, job, progress) {
  const area = S.data.get("area:" + s.origin) || {};
  // Details still missing (the towns it serves, what it sells): read them off the website first. Searches you
  // checked in the scan form are kept; older scans get the ones worked out from the website.
  let b = bizInfo(s.origin);
  if (!b.services.length || !b.areas.length || !b.locations.length) b = await fillBiz(s.origin, b, job);
  const sugg = area.confirmed ? [] : suggestSearches(b, s.keywords || [], 3, await townNames().catch(() => null));
  const qs = sugg.length ? sugg : area.searches || null;
  return areaScanRun(s.origin, b, qs?.[0] || area.keyword, job, progress, qs, area.confirmed && !sugg.length);
}
async function rescanAll() {
  if (S.job || S.weekly || S.scanning || S.rescan) return notice("Something is still running. Try again once it's done.");
  const list = owned();
  const me = (S.rescan = { i: 0, n: list.length, text: "" });
  const t0 = Date.now();
  const steps = list.reduce((k, x) => k + 1 + (S.data.get("area:" + x.origin) ? 10 : 0), 0);
  let base = 0;
  const progress = (text, p) => {
    me.text = text;
    const done = base + (p?.total ? (10 * p.done) / p.total : 0), pct = Math.min(99, (100 * done) / steps), left = timeLeft(t0, done, steps);
    const el = $("rescanprog"); if (el) el.textContent = text;
    paintBar("rescanprog", pct, left); jobNotice({ text, pct, left });
  };
  render();
  await keepRunning("Rescanning after the update", `${list.length} sites. This goes away when it's done.`);
  let done = 0, stopped = false;
  const missed = [];
  try {
    await withBrowser("Rescanning after the update", async (job) => {
      for (const [i, s] of list.entries()) {
        if (!job.alive()) { stopped = true; break; }
        me.i = i + 1;
        progress(`Scoring ${s.name} (${i + 1} of ${list.length})…`);
        let ok = !!(await scanSite(s.origin, { quiet: true }).catch(() => null));
        base += 1;
        if (S.data.get("area:" + s.origin)) {
          await refreshArea(s, job, (t, p) => progress(`${s.name}: ${t}`, p)).catch((e) => { if (e?.stopped) throw e; ok = false; });
          base += 10;
        }
        if (ok) done++; else missed.push(s.name);
      }
    });
  } catch (e) { if (e?.stopped) stopped = true; else fail(e); }
  finally { S.rescan = null; stopKeepRunning(); }
  if (done) localStorage.setItem("sgm.updateSeen", UPDATE.id);
  const sum = `${done} of ${list.length} sites updated${missed.length ? `. Couldn't fully update ${missed.join(", ")}` : ""}`;
  notify(stopped ? "Rescan stopped" : done ? "Rescan done" : "Rescan didn't work", sum);
  if (missed.length && !stopped) notice(`${esc(sum)}. What was saved before is kept. Try those again later.`); else toast(`${stopped ? "Stopped" : "Rescan done"}: ${done} of ${list.length} updated`);
  updateWidget(); render();
  // Then ChatGPT for each business with an area map, one after another, on its own.
  if (!stopped) await askAfter(list.filter((x) => S.data.get("area:" + x.origin)).map((x) => x.origin));
}

/**
 * Find a business's competitors: search Google Maps for what it does in each town around it, record where it shows
 * up, take the businesses in the same line of work that rank there, and rate the top ones' websites.
 */
function findCompetitors(o) {
  if (S.job) return notice(`${esc(S.job.label)} is still running. Wait for it to finish, or press Stop.`);
  const s = S.sites.get(o), b = bizInfo(o);
  const sheet = $("sheet"), box = sheet.querySelector(".sheetbox"), me = {};
  const close = () => closeSheet();
  // This sheet is still the one showing (not closed, not replaced by another).
  const mine = () => S.sheetOwner === me && !sheet.hidden;
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  const head = (t) => `<div class="sheethead"><h2 id="sheettitle" class="q">${t}</h2><button id="fclose" class="linkish">Not now</button></div>`;
  const ask = async () => {
    const prev = S.data.get("area:" + o);
    let b = bizInfo(o), found = false;
    // Not known yet (where it is, the towns it serves, what it sells): read the website first, then ask you to check.
    if (!S.data.get("binfo:" + o) || !b.locations.length || !b.services.length || !b.areas.length) {
      box.innerHTML = `${head(`Scan ${esc(s.name)}'s area?`)}<p class="qd-note"><span class="sweep mini"></span>Reading ${esc(hostOf(o))} to fill this in…</p>`;
      $("fclose").onclick = close;
      try {
        // The website first; still no town: its Google profile, when nothing else is using the Google window.
        b = await fillBiz(o, b);
        if (!b.locations.length && !S.job && canSearch()) b = (await withBrowser("Finding the business on Google", (job) => fillBiz(o, b, job))) || b;
        found = true;
      } catch {}
      if (!mine()) return;
    }
    // The searches: worked out from the website and the keywords you track. The last scan's are one tap away.
    const sugg = suggestSearches(b, s.keywords || [], 3, await townNames().catch(() => null));
    const last = prev?.searches?.length ? prev.searches : prev?.keyword ? [prev.keyword] : [];
    const main = sugg[0] || b.category || "", also = sugg.slice(1);
    const areas = (b.areas || []).filter((x) => !/\bcounty\b|\bregion\b/i.test(x)), base = b.locations[0] || areas[0] || "", ready = !!(base && main);
    const differs = last.length && last.join("|").toLowerCase() !== [main, ...also].join("|").toLowerCase();
    box.innerHTML = `${head(`Scan ${esc(s.name)}'s area?`)}
      <p class="lede">Searches Google in the towns you serve and the biggest towns around you, the way customers there search, and shows where you come up. Where you show up at the edge, it keeps going further out. Rates the competitors that show up.</p>
      ${ready ? `<dl class="fsum"><div><dt>Based in</dt><dd>${esc(base)}</dd></div><div><dt>Searches</dt><dd>${[main, ...also].map(esc).join(", ")}</dd></div><div><dt>Towns</dt><dd>${areas.length ? `${esc(areas.slice(0, 5).join(", "))}${areas.length > 5 ? ` and ${areas.length - 5} more` : ""}, plus the towns around you` : "The biggest towns around you"}${S.data.get("gsc:" + o)?.queries?.length ? ", and the ones Search Console shows you for" : ""}</dd></div></dl>`
        : `<p class="qd-note">Couldn't work out ${!base ? "which town the business is in" : "what the business does"}. Fill it in once and it's remembered.</p>`}
      <form id="fform"><details class="fold" id="fedit"${ready ? "" : " open"}><summary>Change something</summary><div class="pad">
      <p class="qd-note">${found ? `Filled in from ${esc(hostOf(o))}` : "Filled in from what's saved for this business"}${(s.keywords || []).length ? " and the keywords you track" : ""}.</p>${bizFields(b, "f")}
      <div class="field"><label for="fareas">Towns you serve <small>each one is searched; comma between</small></label><input id="fareas" class="search" placeholder="York PA, Hanover PA" value="${esc((b.areas || []).filter((x) => !/county|township|region/i.test(x)).join(", "))}"></div>
      <div class="field"><label for="fkw">Main search</label><input id="fkw" class="search" placeholder="roofing contractor" value="${esc(main)}"></div>
      <div class="field"><label for="fkw2">Also search (up to 2, comma between)</label><input id="fkw2" class="search" placeholder="roof repair, roof replacement" value="${esc(also.join(", "))}"><small class="unknowns">Without the town: it's added for each town. Each town shows your best spot over these searches.</small></div>
      ${differs ? `<p class="unknowns">Last scan searched “${last.map(esc).join("”, “")}”. <button type="button" id="flast" class="linkish">Use those</button></p>` : ""}</div></details>
      <div class="btns stack"><button id="fgo" class="primary needsweb">Scan the area</button></div><p class="unknowns">These are automatic Google searches, which Google's rules don't allow without its permission. It may ask for a robot check or block searches for a while. For your own sites, Search Console shows your average spot without searching.</p></form>`;
    if ($("flast")) $("flast").onclick = () => { $("fkw").value = last[0] || ""; $("fkw2").value = last.slice(1).join(", "); $("flast").closest("p").remove(); };
    $("fclose").onclick = close;
    $("fform").onsubmit = async (e) => {
      e.preventDefault();
      const biz = { ...readBiz(o, "f"), areas: $("fareas").value.split(/[,;]/).map((x) => x.trim()).filter(Boolean) }, keyword = $("fkw").value.trim() || biz.category;
      const searches = [keyword, ...$("fkw2").value.split(",").map((x) => x.trim()).filter(Boolean)].slice(0, 3);
      await saveBizInfo(o, biz);
      box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Scanning the area…</h2><button class="stopjob linkish">Stop</button></div>${scanBox("Searching Google town by town", "fprog", "Starting…", "The towns you serve and the biggest towns around you. Google and Google Maps are read side by side, and each town shows up below as it's read. Keeps going with the app closed or the screen off.", false)}${jobBar("fprog")}`;
      const t0 = Date.now();
      let lastP = null;
      const progress = (t, p = lastP) => {
        lastP = p;
        const pct = p?.total ? Math.min(99, (100 * p.done) / p.total) : -1, left = p ? timeLeft(t0, p.done, p.total) : "";
        const el = $("fprog"); if (el) el.textContent = t;
        paintBar("fprog", pct, left);
        jobNotice({ text: t, pct, left });
      };
      S.areaRunning = o;
      await keepRunning(`Scanning ${biz.name}'s area`, "Keeps going in the background. This goes away when it's done.");
      let ok = false;
      try {
        await withBrowser(`The area scan of ${biz.name}`, async (job) => {
          const res = await areaScanRun(o, biz, keyword, job, progress, searches, true);
          ok = true;
          if (document.hidden) notify(`${biz.name}'s area map is ready`, `${areaSummary(res).headline}.`);
          // Closed meanwhile: the results wait in the site's Competitors section.
          if (mine()) areaPicker(o, res, me); else toast(`Area scan done: ${areaSummary(res).headline}. Pick competitors in ${s.name}'s Competitors.`);
        });
      } catch (err) {
        if (!err.stopped && document.hidden) notify(`${biz.name}'s area scan didn't finish`, String(err.message || err));
        if (err.stopped) { if (mine()) close(); toast("Stopped"); }
        else if (mine()) { box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Couldn't scan the area</h2><button id="fclose" class="linkish">Close</button></div><p class="lede">${esc(err.message || err)}</p>`; $("fclose").onclick = close; }
        else fail(err);
      } finally { S.areaRunning = null; stopKeepRunning(); lastScreen = null; render(); }
      // Then what ChatGPT says for the same searches, on its own.
      if (ok) autoAsk(o, { after: true });
    };
  };
  ask();
  openSheet(me);
}
/** The area scan's competitors not tracked yet. */
const pickable = (o) => (S.data.get("area:" + o)?.competitors || []).filter((c) => c.origin && !S.sites.has(c.origin));
/** The area scan's results in a sheet: where you rank, town by town, and its competitors to tick and track. */
function areaPicker(o, res, owner = {}) {
  if (!res) return;
  const s = S.sites.get(o), sheet = $("sheet"), box = sheet.querySelector(".sheetbox");
  const close = () => closeSheet();
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  {
    const list = res.competitors.filter((c) => !c.origin || !S.sites.has(c.origin));
    box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">${list.length ? `${list.length} competitor${list.length === 1 ? "" : "s"} around you` : "No competitors found"}</h2><button id="fclose" class="linkish">Close</button></div>
      ${areaTowns(res, o)}
      ${list.length ? `<h2 class="sec">Competitors <small>by how often and how high they rank</small></h2>
        <div class="ba-list">${list.map((c, i) => `<label class="ba-row pick comp">${c.origin ? `<input type="checkbox" data-pick="${esc(c.origin)}" data-name="${esc(c.name)}" ${i < 4 && c.scores ? "checked" : ""}>` : `<span></span>`}
          <span class="nm"><b>${esc(c.name)}</b><small>${esc([c.category, `in ${c.towns} town${c.towns === 1 ? "" : "s"}, best #${c.best}`, c.km != null ? `${c.km} km` : "", c.reviews != null ? `${c.reviews} reviews${c.rating ? ` · ${c.rating}★` : ""}` : ""].filter(Boolean).join(" · "))}</small>
          ${c.scores ? `<span class="chips">${chip(c.scores.seo, "SEO")}${chip(c.scores.aeo, "AEO")}${chip(c.scores.geo, "GEO")}</span>` : `<small>${c.origin ? esc(hostOf(c.origin)) + " · not rated" : "No website on Google"}</small>`}</span>
          ${c.scores ? ring(c.scores.overall) : ""}</label>`).join("")}</div>
        <div class="btns stack"><button id="fadd" class="primary">Track the ticked ones</button><button id="fmap">See the map</button><button id="fprompt">Copy the area prompt</button></div>`
        : `<p class="lede">No businesses in the same line of work showed up. Check “Search for” and try again.</p>`}
      ${res.dropped?.length ? `<details class="fold"><summary>Left out (${res.dropped.length})</summary><div class="pad">${res.dropped.map((d) => `<p class="unknowns"><b>${esc(d.name)}</b>: ${esc(d.why)}</p>`).join("")}</div></details>` : ""}`;
    $("fclose").onclick = close;
    if ($("fprompt")) $("fprompt").onclick = () => copy(areasPrompt(promptData(o)), "Area prompt copied");
    if ($("fmap")) $("fmap").onclick = () => { close(); S.tab = "compare"; S.compare = o; S.ctab = "map"; S.open = null; render(); };
    if ($("fadd")) $("fadd").onclick = once($("fadd"), async () => {
      const picks = [...box.querySelectorAll("[data-pick]:checked")];
      for (const p of picks) {
        const origin = p.dataset.pick, c = res.competitors.find((x) => x.origin === origin);
        await putSite({ origin, name: p.dataset.name || hostOf(origin), addedAt: new Date().toISOString(), keywords: [], role: "competitor", competitorOf: o });
        // Already rated: keep that scan, so it doesn't need scanning again. Its place goes on the map.
        const r = S.areaScans?.get(origin);
        if (r) await keepScan(origin, scanFrom(r, origin));
        if (c?.lat != null && !S.data.get("geo:" + origin)) { S.data.set("geo:" + origin, { lat: c.lat, lng: c.lng, label: c.address || c.name, src: "maps", t: new Date().toISOString() }); await putData(["geo:" + origin]); }
      }
      close(); toast(`Tracking ${picks.length} competitor${picks.length === 1 ? "" : "s"}`);
      S.stab = "competitors"; lastScreen = null; render();
    });
  }
  if (S.sheetOwner !== owner || sheet.hidden) openSheet(owner);
}

/** Check a site's keywords on Google from the phone, record positions for every tracked site, and update its report. */
async function checkKeywords(o) {
  if (S.checking) return;
  const s = S.sites.get(o), progress = (text) => { S.checking.text = text; jobNotice({ text }); const el = $("checkprog"); if (el) el.textContent = text; };
  if (S.job) return notice(`${esc(S.job.label)} is still running. Wait for it to finish, or press Stop.`);
  S.checking = { origin: o, text: "Opening Google…" };
  render();
  await keepRunning("Checking Google positions", "Keeps going in the background. This goes away when it's done.");
  try {
    const found = await withBrowser("The Google position check", (job) => stoppable(searchGoogle(s.keywords, readGoogle, progress), job));
    if (!found) return;
    const keys = new Set(), results = [];
    for (const { q, serp } of found) {
      if (!serp?.organic?.length) { results.push({ q, error: true }); continue; }
      serp.query = q;
      for (const x of S.sites.values()) {
        if (x.origin !== o && !serp.organic.some((r) => hostOf(r.url) === hostOf(x.origin))) continue;
        S.data.set("kwpos:" + x.origin, addReading(kwpos(x.origin), serp, x.origin));
        keys.add("kwpos:" + x.origin);
      }
      const mine = serp.organic.find((r) => hostOf(r.url) === hostOf(o));
      results.push({ q, pos: mine ? mine.position : null, of: serp.organic.length, serp });
    }
    const failed = results.filter((r) => r.error).length;
    if (results.length > failed) {
      S.data.set("kwreport:" + o, await mergeReport(S.data.get("kwreport:" + o), o, s.keywords, results, { onProgress: progress }));
      keys.add("kwreport:" + o);
      await saveCache();
      await putData([...keys]);
      toast(`Checked ${results.length - failed} keyword${results.length - failed === 1 ? "" : "s"}`);
    }
    if (failed) notice(`Couldn't read Google's results for ${failed} keyword${failed === 1 ? "" : "s"}. Nothing was recorded for ${failed === 1 ? "it" : "them"}.`);
  } catch (e) { fail(e); }
  finally { S.checking = null; stopKeepRunning(); lastScreen = null; render(); }
}

/** A business and its competitors: latest scores, and the verdict when it's already ahead. */
function compareTable(s, rivals) {
  const rows = [s, ...rivals].map((x) => ({ x, p: lastPoint(x.origin) })).sort((a, b) => (b.p?.overall ?? -1) - (a.p?.overall ?? -1));
  const me = lastPoint(s.origin);
  const theirs = rivals.map((r) => lastPoint(r.origin)?.overall).filter((n) => n != null);
  const ahead = me?.overall != null && theirs.length && theirs.every((n) => n <= me.overall);
  const cell = (n, mine, self) => `<td class="${!self && n != null && mine != null && n > mine ? "down" : ""}">${n ?? "–"}</td>`;
  return `${ahead ? `<p class="verdict">${esc(s.name)} scores ${me.overall}, at or above every tracked competitor (best of theirs ${Math.max(...theirs)}). ${esc(OFF_PAGE)}</p>` : ""}
    <table class="mini"><tr><th>Site</th><th>All</th><th>SEO</th><th>AEO</th><th>GEO</th></tr>${rows.map(({ x, p }) => { const self = x.origin === s.origin;
      return `<tr class="${self ? "me" : ""}"><td><button class="linkish" data-open="${esc(x.origin)}">${esc(x.name)}</button></td>${cell(p?.overall, me?.overall, self)}${cell(p?.seo, me?.seo, self)}${cell(p?.aeo, me?.aeo, self)}${cell(p?.geo, me?.geo, self)}</tr>`; }).join("")}</table>`;
}

// ------------------------------------------------------------------ compare: rankings, map, AI answers
const CMP_TABS = { rankings: "Rankings", map: "Map", ai: "AI answers" };
const METRICS = { overall: "Overall", seo: "SEO", aeo: "AEO", geo: "GEO" };
const chip = (n, label) => `<span class="chip ${status(n)}"><b>${n ?? "–"}</b>${label}</span>`;

function renderCompare() {
  const biz = owned();
  if (!biz.length) { $("view").innerHTML = `<div class="emptybox"><div class="empty-art" aria-hidden="true"><span></span><span></span><span></span></div><b>No business to compare yet</b><p>Add your own website or a client with + Quick add, then its competitors. Rankings, a map and AI answers show up here.</p></div>`; return; }
  const o = S.compare && S.sites.has(S.compare) && owned().some((b) => b.origin === S.compare) ? S.compare : biz[0].origin;
  const s = S.sites.get(o), group_ = [s, ...competitorsOf(o), ...autoRivals(o)];
  const tab = CMP_TABS[S.ctab] ? S.ctab : "rankings";
  const body = { rankings: cmpRankings, map: cmpMap, ai: cmpAI }[tab](s, group_);
  $("view").innerHTML = `${biz.length > 1 ? `<div class="bizchips" role="tablist">${biz.map((b) => `<button data-biz="${esc(b.origin)}" aria-selected="${b.origin === o}">${esc(b.name)}</button>`).join("")}</div>` : `<h1 class="q">${esc(s.name)}</h1>`}
    ${segs("data-ctab", CMP_TABS, tab)}
    <div class="segbody">${body}</div>
    <div class="btns stack"><button id="addcomp">Add a competitor</button></div>`;
  document.querySelectorAll("[data-biz]").forEach((b) => (b.onclick = () => { S.compare = b.dataset.biz; render(); }));
  document.querySelectorAll("[data-ctab]").forEach((b) => (b.onclick = () => { S.ctab = b.dataset.ctab; render(); }));
  document.querySelectorAll("[data-trackauto]").forEach((b) => (b.onclick = () => trackRival(o, b.dataset.trackauto, b.dataset.name).then(render).catch(fail)));
  if ($("cmpaudit")) $("cmpaudit").onclick = () => { S.open = o; S.tab = "sites"; S.stab = "audit"; render(); auditSite(o); };
  $("addcomp").onclick = () => quickAdd({ role: "competitor", of: o });
  bindOpen();
  if (tab === "map") bindMap(s, group_);
  if (tab === "ai") bindAI(s, group_);
}

/** Where the business stands: its rank, who leads each score, the leaderboard, positions and history. */
function cmpRankings(s, all) {
  const rows = all.map((x) => ({ x, p: lastPoint(x.origin) })).sort((a, b) => (b.p?.overall ?? -1) - (a.p?.overall ?? -1));
  const scored = rows.filter((r) => r.p), me = lastPoint(s.origin), rank = scored.findIndex((r) => r.x.origin === s.origin) + 1;
  const kws = [...new Set([...s.keywords, ...kwpos(s.origin).map((r) => r.q)])].slice(0, 20);
  const posOf = (x, q) => { const r = latestPos(x.origin, q); return r ? (r.pos ? `<b class="posn ${posStatus(r.pos)}">#${r.pos}</b>` : "–") : "?"; };
  const leaders = Object.entries(METRICS).filter(([k]) => k !== "overall").map(([k, label]) => {
    const best = scored.reduce((a, r) => ((r.p[k] ?? -1) > (a?.p[k] ?? -1) ? r : a), null);
    const gap = best && me ? (best.p[k] ?? 0) - (me[k] ?? 0) : null;
    return `<div class="leader ${status(me?.[k])}"><span>${label}</span><b>${best ? esc(best.x.name) : "–"}</b><small>${!best ? "no scores yet" : best.x.origin === s.origin ? "you lead" : gap > 0 ? `${gap} ahead of you` : "tied with you"}</small></div>`;
  }).join("");
  const noRivals = all.length < 2 && !S.data.get("baudit:" + s.origin);
  return `${noRivals ? `<div class="emptybox"><b>Find ${esc(s.name)}'s competitors</b><p>The business audit searches Google for what you do in your area and adds the businesses that show up here, rated the same way.</p>${canSearch() ? `<div class="btns"><button id="cmpaudit" class="primary needsweb">Run the business audit</button></div>` : ""}</div>` : ""}
    ${me ? `<div class="standing"><div>${ring(me.overall, "md")}</div><div><b>${rank ? `#${rank} of ${scored.length}` : "Not ranked"}</b><small>${all.length < 2 ? "Add competitors to rank against." : `Overall, among the scanned sites.${all.length > scored.length ? ` ${all.length - scored.length} not scanned yet: open ${all.length - scored.length === 1 ? "it" : "them"} and press Scan the site.` : ""}`}</small></div></div>`
      : `<div class="emptybox"><b>${esc(s.name)} isn't scanned yet</b><p>Open it and press Scan the site to see where it stands.</p></div>`}
    ${scored.length > 1 ? `<h2 class="sec">Who leads</h2><div class="leaders">${leaders}</div>` : ""}
    <h2 class="sec">Leaderboard <small>${all.length}</small></h2>
    <div class="board">${rows.map(({ x, p }, i) => `<button class="brow ${x.origin === s.origin ? "me" : ""}" ${x.auto ? `data-trackauto="${esc(x.origin)}" data-name="${esc(x.name)}"` : `data-open="${esc(x.origin)}"`}><span class="rk">${p ? i + 1 : "–"}</span><span class="nm"><b>${esc(x.name)}</b><small>${x.origin === s.origin ? "You" : x.auto ? "Found by the business audit · tap to track" : "Competitor"}${p ? ` · ${when(p.t)}` : " · not scanned"}</small></span>${ring(p?.overall)}<span class="chips">${chip(p?.seo, "SEO")}${chip(p?.aeo, "AEO")}${chip(p?.geo, "GEO")}</span></button>`).join("")}</div>
    ${kws.length && all.length > 1 ? `<h2 class="sec">Google positions</h2><div class="scrollx"><table class="mini"><tr><th>Keyword</th>${all.map((x) => `<th>${esc(x.name.slice(0, 12))}</th>`).join("")}</tr>${kws.map((q) => `<tr><td>${esc(q)}</td>${all.map((x) => `<td>${posOf(x, q)}</td>`).join("")}</tr>`).join("")}</table></div>` : ""}
    ${all.some((x) => trend(x.origin).length > 1) ? `<h2 class="sec">Overall score over time</h2>${lineChart(all.slice(0, 5).map((x, i) => ({ name: x.name, cls: ["main", "k1", "k2", "k3", "k4"][i], points: trend(x.origin).map((p) => ({ t: p.t, v: p.overall })) })), { label: "Overall score: you and competitors" })}` : ""}`;
}

/** The map: each site where it is, coloured by the chosen score, with the area scan's towns by rank. */
const unratedOf = (s, all) => all.filter((x) => x.origin && x.origin !== s.origin && !lastPoint(x.origin));
function cmpMap(s, all) {
  const area = S.data.get("area:" + s.origin);
  const missing = all.filter((x) => !S.data.get("geo:" + x.origin) && !AUTO.get(x.origin)?.place), unrated = unratedOf(s, all);
  return `${scoreMapHtml("map", s.name, { metric: S.metric, view: S.mapView, area, tall: true, search: S.mapSearch ?? -1 })}
    ${unrated.length ? `<div class="btns stack"><button id="rateall"${S.ratingAll ? " disabled" : ""}>${S.ratingAll ? esc(S.ratingAll) : `Rate the other ${unrated.length} competitor website${unrated.length === 1 ? "" : "s"}`}</button></div>` : ""}
    ${missing.length ? `<h2 class="sec">Not on the map yet <small>${missing.length}</small></h2>
      <p class="lede">Type an address or town for any of them${canSearch() ? ", or let the app find them on Google Maps" : ""}.</p>
      <div class="ba-list">${missing.map((x) => `<form class="ba-row locrow" data-loc="${esc(x.origin)}"><span class="nm"><b>${esc(x.name)}</b><small>${esc(hostOf(x.origin))}</small></span><span class="row"><input class="search" placeholder="Address or town" aria-label="Location of ${esc(x.name)}"><button>Set</button></span></form>`).join("")}</div>
      <div class="btns stack"><button id="locate" class="needsweb">${canSearch() ? "Find them on Google Maps" : "Look up the addresses their sites give"}</button></div>` : ""}
    ${area ? `<h2 class="sec">Where you show up <small>${when(area.t)}</small></h2>${areaTowns(area, s.origin)}
      <div class="btns stack"><button id="areashare">Send or save the map picture</button><button id="areaprompt" class="primary">Copy the area prompt</button>${canSearch() ? `<button id="areascan" class="needsweb">Scan the area again</button>` : ""}</div>
      <p class="unknowns">One prompt for your AI coding assistant: grow the towns where you rank low without touching what makes you rank in the others.</p>`
      : `<div class="emptybox"><b>See where you show up</b><p>Searches Google Maps in the towns around ${esc(s.name)}, across county and state lines, and colours the map by where you rank in each. Competitors that show up are rated and pinned.</p>${canSearch() ? `<div class="btns"><button id="areascan" class="primary needsweb">Scan the area</button></div>` : `<p class="unknowns">Needs the Android app (it searches Google Maps on the phone).</p>`}</div>`}`;
}
/** The area map as a picture to send a client or save on the phone. */
async function mapPicture(s) {
  const area = S.data.get("area:" + s.origin);
  if (!area) return;
  const sheet = $("sheet"), box = sheet.querySelector(".sheetbox"), me = {};
  const close = () => closeSheet();
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Making the map picture…</h2></div><div class="rprev wait"></div>`;
  openSheet(me);
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  let url;
  try { url = await areaImage({ name: s.name, host: hostOf(s.origin), area, headline: areaSummary(area).headline }); } catch (e) { close(); return fail(e); }
  if (S.sheetOwner !== me) return;
  const file = `${hostOf(s.origin).replace(/[^a-z0-9]+/gi, "-")}-rank-map-${area.t.slice(0, 10)}.png`;
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Map picture</h2><button id="mclose" class="linkish">Close</button></div>
    <img class="rprev" src="${url}" alt="Map of where ${esc(s.name)} ranks, town by town">
    <div class="btns stack"><button id="msend" class="primary">Send</button><button id="msave">Save to phone</button></div>`;
  $("mclose").onclick = close;
  $("msend").onclick = once($("msend"), async () => { const how = await shareImage(url, file, `${s.name}: where it ranks, town by town`).catch(fail); if (how === "downloaded") toast("Saved the picture"); });
  $("msave").onclick = once($("msave"), async () => { const where = await saveImage(url, file).catch(fail); if (where) toast(`Saved to ${where}`); });
}
/** Save a place for a site (geo:<origin>) and sync it. */
async function saveGeo(origin, g) { S.data.set("geo:" + origin, { ...g, t: new Date().toISOString() }); await putData(["geo:" + origin]); }
async function bindMap(s, all) {
  if ($("areascan")) $("areascan").onclick = () => findCompetitors(s.origin);
  if ($("areashare")) $("areashare").onclick = () => mapPicture(s);
  if ($("rateall")) $("rateall").onclick = () => rateAll(s, all);
  if ($("areaprompt")) $("areaprompt").onclick = () => copy(areasPrompt(promptData(s.origin)), "Area prompt copied");
  const area = S.data.get("area:" + s.origin);
  const pins = all.map((x) => ({ x, g: S.data.get("geo:" + x.origin) || AUTO.get(x.origin)?.place })).filter((r) => r.g).map(({ x, g }) => ({ origin: x.origin, name: x.name, lat: g.lat, lng: g.lng, scores: lastPoint(x.origin), me: x.origin === s.origin }));
  // The area scan's other businesses (no website, or not rated) as small pins, so the map shows everyone who ranks,
  // and your own place from the scan when the site doesn't state one.
  showScoreMap(document, "map", { pins: withArea(pins, area, { origin: s.origin, name: s.name, scores: lastPoint(s.origin) }), area, metric: S.metric, view: S.mapView, missingNote: false, search: S.mapSearch ?? -1, onSearch: (i) => (S.mapSearch = i),
    onMetric: (k) => (S.metric = k), onView: (v) => (S.mapView = v), onOpen: (o) => S.sites.has(o) && openSite(o) });
  // A location typed for one business.
  document.querySelectorAll("[data-loc]").forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const v = f.querySelector("input").value.trim(); if (!v) return;
    const g = await geocode(v).catch(() => null);
    if (!g) return toast("Couldn't find that place. Try “Town, ST”");
    await saveGeo(f.dataset.loc, { ...g, label: v, src: "you" });
    lastScreen = null; render();
  }));
  // The rest: the address each site gives, then (on the phone) the business's own Google Maps listing.
  const town = locationsOf(bizInfo(s.origin))[0] || "";
  const locate = async (quiet = false) => {
    const btn = $("locate"); if (!btn) return;
    if (!quiet && canSearch()) return withBrowser("Finding competitors on Google Maps", (job) => place(false, job)).catch(fail);
    return place(quiet, null);
  };
  const place = async (quiet, job) => {
    const btn = $("locate"); if (!btn) return;
    btn.disabled = true; btn.textContent = "Looking them up…";
    let found = 0;
    for (const x of all.filter((y) => !S.data.get("geo:" + y.origin) && !AUTO.get(y.origin)?.place)) {
      let g = await placeFromEntity(scanOf(x.origin)?.entity).catch(() => null);
      if (g) g.src = "site";
      if (job && !job.alive()) break;
      if (!g && canSearch() && !quiet) {
        if ($("locate")) $("locate").textContent = `Searching Google Maps for ${x.name}…`;
        const r = await searchMaps(`${x.name} ${town}`.trim(), readGoogle).catch(() => null);
        const hit = [r?.business, ...(r?.places || [])].filter((p) => p?.lat != null).find((p) => (p.website && sameDomain(p.website, x.origin)) || namesBusiness(p.name, x.name) || namesBusiness(x.name, p.name));
        if (hit) g = { lat: hit.lat, lng: hit.lng, label: hit.address || hit.name, src: "maps" };
      }
      if (g) { await saveGeo(x.origin, g); found++; }
    }
    if (!quiet || found) toast(found ? `Placed ${found} on the map` : "Couldn't find them. Type an address for each one");
    lastScreen = null; render();
  };
  if ($("locate")) $("locate").onclick = () => locate(false);
  // The first time a business's map opens, place the ones whose sites give an address, by itself (no Google search).
  S.located = S.located || new Set();
  if ($("locate") && !S.located.has(s.origin)) { S.located.add(s.origin); locate(true); }
}

/** Plan where to rank: draw the area on a map and copy a prompt to rank there (for a new business, or a new area). */
function planArea(s, o) {
  const sheet = $("sheet"), box = sheet.querySelector(".sheetbox");
  const close = () => { closeSheet(); lastScreen = null; render(); };
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  const b = bizInfo(o), saved = S.data.get("target:" + o);
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Where do you want to rank?</h2><button id="tclose" class="linkish">Close</button></div>${targetHtml("t", { town: saved?.label || locationsOf(b)[0] || "", km: saved?.km || 25 })}`;
  $("tclose").onclick = close;
  openSheet({});
  // The circle is kept on the phone while it changes, and synced once its prompt is copied.
  bindTarget(box, "t", { start: saved || null, biz: { ...b, name: s.name, origin: o }, scan: scanOf(o), audit: S.data.get("baudit:" + o) || null, area: S.data.get("area:" + o) || null,
    onSave: (t) => { S.data.set("target:" + o, t); saveCache().catch(() => {}); },
    copy: (text) => { copy(text, "Prompt copied"); putData(["target:" + o]); } });
}

/**
 * Rate every competitor website that has no score yet. Tracked ones keep the scan; the ones found by the business
 * audit or the area scan get the scores saved with that audit or scan.
 */
async function rateAll(s, all) {
  if (S.ratingAll) return;
  const list = unratedOf(s, all), failed = [];
  S.ratingAll = "Starting…"; render();
  await keepRunning(`Rating ${list.length} competitor websites`, "Keeps going in the background. This goes away when it's done.");
  const keys = new Set();
  try {
    for (const [i, x] of list.entries()) {
      S.ratingAll = `Rating ${x.name} (${i + 1} of ${list.length})…`;
      if ($("rateall")) { $("rateall").textContent = S.ratingAll; $("rateall").disabled = true; }
      const r = await rateSite(x.origin + "/").catch(() => null);
      if (!r?.scores) { failed.push(x.name); continue; }
      const scores = { overall: r.scores.overall, seo: r.scores.seo, aeo: r.scores.aeo, geo: r.scores.geo };
      if (S.sites.has(x.origin)) { await keepScan(x.origin, scanFrom(r, x.origin)); continue; }
      for (const k of ["area:", "baudit:"]) {
        const v = S.data.get(k + s.origin), hit = (v?.competitors || []).filter((c) => c.origin === x.origin);
        if (!hit.length) continue;
        hit.forEach((c) => { c.scores = scores; });
        S.data.set(k + s.origin, v); keys.add(k + s.origin); // saved as it goes, so closing the app keeps them
        await saveCache();
      }
      AUTO.set(x.origin, { ...AUTO.get(x.origin), point: { ...scores, t: new Date().toISOString() } });
    }
    if (keys.size) await putData([...keys]);
    toast(failed.length ? `Rated ${list.length - failed.length} of ${list.length}. Couldn't read ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? ` and ${failed.length - 3} more` : ""}` : "Competitors rated");
  } catch (e) { fail(e); }
  finally { S.ratingAll = null; stopKeepRunning(); lastScreen = null; render(); }
}

/** AI answers: who ChatGPT recommends for this business's searches. */
const aiKey = (o) => "ai:" + o;
// The questions: the keywords you track, else the searches worked out from the website, in your main town.
const aiQuestions = (s) => {
  if (s.keywords?.length) return s.keywords.slice(0, 5);
  const b = bizInfo(s.origin), town = (marketsOf(b)[0] || b.locations[0] || "").trim();
  return town ? suggestSearches(b, [], 3).map((q) => `${q} ${town}`) : [];
};
const aiGroup = (o) => [S.sites.get(o), ...competitorsOf(o), ...autoRivals(o)].filter(Boolean);
/** Ask ChatGPT on its own (no button): when its answers are missing or a week old and the phone's window is free. */
// after: right after an area scan or a rescan, whatever the answers' age.
/** ChatGPT for several businesses, one after another; pressing Stop ends them all. */
async function askAfter(origins) {
  const t0 = Date.now();
  for (const o of origins) { if ((S.stoppedAt || 0) > t0) break; await autoAsk(o, { after: true }); }
}
// ChatGPT only answers in a window you can see: scans that ended with the app in the background ask when you're back.
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !S.askLater?.size || S.job || S.asking) return;
  const list = [...S.askLater]; S.askLater.clear();
  setTimeout(() => askAfter(list), 1200);
});
function autoAsk(o, { after = false } = {}) {
  const s = S.sites.get(o), rep = S.data.get(aiKey(o));
  if (!s || !canSearch() || S.job || S.asking || !aiQuestions(s).length) return null;
  if (!after && ((S.autoAsked ||= new Set()).has(o) || (rep?.t && Date.now() - Date.parse(rep.t) < WEEK))) return null;
  if (document.hidden) { (S.askLater ||= new Set()).add(o); return null; }
  (S.autoAsked ||= new Set()).add(o);
  return askAI(s, aiGroup(o), { quiet: true });
}
function cmpAI(s, all) {
  const rep = S.data.get(aiKey(s.origin)), qs = aiQuestions(s), rows = rep?.rows || [];
  const share = all.map((x) => ({ x, n: rows.filter((r) => r.mentioned.some((m) => m.origin === x.origin)).length })).sort((a, b) => b.n - a.n);
  return `<p class="lede">Who ChatGPT recommends when a customer asks for this business's searches. ${qs.length ? `It's asked on its own after each area scan and when this is a week old: a ChatGPT window opens for about a minute a question and closes itself.` : "Add the business's town, or keywords to track, first: they're the questions asked."}</p>
    ${S.asking?.origin === s.origin ? scanBox("Asking ChatGPT…", "askprog", S.asking.text, "Opens ChatGPT on this phone. If it asks you to sign in or verify, do that there.")
      : qs.length ? canSearch() ? `<div class="btns stack"><button id="askai" class="${rows.length ? "" : "primary "}needsweb">${rows.length ? "Ask again now" : `Ask ChatGPT ${qs.length} question${qs.length === 1 ? "" : "s"}`}</button></div>` : `<p class="unknowns">Asking ChatGPT needs the Android app.</p>` : ""}
    ${rows.length ? `<h2 class="sec">Recommended most <small>${when(rep.t)}</small></h2>
      <div class="board">${share.map(({ x, n }) => `<div class="brow ${x.origin === s.origin ? "me" : ""}"><span class="nm"><b>${esc(x.name)}</b><small>${x.origin === s.origin ? "You" : "Competitor"}</small></span><span class="share ${n === 0 ? "s-fail" : n >= rows.length / 2 ? "s-pass" : "s-part"}"><b>${n}</b> of ${rows.length}</span></div>`).join("")}</div>
      <h2 class="sec">Each question</h2>
      <div class="list">${rows.map((r) => { const meIn = r.mentioned.find((m) => m.origin === s.origin);
        return `<div class="factor"><span class="dot ${meIn ? (meIn.rank <= 3 ? "s-pass" : "s-part") : "s-fail"}"></span><div><b>${esc(r.q)}</b><small>${meIn ? `You're recommended (#${meIn.rank} mentioned)` : "You're not mentioned"}${r.mentioned.filter((m) => m.origin !== s.origin).length ? ` · also: ${r.mentioned.filter((m) => m.origin !== s.origin).map((m) => esc(S.sites.get(m.origin)?.name || hostOf(m.origin))).join(", ")}` : ""}</small>${r.others?.length ? `<small>Other sites it cited: ${r.others.map(esc).join(", ")}</small>` : ""}${r.excerpt ? `<p class="excerpt">${esc(r.excerpt)}</p>` : ""}</div></div>`; }).join("")}</div>
      <p class="unknowns">ChatGPT's answers change from one ask to the next and by location. This is what it said on ${when(rep.t)}.</p>` : ""}`;
}
function bindAI(s, all) {
  if ($("askai")) $("askai").onclick = () => askAI(s, all);
  autoAsk(s.origin);
}
async function askAI(s, all, { quiet = false } = {}) {
  if (S.asking) return;
  const progress = (text) => { if (!text) return; S.asking.text = text; jobNotice({ text }); const el = $("askprog"); if (el) el.textContent = text; };
  if (S.job) return notice(`${esc(S.job.label)} is still running. Wait for it to finish, or press Stop.`);
  S.asking = { origin: s.origin, text: "Opening ChatGPT…" };
  render();
  await keepRunning("Asking ChatGPT", "Keeps going in the background. This goes away when it's done.");
  try {
    const got = await withBrowser("Asking ChatGPT", (job) => stoppable(askChatGPT(aiQuestions(s), readChat, progress, undefined, { quiet }), job));
    if (!got) return;
    const old = new Map((S.data.get(aiKey(s.origin))?.rows || []).map((r) => [r.q, r]));
    let done = 0;
    for (const { q, answer } of got) {
      if (!answer?.text) continue;
      const hosts = (answer.links || []).map(hostOf);
      const at = (x) => { const i = mentionAt(answer.text, { name: x.name, host: hostOf(x.origin) }); return i >= 0 ? i : hosts.includes(hostOf(x.origin)) ? 1e9 : -1; };
      const mentioned = all.map((x) => ({ origin: x.origin, i: at(x) })).filter((m) => m.i >= 0).sort((a, b) => a.i - b.i).map((m, k) => ({ origin: m.origin, rank: k + 1 }));
      const ours = new Set(all.map((x) => hostOf(x.origin)));
      const before = old.get(q);
      old.set(q, { q, was: !!before && (before.mentioned.some((m) => m.origin === s.origin)), t: new Date().toISOString(), mentioned, others: [...new Set(hosts.filter((h) => h && !ours.has(h) && !/chatgpt|openai/.test(h)))].slice(0, 6), excerpt: answer.text.slice(0, 280) });
      done++;
    }
    if (done) { S.data.set(aiKey(s.origin), { t: new Date().toISOString(), engine: "ChatGPT", rows: aiQuestions(s).map((q) => old.get(q)).filter(Boolean) }); await putData([aiKey(s.origin)]); toast(`Got ${done} answer${done === 1 ? "" : "s"} from ChatGPT`); }
    if (!quiet && (done < got.length || !got.length)) notice(`Couldn't read ${got.length ? got.length - done : "any"} of ChatGPT's answers. Nothing was recorded for ${got.length - done === 1 ? "it" : "them"}.`);
  } catch (e) { if (!quiet) fail(e); }
  finally { S.asking = null; stopKeepRunning(); lastScreen = null; render(); }
}

const EXT_HOME = "https://github.com/F0rger123/CLAUDE-SEO-GOD-MODE#-chrome-extension-rate-any-site-fix-it-prove-it";

/** Connect your computer, step by step: the extension shows a QR code and this phone scans it. */
function renderPairSteps() {
  $("view").innerHTML = `<nav class="crumb"><button class="back" id="pairback">‹ Account</button></nav>
    <h1 class="q">Connect your computer</h1>
    <p class="lede">3 steps, about a minute. Your sites on both stay, and changes sync both ways from then on.</p>
    <ol class="steps">
      <li><b>On your computer, open the SEO God Mode extension in Chrome.</b>Not installed yet? On the computer, open the link below and follow Install.
        <div class="btns"><button id="copyext">Copy the install link</button></div></li>
      <li><b>In the extension, open Settings and press Pair your phone.</b>It's under Sync with your phone. A QR code appears. If sync is already on there, the QR code is already showing.</li>
      <li><b>${canScan ? "Scan that QR code." : "Type the code shown under the QR code."}</b>${canScan ? `<div class="btns stack"><button id="jscan" class="primary">Scan QR code</button></div>
        <details class="fold"><summary>Type the code instead</summary><div class="pad">${typeForm("j")}</div></details>` : typeForm("j")}</li>
    </ol>`;
  $("pairback").onclick = () => { S.pairing = false; render(); };
  $("copyext").onclick = () => copy(EXT_HOME, "Install link copied. Open it on your computer");
  bindPair("j");
}

/** The pairing worked: what's shared now, and where to go next. */
function renderPaired() {
  const n = S.sites.size;
  $("view").innerHTML = `<div class="paired"><svg class="tick" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg>
    <h1 class="q">Connected</h1>
    <p class="lede">Your phone and computer now share ${n} site${n === 1 ? "" : "s"}. Changes sync about once a minute while either is open. The extension shows your phone as connected.</p>
    <div class="btns stack"><button id="pairdone" class="primary">See your sites</button></div></div>`;
  $("pairdone").onclick = () => { S.paired = null; S.tab = "sites"; render(); };
}

async function renderAccount() {
  if (S.pairing) return renderPairSteps();
  if (S.paired) return renderPaired();
  const s = await cloud.current();
  // Another tab was picked while this loaded: leave that one on screen.
  if (S.tab !== "account" || S.pairing || S.paired) return;
  const pairCard = `<div class="paircard"><b>Use it on your computer too</b><small>Pair with the Chrome extension in 3 short steps: it shows a QR code, you scan it here.</small><button id="pairpc" class="primary">Connect your computer</button></div>`;
  const about = `<h2 class="sec">How it works</h2>
    <p class="lede">Rate any website, keep sites, compare competitors and check Google positions, all on this phone. Everything is saved here first. A computer is optional: pair with the Chrome extension to share your sites with it.</p>
    ${phoneExtras()}
    <p class="unknowns">App build ${esc(String(BUILD))}. <button class="linkish" id="checkupd">Check for updates</button></p>
    <p class="unknowns">SEO God Mode · Built by <a href="https://theagencyzero.com" target="_blank" rel="noopener">theagencyzero.com</a></p>`;
  if (!s) {
    $("view").innerHTML = `<h2 class="sec first">Sync (optional)</h2>
      <p class="lede">Everything is saved on this phone and you don't need anything else. Turn on sync only to back it up, or to share it with a computer or another phone.</p>
      <div class="btns stack"><button id="syncnew">Turn on sync</button><button id="sacct">Sign in or create account</button></div>
      ${pairCard}${about}`;
    $("syncnew").onclick = once($("syncnew"), () => switchKeeping(() => cloud.use(newCode()), "Sync is on").catch(fail));
    $("sacct").onclick = () => renderAccountForm();
    $("checkupd").onclick = () => checkUpdate(true);
    bindExtras();
    $("pairpc").onclick = () => { S.pairing = true; render(); };
    return;
  }
  $("view").innerHTML = `<h2 class="sec first">Account</h2>
    <div class="upd">${s?.user ? `<p>Signed in as <b>${esc(s.user)}</b>. Sign in with it on another phone or computer to see the same sites.</p>` : ""}<p>Your sync code${S.lastSync ? ` (last synced ${ago(S.lastSync)})` : ""}:</p><p class="synccode">${esc(s?.code || "")}</p>
    <p class="unknowns">Your sites, keywords, scores, positions, keyword reports and newest scans are kept in SEO God Mode's online database under this code, and cached on this phone so the app opens offline. Anyone with the code can see and change them, so keep it private.</p>
    <div class="btns"><button id="copycode">Copy code</button>${s?.user ? "" : `<button id="acctsave">Save to an account</button>`}<button id="signout">${s?.user ? "Sign out" : "Turn off sync"}</button><button id="newcode">Change code</button></div><div id="signoutbox"></div></div>
    ${pairCard}
    <details class="fold"><summary>Show this phone's QR code</summary><div class="pad"><div class="pair">${qrSvg(s?.code || "", "QR code of this phone's sync code")}<p>Scan it with the app on another phone to see the same sites there.</p></div></div></details>
    ${about}`;
  $("copycode").onclick = () => copy(s?.code || "", "Sync code copied");
  $("checkupd").onclick = () => checkUpdate(true);
  $("pairpc").onclick = () => { S.pairing = true; render(); };
  if (!s?.user) $("acctsave").onclick = () => renderAccountForm();
  bindExtras();
  // A new sync code: for when someone saw the old one. Every other device needs the new code (or the account) again.
  $("newcode").onclick = () => {
    const box = $("signoutbox");
    box.innerHTML = `<div class="confirm"><p><b>Change the sync code?</b> Your sites move to a new code and the old one stops working, so anyone who saw it loses access. Your computer and other phones need the new code${s?.user ? " (or just sign in again)" : ""}.</p>
      ${s?.user ? `<div class="field"><label for="rcpw">Your account password</label><input id="rcpw" class="search" type="password" autocomplete="current-password"></div>` : ""}
      <div class="btns"><button id="rcyes" class="danger solid">Change code</button><button id="rcno">Cancel</button></div></div>`;
    $("rcno").onclick = () => (box.innerHTML = "");
    $("rcyes").onclick = once($("rcyes"), async () => {
      try {
        if (pendingCount()) await pull({ quiet: true });
        const code = await cloud.rotateCode(s?.user ? $("rcpw").value : undefined);
        toast("New sync code. Pair your computer again with it");
        render();
        return code;
      } catch (e) {
        notice(e.needsPassword ? "Type your account password to change the code." : e.needsUpdate ? "Changing the code needs an update to the sync server first. Your current code keeps working." : esc(e.message || e));
      }
    });
  };
  // Signing out of an account clears its sites from this phone. Turning off sync without one keeps them here. Either
  // way: asked first, waiting changes are sent first, and never while a job is running.
  $("signout").onclick = async () => {
    const box = $("signoutbox");
    if (S.job || S.scanning || S.auditing || keptRunning()) return notice("Something is still running. Wait for it to finish, then sign out.");
    if (pendingCount()) { box.innerHTML = `<p class="unknowns">Sending ${pendingCount()} waiting change${pendingCount() === 1 ? "" : "s"} first…</p>`; await pull({ quiet: true }); }
    const left = pendingCount();
    box.innerHTML = `<div class="confirm"><p><b>${s?.user ? "Sign out?" : "Turn off sync?"}</b> ${s?.user ? "This phone's copy of the account's sites is removed. They stay in the account: sign in again to get them back." : "Your sites stay on this phone; they stop syncing."}${left ? ` <b>${left} change${left === 1 ? "" : "s"} couldn't be sent yet and will be lost.</b>` : ""}</p>
      <div class="btns"><button id="soyes" class="danger solid">${s?.user ? "Sign out" : "Turn off sync"}${left ? " anyway" : ""}</button><button id="sono">Cancel</button></div></div>`;
    $("sono").onclick = () => (box.innerHTML = "");
    $("soyes").onclick = once($("soyes"), async () => {
      await cloud.signOut();
      if (s?.user) await clearCache();
      else { S.cursor = { sites: EPOCH, data: EPOCH }; S.pending = { sites: {}, keys: [] }; S.error = null; S.lastSync = 0; await saveCache(); }
      S.tab = "account"; start();
    });
  };
}

const WIDGETS = [["Score", "2 × 2", "Your score around the diamond"], ["Score and trend", "4 × 2", "SEO, AEO, GEO and how it moved"], ["Area map", "4 × 3", "Your rank in each town"],
  ["Towns at #1", "2 × 2", "How many towns you lead"], ["Businesses and clients", "4 × 3", "Every score at a glance"], ["Quick actions", "4 × 1", "Rate, rescan, map, prospect"]];
/** Account extras on the phone: the weekly check and the home-screen widgets. */
function phoneExtras() {
  const biz = owned(), pick = widgetSite();
  return `<h2 class="sec" id="gscsetup">Google Search Console</h2><div id="gscconnect"></div>
    <h2 class="sec">Weekly check</h2>
    <label class="switchrow"><input type="checkbox" id="weekly" ${weeklyOn() ? "checked" : ""}><span><b>Rescan my businesses and clients every week</b><small>${isNative ? "A notification every Monday morning. Tap it (or just open the app) and it rescans each one, then tells you what went up or down." : "When the app opens and a week has passed, it rescans each one and tells you what changed."}</small></span></label>
    ${canSearch() ? `<label class="switchrow"><input type="checkbox" id="weeklyareas" ${weeklyAreas() ? "checked" : ""}><span><b>Redo area maps in the weekly check</b><small>Searches Google town by town for each business with an area map, about 5 minutes each, and tells you which towns moved.</small></span></label>` : ""}
    ${canWidget() ? `<label class="switchrow"><input type="checkbox" id="watchsw" ${watchOn() ? "checked" : ""}><span><b>Watch my websites</b><small>Opens each business's and client's homepage every 6 hours or so, with the app closed. Tells you if one is down, hidden from Google, or its security certificate is about to run out.</small></span></label>` : ""}
    <div class="btns"><button id="weeklynow"${owned().length ? "" : " disabled"}>Run the weekly check now</button></div>
    ${canWidget() ? `<h2 class="sec">Home-screen widgets</h2>
      <p class="lede">Tap one to add it to your home screen (or long-press the home screen, tap Widgets and find SEO God Mode).</p>
      <div class="wpick">${WIDGETS.map(([name, size, what], k) => `<button class="wadd" data-widget="${k}"><b>${name}</b><small>${what}</small><i>${size}</i></button>`).join("")}</div>
      <p class="lede">They show ${biz.length ? "this business" : "your main business once you add one"}:</p>
      ${biz.length ? `<div class="field"><select id="widgetsite" class="search" aria-label="Business the widget shows">${biz.map((b) => `<option value="${esc(b.origin)}" ${b.origin === pick?.origin ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></div>` : ""}` : ""}`;
}
function bindExtras() {
  renderGscSetup().catch(() => {});
  if ($("weekly")) $("weekly").onchange = async () => {
    const on = $("weekly").checked;
    localStorage.setItem("sgm.weekly", on ? "on" : "off");
    const ok = await weeklyReminder(on);
    toast(on ? (ok || !isNative ? "Weekly check is on" : "Weekly check is on. Allow notifications to get the reminder") : "Weekly check is off");
  };
  if ($("weeklyareas")) $("weeklyareas").onchange = () => localStorage.setItem("sgm.weeklyAreas", $("weeklyareas").checked ? "on" : "off");
  if ($("watchsw")) $("watchsw").onchange = () => { const on = $("watchsw").checked; localStorage.setItem("sgm.watch", on ? "on" : "off"); syncWatch(); toast(on ? "Watching your websites" : "Not watching"); };
  if ($("weeklynow")) $("weeklynow").onclick = () => weeklyCheck({ asked: true });
  document.querySelectorAll(".wadd").forEach((b) => (b.onclick = async () => {
    if (!(await pinWidget(+b.dataset.widget))) toast("Long-press your home screen, tap Widgets, and find SEO God Mode");
  }));
  if ($("widgetsite")) $("widgetsite").onchange = () => { localStorage.setItem("sgm.widgetSite", $("widgetsite").value); updateWidget(); toast("The widget shows it now"); };
}

// ------------------------------------------------------------------ quick add (bottom sheet)
let sheetT, sheetFrom = null;
/** Open the sheet for owner (any object): whoever filled it last owns it, so a finished job never writes over another. */
function openSheet(owner = {}) {
  clearTimeout(sheetT); const s = $("sheet");
  if (s.hidden) sheetFrom = document.activeElement;
  S.sheetOwner = owner; s.classList.remove("closing", "full"); s.hidden = false;
  requestAnimationFrame(() => { if (!s.contains(document.activeElement)) s.querySelector(".sheetbox button, .sheetbox input, .sheetbox select")?.focus({ preventScroll: true }); });
}
function closeSheet() {
  const s = $("sheet"); S.sheetOwner = null;
  s.classList.add("closing"); clearTimeout(sheetT);
  sheetT = setTimeout(() => { s.hidden = true; s.classList.remove("closing"); }, reduced ? 0 : 190);
  if (sheetFrom?.isConnected) sheetFrom.focus({ preventScroll: true });
  sheetFrom = null;
}
// Keyboard: Escape closes the sheet, and Tab stays inside it while it's open.
document.addEventListener("keydown", (e) => {
  const s = $("sheet"); if (s.hidden) return;
  if (e.key === "Escape") return closeSheet();
  if (e.key !== "Tab") return;
  const f = [...s.querySelectorAll("button, input, select, textarea, a[href], summary")].filter((x) => !x.disabled && x.offsetParent);
  if (!f.length) return;
  const [a, z] = [f[0], f[f.length - 1]];
  if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
  else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
});

function quickAdd(pre = {}) {
  const w = { role: pre.role || null, of: pre.of ?? null, url: pre.url || "", fixed: !!pre.role };
  const sheet = $("sheet"), box = sheet.querySelector(".sheetbox");
  const close = () => closeSheet();
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  const tile = (attr, val, title, desc, on) => `<button class="tile ${on ? "on" : ""}" ${attr}="${esc(val)}" aria-pressed="${on}"><b>${title}</b><small>${desc}</small></button>`;
  const draw = () => {
    const biz = owned();
    box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">${w.role ? "Add " + { client: "a client", mine: "a website of yours", competitor: "a competitor", general: "a site in general" }[w.role] : "Quick add"}</h2><button id="qclose" class="linkish">Close</button></div>
      ${!w.role ? `<div class="tiles">${tile("data-qa", "client", "A client", "You manage its SEO.", false)}${tile("data-qa", "mine", "A website of mine", "Your own business.", false)}${tile("data-qa", "competitor", "A competitor", "Then pick whose competitor it is.", false)}${tile("data-qa", "general", "Just in general", "Any other site you want a snapshot of.", false)}</div>`
      : `<form id="qform"><div class="field"><label for="qurl">Website address</label><input id="qurl" class="search big" inputmode="url" autocomplete="off" placeholder="example.com" value="${esc(w.url)}"></div>
        ${w.role === "general" && biz.length ? `<div class="field"><label>Link it to one of your businesses? (optional)</label><div class="tiles">${biz.map((b) => tile("data-of", b.origin, esc(b.name), b.role === "client" ? "Client" : "Your business", w.of === b.origin)).join("")}${tile("data-of", "", "No link", "Keep it on its own.", !w.of)}</div></div>` : ""}
        ${w.role === "competitor" ? `<div class="field"><label>Whose competitor is it?</label><div class="tiles">${biz.map((b) => tile("data-of", b.origin, esc(b.name), b.role === "client" ? "Client" : "Your business", w.of === b.origin)).join("")}${tile("data-of", "", "Not linked", "Track it on its own.", w.of === "")}</div></div>` : ""}
        ${w.role === "mine" || w.role === "client" ? `<div id="qdetect" class="qdetect">${w.found ? "" : `<p class="unknowns">Enter the website and its details fill in here: what it does, where, its services.</p>`}</div>` : ""}
        <div class="field"><label for="qkw">Searches it should rank for (optional, comma separated)</label><input id="qkw" class="search" placeholder="roof repair york pa, metal roofing" value="${esc(w.kw || "")}"></div>
        <div class="btns stack"><button class="primary" id="qsave" ${w.role === "competitor" && biz.length && w.of == null ? "disabled" : ""}>Add</button>${w.fixed ? "" : `<button type="button" id="qback">Back</button>`}</div></form>`}`;
    $("qclose").onclick = close;
    box.querySelectorAll("[data-qa]").forEach((b) => (b.onclick = () => { w.role = b.dataset.qa; draw(); }));
    // Picking whose site it is keeps what's typed: the address, the searches and any details changed.
    box.querySelectorAll("[data-of]").forEach((b) => (b.onclick = (e) => { e.preventDefault(); w.url = $("qurl").value; w.kw = $("qkw")?.value ?? w.kw; if (qeditor) w.found = qeditor.get(); w.of = b.dataset.of; draw(); }));
    if ($("qback")) $("qback").onclick = () => { w.role = null; draw(); };
    const form = $("qform");
    // Your business or a client: read the website as soon as its address is in, and fill in what it finds.
    let qeditor = null, detectT = null;
    const showFound = () => {
      const box = $("qdetect"); if (!box || !w.found) return;
      box.innerHTML = `<p class="qd-note">${esc(w.foundNote || "Found on the website. Change anything that's wrong.")}</p>${bizEditor(w.found, "qd", { canLookup: false })}`;
      qeditor = bindBizEditor(box, "qd", w.found, {});
      box.querySelector("#qddetect")?.remove();
    };
    const detect = async () => {
      let o; try { o = originOf($("qurl").value); } catch { return; }
      if (w.foundFor === o) return;
      w.foundFor = o; w.url = $("qurl").value;
      const box = $("qdetect"); if (box) box.innerHTML = `<p class="qd-note"><span class="sweep mini"></span>Reading ${esc(hostOf(o))}…</p>`;
      try {
        const f = await detectBusiness(o);
        if (w.foundFor !== o) return;
        w.found = { name: f.name || "", category: f.category || "", locations: f.locations, services: f.services, areas: f.areas, phone: f.phone, hours: f.hours || null };
        w.foundNote = `Found on ${hostOf(o)}${f.category ? "" : ". Add what it does (for example: roofing contractor)"}. Change anything that's wrong.`;
        // Searches to track: the main services in the main town, unless you've typed your own.
        // The main market: the first town served, else the base.
        const town = (marketsOf({ areas: f.areas, locations: f.locations })[0] || f.locations[0] || "").split(",")[0].toLowerCase();
        if (!$("qkw").value.trim()) $("qkw").value = w.kw = f.services.slice(0, 3).map((s) => `${s} ${town}`.trim()).join(", ");
        showFound();
      } catch { if (box) box.innerHTML = `<p class="unknowns">Couldn't read that website. You can fill the details in later in its Business audit.</p>`; }
    };
    if ($("qdetect")) {
      $("qurl").addEventListener("input", () => { clearTimeout(detectT); detectT = setTimeout(detect, 900); });
      $("qurl").addEventListener("change", detect);
      if (w.found) showFound(); else if (w.url) detect();
    }
    if (form) form.onsubmit = async (e) => {
      e.preventDefault();
      let o; try { o = originOf($("qurl").value); } catch { return notice("That doesn't look like a website address. Try something like example.com."); }
      notice("");
      const kws = $("qkw").value.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
      const old = S.sites.get(o);
      const details = qeditor && w.foundFor === o ? qeditor.get() : null;
      const site = { origin: o, name: old?.name || details?.name || hostOf(o), addedAt: old?.addedAt || new Date().toISOString(), keywords: [...new Set([...(old?.keywords || []), ...kws])],
        role: w.role, competitorOf: canLink(w.role) ? w.of || null : null };
      $("qsave").disabled = true;
      try {
        await putSite(site); close();
        if (details) await saveBizInfo(o, details);
        const auto = w.role === "mine" || w.role === "client";
        if (S.lookup?.origin === o && S.lookup.scan) { await keepScan(o, S.lookup.scan); S.lookup = null; toast(`Tracking ${hostOf(o)}`); }
        else toast(auto ? `Added ${hostOf(o)}. Rating it now` : `Added ${hostOf(o)}. Press Scan the site to rate it`);
        S.recent = (S.recent || []).filter((r) => r.origin !== o); setK("recent", S.recent).catch(() => {});
        openSite(o);
        if (auto) autoSetup(o);
      }
      catch (err) { $("qsave").disabled = false; fail(err); }
    };
  };
  draw();
  openSheet(w);
}

const fail = (e) => (e?.stopped ? toast("Stopped") : notice(esc(e?.message || e)));

// ------------------------------------------------------------------ app
// A new screen slides in, its parts arrive one after another, and rings count up. A background sync that redraws the
// same screen animates nothing, so the page never flickers.
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TABS = ["sites", "compare", "prospect", "account"];
let lastScreen = null, lastDepth = 0;
function countUp(el) {
  if (document.hidden) return; // drawn while the app is in the background: keep the final number
  const to = +el.dataset.n, t0 = performance.now(), dur = 950;
  const step = (t) => { if (!el.isConnected) return; const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
  el.textContent = 0; requestAnimationFrame(step);
}
const screenKey = () => S.tab + "|" + (S.open || (S.pairing ? "pair" : S.paired ? "paired" : "")) + "|" + (S.open ? S.stab : S.tab === "compare" ? `${S.compare}|${S.ctab}|${S.metric}` : "");
function animateScreen() {
  const v = $("view"), depth = TABS.indexOf(S.tab) * 2 + (S.open || S.pairing || S.paired ? 1 : 0), screen = screenKey();
  if (screen === lastScreen) return v.classList.remove("enter", "back");
  const back = lastScreen !== null && depth < lastDepth, first = lastScreen === null;
  lastScreen = screen; lastDepth = depth;
  v.classList.remove("enter", "back");
  [...v.children].forEach((c, i) => c.style.setProperty("--i", Math.min(i, 10)));
  v.querySelectorAll(".tlist > *, .list > *").forEach((c, i) => c.style.setProperty("--j", Math.min(i, 10)));
  v.querySelectorAll(".chart .ln.main").forEach((l) => l.setAttribute("pathLength", "1"));
  if (reduced) return;
  void v.offsetWidth;
  v.classList.add("enter");
  if (back && !first) v.classList.add("back");
  v.querySelectorAll("[data-n]").forEach(countUp);
}
function render() {
  if ($("mode").hidden) return;
  S.redrawLater = false;
  document.querySelectorAll("#mode button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === S.tab)));
  $("pill").style.setProperty("--tab", TABS.indexOf(S.tab));
  // Redrawing the same screen keeps what you typed, the sections you opened and where you were scrolled.
  const v = $("view"), keep = screenKey() === lastScreen ? { typed: [...v.querySelectorAll("[data-typed][id]")].map((i) => [i.id, i.value]),
    open: [...v.querySelectorAll("details[open] > summary")].map(foldName), tab: v.querySelector('[data-batab][aria-selected="true"]')?.dataset.batab, y: scrollY } : null;
  const after = () => { if (keep) restore(keep); animateScreen(); paintBusy(); };
  if (S.tab === "compare") renderCompare();
  else if (S.tab === "prospect") renderProspect();
  else if (S.tab === "account") return void renderAccount().then(after, fail);
  else if (S.open) renderSite(S.open);
  else renderSites();
  after();
}
/** What a fold is called: its bold name, or its first words (not the count after them). */
const foldName = (x) => (x.querySelector("b")?.textContent || x.firstChild?.textContent || "").trim();
function restore(k) {
  const v = $("view");
  for (const [id, val] of k.typed) { const el = v.querySelector("#" + CSS.escape(id)); if (el && el.value !== val) { el.value = val; el.dataset.typed = "1"; } }
  v.querySelectorAll("details > summary").forEach((x) => { if (k.open.includes(foldName(x))) x.parentElement.open = true; });
  if (k.tab) v.querySelector(`[data-batab="${k.tab}"][aria-selected="false"]`)?.click(); // the part of the audit you were reading
  if (k.tab || Math.abs(scrollY - k.y) > 2) scrollTo(0, k.y);
}
/** A redraw nobody asked for (sync, a lookup finishing): waits while you're typing in a field, until you leave it. */
function softRender() {
  const a = document.activeElement;
  if (a?.matches?.("input, textarea, select") && a.closest("#view, .sheetbox")) { S.redrawLater = true; return; }
  render();
}
document.addEventListener("input", (e) => e.target.matches?.("#view input, #view textarea") && (e.target.dataset.typed = "1"));
// A form that was sent starts fresh on the next redraw.
document.addEventListener("submit", (e) => e.target.querySelectorAll?.("[data-typed]").forEach((i) => delete i.dataset.typed), true);
document.addEventListener("focusout", () => setTimeout(() => { if (S.redrawLater && !document.activeElement?.matches?.("input, textarea, select")) render(); }, 50));

// The opening: the launch screen's mark (same size, same place) gives a beat, turns and flies into the header logo
// while the black lifts off the app. Starts only once the app is drawn, so it's always seen.
/** The opening: the mark pulses until the saved data is loaded and drawn (ready), then flies to the header. */
function intro(ready) {
  const box = $("intro");
  const end = () => { box?.remove(); document.body.classList.remove("opening"); };
  if (!box || reduced || !box.animate) return end();
  const mark = box.querySelector(".intromark"), logo = document.querySelector(".brand .logo");
  const a = mark.getBoundingClientRect(), b = logo.getBoundingClientRect();
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2), s = b.width / a.width;
  // Keeps pulsing while a big saved list loads, so the opening never sits still on black; it finishes the pulse it's in.
  const PULSE = 520, pulse = mark.querySelector(".im-core").animate([{ transform: "scale(1)" }, { transform: "scale(1.22)", offset: .45 }, { transform: "scale(1)" }], { duration: PULSE, iterations: Infinity, easing: "ease-in-out" });
  return Promise.resolve(ready).catch(() => {}).then(() => {
    pulse.effect.updateTiming({ iterations: Math.max(1, Math.ceil((pulse.currentTime || 0) / PULSE)) });
    return pulse.finished.catch(() => {});
  }).then(() => {
    const fly = mark.animate([{ transform: "none" }, { transform: `translate(${dx}px, ${dy}px) rotate(90deg) scale(${s})` }],
      { duration: 760, easing: "cubic-bezier(.65, 0, .25, 1)", fill: "forwards" });
    box.querySelector(".introback").animate([{ opacity: 1 }, { opacity: 0 }], { duration: 520, delay: 260, easing: "ease-out", fill: "forwards" });
    setTimeout(() => {
      lastScreen = null; animateScreen();
      $("mode").animate([{ transform: "translateY(110px)" }, { transform: "none" }], { duration: 560, easing: "cubic-bezier(.2, 1.25, .35, 1)" });
    }, 320);
    return fly.finished.then(end, end);
  });
}

let poll;
async function start() {
  clearInterval(poll);
  $("mode").hidden = false; $("quickadd").hidden = false;
  const ready = (async () => { await loadCache(); S.local = !(await cloud.current()); render(); paintStatus(); })();
  // The opening plays while the saved data loads. Fresh data waits until the opening and the screen's entrance are
  // over, so a redraw never lands mid-animation.
  if ($("intro")) await new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(() => { const p = intro(ready); p ? p.then(() => setTimeout(go, 900)) : ready.then(go, go); })));
  else await ready;
  // The app drew: tell the updater this build works (a build that breaks before here is rolled back by itself).
  if (!S.ready) { S.ready = true; liveReady(); }
  updateWidget();
  await pull({ quiet: false });
  // A scan that was cut short goes first; the weekly check comes the next time.
  if (!resumeArea()) { weeklyCheck({ fromReminder: !!S.weeklyTap }); S.weeklyTap = false; }
  S.gscEmail = await gsc.email().catch(() => null);
  refreshAll();
  // While the app is open: every 20 seconds, and whenever it comes back to the front.
  poll = setInterval(() => document.visibilityState === "visible" && pull(), 20000);
}

document.querySelectorAll("#mode button").forEach((b) => (b.onclick = () => { S.tab = b.dataset.tab; S.open = null; S.pairing = false; S.paired = null; notice(""); render(); scrollTo(0, 0); }));
// A light tap on every button press.
document.addEventListener("pointerdown", (e) => e.target.closest?.("button, .btn, a, select") && haptic("tap"), { passive: true });

// ------------------------------------------------------------------ updates: a pop-up when a newer app is published
let BUILD = "?", lastCheck = 0;
fetch("./build.json").then((r) => r.json()).then((j) => (BUILD = j.build || "dev")).catch(() => {});
// Updates only ever come from this app's own GitHub release.
const RELEASE = /^https:\/\/github\.com\/F0rger123\/CLAUDE-SEO-GOD-MODE\/releases\/download\//;
const nextBundle = () => { try { return JSON.parse(localStorage.getItem("sgm.nextBundle")); } catch { return null; } };
async function checkUpdate(asked = false) {
  if (!asked && Date.now() - lastCheck < 3 * 3600e3) return;
  // Not in the middle of something: a job running, or a sheet open. It asks again next time the app comes back.
  const busy = () => !asked && (keptRunning() || S.job || S.scanning || !$("sheet").hidden);
  if (busy()) return;
  lastCheck = Date.now();
  const u = await newerBuild();
  if (u && !RELEASE.test(u.apk)) return;
  if (u?.web && !RELEASE.test(u.web)) u.web = null;
  // Picked "next time": it's already waiting.
  if (u && !asked && nextBundle()?.build === u.build) return;
  if (!u) return asked && toast("You have the newest version");
  // Same native parts: download the new screens and install them inside the app, no reinstall.
  let id = null;
  if (canLiveUpdate && u.web && u.webSha256 && u.native && u.native === u.mineNative) {
    if (asked) toast("Downloading the update…");
    // If it can't install in the app, fall through to offering the full download.
    try { id = await liveDownload(u.web, `${u.version}.${u.build}`, u.webSha256); } catch { id = null; }
  }
  if (busy()) { lastCheck = 0; return; } // something was opened while it downloaded: ask later, don't cover it
  if (id) {
    const sheet = $("sheet"), box = sheet.querySelector(".sheetbox");
    box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Update ready</h2></div>
      <p class="lede">Build ${esc(String(u.build))} is downloaded and installs right here, no download or reinstall.${u.notes ? ` ${esc(u.notes)}` : ""}</p>
      <div class="btns stack"><button id="updnow" class="primary">Restart now</button><button id="updlater">Next time I open the app</button></div>`;
    sheet.onclick = null;
    openSheet({});
    $("updnow").onclick = () => { if (keptRunning()) return notice("A job is still running. Restart once it's done."); liveApply(id, true).catch(fail); };
    $("updlater").onclick = () => { localStorage.setItem("sgm.nextBundle", JSON.stringify({ id, build: u.build })); closeSheet(); toast("It installs next time you open the app"); };
    return;
  }
  if (!asked && localStorage.getItem("sgm.skipBuild") === String(u.build)) return;
  const sheet = $("sheet"), box = sheet.querySelector(".sheetbox");
  box.innerHTML = `<div class="sheethead"><h2 id="sheettitle" class="q">Update available</h2></div>
    <p class="lede">A newer version of SEO God Mode is ready (build ${esc(String(u.build))}, you have ${esc(String(u.mine || "an older one"))}).${u.notes ? ` ${esc(u.notes)}` : ""}</p>
    <p class="unknowns">This one needs a download: open it and tap Install. Your sites stay on the phone. Most updates install right inside the app.</p>
    <div class="btns stack"><button id="updnow" class="primary">Update now</button><button id="updlater">Later</button></div>`;
  sheet.onclick = null;
  openSheet({});
  $("updnow").onclick = () => { closeSheet(); location.href = u.apk; };
  $("updlater").onclick = () => { localStorage.setItem("sgm.skipBuild", String(u.build)); closeSheet(); };
}
$("quickadd").onclick = () => quickAdd();
// The search on the home screen sticks right under the header, however tall that is (a notch, two lines of sync text).
new ResizeObserver(([e]) => document.documentElement.style.setProperty("--headh", `${Math.round(e.target.offsetHeight)}px`)).observe(document.querySelector("header"));
document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") return; if (!keptRunning()) stopAll(); checkUpdate(); if (!$("mode").hidden) { pull().then?.(refreshAll); if (canWidget()) syncWatch(); } });
setInterval(paintStatus, 60000);
// The back swipe goes back inside the app: a sheet closes, a section or site goes back to its list, other tabs to Sites.
onBack(() => {
  if (!$("sheet").hidden) { closeSheet(); return true; }
  if (S.pairing || S.paired) { S.pairing = false; S.paired = null; render(); return true; }
  if (S.open && S.stab && S.stab !== "overview") { S.stab = "overview"; render(); return true; }
  if (S.open) { S.open = null; render(); scrollTo(0, 0); return true; }
  if (S.tab !== "sites") { S.tab = "sites"; render(); scrollTo(0, 0); return true; }
  return false;
});
window.addEventListener("unhandledrejection", (e) => { if (!e.reason?.stopped) { console.error(e.reason); fail(e.reason); } });
// The Stop button on any running job.
document.addEventListener("click", (e) => { if (e.target.closest?.(".stopjob")) stopJob(); });
// A job whose own screen isn't showing (its sheet was closed, or you went to another page) keeps a Stop button in sight.
const paintPill = () => {
  let p = $("jobpill");
  const on = !!(S.job && $("sheet").hidden && ![...document.querySelectorAll(".stopjob")].some((b) => !b.closest("#jobpill") && b.offsetParent));
  if (!p) { if (!on) return; p = document.createElement("div"); p.id = "jobpill"; p.setAttribute("role", "status"); p.innerHTML = `<span class="sweep mini" aria-hidden="true"></span><span class="jp-t"></span><button class="stopjob">Stop</button>`; document.body.append(p); }
  p.hidden = !on;
  if (on) { const t = `${S.job.label} is running`; const el = p.querySelector(".jp-t"); if (el.textContent !== t) el.textContent = t; }
};
setInterval(paintPill, 1000);
// The audit's clock ticks every second, not only when a step changes.
setInterval(() => { const c = $("baclock"); if (c) { const secs = Math.round((Date.now() - +c.dataset.t0) / 1000); c.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")} so far · `; } const t = $("stagetime"); if (t && S.scanning) t.textContent = `${Math.round((Date.now() - S.scanning.t0) / 1000)}s`; }, 1000);
// An update put off until "next time I open the app": this is that time. (The updater's own way also installs when the
// app goes to the background, which would cut off a running scan.)
{
  const next = nextBundle();
  localStorage.removeItem("sgm.nextBundle");
  const mine = next ? await fetch("./build.json", { cache: "no-store" }).then((r) => r.json()).catch(() => null) : null;
  if (mine && next.build > (mine.build || 0)) await Promise.race([liveApply(next.id, true).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
}
onShared((text) => { if (S.ready) handleShared(text); else S.sharedLater = text; });
onWidgetTap((a) => { if (S.ready) widgetAction(a); else S.actionLater = a; });
// A tap that opened the app comes before the saved sites are loaded: it waits for them.
onNotificationTap((extra) => { if (!extra?.weekly) return; if (S.ready) weeklyCheck({ fromReminder: true }); else S.weeklyTap = true; });
start().then(() => { if (S.sharedLater) { handleShared(S.sharedLater); S.sharedLater = null; } if (S.actionLater) { widgetAction(S.actionLater); S.actionLater = null; } });
checkUpdate();
