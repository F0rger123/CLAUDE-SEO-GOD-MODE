/**
 * Business audit: the whole business, not just the website. Shared by the extension and the Android app; each passes
 * in how it searches Google (a background tab, or a window on the phone) and how it rates a website.
 *  - Website: the usual SEO/AEO/GEO rating.
 *  - Google Business Profile: found by searching the business's name and town, then audited (compete.js).
 *  - Listings: is it on Yelp, Bing, Apple Maps, BBB, Nextdoor, Facebook and the directories for its trade? Checked
 *    by searching Google for the business on each site (directories.json). "Not found" means Google didn't show a
 *    listing for that search, which usually means there isn't one, so each comes with steps to check and claim it.
 *  - Consistent details: the same phone and address on the website, its schema, the profile and the listings; hours set.
 *  - Reviews: rating and review count against the businesses in the map pack.
 *  - Mentions: other websites that name the business (mentions.js), and whether they link to it. Not scored.
 *  - Competitors: the businesses ranking for "<what you do> <town>", rated the same way, with the services they list
 *    that this site doesn't.
 * The Business Score weighs those five parts. A part that couldn't be checked is left out, never guessed.
 */
import { auditBusiness, detectTargets, fetchPage, notABusiness, sameDomain, terms } from "./compete.js";
import { parseJsonld, parsePage, schemaTypes } from "./pyparse.js";
import { geocode } from "./map.js";
import { distanceKm, locateTown, parsePlace, townsInText } from "./places.js";
import { bestCategory, soundsLikeService, TRADE_WORDS } from "./categories.js";
import { checkLinks, mentionSearches, mentionsSummary, readMentions } from "./mentions.js";

export const PARTS = {
  website: { label: "Website", weight: 35 },
  profile: { label: "Google Business Profile", weight: 25 },
  listings: { label: "Listings", weight: 20 },
  consistency: { label: "Consistent details", weight: 10 },
  reviews: { label: "Reviews", weight: 10 },
};

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
let directories = null;
/** The directory list (directories.json): general ones for every business, plus ones for specific trades. */
export async function loadDirectories() {
  directories = directories || (await fetch(new URL("./directories.json", import.meta.url)).then((r) => r.json()));
  return directories;
}
/** Directories that apply to a business: the general ones, plus trade ones whose keywords match what it does. */
export function directoriesFor(dirs, category = "") {
  const what = String(category).toLowerCase();
  return dirs.filter((d) => !d.trades?.length || d.trades.some((t) => what.includes(t)));
}

// ---------------------------------------------------------------- reading
export const normPhone = (s) => { const d = String(s || "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : null; };
// The lookbehind stops a phone being read out of a longer number (an order number, a ZIP+4 run).
const PHONE = /(?<![\w+])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
export const phonesIn = (text) => [...new Set((String(text || "").match(PHONE) || []).map(normPhone).filter(Boolean))];
/** Each phone in the text with where it starts: [{ phone, at }]. */
export const phoneSpots = (text) => [...String(text || "").matchAll(PHONE)].map((m) => ({ phone: normPhone(m[0]), at: m.index })).filter((x) => x.phone);
const fmtPhone = (p) => (p ? `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : "");
/** Does this text name the business? Most of the name's distinctive words have to be there. */
// Words that many businesses in a trade share: they don't tell two businesses apart.
export const COMMON = new Set(("roof roofing roofer roofers construction contracting contractor contractors builders building light lights lighting led installer installers " +
  "installation installs electric electrical electricians electrician plumbing plumber plumbers heating cooling hvac air services service company co llc inc ltd corp group " +
  "solutions home homes pro pros remodeling remodel cleaning cleaners landscaping lawn painting painters outdoor permanent holiday christmas design studio shop store " +
  "repair repairs pest control windows doors siding gutters gutter fence fencing decks concrete paving garage glass auto care dental law insurance realty properties").split(" "));
export function namesBusiness(text, name) {
  const all = terms(name).filter((w) => w.length > 2), distinct = all.filter((w) => !COMMON.has(w));
  // Only the distinctive words count ("Summit Ridge Roofing" is "summit ridge"); a name of only common words must appear whole.
  const want = distinct.length ? distinct : all;
  name = String(name || "").replace(/^the\s+|[,.]?\s+(llc|inc|incorporated|co|corp|corporation|company|ltd|limited|pllc|llp|lp)\.?$/gi, "");
  // A name with one distinctive word ("Hi Roofing") must appear whole, or every roofer would match.
  const flat = (s) => ` ${String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  if (want.length <= 1) return flat(text).includes(flat(name));
  const have = new Set(terms(text));
  return want.filter((w) => have.has(w)).length / want.length >= 0.6;
}
/**
 * The street number of an address: a number right before a street name ("123 Main St" -> "123"), in its first two
 * parts. A ZIP ("York, PA 17401") or a service area ("Serving York County") has none: null.
 */
export function streetNumber(a) {
  for (const seg of String(a || "").split(",").slice(0, 2)) {
    const m = seg.trim().match(/^(\d{1,6})[a-z]?\s+(?:[NSEW]\.?\s+)?(?:\d+(?:st|nd|rd|th)\b|[A-Za-z]{2,})/i);
    if (m && !/^[A-Z]{2}$/.test(seg.trim().split(/\s+/)[1] || "")) return m[1];
  }
  return null;
}
const zip = (a) => (String(a || "").match(/\b\d{5}\b(?!.*\b\d{5}\b)/) || [null])[0];
/** Same street address? Compared only when both have a street number; otherwise unknown (null). */
export function sameAddress(a, b) {
  const x = streetNumber(a), y = streetNumber(b);
  if (!x || !y) return null;
  const zx = zip(a), zy = zip(b);
  return x === y && (!zx || !zy || zx === zy);
}

/** The Google searches an audit makes. Listings are checked a few sites per search, to keep the searches few. */
export function auditSearches(biz, dirs) {
  const q = (s) => s.replace(/\s+/g, " ").trim();
  const locs = locationsOf(biz), home = locs[0] || "";
  const out = [{ kind: "profile", q: q(`${biz.name} ${home}`) }];
  // Competitors: what you do in the places you work (your base and the towns you serve, up to 4), and your main
  // services in your main market (the first town you serve, else your base).
  const towns = marketsOf(biz), market = towns[0] || home;
  const seen = new Set();
  const rival = (what, where, label) => { const s = q(`${what} ${where}`); if (what && !seen.has(s.toLowerCase())) { seen.add(s.toLowerCase()); out.push({ kind: "rivals", q: s, label }); } };
  for (const loc of [...new Set([...towns, ...locs])].slice(0, 4).concat(locs.length || towns.length ? [] : [""])) rival(biz.category, loc, loc || "your area");
  for (const svc of (biz.services || []).filter((s) => !terms(s).every((w) => terms(biz.category || "").includes(w))).slice(0, 2)) rival(svc, market, svc);
  const searchable = dirs.filter((d) => d.domain);
  for (let i = 0; i < searchable.length; i += 4) {
    const group = searchable.slice(i, i + 4);
    out.push({ kind: "listings", ids: group.map((d) => d.id), q: q(`"${biz.name}" ${home} (${group.map((d) => `site:${d.domain}`).join(" OR ")})`) });
  }
  return out;
}

/** Listing results from one Google search: listed (with the page and any phone in its snippet) or not found. */
export function readListings(serp, group, biz) {
  return group.map((d) => {
    const hit = (serp?.organic || []).find((o) => (hostOf(o.url) === d.domain || hostOf(o.url).endsWith("." + d.domain)) && namesMe(`${o.title} ${o.snippet}`, biz));
    return { id: d.id, status: serp ? (hit ? "listed" : "missing") : "unknown", url: hit?.url || null, phones: hit ? phonesIn(hit.snippet) : [] };
  });
}

// Sites that rank for local searches but aren't competing businesses: government, schools, news, tourism, wikis.
const NOT_BUSINESS = /(\.gov|\.edu|\.mil)$|(^|\.)(township|borough|county|cityof|chamber|visit[a-z]*|tourism|news|times|gazette|patch|wikipedia|wikihow|reddit|quora)[a-z]*\./i;
/**
 * Competitors from a "<what you do> <town>" search: ranking websites whose title or snippet mentions what the
 * business does (directories, councils, news and tourism sites left out). words: the trade's and services' words.
 */
export function competitorsFrom(serp, myOrigin, max = 4, words = []) {
  const sites = [];
  // Product pages ("$23.00", "In stock") are shops' listings, not competing local businesses.
  const relevant = (o) => !/\$\s?\d|in stock|add to cart/i.test(`${o.title} ${o.snippet}`) && !/\b(tips|guide|how to|blog|faq|help center|support|tutorial|diy)\b/i.test(o.title) && (!words.length || terms(`${o.title} ${o.snippet}`).some((w) => words.includes(w)));
  for (const o of serp?.organic || []) {
    let origin; try { origin = new URL(o.url).origin; } catch { continue; }
    if (notABusiness(o.url, o.title) || NOT_BUSINESS.test(hostOf(o.url)) || sameDomain(origin, myOrigin) || sites.some((s) => s.origin === origin) || !relevant(o)) continue;
    sites.push({ origin, name: o.title.split(/\s[|–—-]\s|\s\||:\s/)[0].trim() || hostOf(origin), title: o.title, position: o.position });
  }
  return { sites: sites.slice(0, max), mapPack: (serp?.local || []).slice(0, 6) };
}

/** The real address behind a Google redirect link (a map pack business's Website button): follow it once. */
export async function resolveLink(url) {
  if (!url || !/google\.[a-z.]+\/(goto|url)/.test(url)) return url || null;
  try { const r = await fetch(url, { signal: AbortSignal.timeout(12000) }); return /google\./.test(hostOf(r.url)) ? null : r.url; } catch { return null; }
}
export { distanceKm } from "./places.js";
/**
 * Run start(signal) for at most ms, then give up with null. The signal tells the work to stop too, so a slow crawl
 * doesn't keep running in the background after the audit has moved on.
 */
export async function withTimeout(start, ms) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { return await Promise.race([Promise.resolve().then(() => start(ac.signal)), new Promise((res) => ac.signal.addEventListener("abort", () => res(null)))]); }
  finally { clearTimeout(t); ac.abort(); }
}

// ---------------------------------------------------------------- scoring
const ratio = (xs) => { const k = xs.filter((x) => x != null); return k.length ? k.filter(Boolean).length / k.length : null; };

/**
 * Same phone and address everywhere the business shows up; hours set on the profile and the website.
 * site: { phone (schema), pagePhone (a tel: link or phone shown on the homepage), address, hours }. scanned: false when
 * the website hasn't been scanned yet, so its schema is unknown (not missing).
 */
export function consistencyChecks({ site = {}, profile = null, listings = [], scanned = true }) {
  const sitePhone = normPhone(site.phone) || normPhone(site.pagePhone);
  const phones = [
    ["Website", sitePhone],
    ["Google Business Profile", profile?.phone ? normPhone(profile.phone) : null],
    ...listings.filter((l) => l.id !== "google" && l.status === "listed" && l.phones.length).map((l) => [l.name, l.phones[0]]),
  ].filter(([, p]) => p);
  const distinct = [...new Set(phones.map(([, p]) => p))];
  const out = [];
  if (phones.length >= 2) out.push({ id: "phone-match", label: "Same phone number everywhere", ok: distinct.length === 1,
    detail: phones.map(([w, p]) => `${w}: ${fmtPhone(p)}`).join(" · ") });
  if (site.address && profile?.address) {
    const same = sameAddress(site.address, profile.address);
    out.push({ id: "address-match", label: "Same address on the website and the profile", ok: same,
      detail: `Website: ${site.address} · Profile: ${profile.address}${same == null ? " (no street number on both, so not compared)" : ""}` });
  }
  out.push({ id: "site-hours", label: "Hours on the website's business schema", ok: !scanned || site.hours == null ? null : !!site.hours, detail: !scanned ? "Website not scanned yet" : site.hours ? "openingHours in schema" : "Not in the site's schema" });
  if (site.phone == null) out.push({ id: "site-phone", label: "Phone number in the website's business schema", ok: scanned ? false : null,
    detail: !scanned ? "Website not scanned yet" : `No telephone in the site's schema${site.pagePhone ? ` (the homepage shows ${fmtPhone(normPhone(site.pagePhone))})` : ""}` });
  return out;
}

/** The Business Score: the parts that could be checked, weighted. */
export function businessScore(parts) {
  const known = Object.entries(parts).filter(([, v]) => v != null);
  if (!known.length) return null;
  const w = known.reduce((a, [k]) => a + PARTS[k].weight, 0);
  return Math.round(known.reduce((a, [k, v]) => a + v * PARTS[k].weight, 0) / w);
}

/**
 * The profiles a business's own website links to (schema sameAs and hasMap, and links on the homepage), and every
 * name it goes by (schema name and alternateName). These are checked directly: the most reliable evidence there is.
 */
export async function siteProfiles(origin) {
  const home = await fetchPage(origin + "/");
  if (home.status !== 200) return { links: [], maps: null, names: [], phones: [] };
  const p = parsePage(home.html), items = parseJsonld(p.jsonld).items;
  // The phones a visitor sees: tel: links first, then numbers in the page's text.
  const phones = [...new Set([...p.links.filter((l) => /^tel:/i.test(l.href)).map((l) => normPhone(decodeURIComponent(l.href.slice(4)))), ...phonesIn(p.text)].filter(Boolean))];
  const links = new Set(), names = new Set();
  let maps = null;
  for (const i of items) {
    for (const u of [].concat(i.sameAs || [], i.hasMap || [], i.url || [])) if (typeof u === "string" && /^https?:/.test(u)) links.add(u);
    if (typeof i.hasMap === "string") maps = i.hasMap;
    for (const n of [].concat(i.name || [], i.alternateName || [])) if (typeof n === "string" && n.trim() && schemaTypes(i).some((t) => !["WebSite", "WebPage", "FAQPage", "Question", "Answer", "ImageObject", "BreadcrumbList"].includes(t))) names.add(n.trim());
  }
  for (const m of home.html.matchAll(/href=["'](https?:\/\/[^"'#]+)["']/gi)) if (/(yelp|bbb|facebook|nextdoor|instagram|linkedin|houzz|angi|thumbtack|porch|bark|buildzoom|homeguide|yellowpages|manta|hotfrog|foursquare|alignable|maps\.google|google\.[a-z.]+\/maps|g\.page|maps\.app\.goo\.gl|bing\.com\/maps|maps\.apple)/i.test(m[1])) links.add(m[1]);
  if (!maps) maps = [...links].find((u) => /maps\.google|google\.[a-z.]+\/maps|g\.page|maps\.app\.goo\.gl/i.test(u)) || null;
  return { links: [...links], maps, names: [...names], phones };
}
/**
 * Are two names (or a name and a web address) the same business? "York's Jolly Light Installers" and
 * yorksjollylights.com are: the address is the name's own words run together (common trade words may be left out,
 * a plural "s" added). "Summit Ridge Electric" and summitridgeroofing.com aren't: "roofing" isn't in the name.
 */
const LEGAL_WORDS = new Set("llc inc co corp ltd company corporation incorporated limited pllc llp lp the".split(" "));
const squash = (s) => String(s || "").toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "").replace(/\.[a-z.]+$/, "").replace(/[^a-z0-9]/g, "");
const isAddress = (s) => /^https?:\/\/|^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(String(s || "").trim());
/** A name's words (no LLC, Inc, "the"); a web address is one word ("yorksjollylights"). */
const nameWords = (s) => (isAddress(s) ? [squash(s)] : String(s || "").toLowerCase().replace(/['’]/g, "").match(/[a-z0-9]+/g) || []).filter((w) => w && !LEGAL_WORDS.has(w));
/** Is `target` the words run together, in order, using every distinctive word (others may be skipped, a plural "s" added)? */
function runsTogether(target, words) {
  const must = words.map((w) => !COMMON.has(w));
  if (!must.some(Boolean)) must.fill(true);
  const go = (at, i) => {
    if (i === words.length) return at === target.length;
    if (!must[i] && go(at, i + 1)) return true;
    const w = words[i];
    if (!target.startsWith(w, at)) return false;
    return go(at + w.length, i + 1) || (target[at + w.length] === "s" && go(at + w.length + 1, i + 1));
  };
  return target.length >= 4 && go(0, 0);
}
export function sameBusiness(a, b) {
  const wa = nameWords(a), wb = nameWords(b), x = wa.join(""), y = wb.join("");
  if (!x || !y) return false;
  if (x === y) return x.length >= 4;
  return runsTogether(y, wa) || runsTogether(x, wb);
}
export const namesMe = (text, biz) => [biz.name, ...(biz.altNames || [])].filter(Boolean).some((n) => namesBusiness(text, n));

/** Open a profile page and confirm it's up and names the business (some sites block apps: then it's "linked"). */
async function verifyProfile(url, biz) {
  try {
    const r = await withTimeout((signal) => fetch(url, { signal }), 14000);
    if (!r) return "linked";
    if (r.status === 404 || r.status === 410) return "broken";
    if (!r.ok) return "linked";
    const html = await r.text();
    return namesMe(html.slice(0, 400000), biz) ? "verified" : "linked";
  } catch { return "linked"; }
}

// ---------------------------------------------------------------- the audit
/**
 * Run a business audit.
 *  biz: { name, city, category, origin }. scan: the site's newest whole-site scan (for its score, schema facts and pages).
 *  search(queries): [{ q, serp }] in the same order (null serp if a page couldn't be read).
 *  rate(origin): a rateSite result for a competitor's website (or null to skip rating competitors).
 */
export async function runBusinessAudit({ biz, scan, websiteScore = null, search, searchProfile = null, rate, ownBusinesses = [], onProgress = () => {} }) {
  // Your other businesses and clients aren't this one's competitors.
  const isOwn = (name, origin) => ownBusinesses.some((o) => (origin && o.origin && sameDomain(origin, o.origin)) || [o.name, o.origin].some((x) => x && (namesBusiness(name, x) || sameBusiness(name, x))));
  // The Google profile first (on Google Maps when the caller can, where the full profile shows): it also tells
  // what the business does when that wasn't filled in.
  biz = { ...biz };
  onProgress("Reading the profiles your website links to…");
  const own = await siteProfiles(biz.origin).catch(() => ({ links: [], maps: null, names: [] }));
  // The site's other names count as yours only when they resemble the name given or the web address.
  biz.altNames = [...new Set([...(biz.altNames || []), ...own.names])].filter((n) => n !== biz.name && (namesBusiness(n, biz.name) || namesBusiness(biz.name, n) || sameBusiness(n, biz.name) || sameBusiness(n, biz.origin)));
  const profileQ = auditSearches(biz, [])[0].q;
  onProgress(`Looking up ${biz.name} on Google…`);
  // Your own Google Maps link opens exactly your profile; a name search can land on someone else's.
  let profileSerp = own.maps && searchProfile ? await searchProfile(own.maps).catch(() => null) : null;
  if (!profileSerp?.business || !namesMe(profileSerp.business.name, biz))
    profileSerp = searchProfile ? await searchProfile(profileQ).catch(() => null) : (await search([profileQ]))[0]?.serp || null;
  // The map pack on a results page, or the list of places when Google Maps shows several matches.
  const packMe = [...(profileSerp?.local || []), ...(profileSerp?.places || [])].find((m) => namesMe(m.name, biz));
  const foundPanel = profileSerp?.business && namesMe(profileSerp.business.name, biz) ? profileSerp.business : null;
  // No full panel, but the business is in the map pack: that's its profile, with what the map pack shows.
  const panel = foundPanel || (packMe ? { name: packMe.name, rating: packMe.rating, reviews: packMe.reviews, category: packMe.category, address: packMe.address, website: null, claimed: null, hasHours: null } : null);
  if (!biz.category && panel?.category) biz.category = panel.category.toLowerCase();

  const dirs = directoriesFor(await loadDirectories(), biz.category);
  // Listings your website links to are opened and checked directly; Google is searched only for the rest.
  const linked = new Map();
  for (const u of own.links) { const h = hostOf(u); const d = dirs.find((x) => x.domain && (h === x.domain || h.endsWith("." + x.domain))); if (d && !linked.has(d.id)) linked.set(d.id, u); }
  const plan = auditSearches(biz, dirs.filter((d) => !linked.has(d.id))).filter((p) => p.kind === "listings");
  onProgress(`Searching Google ${plan.length} more times: competitors and listings…`);
  const got = await search(plan.map((p) => p.q));
  plan.unshift({ kind: "profile", q: profileQ }); got.unshift({ q: profileQ, serp: profileSerp });
  const serpOf = (kind) => got[plan.findIndex((p) => p.kind === kind)]?.serp || null;
  let profile = panel ? auditBusiness(panel, { keyword: biz.category || "", mySite: biz.origin, local: profileSerp?.local || [] }) : null;

  // Listings
  const listings = [];
  plan.forEach((p, i) => { if (p.kind === "listings") listings.push(...readListings(got[i]?.serp, p.ids.map((id) => dirs.find((d) => d.id === id)), biz)); });
  for (const [id, url] of linked) {
    onProgress(`Checking your ${dirs.find((d) => d.id === id).name} page…`);
    const v = await verifyProfile(url, biz);
    listings.push({ id, status: v === "broken" ? "missing" : "listed", url, phones: [], source: v === "verified" ? "Linked from your website · page checked" : v === "broken" ? "Your website links to it, but the page is gone" : "Linked from your website" });
  }
  for (const l of listings) if (l.status === "listed" && !l.source) l.source = "Found on Google";
  for (const d of dirs.filter((x) => !x.domain)) listings.push({ id: d.id, status: "unknown", url: null, phones: [] });
  const q = encodeURIComponent(`${biz.name} ${locationsOf(biz)[0] || ""}`.trim());
  for (const l of listings) Object.assign(l, (({ name, signup, check, steps, core, why, note }) => ({ name, signup, check: check?.replace("{q}", q) || null, steps, core: !!core, why, note }))(dirs.find((d) => d.id === l.id)));
  if (panel || own.maps) listings.unshift({ id: "google", name: "Google Business Profile", core: true, status: "listed", url: own.maps || null, phones: panel?.phone ? phonesIn(panel.phone) : [],
    source: foundPanel ? (own.maps ? "Your Google Maps link · profile read" : "Found on Google") : own.maps ? "Linked from your website" : "In the map pack" });

  // Consistency, from the site's own schema and what was found
  const ent = scan?.entity || {};
  const site = { phone: ent.phone ?? null, pagePhone: own.phones?.[0] || null, address: ent.address ?? null, hours: scan ? ent.hours ?? null : null };
  const consistency = consistencyChecks({ site, profile: panel, listings, scanned: !!scan });

  // Mentions: other websites that name the business (reviews, news, suppliers, partners), and whether they link to it.
  const myPhone = normPhone(site.phone) || normPhone(site.pagePhone) || normPhone(panel?.phone) || null;
  const mq = mentionSearches(biz, myPhone);
  onProgress("Looking for other websites that mention you…");
  const mgot = await search(mq.map((m) => m.q)).catch(() => []);
  const mlist = readMentions(mq.map((m, i) => ({ serp: mgot[i]?.serp || null, byPhone: i > 0 })), biz, { names: (t) => namesMe(t, biz), phonesIn, myPhone });
  if (mlist.length) { onProgress(`Checking which of ${mlist.length} mentions link to your website…`); await checkLinks(mlist, biz, { names: (t) => namesMe(t, biz) }).catch(() => 0); }
  const mentions = mgot.some((g) => g?.serp && !g.serp.blocked) ? { list: mlist, ...mentionsSummary(mlist), queries: mq.map((m) => m.q) } : null;

  // Competitors
  onProgress("Rating competitors' websites…");
  // Competitors: the careful finder (several searches, map pack first, every website checked, distance).
  const fc = await findCompetitors({ biz, search, searchProfile, ownBusinesses, onProgress, maxLookups: 4 });
  const mapPack = fc.mapPack, searches = fc.searches;
  if (fc.category && !biz.category) biz.category = fc.category;
  const found = { sites: fc.list.slice(0, 5).map((c) => ({ ...c, fromPack: c.inPack, packAddress: c.address, seenIn: c.hits })), mapPack };
  const mine = await detectTargets(biz.origin + "/").catch(() => null);
  const myPhrases = [...new Set([...(biz.services || []), ...(mine?.services || []).map((s) => s.phrase)])].slice(0, 16);
  const myServices = new Set(myPhrases.flatMap((ph) => terms(ph)));
  // Against the map pack the finder saw: reviews compared with the businesses really competing.
  if (panel && mapPack.length) profile = auditBusiness(panel, { keyword: biz.category || "", mySite: biz.origin, local: mapPack });
  const competitors = [], dropped = [...fc.dropped];
  for (const c of found.sites) {
    onProgress(`Rating ${c.origin ? hostOf(c.origin) : c.name}…`);
    // A slow or huge site shouldn't hold up the audit: each gets a few minutes at most, then is told to stop.
    // rate(origin, { signal }): pass the signal on to rateSite so its crawl stops too.
    const r = rate && c.origin ? await withTimeout((signal) => Promise.resolve(rate(c.origin, { signal })).catch(() => null), 150000) : null;
    const t = c.origin ? await withTimeout((signal) => detectTargets(c.origin + "/", { signal }).catch(() => null), 45000) : null;
    const services = (t?.services || []).map((s) => s.phrase).slice(0, 14);
    const offers = services.filter((ph) => terms(ph).some((w) => !myServices.has(w))).slice(0, 6);
    const pack = found.mapPack.find((m) => namesBusiness(m.name, c.name) || namesBusiness(c.name, m.name)) || null;
    // Double-check it's a business like this one: in the map pack, or its site states an address, a phone or services.
    if (c.origin && !c.fromPack && !pack && !r?.entity?.address && !r?.entity?.phone && services.length < 2) {
      dropped.push({ name: c.name, origin: c.origin, why: t?.error || r == null ? "its website couldn't be read" : "its website doesn't look like a local business (no address, phone or services)" });
      continue;
    }
    competitors.push({ ...c, scores: r?.scores ? { overall: r.scores.overall, seo: r.scores.seo, aeo: r.scores.aeo, geo: r.scores.geo } : null, offers, services,
      pages: r?.pages_rated ?? null, entity: r?.entity || null, pack });
  }

  // Where everyone is, for the map: coordinates from each site's schema, else its address looked up on OpenStreetMap.
  onProgress("Placing everyone on the map…");
  const locate = async (e) => (e?.lat != null ? { lat: e.lat, lng: e.lng } : e?.address ? await geocode(e.address).catch(() => null) : null);
  const firstLoc = locationsOf(biz)[0];
  const myPack = mapPack.find((x) => namesMe(x.name, biz));
  const place = (await locate(ent)) || (panel?.address ? await geocode(panel.address).catch(() => null) : null) || (myPack?.address ? await geocode(myPack.address).catch(() => null) : null)
    || (firstLoc ? { ...(await locateTown(firstLoc).catch(() => null)), approx: true } : null);
  for (const c of competitors) c.place = c.place || (await locate(c.entity)) || (c.packAddress ? await geocode(c.packAddress).catch(() => null) : null);
  if (place && !place.approx) for (const c of [...competitors]) {
    const km = c.place ? distanceKm(place, c.place) : null;
    if (km != null && km > 120 && !c.fromPack) { competitors.splice(competitors.indexOf(c), 1); dropped.push({ name: c.name, origin: c.origin, why: `it's ${Math.round(km)} km away` }); }
    else c.km = km == null ? null : Math.round(km);
  }

  // Double-check listings Google didn't show: search each important one again, a different way (no quotes or town).
  const recheck = listings.filter((l) => l.status === "missing" && l.core).slice(0, 4);
  if (recheck.length) {
    onProgress(`Double-checking ${recheck.length} listing${recheck.length === 1 ? "" : "s"}…`);
    const again = await search(recheck.map((l) => `${biz.name} site:${dirs.find((d) => d.id === l.id).domain}`)).catch(() => []);
    recheck.forEach((l, i) => {
      const [res] = readListings(again[i]?.serp, [dirs.find((d) => d.id === l.id)], biz);
      l.checked = 2;
      if (res.status === "listed") Object.assign(l, { status: "listed", url: res.url, phones: res.phones, foundOnSecondLook: true });
    });
  }

  // Parts and score
  const core = listings.filter((l) => l.status !== "unknown");
  const listingScore = core.length ? core.reduce((a, l) => a + (l.status === "listed" ? (l.core ? 3 : 1) : 0), 0) / core.reduce((a, l) => a + (l.core ? 3 : 1), 0) : null;
  const rv = profile?.checks.filter((c) => c.id === "rating" || c.id === "reviews").map((c) => c.ok);
  const parts = {
    website: websiteScore ?? scan?.scores?.overall ?? null,
    // Searched, but Google showed no profile for the name and town: counted as missing.
    profile: profile ? profile.score : pageWasRead(profileSerp) ? 0 : null,
    listings: listingScore == null ? null : Math.round(100 * listingScore),
    consistency: ratio(consistency.map((c) => c.ok)) == null ? null : Math.round(100 * ratio(consistency.map((c) => c.ok))),
    reviews: rv && ratio(rv) != null ? Math.round(100 * ratio(rv)) : null,
  };
  // Found first, then the important ones still missing, then the rest.
  const rank = (l) => (l.status === "listed" ? 0 : l.status === "missing" ? (l.core ? 1 : 2) : 3);
  listings.sort((a, b) => rank(a) - rank(b) || (b.core ? 1 : 0) - (a.core ? 1 : 0));
  const report = { t: new Date().toISOString(), biz, parts, score: businessScore(parts), profile, profileQuery: plan[0].q, listings, consistency, competitors,
    mapPack: found.mapPack, searches, mentions, searched: plan.length + recheck.length + mq.length, unread: [...got, ...mq.map((m, i) => mgot[i] || {})].filter((g) => !g.serp || g.serp.blocked).length,
    verified: { listingsRechecked: recheck.length, foundOnSecondLook: recheck.filter((l) => l.foundOnSecondLook).length, dropped, profileFrom: foundPanel ? (searchProfile ? "Google Maps" : "Google's business panel") : panel ? "the map pack" : null },
    me: { services: myPhrases, place: place?.lat != null ? place : null, scores: scan?.scores ? { overall: websiteScore ?? scan.scores.overall, seo: scan.scores.seo, aeo: scan.scores.aeo, geo: scan.scores.geo } : null,
      rating: panel?.rating ?? packMe?.rating ?? null, reviews: panel?.reviews ?? packMe?.reviews ?? null, pages: scan?.pagesRated ?? null,
      bestPack: searches.filter((s) => s.minePack).sort((a, b) => a.minePack - b.minePack)[0] || null,
      bestOrganic: searches.filter((s) => s.mine).sort((a, b) => a.mine - b.mine)[0] || null } };
  report.issues = issuesFrom(report);
  report.levers = levers(report);
  return report;
}

/**
 * Was this Google page really read? A results page with its results list, or a Maps page with its place or its list
 * of places. A robot check, an empty read or a Maps list that couldn't be parsed is unknown, so "no profile" can't be said.
 */
export function pageWasRead(s) {
  if (!s || s.blocked) return false;
  if (s.kind === "maps") return !!s.business || (Array.isArray(s.places) && s.places.length > 0);
  return Array.isArray(s.organic);
}

// ---------------------------------------------------------------- what to do, step by step
/** Each problem found, biggest first, with the steps to fix it. */
export function issuesFrom(r) {
  const out = [];
  const add = (part, title, why, steps, link = null, size = 1) => out.push({ part, title, why, steps, link, size });
  if (!r.profile && r.parts.profile === 0) add("profile", "No Google Business Profile found", `Google showed no business profile when searching "${r.profileQuery}". Without one you can't appear in the map pack, where most local customers pick a business.`,
    ["Go to business.google.com and sign in with the Google account the business will own.", `Search for "${r.biz.name}". If it's there, choose Claim; if not, choose Add your business.`,
      "Pick the primary category that matches your main service exactly.", "Add your phone, website, service area (or address if customers visit you) and hours.",
      "Verify the profile when Google asks (video, phone or postcard). It shows up after verification."], "https://business.google.com", 5);
  for (const c of r.profile?.checks || []) if (c.ok === false) add("profile", c.label, c.detail, [c.fix], "https://business.google.com", c.weight);
  for (const l of r.listings) if (l.status === "missing") add("listings", `Not listed on ${l.name}`, l.why || `Google didn't show a ${l.name} listing for ${r.biz.name}.`,
    l.steps?.length ? l.steps : [`Open ${l.signup} and search for your business.`, "Claim it if it exists, or add it. Use exactly the same name, phone and address as your website.", "Add your website, hours, photos and a short description."], l.signup, l.core ? 3 : 1);
  for (const l of r.listings) if (l.status === "unknown" && l.check) add("listings", `Check ${l.name}`, `${l.name} can't be checked from a Google search. Look it up there.`, l.steps?.length ? l.steps : [`Open ${l.check} and search for your business.`], l.check, l.core ? 2 : 1);
  for (const c of r.consistency) if (c.ok === false) add("consistency", c.label, c.detail, ({
    "phone-match": ["Pick one main phone number.", "Change it on every listing that shows a different one (the ones above), and on the website.", "Update the website's LocalBusiness schema telephone to match."],
    "address-match": ["Pick the exact address format the post office uses.", "Use it on the website, its schema and the Google profile (Edit profile › Location)."],
    "site-hours": ["Add openingHoursSpecification to the website's LocalBusiness schema, matching the Google profile.", "Show the hours on the contact page too."],
    "site-phone": ["Add telephone to the website's LocalBusiness schema, in the same format as on Google."],
  })[c.id] || [], null, 2);
  for (const m of r.mentions?.wrongPhone || []) add("consistency", `Different phone number on ${m.host}`, `${m.host} shows ${m.phones.map(fmtPhone).join(", ")} for ${r.biz.name}. An old number there sends calls to the wrong place and makes Google less sure of your details.`,
    ["Open the page and look for an edit, claim or contact link.", "Ask them to change it to your main number (the one on your website and Google)."], m.url, 2);
  for (const m of r.mentions?.unlinked || []) add("mentions", `${m.host} mentions you but doesn't link to you`, `"${m.title}" names ${r.biz.name} without a link to your website. A link from a real local site is one of the strongest signals for Google, and this one is the easiest to get: they already know you.`,
    ["Find who runs the page (a contact page, the author, or the business you worked with).", `Thank them for the mention and ask if they'd add a link to ${r.biz.origin}.`, "Keep it short and friendly. Never pay for a link."], m.url, 1);
  for (const c of r.competitors) if (c.offers.length) add("website", `${c.name} lists services you don't`, `Their site has pages or headings for: ${c.offers.join(", ")}.`,
    ["If you offer these, give each its own page: what it is, the area you serve, prices or a range, photos, and a call to action.", "Link each new page from your homepage and services page.", "If you don't offer them, ignore this."], null, 1);
  return out.sort((a, b) => b.size - a.size);
}

// ---------------------------------------------------------------- the plan: the few things that would move the most
const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

/** Services: who offers what. Rows are services (yours and theirs, similar names merged); cells say who lists each. */
export function serviceMatrix(r) {
  const key = (ph) => terms(ph).sort().join(" ");
  const close = (a, b) => { const A = new Set(terms(a)), B = new Set(terms(b)); const both = [...A].filter((w) => B.has(w)).length; return both / Math.max(1, Math.min(A.size, B.size)) >= 0.75; };
  const rows = [];
  const addRow = (ph, who) => { if (!key(ph)) return; let row = rows.find((x) => close(x.name, ph)); if (!row) rows.push((row = { name: ph, who: new Set() })); row.who.add(who); };
  (r.me?.services || []).forEach((ph) => addRow(ph, "me"));
  r.competitors.forEach((c) => (c.services || []).forEach((ph) => addRow(ph, c.origin)));
  const list = rows.map((x) => ({ name: x.name, me: x.who.has("me"), rivals: r.competitors.filter((c) => x.who.has(c.origin)).map((c) => c.origin) }));
  return {
    only: list.filter((x) => x.me && !x.rivals.length),
    shared: list.filter((x) => x.me && x.rivals.length).sort((a, b) => b.rivals.length - a.rivals.length),
    gaps: list.filter((x) => !x.me && x.rivals.length).sort((a, b) => b.rivals.length - a.rivals.length),
  };
}

/**
 * The biggest levers, in order, each with why (from this audit's own numbers) and the steps. impact: 3 biggest, 2 big, 1 helps.
 * Nothing here is a promise of rankings; it's where the gaps against these competitors are largest.
 */
export function levers(r) {
  const out = [];
  const add = (id, impact, title, detail, steps, link = null) => out.push({ id, impact, title, detail, steps, link });
  const peers = (r.mapPack || []).filter((m) => !namesMe(m.name, r.biz) && m.reviews != null);
  const peerReviews = median(peers.map((m) => m.reviews)), most = peers.reduce((a, m) => Math.max(a, m.reviews), 0);
  const myReviews = r.me?.reviews;
  if (!r.profile && r.parts.profile === 0) add("profile", 3, "Get on Google Maps", "Google showed no business profile for you, so you can't appear in the map pack at all. This comes before everything else.",
    ["Create or claim your profile at business.google.com.", "Pick the primary category that matches your main service.", "Add phone, website, hours and service area, then verify."], "https://business.google.com");
  if (myReviews != null && peerReviews && myReviews < peerReviews) {
    const big = myReviews < peerReviews / 2;
    add("reviews", big ? 3 : 2, "Get more Google reviews", `You have ${myReviews} reviews; ${peers.length === 1 ? `the other business in the map pack has ${most}` : `the other businesses in the map pack have ${peerReviews} (typical) and up to ${most}`}. Review count is one of the strongest signals for who shows in the map pack, and it's what customers compare first.`,
      ["Text every finished customer a direct review link (Google profile › Ask for reviews gives you one).", `Aim to close the gap to ${peerReviews} steadily: a few every week beats a burst.`, "Answer every bad review, and good ones where you have something useful to add. Keep it personal; don't work in services or towns for SEO.", "Never buy, filter or reward reviews: Google removes them and can suspend the profile."]);
  }
  if (r.me?.rating != null && r.me.rating < 4.5) add("rating", 2, "Lift your star rating", `You're at ${r.me.rating} stars${peers.length ? `; the map pack averages ${(peers.reduce((a, m) => a + (m.rating || 0), 0) / peers.length).toFixed(1)}` : ""}. Many customers filter to 4.5+.`,
    ["Answer every low review calmly and offer to fix the problem.", "Ask happy repeat customers for reviews to balance older bad ones."]);
  const unclaimed = r.profile?.checks.find((c) => c.id === "claimed" && c.ok === false);
  if (unclaimed) add("claim", 3, "Claim your Google profile", "Google shows \"Claim this business\": anyone can suggest edits to it and it ranks worse until you own it.", [unclaimed.fix], "https://business.google.com");
  const missingCore = r.listings.filter((l) => l.status === "missing" && l.core);
  if (missingCore.length) add("listings", missingCore.length >= 3 ? 2 : 1, `Get listed on ${missingCore.length} important site${missingCore.length === 1 ? "" : "s"}`, `Not found on ${missingCore.map((l) => l.name).join(", ")}. These pages rank for your name, feed Apple Maps, Bing and AI assistants, and are all free.`,
    ["Open the Listings tab and press Add free on each.", "Use exactly the same name, phone and address as Google."]);
  const best = r.competitors.filter((c) => c.scores).sort((a, b) => b.scores.overall - a.scores.overall)[0];
  const mine = r.parts.website;
  if (best && mine != null && best.scores.overall > mine) add("website", best.scores.overall - mine >= 15 ? 2 : 1, "Improve your website", `Your site scores ${mine}; ${best.name} scores ${best.scores.overall}. The site rating lists what to fix first, by points gained.`,
    ["Open Overview and copy the fix prompt.", "Fix the top items, then scan again to confirm."]);
  const m = serviceMatrix(r);
  if (m.gaps.length) add("services", m.gaps.length >= 3 ? 2 : 1, "Add pages for services you offer that you don't show", `Competitors have pages for ${m.gaps.slice(0, 4).map((x) => x.name).join(", ")}${m.gaps.length > 4 ? ` and ${m.gaps.length - 4} more` : ""}. If you do these, a page for each lets you rank for them.`,
    ["For each service you actually offer: one page with what it is, where you do it, a price range, photos and a call to action.", "Link each from your homepage and services page."]);
  if (m.only.length) add("unique", 1, "Lead with what only you offer", `None of these competitors lists ${m.only.slice(0, 4).map((x) => x.name).join(", ")}. That's where you face the least competition.`,
    ["Put these services on your homepage and Google profile (services and posts).", "Add them to your Google profile's secondary categories if one fits."]);
  if (r.mentions) {
    const { earned, unlinked, total } = r.mentions;
    if (earned < 3) add("mentions", earned ? 1 : 2, "Get mentioned on more local websites", `Google found ${total} other site${total === 1 ? "" : "s"} naming you, ${earned} of them news or other real websites (not directories or social). Mentions on local sites tell Google and AI assistants you're real and well known, which helps the map pack and AI answers.`,
      ["Ask suppliers, manufacturers and partners to list you as a dealer, installer or partner, with a link.", "Join the local chamber of commerce and business groups; most list members with a link.", "Sponsor a local team or event, or send a short story about a local job to the local paper or Patch.", "Never buy links or mentions."]);
    if (unlinked.length) add("unlinked", 1, `Ask ${unlinked.length} site${unlinked.length === 1 ? "" : "s"} that mention you for a link`, `${unlinked.map((m) => m.host).join(", ")} already name${unlinked.length === 1 ? "s" : ""} you but ${unlinked.length === 1 ? "doesn't" : "don't"} link to your website. These are the easiest links you'll get.`,
      ["Open the Mentions tab to see each page.", "Thank them and ask for a link to your website."]);
  }
  const phone = r.consistency.find((c) => c.id === "phone-match" && c.ok === false);
  if (phone) add("nap", 2, "Use one phone number everywhere", `Different numbers show up: ${phone.detail}. Mismatches split your identity across Google, maps and directories.`,
    ["Pick one main number.", "Change it on every listing and on your website and its schema."]);
  return out.sort((a, b) => b.impact - a.impact);
}

// ---------------------------------------------------------------- what the business is, filled in for you
/** The towns a business serves (areas that are towns, not counties or states), in order. */
export function marketsOf(biz) {
  const state = parsePlace(locationsOf(biz)[0]).state;
  return (biz.areas || []).filter((a) => !/county|township|state|region|area|pennsylvania|maryland|virginia|^[A-Z]{2}$/i.test(a) && a.split(/\s+/).length <= 3)
    .map((a) => (/,\s*[A-Z]{2}\b/.test(a) || !state ? a : `${a}, ${state}`)).slice(0, 3);
}
/** The places a business works, oldest field (city) included. */
export const locationsOf = (biz) => [...new Set([...(biz.locations || []), biz.city].filter((x) => x && String(x).trim()).map((x) => String(x).trim()))];

const GENERIC_TYPES = new Set(["Organization", "LocalBusiness", "ProfessionalService", "HomeAndConstructionBusiness", "Corporation", "Store", "WebSite", "WebPage", "Thing", "Place", "CreativeWork", "Brand", "OnlineBusiness", "Service"]);
// A schema type that names a trade: "RoofingContractor", "HVACBusiness", "Electrician", "BeautySalon".
const TRADE_TYPE = /(Contractor|Business|Store|Shop|Service|Agency|Restaurant|Dentist|Clinic|Electrician|Plumber|Locksmith|Roofing|Company|Office|Center|Studio|Salon|Firm|Attorney|Physician|Bakery|Cafe|Bar|Hotel|Dealer|Repair)$/;
const typeWords = (t) => String(t).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const cityOf = (a) => {
  if (!a) return null;
  if (typeof a === "object") return [a.addressLocality, a.addressRegion].filter((x) => typeof x === "string" && x.trim()).join(", ") || null;
  // "1 Main St, York, PA 17401" -> "York, PA"
  const parts = String(a).split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const last = parts[parts.length - 1].replace(/\b\d{5}(-\d{4})?\b/, "").trim(), prev = parts[parts.length - 2];
  return /^[A-Z]{2}$/.test(last) ? `${prev}, ${last}` : parts.length >= 3 ? `${parts[parts.length - 2]}, ${last}` : null;
};
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const clock = (t) => { const m = String(t || "").match(/^(\d{1,2}):(\d{2})/); if (!m) return null; const h = +m[1] % 24, ap = h < 12 ? "AM" : "PM", h12 = h % 12 || 12; return `${h12}${m[2] !== "00" ? ":" + m[2] : ""} ${ap}`; };
/**
 * A business's opening hours from its schema, as one line: "Mon–Fri 9 AM–5 PM, Sat 10 AM–2 PM". Reads
 * openingHoursSpecification (dayOfWeek, opens, closes) or openingHours ("Mo-Fr 09:00-17:00"). null when it has neither.
 */
export function hoursOf(ent) {
  if (!ent) return null;
  const day = (d) => DAYS.findIndex((x) => String(d).replace(/^.*\//, "").toLowerCase().startsWith(x.toLowerCase()));
  const per = new Array(7).fill(null);
  for (const sp of [].concat(ent.openingHoursSpecification || [])) {
    if (!sp || typeof sp !== "object") continue;
    const span = sp.opens && sp.closes ? (/^00:00/.test(sp.opens) && /^(23:59|00:00|24:00)/.test(sp.closes) ? "open 24 hours" : `${clock(sp.opens)}–${clock(sp.closes)}`) : null;
    for (const d of [].concat(sp.dayOfWeek || [])) { const i = day(d); if (i >= 0 && span) per[i] = per[i] && per[i] !== span ? `${per[i]}, ${span}` : span; }
  }
  if (!per.some(Boolean)) {
    const AB = { mo: 0, tu: 1, we: 2, th: 3, fr: 4, sa: 5, su: 6 };
    for (const line of [].concat(ent.openingHours || []).flatMap((x) => String(x).split(/,(?=\s*[A-Za-z])/))) {
      const m = line.trim().match(/^([A-Za-z]{2})(?:\s*-\s*([A-Za-z]{2}))?\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
      if (!m || !(m[1].toLowerCase() in AB)) continue;
      const a = AB[m[1].toLowerCase()], b = m[2] && m[2].toLowerCase() in AB ? AB[m[2].toLowerCase()] : a;
      for (let i = a; i <= b; i++) per[i] = `${clock(m[3])}–${clock(m[4])}`;
    }
  }
  if (!per.some(Boolean)) return null;
  const out = [];
  for (let i = 0; i < 7; i++) {
    if (!per[i]) continue;
    let j = i; while (j + 1 < 7 && per[j + 1] === per[i]) j++;
    out.push(`${DAYS[i]}${j > i ? "–" + DAYS[j] : ""} ${per[i]}`); i = j;
  }
  return out.join(", ");
}
const flatPlace = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const names = (v) => [].concat(v || []).map((x) => (typeof x === "string" ? x : x?.name || x?.address?.addressLocality)).filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim());

// Menu links that aren't something the business sells.
const NOT_SERVICE = /\b(home|about|contact|blog|news|faqs?|gallery|portfolio|projects?|reviews?|testimonials?|careers?|jobs|team|privacy|terms|policy|login|log in|sign (in|up)|account|cart|checkout|shop now|order now|book (now|online)|schedule|quote|estimate|coupons?|specials?|offers?|financing|guides?|resources|locations?|areas?|search|results|download|app|messages?|email|reminders?|explore|content|learn more|read more|see (more|our|recent)|view|click|call|why|our work|commercial|residential|menu|directions|map|sitemap|pdf|author|tips|deals|donate|foundation|insurance|before and after|your|our|my)\b/i;
// "What it costs", "X vs. Y", "how to choose": guides, not services.
const QUESTIONISH = /^(what|how|why|when|which|who|other|all|view|see|more)\b|\b(vs|versus|cost|costs|price|prices|pricing|guide|near me)\b/i;
const stem5 = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);

// Text of a link with a space between its parts ("Dental Implants" + "East" isn't "Dental ImplantsEast").
const textOf = (el) => [...el.childNodes].map((n) => (n.nodeType === 3 ? n.textContent : n.nodeType === 1 ? " " + textOf(n) + " " : "")).join("");

/** The site's own menu: internal links whose text names the page they open ("Drain Cleaning" -> /drain-cleaning/). */
function menuServices(html, origin) {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const out = new Map(), host = hostOf(origin);
  for (const a of doc.querySelectorAll("a[href]")) {
    let u; try { u = new URL(a.getAttribute("href"), origin); } catch { continue; }
    if (hostOf(u.href) !== host || u.pathname === "/" || /\.(pdf|jpe?g|png)$/i.test(u.pathname)) continue;
    const text = textOf(a).replace(/\s+/g, " ").trim(), words = text.split(" ");
    if (words.length < 1 || words.length > 5 || /\d|[?!|→›»]|,\s*[A-Z]{2}\b/.test(text) || NOT_SERVICE.test(text)) continue;
    // The link's address has to name it too, so taglines and buttons are left out.
    const path = u.pathname.toLowerCase();
    if (/area|location|city|town|county/.test(path)) continue;
    if (!terms(text).some((w) => w.length > 2 && path.includes(stem5(w)))) continue;
    const k = text.toLowerCase().replace(/^(get|find|book|schedule|request|explore)\s+/, "");
    if (k.includes("@")) continue;
    if (!out.has(k)) out.set(k, { phrase: k, path });
  }
  return [...out.values()];
}

/**
 * Fill in a business's details from its own website: name, what it does, every address it lists, the areas it
 * serves, its services and its phone. What it does is worked out from everywhere the site says it (title,
 * description, headings, menu, schema and text), matched against Google's business categories (categories.js);
 * services come from its schema and its menu. Each comes back with where it was found.
 */
export async function detectBusiness(origin) {
  const home = await fetchPage(origin + "/");
  if (home.status !== 200) throw new Error(`Couldn't read ${origin} (${home.status ?? home.error})`);
  const p = parsePage(home.html);
  const items = parseJsonld(p.jsonld).items;
  const ents = items.filter((i) => schemaTypes(i).some((t) => !["WebSite", "WebPage", "BreadcrumbList", "FAQPage", "ImageObject", "Person", "Review", "Offer", "Product"].includes(t)) && (i.name || i.address));
  const ent = ents.find((i) => i.address) || ents[0] || null;
  const t = await detectTargets(origin + "/").catch(() => null);
  const specific = ents.flatMap((e) => schemaTypes(e)).find((x) => !GENERIC_TYPES.has(x) && TRADE_TYPE.test(x));
  const menu = menuServices(home.html, origin);
  const name = (typeof ent?.name === "string" && ent.name) || p.og?.["og:site_name"] || (p.title || "").split(/\s[|–—-]\s/).pop().trim() || null;
  const schemaServices = [...items.filter((i) => schemaTypes(i).includes("Service")).map((i) => i.name || i.serviceType).filter((x) => typeof x === "string"),
    ...names(ent?.makesOffer?.map?.((o) => o.itemOffered) || [])];
  // Services: the schema's, then the menu's, then service pages the site has (a page whose address names it).
  const pageServices = (t?.services || []).filter((s) => s.pages.some((pg) => pg !== "/" && terms(s.phrase).some((w) => pg.toLowerCase().includes(stem5(w))))).map((s) => s.phrase);
  // A short menu often means the services are listed on a Services page: read its headings.
  if (menu.filter((m) => soundsLikeService(m.phrase)).length < 3) {
    const doc = new DOMParser().parseFromString(home.html || "", "text/html");
    const link = [...doc.querySelectorAll("a[href]")].find((a) => /^(our\s+)?services$/i.test((a.textContent || "").trim()) || /\/(our-)?services?(\.html?|\.php)?\/?$/i.test(a.getAttribute("href") || ""));
    let url = null; try { url = link && new URL(link.getAttribute("href"), origin); } catch {}
    if (url && hostOf(url.href) === hostOf(origin)) {
      const page = await fetchPage(url.href).catch(() => null);
      if (page?.status === 200) pageServices.push(...parsePage(page.html).headings.filter((x) => x[0] >= 2 && x[0] <= 4).map((x) => x[1]).filter((x) => x.split(/\s+/).length <= 5));
    }
  }
  // Words only in the business's name ("Orkin", "Molly") mark its own programs, not services.
  const brand = terms(name || "").filter((w) => w.length > 3 && !COMMON.has(w) && !TRADE_WORDS.has(w) && !soundsLikeService(w));
  const clean = (s) => String(s).replace(/[^\p{L}\p{N}&'’ -]+/gu, " ").replace(/\s+/g, " ").trim().toLowerCase();
  const services = [...new Set([...schemaServices, ...menu.map((m) => m.phrase), ...pageServices].map(clean))]
    .filter((s) => s && !/\d/.test(s) && !NOT_SERVICE.test(s) && !QUESTIONISH.test(s) && s.split(" ").length <= 5 && !/^(services?|all services|our services|products?)$/.test(s) && !brand.some((w) => terms(s).includes(w))
      && (schemaServices.some((x) => clean(x) === s) || soundsLikeService(s)))
    .slice(0, 12);
  const h = (lv) => p.headings.filter((x) => lv.includes(x[0])).map((x) => x[1]).join(" · ");
  const fields = [
    { text: ents.flatMap((e) => schemaTypes(e)).filter((x) => !GENERIC_TYPES.has(x)).map(typeWords).join(" · "), weight: 5 },
    { text: ents.map((e) => [e.description, e.slogan, ...[].concat(e.knowsAbout || [])].filter((x) => typeof x === "string").join(" ")).join(" "), weight: 2 },
    { text: name || "", weight: 2 },
    { text: p.title || "", weight: 4 },
    { text: `${p.meta?.description || ""} ${p.og?.["og:description"] || ""}`, weight: 3 },
    { text: h([1]), weight: 3 },
    { text: h([2, 3]), weight: 1.5 },
    { text: [...menu.map((m) => m.phrase), ...schemaServices].join(" · "), weight: 2.5 },
    { text: (p.text || "").slice(0, 20000), perMention: 0.4 },
  ];
  const best = bestCategory(fields);
  const category = best ? best.name : specific ? typeWords(specific) : null;
  const locations = [...new Set(ents.map((e) => cityOf(Array.isArray(e.address) ? e.address[0] : e.address)).filter(Boolean))];
  // No address in the schema (common for businesses that go to the customer): the town its own pages name most, with an
  // address or "Town, ST", on the homepage and the contact and about pages.
  let foundIn = locations.length ? "your schema address" : null;
  if (!locations.length) {
    const doc = new DOMParser().parseFromString(home.html || "", "text/html"), more = new Set();
    for (const a of doc.querySelectorAll("a[href]")) if (/contact|about/i.test(a.getAttribute("href") || "")) { try { const u = new URL(a.getAttribute("href"), origin); u.hash = ""; if (hostOf(u.href) === hostOf(origin)) more.add(u.href); } catch {} }
    const pages = await Promise.all([...more].slice(0, 2).map((u) => fetchPage(u).catch(() => null)));
    const text = [p.title, p.meta?.description, p.text, ...pages.filter((x) => x?.status === 200).map((x) => parsePage(x.html).text)].filter(Boolean).join(" \n ");
    const [top] = await townsInText(text).catch(() => []);
    if (top) { locations.push(top.label); foundIn = "the town your website names most"; }
  }
  const areas = [...new Set([...ents.flatMap((e) => names(e.areaServed)), ...(t?.places || []).map((x) => (typeof x === "string" ? x : x.place || x.name)).filter(Boolean)])]
    .filter((a) => !/^(us|usa|united states)$/i.test(a) && !locations.some((l) => flatPlace(l).startsWith(flatPlace(a)))).slice(0, 10);
  const tel = [].concat(ent?.telephone || [])[0] || null;
  const hours = ents.map(hoursOf).find(Boolean) || null;
  return {
    name, category, locations, areas, services, phone: typeof tel === "string" ? tel : null, hours,
    from: { name: ent?.name ? "your schema" : "your page title", category: best ? `your website (${best.hits.slice(0, 3).map((x) => `“${x}”`).join(", ")})` : specific ? "your schema type" : null, locations: foundIn },
  };
}

/**
 * What Google says about a business: its category, town, phone and website, from the business panel, the map pack
 * or a Google Maps list. Only a business with this name counts, and when both have a website it has to be this
 * business's website (so "Joe's Pizza" in another town, or a similar name, isn't taken). Searches the name and town,
 * then the name alone. search(qs) as in runBusinessAudit; biz.origin is the business's website when known.
 * Returns the details, or { none: why } when Google showed no match.
 */
export async function lookupOnGoogle(biz, search) {
  const town = locationsOf(biz)[0] || "";
  const qs = [...new Set([`${biz.name} ${town}`.trim(), biz.name])];
  const named = (n) => n && (namesBusiness(n, biz.name) || namesBusiness(biz.name, n) || sameBusiness(n, biz.name));
  const site = (b) => (biz.origin && b.website ? sameDomain(b.website, biz.origin) : null);
  let other = null;
  for (const q of qs) {
    const [hit] = await search([q]);
    const s = hit?.serp;
    const cands = [s?.business, ...(s?.local || []), ...(s?.places || [])].filter((b) => b && named(b.name));
    // Its own website first; a match with no website listed next; never one that links to a different website.
    const b = cands.find((c) => site(c) === true) || cands.find((c) => site(c) === null);
    if (b) return { name: b.name, category: b.category ? b.category.toLowerCase() : null, locations: [cityOf(b.address)].filter(Boolean), phone: b.phone || null, hours: b.hoursText || null, website: b.website || null, matchedSite: site(b) === true };
    other = other || cands[0] || null;
  }
  return { none: other ? `Google shows “${other.name}”, but it links to ${hostOf(other.website)}, not your website. Check the business name matches your Google profile exactly.`
    : `Google didn't show a business named “${biz.name}”${town ? ` in ${town}` : ""}. Check the name matches your Google profile exactly, or add your town.` };
}

/**
 * Merge found details into what's there: typed values win; lists are combined. prefer: fields where what was found
 * wins (the category from Google; the category and services when you ask to fill in from the website again).
 */
export function mergeBiz(have, found, { prefer = [] } = {}) {
  if (!found || found.none) return have;
  const list = (a, b) => { const seen = new Set(); return [...(a || []), ...(b || [])].map((x) => String(x).trim()).filter((x) => x && !seen.has(flatPlace(x)) && seen.add(flatPlace(x))); };
  const pick = (k) => (prefer.includes(k) ? found[k] || have[k] : have[k] || found[k]) || "";
  return { ...have, name: pick("name"), category: pick("category"), locations: list(locationsOf(have), found.locations), areas: list(have.areas, found.areas),
    services: (prefer.includes("services") && found.services?.length ? list(found.services, []) : list(have.services, found.services)).slice(0, 16), phone: have.phone || found.phone || null,
    hours: have.hours || found.hours || null };
}

// ---------------------------------------------------------------- finding competitors, carefully
/** Does this website look like a local business in this trade? Reads its homepage once. */
export async function checkCompetitor(origin, words, signal = null) {
  const home = await fetchPage(origin + "/", 15000, signal);
  if (home.status !== 200) return { ok: false, why: `its website didn't open (${home.status ?? home.error})` };
  const p = parsePage(home.html), items = parseJsonld(p.jsonld).items;
  const text = `${p.title} ${p.meta?.description || ""} ${(p.text || "").slice(0, 12000)}`.toLowerCase();
  const ent = items.find((i) => schemaTypes(i).some((x) => /Business|Contractor|Service|Store|Organization|Electrician|Plumber|Roofing|Company/.test(x)));
  const local = !!ent?.address || !!ent?.telephone || /\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.test(text);
  const trade = !words.length || words.some((w) => text.includes(w));
  if (!trade) return { ok: false, why: "its website doesn't mention what you do" };
  if (!local) return { ok: false, why: "no local business details (phone or address) on its website" };
  const a = Array.isArray(ent?.address) ? ent.address[0] : ent?.address;
  const address = typeof a === "string" ? a : a && typeof a === "object" ? [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode].filter((x) => typeof x === "string").join(", ") : null;
  return { ok: true, name: typeof ent?.name === "string" ? ent.name : null, address: address || null };
}

/**
 * Find a business's real competitors, carefully: search what it does in each place it works and its main services,
 * take the map pack's businesses first, look each one up for its website, address and reviews, check every website
 * is a local business in the same trade, leave out far-away ones and your own businesses, then rank them by how
 * often and how high they show up. Each comes with the reasons. Takes a few minutes.
 *  search(qs) and searchProfile(q) as in runBusinessAudit. ownBusinesses: [{ origin, name }] to leave out.
 */
export async function findCompetitors({ biz, search, searchProfile = null, ownBusinesses = [], mePlace = null, maxLookups = 5, maxKm = 80, onProgress = () => {} }) {
  biz = { ...biz };
  const isOwn = (name, origin) => ownBusinesses.some((o) => (origin && o.origin && sameDomain(origin, o.origin)) || [o.name, o.origin].some((x) => x && (namesBusiness(name, x) || sameBusiness(name, x))));
  const isMe = (name, origin) => namesMe(name, biz) || sameBusiness(name, biz.origin) || (origin && sameDomain(origin, biz.origin));
  const home = locationsOf(biz)[0] || "";
  if (!biz.category) {
    onProgress(`Finding what ${biz.name} does on Google…`);
    const g = await lookupOnGoogle(biz, async (qs) => [{ q: qs[0], serp: searchProfile ? await searchProfile(qs[0]).catch(() => null) : (await search(qs).catch(() => []))[0]?.serp }]).catch(() => null);
    if (g?.category) biz.category = g.category;
  }
  const runs = auditSearches(biz, []).filter((p) => p.kind === "rivals");
  if (!runs.length) return { list: [], dropped: [], mapPack: [], searches: [], category: null, error: "Add what the business does (for example: roofing contractor) to find its competitors." };
  onProgress(`Searching Google ${runs.length} times: ${runs.map((r) => `“${r.q}”`).join(", ")}…`);
  const got = await search(runs.map((r) => r.q));
  const words = [...new Set([biz.category, ...(biz.services || [])].flatMap((x) => terms(x || "")).filter((w) => w.length > 3))];
  const brandWords = words.filter((w) => !COMMON.has(w));
  const state = parsePlace(locationsOf(biz)[0]).state;
  const countyOf = (title) => { const m = String(title || "").match(/\bin\s+([A-Z][A-Za-z .'-]+ County)\b/); return m ? `${m[1]}${state ? `, ${state}` : ""}` : null; };

  // Everyone who shows up, merged across searches (by website, or by name for map pack entries).
  const cands = [], searches = [];
  const find = (name, origin) => cands.find((c) => (origin && c.origin && sameDomain(origin, c.origin)) || namesBusiness(c.name, name) || namesBusiness(name, c.name) || sameBusiness(c.name, name));
  const add = (name, origin, hit, extra = {}) => {
    if (isMe(name, origin) || isOwn(name, origin)) return;
    let c = find(name, origin);
    if (!c) cands.push((c = { name, origin: origin || null, hits: [], rating: null, reviews: null, address: null, website: null, category: null }));
    if (origin && !c.origin) c.origin = origin;
    for (const [k, v] of Object.entries(extra)) if (v != null && c[k] == null) c[k] = v;
    c.hits.push(hit);
  };
  runs.forEach((p, i) => {
    const serp = got[i]?.serp;
    const f = competitorsFrom(serp, biz.origin, 8, words);
    (serp?.local || []).forEach((m, k) => add(m.name, null, { q: p.q, where: "pack", pos: k + 1 }, { rating: m.rating, reviews: m.reviews, address: m.address, website: m.website, category: m.category }));
    f.sites.forEach((s) => add(s.name, s.origin, { q: p.q, where: "results", pos: s.position }, { titleTown: (s.title || s.name).match(/\bin\s+([A-Z][A-Za-z .'-]+,\s*[A-Z]{2})\b/)?.[1] || countyOf(s.title) }));
    const me = (serp?.organic || []).find((o) => sameDomain(o.url, biz.origin));
    const packAt = (serp?.local || []).findIndex((m) => namesMe(m.name, biz)) + 1;
    searches.push({ q: p.q, label: p.label, read: !!serp && !serp.blocked, mine: me ? me.position : null, minePack: packAt || null,
      top: f.sites.filter((s) => !isOwn(s.name, s.origin)).slice(0, 5).map((s) => ({ origin: s.origin, name: s.name, position: s.position })),
      pack: (serp?.local || []).map((m) => m.name).filter((n) => !namesMe(n, biz) && !isOwn(n)) });
  });

  // Map pack businesses: look each up for its website, address and reviews.
  let lookups = 0;
  for (const c of cands.filter((x) => x.hits.some((h) => h.where === "pack"))) {
    if ((c.origin && c.address) || lookups >= maxLookups) continue;
    lookups++;
    onProgress(`Looking up ${c.name} (${lookups} of ${Math.min(maxLookups, cands.filter((x) => x.hits.some((h) => h.where === "pack")).length)})…`);
    const q = `${c.name} ${home}`.trim();
    const s = searchProfile ? await searchProfile(q).catch(() => null) : (await search([q]).catch(() => []))[0]?.serp;
    const b = s?.business && (namesBusiness(s.business.name, c.name) || namesBusiness(c.name, s.business.name)) ? s.business : null;
    if (b) { c.website = c.website || b.website || null; c.address = c.address || b.address || null; c.reviews = c.reviews ?? b.reviews ?? null; c.rating = c.rating ?? b.rating ?? null; c.category = c.category || b.category || null; }
    const site = c.origin ? null : await resolveLink(c.website);
    if (site) { try { c.origin = new URL(site).origin; } catch {} }
  }
  // The same business found twice (by name in the map pack, by website in the results) counts once.
  for (let i = cands.length - 1; i >= 0; i--) { const c = cands[i]; const twin = c.origin && cands.find((x, j) => j < i && x.origin && sameDomain(x.origin, c.origin)); if (twin) { twin.hits.push(...c.hits); for (const k of ["rating", "reviews", "address", "category"]) twin[k] = twin[k] ?? c[k]; cands.splice(i, 1); } }

  // Check every website, and how far away each business is.
  const dropped = [];
  const me = mePlace || (home ? await locateTown(home).catch(() => null) : null);
  for (const c of [...cands]) {
    const inPack = c.hits.some((h) => h.where === "pack");
    if (c.origin && (isOwn(c.name, c.origin) || sameDomain(c.origin, biz.origin))) { cands.splice(cands.indexOf(c), 1); continue; }
    // A map pack business whose "website" is its Facebook (or another directory) page is still a real competitor:
    // keep it, without a website of its own to check. Anyone else on such a site is a directory listing, not a business.
    if (c.origin && (notABusiness(c.origin) || NOT_BUSINESS.test(hostOf(c.origin)))) { if (inPack) { c.page = c.origin; c.origin = null; } else { cands.splice(cands.indexOf(c), 1); continue; } }
    // The brand you install or sell ("govee installation" and govee.com) is a maker, not a local competitor.
    const label = c.origin ? hostOf(c.origin).split(".").slice(-2, -1)[0] : "";
    if (label && brandWords.includes(label)) { dropped.push({ name: c.name, origin: c.origin, why: `it's ${label}'s own website (the brand), not a local business` }); cands.splice(cands.indexOf(c), 1); continue; }
    if (c.origin) {
      onProgress(`Checking ${hostOf(c.origin)}…`);
      const chk = await withTimeout((signal) => checkCompetitor(c.origin, words, signal).catch((e) => ({ ok: false, why: String(e.message || e) })), 25000) || { ok: false, why: "its website was too slow to check" };
      // Map pack businesses are real local businesses already; a website that doesn't mention the trade still counts there.
      if (!chk.ok && !c.hits.some((h) => h.where === "pack")) { dropped.push({ name: c.name, origin: c.origin, why: chk.why }); cands.splice(cands.indexOf(c), 1); continue; }
      c.address = c.address || chk.address || null;
    }
    // No address: the town a result names in its title ("… in Hellertown, PA") is where it's aimed.
    const titled = !c.address && c.titleTown;
    if (me && (c.address || titled)) {
      const at = await geocode(c.address || titled).catch(() => null);
      if (at) { c.place = at; c.km = Math.round(distanceKm(me, at)); }
      // Far away, but Google put it in the map pack for this search: it's competing here, so it stays.
      if (c.km != null && c.km > maxKm && !inPack) { dropped.push({ name: c.name, origin: c.origin, why: `it's ${c.km} km away` }); cands.splice(cands.indexOf(c), 1); continue; }
    }
  }

  // Rank: the map pack counts most, then how often and how high they show up, then reviews.
  for (const c of cands) {
    const pack = c.hits.filter((h) => h.where === "pack"), res = c.hits.filter((h) => h.where === "results");
    c.packPos = pack.length ? Math.min(...pack.map((h) => h.pos)) : null;
    c.position = res.length ? Math.min(...res.map((h) => h.pos)) : null;
    c.inPack = !!pack.length;
    c.score = pack.length * 3 + (c.packPos ? 4 - Math.min(c.packPos, 3) : 0) + res.length + (c.position ? (11 - Math.min(c.position, 10)) / 10 : 0) + (c.reviews ? Math.log10(c.reviews + 1) : 0);
    const best = (hs) => hs.sort((a, b) => a.pos - b.pos)[0];
    c.why = [pack.length ? `Map pack #${best(pack).pos} for “${best(pack).q}”${pack.length > 1 ? ` and ${pack.length - 1} more search${pack.length > 2 ? "es" : ""}` : ""}` : "",
      res.length ? `Result #${best(res).pos} for “${best(res).q}”${res.length > 1 ? ` and ${res.length - 1} more` : ""}` : "",
      c.reviews != null ? `${c.reviews} Google reviews${c.rating ? ` · ${c.rating}★` : ""}` : "", c.km != null ? `${c.km} km away` : ""].filter(Boolean);
  }
  cands.sort((a, b) => b.score - a.score);
  const mapPack = cands.filter((c) => c.inPack).sort((a, b) => a.packPos - b.packPos).map((c) => ({ name: c.name, rating: c.rating, reviews: c.reviews, address: c.address, category: c.category, website: c.origin }));
  return { list: cands, dropped, mapPack, searches, category: biz.category, me };
}
