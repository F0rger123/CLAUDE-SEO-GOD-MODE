/**
 * Ranking against businesses only. Google mixes forums, directories, videos, news and big online stores in with local
 * companies. A thread about lighting at #1 doesn't take a customer from a lighting company, so a business's place counts
 * the businesses above it, and Google's own position is kept next to it.
 *  - notBusiness(): why a result isn't a competing business, from its address and title.
 *  - businessPlace(): the place among businesses in a saved list of results.
 *  - checkBusiness(): opens the website of a result above you once, to see whether it's a business customers can hire.
 * When it can't tell, the result counts as a business: a rank is never made better on a guess.
 */
import { DIRECTORIES, fetchPage, notABusiness, terms } from "./compete.js";
import { parseJsonld, parsePage, schemaTypes } from "./pyparse.js";

const hostOf = (u) => { try { return new URL(/^https?:/.test(u) ? u : "https://" + u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const FORUM = /(^|\.)(reddit|quora|city-data|stackexchange|stackoverflow|contractortalk|diychatroom)\.[a-z.]+$|forum|(^|\.)(community|discuss|boards?)\./i;
const SOCIAL = /(^|\.)(facebook|instagram|linkedin|nextdoor|twitter|x|tiktok|pinterest|threads|youtube|vimeo)\.[a-z.]+$/i;
const STORES = /(^|\.)(amazon|ebay|etsy|walmart|target|homedepot|lowes|menards|costco|samsclub|bjs|bestbuy|acehardware|truevalue|harborfreight|wayfair|overstock|ikea|temu|aliexpress|alibaba|sears|kohls|qvc|1000bulbs|superbrightleds|lampsplus|build|ferguson|grainger|zoro|newegg)\.(com|net|ca|org)$/i;
const NEWS = /\.(gov|edu|mil)(\.[a-z]{2})?$|(^|\.)(visit|cityof)[a-z-]+\.|(^|\.|-)(chamber|chamberofcommerce|tourism)[a-z]*\.|(news|gazette|tribune|dispatch|dailyrecord|patch|abc27|fox43|wgal|pennlive|ydr)\.(com|org|net)$|(^|\.)(wikipedia|goodhousekeeping|consumerreports|hgtv|nerdwallet|usnews|cnet|pcmag|theverge|wired|nytimes|forbes|bobvila|thisoldhouse|familyhandyman|architecturaldigest|housebeautiful|bhg|realsimple|todayshomeowner)\.[a-z.]+$/i;
const LISTICLE = /^(the\s+)?(top|best)\s+\d+\b|^(the\s+)?\d+\s+(best|top|of the best|great|local)\b|\b\d+\s+best\b/i;

/**
 * Why a search result isn't a competing business ("a forum", "a directory", "a big online store"…), or null when it is
 * one (or can't be told). url: its address or host. retail: you sell products too, so big stores do compete.
 * brand: the brand names in the search ("govee"), whose own website isn't a local company.
 */
export function notBusiness(url, title = "", { retail = false, brand = [] } = {}) {
  const h = hostOf(url);
  // Google hid the address: the saved name is only a source ("Facebook", "Reddit").
  if (!h || /\.invalid$/.test(h) || !h.includes(".")) return "a forum or social post";
  if (FORUM.test(h) || /\/(forums?|threads?|r|t|questions)\//i.test(String(url)) || /\b(forum|thread)\b|\br\/\w|- reddit\b/i.test(title)) return "a forum";
  if (SOCIAL.test(h)) return "a social or video page";
  if (STORES.test(h)) return retail ? null : "a big online store";
  if (NEWS.test(h)) return "a news, guide or public website";
  if (DIRECTORIES.test(h)) return "a directory";
  if (notABusiness(/^https?:/.test(url) ? url : `https://${h}/`, title)) return "not a business website";
  if (LISTICLE.test(String(title).trim())) return "a list of companies";
  if (brand.includes(h.split(".").slice(-2, -1)[0])) return "the brand's own website";
  return null;
}

/**
 * The place among businesses of the result marked `me` in a saved list ([{ p, n, w, me, x }], x: why it isn't a business).
 * A company listed twice above you is one company. Results the list doesn't hold count as businesses. null without `me`.
 */
export function businessPlace(list) {
  const me = (list || []).find((r) => r.me);
  if (!me) return null;
  const hosts = new Set();
  let off = 0;
  for (const r of list) if (r.p < me.p) { if (r.x || hosts.has(r.w)) off++; else hosts.add(r.w); }
  return Math.max(1, me.p - off);
}
/** The same for a results page as readGoogle gives it. */
export function placeOnPage(organic, origin, opts) {
  const mine = hostOf(origin);
  return businessPlace((organic || []).map((o) => ({ p: o.position, w: hostOf(o.url), x: notBusiness(o.url, o.title, opts), me: hostOf(o.url) === mine })));
}

const PHONE = /(?<![\d+])(?:\+?1[\s.-]?)?\(?[2-9]\d{2}\)?[\s.-]\d{3}[\s.-]\d{4}\b/;
/**
 * Open a website once: is it a business a customer here could hire? Returns why it isn't ("an online store", "no phone or
 * address"), or null when it is, or when it couldn't be read well enough to say.
 */
export async function checkBusiness(host, { retail = false, signal = null, state = "" } = {}) {
  const base = `https://${host}/`, home = await fetchPage(base, 12000, signal);
  if (home.status !== 200) return null;
  const facts = (html) => {
    const p = parsePage(html), items = parseJsonld(p.jsonld).items;
    const local = items.some((i) => (i.address || i.telephone) && !schemaTypes(i).includes("Person"));
    return { p, contact: local || p.links.some((l) => /^tel:/i.test(l.href)) || PHONE.test(p.text || "") };
  };
  const h = facts(home.html), text = h.p.text || "";
  // Too little text: the page is built by scripts the phone doesn't run. Unknown, so it counts.
  if (text.length < 500) return null;
  if (!retail && /cdn\.shopify\.com|woocommerce|\/cart\b/i.test(home.html) && /add to (cart|bag)|free shipping|shop all|best sellers?/i.test(text)
    && !(state && new RegExp(`\\b${state}\\b`).test(text))) return "an online store";
  if (h.contact) return null;
  const link = h.p.links.map((l) => l.href).find((u) => /contact|about/i.test(u));
  let url = null; try { url = link && new URL(link, base).href; } catch {}
  if (!url || hostOf(url) !== hostOf(host)) return link ? null : "a website with no phone or address";
  const c = await fetchPage(url, 12000, signal);
  if (c.status !== 200) return null;
  const k = facts(c.html);
  return k.contact || (k.p.text || "").length < 200 ? null : "a website with no phone or address";
}
/** The words of a search that could be a brand: not a trade word, not a place. */
export const brandsIn = (searches, common) => [...new Set(searches.flatMap((s) => terms(s)).filter((w) => w.length > 3 && !common.has(w)))];
