/**
 * Places, without a form: reading a town however it was typed ("York PA", "York, Pennsylvania 17401"), finding it on the
 * map (the towns list that ships with the app first, so it works with no lookup server), spotting the towns a page or a
 * search names, and working out where a business is and which towns it already shows up for.
 */
import { geocode } from "./map.js";

/** Straight-line distance between two places, in km. */
export function distanceKm(a, b) {
  const R = 6371, rad = (x) => (x * Math.PI) / 180, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

let TOWNS = null;
/** The US and Canadian towns list that ships with the app (towns.txt, from GeoNames): [{ name, state, lat, lng, pop }]. */
export async function townList() {
  if (!TOWNS) {
    const text = await (await fetch(new URL("./towns.txt", import.meta.url))).text();
    TOWNS = text.split("\n").filter((l) => l && l[0] !== "#").map((l) => { const [name, state, lat, lng, pop] = l.trim().split("|"); return { name, state, lat: +lat, lng: +lng, pop: +pop }; });
  }
  return TOWNS;
}

const STATE_NAMES = { alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE", "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
  ontario: "ON", quebec: "QC", "british columbia": "BC", alberta: "AB", manitoba: "MB", saskatchewan: "SK", "nova scotia": "NS", "new brunswick": "NB", "newfoundland and labrador": "NL", "prince edward island": "PE" };
const CODES = new Set(Object.values(STATE_NAMES));
// Longest first, so "West Virginia" isn't read as "Virginia".
const NAMES = Object.keys(STATE_NAMES).sort((a, b) => b.length - a.length).join("|");

/** A typed place as { name, state }: "York PA", "york, pa 17401", "1 Main St, York, Pennsylvania" are all York, PA. */
export function parsePlace(s) {
  let v = String(s || "").replace(/\b\d{5}(-\d{4})?\b/g, " ").replace(/\s+/g, " ").trim().replace(/[,.\s]*\b(usa|u\.s\.a\.?|united states)\.?$/i, "").replace(/[\s,]+$/, "");
  let state = "";
  const full = v.match(new RegExp(`^(.+?)[,\\s]+(${NAMES})$`, "i")), code = v.match(/^(.+?)(,\s*|\s+)([A-Za-z]{2})\.?$/);
  if (full) { v = full[1]; state = STATE_NAMES[full[2].toLowerCase()]; }
  // Without a comma only a real state code counts, so "Glen Mo" stays a name unless it's typed as one.
  else if (code && CODES.has(code[3].toUpperCase())) { v = code[1]; state = code[3].toUpperCase(); }
  const name = v.split(",").map((x) => x.trim()).filter(Boolean).pop() || "";
  return { name, state };
}
const flat = (s) => String(s || "").toLowerCase().replace(/\bsaint\b/g, "st").replace(/[^a-z0-9]+/g, " ").trim();
const bare = (s) => flat(s).replace(/^(city|town|borough|village) of /, "").replace(/ (borough|boro|township|twp|city limits)$/, "");

/**
 * A typed place on the map: { name, state, lat, lng, label }, or null. The shipped list first; then OpenStreetMap (tried
 * twice), for places the list doesn't have. state: the one to assume when none was typed. near: { lat, lng } to pick
 * between towns of the same name; without it the biggest wins.
 */
export async function locateTown(text, { state = "", near = null } = {}) {
  const p = parsePlace(text), st = p.state || state;
  if (!p.name) return null;
  const list = await townList().catch(() => []);
  const same = (n) => list.filter((t) => flat(t.name) === n);
  let hits = same(flat(p.name)); if (!hits.length) hits = same(bare(p.name));
  // A state that was typed is a fact; one that was assumed gives way to a nearer town across the line.
  const inState = hits.filter((t) => t.state === st);
  if (p.state) hits = inState; else if (inState.length && !near) hits = inState;
  if (near && hits.length) hits = hits.filter((t) => distanceKm(near, t) <= 250);
  // "Lancaster Township" and "Lancaster" are different places, a mile or two apart: near enough to search.
  const best = hits.sort((a, b) => (near ? distanceKm(near, a) - distanceKm(near, b) : b.pop - a.pop))[0];
  if (best) return { name: best.name, state: best.state, lat: best.lat, lng: best.lng, pop: best.pop, label: `${best.name}, ${best.state}` };
  const q = `${p.name}${st ? `, ${st}` : ""}`;
  for (let i = 0; i < 2; i++) {
    try { const g = await geocode(q); return g ? { name: p.name, state: st, lat: g.lat, lng: g.lng, pop: 0, label: q } : null; } catch {}
  }
  return null;
}

/** The "Town, ST" places a page's text names, most often first: [{ label, n }]. Only real towns count. */
export async function townsInText(text) {
  const list = await townList().catch(() => []), known = new Map(list.map((t) => [`${flat(t.name)}|${t.state}`, t]));
  const count = new Map();
  for (const m of String(text || "").matchAll(new RegExp(`((?:[A-Z][\\p{L}.'’-]+\\s+){0,2}[A-Z][\\p{L}.'’-]+),\\s*([A-Z]{2}|${NAMES.replace(/\b[a-z]/g, (c) => c.toUpperCase())})\\b(\\s+\\d{5})?`, "gu"))) {
    const st = m[2].length === 2 ? m[2] : STATE_NAMES[m[2].toLowerCase()], w = m[1].split(/\s+/);
    // "Serving York, PA": drop leading words until a town is left.
    for (let i = 0; i < w.length; i++) {
      const t = known.get(`${flat(w.slice(i).join(" "))}|${st}`);
      if (!t) continue;
      const k = `${t.name}, ${t.state}`;
      count.set(k, (count.get(k) || 0) + (m[3] ? 5 : 1)); // with a ZIP it's an address
      break;
    }
  }
  return [...count].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
}

/**
 * Towns a business already gets searches for, or aims at: named in its Search Console searches (weighed by how often it
 * was shown), in the keywords it tracks and in the towns its pages name. Near home only (maxKm), strongest first:
 * [{ name, state, lat, lng, pop, km, why }]. skip: words that are never a town here (the trade's own words).
 */
export async function provenTowns({ home, gsc = null, keywords = [], places = [], skip = new Set(), maxKm = 130 }) {
  const near = new Map();
  for (const t of await townList().catch(() => [])) {
    const km = distanceKm(home, t);
    if (km > maxKm || skip.has(flat(t.name))) continue;
    const had = near.get(flat(t.name));
    if (!had || km < had.km) near.set(flat(t.name), { ...t, km });
  }
  const found = new Map();
  const add = (t, n, why) => { const k = `${t.name}, ${t.state}`, f = found.get(k) || { ...t, n: 0, shown: 0, why }; f.n += n; if (why === "shown") { f.shown += n; f.why = "shown"; } found.set(k, f); };
  /** The town a search names: at its end ("lights hanover pa"), after "in" or "near", or at its start with its state. */
  const townOf = (q) => {
    const w = flat(q).split(" ").filter(Boolean);
    let state = "", end = w.length;
    if (end > 1 && CODES.has(w[end - 1].toUpperCase())) { state = w[end - 1].toUpperCase(); end--; } else if (end > 1 && STATE_NAMES[w[end - 1]]) { state = STATE_NAMES[w[end - 1]]; end--; }
    const ok = (t) => t && (!state || t.state === state);
    for (let n = 3; n >= 1; n--) if (end - n >= 0) { const t = near.get(w.slice(end - n, end).join(" ")); if (ok(t) && (end - n > 0 || state)) return t; }
    for (let n = 3; n >= 1; n--) { const t = near.get(w.slice(0, n).join(" ")); if (t && w[n] && w[n].toUpperCase() === t.state) return t; }
    return null;
  };
  for (const r of gsc?.queries || []) { const t = townOf(r.k); if (t && r.i > 0) add(t, r.i, "shown"); }
  for (const k of keywords) { const t = townOf(k); if (t) add(t, 40, "keyword"); }
  for (const p of places) { const x = parsePlace(p), t = near.get(flat(x.name)); if (t && (!x.state || x.state === t.state)) add(t, 15, "page"); }
  return [...found.values()].sort((a, b) => b.n - a.n).map(({ n, shown, why, ...t }) => ({ ...t, why: why === "shown" ? `shown ${shown.toLocaleString("en-US")} times on Google for searches with this town` : why === "keyword" ? "in a keyword you track" : "named on your website" }));
}
