/**
 * The Prospect tab: Today (who to contact), People (everyone found), Find (searches, by hand or by itself) and You
 * (your name, services, trades and towns). leads.js decides, prospect.js finds; this draws and saves.
 * Saved as leads:all, leads:me and leads:log, so they sync like everything else.
 */
import { blankMe, addFound, dayOf, draft, fitOf, isSkipped, KINDS, logSearch, logTouch, nextSearches, offersFor, PROMPTS, promptFor, reminders, sameLead, searchDue, SERVICES, setStage, STAGES, stepOf, tally, todayList, toCsv, TRADES } from "./leads.js";
import { findProspects, readSite } from "./prospect.js";
import { locateTown, distanceKm } from "./lib/places.js";
import { townsAround } from "./lib/localscan.js";

export function makeLeads(x) {
  const { S, $, esc, hostOf, when, segs, copy, toast, notice, fail } = x;
  const all = () => S.data.get("leads:all")?.list || [], log = () => S.data.get("leads:log") || { searched: {}, last: 0 };
  const me = () => ({ ...blankMe(), ...(S.data.get("leads:me") || {}) });
  const ready = (m = me()) => !!(m.name && m.phone);
  const tel = (n) => String(n || "").replace(/[^\d+]/g, ""), shortTown = (t) => String(t || "").split(",")[0];
  async function save(list) { S.data.set("leads:all", { t: new Date().toISOString(), list }); await x.putData(["leads:all"]); remind(); }
  const change = (id, fn) => save(all().map((l) => (l.id === id ? fn(l) : l)));
  const remind = () => x.followUpReminders(me().remind ? reminders(all()) : []).catch(() => {});
  /** The last search made before the list existed becomes its first entries. */
  function bringOver() { const old = S.data.get("prospects:last"); if (!old?.list?.length || S.data.has("leads:all")) return; const t = Date.parse(old.t) || Date.now();
    save(addFound([], old.list.map((p) => ({ ...p, trade: old.trade, town: old.town, fixes: p.topFix ? [p.topFix] : [] })), { me: me(), mine: x.owned(), now: t }).list); }

  /** The client this one competes with, if any: selling to them could cost you that client. */
  let rivals = null;
  function conflict(l) {
    rivals ||= [...[...S.sites.values()].filter((s) => s.role === "competitor" && S.sites.has(s.competitorOf)).map((s) => ({ origin: s.origin, name: s.name, of: S.sites.get(s.competitorOf).name })),
      ...x.owned().flatMap((s) => x.autoRivals(s.origin).map((r) => ({ origin: r.origin, name: r.name, of: s.name })))];
    return rivals.find((r) => sameLead({ ...r, town: l.town }, l))?.of || null;
  }

  // ---------------------------------------------------------------- drawing
  const TABS = { today: "Today", people: "People", find: "Find", you: "You" };
  const tabNow = () => S.ltab || (all().length ? "today" : "find");
  const dueText = (l) => { const t = dayOf(); return !l.next ? "" : l.next < t ? `Was due ${when(l.next + "T12:00")}` : l.next === t ? "Due today" : `Next: ${when(l.next + "T12:00")}`; };
  function row(l, { stage = false } = {}) {
    const f = fitOf(l, me().offer), o = offersFor(l, me().offer), c = l.stage === "new" && conflict(l), last = l.touches?.at(-1);
    return `<div class="prow lead"><button class="lopen" data-lead="${esc(l.id)}"><span class="phead"><span><b>${esc(l.name)}</b><small>${esc([l.trade, shortTown(l.town), l.rating != null ? `${l.rating}★` : "", l.reviews != null ? `${l.reviews} reviews` : ""].filter(Boolean).join(" · "))}</small></span>
      <span class="lfit" data-fit="${f.label}"><b>${f.score}</b><small>${f.label}</small></span></span>
      <span class="pwhy">${stage ? `<span class="lstage">${STAGES[l.stage]}</span>` : ""}${c ? `<span class="lwarn">Competes with ${esc(c)}</span>` : ""}${last ? `<span>${esc(`${KINDS[last.how] || "Contacted"} ${when(last.t)}`)}</span>` : ""}${l.next ? `<span>${esc(dueText(l))}</span>` : ""}${o.slice(0, last ? 1 : 2).map((y) => `<span>${esc(y.fact)}</span>`).join("")}</span></button>
      <div class="btns"><button class="primary" data-say="${esc(l.id)}">${stepOf(l) && l.stage === "contacted" ? "Follow up" : "Message"}</button>${tel(l.phone) ? `<button data-callit="${esc(l.id)}">Call</button>` : ""}<button data-lead="${esc(l.id)}">Details</button></div></div>`;
  }
  const running = () => (S.prospecting ? x.scanBox("Finding prospects…", "pprog", S.prospecting.text, "Reads Google Maps, then checks the websites. A few minutes for each search; you can leave the app.") : "");
  const setup = () => (ready() ? "" : `<div class="emptybox"><b>Add your name and number once</b><p>Every message, email and call script then comes out ready to send. It stays with your saved data, not in the app itself.</p><div class="btns"><button class="primary" data-go="you">Set it up</button></div></div>`);
  function today() {
    const m = me(), t = todayList(all(), { me: m, conflict }), c = tally(all()), next = nextSearches(m, log().searched, 3);
    const line = [c.contacted ? `${c.week} contacted this week` : "", c.answered ? `${c.answered} of ${c.contacted} answered${c.rate != null ? ` (${c.rate}%)` : ""}` : "", c.won ? `${c.won} won` : ""].filter(Boolean).join(", ");
    const n = t.due.length + t.fresh.length;
    return `<section class="ltop"><h1>${n ? `${n} to contact today` : t.done ? "Done for today" : "Nobody to contact yet"}</h1><p>${esc(line || (n ? "Strongest first. Mark each one sent and the next follow-up is set for you." : "Search for some on the Find tab."))}</p>
      ${m.goal ? `<div class="lgoal" role="img" aria-label="${t.done} of ${m.goal} new people contacted today">${Array.from({ length: Math.min(12, m.goal) }, (_, i) => `<i class="${i < t.done ? "on" : ""}"></i>`).join("")}<span>${t.done} of ${m.goal} new today</span></div>` : ""}</section>
      ${setup()}
      ${t.due.length ? `<h2 class="sec">Follow up <small>${t.due.length}</small></h2><div class="list plist">${t.due.map((l) => row(l, { stage: l.stage !== "contacted" })).join("")}</div>` : ""}
      ${t.fresh.length ? `<h2 class="sec">New <small>${t.waiting} waiting</small></h2><div class="list plist">${t.fresh.map((l) => row(l)).join("")}</div>` : ""}
      <div class="btns stack">${x.canSearch() && next.length ? `<button id="lmore" class="needsweb ${n ? "" : "primary"}">Find more for me</button>` : n ? "" : `<button data-go="find" class="primary">Find prospects</button>`}</div>
      ${x.canSearch() && next.length ? `<p class="unknowns">Next: ${esc(next.map((s) => `${s.trade} in ${shortTown(s.town)}`).join(", "))}.</p>` : ""}`;
  }
  function people() {
    const list = all(), f = S.lfilter || "all", q = (S.lq || "").toLowerCase(), m = me();
    const shown = list.filter((l) => (f === "all" ? l.stage !== "lost" : l.stage === f) && (!q || `${l.name} ${l.town} ${l.trade}`.toLowerCase().includes(q))).map((l) => [fitOf(l, m.offer).score, l]).sort((a, b) => b[0] - a[0]).map((a) => a[1]);
    if (!list.length) return `<div class="emptybox"><b>No one here yet</b><p>Everyone a search finds is kept here, with your notes and follow-up dates.</p><div class="btns"><button class="primary" data-go="find">Find prospects</button></div></div>`;
    return `<input id="lq" class="search big" data-typed placeholder="Search by name, town or trade" autocomplete="off" value="${esc(S.lq || "")}" aria-label="Search prospects">
      <div class="lfilters" role="group" aria-label="Show">${[["all", "All"], ...Object.entries(STAGES)].map(([k, l]) => { const n = k === "all" ? list.filter((y) => y.stage !== "lost").length : list.filter((y) => y.stage === k).length; return n || k === "all" ? `<button data-lf="${k}" aria-pressed="${k === f}">${l} <small>${n}</small></button>` : ""; }).join("")}</div>
      <div class="list plist">${shown.slice(0, S.lmax || 30).map((l) => row(l, { stage: f === "all" && l.stage !== "new" })).join("") || `<p class="unknowns">No one matches.</p>`}</div>
      <div class="btns stack">${shown.length > (S.lmax || 30) ? `<button id="lmax">Show more</button>` : ""}<button id="lcsv">Export to a spreadsheet</button></div>
      <p class="unknowns">The spreadsheet has the same columns as the Outreach page in Agency Zero.</p>`;
  }
  function find() {
    const pre = S.prospectPre || {}, m = me(), next = nextSearches(m, log().searched, 3), past = Object.entries(log().searched || {}).sort((a, b) => b[1].t - a[1].t).slice(0, 5), can = x.canSearch();
    return `<form id="pform" class="ratehero prospecthero"><label for="ptrade">Find businesses to help</label>
      <small>Everyone worth a call is added to your list, with what to offer them.</small>
      <input id="ptrade" class="search big" data-typed list="ptrades" placeholder="Trade, like roofer" autocomplete="off" value="${esc(pre.trade ?? "")}" aria-label="Trade"><datalist id="ptrades">${TRADES.map((t) => `<option value="${t}">`).join("")}</datalist>
      <div class="row"><input id="ptown" class="search big" data-typed placeholder="Town, like York, PA" autocomplete="off" value="${esc(pre.town ?? m.home ?? "")}" aria-label="Town"><button class="primary needsweb"${can ? "" : " disabled"}>Find</button></div></form>
    ${can ? "" : `<p class="unknowns">Prospecting needs the Android app: it searches Google Maps on the phone.</p>`}
    <h2 class="sec">Let it search for you</h2>
    ${m.trades.length && m.towns.length ? `<div class="prow"><b>${m.trades.length} trades in ${m.towns.length} towns</b><small>${next.length ? `Next: ${esc(next.map((s) => `${s.trade} in ${shortTown(s.town)}`).join(", "))}` : "Every one was searched in the last month."}</small>
      <div class="field"><label for="lauto">Search by itself</label><select id="lauto" class="search">${[["off", "Only when I ask"], ["day", "Once a day, when I open the app"], ["week", "Once a week, when I open the app"]].map(([k, l]) => `<option value="${k}"${k === m.auto ? " selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="btns"><button id="lmore" class="primary needsweb"${can && next.length ? "" : " disabled"}>Search the next ${next.length || ""}</button><button data-go="you">Change</button></div></div>`
      : `<div class="emptybox"><b>Pick your trades and your area once</b><p>It then works through every trade in every town, and only tells you about new ones.</p><div class="btns"><button class="primary" data-go="you">Pick them</button></div></div>`}
    ${past.length ? `<h2 class="sec">Last searches</h2><div class="list lpast">${past.map(([k, v]) => { const [a, b] = k.split("|"); return `<div><span>${esc(a[0].toUpperCase() + a.slice(1))} in ${esc(b.replace(/(^|[\s-])\w/g, (c) => c.toUpperCase()).replace(/, (\w\w)$/, (c) => c.toUpperCase()))}</span><small>${v.added || 0} new of ${v.found || 0}, ${when(v.t)}</small></div>`; }).join("")}</div>` : ""}
    <details class="fold"><summary><b>Add someone yourself</b></summary><form id="lhand"><div class="field"><label for="lhn">Business name</label><input id="lhn" class="search" autocomplete="off"></div><div class="field"><label for="lhp">Phone</label><input id="lhp" class="search" type="tel" autocomplete="off"></div>
      <div class="field"><label for="lhw">Website (optional)</label><input id="lhw" class="search" inputmode="url" autocapitalize="off" autocomplete="off"></div><div class="field"><label for="lht">Town</label><input id="lht" class="search" autocomplete="off" value="${esc(m.home)}"></div><div class="btns"><button class="primary">Add</button></div></form></details>
    <p class="unknowns">“No website” means its Google page was opened and shows none. Your clients and their competitors aren't suggested.</p>`;
  }
  function you() {
    const m = me(), f = (id, label, v, extra = "") => `<div class="field"><label for="l${id}">${label}</label><input id="l${id}" class="search" data-typed value="${esc(v)}" autocomplete="off" ${extra}></div>`;
    return `<form id="lme"><h2 class="sec">On your messages</h2>${f("name", "Your name", m.name)}${f("business", "Your business", m.business, 'placeholder="Agency Zero"')}${f("phone", "Phone", m.phone, 'type="tel"')}${f("email", "Email", m.email, 'type="email"')}${f("site", "Website", m.site, 'inputmode="url" autocapitalize="off"')}
      ${f("address", "Mailing address for emails", m.address)}<p class="unknowns">US law asks for a mailing address in sales emails. A PO box is fine.</p>
      <h2 class="sec">What you sell</h2><div class="lpick">${Object.entries(SERVICES).map(([k, l]) => `<label><input type="checkbox" name="offer" value="${k}"${m.offer.includes(k) ? " checked" : ""}><span>${l}</span></label>`).join("")}</div>
      <h2 class="sec">Who to look for</h2><div class="lpick">${[...new Set([...TRADES, ...m.trades])].map((t) => `<label><input type="checkbox" name="trade" value="${esc(t)}"${m.trades.includes(t) ? " checked" : ""}><span>${esc(t)}</span></label>`).join("")}</div>
      ${f("trades", "Other trades, with commas", "")}${f("home", "Around this town", m.home, 'placeholder="York, PA"')}
      <div class="field"><label for="lmiles">How far</label><select id="lmiles" class="search">${[5, 10, 15, 25, 40].map((n) => `<option value="${n}"${n === m.miles ? " selected" : ""}>${n} miles</option>`).join("")}</select></div>
      ${m.towns.length ? `<p class="unknowns">Searches: ${esc(m.towns.map(shortTown).join(", "))}.</p>` : ""}
      ${f("skip", "Never suggest these, with commas", m.skip.join(", "), 'placeholder="Partners, friends, old clients"')}
      <h2 class="sec">Every day</h2>${f("goal", "New people to contact each day", m.goal, 'type="number" min="1" max="50" inputmode="numeric"')}
      <label class="switchrow"><input type="checkbox" id="lremind"${m.remind ? " checked" : ""}><span><b>Remind me to follow up</b><small>A notification at 9 in the morning on days someone is due.</small></span></label>
      <div class="btns stack"><button class="primary">Save</button></div></form>`;
  }

  function render() {
    bringOver(); rivals = null;
    const tab = tabNow();
    $("view").innerHTML = `${segs("data-ltab", TABS, tab)}${running()}${{ today, people, find, you }[tab]()}`;
    const on = (sel, fn) => $("view").querySelectorAll(sel).forEach((b) => (b.onclick = () => fn(b)));
    const go = (t) => { S.ltab = t; x.render(); scrollTo(0, 0); };
    on("[data-ltab]", (b) => go(b.dataset.ltab)); on("[data-go]", (b) => go(b.dataset.go));
    on("[data-lead]", (b) => details(b.dataset.lead)); on("[data-say]", (b) => say(b.dataset.say)); on("[data-callit]", (b) => say(b.dataset.callit, "call"));
    on("[data-lf]", (b) => { S.lfilter = b.dataset.lf; S.lmax = 0; x.render(); });
    if ($("lmore")) $("lmore").onclick = () => auto({ asked: true });
    if ($("lmax")) $("lmax").onclick = () => { S.lmax = (S.lmax || 30) + 30; x.render(); };
    if ($("lcsv")) $("lcsv").onclick = x.once($("lcsv"), exportCsv);
    if ($("lq")) $("lq").oninput = () => { S.lq = $("lq").value; const at = $("lq").selectionStart; render(); x.paintBusy(); $("lq").focus({ preventScroll: true }); $("lq").setSelectionRange(at, at); };
    if ($("lauto")) $("lauto").onchange = async () => { const v = $("lauto").value; await putMe({ ...me(), auto: v }); toast(v === "off" ? "It only searches when you ask" : "It searches by itself from now on"); x.render(); };
    if ($("pform")) $("pform").onsubmit = (e) => { e.preventDefault(); const trade = $("ptrade").value.trim(), town = $("ptown").value.trim(); if (!trade || !town) return notice("Type a trade (like roofer) and a town (like York, PA)."); S.prospectPre = { trade, town }; search([{ trade, town }]); };
    if ($("lhand")) $("lhand").onsubmit = (e) => { e.preventDefault(); byHand(); };
    if ($("lme")) $("lme").onsubmit = (e) => { e.preventDefault(); x.once($("lme").querySelector(".primary"), saveYou)(); };
  }
  const putMe = async (m) => { S.data.set("leads:me", m); await x.putData(["leads:me"]); remind(); };
  async function saveYou() {
    const v = (id) => $("l" + id).value.trim(), words = (s) => s.split(",").map((w) => w.trim()).filter(Boolean), picked = (n) => [...$("lme").querySelectorAll(`[name="${n}"]:checked`)].map((i) => i.value), old = me();
    const m = { ...old, name: v("name"), business: v("business"), phone: v("phone"), email: v("email"), site: v("site"), address: v("address"), offer: picked("offer"), trades: [...new Set([...picked("trade"), ...words(v("trades")).map((t) => t[0].toUpperCase() + t.slice(1))])],
      home: v("home"), miles: +$("lmiles").value, skip: words(v("skip")), goal: Math.min(50, Math.max(1, Math.round(+v("goal")) || 5)), remind: $("lremind").checked };
    if (!m.offer.length) return notice("Pick at least one thing you sell.");
    if (m.home && (m.home !== old.home || m.miles !== old.miles || !old.towns.length)) {
      const at = await locateTown(m.home).catch(() => null);
      if (!at) return notice(`Couldn't find ${esc(m.home)} on the map. Write it like York, PA.`);
      m.home = at.label; const km = m.miles * 1.609, near = await townsAround(at, km).catch(() => []);
      m.towns = [at.label, ...near.filter((t) => t.state && distanceKm(at, t) <= km && `${t.name}, ${t.state}` !== at.label).slice(0, 11).map((t) => `${t.name}, ${t.state}`)];
    } else if (!m.home) m.towns = [];
    if (m.remind && !old.remind && !(await x.canRemind())) { m.remind = false; notice("Notifications are off for this app. Turn them on in Android's settings, then try again."); }
    await putMe(m); toast("Saved"); S.ltab = all().length ? "today" : "find"; x.render(); scrollTo(0, 0);
  }
  async function byHand() {
    const name = $("lhn").value.trim(), town = $("lht").value.trim(), web = $("lhw").value.trim(); let origin = null;
    if (!name) return notice("Add the business name.");
    if (web) try { origin = new URL(/^https?:/i.test(web) ? web : "https://" + web).origin; } catch { return notice("That website address doesn't look right."); }
    await keep({ name, town, phone: $("lhp").value.trim() || null, origin, trade: "" });
  }
  /** Put one business on the list (typed in, or shared from Google Maps) and open it. */
  async function keep(p) {
    const had = all().find((l) => sameLead(l, p)); if (had) { toast("Already on your list"); return details(had.id); }
    const id = (p.origin ? hostOf(p.origin) : p.name.toLowerCase().replace(/[^a-z0-9]/g, "")) + "|" + Date.now().toString(36);
    await save([...all(), { ...p, id, stage: "new", addedAt: Date.now(), seenAt: Date.now(), touches: [], next: null, note: "" }]);
    toast("Added to your prospects"); S.tab = "prospect"; S.open = null; S.ltab = "people"; S.lfilter = "all"; x.render(); details(id);
  }
  async function exportCsv() {
    const how = await x.shareImage("data:text/csv;base64," + btoa(String.fromCharCode(...new TextEncoder().encode("\ufeff" + toCsv(all(), me())))), `prospects-${dayOf()}.csv`, "Prospects").catch(fail);
    if (how === "downloaded") toast("Saved the spreadsheet");
  }

  // ---------------------------------------------------------------- one person
  const sheet = (html) => { const el = $("sheet"); el.onclick = (e) => { if (e.target === el) x.closeSheet(); }; el.querySelector(".sheetbox").innerHTML = html; x.openSheet({}); el.querySelector(".sheetbox").scrollTop = 0; $("lclose").onclick = x.closeSheet; return el.querySelector(".sheetbox"); };
  function details(id) {
    const l = all().find((y) => y.id === id); if (!l) return;
    const m = me(), f = fitOf(l, m.offer), o = offersFor(l, m.offer), c = conflict(l), links = [l.origin, ...(l.site?.socials || [])].filter((u) => /^https?:/.test(u || "")), mail = l.site?.emails?.[0];
    const box = sheet(`<div class="sheethead"><h2 id="sheettitle" class="q">${esc(l.name)}</h2><button id="lclose" class="linkish">Close</button></div>
      <p class="lede">${esc([l.category || l.trade, l.town, l.rating != null ? `${l.rating}★` : "", l.reviews != null ? `${l.reviews} reviews` : ""].filter(Boolean).join(" · "))}</p>
      ${c ? `<p class="lwarnbox">Competes with your client ${esc(c)}. Think twice before you offer them the same thing.</p>` : ""}
      <div class="btns"><button class="primary" id="lsay">${stepOf(l) ? "Follow up" : "Message"}</button>${tel(l.phone) ? `<button id="lcall">Call ${esc(l.phone)}</button>` : ""}<a class="btn" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(`${l.name} ${l.address || l.town || ""}`)}" target="_blank" rel="noopener">Maps</a>${links.map((u) => `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">${esc(u === l.origin ? "Website" : hostOf(u).split(".")[0].replace(/^./, (k) => k.toUpperCase()))}</a>`).join("")}</div>
      ${mail ? `<p class="unknowns">Email on their website: ${esc(mail)}</p>` : ""}
      <h3 class="lh">What to offer</h3>${o.length ? `<ul class="loffers">${o.map((y) => `<li><b>${SERVICES[y.k]}</b><span>${esc(y.fact)}</span></li>`).join("")}</ul>` : `<p class="unknowns">Nothing measured yet.</p>`}
      <p class="unknowns">${f.label} fit, ${f.score} of 100. ${esc(f.why)}.</p>
      ${l.origin && x.canSearch() && !l.site?.read ? `<div class="btns"><button id="lcheck">Check their website now</button></div>` : ""}
      <h3 class="lh">Where it stands</h3><div class="field"><label for="lstage">Stage</label><select id="lstage" class="search">${Object.entries(STAGES).map(([k, t]) => `<option value="${k}"${k === l.stage ? " selected" : ""}>${t}</option>`).join("")}</select></div>
      <div class="field"><label for="lnext">Next follow-up</label><input id="lnext" type="date" class="search" value="${esc(l.next || "")}"></div>
      <div class="field"><label for="lnote">Notes</label><textarea id="lnote" class="search" rows="3">${esc(l.note || "")}</textarea></div>
      ${l.touches?.length ? `<ul class="lhist">${[...l.touches].reverse().map((t) => `<li>${esc(KINDS[t.how] || t.how)}<small>${when(t.t)}</small></li>`).join("")}</ul>` : ""}
      <h3 class="lh">Win them over</h3><div class="tiles">${l.scores ? `<button class="tile" id="lreport"><b>Report picture</b><small>Their scores and biggest gaps, to send with your message</small></button>` : ""}${Object.entries(PROMPTS).map(([k, [t, d]]) => `<button class="tile" data-lp="${k}"><b>${t}</b><small>${d}</small></button>`).join("")}</div>
      <p class="unknowns">The last three copy a prompt to paste into an AI chat.</p>
      <div class="btns stack">${l.origin && !S.sites.has(l.origin) && l.stage === "won" ? `<button id="lclient" class="primary">Add to your clients</button>` : ""}<button id="lskip">Don't suggest again</button></div>`);
    const edit = async (fn, msg) => { await change(id, fn); if (msg) toast(msg); x.render(); };
    $("lsay").onclick = () => say(id); if ($("lcall")) $("lcall").onclick = () => say(id, "call");
    $("lstage").onchange = async () => { const v = $("lstage").value; const note = $("lnote").value.trim().slice(0, 2000); await edit((y) => ({ ...setStage(y, v), note }), v === "won" ? "Nice. They're a client now" : "Saved"); details(id); };
    $("lnext").onchange = () => edit((y) => ({ ...y, next: $("lnext").value || null }), "Saved");
    $("lnote").onchange = () => edit((y) => ({ ...y, note: $("lnote").value.trim().slice(0, 2000) }), "Saved");
    box.querySelectorAll("[data-lp]").forEach((b) => (b.onclick = () => copy(promptFor(all().find((y) => y.id === id) || l, m, b.dataset.lp), `${PROMPTS[b.dataset.lp][0]} prompt copied`)));
    if ($("lreport")) $("lreport").onclick = () => x.reportSheet({ name: l.name, origin: l.origin, scan: { results: (l.fixes || []).map((name) => ({ name, ratio: 0, gain: 0 })) }, points: [{ t: new Date(l.ratedAt || l.seenAt).toISOString(), ...l.scores, failing: l.failing ?? (l.fixes || []).length }] });
    if ($("lcheck")) $("lcheck").onclick = x.once($("lcheck"), async () => { $("lcheck").textContent = "Checking…"; const got = await look(l); await change(id, (y) => ({ ...y, ...got })); x.render(); if (!$("sheet").hidden) details(id); if (!got.scores && !got.site) toast("Their website couldn't be read"); });
    if ($("lclient")) $("lclient").onclick = () => { x.closeSheet(); x.quickAdd({ role: "client", url: l.origin }); };
    $("lskip").onclick = async () => { await putMe({ ...me(), skip: [...new Set([...me().skip, l.origin ? hostOf(l.origin) : l.name])] }); await save(all().filter((y) => y.id !== id)); x.closeSheet(); toast(`${l.name} won't come up again`); x.render(); };
  }
  /** Rate and read one website, for someone added by hand. */
  async function look(l) {
    const [s, site] = await Promise.all([x.rateSite(l.origin + "/", { maxPages: 10 }).catch(() => null), readSite(l.origin).catch(() => null)]), bad = (s?.checks || []).filter((c) => c.ratio != null && c.ratio < 0.999 && c.cat !== "info").sort((a, b) => (b.gain || 0) - (a.gain || 0));
    return { ...(s?.scores?.overall != null ? { scores: { overall: s.scores.overall, seo: s.scores.seo, aeo: s.scores.aeo, geo: s.scores.geo }, fixes: bad.slice(0, 4).map((c) => c.name), failing: bad.length, ratedAt: Date.now() } : {}), ...(site ? { site } : {}) };
  }
  /** The draft, to change and send from the phone's own apps. "I sent it" writes it down and sets the next follow-up. */
  function say(id, kind = null) {
    const l = all().find((y) => y.id === id); if (!l) return;
    const m = me(), mail = l.site?.emails?.[0]; kind ||= l.touches?.at(-1)?.how || (tel(l.phone) ? "text" : mail ? "email" : "dm");
    const d = draft(l, m, kind), script = kind === "call" || kind === "voicemail", n = stepOf(l);
    const box = sheet(`<div class="sheethead"><h2 id="sheettitle" class="q">${n && !script ? (n >= 3 ? "Last message" : `Follow-up ${n}`) : script ? "Call" : "First message"}: ${esc(l.name)}</h2><button id="lclose" class="linkish">Close</button></div>
      ${segs("data-kind", KINDS, kind)}${ready(m) ? "" : `<p class="unknowns">Your name and number are blank. Add them on the You tab.</p>`}
      ${d.subject ? `<div class="field"><label for="lsub">Subject</label><input id="lsub" class="search" value="${esc(d.subject)}"></div>` : ""}
      <div class="field"><label for="lbody">${script ? "What to say" : "Message"}</label><textarea id="lbody" class="search ldraft" rows="${script ? 14 : kind === "email" ? 13 : 7}">${esc(d.body)}</textarea></div>
      <div class="btns stack">${script && tel(l.phone) ? `<a class="btn primary" href="tel:${esc(tel(l.phone))}">Call ${esc(l.phone)}</a>` : kind === "text" && tel(l.phone) ? `<button id="lgo" class="primary">Open in Messages</button>` : kind === "email" && mail ? `<button id="lgo" class="primary">Open in email</button>` : ""}
      <button id="lcopy"${(script || kind === "text") && tel(l.phone) || kind === "email" && mail ? "" : ' class="primary"'}>Copy</button><button id="lsent">${script ? "I called" : "I sent it"}</button></div>
      <p class="unknowns">${kind === "email" && !mail ? "No email was found on their website. " : ""}Nothing is sent until you send it yourself. ${script ? "“I called”" : "“I sent it”"} sets the next follow-up.</p>`);
    box.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => say(id, b.dataset.kind)));
    const body = () => $("lbody").value;
    $("lcopy").onclick = () => copy($("lsub") ? `${$("lsub").value}\n\n${body()}` : body(), "Copied");
    if ($("lgo")) $("lgo").onclick = () => { location.href = kind === "text" ? `sms:${tel(l.phone)}?body=${encodeURIComponent(body())}` : `mailto:${mail}?subject=${encodeURIComponent($("lsub").value)}&body=${encodeURIComponent(body())}`; };
    $("lsent").onclick = async () => { await change(id, (y) => logTouch(y, kind)); x.closeSheet(); const y = all().find((z) => z.id === id); toast(`Written down. Next: ${when(y.next + "T12:00")}`); x.render(); };
  }

  // ---------------------------------------------------------------- searching
  /** Run searches one after another; what each one finds is saved before the next starts. quiet: started by itself. */
  async function search(list, { quiet = false } = {}) {
    if (S.job || S.prospecting) { if (!quiet) notice(`${esc(S.job?.label || "A search")} is still running. Wait for it to finish, or press Stop.`); return; }
    S.prospecting = { text: "Starting…" }; x.render();
    let pre = ""; const progress = (t) => { if (!t || !S.prospecting) return; S.prospecting.text = pre + t; x.jobNotice({ text: pre + t }); const el = $("pprog"); if (el) el.textContent = pre + t; };
    const added = []; let found = 0, ran = 0;
    await x.keepRunning("Finding prospects", "Keeps going in the background. This goes away when it's done.");
    try {
      await x.withBrowser("Finding prospects", async (job) => {
        for (const [i, { trade, town }] of list.entries()) {
          if (!job.alive()) break;
          pre = list.length > 1 ? `${i + 1} of ${list.length}: ` : ""; if (i) await x.nap(3000);
          const r = await x.stoppable(findProspects({ trade, town, alive: job.alive, onProgress: progress, known: (p) => all().find((l) => sameLead(l, p)), skip: (p) => isSkipped(p, me().skip) || x.owned().some((s) => sameLead({ ...s, town }, p)),
            searchMaps: job.guard((q, { list: many }) => x.searchMaps(q, x.readGoogle, progress, null, { list: many, quick: quiet })), rate: job.guard((o) => x.rateSite(o + "/", { maxPages: 10 })), read: job.guard((o) => readSite(o)) }), job);
          const got = addFound(all(), r.list, { me: me(), mine: x.owned() }); added.push(...got.added); found += r.list.length; ran++;
          const g = log(); S.data.set("leads:log", { ...g, searched: logSearch(g.searched || {}, { trade, town }, { found: r.list.length, added: got.added.length }) }); await x.putData(["leads:log"]); await save(got.list);
        }
      });
      if (ran) { const text = added.length ? `${added.length} new prospect${added.length === 1 ? "" : "s"}` : found ? "No new prospects this time" : "Google Maps showed no businesses for that";
        if (document.hidden && added.length) x.notify(text, `Best one: ${all().filter((l) => added.includes(l.id)).sort((a, b) => fitOf(b, me().offer).score - fitOf(a, me().offer).score)[0].name}.`, 7004); else toast(text);
        if (added.length && !quiet) { S.ltab = "today"; } }
    } catch (e) { if (!quiet || e.stopped) fail(e); }
    finally { S.prospecting = null; x.stopKeepRunning(); x.redraw(); }
  }
  /** The next few trades and towns. Not asked for: only when it's due, the app is open and nothing else runs. */
  async function auto({ asked = false } = {}) {
    const m = me(), g = log();
    if (!asked && (!x.canSearch() || document.hidden || navigator.onLine === false || S.job || S.weekly || S.scanning || S.auditing || S.setup || !searchDue(m, g.last))) return;
    const next = nextSearches(m, g.searched, 3); if (!next.length) { if (asked) notice("Every trade and town was searched in the last month. Add more on the You tab."); return; }
    S.data.set("leads:log", { ...g, last: Date.now() }); await x.putData(["leads:log"]); await search(next, { quiet: !asked });
  }
  /** The line on the home screen, once there's someone to contact. */
  function homeCard() {
    if (!all().length) return ""; rivals = null; const t = todayList(all(), { me: me(), conflict }); if (!t.due.length && !t.fresh.length) return "";
    return `<button class="lhome" id="leadcard"><span><b>${t.due.length + t.fresh.length} prospects to contact today</b><small>${[t.due.length ? `${t.due.length} to follow up` : "", t.fresh.length ? `${t.fresh.length} new` : ""].filter(Boolean).join(", ")}</small></span><span aria-hidden="true">›</span></button>`;
  }
  const openToday = () => { S.tab = "prospect"; S.open = null; S.ltab = "today"; x.render(); scrollTo(0, 0); };
  return { render, auto, keep, homeCard, openToday, draftFor: (p) => draft(p, me(), "text", 0).body };
}
