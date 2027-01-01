/**
 * Background worker.
 *  - Toolbar icon opens the side panel.
 *  - Google overlay (content/google.js, registered only after the user turns it on in the "On Google" view):
 *    full breakdowns for hover cards (via the offscreen document), automatic position recording, and "Open in SEO God Mode".
 *  - Once a day (lib/daily.js, shared with the panel's buttons): checks GitHub for a newer extension version and which tracked sites are due a rescan;
 *    shows a badge on the icon and (if the user allowed it) a notification.
 *  - Every 6 hours: is each business's and client's homepage up, and may Google list it (lib/watch.js).
 *  - Once a day, before that check: Search Console numbers when connected (lib/gsc.js), competitors every 3 days
 *    (lib/rivals.js), and a log of what happened for the monthly report.
 *  - Phone sync, once you sign in under Settings (lib/sync.js).
 * Messages are only accepted from this extension's own pages and content scripts.
 */
import { recordPositions, trackedSites } from "./lib/track.js";
import { terms } from "./lib/compete.js";
import { getSettings as settings, refreshAll, runDaily, runWatch, staleCode, syncOverlay } from "./lib/daily.js";
import { history } from "./lib/proof.js";
import { onStorageChange, startSync, stopSync, syncNow } from "./lib/sync.js";

// Phone sync (lib/sync.js): sends changes after you sign in, and fetches the phone's changes every 2 minutes.
chrome.storage.onChanged.addListener(onStorageChange);
chrome.alarms.onAlarm.addListener((a) => a.name === "sync" && syncNow());

// Chrome doesn't promise alarms survive an update or a restart: the sync one is made again when sync is on.
const syncAlarm = async () => { if ((await chrome.storage.local.get("cloud")).cloud?.code && (await chrome.alarms.get("sync"))?.periodInMinutes !== 2) chrome.alarms.create("sync", { periodInMinutes: 2 }); };
chrome.runtime.onInstalled.addListener(async () => {
  syncAlarm();
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.alarms.create("daily", { periodInMinutes: 24 * 60, delayInMinutes: 1 });
  chrome.alarms.create("watch", { periodInMinutes: 6 * 60, delayInMinutes: 3 });
  if ((await settings()).overlay) syncOverlay(true);
});
chrome.runtime.onStartup.addListener(() => { syncAlarm(); chrome.alarms.create("daily", { periodInMinutes: 24 * 60, delayInMinutes: 1 }); chrome.alarms.create("watch", { periodInMinutes: 6 * 60, delayInMinutes: 3 }); });
chrome.alarms.onAlarm.addListener((a) => a.name === "watch" && runWatch().catch(() => {}));

// ---------------------------------------------------------------- hover cards: full breakdown of one result
// The breakdown parses HTML, which needs a DOM, so it runs in an offscreen document (offscreen.js).
let creating = null;
async function ensureOffscreen() {
  if ((await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length) return;
  creating ||= chrome.offscreen.createDocument({ url: "offscreen.html", reasons: ["DOM_PARSER"], justification: "Read web pages' HTML to rate Google results in the hover cards." })
    .catch((e) => { if (!/single offscreen/i.test(e.message)) throw e; }).finally(() => (creating = null));
  await creating;
}

/** Breakdown of one result against the results above it, plus the site's full rating if it was scanned before. */
async function quick(url, query, organic) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Not a web page.");
  if (!(await chrome.permissions.contains({ origins: [u.origin + "/*"] }))) return { needsAccess: true };
  // Cache per search and result so hovering the same result again gives the same numbers (pages change slowly; fetches don't).
  const key = "bd:" + query + "|" + organic.slice(0, 10).map((o) => o.url).join(",") + "|" + u.href;
  let b = (await chrome.storage.session.get(key))[key];
  if (!b || Date.now() - b.at > 36e5) {
    await ensureOffscreen();
    b = await chrome.runtime.sendMessage({ target: "offscreen", serp: { query, organic }, url: u.href });
    if (b && !b.error) await chrome.storage.session.set({ [key]: { ...b, at: Date.now() } }).catch(() => {});
  }
  const scan = (await history(u.origin + "/", "site")).list[0];
  return { ...b, site: scan ? { overall: scan.scores.overall, seo: scan.scores.seo, aeo: scan.scores.aeo, geo: scan.scores.geo, at: scan.page.scannedAt } : null };
}
const cleanOrganic = (xs, start = 0) => (Array.isArray(xs) ? xs : []).slice(0, 20).map((o, i) => ({ position: start + i + 1, url: String(o.url), title: String(o.title || "").slice(0, 200) }))
  .filter((o) => /^https?:/.test(o.url));

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  const fromGoogle = sender.tab && /^https:\/\/www\.google\.com\/search/.test(sender.url || "");
  (async () => {
    switch (msg?.type) {
      case "quick": return fromGoogle ? quick(String(msg.url), String(msg.query || ""), cleanOrganic(msg.organic)) : { error: "not allowed" };
      case "serp": {
        if (!fromGoogle) return { error: "not allowed" };
        const s = await settings();
        // Page 2 and later: the first result there is #11, not #1.
        const organic = cleanOrganic(msg.organic, Math.max(0, parseInt(new URL(sender.url).searchParams.get("start"), 10) || 0));
        const recorded = s.autoPositions ? await recordPositions({ query: String(msg.query || ""), organic, readAt: new Date().toISOString() }) : [];
        // Files updated on disk but old code still running: reload after answering, so the next search uses the new version.
        staleCode().then((v) => v && setTimeout(() => chrome.runtime.reload(), 1500));
        const tracked = await trackedSites();
        return { recorded, tracked, about: await searchIsFor(String(msg.query || ""), tracked) };
      }
      case "open": {
        if (!sender.tab) return { error: "no tab" };
        // Open first: sidePanel.open must run while the user's click still counts as a gesture.
        const opening = chrome.sidePanel.open({ tabId: sender.tab.id });
        const focus = typeof msg.focus === "string" && /^https?:/.test(msg.focus) ? msg.focus : null;
        await chrome.storage.local.set({ mode: "compete", openMode: { mode: "compete", focus, at: Date.now() } });
        await opening;
        return { ok: true };
      }
      case "settings": return settings();
      case "syncOverlay": return { on: await syncOverlay(!!msg.on) };
      case "checkNow": return runDaily(true);
      case "syncStart": return startSync();
      case "syncNow": return syncNow({ force: !!msg.force });
      case "syncStop": await stopSync(); return { ok: true };
      default: return { error: "unknown" };
    }
  })().then(reply, (e) => reply({ error: String(e.message || e) }));
  return true;
});

// ---------------------------------------------------------------- daily: updates and rescan reminders (lib/daily.js)
chrome.alarms.onAlarm.addListener(async (a) => { if (a.name !== "daily") return; if (await staleCode()) return chrome.runtime.reload(); await refreshAll().catch(() => {}); runDaily(); });
chrome.notifications?.onClicked.addListener(async (id) => {
  if (!id.startsWith("sgm-")) return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  // Chrome opens the panel only right after a click, and may not count this one: then it opens in a tab.
  const inTab = () => chrome.tabs.create({ url: "sidepanel.html" });
  if (tab) chrome.sidePanel.open({ tabId: tab.id }).catch(inTab); else inTab();
  const mode = id === "sgm-update" ? "google" : "track";
  await chrome.storage.local.set({ mode, openMode: { mode, at: Date.now() } });
});

/**
 * Which of your own sites a Google search is about: it shares the words of one of the site's keywords, what the
 * business does or one of its services (two words, or the only word). A random search is about none of them, so the
 * overlay doesn't say "not in the top 10" for it.
 */
async function searchIsFor(query, tracked) {
  const stem = (w) => w.slice(0, 5), q = new Set(terms(query).map(stem));
  const own = tracked.filter((s) => s.role !== "competitor");
  const info = await chrome.storage.local.get(own.map((s) => "binfo:" + s.origin));
  return own.filter((s) => {
    const b = info["binfo:" + s.origin] || {};
    return [...(s.keywords || []), b.category, ...(b.services || [])].some((p) => {
      const ws = [...new Set(terms(p).map(stem))];
      return ws.length && ws.filter((w) => q.has(w)).length >= Math.min(2, ws.length);
    });
  }).map((s) => s.origin);
}
