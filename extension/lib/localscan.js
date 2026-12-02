/**
 * Area scan: where a business shows up on Google Search (and on Google Maps) across the towns around it, and who it's
 * up against.
 *  - Google Search first: in each town, Google is searched for "<what it does> <town>" (and the business's own
 *    keywords). Its website's place in the results and its place in the map box of 3 are recorded, with the results as
 *    proof. That is the town's rank: most customers search Google, not the Maps app.
 *  - Towns: its own town, the areas it serves, and the towns and cities around it (OpenStreetMap), across county and
 *    state lines, spread out so the map covers the area.
 *  - In each town, Google Maps is searched for "<what it does> <town>", the way a customer there would. Its position
 *    in that list (1–40) is recorded, with who ranks above it. Where it isn't in that list, the other ways customers
 *    search are tried too (its Google category, its main services, "near <town>"), and the best position counts, with
 *    the search that found it. One search missing it doesn't mean the town doesn't see it.
 *  - Past the edge: when it shows up in the outer towns, the scan keeps going outward (up to about 130 km, across
 *    state lines) until a ring of towns no longer shows it.
 *  - Competitors: every business in those lists in the same line of work (by its Google category), ranked by how often
 *    and how high it shows up. The top ones' websites are rated (Overall, SEO, AEO, GEO).
 * Maps results depend on the town searched, not on where the phone is, because the town is in the search.
 */
import { namesBusiness, distanceKm } from "./business.js";
import { sameDomain, terms } from "./compete.js";
import { geocode, placeOf } from "./map.js";

const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
// Words a category shares with almost every other one: they don't make two businesses rivals.
const GENERIC = new Set("contractor contractors service services company store shop business agency center centre supplier dealer designer consultant professional office".split(" "));
const stem = (w) => w.slice(0, 5);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const originOf = (u) => { try { return new URL(u).origin; } catch { return null; } };

let TOWNS = null;
/** The US and Canadian towns list that ships with the app (towns.txt, from GeoNames): [{ name, state, lat, lng, pop }]. */
async function townList() {
  if (!TOWNS) {
    const text = await (await fetch(new URL("./towns.txt", import.meta.url))).text();
    TOWNS = text.split("\n").filter((l) => l && l[0] !== "#").map((l) => { const [name, state, lat, lng, pop] = l.split("|"); return { name, state, lat: +lat, lng: +lng, pop: +pop }; });
  }
  return TOWNS;
}

/**
 * Towns and cities within radiusKm of a place, biggest first: [{ name, state, lat, lng, km, pop }]. From the list that
 * ships with the app (US and Canada), so it needs no server; elsewhere, from OpenStreetMap.
 */
export async function townsAround(center, radiusKm = 45) {
  const near = (await townList().catch(() => [])).map((t) => ({ ...t, km: distanceKm(center, t) })).filter((t) => t.km <= radiusKm);
  if (near.length >= 3) return near.sort((a, b) => b.pop - a.pop);
  const q = `[out:json][timeout:25];(node["place"~"^(city|town)$"](around:${Math.round(radiusKm * 1000)},${center.lat},${center.lng}););out body 80;`;
  // The public servers turn away bursts: try the next one.
  let data = null, last = "";
  for (const url of OVERPASS) {
    try {
      const res = await fetch(url, { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(30000) });
      if (res.ok) { data = await res.json(); break; }
      last = String(res.status);
    } catch (e) { last = String(e.message || e); }
  }
  if (!data) throw new Error(`Town lookup failed (${last})`);
  const { elements = [] } = data;
  return elements.filter((e) => e.tags?.name).map((e) => ({ name: e.tags.name, lat: e.lat, lng: e.lon, km: distanceKm(center, { lat: e.lat, lng: e.lon }),
    pop: +String(e.tags.population || "").replace(/\D/g, "") || (e.tags.place === "city" ? 50000 : 5000) }))
    .sort((a, b) => b.pop - a.pop);
}

/** Pick up to n places spread out over the area: each next one is the farthest from those already picked (bigger towns first on ties). */
export function spread(places, n, picked = []) {
  const out = [...picked], pool = places.filter((p) => !out.some((o) => distanceKm(o, p) < 6));
  while (out.length < n && pool.length) {
    let best = 0, bestD = -1;
    // Room around it counts up to 20 km; past that, the bigger town (more people searching) wins.
    pool.forEach((p, i) => { const d = Math.min(...out.map((o) => distanceKm(o, p)), 20) + 8 * Math.log10(p.pop || 1000); if (d > bestD) { bestD = d; best = i; } });
    const [p] = pool.splice(best, 1);
    out.push(p);
    for (let i = pool.length - 1; i >= 0; i--) if (distanceKm(p, pool[i]) < 6) pool.splice(i, 1);
  }
  return out;
}

const STATES = "al|ak|az|ar|ca|co|ct|de|dc|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy|"
  + "pennsylvania|maryland|new jersey|delaware|new york|virginia|west virginia|ohio";
/**
 * A tracked keyword without its place, so it can be searched in any town: "govee light installer york pa" becomes
 * "govee light installer". Drops "near me", "in <place>", zip codes, state names and the business's own town.
 */
export function coreKeyword(k, biz = {}) {
  let s = ` ${String(k || "").toLowerCase().replace(/[^\p{L}\p{N}&' -]+/gu, " ")} `;
  const towns = [biz.city, ...(biz.locations || []), ...(biz.areas || [])].map((x) => String(x || "").split(",")[0].trim().toLowerCase()).filter((x) => x.length > 2);
  s = s.replace(/\s(near me|near|nearby|close to me|in my area)\s/g, " ").replace(/\s(in|around)\s.*$/, " ").replace(/\s\d{5}\s/g, " ");
  for (const t of towns) s = s.split(` ${t} `).join(" ");
  s = s.replace(new RegExp(`\\s(${STATES})(?=\\s)`, "g"), " ");
  return s.replace(/\s+/g, " ").trim();
}

/**
 * The searches customers in a town make for this business, best guesses first: "<keyword> <town>", the business's
 * own tracked keywords (without their place), its Google category and main services, then "<keyword> near <town>".
 * Each different, up to max.
 */
export function searchesFor(keyword, biz, label, max = 8, also = []) {
  const seen = new Set([keyword.toLowerCase()]), out = [];
  for (const x of [...also.map((k) => coreKeyword(k, biz)), biz.category, ...(biz.services || [])]) {
    const v = String(x || "").trim();
    if (v && v.length >= 3 && v.length <= 50 && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(`${v} ${label}`); }
  }
  return [`${keyword} ${label}`, ...out.slice(0, Math.max(0, max - 2)), `${keyword} near ${label}`].slice(0, max);
}

/** Is a Maps entry this business? Its name, or its website. */
const isMe = (p, biz) => (p.website && biz.origin && sameDomain(p.website, biz.origin))
  || [biz.name, ...(biz.altNames || [])].filter(Boolean).some((n) => namesBusiness(p.name, n) || namesBusiness(n, p.name));

/** Do two Google categories (or a category and what the business sells) name the same line of work? */
export function sameTrade(category, words) {
  const mine = terms(category || "").filter((w) => !GENERIC.has(w)).map(stem);
  return mine.some((w) => words.has(w));
}

/**
 * Run the area scan. searchMaps(q) returns readGoogle() of a Google Maps search (a list in .places, or one place in
 * .business). rate(origin) rates a website ({ scores }). Returns { t, keyword, home, towns, competitors, dropped }.
 * onProgress(text, { done, total }): steps done and an estimate of all steps (a Maps search is 1, a website rating 3),
 * for a progress bar and the time left. The total grows when the scan goes further out.
 */
export async function scanArea({ biz, keyword, searchMaps, rate = null, maxTowns = 10, radiusKm = 50, maxRated = 6, tries = 4, also = [], searchGoogle = null, webTries = 2, maxRings = 2, ringTowns = 6, onProgress = () => {} }) {
  keyword = (keyword || biz.category || "").trim();
  if (!keyword) throw new Error("Add what the business does (for example: roofing contractor) first.");
  const base = (biz.locations || [])[0] || biz.city || "";
  if (!base) throw new Error("Add the town the business is in first.");
  // Steps: each Maps search, and each website rated (about three searches' time). A town not searched yet counts as
  // the average searches a town has taken so far (2 before any).
  let done = 0, searchesDone = 0, townsDone = 0, ratePlan = rate ? maxRated : 0, rateDone = 0;
  const say = (text) => {
    const left = towns.length - townsDone, per = townsDone ? searchesDone / townsDone : 1.5 + (searchGoogle && !webOff ? 1 : 0);
    onProgress(text, { done, total: Math.max(done + 1, Math.round(searchesDone + left * per + (ratePlan - rateDone) * 3 + (inTown || 0))) });
  };
  let towns = [], inTown = 0, webOff = false, webMiss = 0;
  onProgress(`Finding ${base} on the map…`, { done: 0, total: 0 });
  const home = await geocode(base);
  if (!home) throw new Error(`Couldn't find ${base} on the map. Write it as "Town, ST".`);
  const state = base.match(/,\s*([A-Z]{2})\b/)?.[1] || "";

  // The towns: home, the areas it serves, then the biggest towns around, spread out.
  onProgress("Finding the towns around you…", { done: 0, total: 0 });
  const served = [];
  for (const a of (biz.areas || []).filter((x) => !/county|region|state|^[A-Z]{2}$/i.test(x)).slice(0, 3)) {
    const g = await geocode(/,\s*[A-Z]{2}\b/.test(a) || !state ? a : `${a}, ${state}`).catch(() => null);
    if (g && distanceKm(home, g) <= radiusKm * 1.5) served.push({ name: a.split(",")[0].trim(), lat: g.lat, lng: g.lng, km: distanceKm(home, g), pop: 1e6, served: true });
  }
  const around = await townsAround(home, radiusKm).catch(() => []);
  const picked = spread(around, maxTowns, [{ name: base.split(",")[0].trim(), lat: home.lat, lng: home.lng, km: 0, pop: 1e7, home: true }, ...served]);
  // Each town's county and state, so a result across a line stands out.
  const addTowns = async (list, ring) => {
    for (const t of list) {
      const at = await placeOf(t.lat, t.lng).catch(() => null);
      const st = at?.state || t.state || state;
      towns.push({ ...t, km: Math.round(t.km), county: at?.county || null, state: st, label: `${t.name}${st ? `, ${st}` : ""}`, otherState: !!(state && st && st !== state), ...(ring ? { ring } : {}) });
    }
  };
  await addTowns(picked, 0);

  // Search one town on Google Maps: the main search first; where it isn't near the top, the other searches. Best position wins.
  const seen = new Map();
  const searchTown = async (t, n) => {
    const qs = searchesFor(keyword, biz, t.label, tries, also);
    let best = null;
    t.tried = []; t.results = [];
    for (const [j, q] of qs.entries()) {
      say(`Searching Google Maps for “${q}” (town ${n} of ${towns.length}${j ? `, search ${j + 1}` : ""})…`);
      const r = await searchMaps(q).catch(() => null);
      done++; searchesDone++; inTown = 0;
      const places = r?.places?.length ? r.places : r?.business ? [{ ...r.business, position: 1 }] : [];
      // Read only when places (or the one place) were really read: a list that couldn't be parsed is unknown, not 0.
      const read = !!(r && !r.blocked && (r.places?.length || r.business));
      const mine = places.find((p) => isMe(p, biz));
      if (read) t.tried.push(q);
      // Proof: what Maps listed for this search (up to 20 places, and yours wherever it was), so the town can be checked.
      t.results.push({ q, read, rank: mine ? mine.position : null, count: read ? places.length : null, one: !!(r?.business && !r?.places?.length),
        why: read ? "" : r?.blocked ? "Google asked for a robot check" : "Maps couldn't be read",
        list: places.filter((p, k) => k < 20 || p === mine).map((p) => ({ n: p.name, p: p.position, ...(p.rating != null ? { r: p.rating } : {}), ...(p.reviews != null ? { v: p.reviews } : {}),
          ...(p.website ? { w: hostOf(p.website) } : {}), ...(p === mine ? { me: 1 } : {}) })) });
      if (j === 0 || (read && (!best.read || (mine && (!best.mine || mine.position < best.mine.position))))) best = { q, read, places, mine };
      // Competitors come from the main search only, so every town counts the same way.
      if (j === 0) for (const p of places) {
        if (isMe(p, biz)) continue;
        // The same business twice (with and without its website, or a second listing) counts once.
        const key = (p.website && hostOf(p.website)) || p.name.toLowerCase();
        const twin = seen.get(key) || [...seen.values()].find((x) => namesBusiness(x.name, p.name) || namesBusiness(p.name, x.name));
        if (twin && !p.website) { twin.hits.push({ town: t.label, pos: p.position }); continue; }
        if (twin && !twin.website) { seen.delete([...seen.entries()].find(([, v]) => v === twin)[0]); Object.assign(twin, { website: p.website, origin: originOf(p.website) }); twin.hits.push({ town: t.label, pos: p.position }); seen.set(key, twin); continue; }
        const c = seen.get(key) || { name: p.name, website: p.website || null, origin: p.website ? originOf(p.website) : null, category: p.category || null, rating: p.rating ?? null,
          reviews: p.reviews ?? null, lat: p.lat ?? null, lng: p.lng ?? null, address: p.address || null, hits: [] };
        c.hits.push({ town: t.label, pos: p.position });
        seen.set(key, c);
      }
      if (best.mine && best.mine.position === 1) break; // #1 already: no other search can do better
      if (j === 0 && !read) break;                      // Maps couldn't be read (a robot check): don't hammer it
    }
    townsDone++;
    t.q = best.q; t.read = best.read; t.count = best.read ? best.places.length : null;
    t.rank = best.mine ? best.mine.position : null;
    t.ahead = best.places.filter((p) => !isMe(p, biz) && (!best.mine || p.position < best.mine.position)).map((p) => p.name);
    if (searchGoogle && !webOff) await searchWeb(t, n, qs);
  };

  // Search one town on Google Search, the way most customers look: the same searches, up to webTries, until #1.
  // A town's spot is the best of its website's place in the results and its place in the map box. The Maps rank moves
  // to t.maps, kept as a second number.
  const searchWeb = async (t, n, qs) => {
    let best = null;
    const results = [];
    for (const [j, q] of qs.slice(0, webTries).entries()) {
      say(`Searching Google for “${q}” (town ${n} of ${towns.length}${j ? `, search ${j + 1}` : ""})…`);
      const s = await searchGoogle(q).catch(() => null);
      done++; searchesDone++;
      const read = !!(s && !s.blocked && Array.isArray(s.organic) && s.organic.length);
      const org = read ? s.organic : [], box = read ? s.local || [] : [];
      const hit = biz.origin ? org.find((o) => sameDomain(o.url, biz.origin)) : null;
      const site = hit ? hit.position : null, pack = box.findIndex((m) => isMe(m, biz)) + 1 || null;
      const spot = Math.min(site || 99, pack || 99) < 99 ? Math.min(site || 99, pack || 99) : null;
      results.push({ q, read, rank: spot, site, pack, count: read ? org.length : null, why: read ? "" : s?.blocked ? "Google asked for a robot check" : "Google couldn't be read",
        list: org.filter((o, k) => k < 10 || o === hit).map((o) => ({ p: o.position, n: String(o.title || "").slice(0, 100), w: hostOf(o.url), ...(o === hit ? { me: 1 } : {}) })),
        box: box.map((m) => ({ n: m.name, ...(m.rating != null ? { r: m.rating } : {}), ...(isMe(m, biz) ? { me: 1 } : {}) })) });
      const r = { q, read, site, pack, spot, org, box };
      if (j === 0 || (read && (!best.read || (spot && (!best.spot || spot < best.spot))))) best = r;
      if (best.spot === 1) break;
      if (j === 0 && !read) break; // Google couldn't be read (a robot check): don't hammer it
    }
    // Google couldn't be read: the town keeps its Maps rank, marked so. Two towns in a row unread (Google is asking for
    // a robot check): the rest of the scan uses Maps only, instead of waiting on Google in every town.
    if (!best.read) {
      t.web = { read: false, why: results[0]?.why || "Google couldn't be read" };
      if (++webMiss >= 2) webOff = true;
      return;
    }
    webMiss = 0;
    t.maps = { rank: t.rank, q: t.q, read: t.read, count: t.count, results: t.results, tried: t.tried };
    t.src = "google";
    t.q = best.q; t.read = best.read; t.rank = best.spot; t.site = best.site; t.pack = best.pack;
    t.count = best.read ? best.org.length : null; t.results = results; t.tried = results.filter((r) => r.read).map((r) => r.q);
    // Above you: the map box businesses listed before you (all 3 when you're not in it); none when you're #1.
    t.ahead = best.spot === 1 ? [] : best.box.filter((m) => !isMe(m, biz)).slice(0, best.pack ? best.pack - 1 : 3).map((m) => m.name);
  };
  for (const [i, t] of towns.entries()) await searchTown(t, i + 1);

  // Past the edge: while it shows up in the outer towns, search a ring of towns further out, toward where it showed up.
  let reach = radiusKm;
  for (let ring = 1; ring <= maxRings; ring++) {
    const edge = towns.filter((t) => t.rank && t.km >= reach * 0.6);
    if (!edge.length) break;
    const next = Math.round(reach * 1.6);
    const outer = (await townsAround(home, next).catch(() => [])).filter((t) => t.km > reach * 0.9);
    const toward = outer.filter((t) => edge.some((e) => distanceKm(e, t) <= 40));
    const ringPicked = spread(toward.length >= 3 ? toward : outer, towns.length + ringTowns, towns).slice(towns.length);
    if (!ringPicked.length) break;
    say(`You show up at the edge: searching ${ringPicked.length} towns further out…`);
    const from = towns.length;
    await addTowns(ringPicked, ring);
    for (let i = from; i < towns.length; i++) await searchTown(towns[i], i + 1);
    reach = next;
    if (!towns.slice(from).some((t) => t.rank)) break;
  }
  const homeCounty = towns[0]?.county;
  towns.forEach((t) => (t.otherCounty = !!(homeCounty && t.county && t.county !== homeCounty)));

  // Same line of work: its Google category shares a word with what this business does or sells.
  const words = new Set([keyword, biz.category, ...(biz.services || [])].flatMap((x) => terms(x || "")).filter((w) => !GENERIC.has(w)).map(stem));
  let all = [...seen.values()];
  const dropped = [];
  // A shop or maker selling the same things isn't a rival for a business that does the work (and the other way round).
  const retail = (cat) => /\b(store|shop|manufacturer|supplier|supply|wholesaler|distributor|showroom|outlet)\b/i.test(cat || "");
  const trade = all.filter((c) => !c.category || (sameTrade(c.category, words) && retail(c.category) === retail(biz.category || keyword)));
  const a = (w) => (/^[aeiou]/i.test(w) ? "an " : "a ") + w;
  if (trade.length >= 3) for (const c of all) if (!trade.includes(c)) dropped.push({ name: c.name, why: `${a(c.category.toLowerCase())}, not the same line of work` });
  all = trade.length >= 3 ? trade : all;
  // Who ranks above you in each town: only businesses in your line of work.
  const rivalNames = new Set(all.map((c) => c.name));
  for (const t of towns) { t.above = (t.ahead || []).filter((n) => rivalNames.has(n)).slice(0, 3); delete t.ahead; }
  for (const c of all) {
    c.towns = new Set(c.hits.map((h) => h.town)).size;  // a business listed twice in one town is one town
    c.best = Math.min(...c.hits.map((h) => h.pos));
    c.score = c.hits.reduce((s, h) => s + (21 - h.pos), 0) + Math.log10((c.reviews || 0) + 1);
    c.km = c.lat != null ? Math.round(distanceKm(home, c)) : null;
  }
  all.sort((a, b) => b.score - a.score);

  // Rate the top competitors' websites.
  if (rate) {
    const toRate = all.filter((c) => c.origin && !sameDomain(c.origin, biz.origin || "")).slice(0, maxRated);
    ratePlan = toRate.length;
    for (const [i, c] of toRate.entries()) {
      say(`Rating ${c.name}'s website (${i + 1} of ${toRate.length})…`);
      const r = await rate(c.origin).catch(() => null);
      done += 3; rateDone++;
      if (r?.scores) { c.scores = { overall: r.scores.overall, seo: r.scores.seo, aeo: r.scores.aeo, geo: r.scores.geo }; c.rated = r; }
    }
  }
  return { t: new Date().toISOString(), keyword, home: { lat: home.lat, lng: home.lng, label: base }, reachKm: reach, towns, competitors: all.slice(0, 20), dropped };
}

/** Plain-English lines about where a business shows up, for the list under the map. */
export function areaSummary(a) {
  const read = a.towns.filter((t) => t.read), shown = read.filter((t) => t.rank);
  const top3 = shown.filter((t) => t.rank <= 3);
  const far = shown.filter((t) => t.otherState || t.otherCounty);
  const beyond = shown.filter((t) => t.ring);
  return {
    beyond: beyond.length ? `Found you further out too: ${beyond.map((t) => `${t.label} #${t.rank}`).join(", ")}` : "",
    headline: read.length ? `You show up in ${shown.length} of ${read.length} towns${top3.length ? `, top 3 in ${top3.length}` : ""}` : "Google couldn't be read",
    mapsOnly: a.towns.filter((t) => t.web && !t.web.read).length,
    far: far.map((t) => `${t.label}${t.otherState ? " (another state)" : t.county ? ` (${t.county})` : ""}: #${t.rank}`),
  };
}
