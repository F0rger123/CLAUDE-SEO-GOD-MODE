/**
 * Sync with the phone app, run by the background worker once sync is on (Settings > Sync with your phone, which shows the sync code).
 *  - Push: whenever the extension saves a tracked site, score history, positions, keyword report or a whole-site scan,
 *    the change is sent a moment later. Only the newest whole-site scan of each site is sent ("scan:<origin>").
 *  - Pull: every 2 minutes (and when the panel opens) it fetches what changed since last time, such as a site or
 *    competitor added on the phone, and saves it here. Sites added on the phone are listed in Track to be scanned.
 * Nothing is sent while sync is off.
 */
import { EPOCH, HOME, makeCloud, mergeReadings, siteFromRow, siteRow } from "./cloud.js";

export const cloud = makeCloud({
  load: async () => (await chrome.storage.local.get("cloud")).cloud || null,
  save: (s) => (s ? chrome.storage.local.set({ cloud: s }) : chrome.storage.local.remove(["cloud", "syncState", "syncStatus"])),
});

const DATA = /^(trend|kwpos|kwreport|baudit|binfo|geo|area|ai|target|gsc|rivals|log|best|auto|autolog):https?:\/\//;
const SCANS = /^sitescans:(https?:\/\/.+)$/;
const synced = (k) => k === "tracked" || DATA.test(k) || SCANS.test(k);
// Values this worker just wrote from the cloud, so saving them doesn't send them straight back.
const applying = new Map();
// Chrome gives saved objects back with their keys in another order, so they are compared with sorted keys.
const json = (v) => JSON.stringify(v ?? null, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
// When a value was made: a scan, an area map, an audit. Business details have no date.
const stamp = (x) => String(x?.page?.scannedAt || x?.t || x?.at || "");
// What changed here and isn't on the server yet: sites by origin, and keys with how many times each changed. Kept in
// storage too, so a change made offline (or just before Chrome closes) is still sent later.
const queue = { sites: new Map(), keys: new Map() };
let timer = null, loaded = null, joining = false, line = Promise.resolve();
const load = () => (loaded ||= chrome.storage.local.get("syncDirty").then(({ syncDirty: d }) => {
  for (const [o, x] of d?.sites || []) if (!queue.sites.has(o)) queue.sites.set(o, x);
  for (const k of d?.keys || []) if (!queue.keys.has(k)) queue.keys.set(k, 1);
}).catch(() => {}));
const keep = () => chrome.storage.local.set({ syncDirty: { sites: [...queue.sites], keys: [...queue.keys.keys()] } });
const touch = (k) => queue.keys.set(k, (queue.keys.get(k) || 0) + 1);
/** One sync at a time: two at once could send an old value over a new one. */
const inLine = (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; };

/** chrome.storage.onChanged handler (local area). */
export function onStorageChange(changes, area) {
  if (area !== "local") return;
  let any = false;
  for (const [k, { oldValue, newValue }] of Object.entries(changes)) {
    if (!synced(k)) continue;
    if (applying.has(k) && applying.get(k) === json(newValue)) { applying.delete(k); continue; }
    if (k === "tracked") {
      const before = new Map((oldValue || []).map((s) => [s.origin, s])), after = new Map((newValue || []).map((s) => [s.origin, s]));
      for (const [o, s] of after) if (json(before.get(o)) !== json(s)) queue.sites.set(o, { site: s });
      for (const [o, s] of before) if (!after.has(o)) queue.sites.set(o, { site: s, deleted: true });
    } else touch(k);
    any = true;
  }
  if (any) { clearTimeout(timer); timer = setTimeout(() => syncNow().catch(() => {}), 1500); load().then(keep); }
}

async function status(e) {
  await chrome.storage.local.set({ syncStatus: { at: Date.now(), error: e ? String(e.message || e) : null, paused: !!e?.paused } });
  if (e?.signedOut) await chrome.alarms.clear("sync");
}

/** Send queued changes. A change leaves the queue only once the server has it. */
export async function push() {
  await load();
  const s = await cloud.current();
  if (!s) { queue.sites.clear(); queue.keys.clear(); await chrome.storage.local.remove("syncDirty"); return; }
  const sites = [...queue.sites.values()], keys = [...queue.keys];
  const sent = (xs) => xs.forEach((x) => queue.sites.get(x.site.origin) === x && queue.sites.delete(x.site.origin));
  try {
    await cloud.putSites(sites.map((x) => siteRow(x.site, x.deleted))); sent(sites);
    const got = keys.length ? await chrome.storage.local.get(keys.map(([k]) => k)) : {};
    const rows = keys.map(([k]) => {
      const m = k.match(SCANS);
      const key = m ? "scan:" + m[1] : k, value = m ? got[k]?.[0] ?? null : got[k] ?? null;
      return { key, value, deleted_at: value == null ? new Date().toISOString() : null };
    });
    if (rows.length) await cloud.putData(rows);
    for (const [k, n] of keys) if (queue.keys.get(k) === n) queue.keys.delete(k);
  } finally { await keep(); }
  await status(null);
}

/** Everything here, queued once right after signing in. */
export async function pushAll() {
  const all = await chrome.storage.local.get(null);
  for (const s of all.tracked || []) queue.sites.set(s.origin, { site: s });
  for (const k of Object.keys(all)) if (k !== "tracked" && synced(k)) touch(k);
}

async function write(key, value) {
  if (json((await chrome.storage.local.get(key))[key]) === json(value)) return;
  applying.set(key, json(value));
  if (value == null) await chrome.storage.local.remove(key); else await chrome.storage.local.set({ [key]: value });
}

/** Fetch what changed on other devices and save it here. Returns how many rows came in. */
export async function pull() {
  await load();
  const s = await cloud.current();
  if (!s) return 0;
  const st = (await chrome.storage.local.get("syncState")).syncState || { sites: EPOCH, data: EPOCH };
  const sites = await cloud.changes("sites", st.sites);
  if (sites.length) {
    const { tracked = [], phoneAdded = [] } = await chrome.storage.local.get(["tracked", "phoneAdded"]);
    const map = new Map(tracked.map((x) => [x.origin, x]));
    const added = new Set(phoneAdded);
    for (const r of sites) {
      if (queue.sites.has(r.origin)) { // changed here too and not sent yet: this device's change is next
        const mine = map.get(r.origin);
        // Sync was just turned on: neither side has seen the other, so the keywords of both are kept.
        if (joining && mine && !r.deleted_at) { const both = { ...mine, keywords: [...new Set([...(mine.keywords || []), ...(r.keywords || [])])] }; map.set(r.origin, both); queue.sites.set(r.origin, { site: both }); }
        continue;
      }
      if (r.deleted_at) { map.delete(r.origin); added.delete(r.origin); continue; }
      if (!map.has(r.origin)) added.add(r.origin);
      map.set(r.origin, { ...map.get(r.origin), ...siteFromRow(r) });
    }
    const next = [...map.values()];
    if (json(next) !== json(tracked)) await write("tracked", next);
    await chrome.storage.local.set({ phoneAdded: [...added].filter((o) => map.has(o)), syncPulledAt: Date.now() });
    st.sites = sites[sites.length - 1].updated_at;
  }
  const data = await cloud.changes("site_data", st.data);
  for (const r of data) {
    const m = r.key.match(/^scan:(https?:\/\/.+)$/);
    if (m) {
      // Add the scan to this site's list if it's new here (newest first), keeping the extension's limit.
      if (!r.value) continue;
      const k = "sitescans:" + m[1];
      const list = (await chrome.storage.local.get(k))[k] || [];
      if (list.some((x) => x.id === r.value.id)) continue;
      const base = (await chrome.storage.local.get("baseline:" + k))["baseline:" + k];
      // The newest ones, and always the scan marked "before" (lib/proof.js).
      await write(k, [r.value, ...list].sort((a, b) => String(b.id).localeCompare(String(a.id))).filter((x, i) => i < 25 || x.id === base));
    } else if (DATA.test(r.key)) {
      if (!queue.keys.has(r.key)) await write(r.key, r.deleted_at ? null : r.value);
      // Changed on both: scores and positions keep both devices' readings, anything else the newer one.
      else if (!r.deleted_at) {
        const mine = (await chrome.storage.local.get(r.key))[r.key], both = mergeReadings(r.key, mine, r.value);
        if (both) { await write(r.key, both); touch(r.key); }
        else if (stamp(r.value) && stamp(r.value) > stamp(mine)) { await write(r.key, r.value); queue.keys.delete(r.key); }
      }
    }
    // The phone says hello when it pairs, so the pairing steps can show it worked.
    else if (r.key === "device:phone" && r.value) await chrome.storage.local.set({ phoneSeen: r.value });
  }
  if (data.length) st.data = data[data.length - 1].updated_at;
  await chrome.storage.local.set({ syncState: st });
  await status(null);
  return sites.length + data.length;
}

/** Pull first (so both devices' readings are merged), then push anything waiting. Used by the alarm and the panel's "Sync now". */
export const syncNow = (o) => inLine(() => syncOnce(o));
async function syncOnce({ force = false } = {}) {
  // Paused by the database host: try again at most every 30 minutes instead of every minute.
  const { syncStatus: last } = await chrome.storage.local.get("syncStatus");
  if (!force && last?.paused && Date.now() - last.at < 30 * 60e3) return { ok: false, error: last.error, paused: true };
  try {
    // The online database was replaced: this computer's sites are sent to the new one, together with what's there already.
    const { syncHome } = await chrome.storage.local.get("syncHome"), s = await cloud.current(), move = s && syncHome !== HOME;
    if (move) {
      await chrome.storage.local.remove("syncState"); await load(); await pushAll(); await keep();
      if (s.user) { await chrome.storage.local.set({ accountAgain: s.user }); await cloud.moved(); }
      joining = true;
    }
    try { const n = await pull(); await push(); if (move) await chrome.storage.local.set({ syncHome: HOME }); return { ok: true, n }; }
    finally { if (move) joining = false; }
  }
  catch (e) { await status(e); return { ok: false, error: String(e.message || e), paused: !!e.paused }; }
}

/** Right after turning sync on (new code or one from another device): send everything, fetch everything, and sync every 2 minutes from then on. */
export async function startSync() {
  await chrome.storage.local.remove(["syncState", "phoneSeen"]);
  await chrome.storage.local.set({ syncHome: HOME });
  await pushAll();
  joining = true;
  const r = await syncNow({ force: true }).finally(() => { joining = false; });
  if (r.ok) await chrome.alarms.create("sync", { periodInMinutes: 2 });
  return r;
}

export async function stopSync() {
  await chrome.alarms.clear("sync");
  queue.sites.clear(); queue.keys.clear();
  await chrome.storage.local.remove(["phoneSeen", "syncDirty"]);
  await cloud.signOut();
}
