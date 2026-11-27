/**
 * Mentions: the other websites that name the business (Yelp, Facebook, the BBB, local news, suppliers, partners,
 * blogs, chambers), found by searching Google for its name (and its phone number) on every site but its own.
 * Shared by the extension and the Android app, as part of the business audit (business.js).
 *  - Each mention is sorted into reviews, directory, social, news or another website.
 *  - The phone in Google's snippet is compared with the business's own phone.
 *  - A few "other website" pages (not the big platforms) are opened to see whether they link back to the site.
 *    One that names the business but doesn't link is the easiest link to ask for.
 * Mentions help Google and AI assistants trust that the business is real and well known (Google calls this
 * prominence). Only what was found is reported; "not found" means Google didn't show it for these searches.
 */
import { fetchPage, sameDomain } from "./compete.js";

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const on = (h, re) => re.test(h);
const REVIEWS = /(^|\.)(yelp|bbb|angi|angieslist|homeadvisor|houzz|thumbtack|trustpilot|porch|bark|buildzoom|homeguide|tripadvisor|birdeye|nicejob|yellowpages|superpages|expertise|threebestrated|networx|fixr)\.[a-z.]+$/i;
const SOCIAL = /(^|\.)(facebook|instagram|linkedin|nextdoor|youtube|tiktok|twitter|x|pinterest|threads|alignable)\.[a-z.]+$/i;
const DIRECTORY = /(^|\.)(mapquest|manta|hotfrog|foursquare|chamberofcommerce|cylex|brownbook|merchantcircle|local|citysearch|ezlocal|showmelocal|bizapedia|opencorporates|dnb|zoominfo|buzzfile|apple|bing)\.[a-z.]+$|chamber|directory|listings?\./i;
const NEWS = /(^|\.)(patch|news|times|gazette|herald|tribune|journal|post|daily|record|dispatch|ldnews|ydr|abc\d*|cbs\d*|nbc\d*|fox\d*|wgal|wpmt|whtm|pennlive)[a-z0-9-]*\.[a-z.]+$/i;
const SKIP = /(^|\.)(google|gstatic|bing|duckduckgo|wikipedia|reddit|quora|amazon|ebay|indeed|glassdoor|ziprecruiter)\.[a-z.]+$/i;

export const KINDS = { reviews: "Review sites", directory: "Directories", social: "Social", news: "News", other: "Other websites" };

/** What kind of site this is. */
export function kindOf(url) {
  const h = hostOf(url);
  return on(h, REVIEWS) ? "reviews" : on(h, SOCIAL) ? "social" : on(h, NEWS) ? "news" : on(h, DIRECTORY) ? "directory" : "other";
}

/** The Google searches: the name in quotes on every other site, with the town, and the phone number when known. */
export function mentionSearches(biz, phone = null) {
  const host = hostOf(biz.origin), not = host ? ` -site:${host}` : "";
  const town = (biz.locations || [])[0] || biz.city || "";
  const out = [{ kind: "mentions", q: `"${biz.name}"${town ? ` ${town.split(",")[0]}` : ""}${not}`.replace(/\s+/g, " ").trim() }];
  if (phone && phone.length === 10) out.push({ kind: "mentions", q: `"${phone.slice(0, 3)}-${phone.slice(3, 6)}-${phone.slice(6)}"${not}` });
  return out;
}

/**
 * Mentions from the search results: one per website (the first page Google showed), the business's own site and
 * search engines left out. names(text): does this text name the business? phonesIn(text): the phones in it.
 * myPhone: the business's main phone (10 digits) or null.
 */
export function readMentions(serps, biz, { names, phonesIn, myPhone = null }) {
  const seen = new Map();
  for (const { serp, byPhone } of serps) for (const o of serp?.organic || []) {
    const h = hostOf(o.url);
    if (!h || SKIP.test(h) || sameDomain(o.url, biz.origin) || seen.has(h)) continue;
    const text = `${o.title} ${o.snippet}`;
    // A phone search finds the number; a name search must really name the business.
    if (!byPhone && !names(text)) continue;
    const phones = phonesIn(o.snippet);
    seen.set(h, { url: o.url, host: h, title: o.title, snippet: o.snippet || "", kind: kindOf(o.url), position: o.position, phones,
      phoneOk: myPhone && phones.length ? phones.includes(myPhone) : null, links: null });
  }
  const order = Object.keys(KINDS);
  return [...seen.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.position - b.position);
}

/** Open up to max "other" and "news" pages and see whether they link to the business's website. */
export async function checkLinks(list, biz, { max = 6, fetcher = fetchPage } = {}) {
  const host = hostOf(biz.origin);
  const look = list.filter((m) => m.kind === "other" || m.kind === "news").slice(0, max);
  await Promise.all(look.map(async (m) => {
    const res = await fetcher(m.url, 12000).catch(() => null);
    if (!res?.html || res.status !== 200) return;
    m.links = new RegExp(`href=["']?https?://(www\\.)?${host.replace(/\./g, "\\.")}`, "i").test(res.html);
  }));
  return look.length;
}

/** The mentions part of a report: the list, counts by kind, and what to do. */
export function mentionsSummary(list) {
  const by = Object.fromEntries(Object.keys(KINDS).map((k) => [k, list.filter((m) => m.kind === k).length]));
  return {
    total: list.length, by,
    unlinked: list.filter((m) => m.links === false),
    wrongPhone: list.filter((m) => m.phoneOk === false),
    // The ones that say the most about a business: local news and other real websites.
    earned: by.news + by.other,
  };
}

