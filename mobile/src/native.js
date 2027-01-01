/**
 * Phone-only helpers, used when the app runs inside the Android app (Capacitor). In a normal browser they fall back
 * quietly, so the same code runs in tests.
 *  - Website requests go through Android's own HTTP client, so the app can read any site, like the extension does.
 *    Redirects are followed here, one hop at a time, so a scan knows the final address.
 *  - Haptic feedback on taps, saves and problems.
 *  - Updates: the build workflow publishes latest.json, the APK and the app's screens as web.zip. A newer build with the
 *    same native parts installs in the app (live update); one that changes them offers the APK.
 *  - Google searches for position checks, and ChatGPT questions, in a real browser window on the phone.
 *  - QR scanning (pairing with the extension) through Google's code scanner: no camera permission needed.
 */
const cap = window.Capacitor;
export const isNative = !!cap?.isNativePlatform?.();
const has = (name) => isNative && !!cap.isPluginAvailable?.(name);

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const NO_BODY = new Set([101, 204, 205, 304]);

// Addresses on this phone's own network (router, printers, other devices): never fetched, even after a redirect, so a
// website can't use the app to look around the local network.
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:|\[?fe80:)/i;
const isPrivate = (u) => { try { const h = new URL(u).hostname; return PRIVATE.test(h) || /\.(local|lan|internal|home\.arpa)$/i.test(h); } catch { return true; } };

/** fetch() for GET requests to other websites, through the native HTTP client. */
async function nativeFetch(url, opts = {}) {
  const headers = Object.fromEntries(new Headers(opts.headers || {}).entries());
  const aborted = new Promise((_, rej) => opts.signal?.addEventListener("abort", () => rej(opts.signal.reason || new Error("The request timed out")), { once: true }));
  let cur = String(url);
  for (let hop = 0; hop <= 10; hop++) {
    if (isPrivate(cur)) throw new Error("That address is on a local network, so the app doesn't open it.");
    const r = await Promise.race([aborted, cap.nativePromise("CapacitorHttp", "request", {
      url: cur, method: "GET", headers, responseType: "text", disableRedirects: true, connectTimeout: 15000, readTimeout: 20000 })]);
    const h = Object.fromEntries(Object.entries(r.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    if (REDIRECTS.has(r.status) && h.location && opts.redirect !== "manual") { cur = new URL(h.location, cur).href; continue; }
    const body = NO_BODY.has(r.status) ? null : typeof r.data === "string" ? r.data : JSON.stringify(r.data ?? "");
    const res = new Response(body, { status: r.status, headers: h });
    Object.defineProperty(res, "url", { value: cur });
    Object.defineProperty(res, "redirected", { value: hop > 0 });
    return res;
  }
  throw new Error("Too many redirects");
}

/** Send GET requests to other websites through the native client (no browser cross-site limits). */
export function installNativeFetch(skip = []) {
  if (!isNative) return;
  const web = window.fetch.bind(window);
  window.fetch = (res, opts = {}) => {
    const u = typeof res === "string" ? res : res instanceof URL ? res.href : res.url;
    const get = !opts.method || opts.method.toUpperCase() === "GET";
    return get && /^https?:/i.test(u) && !u.startsWith(location.origin) && !skip.some((s) => u.startsWith(s)) ? nativeFetch(u, opts) : web(res, opts);
  };
  // Lets the site rating check how crawlers see a homepage (it can set User-Agent here).
  globalThis.sgmCanSetUA = true;
}

/** Haptic feedback: "tap" (light), "ok" (success) or "warn". Vibrates briefly where there's no haptics. */
export function haptic(kind = "tap") {
  try {
    if (has("Haptics")) {
      const p = kind === "tap" ? cap.nativePromise("Haptics", "impact", { style: "LIGHT" })
        : cap.nativePromise("Haptics", "notification", { type: kind === "ok" ? "SUCCESS" : "WARNING" });
      p?.catch?.(() => {});
    } else navigator.vibrate?.(kind === "tap" ? 8 : kind === "ok" ? [12, 60, 12] : [30, 50, 30]);
  } catch {}
}

export const LATEST = "https://github.com/F0rger123/CLAUDE-SEO-GOD-MODE/releases/download/android-app/latest.json";

/** {build, version, apk, notes} when a newer build than this one is published, else null. */
export async function newerBuild() {
  const mine = await fetch("./build.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ build: 0 }));
  const latest = await fetch(LATEST + "?t=" + Date.now(), { cache: "no-store", signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return latest?.build > (mine.build || 0) && latest.apk ? { ...latest, mine: mine.build || 0, mineNative: mine.native || null } : null;
}

/** Whether this phone can scan QR codes (the Android app, with the scanner plugin). */
export const canScan = has("BarcodeScanner");

/** Scan one QR code with Google's code scanner. Returns its text, or null if cancelled. */
export async function scanQR() {
  try {
    const r = await cap.nativePromise("BarcodeScanner", "scan", { formats: ["QR_CODE"] });
    return r?.barcodes?.[0]?.rawValue || null;
  } catch (e) {
    if (/cancel/i.test(String(e?.message || e))) return null;
    // The scanner comes from Google Play services and downloads once, the first time it's needed.
    const a = await cap.nativePromise("BarcodeScanner", "isGoogleBarcodeScannerModuleAvailable").catch(() => null);
    if (a && !a.available) {
      cap.nativePromise("BarcodeScanner", "installGoogleBarcodeScannerModule").catch(() => {});
      throw new Error("Getting the QR scanner ready (a one-time download). Try again in a minute, or type the code.");
    }
    throw e;
  }
}

/** Whether this phone can open Google or ChatGPT in a browser window to read them (the Android app). */
export const canSearch = () => !!globalThis.sgmTestBrowse || has("InAppBrowser");

/**
 * Wait ms. On the phone the wait is timed by Android, not the page: with the screen off or the app in the background,
 * Android throttles the page's own timers to about one a minute, which stalled long jobs. Falls back to setTimeout
 * (in a browser, or an older app without the native timer).
 */
export function nap(ms) {
  const web = () => new Promise((r) => setTimeout(r, ms));
  return has("SgmNative") && !globalThis.sgmTestBrowse ? cap.nativePromise("SgmNative", "nap", { ms: Math.max(0, Math.round(ms)) }).catch(web) : web();
}
/** Run fn after ms (with nap); returns a function that cancels it. */
function after(ms, fn) { let live = true; nap(ms).then(() => live && fn()); return () => { live = false; }; }

/**
 * The search a page read belongs to: Google's q, or the words of a Google Maps search address. null when the page
 * doesn't say (a Maps place page, ChatGPT). Lower case, spaces tidied, so it compares with the search that was asked.
 */
export function pageSearch(v) {
  try {
    const u = new URL(v?.url || "");
    if (!/(^|\.)google\.[a-z.]+$/.test(u.hostname)) return null;
    const m = u.pathname.match(/^\/maps\/search\/([^/]+)/);
    const q = u.pathname === "/search" ? u.searchParams.get("q") : m ? decodeURIComponent(m[1].replace(/\+/g, " ")) : null;
    return q ? norm(q) : null;
  } catch { return null; }
}
const norm = (q) => String(q || "").toLowerCase().replace(/\s+/g, " ").trim();
/**
 * Whether a page read is for search q. A read whose page is another search of the same batch is the last page, read
 * late (the window was still on it): not this one. Anything else counts, so a search Google reworded still reads.
 */
export const readFor = (v, q, batch = []) => { const p = pageSearch(v); return !p || p === norm(q) || !batch.some((b) => b !== q && norm(b) === p); };

/**
 * Open each job's page in a hidden browser window and read it with `read` (run inside the page; may be async).
 * lanes: how many windows share the list (each reads one page at a time). accept(value, page) says "done", "again" (read
 * it once more shortly), "wait" (not the page yet) or "blocked" (a robot check or sign-in: you deal with it in the
 * window). It never tries to get past one: the other windows wait, and after it one window finishes the list.
 * page: { ready (the page's readyState), sinceLoad (ms since it finished loading, or -1), ms (since it was asked for) }.
 * With the app closed when a robot check comes up, needsYou() is told, and the job waits (up to `awayWait`) for the app
 * to be opened. onResult(i, value): each page as it's read. Returns [{ q, value }] in the list's order for the jobs done;
 * value is null if that page couldn't be read. Closing the window stops it.
 */
async function browse(jobs, read, { title, accept, blockedText, headers, revealAfter = 0, onProgress = () => {}, onReveal = () => {}, onResult = null, needsYou = null, timeout = 120000, stopOnBlock = false,
  blockWait = 0, awayWait = 20 * 60000, gap = 2500, lanes = 1, poll = 1300, answer = 0 }) {
  // The app has no bundler, so there's no registerPlugin(): call the plugin through the native bridge directly.
  const call = (method, opts = {}) => cap.nativePromise("InAppBrowser", method, opts);
  let closed = false, next = 0, stop = false, alone = null, one = false;
  const windows = [], out = new Array(jobs.length), batch = jobs.map((j) => j.q);
  const wakeAll = () => windows.forEach((w) => w.wake?.(null));
  // Stop (the app's Stop button): close the windows and end the job with what it has so far.
  const cancel = () => { closed = true; windows.forEach((w) => w.id && call("close", { id: w.id }).catch(() => {})); wakeAll(); };
  cancels.add(cancel);
  const handles = await Promise.all([
    cap.addListener("InAppBrowser", "browserPageLoaded", (e) => { const w = windows.find((x) => x.id && x.id === e?.id); w?.loaded?.(); }),
    cap.addListener("InAppBrowser", "messageFromWebview", (e) => {
      // An answer to the question before, arriving late, is never this one's.
      const w = windows[e?.detail?.w];
      // One that comes while nobody is waiting (between two reads) is kept for the next read.
      if (w && e.detail.q === w.q) { if (w.wake) w.wake(e.detail); else w.late = e.detail; }
    }),
    // Closed by you (the window's own close button), not by the end of its list.
    cap.addListener("InAppBrowser", "closeEvent", (e) => { const w = windows.find((x) => x.id && x.id === e?.id); if (w && !w.over) { closed = true; wakeAll(); } }),
  ]);
  const src = typeof read === "string" ? read : String(read);
  // Read the page once. Resolves with { value, ready, sinceLoad }, or null when no answer came (the page was changing).
  const ask = (w) => new Promise((res) => {
    if (w.late) { const v = w.late; w.late = null; return res(v); }
    let over = false;
    const end = (v) => { if (over) return; over = true; w.wake = w.loaded = null; res(v); };
    w.wake = end;
    // A new page finished loading: a read still waiting on the page before never answers. Read again.
    if (answer) w.loaded = () => nap(700).then(() => end(null));
    nap(answer || 4000).then(() => end(null));
    const code = `Promise.resolve((${src})(${JSON.stringify(w.q)})).then((v) => { const n = performance.getEntriesByType("navigation")[0];
      window.mobileApp.postMessage({ detail: { value: v, q: ${JSON.stringify(w.q)}, w: ${w.n}, ready: document.readyState, sinceLoad: n && n.loadEventEnd ? Math.round(performance.now() - n.loadEventEnd) : -1 } }); })`;
    call("executeScript", { id: w.id, code }).catch(() => {});
  });
  // The window works hidden behind the app's own progress screen. It only shows when it needs you: a robot check,
  // or (revealAfter) a page that's taking long, like ChatGPT asking you to sign in. It hides again once read.
  const reveal = (w, why) => { if (w.shown || closed) return; w.shown = true; call("show", { id: w.id }).catch(() => {}); onReveal?.(why); };
  const conceal = (w) => { if (!w.shown) return; w.shown = false; call("hide", { id: w.id }).catch(() => {}); onReveal?.(null); };
  const page = async (w, job) => {
    w.q = job.q; w.late = null;
    const t0 = Date.now();
    let until = t0 + timeout, blocked = false, told = false, value = null;
    const slow = revealAfter ? after(revealAfter, () => reveal(w, blockedText)) : () => {};
    try {
      await (w.id ? call("setUrl", { id: w.id, url: job.url }) : call("openWebView", { url: job.url, title, isPresentAfterPageLoad: false, hidden: true, invisibilityMode: "FAKE_VISIBLE", toolbarType: "compact",
        toolbarColor: "#000000", toolbarTextColor: "#FFFFFF", ...(headers ? { headers } : {}) }).then((r) => { w.id = r?.id; }));
      if (!w.id) return null;
      await nap(500);
      while (!closed && Date.now() < until) {
        const r = await ask(w), v = r?.value;
        if (closed) return null;
        // No answer, or the window is still on the page before: not this search's page yet.
        if (!v || !readFor(v, job.q, batch)) { await nap(300); continue; }
        const a = accept(v, { ready: r.ready, sinceLoad: r.sinceLoad, ms: Date.now() - t0 });
        if (a === "done") return v;
        if (a === "blocked") {
          // Another window already has the robot check: once that's solved, this page is asked for again.
          if (alone && !w.free) {
            await alone;
            if (closed || stop) return null;
            await call("setUrl", { id: w.id, url: job.url }); until = Date.now() + timeout; await nap(500); continue;
          }
          value = v;
          if (!blocked) { blocked = true; one = true; alone = alone || new Promise((r) => (w.free = r)); onProgress(blockedText); until = blockWait ? Date.now() + blockWait : until; }
          if (document.hidden && needsYou) { if (!told) { told = true; needsYou(); until = Date.now() + awayWait; } }
          else { if (told) { told = false; until = Date.now() + (blockWait || timeout); } reveal(w, blockedText); }
        } else if (blocked) { blocked = false; value = null; conceal(w); w.free?.(); w.free = alone = null; until = Date.now() + timeout; }
        await nap(poll);
      }
      if (stopOnBlock && value?.blocked) stop = true; // a robot check nobody solved: the next searches would be blocked too
      return value;
    } catch { return null; } finally { slow(); conceal(w); w.free?.(); if (w.free) w.free = alone = null; }
  };
  const lane = async (n) => {
    const w = (windows[n] = { n, id: null, q: null });
    // The windows start a moment apart, so their searches alternate instead of coming in pairs.
    if (n) await nap(n * 1700);
    for (let first = true; next < jobs.length && !closed && !stop; first = false) {
      if (!first) await nap(gap + Math.random() * gap * 0.6);
      // A robot check is up in another window: wait for it. After one, a single window does the rest.
      while (alone && !w.free && !closed) await alone;
      if (closed || stop || (one && n) || next >= jobs.length) break;
      const i = next++, job = jobs[i];
      onProgress(job.label);
      const value = await page(w, job);
      if (closed) break;
      out[i] = { q: job.q, value };
      if (value && !value.blocked) onResult?.(i, value);
    }
    w.over = true;
    if (w.id && !closed) await call("close", { id: w.id }).catch(() => {});
  };
  try { await Promise.all(Array.from({ length: Math.max(1, Math.min(lanes, jobs.length)) }, (_, n) => lane(n))); }
  finally { cancels.delete(cancel); handles.forEach((h) => h.remove()); }
  return out.filter(Boolean);
}
const cancels = new Set();
/** Stop the Google or ChatGPT windows working now, if any. Returns true if one was stopped. */
export function cancelBrowse() { const any = cancels.size > 0; [...cancels].forEach((f) => f()); return any; }

const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

/** Google each keyword. Returns [{ q, serp }]. */
export async function searchGoogle(qs, read, onProgress, onReveal, { quick = false, onResult = null, needsYou = null, wait = true } = {}) {
  if (globalThis.sgmTestBrowse) return (await globalThis.sgmTestBrowse("google", qs)).map(({ q, value }, i) => { if (value && !value.blocked) onResult?.(i, value); return { q, serp: value }; });
  const jobs = qs.map((q, i) => ({ q, url: "https://www.google.com/search?" + new URLSearchParams({ q, hl: "en", gl: "us", pws: "0" }), label: `Searching Google for “${q}” (${i + 1} of ${qs.length})…` }));
  // Google's phone pages hide each result's address behind an encrypted redirect; its desktop page links them
  // directly, the same page the Chrome extension reads.
  // quick (the area scan): two windows share the list, and a page that won't load gives up after 30 seconds.
  // A robot check is shown for you to solve (with the app closed: a notification, and the scan waits for you). With
  // wait: false it ends the searches instead.
  const got = await browse(jobs, read, { title: "Google: solve the check, then this hides again", onProgress, onReveal, onResult, needsYou, headers: { "User-Agent": DESKTOP_UA }, blockedText: "Google is asking for a robot check. Solve it in the window and the check carries on.",
    poll: 450, timeout: 60000, blockWait: 180000, ...(quick ? { timeout: 30000, stopOnBlock: true, gap: 500, lanes: 2 } : {}),
    accept: (v, { ready, sinceLoad, ms }) => {
      if (v.blocked) return wait ? "blocked" : "done";
      if (v.kind !== "serp" || ready === "loading") return "wait";
      const settled = sinceLoad >= 0 ? sinceLoad : ms - 5000;
      // No results on it yet: up to 5 seconds more.
      if (!v.organic?.length) return settled > 5000 ? "done" : "again";
      // Google adds its AI Overview a second or two after the page: wait for it, so the businesses it names count.
      if (v.ai) return !v.aiPending || settled > 7000 ? "done" : "again";
      return settled > 2500 ? "done" : "again";
    } });
  return got.map(({ q, value }) => ({ q, serp: value }));
}

/** A business on Google Maps (the full profile: hours, photos, claim status). read: readGoogle. Returns its page read. */
/** q may be a list: then all are searched in one window, quickly, and the reads come back in the same order. */
export async function searchMaps(q, read, onProgress, onReveal, { list = false, quick = false, onResult = null, needsYou = null } = {}) {
  // list: true scrolls the list to 40 places; a number stops at that many.
  if (globalThis.sgmTestBrowse) { const got = await globalThis.sgmTestBrowse("maps", Array.isArray(q) ? q : [q]); got.forEach((g, i) => { if (g?.value && !g.value.blocked) onResult?.(i, g.value); }); return Array.isArray(q) ? got.map((g) => g?.value || null) : got[0]?.value || null; }
  // Maps fills the place in after the page loads: the page is read again (every second, timed by the app, so it
  // keeps going with the screen off) until it's there. With list, each read also scrolls the list to load more, until it
  // holds 40, reaches its "end of the list" line, or two scrolls add nothing.
  // Built as text (it runs inside the Maps window), so the app itself never needs eval.
  const once = `function () { const r = (${read})(); const f = document.querySelector('[role="feed"]');
    if (r && r.places?.length && f) { r.end = /end of the list/i.test(f.textContent || ""); f.scrollTop = f.scrollHeight; } return r; }`;
  let reads = 0, n = -1, still = 0;
  // Each page starts its own count (browse announces each one before opening it).
  const announce = (text) => { reads = 0; n = -1; still = 0; onProgress?.(text); };
  const settle = (v) => {
    if (v.blocked) return "blocked";
    if (v.kind !== "maps") return "wait";
    reads++;
    if (v.business || reads >= 34) return "done";
    if (!v.places?.length) return "again";
    if (!list || v.places.length >= (list === true ? 40 : list) || v.end) return "done";
    still = v.places.length === n ? still + 1 : 0; n = v.places.length;
    return still >= 2 ? "done" : "again";
  };
  // English, United States, not personalised: the same results for everyone (like the extension's searches).
  const qs = Array.isArray(q) ? q : [q];
  const jobs = qs.map((x, i) => ({ q: x, url: /^https?:/.test(x) ? x : "https://www.google.com/maps/search/" + encodeURIComponent(x) + "?hl=en&gl=us",
    label: /^https?:/.test(x) ? "Opening your Google profile…" : `Finding “${x}” on Google Maps${qs.length > 1 ? ` (${i + 1} of ${qs.length})` : ""}…` }));
  const got = await browse(jobs, once,
    { title: "Google Maps: solve the check, then this hides again", onProgress: announce, onReveal, onResult, needsYou, poll: 1000, blockWait: 180000, headers: { "User-Agent": DESKTOP_UA }, blockedText: "Google is asking for a robot check. Solve it in the window and the check carries on.",
      ...(quick ? { timeout: 40000, stopOnBlock: true, gap: 500 } : {}), accept: settle });
  if (!Array.isArray(q)) return got[0]?.value || null;
  return qs.map((x) => got.find((g) => g.q === x)?.value || null);
}

/** Ask ChatGPT each question in a window on the phone (no account needed; sign in there if it asks). Returns [{ q, answer }]. */
export async function askChatGPT(qs, read, onProgress, onReveal, { quiet = false } = {}) {
  if (globalThis.sgmTestBrowse) return (await globalThis.sgmTestBrowse("chatgpt", qs)).map(({ q, value }) => ({ q, answer: value }));
  const jobs = qs.map((q, i) => ({ q, url: "https://chatgpt.com/?q=" + encodeURIComponent(q), label: `Asking ChatGPT “${q}” (${i + 1} of ${qs.length})…` }));
  // quiet (asked on its own, after a scan): ChatGPT only answers in a window that's on screen, so it shows at once
  // and closes itself; nothing to tap. An answer that takes over 2½ minutes is skipped.
  const got = await browse(jobs, read, { title: quiet ? "Asking ChatGPT for you: this closes on its own" : "ChatGPT: sign in or verify if asked, then this hides again", onProgress, onReveal, timeout: quiet ? 150000 : 180000, answer: 170000, revealAfter: quiet ? 1500 : 25000,
    blockedText: "ChatGPT is taking a while: it may be asking you to sign in or verify. Do that in the window.",
    // Read again every few seconds until the answer is in: the page moves to its chat address after the question is
    // sent, which drops a read already waiting on the first one.
    accept: (v) => (v.kind === "chat" && v.text ? "done" : "again") });
  return got.map(({ q, value }) => ({ q, answer: value }));
}

/** Live updates: new screens and features arrive inside the app, no reinstall (Capgo updater, from our own release). */
export const canLiveUpdate = has("CapacitorUpdater");
export const liveReady = () => canLiveUpdate && cap.nativePromise("CapacitorUpdater", "notifyAppReady").catch(() => {});
/** Download a web bundle, checked against its SHA-256 (the plugin refuses a download without one). Returns its id. */
export const liveDownload = async (url, version, checksum) => (await cap.nativePromise("CapacitorUpdater", "download", { url, version: String(version), checksum })).id;
/** Switch to a downloaded bundle: now (reloads the app) or the next time it opens. */
export const liveApply = (id, now) => cap.nativePromise("CapacitorUpdater", now ? "set" : "next", { id });

// ---------------------------------------------------------------- long jobs keep running in the background
/** Whether Android can keep a job running with the app in the background (a foreground service, with a notification). */
export const canKeepRunning = has("ForegroundService");
const FG = 4711;
// Android 14+ needs the service's type on every start: data sync (ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC).
const DATA_SYNC = 1;
// Long jobs (a site scan, the business audit, an area scan, rating competitors) can nest, as when a new business is
// scanned and then audited: the service starts with the first and stops after the last.
let jobs = 0;
/**
 * Keep the app running while a job runs, with a notification saying what it's doing. Without this, Android freezes the
 * app a few seconds after it leaves the screen. Asks for notification permission once (the job runs either way).
 * Pair every call with stopKeepRunning().
 */
let jobTitle = "";
export async function keepRunning(title, body) {
  if (!canKeepRunning || ++jobs > 1) return;
  jobTitle = title; jobBody = body;
  await startService(true);
}
// Android only lets an app that's on screen start this. Leave the app the instant a scan starts and it's refused, so it's
// tried again when the app is back (the visibilitychange below).
let jobBody = "", serviceOn = false;
async function startService(ask = false) {
  try {
    const p = await cap.nativePromise("ForegroundService", "checkPermissions");
    if (ask && p?.display !== "granted") await cap.nativePromise("ForegroundService", "requestPermissions").catch(() => {});
    await cap.nativePromise("ForegroundService", "startForegroundService", { id: FG, title: jobTitle, body: jobBody, smallIcon: "ic_stat_sgm", silent: true, serviceType: DATA_SYNC });
    serviceOn = true;
  } catch { serviceOn = false; }
}
globalThis.document?.addEventListener("visibilitychange", () => { if (!document.hidden && jobs && !serviceOn) startService(); });
// Not the plugin's update (it restarts the service without the call Android requires within seconds, and Android then
// closes the app): the app's own plugin redraws the same notification with a progress bar and the time left.
export const stopKeepRunning = () => { jobs = Math.max(0, jobs - 1); if (!jobs) stopAll(); };
let lastNotice = 0;
/**
 * Show a running job's progress in its notification: what it's doing, a bar (pct 0–100, or -1 while unknown) and the
 * time left. At most once a second; only while a job keeps the app running.
 */
export function jobNotice({ title = jobTitle, text, pct = -1, left = "" }, force = false) {
  if (!jobs || !has("SgmNative") || (!force && Date.now() - lastNotice < 1000)) return;
  lastNotice = Date.now();
  cap.nativePromise("SgmNative", "progress", { id: FG, title, text: text || "", pct: Math.round(pct), left }).catch(() => {});
}
/** Whether a job is keeping the app running. */
export const keptRunning = () => jobs > 0;
/** Stop the service whatever is counted (a service left over from before the app was reopened). */
export const stopAll = () => { serviceOn = false; if (canKeepRunning) { cap.nativePromise("ForegroundService", "stopForegroundService").catch(() => {}); unnotify(FG); } }; // unnotify: its progress, if the service never started

// ---------------------------------------------------------------- the back gesture
/** Android's back swipe or button: handler() returns true if it went back inside the app; otherwise the app goes to the background. */
export function onBack(handler) {
  if (!has("App")) return;
  cap.addListener("App", "backButton", () => { if (!handler()) cap.nativePromise("App", "minimizeApp").catch(() => {}); });
}

// ---------------------------------------------------------------- the app's own Android parts (MainActivity.java, "SgmNative")
const sgm = (method, opts = {}) => (has("SgmNative") ? cap.nativePromise("SgmNative", method, opts) : Promise.resolve(null));
/**
 * Something shared into the app (a link from Chrome, a place from Google Maps). fn(text) runs for what was shared
 * before the app opened and for every share while it's open.
 */
export function onShared(fn) {
  const take = () => sgm("takeShared").then((r) => r?.text && fn(r.text)).catch(() => {});
  if (has("SgmNative")) window.addEventListener("sgmShared", take);
  take();
}
/** A home-screen widget was tapped: fn(action) with where to go (rate, rescan, prospect, sites, open:<site>, map:<site>). */
export function onWidgetTap(fn) {
  const take = () => sgm("takeAction").then((r) => r?.action && fn(r.action)).catch(() => {});
  if (has("SgmNative")) window.addEventListener("sgmAction", take);
  take();
}
/** The home-screen widget: what it shows (name, scores, a line under them). */
export const setWidget = (w) => sgm("setWidget", { data: JSON.stringify(w) }).catch(() => {});
/** Ask the home screen to add a widget (0 Score, 1 Score and trend, 2 Area map, 3 Towns at #1, 4 Businesses and clients, 5 Quick actions). */
export const pinWidget = (kind) => sgm("pinWidget", { kind }).then((r) => !!r?.ok).catch(() => false);
/** Site watch: the homepages Android looks at every few hours with the app closed ([{ origin, name }]; none turns it off). */
export const setWatch = (sites) => sgm("setWatch", { sites: JSON.stringify(sites) }).catch(() => {});
/** What it found: { origin: { at, problem, title, text, since } }. Empty on builds without it. */
export const getWatch = () => sgm("getWatch").then((r) => JSON.parse(r?.state || "{}")).catch(() => ({}));
/** Whether this phone has the home-screen widget (the Android app). */
export const canWidget = () => has("SgmNative");

/** A notification that stays until tapped (the weekly check's result). Asks for permission once. */
// isExactNotification: false, or the plugin opens Android's "Alarms & reminders" settings first, and with the app closed
// nothing is shown at all. None of these needs an exact minute.
export async function notify(title, body, id = 7001) {
  if (!has("LocalNotifications")) return false;
  try {
    const p = await cap.nativePromise("LocalNotifications", "checkPermissions");
    if (p?.display !== "granted" && (await cap.nativePromise("LocalNotifications", "requestPermissions"))?.display !== "granted") return false;
    await cap.nativePromise("LocalNotifications", "schedule", { notifications: [{ id, title, body, smallIcon: "ic_stat_sgm", isExactNotification: false }] });
    return true;
  } catch { return false; }
}
/** Take a notification back once it no longer applies. */
export const unnotify = (id) => { if (has("LocalNotifications")) cap.nativePromise("LocalNotifications", "removeDeliveredNotifications", { notifications: [{ id }] }).catch(() => {}); };
/** A reminder every week (weekday 1-7, Sunday is 1, at hour:00): opening it runs the weekly check. Off: cancels it. */
export async function weeklyReminder(on, { weekday = 2, hour = 9 } = {}) {
  if (!has("LocalNotifications")) return false;
  try {
    await cap.nativePromise("LocalNotifications", "cancel", { notifications: [{ id: 7002 }] }).catch(() => {});
    if (!on) return true;
    const p = await cap.nativePromise("LocalNotifications", "checkPermissions");
    if (p?.display !== "granted" && (await cap.nativePromise("LocalNotifications", "requestPermissions"))?.display !== "granted") return false;
    await cap.nativePromise("LocalNotifications", "schedule", { notifications: [{ id: 7002, title: "Weekly check", body: "Tap to rescan your businesses and clients and see what changed.",
      smallIcon: "ic_stat_sgm", isExactNotification: false, extra: { weekly: true }, schedule: { on: { weekday, hour, minute: 0 }, repeats: true, allowWhileIdle: true } }] });
    return true;
  } catch { return false; }
}
/** May the app show notifications? Asks once if that isn't decided yet. */
export async function canRemind() {
  if (!has("LocalNotifications")) return false;
  try {
    const p = await cap.nativePromise("LocalNotifications", "checkPermissions");
    return p?.display === "granted" || (await cap.nativePromise("LocalNotifications", "requestPermissions"))?.display === "granted";
  } catch { return false; }
}
/** Prospect follow-ups: one reminder at 9:00 on each day that has any ([{ day: "YYYY-MM-DD", body }]). Replaces the ones set before. */
export async function followUpReminders(days) {
  if (!has("LocalNotifications")) return;
  const ids = Array.from({ length: 15 }, (_, i) => ({ id: 7100 + i }));
  await cap.nativePromise("LocalNotifications", "cancel", { notifications: ids }).catch(() => {});
  const list = days.slice(0, ids.length).map((d, i) => ({ id: 7100 + i, title: "Prospects", body: d.body, smallIcon: "ic_stat_sgm", isExactNotification: false, extra: { prospects: true },
    schedule: { at: new Date(d.day + "T09:00:00").toISOString(), allowWhileIdle: true } })).filter((n) => Date.parse(n.schedule.at) > Date.now());
  if (list.length) await cap.nativePromise("LocalNotifications", "schedule", { notifications: list });
}
/** fn() runs when a weekly-check notification is tapped. */
export function onNotificationTap(fn) {
  if (has("LocalNotifications")) cap.addListener("LocalNotifications", "localNotificationActionPerformed", (e) => fn(e?.notification?.extra || {}));
}

/**
 * Share a picture (a PNG data URL) through Android's share menu. In a browser it downloads instead. Returns how.
 */
/** Save a picture on the phone, in Documents/SEO God Mode (a download in a browser). Returns where it went. */
export async function saveImage(dataUrl, fileName) {
  if (has("Filesystem")) {
    await cap.nativePromise("Filesystem", "writeFile", { path: `SEO God Mode/${fileName}`, data: dataUrl.split(",")[1], directory: "DOCUMENTS", recursive: true });
    return `Documents/SEO God Mode/${fileName}`;
  }
  const a = Object.assign(document.createElement("a"), { href: dataUrl, download: fileName });
  document.body.append(a); a.click(); a.remove();
  return "Downloads";
}

export async function shareImage(dataUrl, fileName, text = "") {
  if (has("Filesystem") && has("Share")) {
    const w = await cap.nativePromise("Filesystem", "writeFile", { path: fileName, data: dataUrl.split(",")[1], directory: "CACHE" });
    await cap.nativePromise("Share", "share", { title: fileName, text, files: [w.uri], dialogTitle: "Send the report" }).catch((e) => { if (!/cancel/i.test(String(e?.message || e))) throw e; });
    return "shared";
  }
  const a = Object.assign(document.createElement("a"), { href: dataUrl, download: fileName });
  document.body.append(a); a.click(); a.remove();
  return "downloaded";
}
