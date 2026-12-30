/**
 * Competitor watch: what the businesses you compete with did since last time. Reads each competitor's public sitemap and
 * homepage every few days, and compares the area maps already saved (reviews, who is above you). Shared by the
 * extension and the phone app. Saved per business under "rivals:<origin>": { t, list: { <rival origin>: { name, title,
 * seen: [page fingerprints], events } } }. An event: { t, kind: "pages" | "rebuilt" | "title", n?, paths?, from?, to? }.
 */
import { townMoves } from "./moves.js";
const DAY = 864e5, MAX_PAGES = 1200, KEEP = 20;
export const RIVALS_EVERY = 3 * DAY, MAX_RIVALS = 8;
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
// Lists a website makes by itself: a new tag or page 2 isn't a move.
const AUTO = /\/(tag|tags|category|categories|author|feed|page\/\d+|wp-json|wp-content|cart|checkout|account)(\/|$)|\.(jpe?g|png|webp|gif|svg|pdf|mp4)$/i;
/** A short fingerprint of a page's address (FNV-1a), so a long list stays small. */
export const mark = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(36); };
const pathOf = (u) => { try { const x = new URL(u); return decodeURI(x.pathname).replace(/\/+$/, "") || "/"; } catch { return null; } };
const unxml = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").trim();

async function text(url) {
  const r = await fetch(url, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(20000) });
  if (!r.ok) return null;
  if (/\.gz$/i.test(new URL(r.url || url).pathname) && typeof DecompressionStream === "function") {
    const buf = new Uint8Array(await r.arrayBuffer());
    return buf[0] === 0x1f && buf[1] === 0x8b ? new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text() : new TextDecoder().decode(buf);
  }
  return r.text();
}
const locs = (xml) => [...xml.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map((m) => unxml(m[1])).filter((u) => /^https?:/i.test(u));

/** The pages a website lists in its sitemap, as paths. null when there is none, or a part of it couldn't be read. */
export async function sitemapPaths(origin) {
  const robots = await text(origin + "/robots.txt").catch(() => null);
  const named = [...(robots || "").matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]).filter((u) => hostOf(u) === hostOf(origin));
  const todo = [...new Set(named.length ? named : [origin + "/sitemap.xml"])].slice(0, 5), done = new Set(), out = new Set();
  let any = false;
  while (todo.length && done.size < 25) {
    const u = todo.shift(); if (done.has(u)) continue; done.add(u);
    const xml = await text(u).catch(() => null);
    // Half a list would make the missing half look new next time.
    if (!xml || !/<(urlset|sitemapindex)\b/i.test(xml)) return null;
    any = true;
    if (/<sitemapindex\b/i.test(xml)) todo.push(...locs(xml).filter((x) => hostOf(x) === hostOf(origin)));
    else for (const l of locs(xml)) { const p = hostOf(l) === hostOf(origin) && pathOf(l); if (p && !AUTO.test(p)) out.add(p); }
  }
  return any && !todo.length ? [...out] : null;
}
const titleOf = (html) => unxml((html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").slice(0, 160) || null;

/** Look at one competitor again. was: what's saved about it. The first look only remembers. */
export async function lookAt(rival, was = null, now = Date.now()) {
  const [paths, html] = await Promise.all([sitemapPaths(rival.origin).catch(() => null), text(rival.origin + "/").catch(() => null)]);
  return change(rival, was, paths, titleOf(html), now);
}
export function change(rival, was, paths, title, now = Date.now()) {
  const t = new Date(now).toISOString(), events = [...(was?.events || [])], marks = paths && paths.length <= MAX_PAGES ? paths.map(mark) : null;
  if (was?.seen?.length && marks) {
    // seen: every page ever listed (what's new). last: the pages of the last look (whether the site was rebuilt).
    const seen = new Set(was.seen), last = new Set(was.last || was.seen), fresh = paths.filter((p, i) => !seen.has(marks[i])), stayed = marks.filter((x) => last.has(x)).length;
    // Most old addresses gone: a new website or new addresses, not that many new pages.
    if (stayed < last.size / 2) events.push({ t, kind: "rebuilt", n: paths.length });
    else if (fresh.length) events.push({ t, kind: "pages", n: fresh.length, paths: fresh.slice(0, 8) });
  }
  if (was?.title && title && was.title !== title) events.push({ t, kind: "title", from: was.title, to: title });
  // Pages seen once stay known, so one that comes and goes isn't new twice.
  const kept = marks ? [...new Set([...marks, ...(events.at(-1)?.t === t && events.at(-1).kind === "rebuilt" ? [] : was?.seen || [])])].slice(0, MAX_PAGES + 300) : was?.seen || null;
  return { name: rival.name, t: paths || title ? t : was?.t || null, title: title || was?.title || null, seen: kept, last: marks || was?.last || null, pages: paths?.length ?? was?.pages ?? null, events: events.slice(-KEEP) };
}

/** Who to watch for a business: the competitors you track, then the ones its area scan and business audit found. */
export function rivalsOf(origin, tracked, area, audit) {
  const out = new Map(), me = hostOf(origin);
  for (const c of [...tracked, ...(area?.competitors || []).slice(0, 5), ...(audit?.competitors || []).slice(0, 5)]) { const h = c.origin && hostOf(c.origin); if (h && h !== me && !out.has(h)) out.set(h, { origin: c.origin, name: c.name || h }); }
  return [...out.values()].slice(0, MAX_RIVALS);
}

/** The competitors it's time to look at again: read more than three days ago, or never. Tried once a day at most. */
export function rivalsDue(rivals, saved, now = Date.now()) {
  if (saved?.t && now - Date.parse(saved.t) < 20 * 3600e3) return [];
  return rivals.filter((r) => { const x = saved?.list?.[r.origin], t = x && (x.t || saved.t); return !t || now - Date.parse(t) > RIVALS_EVERY; });
}

/** What you decided and what was studied (bigrivals.js) is saved in the same record and outlives each look. */
export const keepSaid = (x) => ({ ...(x?.study ? { study: x.study } : {}), ...(x?.not ? { not: x.not } : {}) });
/**
 * Look at these competitors (rivals: [{ origin, name }]). watched: all of them, also the ones this device may not read:
 * what is known about those stays. Returns what to save, or null when nothing could be read (offline).
 */
export async function lookAtRivals(rivals, saved = null, { alive = () => true, watched = rivals } = {}) {
  const keep = new Set(watched.map((r) => r.origin)), at = Date.now();
  const list = Object.fromEntries(Object.entries(saved?.list || {}).filter(([o]) => keep.has(o)).map(([o, x]) => [o, x.t || !saved.t ? x : { ...x, t: saved.t }])), todo = rivals.slice(0, MAX_RIVALS);
  await Promise.all([0, 1, 2].map(async () => { while (todo.length && alive()) { const r = todo.shift(), was = list[r.origin] || null; list[r.origin] = await lookAt(r, was).catch(() => was || { name: r.name, events: [] }); } }));
  return Object.values(list).some((x) => Date.parse(x.t) >= at) ? { ...keepSaid(saved), t: new Date().toISOString(), list } : null;
}

const listOf = (xs, n = 3) => (xs.length > n ? `${xs.slice(0, n).join(", ")} and ${xs.length - n} more` : xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1));
/** Reviews each business had on two area maps: who gained, and how many you gained in the same time. */
export function reviewGains(area, was = area?.was) {
  if (!area?.towns || !was?.reviews) return null;
  const now = reviewsIn(area), gain = (a, b) => (a != null && b != null ? b - a : null), days = Math.max(1, Math.round((Date.parse(area.t) - Date.parse(was.t)) / DAY));
  return { days, mine: gain(was.mine, now.mine), rows: Object.entries(now.reviews).map(([name, v]) => ({ name, v, gain: gain(was.reviews[name], v) })).filter((r) => r.gain > 0).sort((a, b) => b.gain - a.gain) };
}
/** Review counts on an area map: { reviews: { name: count }, mine }. */
export function reviewsIn(area) {
  const reviews = Object.fromEntries((area?.competitors || []).filter((c) => c.reviews != null).slice(0, 12).map((c) => [c.name, c.reviews]));
  const mine = Math.max(...(area?.towns || []).flatMap((t) => [...(t.results || []), ...(t.maps?.results || [])]).flatMap((r) => r.list || []).filter((p) => p.me && p.v != null).map((p) => p.v), -1);
  return { reviews, mine: mine < 0 ? null : mine };
}
/** Who went past you: above you in a town now, and not on the map before, where you were found both times. */
export function passedYou(area, was = area?.was) {
  const out = new Map(), fell = new Set(townMoves(area, was).down.map((r) => r.label));
  if (!was?.towns || JSON.stringify([...(area.searches || [area.keyword])].sort()) !== JSON.stringify([...(was.searches || [])].sort())) return [];
  if (!!area.biz !== !!was.biz && area.towns.some((t) => t.src)) return []; // counted differently: see townMoves
  for (const t of area.towns) {
    const w = was.towns[t.label];
    // A town that clearly fell is its own alert, with who is above.
    if (!w?.above || !t.read || !t.rank || !w.rank || fell.has(t.label) || w.src !== (t.src ? "google" : "maps") || !!t.viaMaps !== w.via || t.rank <= w.rank) continue;
    for (const n of t.above || []) if (!w.above.includes(n)) out.set(n, [...(out.get(n) || []), t.label]);
  }
  return [...out].map(([name, towns]) => ({ name, towns })).sort((a, b) => b.towns.length - a.towns.length);
}

/** What competitors did in the last weeks, as next moves. */
export function rivalMoves({ rivals = null, area = null, now = Date.now(), days = 21 } = {}) {
  const out = [], add = (key, weight, title, why, how) => out.push({ kind: "rival", key: "rival:" + key, weight, title, why, how }), on = (t) => t.slice(0, 10);
  for (const [o, r] of Object.entries(rivals?.list || {})) for (const e of r.events || []) {
    if (now - Date.parse(e.t) > days * DAY) continue;
    const who = r.name || hostOf(o);
    if (e.kind === "pages") add(`${hostOf(o)}:pages:${on(e.t)}`, 66, `${who} added ${e.n === 1 ? "a page" : `${e.n} pages`}`, `New on their website: ${listOf(e.paths, 3)}${e.n > e.paths.length ? ` (${e.n} in all)` : ""}.`, "Open it. If it's a town or service you also do and you have no page for it, make a better one with your own jobs and photos.");
    else if (e.kind === "rebuilt") add(`${hostOf(o)}:rebuilt:${on(e.t)}`, 55, `${who} has a new website`, `Most of its old addresses are gone and it lists ${e.n} pages now.`, "Rescan it to see how the new one scores next to yours.");
    else if (e.kind === "title") add(`${hostOf(o)}:title:${on(e.t)}`, 40, `${who} changed its homepage title`, `Was “${e.from}”, now “${e.to}”. That's often the search they're going after.`, "If you want that search too, check that your own title says it.");
  }
  if (area?.was) {
    const p = passedYou(area);
    if (p.length) add(`passed:${on(area.t)}`, 82, p.length === 1 ? `${p[0].name} passed you in ${listOf(p[0].towns, 2)}` : `${p.length} competitors passed you`, p.map((x) => `${x.name}: ${listOf(x.towns, 3)}`).slice(0, 3).join(". ") + ".", "Scan the area again in a few days. If it holds, ask your latest customers in those towns for a Google review.");
    const g = reviewGains(area), fast = (g?.rows || []).filter((r) => r.gain >= 3 && r.gain > (g.mine ?? 0));
    if (fast.length) add(`reviews:${on(area.t)}`, 64, `${fast[0].name} got ${fast[0].gain} new reviews`, `In ${g.days} day${g.days === 1 ? "" : "s"}${g.mine != null ? `; you got ${g.mine > 0 ? g.mine : "none"}` : ""}.${fast.length > 1 ? ` Also: ${listOf(fast.slice(1).map((r) => `${r.name} +${r.gain}`), 3)}.` : ""}`, "Text your review link to every customer whose job you finished this week.");
  }
  return out;
}

// ---------------------------------------------------------------- the log: what happened, kept for the monthly report
/** Add what's new among a business's moves to its log. Returns the new log, or null when nothing is new. */
export function logMoves(log, moves, now = Date.now()) {
  const have = new Set((log || []).map((x) => x.id));
  const fresh = moves.filter((m) => m.kind !== "do" && !have.has(m.id)).map((m) => { const d = m.id.match(/(\d{4}-\d{2}-\d{2})$/)?.[1]; return { t: d ? d + "T12:00:00.000Z" : new Date(now).toISOString(), id: m.id, kind: m.kind, title: m.title, why: m.why }; });
  return fresh.length ? [...(log || []), ...fresh].sort((a, b) => a.t.localeCompare(b.t)).slice(-400) : null;
}
