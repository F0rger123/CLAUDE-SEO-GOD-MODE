/**
 * Tracked websites and their history, kept in chrome.storage.local on this device (unlimitedStorage, so years of
 * history fit). Every whole-site scan of a tracked site adds a score point; every Google results page you analyze
 * records where each tracked site ranks for that search. Export/import moves history between computers.
 */
import { placeOnPage } from "./realbiz.js";

const LIST = "tracked";
const trendKey = (origin) => "trend:" + origin;
const posKey = (origin) => "kwpos:" + origin;
const MAX_POINTS = 1000;
// Everything kept per site (by origin). Used by stop tracking, delete all, export and import, so none misses one.
const SITE_KEYS = ["trend", "kwpos", "kwreport", "baudit", "binfo", "geo", "area", "ai", "target", "gsc", "rivals", "log", "best", "sitescans", "baseline:sitescans"];
const HISTORY = /^(trend|kwpos|kwreport|baudit|binfo|geo|area|ai|target|gsc|rivals|log|scans|sitescans|baseline):/;
const originOf = (url) => new URL(/^https?:/i.test(url) ? url : "https://" + url).origin;
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** What a tracked site is to you. Older entries without a role count as your own business. */
export const ROLES = { mine: "My business", client: "Client (I manage its SEO)", competitor: "Competitor", general: "General (just keeping an eye on it)" };
export const roleOf = (s) => (s?.role && ROLES[s.role] ? s.role : "mine");
export const isOwned = (s) => roleOf(s) === "mine" || roleOf(s) === "client";
/** Roles that can point at one of your businesses: a competitor of it, or a general site linked to it. */
export const canLink = (role) => role === "competitor" || role === "general";

export async function trackedSites() { return ((await chrome.storage.local.get(LIST))[LIST] || []).map((s) => ({ ...s, role: roleOf(s), competitorOf: s.competitorOf || null })); }

/** Track a site. role: mine | client | competitor; competitorOf: the business (origin) it competes with. */
export async function trackSite(url, name = "", role = "mine", competitorOf = null) {
  const origin = originOf(url);
  const list = await trackedSites();
  const cur = list.find((s) => s.origin === origin);
  if (cur) { if (role === "competitor" && competitorOf && !cur.competitorOf && roleOf(cur) === "competitor") cur.competitorOf = competitorOf; }
  else list.push({ origin, name: name || hostOf(origin), addedAt: new Date().toISOString(), keywords: [], role, competitorOf: canLink(role) ? competitorOf : null });
  await chrome.storage.local.set({ [LIST]: list });
  return origin;
}

export async function setRole(origin, role, competitorOf = null) {
  const list = await trackedSites();
  const s = list.find((x) => x.origin === origin);
  if (s) { s.role = role; s.competitorOf = canLink(role) ? competitorOf : null; }
  // A business that becomes a competitor can't keep competitors of its own.
  if (role === "competitor") list.forEach((x) => { if (x.competitorOf === origin) x.competitorOf = competitorOf; });
  await chrome.storage.local.set({ [LIST]: list });
}

export async function renameSite(origin, name) {
  const list = await trackedSites();
  const s = list.find((x) => x.origin === origin);
  if (s && name.trim()) s.name = name.trim();
  await chrome.storage.local.set({ [LIST]: list });
}

export const competitorsOf = (origin, list) => list.filter((s) => roleOf(s) === "competitor" && s.competitorOf === origin);

/** Stop tracking a site and delete its history (scores, positions, saved scans). Its competitors are unlinked, not deleted. */
export async function untrackSite(origin) {
  const list = (await trackedSites()).filter((s) => s.origin !== origin);
  list.forEach((s) => { if (s.competitorOf === origin) s.competitorOf = null; });
  await chrome.storage.local.set({ [LIST]: list });
  const other = /\/\/www\./.test(origin) ? origin.replace("//www.", "//") : origin.replace("//", "//www.");
  // Its scans may be under the www address too, unless that one is tracked by itself.
  await chrome.storage.local.remove([...SITE_KEYS.map((k) => k + ":" + origin), ...(list.some((s) => s.origin === other) ? [] : ["sitescans:" + other, "baseline:sitescans:" + other])]);
  const { mySite } = await chrome.storage.local.get("mySite");
  if (mySite === origin) await chrome.storage.local.remove("mySite");
}

/** Stop tracking one keyword for a site and delete its recorded positions. */
export async function removeKeyword(origin, q) {
  const list = await trackedSites();
  const s = list.find((x) => x.origin === origin);
  if (s) s.keywords = s.keywords.filter((k) => k !== q);
  await chrome.storage.local.set({ [LIST]: list });
  const k = posKey(origin);
  const rows = (await chrome.storage.local.get(k))[k] || [];
  await chrome.storage.local.set({ [k]: rows.filter((r) => r.q !== q) });
  const rk = "kwreport:" + origin, rep = (await chrome.storage.local.get(rk))[rk];
  if (rep) await chrome.storage.local.set({ [rk]: { ...rep, rows: rep.rows.filter((r) => r.q !== q) } });
}

/** Delete every tracked site and all history (scores, positions, saved scans). Settings are kept. */
export async function deleteAll() {
  const all = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(Object.keys(all).filter((k) => k === LIST || k === "mySite" || k === "watchState" || k === "movesHidden" || HISTORY.test(k)));
}

export async function setKeywords(origin, keywords) {
  const list = await trackedSites();
  const s = list.find((x) => x.origin === origin);
  if (s) s.keywords = [...new Set(keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))].slice(0, 50);
  await chrome.storage.local.set({ [LIST]: list });
}

/** Tracked site that matches a URL (same host, ignoring www), if any. */
export async function trackedFor(url) {
  const h = hostOf(url);
  return (await trackedSites()).find((s) => hostOf(s.origin) === h) || null;
}

export async function addScorePoint(origin, scan) {
  const k = trendKey(origin);
  const pts = (await chrome.storage.local.get(k))[k] || [];
  const s = scan.scores;
  pts.push({ t: scan.page.scannedAt, overall: s.overall, seo: s.seo, aeo: s.aeo, geo: s.geo, potential: s.potential_after_top5 ?? null,
    pages: scan.pagesRated ?? null, failing: scan.results.filter((r) => r.ratio != null && r.ratio < 0.999).length });
  await chrome.storage.local.set({ [k]: pts.slice(-MAX_POINTS) });
}

export async function scoreHistory(origin) { return (await chrome.storage.local.get(trendKey(origin)))[trendKey(origin)] || []; }

/** Record each tracked site's position on a results page; the keyword is added to that site's list. */
/** A site's position rows with this search added. One reading per keyword per hour: a newer one within the hour
 *  replaces it (so Check always shows the latest position) instead of adding a duplicate point. */
export function addReading(rows, serp, origin) {
  const q = serp.query.trim().toLowerCase(), t = serp.readAt || new Date().toISOString();
  const hit = serp.organic.find((o) => hostOf(o.url) === hostOf(origin));
  // Page 2 and later says nothing about page 1: not finding the site there never replaces (or adds) a reading, and a
  // lower spot there doesn't replace a better one from the same hour.
  if (serp.organic[0]?.position > 1) {
    const near = rows.filter((r) => r.q === q && Math.abs(new Date(r.t) - new Date(t)) < 3600e3);
    if (!hit || near.some((r) => r.pos != null && r.pos < hit.position)) return rows;
  }
  const out = rows.filter((r) => !(r.q === q && Math.abs(new Date(r.t) - new Date(t)) < 3600e3));
  // biz: its place among businesses (forums, directories and big stores above it skipped). Google's own position stays pos.
  const biz = hit && !(serp.organic[0]?.position > 1) ? placeOnPage(serp.organic, origin) : null;
  out.push({ t, q, pos: hit ? hit.position : null, ...(biz ? { biz } : {}), of: serp.organic.length, url: hit?.url || null, top: serp.organic.slice(0, 3).map((o) => (/\.invalid$/.test(hostOf(o.url)) ? decodeURIComponent(new URL(o.url).hash.slice(1)) : hostOf(o.url))) });
  return out.slice(-MAX_POINTS * 5);
}

export async function recordPositions(serp) {
  if (!serp?.query || !serp.organic?.length) return [];
  const q = serp.query.trim().toLowerCase(), t = serp.readAt || new Date().toISOString();
  const list = await trackedSites(), out = [];
  for (const s of list) {
    const hit = serp.organic.find((o) => hostOf(o.url) === hostOf(s.origin));
    // Only searches about this site: one it shows up in, or one of its keywords. Everyday searches aren't its history.
    if (s.keywords.includes(q) || hit) {
      const k = posKey(s.origin);
      const rows = (await chrome.storage.local.get(k))[k] || [];
      await chrome.storage.local.set({ [k]: addReading(rows, serp, s.origin) });
      await setKeywords(s.origin, [...s.keywords, q]);
    }
    out.push({ origin: s.origin, name: s.name, pos: hit ? hit.position : null });
  }
  return out;
}

export async function positionHistory(origin) { return (await chrome.storage.local.get(posKey(origin)))[posKey(origin)] || []; }

export async function exportAll() {
  const all = await chrome.storage.local.get(null);
  const keep = Object.fromEntries(Object.entries(all).filter(([k]) => k === LIST || HISTORY.test(k)));
  return JSON.stringify({ app: "seo-god-mode", version: chrome.runtime.getManifest().version, exportedAt: new Date().toISOString(), data: keep }, null, 1);
}

/** Merge an export into this device: tracked sites are unioned, histories merged by timestamp. */
export async function importAll(text) {
  const parsed = JSON.parse(text);
  if (parsed.app !== "seo-god-mode" || typeof parsed.data !== "object") throw new Error("That file isn't an SEO God Mode export.");
  const cur = await chrome.storage.local.get(Object.keys(parsed.data).flatMap((k) => [k, "baseline:" + k]));
  const merged = {};
  for (const [k, v] of Object.entries(parsed.data)) {
    if (k !== LIST && !HISTORY.test(k)) continue;
    if (k === LIST) { const m = new Map((cur[k] || []).map((s) => [s.origin, s])); v.forEach((s) => m.set(s.origin, { ...s, ...(m.get(s.origin) || {}), keywords: [...new Set([...(m.get(s.origin)?.keywords || []), ...(s.keywords || [])])] })); merged[k] = [...m.values()]; }
    else if (Array.isArray(v)) {
      const m = new Map([...v, ...(cur[k] || [])].map((x) => [(x.t || x.id || JSON.stringify(x)) + "|" + (x.q || (/^log:/.test(k) ? x.id : "")), x]));
      const rows = [...m.values()].sort((a, b) => String(a.t || a.id).localeCompare(String(b.t || b.id)));
      // Saved scans are kept newest first, everything else oldest first.
      merged[k] = /^(scans|sitescans):/.test(k) ? rows.reverse().filter((x, i) => i < 25 || x.id === (cur["baseline:" + k] || parsed.data["baseline:" + k])) : rows;
    }
    else if (!(k in cur)) merged[k] = v;
  }
  await chrome.storage.local.set(merged);
  return Object.keys(merged).length;
}

// ---------------------------------------------------------------- charts (inline SVG, no libraries)

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const day = (t) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * Line chart. series: [{name, cls, points: [{t, v}]}]. invert = lower is better (rank positions).
 */
export function lineChart(series, { height = 150, min = 0, max = 100, invert = false, label = "" } = {}) {
  const pts = series.flatMap((s) => s.points);
  if (!pts.length) return `<p class="lede">No history yet.</p>`;
  const W = 380, H = height, L = 28, R = 8, T = 10, B = 22;
  const t0 = Math.min(...pts.map((p) => +new Date(p.t))), t1 = Math.max(...pts.map((p) => +new Date(p.t)));
  const x = (t) => (t1 === t0 ? L + (W - L - R) / 2 : L + ((+new Date(t) - t0) / (t1 - t0)) * (W - L - R));
  const y = (v) => { const k = (v - min) / (max - min || 1); return T + (invert ? k : 1 - k) * (H - T - B); };
  const grid = [0, 0.5, 1].map((k) => { const v = Math.round(min + k * (max - min)); return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 4}" y="${y(v) + 3}" class="ax" text-anchor="end">${invert && v === 0 ? 1 : v}</text>`; }).join("");
  const lines = series.map((s) => {
    const p = s.points.filter((q) => q.v != null);
    if (!p.length) return "";
    const d = p.map((q, i) => `${i ? "L" : "M"}${x(q.t).toFixed(1)},${y(q.v).toFixed(1)}`).join(" ");
    return `<path d="${d}" class="ln ${s.cls}"/>${p.map((q) => `<circle cx="${x(q.t).toFixed(1)}" cy="${y(q.v).toFixed(1)}" r="${s.cls === "main" ? 3 : 2}" class="pt ${s.cls}"><title>${esc(s.name)}: ${q.v} (${day(q.t)})</title></circle>`).join("")}`;
  }).join("");
  const axis = `<text x="${L}" y="${H - 6}" class="ax">${day(t0)}</text><text x="${W - R}" y="${H - 6}" class="ax" text-anchor="end">${day(t1)}</text>`;
  const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span class="${s.cls}"><i></i>${esc(s.name)}</span>`).join("")}</div>` : "";
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid}${lines}${axis}</svg>${legend}`;
}
