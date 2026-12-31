/**
 * Settings, the Google overlay switch, and the daily check (new version, tracked sites due a rescan).
 * Shared by the background worker (alarms) and the side panel (buttons), so a button never depends on
 * the worker being awake or on the same version as the panel.
 */
import { readUpdates } from "./gupdates.js";
import { makeGsc } from "./gsc.js";
import { askAbout, bigRivals } from "./bigrivals.js";
import { keepSaid, logMoves, lookAtRivals, rivalsDue, rivalsOf } from "./rivals.js";
import { competitorsOf, isOwned, positionHistory, scoreHistory, trackedSites } from "./track.js";
import { history } from "./proof.js";
import { movesFor, freshMoves, newsLine, scanMark, visibleMoves } from "./moves.js";
import { watchNews, watchSite } from "./watch.js";
import { checkUpdate } from "./update.js";

const OVERLAY_ID = "sgm-google";
const DAY = 864e5;
export const SETTINGS_DEFAULT = { overlay: false, hover: true, autoPositions: true, notify: true, watch: true, rescanDays: 7 };
export const getSettings = async () => ({ ...SETTINGS_DEFAULT, ...((await chrome.storage.local.get("settings")).settings || {}) });
export async function saveSettings(patch) { await chrome.storage.local.set({ settings: { ...(await getSettings()), ...patch } }); }

/** Register or remove the Google results overlay. Needs host access to google.com (asked for in the panel). */
export async function syncOverlay(on) {
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [OVERLAY_ID] }).catch(() => []);
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [OVERLAY_ID] });
  if (on && (await chrome.permissions.contains({ origins: ["https://www.google.com/*"] }))) {
    await chrome.scripting.registerContentScripts([{ id: OVERLAY_ID, matches: ["https://www.google.com/search*"], js: ["content/google.js"], runAt: "document_idle", persistAcrossSessions: true }]);
    return true;
  }
  return false;
}
export const overlayRegistered = async () => (await chrome.scripting.getRegisteredContentScripts({ ids: [OVERLAY_ID] }).catch(() => [])).length > 0;

/**
 * The version on disk, when it's newer than the code Chrome is running (files replaced by an update, extension not
 * reloaded yet). Chrome keeps running the old code until a reload, so callers reload or offer a button.
 */
export async function staleCode() {
  try {
    const disk = await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();
    return disk.version && disk.version !== chrome.runtime.getManifest().version ? disk.version : null;
  } catch { return null; }
}

/** Tracked sites not scanned within the reminder window. */
export async function dueSites(days) {
  const due = [];
  for (const site of await trackedSites()) {
    const h = await scoreHistory(site.origin);
    const last = h[h.length - 1];
    if (!last || Date.now() - new Date(last.t) > days * DAY) due.push(site.name);
  }
  return due;
}

/** Next moves (lib/moves.js) for one tracked business, from what's saved here (its phone data included, when synced). */
export async function siteMoves(site, { hidden = null } = {}) {
  const o = site.origin, d = await chrome.storage.local.get(["area:" + o, "binfo:" + o, "ai:" + o, "gsc:" + o, "rivals:" + o, "baudit:" + o, "best:" + o, "watchState", "movesHidden", "googleUpdates"]);
  const [scan, before] = (await history(o + "/", "site")).list, all = await trackedSites(), tracked = competitorsOf(o, all);
  const suggest = askAbout(bigRivals({ origin: o, area: d["area:" + o], audit: d["baudit:" + o], tracked, not: d["rivals:" + o]?.not || [], own: all.filter((x) => isOwned(x) && x.origin !== o).flatMap((x) => [x.origin, x.name]) }), tracked);
  return visibleMoves(movesFor({ site, scan: scan ? { ...scan, was: scan.was || scanMark(before) } : null, trend: await scoreHistory(o), area: d["area:" + o] || null,
    kwpos: await positionHistory(o), ai: d["ai:" + o] || null, biz: d["binfo:" + o] || {}, watch: d.watchState?.[o] || null, gsc: d["gsc:" + o] || null, rivals: d["rivals:" + o] || null, updates: d.googleUpdates || null, suggest, best: d["best:" + o] || null }), hidden || d.movesHidden || {});
}

/** Everything measured about a site, for its prompts (lib/growth.js). */
export async function promptData(o, { scan = null, name = "" } = {}) {
  const d = await chrome.storage.local.get(["area:", "binfo:", "ai:", "gsc:", "rivals:", "baudit:", "best:", "kwreport:"].map((k) => k + o)), all = await trackedSites(), t = all.find((x) => x.origin === o);
  const newest = scan?.mode === "site" ? scan : (await history(o + "/", "site")).list[0] || scan;
  return { biz: { ...(d["binfo:" + o] || {}), name: t?.name || name || new URL(o).hostname, origin: o }, scan: newest || null, audit: d["baudit:" + o] || null, area: d["area:" + o] || null, best: d["best:" + o] || null,
    report: d["kwreport:" + o] || null, gsc: d["gsc:" + o] || null, ai: d["ai:" + o] || null,
    rivals: t && isOwned(t) ? bigRivals({ origin: o, area: d["area:" + o], audit: d["baudit:" + o], tracked: competitorsOf(o, all), not: d["rivals:" + o]?.not || [], own: all.filter((x) => isOwned(x) && x.origin !== o).flatMap((x) => [x.origin, x.name]) }) : [] };
}

/** Search Console (lib/gsc.js). The key stays in this browser: it isn't synced or exported. */
export const gsc = makeGsc({ load: async () => (await chrome.storage.local.get("gscKey")).gscKey || null, save: (k) => (k ? chrome.storage.local.set({ gscKey: k }) : chrome.storage.local.remove(["gscKey", "gscState"])) });
/** Read the numbers of your businesses and clients: once a day, or now (force). Returns { read, missing: { origin: why } }. */
export async function refreshGsc({ force = false, only = null } = {}) {
  if (!(await gsc.email())) return null;
  const sites = (await trackedSites()).filter((s) => isOwned(s) && (!only || s.origin === only)), missing = { ...((await chrome.storage.local.get("gscState")).gscState?.missing || {}) };
  let read = 0, error = null;
  try {
    const list = await gsc.sites();
    for (const s of sites) {
      const k = "gsc:" + s.origin, was = (await chrome.storage.local.get(k))[k] || null;
      if (!force && was && Date.now() - Date.parse(was.t) < 20 * 3600e3) continue;
      try { const g = await gsc.read(s.origin, { was, list }); if ((await trackedSites()).some((x) => x.origin === s.origin)) await chrome.storage.local.set({ [k]: g }); delete missing[s.origin]; read++; }
      catch (e) { missing[s.origin] = String(e.message || e); }
    }
  } catch (e) { error = String(e.message || e); }
  await chrome.storage.local.set({ gscState: { at: Date.now(), error, missing } });
  return { read, missing, error };
}
/** Look at each business's competitors every 3 days (the ones Chrome may read). */
export async function refreshRivals() {
  const list = await trackedSites();
  for (const s of list.filter(isOwned)) {
    const k = "rivals:" + s.origin, d = await chrome.storage.local.get([k, "area:" + s.origin, "baudit:" + s.origin]);
    const watched = rivalsOf(s.origin, competitorsOf(s.origin, list), d["area:" + s.origin], d["baudit:" + s.origin]), may = [];
    for (const r of rivalsDue(watched, d[k])) if (await chrome.permissions.contains({ origins: [r.origin + "/*"] })) may.push(r);
    const got = may.length ? await lookAtRivals(may, d[k], { watched }) : null;
    if (got) await chrome.storage.local.set({ [k]: { ...got, ...keepSaid((await chrome.storage.local.get(k))[k]) } });
  }
}
/** Write down what happened to each business, for the monthly report. */
export async function keepLog() {
  for (const s of (await trackedSites()).filter(isOwned)) {
    const k = "log:" + s.origin, log = logMoves((await chrome.storage.local.get(k))[k], await siteMoves(s, { hidden: {} }));
    if (log) await chrome.storage.local.set({ [k]: log });
  }
}
/** Google's ranking updates (lib/gupdates.js), for the moves list. */
async function refreshUpdates() { const { googleUpdates = null } = await chrome.storage.local.get("googleUpdates"), u = await readUpdates(googleUpdates); if (u && u !== googleUpdates) await chrome.storage.local.set({ googleUpdates: u }); }
/** The daily round, before the reminders: Search Console, competitors, the log. One failing doesn't stop the others. */
export async function refreshAll() { for (const f of [refreshUpdates, refreshGsc, refreshRivals, keepLog]) await f().catch(() => {}); }
const canNotify = async (s) => s.notify && chrome.notifications && (await chrome.permissions.contains({ permissions: ["notifications"] }));

/**
 * Site watch: every few hours, look at the homepage of each business and client the extension may read. A notification
 * says when one goes down or hides from Google, and when it's back; Track shows it as the first next move.
 */
export async function runWatch() {
  const s = await getSettings();
  if (!s.watch) { await chrome.storage.local.remove("watchState"); return []; }
  const { watchState = {} } = await chrome.storage.local.get("watchState"), found = {}, sites = [];
  for (const x of (await trackedSites()).filter(isOwned)) if (await chrome.permissions.contains({ origins: [x.origin + "/*"] })) sites.push(x);
  // Asking Chrome something now and then keeps this worker running until the last slow site has answered.
  const awake = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 10000);
  await Promise.all(sites.map(async (x) => { found[x.origin] = await watchSite(x.origin); })).finally(() => clearInterval(awake));
  const { state, news } = watchNews(sites, found, watchState);
  await chrome.storage.local.set({ watchState: state });
  if (await canNotify(s)) for (const n of news) chrome.notifications.create("sgm-watch:" + n.origin, { type: "basic", iconUrl: "icons/icon128.png", title: n.title, message: n.text, priority: 2 });
  return news;
}

/** Check GitHub and the tracked sites; set the toolbar badge; notify (if allowed). force skips the one-day cache. */
export async function runDaily(force = false) {
  const s = await getSettings();
  const u = await checkUpdate(force).catch((e) => ({ error: String(e.message || e) }));
  const due = await dueSites(s.rescanDays);
  const update = !!(u?.available && u.installType !== "normal");
  await chrome.action.setBadgeBackgroundColor({ color: "#000000" }).catch(() => {});
  await chrome.action.setBadgeText({ text: update ? "NEW" : due.length ? String(due.length) : "" }).catch(() => {});
  await chrome.action.setTitle({ title: update ? `SEO God Mode: version ${u.latest} is out` : due.length ? `SEO God Mode: ${due.length} site(s) due a rescan` : "SEO God Mode" }).catch(() => {});
  const { notified = {} } = await chrome.storage.local.get("notified");
  const can = await canNotify(s);
  if (can && update && notified.version !== u.latest) {
    chrome.notifications.create("sgm-update", { type: "basic", iconUrl: "icons/icon128.png", title: `SEO God Mode ${u.latest} is out`, message: "Open the extension's Settings to update. Your history is kept." });
    notified.version = u.latest;
  }
  const today = new Date().toISOString().slice(0, 10);
  if (can && due.length && notified.rescan !== today && (!notified.rescanAt || Date.now() - notified.rescanAt > s.rescanDays * DAY)) {
    chrome.notifications.create("sgm-rescan", { type: "basic", iconUrl: "icons/icon128.png", title: `${due.length} tracked site${due.length === 1 ? "" : "s"} due a rescan`,
      message: `${due.slice(0, 3).join(", ")}${due.length > 3 ? "…" : ""}. Open Track and press Rescan all.` });
    notified.rescan = today; notified.rescanAt = Date.now();
  }
  // What got worse since the last scans (a town lost, a keyword down, a check that broke): each thing is said once.
  const alerts = (await Promise.all((await trackedSites()).filter(isOwned).map((x) => siteMoves(x)))).flat().filter((m) => (["alert", "rival"].includes(m.kind) && !m.id.includes("|watch:")) || m.id.includes("|month:"));
  const news = freshMoves(alerts, notified.told || notified.moves), fresh = news.fresh, line = newsLine(fresh), report = fresh.filter((m) => m.id.includes("|month:"));
  if (can && line) {
    chrome.notifications.create("sgm-moves", { type: "basic", iconUrl: "icons/icon128.png", title: line.title, message: line.body });
  }
  if (can && report.length) chrome.notifications.create("sgm-month", { type: "basic", iconUrl: "icons/icon128.png", title: report.length === 1 ? `${report[0].site}: ${report[0].title}` : `${report.length} client reports are ready to send`, message: report.length === 1 ? report[0].why : `${report.map((m) => m.site).join(", ")}. Open Track to make them.` });
  if (can) { notified.told = news.told; delete notified.moves; }
  await chrome.storage.local.set({ notified, lastDaily: { at: Date.now(), due, latest: u?.latest || null, error: u?.error || null } });
  return { update: u, due };
}
