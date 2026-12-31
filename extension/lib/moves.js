/**
 * Next moves: what changed for a business since the scan before, and what to do about it, worked out from what is
 * already saved (scans, area map, keyword positions, AI answers). Nothing is fetched and nothing is guessed: a move
 * always names the measurement behind it. Shared by the phone app and the extension.
 *
 * A move: { id, kind, weight, title, why, how }. kind: "alert" (got worse), "rival" (a competitor did something), "do" (worth doing
 * next), "win" (got better). id stays the same while the same thing is true, so "Done" and "Later" can hide it; it changes when the
 * thing happens again.
 */
import { factsOf, spotOf } from "./bestareas.js";
import { SITE_CHECKS } from "./siterate.js";
import { checkById } from "./rubric.js";
import { gscMoves, lastMonth } from "./gsc.js";
import { reviewsIn, rivalMoves } from "./rivals.js";
import { upgradeArea } from "./localscan.js";
import { settling } from "./gupdates.js";

const DAY = 864e5;
const listOf = (xs) => (xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);
const some = (xs, n = 3) => (xs.length > n ? `${xs.slice(0, n).join(", ")} and ${xs.length - n} more` : listOf(xs));
const names = (r) => r.name || SITE_CHECKS[r.id]?.name || checkById[r.id]?.name || r.id;
const bad = (r) => r.ratio != null && r.ratio < 0.5;
const good = (r) => r.ratio != null && r.ratio >= 0.999;

/** What to remember of a scan when the next one replaces it: enough to say what broke and what got fixed. */
export const scanMark = (scan) => (scan?.scores ? { t: scan.page?.scannedAt || null, overall: scan.scores.overall ?? null, rubric: scan.rubricVersion || null,
  checks: Object.fromEntries((scan.results || []).filter((r) => r.ratio != null).map((r) => [r.id, Math.round(r.ratio * 100) / 100])) } : null);

/** What to remember of an area map: each town's spot, where it was read, and the searches it was for. */
export const areaMark = (a) => (a?.towns ? { t: a.t, ...(a.biz ? { biz: 1 } : {}), searches: a.searches || [a.keyword], ...reviewsIn(a),
  towns: Object.fromEntries(a.towns.filter((t) => t.read).map((t) => [t.label, { rank: t.rank || null, src: t.src ? "google" : "maps", via: !!t.viaMaps, above: t.above || [] }])) } : null);

/**
 * What the next scan is compared with: the one it replaces. A second scan within half a day (to fill gaps, or right
 * after a fix) keeps the older comparison, so what changed since last week isn't lost.
 */
export const keepWas = (old, mark) => (old?.was && mark?.t && Date.now() - Date.parse(mark.t) < DAY / 2 ? old.was : mark);

const sameSearches = (a, b) => { const k = (x) => [...(x || [])].map((s) => String(s).toLowerCase()).sort().join("|"); return k(a) === k(b); };

/**
 * Towns whose spot moved between two area maps. Compared only when both were read the same way (Google with Google,
 * Maps with Maps) for the same searches: otherwise a different number says nothing about the ranking.
 */
export function townMoves(area, was = area?.was) {
  const out = { down: [], up: [] };
  if (!area?.towns || !was?.towns || !sameSearches(area.searches || [area.keyword], was.searches)) return out;
  // Places used to count forums and directories too: a map counted that way can't be compared with one that doesn't.
  if (!!area.biz !== !!was.biz && area.towns.some((t) => t.src)) return out;
  for (const t of area.towns) {
    const w = was.towns[t.label];
    if (!w || !t.read || w.src !== (t.src ? "google" : "maps")) continue;
    // On Google's own page one before, only on Maps (or nowhere) now: off page one, whatever the Maps number is.
    const now = t.viaMaps ? null : t.rank || null, then = w.via ? null : w.rank;
    if (now === then) continue;
    const row = { label: t.label, from: then, to: now, src: w.src, above: t.above || [] };
    const worse = then != null && (now == null || now > then), size = Math.abs((now ?? 12) - (then ?? 12));
    // One or two places is everyday movement, unless it's in or out of the top 3 (or off the top spot).
    const edge = (then === 1) !== (now === 1) || (then != null && then <= 3) !== (now != null && now <= 3);
    if (size >= 3 || edge) out[worse ? "down" : "up"].push(row);
  }
  return out;
}
const spot = (n, src) => (n == null ? (src === "google" ? "off page one" : "not found") : `#${n}`);
const moved = (r) => `${r.label} (${spot(r.from, r.src)} to ${spot(r.to, r.src)})`;

/** Checks that passed on the scan before and clearly fail now, or the other way round. Needs the same rubric version. */
export function checkMoves(scan, was = scan?.was) {
  const out = { broke: [], fixed: [] };
  if (!scan?.results || !was?.checks || (was.rubric && scan.rubricVersion && was.rubric !== scan.rubricVersion)) return out;
  for (const r of scan.results) {
    const w = was.checks[r.id];
    if (w == null || r.ratio == null) continue;
    if (w >= 0.999 && bad(r)) out.broke.push(r); else if (w < 0.5 && good(r)) out.fixed.push(r);
  }
  const by = (a, b) => (b.gain || b.weight || 0) - (a.gain || a.weight || 0);
  out.broke.sort(by); out.fixed.sort(by);
  return out;
}

/** The newest and the one-before reading of each tracked keyword. */
function keywordMoves(rows, keywords, at) {
  const out = [];
  for (const q of keywords || []) {
    const xs = (rows || []).filter((r) => r.q === q), now = xs.at(-1), then = xs.at(-2);
    if (!now || !then || at - Date.parse(now.t) > 30 * 864e5) continue; // a month-old reading isn't news
    const a = then.pos ?? null, b = now.pos ?? null;
    if (a != null && a <= 10 && (b == null || b - a >= 3 || (a <= 3 && b > 3))) out.push({ q, from: a, to: b, t: now.t, down: true });
    else if (b != null && b <= 10 && (a == null || a - b >= 3 || (b <= 3 && a > 3))) out.push({ q, from: a, to: b, t: now.t, down: false });
  }
  return out;
}

/**
 * Every move for one business, most important first.
 * d: { site: { name, origin, keywords, role }, scan, trend, area, kwpos, ai, biz, watch, gsc, rivals, now }. Anything missing is skipped.
 * watch: what the site watch (lib/watch.js) found wrong right now, if anything.
 */
export function movesFor(d) {
  const { site, scan = null, trend = [], area = null, kwpos = [], ai = null, biz = {}, watch = null, gsc = null, rivals = null, updates = null, suggest = null, best = null, now = Date.now() } = d;
  upgradeArea(area);
  const out = [], add = (kind, key, weight, title, why, how = "") => out.push({ id: `${site.origin}|${key}`, origin: site.origin, site: site.name, kind, weight, title, why, how });
  const age = (t) => (t ? (now - Date.parse(t)) / DAY : Infinity), at = (t) => String(t || "").slice(0, 10);
  const day = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  if (watch?.problem) add("alert", `watch:${watch.problem}:${watch.since || 0}`, 100, watch.title ? watch.title[0].toUpperCase() + watch.title.slice(1) : "The website has a problem", `${watch.text || ""} Seen ${at(new Date(watch.since || now).toISOString())}.`.trim());

  // ---- Google Search Console and competitors
  for (const m of [...gscMoves(gsc), ...rivalMoves({ rivals, area, now })]) add(m.kind, m.key, m.weight, m.title, m.why, m.how);
  if (suggest?.length) add("do", "suggest:" + suggest.map((x) => x.name).sort().join(",").toLowerCase(), 62, suggest.length === 1 ? "Is this your biggest competitor?" : "Are these your biggest competitors?",
    suggest.map((x) => `${x.name} (${(x.why[0] || "shows up in the same searches").replace(/^[AS](?=bove|hows)/, (c) => c.toLowerCase())})`).join(", ") + ".", "Open Competitors: track the right ones to be told when they change something, and mark the rest as not a competitor.");
  // ---- a client's report for last month, once Google's numbers for it are in
  const today = new Date(now).toISOString().slice(0, 10), dom = +today.slice(8);
  if (site.role === "client" && dom >= 4 && dom <= 18) {
    const mo = lastMonth(today), name = new Date(mo + "-15").toLocaleDateString("en-US", { month: "long" });
    if (trend.some((p) => at(p.t).slice(0, 7) <= mo) || gsc?.days?.some((x) => x[0].startsWith(mo))) add("do", `month:${mo}`, 73, `${name}'s report is ready to send`, "Clicks, rankings, what was won, what competitors did and what comes next, on a few pages.", "Press Monthly report, read it through, add a note and send it.");
  }

  // ---- the website
  const cm = checkMoves(scan);
  if (cm.broke.length) {
    const worst = cm.broke[0];
    add("alert", `broke:${at(scan.page?.scannedAt)}`, 95, `${cm.broke.length === 1 ? "Something" : `${cm.broke.length} things`} on the website broke`,
      `Passed last scan, failing now: ${some(cm.broke.map(names))}.${worst.detail ? ` ${names(worst)}: ${worst.detail}` : ""}`, "Copy the fix prompt. If you changed the site this week, start with that change.");
  } else {
    const a = trend.at(-2), b = trend.at(-1);
    // The same rubric on both scans: a score that moved because the checks changed isn't news about the site.
    if (a && b && a.overall != null && a.overall - b.overall >= 5 && !(scan?.was?.rubric && scan.rubricVersion !== scan.was.rubric))
      add("alert", `score:${at(b.t)}`, 80, `Website score fell from ${a.overall} to ${b.overall}`, `Between ${day(a.t)} and ${day(b.t)}.`, "Open Top fixes to see what is costing the most points now.");
  }
  if (cm.fixed.length) add("win", `fixed:${at(scan.page?.scannedAt)}`, 30, `${cm.fixed.length} website fix${cm.fixed.length === 1 ? "" : "es"} worked`, `Failing last scan, passing now: ${some(cm.fixed.map(names))}.`);

  // ---- where it ranks
  const tm = townMoves(area);
  if (tm.down.length) {
    const rivals = [...new Set(tm.down.flatMap((r) => r.above))].slice(0, 2);
    add("alert", `down:${at(area.t)}`, 90, `Lower on Google in ${tm.down.length === 1 ? tm.down[0].label : `${tm.down.length} towns`}`,
      `${some(tm.down.map(moved))}.${rivals.length ? ` Above you now: ${listOf(rivals)}.` : ""}`, "Scan the area again in a day or two: Google moves around. If it holds, the town's page and new reviews from there are the first things to work on.");
  }
  if (tm.up.length) add("win", `up:${at(area.t)}`, 40, `Higher on Google in ${tm.up.length === 1 ? tm.up[0].label : `${tm.up.length} towns`}`, `${some(tm.up.map(moved))}.`);
  if (area?.towns) {
    const fell = new Set(tm.down.map((r) => r.label)), onGoogle = area.towns.filter((t) => t.read && t.src && !t.viaMaps && !fell.has(t.label));
    const close = onGoogle.filter((t) => t.rank >= 2 && t.rank <= 5).sort((x, y) => x.rank - y.rank || (y.pop || 0) - (x.pop || 0));
    if (close.length) {
      const t = close[0], who = (t.above || [])[0];
      add("do", `close:${t.label}`, 70, `${t.label}: you're #${t.rank}, close to the top`, `${who ? `${who} is above you. ` : ""}${close.length > 1 ? `Also close: ${some(close.slice(1).map((x) => `${x.label} #${x.rank}`))}. ` : ""}Moving up a few places here is quicker than starting in a new town.`,
        `Add a finished job in ${t.label.split(",")[0]} to the website (photos, what was done, the neighborhood), link to it from the homepage, and ask that customer for a Google review.`);
    }
    const served = new Set([...(biz.areas || []), ...(biz.locations || [])].map((x) => String(x).split(",")[0].trim().toLowerCase()));
    const gone = area.towns.filter((t) => t.read && (!t.rank || t.viaMaps) && t.src && !fell.has(t.label) && served.has(t.label.split(",")[0].trim().toLowerCase()));
    if (gone.length) add("do", `gone:${gone.map((t) => t.label.split(",")[0]).sort().join("+")}`, 60, `Not on Google's first page in ${gone.length === 1 ? gone[0].label : `${gone.length} towns you serve`}`,
      `${some(gone.map((t) => t.label))}. The website says you work there.`, "Give each one its own useful page: real jobs there, photos, prices and answers for that town. Don't copy one page and swap the town name; Google treats that as spam.");
  }

  // ---- the best area you haven't won
  if (best?.areas?.length && area?.towns) {
    const a = best.areas.slice(0, 8).map((x) => ({ x, s: spotOf(x, area) })).find(({ s }) => s && !(s.rank && s.rank <= 3));
    if (a && !out.some((m) => m.title.startsWith(a.x.label))) add("do", `best:${a.s.town}`, 63, `${a.s.town}: worth winning, ${a.s.rank ? `you're #${a.s.rank}` : "you're not on page one"}`,
      `One of your best areas: ${factsOf(a.x, best.goal)}.`, `Put a finished job from ${a.s.town.split(",")[0]} on the website first, then ask that customer for a review.`);
  }

  // ---- keywords checked one by one
  const km = keywordMoves(kwpos, site.keywords, now), kd = km.filter((k) => k.down), ku = km.filter((k) => !k.down);
  const kline = (k) => `“${k.q}” (${spot(k.from, "google")} to ${spot(k.to, "google")})`;
  if (kd.length) add("alert", `kw:${at(kd[0].t)}`, 85, `${kd.length === 1 ? "A keyword" : `${kd.length} keywords`} dropped`, `${some(kd.map(kline))}.`, "Open Keywords: it shows the page that ranks and what the ones above it do better.");
  if (ku.length) add("win", `kwup:${at(ku[0].t)}`, 35, `${ku.length === 1 ? "A keyword" : `${ku.length} keywords`} climbed`, `${some(ku.map(kline))}.`);

  // ---- AI answers
  const rows = ai?.rows || [];
  if (rows.length) {
    const mine = rows.filter((r) => (r.mentioned || []).some((m) => m.origin === site.origin)), miss = rows.filter((r) => !mine.includes(r));
    const lost = miss.filter((r) => r.was);
    const cited = [...miss.flatMap((r) => r.others || []).reduce((m, h) => m.set(h, (m.get(h) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).map(([h]) => h).slice(0, 3);
    if (miss.length) add("do", `ai:${miss.map((r) => r.q).sort().join("+")}`, miss.length === rows.length ? 65 : 50, mine.length ? `ChatGPT leaves you out of ${miss.length} of ${rows.length} questions` : "ChatGPT doesn't recommend you yet",
      `${some(miss.map((r) => `“${r.q}”`), 2)}.${lost.length ? ` It named you last time for ${lost.length === 1 ? "one of these" : `${lost.length} of these`}.` : ""}${cited.length ? ` It used ${listOf(cited)}.` : ""}`,
      cited.length ? "Get your business listed, with reviews, on the sites it used. Those are where its answer came from." : "Put a short, plain answer to each question on the website: what you do, where, and what it costs.");
  }

  // ---- the best website fix, and what hasn't been measured
  const fix = (scan?.results || []).filter((r) => r.ratio != null && r.ratio < 0.999 && r.cat !== "info" && (r.gain || 0) >= 1).sort((a, b) => b.gain - a.gain)[0];
  if (fix && !cm.broke.includes(fix)) add("do", `fix:${fix.id}`, 45 + Math.min(20, fix.gain * 2), `Best website fix: ${names(fix)}`, `Worth about ${Math.round(fix.gain * 10) / 10} points.${fix.detail ? ` ${fix.detail}` : ""}`, "It's first in the fix prompt.");
  if (!scan) add("do", "scan", 75, "Scan the website", "It hasn't been rated yet, so there is nothing to compare or fix.", "Press Scan the site.");
  else if (age(scan.page?.scannedAt) > 30) add("do", `rescan:${at(scan.page?.scannedAt)}`, 42, "Rescan the website", `The last scan is ${Math.floor(age(scan.page.scannedAt))} days old, so anything that broke since isn't showing.`);
  if (area && age(area.t) > 30) add("do", `rearea:${at(area.t)}`, 41, "Scan the area again", `The map is ${Math.floor(age(area.t))} days old. A new one shows which towns moved.`);
  // ---- a Google core update: said once, and next to every drop it could explain
  const g = settling(updates, now);
  if (g) {
    const when = g.end ? `It finished ${day(g.end + "T12:00")}` : `It started ${day(g.start + "T12:00")} and is still rolling out`, name = g.name.replace(/^\w+ \d{4} /, "");
    const ranks = out.filter((m) => m.kind === "alert" && /^(down|kw|gsc)/.test(m.id.split("|")[1]));
    for (const m of ranks) m.how = `Google's ${name} may be behind this. ${when}: compare again ${g.until ? `after ${day(new Date(g.until))}` : "a week after it ends"} before changing pages. ${m.how}`;
    add("do", `google:${g.name}:${g.end ? "done" : "on"}`, ranks.length ? 89 : 44, g.end ? `Google just finished its ${name}` : `Google is rolling out a ${name}`,
      `${when}. Spots move for everyone during one${ranks.length ? ", so yours may too" : ""}.`, "Don't rewrite pages because of a drop this week. Keep adding real jobs, photos and reviews, and compare again a week after it ends.");
  }
  return out.sort((a, b) => b.weight - a.weight);
}

/** Hide moves marked Done (for good, while the same thing is true) or Later (until then). hidden: { id: untilMs }. */
export const visibleMoves = (moves, hidden = {}, now = Date.now()) => moves.filter((m) => !(hidden[m.id] > now));
export const LATER = 7 * DAY, DONE = 60 * DAY;
/** Hidden list with this move added and old entries dropped. */
export const hideMove = (hidden, id, ms, now = Date.now()) => ({ ...Object.fromEntries(Object.entries(hidden || {}).filter(([, t]) => t > now)), [id]: now + ms });

/** One line for a notification: what got worse first, else what got better, else null (nothing worth a buzz). */
/**
 * The moves that haven't been announced yet. told: { id: when it was last true } (or a list of ids). One that goes away
 * and comes back within two weeks isn't news again. Returns { fresh, told }: save told.
 */
export function freshMoves(moves, told = null, now = Date.now()) {
  const was = Array.isArray(told) ? Object.fromEntries(told.map((id) => [id, now])) : told || {};
  const next = Object.fromEntries(Object.entries(was).filter(([, t]) => now - t < 14 * 864e5));
  const fresh = moves.filter((m) => !(m.id in next));
  for (const m of moves) next[m.id] = now;
  return { fresh, told: next };
}
export function newsLine(moves) {
  const a = moves.filter((m) => m.kind === "alert"), c = moves.filter((m) => m.kind === "rival"), w = moves.filter((m) => m.kind === "win"), pick = a.length ? [...a, ...c] : c.length ? c : w;
  if (!pick.length) return null;
  const multi = new Set(moves.map((m) => m.origin)).size > 1;
  return { bad: a.length > 0, title: a.length ? `${a.length} thing${a.length === 1 ? "" : "s"} got worse` : c.length ? "Competitors made a move" : "Good news", body: pick.slice(0, 3).map((m) => (multi ? `${m.site}: ` : "") + m.title).join(". ") + "." };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const LABEL = { alert: "Got worse", rival: "Competitor", do: "Do next", win: "Got better" };
/** The list as HTML. Buttons carry data-mvcopy, data-mvdone / data-mvlater (the move's id) and data-open (the business). */
export function movesHtml(moves, { max = 4, sites = false, prompts = true, title = "Next moves" } = {}) {
  if (!moves.length) return "";
  const row = (m) => `<li class="mv mv-${m.kind}"><div class="mvh"><span class="mvk">${LABEL[m.kind]}</span>${sites ? `<button class="linkish" data-open="${esc(m.origin)}">${esc(m.site)}</button>` : ""}</div>
    <b>${esc(m.title)}</b><p>${esc(m.why)}</p>${m.how ? `<p class="mvhow">${esc(m.how)}</p>` : ""}
    <div class="mvb">${m.kind === "win" || !prompts ? "" : `<button class="linkish mvcopy" data-mvcopy="${esc(m.id)}">Copy prompt</button>`}<button class="linkish" data-mvdone="${esc(m.id)}">${m.kind === "do" ? "Done" : "Got it"}</button>${m.kind === "win" ? "" : `<button class="linkish" data-mvlater="${esc(m.id)}">Remind me in a week</button>`}</div></li>`;
  const top = moves.slice(0, max), rest = moves.slice(max);
  return `<section class="moves" aria-label="${esc(title)}"><h2 class="sec">${esc(title)} <small>${moves.length}</small></h2><ul>${top.map(row).join("")}</ul>${rest.length ? `<details class="fold"><summary>${rest.length} more</summary><ul>${rest.map(row).join("")}</ul></details>` : ""}</section>`;
}
