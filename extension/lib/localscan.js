/**
 * Area scan: where a business shows up on Google Search (and on Google Maps) across the towns around it, and who it's
 * up against.
 *  - Google Search first: in each town, Google is searched for "<what it does> <town>" (and the business's own
 *    keywords). Its website's place in the results and its place in the map box of 3 are recorded, with the results as
 *    proof. That is the town's rank: most customers search Google, not the Maps app. The website's place counts
 *    businesses only (realbiz.js): forums, directories, news and big stores above it are skipped, and Google's own
 *    position is kept next to it.
 *  - Towns: its own town, the areas it serves, the towns people already find it for (its Search Console searches,
 *    tracked keywords and pages: places.js), and the towns and cities around it, across county and state lines, spread
 *    out so the map covers the area. Where the business is gets worked out when nobody typed it.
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
import { COMMON, namesBusiness } from "./business.js";
import { sameDomain, terms } from "./compete.js";
import { placeOf } from "./map.js";
import { distanceKm, locateTown, provenTowns, townList } from "./places.js";
import { brandsIn, businessPlace, notBusiness } from "./realbiz.js";

const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
// Words a category shares with almost every other one: they don't make two businesses rivals.
const GENERIC = new Set("contractor contractors service services company store shop business agency center centre supplier dealer designer consultant professional office".split(" "));
const stem = (w) => w.slice(0, 5);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const originOf = (u) => { try { return new URL(u).origin; } catch { return null; } };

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
export function spread(places, n, picked = [], near = null) {
  const out = [...picked], pool = places.filter((p) => !out.some((o) => distanceKm(o, p) < 6));
  while (out.length < n && pool.length) {
    let best = 0, bestD = -1;
    // Room around it counts up to 20 km; past that, the bigger town (more people searching) wins. With near (the
    // business), each km from it costs a little: a big town next door (York) beats a bigger one an hour away.
    pool.forEach((p, i) => { const d = Math.min(...out.map((o) => distanceKm(o, p)), 20) + 8 * Math.log10(p.pop || 1000) - (near ? 0.35 * distanceKm(near, p) : 0); if (d > bestD) { bestD = d; best = i; } });
    const [p] = pool.splice(best, 1);
    out.push(p);
    for (let i = pool.length - 1; i >= 0; i--) if (distanceKm(p, pool[i]) < 6) pool.splice(i, 1);
  }
  return out;
}

const STATES = "al|ak|az|ar|ca|co|ct|de|dc|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy|"
  + "pennsylvania|maryland|new jersey|delaware|new york|virginia|west virginia|ohio";
/** Every town name in the shipped list, lower case, for taking a place off the end of a keyword. */
let TOWN_NAMES = null;
export async function townNames() {
  if (!TOWN_NAMES) TOWN_NAMES = new Set((await townList().catch(() => [])).map((t) => t.name.toLowerCase()));
  return TOWN_NAMES;
}
/**
 * A tracked keyword without its place, so it can be searched in any town: "govee light installer york pa" becomes
 * "govee light installer". Drops "near me", "in <place>", zip codes, and a town and state at the end: the business's
 * own towns, or any town in the shipped list (towns). A state code is only dropped at the end, so "roof repair or
 * replacement" keeps its "or".
 */
export function coreKeyword(k, biz = {}, towns = null) {
  let s = ` ${String(k || "").toLowerCase().replace(/[^\p{L}\p{N}&' -]+/gu, " ").replace(/\s+/g, " ")} `;
  const own = new Set([biz.city, ...(biz.locations || []), ...(biz.areas || [])].map((x) => String(x || "").split(",")[0].trim().toLowerCase()).filter((x) => x.length > 2));
  s = s.replace(/\s(near me|nearby|close to me|in my area)\s/g, " ").replace(/\s(in|around|near)\s.*$/, " ").replace(/\s\d{5}\s/g, " ");
  const state = new RegExp(`\\s(${STATES})\\s*$`);
  for (let i = 0; i < 3; i++) {
    const before = s;
    s = s.replace(state, " ").replace(/\s+$/, " ");
    // A town at the end: one to three words, if it's one of the business's own towns or any town in the list.
    const w = s.trim().split(" ");
    for (let n = Math.min(3, w.length - 1); n >= 1; n--) {
      const tail = w.slice(-n).join(" ");
      if (own.has(tail) || towns?.has(tail)) { s = ` ${w.slice(0, -n).join(" ")} `; break; }
    }
    if (s === before) break;
  }
  return s.replace(/\s+/g, " ").trim();
}

/**
 * The searches the area scan makes in every town (without the town): the main keyword, then the business's tracked
 * keywords, its Google category and main services, each different, up to n. Each one gets its own map.
 */
export function searchPlan(keyword, biz = {}, also = [], n = 3, towns = null) {
  const seen = new Set(), out = [];
  // Cleaned, but in the words' own case when nothing was taken off ("LED lighting" stays "LED lighting").
  const clean = (k) => { const c = coreKeyword(k, biz, towns), t = String(k || "").trim().replace(/\s+/g, " "); return c === t.toLowerCase() ? t : c; };
  for (const x of [clean(keyword) || keyword, ...also.map(clean), biz.category, ...(biz.services || [])]) {
    const v = String(x || "").trim();
    if (v && v.length >= 3 && v.length <= 50 && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); }
  }
  return out.slice(0, n);
}

/**
 * What a business most wants to be found for, worked out from what's known about it, for the area scan to suggest:
 * a keyword it tracks (without its town), else its first service, then what it does (its Google category), then
 * the next service or keyword. Never two where one holds the other ("permanent lighting" and "govee permanent
 * lighting"). Up to n, lower case.
 */
export function suggestSearches(biz = {}, keywords = [], n = 3, towns = null) {
  const kws = keywords.map((k) => coreKeyword(k, biz, towns)).filter(Boolean), svc = (biz.services || []).map((x) => String(x).toLowerCase().trim());
  const out = [];
  const add = (x) => {
    const v = String(x || "").toLowerCase().replace(/\s+/g, " ").trim();
    if (!v || v.length < 3 || v.length > 50 || out.length >= n) return;
    if (out.some((o) => o === v || o.includes(v) || v.includes(o))) return;
    out.push(v);
  };
  add(kws[0] || svc[0]);
  add(biz.category);
  for (const x of [...kws.slice(1), ...svc, ...kws]) add(x);
  return out;
}

/**
 * The searches customers in a town make for this business, best guesses first: "<keyword> <town>", the business's
 * own tracked keywords (without their place), its Google category and main services, then "<keyword> near <town>".
 * Each different, up to max.
 */
export function searchesFor(keyword, biz, label, max = 8, also = [], towns = null) {
  const plan = searchPlan(keyword, biz, also, 20, towns), main = plan[0] || keyword;
  return [...plan.slice(0, Math.max(1, max - 1)).map((v) => `${v} ${label}`), `${main} near ${label}`].slice(0, max);
}

// Words that only say what kind of company it is: "Mason-Dixon LED Co." is "Mason-Dixon LED".
const SUFFIX = new Set("co company llc inc incorporated ltd corp corporation the and of pllc lp llp".split(" "));
const words = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w && !SUFFIX.has(w));
// Words that can be added to a name without making it another business ("Mason-Dixon LED Lighting").
const FILLER = new Set("lighting lights light services service solutions pros pro group home contractor contractors installation installers".split(" "));
/**
 * Same business name? One name's words all in the other, and the other adds at most one filler word. So "Mason-Dixon
 * LED Co." is "Mason-Dixon LED", but "Mason Dixon Electric" and "Mason Dixon Home Services" are not.
 */
export function sameName(a, b) {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return false;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  if (!s.every((w) => l.includes(w))) return false;
  const extra = l.filter((w) => !s.includes(w));
  return extra.length === 0 || (s.length >= 2 && extra.length === 1 && FILLER.has(extra[0]));
}
/** Does text (an AI answer) name the business? Its whole name, in order. */
/** Where text names the business (with or without LLC, Co., Inc), or its website. -1 if it doesn't. Only for comparing order. */
export function mentionAt(text, { name = "", host = "" }) {
  const t = ` ${words(text).join(" ")} `, short = words(name).filter((w) => !/^(llc|inc|co|corp|ltd|company|incorporated|corporation|limited|pllc|llp)$/.test(w)).join(" ");
  const at = [short.length > 3 ? short : "", words(host).join(" ")].filter(Boolean).map((k) => t.indexOf(` ${k} `)).filter((i) => i >= 0);
  return at.length ? Math.min(...at) : -1;
}
const namedIn = (text, name) => { const n = words(name).join(" "); return n.length > 3 && ` ${words(text).join(" ")} `.includes(` ${n} `); };

/** Is a listing this business? Its website, or the same name (or one of its other names), by sameName's strict rule. */
export const isMe = (p, biz) => !!((p.website && biz.origin && sameDomain(p.website, biz.origin))
  || [biz.name, ...(biz.altNames || [])].filter(Boolean).some((n) => sameName(p.name, n)));

/** A category that sells products (a store, a supplier), not one that does the work. */
const retail = (cat) => /\b(store|shop|manufacturer|supplier|supply|wholesaler|distributor|showroom|outlet)\b/i.test(cat || "");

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
 * evidence: { gsc, places } (saved Search Console numbers, towns the website names) adds the towns it already shows up for.
 * wanted: towns you want to win (bestareas.js), always searched too. only: search just these towns (and home), no further
 * out; mergeTowns() then adds them to the map there is.
 * checkSite(host): why that website isn't a business, or null (realbiz.js), for the results above it.
 * prev: the last map. With the same searches, each town starts with the search it did best in; still as high, its other
 * searches keep last time's results (up to RECHECK days old). Maps lists, website checks and ratings are reused too.
 * maxSearches: Google searches in the towns around it at most (Google asks for a robot check after about 45 in a few
 * minutes). Every town gets its first search; what's left goes to the towns ranked lowest. Towns further out get one.
 * onTowns(towns): the towns read so far, as they come in. onMap(area): the finished map, before the competitors'
 * websites are rated, so it can be shown and saved without waiting for that.
 */
export async function scanArea({ biz, keyword, searchMaps, rate = null, maxTowns = 14, radiusKm = 50, maxRated = 6, tries = 4, also = [], searches = null, nSearches = 3, searchGoogle = null, searchMapsAll = null, maxRings = 1, ringTowns = 6, maxSearches = 30, evidence = null, wanted = [], only = null, checkSite = null, prev = null, onTowns = null, onMap = null, onProgress = () => {} }) {
  keyword = (keyword || biz.category || "").trim();
  if (!keyword) throw new Error("Add what the business does (for example: roofing contractor) first.");
  const names = await townNames();
  // The searches made in every town, each with its own map: the ones asked for, else the main keyword, tracked
  // keywords, category and services.
  const plan = searches?.length ? searchPlan(searches[0], {}, searches.slice(1), nSearches, names) : searchPlan(keyword, biz, also, nSearches, names);
  keyword = plan[0];
  const forTown = (label, max) => searchesFor(keyword, biz, label, max, [...plan.slice(1), ...also], names);
  // Steps: each search (Google or Maps) is 1, each website rated about 3. Still to come: the Google searches queued
  // now, the Google searches each town may still get, a Maps search for each town Maps hasn't (2 where Google
  // couldn't read the town, since Maps then tries more searches), and the websites to rate.
  // Google and Maps run side by side, so each counts its own steps.
  const steps = { web: 0, maps: 0, rate: 0 };
  // Competitors rated in the last two weeks usually keep their score.
  let ratePlan = rate ? Math.max(1, maxRated - (prev?.competitors || []).filter((c) => c.scores && Date.now() - Date.parse(c.ratedAt || prev.t) < 14 * 864e5).length) : 0, searched = false, rateDone = 0, webQueued = 0, mapsQueued = 0, webOff = !searchGoogle, unread = 0;
  let saying = "";
  const say = (text) => {
    text = saying = text || saying;
    // Each town gets one Google search for each search in the plan.
    // (A town on the last map usually needs one; the extra searches share one budget.)
    const webTowns = webOff || searched ? 0 : towns.reduce((n, t) => n + (t.webDone ? 0 : Math.max(0, (last.get(t.label)?.src ? 1 : Math.min(plan.length, 2)) - (t.webPasses || 0) - (t.webQueued ? 1 : 0))), 0);
    const mapsLeft = searched ? 0 : mapsQueued + towns.filter((t) => !t.mapsDone && !t.mapsQueued && !t.mapsPre).reduce((n, t) => n + (t.web?.best?.read ? 1 : webOff || t.webDone ? 2 : 1), 0);
    const left = webQueued + webTowns + mapsLeft + (ratePlan - rateDone) * 3, done = steps.web + steps.maps + steps.rate;
    onProgress(text, { done, total: Math.max(done + 1, Math.round(done + left)) });
  };
  let towns = [];
  // Where it is: the town given, else the first town it serves, else the first town its website names.
  onProgress("Finding where the business is…", { done: 0, total: 0 });
  const isTown = (x) => x && !/\bcounty\b|\bregion\b|^(state|commonwealth) of|^[A-Z]{2}$/i.test(String(x).trim());
  const typed = [...(biz.locations || []), biz.city].filter(isTown);
  let home = null, base = "";
  for (const c of [...typed, ...(biz.areas || []).filter(isTown), ...(evidence?.places || []).filter(isTown)].slice(0, 6)) {
    home = await locateTown(c);
    if (home) { base = home.label; break; }
  }
  if (!home) throw new Error(typed.length ? `Couldn't find ${typed[0]} on the map. Write it as "Town, ST".` : "Couldn't work out which town the business is in. Add it once under Details and it's remembered.");
  const homeGuessed = !typed.length, state = home.state || "";

  // The towns: home, the areas it serves, then the biggest towns around, spread out.
  onProgress("Finding the towns around you…", { done: 0, total: 0 });
  const served = [];
  const room = (g, km) => distanceKm(home, g) >= km && !served.some((s) => distanceKm(s, g) < km);
  // Every town the business says it serves (up to 10): where its customers are, so where it most needs to show up. Kept
  // even right next door (2 km): it was asked for. The home town listed again is searched once.
  for (const a of (biz.areas || []).filter(isTown).slice(0, 14)) {
    if (served.length >= 10) break;
    const g = await locateTown(a, { state, near: home });
    if (g && distanceKm(home, g) <= 130 && room(g, 2)) served.push({ name: g.name, state: g.state, lat: g.lat, lng: g.lng, km: distanceKm(home, g), pop: 1e6, served: true });
  }
  // Then the towns it already shows up for (up to 5): the ones a fixed circle misses.
  const proven = await provenTowns({ home, gsc: evidence?.gsc, keywords: also, places: evidence?.places || [], skip: COMMON }).catch(() => []);
  let extra = 0;
  for (const t of proven) { if (extra >= 5) break; if (room(t, 4)) { served.push({ ...t, pop: 1e6, proven: true }); extra++; } }
  // And the ones you want to win (up to 8).
  for (const t of wanted.slice(0, 8)) if (distanceKm(home, t) <= 130 && room(t, 3)) served.push({ name: t.name, state: t.state, lat: t.lat, lng: t.lng, km: distanceKm(home, t), pop: 1e6, wanted: true });
  const base0 = { name: home.name, state: home.state, lat: home.lat, lng: home.lng, km: 0, pop: 1e7, home: true };
  const around = only ? [] : await townsAround(home, radiusKm).catch(() => []);
  const picked = only ? [base0, ...only.map((t) => ({ ...t, km: distanceKm(home, t), wanted: true })).filter((t) => t.km >= 2)] : spread(around, Math.max(maxTowns, served.length + 5), [base0, ...served], home);
  if (only) maxRings = 0;
  // Each town's county and state, so a result across a line stands out.
  // OpenStreetMap allows one lookup a second, so the counties are looked up while the searches run (never waited for,
  // unless the town's state isn't known), and a town that was on the last map keeps its county.
  const last = prev?.towns && sameSearches({ searches: plan }, prev) ? new Map(prev.towns.map((t) => [t.label, t])) : new Map();
  const counties = new Map((prev?.towns || []).filter((t) => t.county).map((t) => [t.label, t.county]));
  let looking = Promise.resolve();
  const addTowns = async (list, ring) => {
    for (const t of list) {
      const at = t.state ? null : await placeOf(t.lat, t.lng).catch(() => null);
      const st = t.state || at?.state || state, label = `${t.name}${st ? `, ${st}` : ""}`;
      const town = { ...t, km: Math.round(t.km), county: at?.county || counties.get(label) || null, state: st, label, otherState: !!(state && st && st !== state), ...(ring ? { ring } : {}) };
      towns.push(town);
      if (!town.county && !at) looking = looking.then(async () => { town.county = (await placeOf(t.lat, t.lng).catch(() => null))?.county || null; });
    }
  };
  // The order a town's searches are made in: the one it did best in last time first.
  const orderOf = (t) => {
    if (t.order) return t.order;
    const was = last.get(t.label), k = was?.src && was.rank && !was.viaMaps ? plan.findIndex((p) => `${p} ${t.label}` === was.q) : -1;
    return (t.order = k > 0 ? [k, ...plan.map((_, i) => i).filter((i) => i !== k)] : plan.map((_, i) => i));
  };
  // After its first search: as high as last time (or, checked in the last days, still not there), so the town's other
  // searches keep what they showed then. Its best spot can't be another one: this was the best of them.
  const settled = (t) => {
    const was = last.get(t.label), first = t.web?.results?.[0];
    if (!was?.src || !was.read || !first?.read) return false;
    const full = was.full || was.kept || prev.t, days = (Date.now() - Date.parse(full)) / 864e5, rank = was.viaMaps ? null : was.rank;
    if (!(rank ? first.rank && first.rank <= rank && days < RECHECK : !first.rank && days < RECHECK_MISSING)) return false;
    carry(t); t.full = full;
    return true;
  };
  // Last time's results for the searches not made this time, each marked with its date.
  const carry = (t) => {
    const was = last.get(t.label), done = new Set((t.web?.results || []).map((r) => r.q));
    if (!was?.src || !t.web || Date.now() - Date.parse(was.full || was.kept || prev.t) > 21 * 864e5) return;
    t.web.results.push(...(was.results || []).filter((r) => r.read && !done.has(r.q)).map((r) => ({ ...r, kept: r.kept || was.kept || prev.t })));
  };
  await addTowns(picked, 0);

  // What counts as a business above you: a shop competes with shops; a brand you install has its own website.
  const kind = { retail: retail(biz.category || keyword), brand: brandsIn(plan, new Set([...COMMON, ...names])) };

  // Google Search first, the way most customers look. All towns go through one Google window (much faster than a
  // window per search): each search in the plan, in every town, so each search has a full map. A town's spot is the
  // best of its website's place in the results, its place in the map box and its place in the AI answer. A robot check
  // (or two pages in a row that won't load) stops Google for the rest of the scan: those towns use their Maps rank.
  let budget = maxSearches;
  const webPass = async (list, j, ring = 0) => {
    // A town already #1 needs no more searches: its overall spot can't get better (and fewer pages keep Google
    // from asking for a robot check).
    list.forEach((t) => { if (j && !t.webDone && (t.web?.best?.spot === 1 || (j === 1 && settled(t)))) t.webDone = true; });
    const jobs = list.map((t) => ({ t, q: plan[j] && `${plan[orderOf(t)[j]]} ${t.label}` })).filter((x) => x.q && !x.t.webDone);
    if (j) {
      // Lowest first, as far as the budget goes. A town left out keeps last time's other searches, when there are any.
      jobs.sort((a, b) => (b.t.web?.best?.spot || 99) - (a.t.web?.best?.spot || 99));
      for (const x of jobs.splice(ring ? 0 : Math.max(0, budget))) { x.t.webDone = true; carry(x.t); }
    }
    budget -= ring ? 0 : jobs.length;
    if (webOff || !jobs.length) return;
    jobs.forEach((x) => (x.t.webQueued = true));
    webQueued = jobs.length;
    const base = steps.web, taken = new Set();
    const step = (k, text) => { steps.web = base + k; webQueued = jobs.length - k; say(text || `Searching Google (${k + 1} of ${jobs.length})…`); };
    step(0, `Searching Google in ${jobs.length} towns…`);
    const take = ({ t, q }, i, s, stopped = false) => {
      if (taken.has(i)) return;
      taken.add(i);
      const blocked = !!s?.blocked || (stopped && !s);
      const org = s && !blocked && Array.isArray(s.organic) ? s.organic : [];
      const hit = biz.origin ? org.find((o) => sameDomain(o.url, biz.origin)) : null;
      // A map box on the page that couldn't be read (local: null) is unknown, not empty.
      const boxKnown = !!s && s.local !== null;
      // No map box, but the panel of one business beside the results: the one business Google picked for this search.
      const one = boxKnown && !s?.local?.length && s?.business?.name && (s.business.rating != null || s.business.phone) ? [s.business] : [];
      const box = boxKnown ? (s?.local?.length ? s.local : one) : [];
      const pack = box.findIndex((m) => isMe(m, biz)) + 1 || null;
      // Google's AI Overview at the top of the page: its place among the businesses it lists, or named in its text.
      const ai = s && !blocked ? s.ai : null, names = [biz.name, ...(biz.altNames || [])].filter(Boolean);
      const aiAt = ai ? (ai.places || []).findIndex((m) => isMe(m, biz)) + 1 || null : null;
      const aiNamed = !!(ai && (aiAt || names.some((n) => namedIn(ai.text || "", n)) || (biz.origin && (ai.sites || []).some((h) => sameDomain("https://" + h, biz.origin)))));
      // Read: the page showed results, a map box or an AI answer listing businesses, and the map box (when there was one)
      // was read, or this business was found on the page anyway. Local searches often show a map box with no ordinary
      // results under it that can be read: the map box still counts.
      const shown = org.length || box.length || ai?.places?.length;
      const read = !!(s && !blocked && shown && (boxKnown || hit || aiAt || pack));
      // Pages that don't load at all, three in a row, mean Google (or the connection) is gone. One that loaded but
      // couldn't be read is that page's own problem: the next ones are still searched.
      unread = s ? 0 : unread + 1;
      if (blocked || unread >= 3) webOff = true; // no more Google this scan
      // The results down to yours (10 at least), each with why it isn't a business, if it isn't. Your place counts businesses.
      const at = org.indexOf(hit);
      const list = org.filter((o, k) => k < 10 || k <= at).map((o) => {
        const hidden = /\.invalid$/.test(hostOf(o.url)), x = o === hit ? null : notBusiness(o.url, o.title, kind);
        return { p: o.position, n: String(o.title || "").slice(0, 100), w: hidden ? decodeURIComponent(new URL(o.url).hash.slice(1)) : hostOf(o.url), ...(o === hit ? { me: 1 } : {}), ...(x ? { x } : {}) };
      });
      const gpos = hit ? hit.position : null, site = businessPlace(list);
      const spot = read && Math.min(site || 99, pack || 99, aiAt || 99) < 99 ? Math.min(site || 99, pack || 99, aiAt || 99) : null;
      const w = t.web || (t.web = { results: [], best: null });
      w.results.push({ q, read, rank: spot, site, gpos, pack, ai: aiAt, aiNamed, aiList: ai?.places?.length ? ai.places.map((m) => ({ n: m.name, ...(isMe(m, biz) ? { me: 1 } : {}) })) : null, count: read ? org.length : null,
        why: read ? "" : blocked ? "Google asked for a robot check" : shown ? "Google's map box couldn't be read" : s ? "Google's page couldn't be read" : "Google didn't load",
        list,
        ...(one.length ? { one: 1 } : {}),
        box: box.map((m) => ({ n: m.name, ...(m.rating != null ? { r: m.rating } : {}), ...(isMe(m, biz) ? { me: 1 } : {}) })) });
      const r = { q, read, spot };
      if (!w.best || (read && (!w.best.read || (spot && (!w.best.spot || spot < w.best.spot))))) w.best = r;
      t.webQueued = false; t.webPasses = (t.webPasses || 0) + 1;
      if (j >= plan.length - 1) { t.webDone = true; t.full = new Date().toISOString(); }
    };
    // Each result is used as it comes in (the towns fill in on screen), then whatever wasn't handed over that way.
    const shown = () => onTowns?.(towns.filter((t) => t.web?.best?.read).map((t) => ({ label: t.label, name: t.name, rank: t.web.best.spot })));
    const got = await searchGoogle(jobs.map((x) => x.q), step, (i, s) => { if (jobs[i] && s && !s.blocked) { take(jobs[i], i, s); shown(); } }, { first: !j && !ring }).catch(() => []);
    steps.web = base + jobs.length; webQueued = 0;
    const stopped = got.some((s) => s?.blocked);
    jobs.forEach((x, i) => take(x, i, got[i] || null, stopped));
    shown();
  };

  // Then Google Maps, one search per town: a second number, and who's around (the competitors). Where Google couldn't
  // read the town, Maps tries more searches (your keywords, category, services) and its best spot is the town's rank.
  const seen = new Map(), moreMaps = new Map();
  const held = (t) => { const was = last.get(t.label); return !!(was?.src && was.read && Date.now() - Date.parse(was.kept || prev.t) < 21 * 864e5); };
  const searchTown = async (t, n, pre) => {
    const qs = forTown(t.label, t.web?.best?.read || (searchGoogle && held(t)) ? 1 : tries);
    const quick = !!t.web?.best?.read;
    let best = null;
    t.tried = []; t.results = [];
    for (const [j, q] of qs.entries()) {
      const r = j === 0 && pre !== undefined ? pre : moreMaps.has(q) ? moreMaps.get(q) : (say(`Searching Google Maps for “${q}” (town ${n} of ${towns.length}${j ? `, search ${j + 1}` : ""})…`), await searchMaps(q, { full: !quick }).catch(() => null));
      if (!(j === 0 && pre !== undefined) && !moreMaps.has(q)) steps.maps++;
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
    t.mapsDone = true;
    t.q = best.q; t.read = best.read; t.count = best.read ? best.places.length : null;
    t.rank = best.mine ? best.mine.position : null;
    t.ahead = best.places.filter((p) => !isMe(p, biz) && (!best.mine || p.position < best.mine.position)).map((p) => p.name);
    // Google read this town: its Google spot is the rank, Maps the second number.
    const g = t.web?.best;
    if (g?.read) {
      t.maps = { rank: t.rank, q: t.q, read: t.read, count: t.count, results: t.results, tried: t.tried, ...(t.mapsKept ? { kept: t.mapsKept } : {}) };
      t.src = "google";
      t.results = t.web.results;
      settleTown(t);
      delete t.web;
    } else if (searchGoogle) t.web = { read: false, why: t.web?.results?.find((r) => r.why)?.why || "Google had stopped earlier in the scan" };
  };
  const runTowns = async (from) => {
    const list = towns.slice(from), pre = new Map();
    // One Maps search a town, all in a window of their own next to Google's. A town whose Maps list is under two weeks
    // old keeps it: that list is the second number here, and changes slowly.
    const mapsPass = async () => {
      if (!searchMapsAll) return;
      for (const t of list) { const had = mapsBefore(last.get(t.label), prev, forTown(t.label, 1)[0]); if (had) { t.mapsPre = true; t.mapsKept = had.kept; pre.set(t, had); } }
      const quick = list.filter((t) => !pre.has(t));
      if (!quick.length) return;
      quick.forEach((t) => (t.mapsQueued = true));
      mapsQueued = quick.length;
      const base = steps.maps;
      const step = (k, text) => { steps.maps = base + k; mapsQueued = quick.length - k; say(webQueued ? undefined : text || `Searching Google Maps (${k + 1} of ${quick.length})…`); };
      step(0, `Searching Google Maps in ${quick.length} towns…`);
      const got = await searchMapsAll(quick.map((t) => forTown(t.label, 1)[0]), step).catch(() => []);
      steps.maps = base + quick.length; mapsQueued = 0;
      quick.forEach((t, i) => { t.mapsQueued = false; t.mapsPre = true; pre.set(t, got[i] || null); });
    };
    await Promise.all([mapsPass(), (async () => { for (let j = 0; j < plan.length; j++) await webPass(list, j, from); })()]);
    // Towns Google couldn't be read in: Maps' other searches, a round at a time in one window, until you're #1 there.
    // Not where the last map has a Google reading under three weeks old: that one is kept (keepTowns), so Maps adds nothing.
    if (searchMapsAll) for (let j = 1; j < tries; j++) {
      const page = (t, k) => (k ? moreMaps.get(forTown(t.label, tries)[k]) : pre.get(t));
      const top = (t) => Array.from({ length: j }, (_, k) => page(t, k)).some((p) => p?.places?.[0] && isMe(p.places[0], biz));
      const qs = list.filter((t) => !t.web?.best?.read && !held(t) && pre.get(t)?.places?.length && !top(t)).map((t) => forTown(t.label, tries)[j]).filter(Boolean);
      if (!qs.length) break;
      mapsQueued = qs.length;
      const base = steps.maps;
      const got = await searchMapsAll(qs, (k, text) => { steps.maps = base + k; mapsQueued = qs.length - k; say(text || `Searching Google Maps (${k + 1} of ${qs.length})…`); }).catch(() => []);
      steps.maps = base + qs.length; mapsQueued = 0;
      qs.forEach((q, i) => moreMaps.set(q, got[i] || null));
      if (got.some((r) => r?.blocked)) break;
    }
    for (let i = from; i < towns.length; i++) await searchTown(towns[i], i + 1, pre.has(towns[i]) ? pre.get(towns[i]) : undefined);
  };
  await runTowns(0);

  // Past the edge: while it shows up in the outer towns, search a ring of towns further out, toward where it showed up.
  let reach = radiusKm;
  for (let ring = 1; ring <= maxRings; ring++) {
    // Google stopped (a robot check, or pages that won't load): further towns would be Maps only. Stop here.
    if (searchGoogle && webOff) break;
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
    await runTowns(from);
    reach = next;
    if (!towns.slice(from).some((t) => t.rank)) break;
  }
  // The websites above you, opened once each: one that turns out not to be a business stops counting. Only results that
  // stand between you and #1 matter, the most common first.
  searched = true;
  const checked = {};
  if (checkSite) {
    const count = new Map();
    for (const t of towns.filter((x) => x.src)) for (const r of t.results || []) { const me = r.list?.find((x) => x.me); if (me && r.site > 1) for (const x of r.list) if (x.p < me.p && !x.x) count.set(x.w, (count.get(x.w) || 0) + 1); }
    // Looked at in the last month: remembered.
    const why = new Map(), known = prev?.checked || {};
    for (const h of count.keys()) if (known[h] && Date.now() - known[h].t < 30 * 864e5) { checked[h] = known[h]; if (known[h].x) why.set(h, known[h].x); }
    const hosts = [...count].filter(([h]) => !checked[h]).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([h]) => h);
    let k = 0;
    const work = async () => { while (k < hosts.length) { const h = hosts[k++]; say(`Checking who above you is a real business (${k} of ${hosts.length})…`); const x = await checkSite(h, { retail: kind.retail, state }).catch(() => undefined); if (x) why.set(h, x); if (x !== undefined) checked[h] = { x: x || null, t: Date.now() }; } };
    await Promise.all(Array.from({ length: 8 }, work));
    if (why.size) for (const t of towns.filter((x) => x.src)) { for (const r of t.results || []) for (const x of r.list || []) if (!x.me && !x.x && why.has(x.w)) x.x = why.get(x.w); settleTown(t); }
  }
  // The last counties, for up to a few seconds: a missing one only leaves the county line out.
  await Promise.race([looking, new Promise((r) => { const t = setTimeout(r, 6000); looking.then(() => clearTimeout(t)); })]);
  for (const t of towns) for (const k of ["webDone", "webQueued", "webPasses", "mapsDone", "mapsQueued", "mapsPre", "mapsKept", "order"]) delete t[k];
  const homeCounty = towns[0]?.county;
  towns.forEach((t) => (t.otherCounty = !!(homeCounty && t.county && t.county !== homeCounty)));

  // Same line of work: its Google category shares a word with what this business does or sells.
  const words = new Set([keyword, biz.category, ...(biz.services || [])].flatMap((x) => terms(x || "")).filter((w) => !GENERIC.has(w)).map(stem));
  let all = [...seen.values()];
  const dropped = [];
  // A shop or maker selling the same things isn't a rival for a business that does the work (and the other way round).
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
    c.score = c.hits.reduce((s, h) => s + Math.max(1, 41 - h.pos), 0) + Math.log10((c.reviews || 0) + 1);
    c.km = c.lat != null ? Math.round(distanceKm(home, c)) : null;
  }
  all.sort((a, b) => b.score - a.score);

  const result = () => ({ t: new Date().toISOString(), keyword, searches: plan, biz: 1, googleStopped: !!(searchGoogle && webOff), home: { lat: home.lat, lng: home.lng, label: base, ...(homeGuessed ? { guessed: true } : {}) }, reachKm: reach, towns, competitors: all.slice(0, 20), dropped, ...(Object.keys(checked).length ? { checked } : {}) });
  // Rate the top competitors' websites. One rated in the last two weeks keeps its score.
  if (rate) {
    const top = all.filter((c) => c.origin && !sameDomain(c.origin, biz.origin || "")).slice(0, maxRated);
    for (const c of top) { const was = prev?.competitors?.find((x) => x.origin === c.origin && x.scores), at = was?.ratedAt || prev?.t; if (was && Date.now() - Date.parse(at) < 14 * 864e5) Object.assign(c, { scores: was.scores, ratedAt: at }); }
    const toRate = top.filter((c) => !c.scores);
    if (toRate.length) await onMap?.(result());
    ratePlan = toRate.length;
    // Three at a time: each is a crawl of up to 30 pages, mostly waiting on the network.
    let next = 0;
    const worker = async () => {
      while (next < toRate.length) {
        const c = toRate[next++];
        say(`Rating competitors' websites (${rateDone + 1} of ${toRate.length}: ${c.name})…`);
        const r = await rate(c.origin).catch(() => null);
        steps.rate += 3; rateDone++;
        if (r?.scores) { c.ratedAt = new Date().toISOString(); c.scores = { overall: r.scores.overall, seo: r.scores.seo, aeo: r.scores.aeo, geo: r.scores.geo }; c.rated = r; }
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
  }
  return result();
}

/** A town's other searches keep last time's results for this many days (fewer where it didn't show up at all). */
const RECHECK = 8, RECHECK_MISSING = 3;
/** Were two maps made with the same searches? */
export const sameSearches = (a, b) => { const key = (x) => [...(x?.searches || [x?.keyword])].map((s) => String(s).toLowerCase()).sort().join("|"); return key(a) === key(b); };
/** A town's saved Maps list as a page read, when it was the same search and is under two weeks old. Else null. */
function mapsBefore(was, prev, q, days = 14) {
  const m = was?.maps, r = m?.results?.find((x) => x.q === q && x.read), at = m?.kept || was?.kept || prev?.t;
  if (!r?.list?.length || !(Date.now() - Date.parse(at) < days * 864e5)) return null;
  const full = new Map((prev.competitors || []).map((c) => [c.name, c]));
  return { kept: at, places: r.list.map((p) => { const c = full.get(p.n) || {}; return { name: p.n, position: p.p, rating: p.r ?? null, reviews: p.v ?? null, website: p.w ? `https://${p.w}/` : null,
    category: c.category || null, lat: c.lat ?? null, lng: c.lng ?? null, address: c.address || null }; }) };
}

/**
 * A town's spot from its saved Google searches: for each, the website's place among businesses, the map box and the AI
 * answer; the best one is the town's. Not on Google's first page but on Google Maps: the Maps spot (viaMaps).
 */
export function settleTown(t) {
  for (const r of t.results || []) if (r.read) {
    const me = r.list?.find((x) => x.me);
    if (me) { r.gpos = me.p; r.site = businessPlace(r.list); }
    const s = Math.min(r.site || 99, r.pack || 99, r.ai || 99);
    r.rank = s < 99 ? s : null;
  }
  const read = (t.results || []).filter((r) => r.read);
  if (!read.length) return t;
  const g = read.reduce((a, r) => ((r.rank || 99) < (a.rank || 99) ? r : a));
  Object.assign(t, { q: g.q, read: true, rank: g.rank, site: g.site, gpos: g.gpos ?? null, pack: g.pack, ai: g.ai, aiNamed: g.aiNamed, count: g.count ?? null, tried: read.map((r) => r.q) });
  delete t.viaMaps;
  if (!g.rank && t.maps?.rank) { t.rank = t.maps.rank; t.viaMaps = true; }
  // Above you: the map box businesses listed before you (all 3 when you're not in it); none when you're #1.
  t.ahead = g.rank === 1 ? [] : (g.box || []).filter((m) => !m.me).slice(0, g.pack ? g.pack - 1 : 3).map((m) => m.n);
  return t;
}

/**
 * A new map with gaps filled from the one before: a town Google couldn't be read in this time (a robot check) keeps what
 * Google showed there last time, up to 3 weeks old and marked with its date (kept). When Google stopped early, the towns
 * further out where you showed up stay on the map too. Only for the same searches.
 */
export function keepTowns(area, old, { days = 21, now = Date.now() } = {}) {
  if (!old?.towns) return area;
  upgradeArea(old);
  if (!sameSearches(area, old)) return area;
  const fresh = (t) => t.src && t.read && now - Date.parse(t.kept || old.t) < days * 864e5, keep = (t) => ({ ...t, kept: t.kept || old.t });
  const was = new Map(old.towns.map((t) => [t.label, t]));
  area.towns = area.towns.map((t) => (!t.src && was.get(t.label) && fresh(was.get(t.label)) ? keep(was.get(t.label)) : t));
  if (area.googleStopped) { const have = new Set(area.towns.map((t) => t.label)); area.towns.push(...old.towns.filter((t) => !have.has(t.label) && t.rank && !t.viaMaps && fresh(t)).map(keep)); }
  return area;
}

/**
 * The map with the towns of a smaller scan (only) added: a town that was read replaces what was there, new towns join.
 * The rest of the map, its date and its competitors stay.
 */
export function mergeTowns(area, more) {
  if (!area?.towns) return more;
  const got = new Map((more?.towns || []).filter((t) => t.read).map((t) => [t.label, t])), have = new Set(area.towns.map((t) => t.label));
  return { ...area, towns: [...area.towns.map((t) => (got.has(t.label) ? { ...got.get(t.label), ...(t.home ? { home: true } : {}) } : t)), ...[...got.values()].filter((t) => !have.has(t.label)).map(({ home, ...t }) => t)] };
}

/**
 * Scans saved by app 2.6 marked a town "Google" even where Google wasn't read, with the Maps rank set aside: show
 * that Maps rank, like newer scans do. Safe to run more than once.
 */
export function upgradeArea(a) {
  for (const t of a?.towns || []) if (t.src && !t.read && t.maps?.read) {
    Object.assign(t, { rank: t.maps.rank, read: true, count: t.maps.count, q: t.maps.q, results: t.maps.results || [], tried: t.maps.tried || [], web: { read: false, why: "Google couldn't be read" } });
    delete t.src; delete t.maps;
  }
  // Read on Google, not on its first page, but on Google Maps: the Maps spot.
  for (const t of a?.towns || []) if (t.src && t.read && !t.rank && t.maps?.rank) { t.rank = t.maps.rank; t.viaMaps = true; }
  // Scans from before places counted businesses only: worked out again from the results they kept.
  if (a?.towns && !a.biz) {
    for (const t of a.towns) if (t.src && t.read) {
      for (const r of t.results || []) for (const x of r.list || []) if (!x.me) { const why = notBusiness(x.w, x.n); if (why) x.x = why; }
      settleTown(t); delete t.ahead;
      if (t.rank === 1) t.above = [];
    }
    a.biz = 1;
  }
  return a;
}

/**
 * A town's result for one of the scan's searches (i: its place in a.searches), or its best spot (i < 0 or no list).
 * { rank, read, count, google }: read false means that search wasn't made or couldn't be read there.
 */
export function townFor(a, t, i = -1) {
  if (!(i >= 0 && a.searches?.[i])) return { rank: t.rank, read: t.read, count: t.count, google: !!t.src };
  const r = (t.results || []).find((x) => x.q === `${a.searches[i]} ${t.label}`);
  return r ? { rank: r.rank, read: !!r.read, count: r.count, google: !!t.src } : { rank: null, read: false, count: null, google: !!t.src };
}

/** Plain-English lines about where a business shows up, for the list under the map. */
export function areaSummary(a) {
  upgradeArea(a);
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
