/**
 * Whole-site rating: a JavaScript port of the skill's scripts/rate_site.py (rubric v2.0), so the extension gives
 * the same scores as the skill. Same crawl rules (crawling/crawl.py), sitemap check (sitemap/sitemap_check.py),
 * link check (links/link_check.py), answer check (ai_answer/answer_check.py), checks, weights and point gains.
 * tests/e2e.mjs runs both on the same fixture sites and fails if any score or check ratio differs.
 * Changing a check: change rate_site.py and this file together.
 */
import { botChallenge, isNoindex, isNosnippet, LOCAL_TYPES, normalizeUrl, parseJsonld, parsePage, sameSite, schemaTypes } from "./pyparse.js";
import { parseRobots, robotsAllows } from "./site.js";

export const RUBRIC_VERSION = "2.3";
// The lookbehind stops a phone being read out of a longer number (an order number, a ZIP+4 run).
const PHONE_RE = /(?<![\w+])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const CRAWL_UA = "AgencyZeroSEO";
export const SEARCH_BOTS = {
  Googlebot: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  Bingbot: "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  "OAI-SearchBot": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
  PerplexityBot: "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
  "Claude-SearchBot": "Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)",
};
const POLICY_BOTS = ["GPTBot", "ClaudeBot", "Google-Extended", "CCBot"];
// The CDN/WAF probe (rate_site.py AI_PROBE). Fake Googlebot and Bingbot requests are blocked on purpose by many CDNs
// (real ones come from Google's and Microsoft's own addresses), so those are shown for information only. A block
// counts only when a normal browser got the homepage and an AI crawler's user-agent got an error.
export const AI_PROBE = {
  "OAI-SearchBot": SEARCH_BOTS["OAI-SearchBot"], PerplexityBot: SEARCH_BOTS.PerplexityBot, "Claude-SearchBot": SEARCH_BOTS["Claude-SearchBot"],
  GPTBot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.4; +https://openai.com/gptbot",
  ClaudeBot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
};
const SPOOF_PROBE = ["Googlebot", "Bingbot"];
const WAF_CODES = [401, 403, 429, 503];
/** How many AI crawlers a CDN/WAF blocks: null (can't tell) unless a normal browser got the homepage. */
export function wafVerdict(browserStatus, probe) {
  if (browserStatus !== 200) return { ratio: null, blocked: [] };
  const known = Object.keys(AI_PROBE).filter((b) => probe[b] != null);
  if (!known.length) return { ratio: null, blocked: [] };
  const blocked = known.filter((b) => WAF_CODES.includes(probe[b]));
  return { ratio: 1 - blocked.length / Object.keys(AI_PROBE).length, blocked };
}
const LEGAL = /\b(llc|l\.l\.c|inc|incorporated|co|company|corp|corporation|ltd|limited|pllc|llp|lp)\b\.?/gi;
/** A business name for comparing: lowercase, no punctuation, no LLC/Inc/Co. "Summit Ridge Roofing, LLC" -> "summit ridge roofing". */
export const nameCore = (s) => String(s ?? "").toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9& ]+/g, " ").replace(LEGAL, " ").split(/\s+/).filter(Boolean).join(" ");
/** Where a schema address says the business is: a PostalAddress, a plain string, or a list of either. */
export function localityOf(addr) {
  const a = Array.isArray(addr) ? addr[0] : addr;
  if (a && typeof a === "object") return a.addressLocality || a.streetAddress || "";
  return typeof a === "string" ? a.trim() : "";
}
const ENTITY_TYPES = new Set([...LOCAL_TYPES, "Organization", "Corporation", "Person", "NGO", "EducationalOrganization", "SoftwareApplication", "OnlineStore", "OnlineBusiness"]);
const NON_LOCAL = new Set(["Organization", "Corporation", "Person", "NGO", "SoftwareApplication", "OnlineBusiness", "EducationalOrganization"]);
const SKIP_EXT = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".svg", ".pdf", ".zip", ".mp4", ".mp3", ".css", ".js", ".ico",
  ".woff", ".woff2", ".ttf", ".xml", ".txt", ".doc", ".docx", ".xls", ".xlsx"];
const QUESTION_START = /^(how|what|why|when|where|which|who|can|do|does|is|are|should|will|much)\b/i;
export const GROUPS = { crawl: "Crawl & index", onpage: "On-page", content: "Content", schema: "Structured data", performance: "Performance", aeo: "AEO", geo: "GEO", info: "Info" };
const SEO_CATS = ["crawl", "onpage", "content", "schema", "performance"];
const WEIGHTS = { seo: 0.6, aeo: 0.2, geo: 0.2 };
const MULT = { High: 1.5, Medium: 1.0, Low: 0.6 };

const G = "https://github.com/F0rger123/CLAUDE-SEO-GOD-MODE/blob/main/";
const IDX = G + "workflows/indexing.md", TECH = G + "workflows/technical-seo.md", ONP = G + "workflows/on-page-seo.md",
  SCH = G + "workflows/schema.md", ANS = G + "skills/ai-search-answer-workflow/SKILL.md", GEOW = G + "workflows/aeo-geo.md", LOC = G + "workflows/local-seo.md";

/**
 * What each site check means, for the Issues list, the summary and the fix prompt. `say` is the short phrase the
 * typed summary uses; `setup` marks things you configure once rather than write.
 */
export const SITE_CHECKS = {
  "site-crawlable": { why: "If robots.txt blocks Google or Bing from the homepage, the site can't be crawled or ranked.", goal: "Fix robots.txt so Googlebot and Bingbot can crawl the homepage and key pages.", guide: IDX, say: "unblock Google and Bing in robots.txt", setup: true },
  "site-https": { why: "Browsers mark plain-HTTP sites as not secure and search engines prefer HTTPS.", goal: "Serve every page over HTTPS and 301-redirect http to https.", guide: TECH, say: "switch the site to HTTPS", setup: true },
  "site-host": { why: "If http:// and www/non-www versions all load, search engines see duplicate copies and split your links.", goal: "301-redirect http:// and the other www/non-www host to the one canonical https host (in the CDN or host settings if there is one).", guide: TECH, say: "redirect http and www to one address", setup: true },
  "site-sitemap": { why: "A clean sitemap tells search engines which pages exist and should be indexed.", goal: "Publish an XML sitemap listing only 200, indexable, canonical URLs, and reference it in robots.txt.", guide: IDX, say: "publish a clean XML sitemap", setup: true },
  "site-200": { why: "Links to error pages waste crawling and lose the value of those links.", goal: "Fix pages that return 5xx. For removed pages, 301 only to a close replacement; otherwise keep the 404/410 and remove the links and sitemap entries pointing at them. Never redirect them all to the homepage.", guide: TECH, say: "fix pages that return errors" },
  "site-indexable": { why: "Pages with noindex or a canonical pointing elsewhere can't show up in Google or AI answers.", goal: "Remove unintended noindex tags and make each page's canonical point to itself.", guide: IDX, say: "make key pages indexable" },
  "site-404": { why: "If unknown URLs return 200, Google spends crawling on pages that don't exist and may leave them out as soft 404s.", goal: "Make unknown URLs return HTTP 404 (or 410) instead of 200.", guide: TECH, say: "return a real 404 for missing pages", setup: true },
  "site-canonical": { why: "A self-referencing canonical tells search engines which URL is the main copy.", goal: "Add a self-referencing <link rel=\"canonical\"> to every indexable page.", guide: TECH, say: "add canonical tags" },
  "site-links": { why: "Internal links to broken or redirected URLs waste crawl budget and slow users down.", goal: "Update internal links so they point straight at the final 200 URL.", guide: TECH, say: "fix broken and redirected internal links" },
  "site-ssr": { why: "Many crawlers and AI bots don't run JavaScript, so JS-only content is invisible to them.", goal: "Server-render or prerender the main content of these pages.", guide: TECH, say: "server-render the content" },
  "site-titles": { why: "The title is the link people see in Google. Missing, vague or duplicated titles lose clicks.", goal: "Give every page its own descriptive title: topic first, brand last. Google sets no length limit but cuts long ones, so put the important words first.", guide: ONP, say: "rewrite page titles" },
  "site-desc": { why: "The meta description is usually the snippet under the link; a good one earns the click.", goal: "Write a unique meta description for each page: benefit, proof, call to action. Google cuts long ones to fit, so lead with what matters.", guide: ONP, say: "write meta descriptions" },
  "site-h1": { why: "A clear main heading tells people and Google what the page is about.", goal: "Give every page a clear main heading (H1) that says what the page is about.", guide: ONP, say: "give each page a main heading" },
  "site-headings": { why: "Screen readers use headings as an outline. Google says their order doesn't matter for Search.", goal: "Fix heading order so levels aren't skipped (H2 then H3, not H2 then H4).", guide: ONP, say: "fix heading order" },
  "site-alt": { why: "Alt text describes images to search engines, AI and screen readers.", goal: "Add descriptive alt text to meaningful images and alt=\"\" to decorative ones.", guide: ONP, say: "add image alt text" },
  "site-mobile": { why: "Google indexes the mobile version; the viewport and language tags are basic requirements.", goal: "Add <meta name=\"viewport\"> and <html lang> on every page.", guide: TECH, say: "add viewport and language tags" },
  "site-social": { why: "Social cards control how links look when shared, and Google may use og:image as the thumbnail in Search and Discover.", goal: "Add og:title, og:description, og:image (1200×630) and twitter:card to every page.", guide: ONP, say: "add social share cards" },
  "site-words": { why: "Google has no word-count target. A short page is fine when it answers everything a visitor came for.", goal: "Look at the short pages: add real specifics only where a visitor would still have questions, or merge them.", guide: ANS, say: "add substance to thin pages" },
  "site-inlinks": { why: "Pages with few internal links look unimportant and get crawled less.", goal: "Link every important page from the navigation or 2–3 related pages with descriptive anchors.", guide: ONP, say: "link to your orphaned pages" },
  "site-ttfb": { why: "Slow HTML slows crawling and every visit.", goal: "Add page caching or a CDN so HTML responds in under a second.", guide: TECH, say: "speed up the server" },
  "site-entity": { why: "Organization or LocalBusiness schema helps search engines read your business facts. Google says it isn't required for its AI features.", goal: "Add Organization or LocalBusiness JSON-LD to the homepage (name, url, logo, phone, address/areaServed, sameAs).", guide: SCH, say: "add business schema", setup: true },
  "site-jsonld": { why: "Broken JSON-LD is ignored entirely.", goal: "Fix the JSON syntax errors in structured data.", guide: SCH, say: "fix broken schema" },
  "site-pageschema": { why: "Page-type schema (breadcrumbs, services, articles) helps search engines understand each page.", goal: "Add BreadcrumbList and page-type schema (Service, Product, Article) that matches visible content.", guide: SCH, say: "add page-level schema" },
  "site-perf": { why: "Slow mobile pages lose visitors and rank lower.", goal: "Make the homepage lighter: trim its HTML, add defer to scripts in <head>, combine stylesheets, and lazy-load images below the fold.", guide: TECH, say: "speed up mobile pages" },
  "site-eligible": { why: "nosnippet, max-snippet:0 or noindex stop a page from being quoted in search or AI answers.", goal: "Remove nosnippet, max-snippet:0 and noindex from pages that should be quoted.", guide: ANS, say: "let search engines quote your pages" },
  "site-questions": { why: "Headings that say what people ask make answers easy to find. A readability habit: Google says AI features need no special format.", goal: "Add the real questions customers ask as H2/H3 headings on key pages, each followed by a direct answer.", guide: ANS, say: "add question headings" },
  "site-lead": { why: "A short direct answer at the top helps readers. A readability habit: Google says AI features need no special format.", goal: "Open each key page with a plain 1–3 sentence (25–90 word) answer to the page's main question, then the detail.", guide: ANS, say: "open pages with a direct answer" },
  "site-faq": { why: "Answering real customer questions helps people decide. FAQ schema is optional: Google stopped showing FAQ results in May 2026.", goal: "Answer real customer questions on the page. If there is FAQPage schema, it must match the visible Q&A word for word.", guide: ANS, say: "add an FAQ" },
  "site-h2": { why: "Sections with H2s make pages scannable and easy to quote in parts.", goal: "Break long pages into sections with H2s, lists and tables.", guide: ANS, say: "break pages into sections" },
  "site-rawhtml": { why: "Answer engines read the raw HTML; JS-only text is often missed.", goal: "Server-render content so answer engines can read it without JavaScript.", guide: ANS, say: "put content in the raw HTML" },
  "site-aibots": { why: "Blocking AI search crawlers keeps you out of ChatGPT search, Perplexity and Claude answers.", goal: "Allow Googlebot, Bingbot, OAI-SearchBot, PerplexityBot and Claude-SearchBot in robots.txt.", guide: GEOW, say: "allow AI search crawlers", setup: true },
  "site-waf": { why: "A CDN or firewall can block AI crawlers even when robots.txt allows them.", goal: "Check the CDN/WAF bot settings (e.g. Cloudflare AI bot blocking) and allow the AI search crawlers that got an error status.", guide: GEOW, say: "stop your firewall blocking AI crawlers", setup: true },
  "site-name": { why: "AI answers name businesses they can identify; your name should be in the homepage text.", goal: "State the business name, what it does and for whom in the first lines of the homepage.", guide: GEOW, say: "say your business name on the homepage" },
  "site-where": { why: "Local and AI search need to know where you operate.", goal: "Declare address or areaServed in schema and say where you operate on the homepage.", guide: LOC, say: "declare your location or service area" },
  "site-nap": { why: "Google and AI trust a business whose phone is the same everywhere; mismatches split its identity.", goal: "Show the same phone number on the homepage as in your LocalBusiness schema, and on Google and every listing.", guide: G + "workflows/business-audit.md", say: "use one phone number everywhere" },
  "site-hours": { why: "Customers and AI assistants answer \"are they open?\" from your hours.", goal: "Add openingHoursSpecification to your LocalBusiness schema, matching your Google Business Profile hours.", guide: G + "workflows/business-audit.md", say: "add your opening hours to the schema" },
  "site-sameas": { why: "sameAs links tie your site to your profiles so AI and Google trust the identity.", goal: "List your real profiles (Google Business Profile, LinkedIn, Facebook, industry directories) in sameAs.", guide: G + "workflows/apple-business-connect.md", say: "link your profiles with sameAs", setup: true },
  "site-trust": { why: "About and Contact pages are basic trust signals for people, Google and AI.", goal: "Publish an About page (who, credentials, history) and a Contact page (how to reach you).", guide: LOC, say: "publish About and Contact pages" },
  "site-contact": { why: "A clickable phone or email makes you easy to reach and confirms who you are.", goal: "Show a clickable phone number or email on the homepage and in schema.", guide: LOC, say: "show a clickable phone or email" },
  "site-cites": { why: "Claims backed by sources are more likely to be trusted and cited.", goal: "Back claims and statistics with links to their sources; never publish unsourced numbers.", guide: GEOW, say: "cite your sources" },
  "site-bing": { why: "ChatGPT search and Copilot use Bing's index.", goal: "Allow Bingbot and register the site in Bing Webmaster Tools.", guide: G + "workflows/bing-webmaster.md", say: "open the site to Bing", setup: true },
  "site-aiuse": { why: "These settings ask AI search (ChatGPT, Copilot and others) not to use your pages in its answers. A plugin or CDN can switch them on without telling you.", goal: "Remove ai-input=no from the Content-Signal line in robots.txt and ai-grounding:disallow from the bingbot meta tag, unless the owner chose to stay out of AI answers. Keep ai-train=no if it's there: that only covers training.", guide: GEOW, say: "allow AI answers to use your pages", setup: true },
  "site-twins": { why: "Pages that say the same thing with only a town or service name changed can count as doorway pages, which Google can drop or penalise.", goal: "Give each of these pages its own real facts (local jobs, photos, prices, travel, questions), or merge them into one and 301 the rest to it. Never invent local details.", guide: TECH, say: "make look-alike pages different" },
  "site-llms": { why: "llms.txt is an optional map for AI agents. Google Search does not use it.", goal: "Optionally publish /llms.txt listing key pages.", guide: GEOW, say: "add llms.txt" },
};

// ------------------------------------------------------------------------------------------------ helpers
const pyRound = (x, nd = 0) => { const m = 10 ** nd, v = x * m, f = Math.floor(v); return (v - f === 0.5 ? (f % 2 === 0 ? f : f + 1) : Math.round(v)) / m; };
const share = (items, pred) => (items.length ? items.filter(pred).length / items.length : null);
const pathOf = (url) => { try { return new URL(url).pathname || "/"; } catch { return "/"; } };
const failing = (items, pred, key = "url") => items.filter((p) => !pred(p)).map((p) => pathOf(p[key]));
const eg = (paths, n = 3) => (paths.length ? `; e.g. ${paths.slice(0, n).join(", ")}` + (paths.length > n ? ` (+${paths.length - n} more)` : "") : "");
/** Text for comparing a question with the page: one kind of quote mark, no space before punctuation. */
const plainText = (s) => ws(String(s ?? "").toLowerCase().replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"')).replace(/ ([?!.,;:])/g, "$1");
const clen = (s) => [...(s || "")].length;  // Python len(): code points
const ws = (s) => String(s ?? "").split(/\s+/).filter(Boolean).join(" ");
const skippedLevels = (levels) => { const seq = [1, ...levels]; return seq.slice(1).map((b, i) => [seq[i], b, i]).filter(([a, b]) => b - a > 1).map(([a, b, i]) => `${i === 0 ? "start" : "H" + a}→H${b}`); };
const pLimit = async (items, n, fn) => { const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; };

/** Pages of one site read at the same time (about what a browser opens for a single page). */
const CRAWL_AT_ONCE = 8;
/** Stop after `ms`, or when the caller's signal says stop (a business audit giving up on a slow site). */
const stopper = (ms, signal) => (signal && AbortSignal.any ? AbortSignal.any([AbortSignal.timeout(ms), signal]) : signal || AbortSignal.timeout(ms));
/** common.fetch: follows redirects and records whether there was a hop, and the time to the first byte. */
async function pyFetch(url, { timeout = 20000, headers: send, signal = null } = {}) {
  const t0 = performance.now();
  try {
    const r = await fetch(url, { cache: "no-store", credentials: "omit", redirect: "follow", signal: stopper(timeout, signal), ...(send ? { headers: send } : {}) });
    const ttfb_ms = Math.round(performance.now() - t0);  // headers are in
    let body = "";
    if (/\.gz$/i.test(new URL(r.url || url).pathname) && typeof DecompressionStream === "function") {
      // A gzipped sitemap sent as a file (crawlers unpack these; the browser only unpacks a compressed transfer).
      const buf = new Uint8Array(await r.arrayBuffer());
      body = buf[0] === 0x1f && buf[1] === 0x8b ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text() : new TextDecoder().decode(buf);
    } else body = await r.text();
    const headers = {}; r.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
    return { url, final_url: r.url || url, status: r.status, chain: r.redirected ? [[url, 301], [r.url, r.status]] : [[url, r.status]],
      headers, body, elapsed_ms: Math.round(performance.now() - t0), ttfb_ms, error: null };
  } catch (e) {
    return { url, final_url: url, status: null, chain: [], headers: {}, body: "", elapsed_ms: Math.round(performance.now() - t0), error: String(e.message || e) };
  }
}

/** No answer at all (network error): unknown, so crawl as if allowed and don't score the bot rules (robotsUnknown). */
function robotsFrom(r) {
  if (r.status == null) return [];
  // Google reads 429 like a server error: it stops crawling. Every other 4xx means no rules.
  if (r.status >= 400 && r.status < 500 && r.status !== 429) return [];
  if (r.status !== 200) return [[["*"], [[false, "/"]]]];
  return parseRobots(r.body);
}
/**
 * The crawlers a robots.txt tells not to use the whole site for AI answers: "Content-Signal: ai-input=no"
 * (contentsignals.org; Cloudflare can add the line). ai-train=no alone is a training choice and doesn't count.
 */
export function aiInputOptOut(text) {
  const out = []; let agents = [], lastWasAgent = false;
  for (const raw of String(text || "").split(/\r\n|\r|\n/)) {
    const line = raw.split("#")[0].trim(), at = line.indexOf(":");
    if (at < 0) continue;
    const key = line.slice(0, at).trim().toLowerCase(), val = line.slice(at + 1).trim().toLowerCase();
    if (key === "user-agent") { agents = lastWasAgent ? [...agents, val] : [val]; lastWasAgent = true; continue; }
    lastWasAgent = false;
    // An optional path comes first; only the whole site ("/" or none) counts.
    if (key === "content-signal" && (!val.startsWith("/") || /^\/\*?\s/.test(val)) && /\bai-input\s*=\s*no\b/.test(val)) for (const a of agents.length ? agents : ["*"]) if (!out.includes(a)) out.push(a);
  }
  return out;
}
const words = (s) => String(s || "").toLowerCase().match(/[a-z0-9']+/g) || [];
/** Every run of 3 words in the page's sentences (paragraphs and list items of 8+ words: not menus or buttons). */
export function pagePhrases(blocks) {
  const out = new Set();
  for (const [kind, text] of blocks) {
    if (kind !== "p" && kind !== "li" && kind !== "dd") continue;
    const w = words(text);
    if (w.length >= 8) for (let i = 0; i < w.length - 2; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
  }
  return out;
}
/**
 * Pages that say nearly the same as another page: 70% or more of the shorter one's phrases are on the other. Phrases
 * on every page (the footer) are left out. The usual case is one town page copied with the town's name swapped.
 * phrases: [[url, Set]]. scripts/ai_answer/answer_check.py near_duplicates() does exactly the same.
 */
export function nearDuplicates(phrases) {
  let sets = phrases.filter(([, s]) => s.size);
  if (sets.length >= 3) {
    const everywhere = [...sets[0][1]].filter((x) => sets.every(([, s]) => s.has(x)));
    sets = sets.map(([u, s]) => { const own = new Set(s); everywhere.forEach((x) => own.delete(x)); return [u, own]; });
  }
  sets = sets.filter(([, s]) => s.size >= 60);
  const out = [];
  sets.forEach(([a, x], i) => { for (const [b, y] of sets.slice(i + 1)) {
    const [small, big] = x.size <= y.size ? [x, y] : [y, x];
    let same = 0; for (const f of small) if (big.has(f)) same++;
    if (same / small.size >= 0.7) out.push({ a, b, share: same / small.size });
  } });
  return out.sort((p, q) => q.share - p.share);
}
const canFetch = (groups, agent, url) => robotsAllows(groups, agent.split("/")[0], url);

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  return doc.getElementsByTagName("parsererror").length ? null : doc;
}

async function sitemapUrls(url, fetcher, limit = 5000) {
  const out = [], queue = [url];
  while (queue.length && out.length < limit) {
    const r = await fetcher(queue.shift());
    if (r.status !== 200) continue;
    const doc = parseXml(r.body);
    if (!doc) continue;
    // The address of each page (or child sitemap), not its pictures' addresses (<image:loc>).
    const index = doc.documentElement.localName.endsWith("sitemapindex");
    const locs = Array.from(doc.documentElement.children).map((u) => Array.from(u.children).find((e) => e.localName === "loc" && e.textContent)?.textContent.trim()).filter(Boolean);
    index ? queue.push(...locs) : out.push(...locs.filter((l) => !SKIP_EXT.some((e) => pathOf(l).toLowerCase().endsWith(e))));
  }
  return out.slice(0, limit);
}

async function loadSitemap(url, problems, fetcher, depth = 0) {
  const r = await fetcher(url);
  if (r.status !== 200) { problems.push(`Sitemap ${url} returned ${r.status || r.error}`); return []; }
  if (r.chain.length > 1) problems.push(`Sitemap ${url} redirects to ${r.final_url}`);
  const doc = parseXml(r.body);
  if (!doc) { problems.push(`Sitemap ${url} is not valid XML`); return []; }
  const root = doc.documentElement, entries = [];
  if (root.localName.endsWith("sitemapindex")) {
    if (depth > 2) { problems.push(`Sitemap index nesting too deep at ${url}`); return []; }
    for (const sm of root.children) {
      const loc = Array.from(sm.children).find((c) => c.localName.endsWith("loc") && c.textContent)?.textContent.trim();
      if (loc) entries.push(...(await loadSitemap(loc, problems, fetcher, depth + 1)));
    }
    return entries;
  }
  for (const u of root.children) {
    const d = {}; for (const c of u.children) d[c.localName] = (c.textContent || "").trim();
    if (d.loc) entries.push({ loc: d.loc, lastmod: d.lastmod || "" });
  }
  if (entries.length > 50000) problems.push(`${url} has ${entries.length} URLs (limit 50,000 per file)`);
  return entries;
}

/** crawl.py analyse() */
function analyse(resp, root, rp) {
  const url = resp.url, ctype = resp.headers["content-type"] || "";
  const page = { url, final_url: resp.final_url, status: resp.status, redirect_chain: resp.chain.length > 1 ? resp.chain : [],
    elapsed_ms: resp.elapsed_ms, x_robots_tag: resp.headers["x-robots-tag"] || "", blocked_by_robots: !canFetch(rp, "Googlebot", url) };
  const linksOut = [];
  if (resp.status === 200 && ctype.includes("html")) {
    const p = resp._parsed || (resp._parsed = parsePage(resp.body));
    const { items, errors } = parseJsonld(p.jsonld);
    const internal = [], external = [];
    for (const link of p.links) {
      const href = link.href;
      if (/^(mailto:|tel:|javascript:|#|data:)/.test(href)) continue;
      const absu = normalizeUrl(href, resp.final_url);
      if (!absu.startsWith("http")) continue;
      if (sameSite(absu, root)) { internal.push({ url: absu }); linksOut.push(absu); } else external.push({ url: absu });
    }
    const canonical = p.canonical ? normalizeUrl(p.canonical, resp.final_url) : null;
    const noindex = isNoindex(p.robotsMeta + "," + page.x_robots_tag);
    const words = p.text ? p.text.split(" ").length : 0;
    Object.assign(page, {
      title: p.title, meta_description: p.meta.description || "", canonical, lang: p.lang,
      h1: p.headings.filter((h) => h[0] === 1).map((h) => h[1]), heading_levels: p.headings.map((h) => h[0]), word_count: words,
      internal_links: internal, external_links: external,
      images: p.images.map((i) => ({ ...i, src: i.src ? normalizeUrl(i.src, resp.final_url) : "" })),
      jsonld_types: [...new Set(items.flatMap((i) => schemaTypes(i)).filter(Boolean))].sort(), jsonld_errors: errors,
      og: p.og, viewport: p.viewport, bingbot_meta: p.meta.bingbot || "",
      indexable: !noindex && !page.blocked_by_robots && !page.redirect_chain.length && (canonical == null || canonical === normalizeUrl(resp.final_url)),
      js_shell_suspect: words < 80 && p.scriptCount >= 3,
      _parsed: p, _body: resp.body, _headers: resp.headers,
    });
  } else page.indexable = false;
  return [page, linksOut];
}

/** answer_check.py check_page(), reusing the crawl's fetch of the same URL. */
function checkPage(url, r) {
  const row = { url, status: r.status }, fs = [];
  if (r.status !== 200) return [row, fs];
  const meta = r._parsed || parsePage(r.body);
  const robots = (meta.robotsMeta + "," + (r.headers["x-robots-tag"] || "")).toLowerCase();
  const F = (area, text) => fs.push({ tag: "OBSERVED", area, finding: text, url });
  // Whole directives only ("max-image-preview:none" isn't "none"). data-nosnippet hides only that element: info.
  if (isNoindex(robots)) F("eligibility", "noindex present");
  if (isNosnippet(robots)) F("eligibility", "nosnippet / max-snippet:0");
  if (meta.nosnippet) F("info", `${meta.nosnippet} data-nosnippet element(s); only that text is left out of snippets`);
  if (meta.canonical && normalizeUrl(meta.canonical, url) !== normalizeUrl(r.final_url)) F("eligibility", `canonical points elsewhere (${meta.canonical})`);
  const lead = meta.blocks.find(([k, t]) => k === "p" && t.split(" ").length >= 8)?.[1] || "";
  row.lead_words = lead ? lead.split(" ").length : 0;
  row.question_headings = meta.blocks.filter(([k, t]) => ["h2", "h3", "h4", "summary", "dt"].includes(k) && (t.endsWith("?") || QUESTION_START.test(t))).length;
  const stats = meta.text.match(/\b\d[\d,.]*\s?(%|percent|years?|homes?|projects?|customers?)/gi) || [];
  row.stat_mentions = stats.length;
  row.external_links = meta.links.filter((l) => l.href.startsWith("http") && !sameSite(l.href, url)).length;
  const { items } = parseJsonld(meta.jsonld);
  const visible = plainText(meta.text);
  for (const it of items) {
    if (!schemaTypes(it).includes("FAQPage") || !Array.isArray(it.mainEntity)) continue;
    for (const q of it.mainEntity) {
      const qn = plainText(q?.name);
      if (qn && !visible.includes(qn)) fs.push({ tag: "OBSERVED", area: "schema", finding: `FAQPage question not in visible text: '${qn.slice(0, 70)}'`, url });
    }
  }
  row.phrases = pagePhrases(meta.blocks);
  return [row, fs];
}

/**
 * Page speed, measured from the homepage itself (no outside service): how heavy its HTML is, how many scripts block
 * the first paint, how many stylesheets it loads, and whether images below the first few wait until they're needed.
 * Each part is 0–1; the check is their average. rate_site.py's page_speed() does exactly the same.
 */
export function pageSpeed(body) {
  body = String(body || "");
  const kb = new TextEncoder().encode(body).length / 1024;
  const end = body.search(/<\/head>/i), head = end < 0 ? body : body.slice(0, end);
  const blocking = (head.match(/<script\b[^>]*>/gi) || []).filter((t) => /\bsrc\s*=/i.test(t) && !/\b(async|defer)\b/i.test(t) && !/type\s*=\s*["']?module/i.test(t)).length;
  const styles = (body.match(/<link\b[^>]*>/gi) || []).filter((t) => /rel\s*=\s*["']?stylesheet/i.test(t)).length;
  const later = (body.match(/<img\b[^>]*>/gi) || []).slice(3), lazy = later.filter((t) => /loading\s*=\s*["']?lazy/i.test(t)).length;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const ratio = (clamp((500 - kb) / 400) + clamp(1 - blocking / 4) + clamp((10 - styles) / 7) + (later.length ? lazy / later.length : 1)) / 4;
  return { ratio, kb: Math.round(kb), blocking, styles, lazy, later: later.length };
}

/**
 * Homepage status as seen with a crawler's user-agent. In the extension it uses a session rule because fetch() can't
 * set User-Agent; the Android app's native requests can set it directly (sgmCanSetUA).
 */
async function probeUA(url, ua, id, signal = null) {
  if (globalThis.sgmCanSetUA) return (await pyFetch(url, { timeout: 15000, headers: { "user-agent": ua }, signal })).status;
  const dnr = globalThis.chrome?.declarativeNetRequest;
  if (!dnr?.updateSessionRules) return null;
  await dnr.updateSessionRules({ removeRuleIds: [id], addRules: [{ id, priority: 1,
    action: { type: "modifyHeaders", requestHeaders: [{ header: "user-agent", operation: "set", value: ua }] },
    condition: { urlFilter: "|" + url + "|", resourceTypes: ["xmlhttprequest"] } }] });
  try { return (await pyFetch(url, { timeout: 15000, signal })).status; } finally { await dnr.updateSessionRules({ removeRuleIds: [id] }); }
}

/** Host permission patterns the site rating needs (the site, its http and www variants). */
export function siteOrigins(url) {
  const h = new URL(url).hostname;
  const hosts = /^[\d.]+$|^\[|^localhost$/.test(h) ? [h] : [h, h.startsWith("www.") ? h.slice(4) : "www." + h];
  // Explicit schemes: a "*://" pattern isn't covered by the manifest's separate http and https optional permissions.
  return hosts.flatMap((x) => [`https://${x}/*`, `http://${x}/*`]);
}
/** Server speed of one URL: time to the first byte, one request at a time, the middle of 3 tries (null if none answered). */
async function medianTtfb(url, signal = null) {
  const t = [];
  for (let k = 0; k < 3; k++) {
    const r = await pyFetch(url, { timeout: 15000, signal }); if (r.ttfb_ms != null) t.push(r.ttfb_ms);
    // Two on the same side of a second: the middle of three would be on that side too, so the third isn't needed.
    if (k === 1 && t.length === 2 && t[0] < 1000 === t[1] < 1000) return Math.round((t[0] + t[1]) / 2);
  }
  t.sort((a, b) => a - b);
  return t.length ? t[Math.floor(t.length / 2)] : null;
}

// ------------------------------------------------------------------------------------------------ main
/**
 * Rate a site exactly like `python scripts/rate_site.py <site>`.
 * opts: maxPages (30), onProgress(text),
 * signal (an AbortSignal: stops the rating and every request it has open).
 */
export async function rateSite(siteUrl, { maxPages = 30, onProgress = () => {}, signal = null } = {}) {
  const pyFetchS = (u, o = {}) => pyFetch(u, { ...o, signal });
  const stop = () => { if (signal?.aborted) throw new Error("Stopped"); };
  const cache = new Map();
  const get = (u, o) => { if (!cache.has(u)) cache.set(u, pyFetchS(u, o)); return cache.get(u); };
  // Pages wait for one of CRAWL_AT_ONCE places. A place is used again as soon as its page is in, so one slow page
  // doesn't hold up the others. The time to the first byte is counted from when the page gets its place.
  let busy = 0; const line = [];
  const getPage = (u) => {
    if (!cache.has(u)) cache.set(u, (async () => {
      if (busy >= CRAWL_AT_ONCE) await new Promise((go) => line.push(go)); else busy++;
      try { return await pyFetchS(u); } finally { const next = line.shift(); next ? next() : busy--; }
    })());
    return cache.get(u);
  };
  let site = normalizeUrl(siteUrl);
  onProgress("Loading the homepage…");
  // Most sites don't redirect to another address, so what's read next is asked for together with the homepage.
  for (const f of ["/robots.txt", "/llms.txt"]) get(normalizeUrl(f, site));
  const home = await pyFetchS(site);
  if (home.status == null) throw new Error(`Can't reach ${site}: ${home.error}`);
  // A homepage that isn't the real page (an error, or a firewall's bot check) can't be rated: the score would be made up.
  const challenge = botChallenge(home.status, home.headers, home.body);
  if (home.status !== 200 || challenge) throw new Error(`Can't rate ${site}: the homepage returned ${challenge ? `a ${challenge} page` : `HTTP ${home.status}`}, not the site itself.`);
  { const f = new URL(home.final_url); site = normalizeUrl(f.origin + "/"); }
  const host = new URL(site).host;
  // The homepage is already here: not fetched a second time for the crawl.
  if (home.chain.length === 1 && home.url === site) cache.set(site, home);

  onProgress("Reading robots.txt and the sitemap…");
  // Asked for now, used further down: the other addresses of the homepage, and llms.txt. They load while the crawl runs.
  const hostname = new URL(site).host;
  const variants = new Set(["http://" + hostname + "/", (hostname.startsWith("www.") ? "https://" + hostname.slice(4) : "https://www." + hostname) + "/"]);
  variants.delete(site);
  const variantPages = [...variants].map((v) => [v, pyFetchS(v, { timeout: 15000 })]);
  get(normalizeUrl("/llms.txt", site));
  const bogusPage = pyFetchS(normalizeUrl(`/zz-${Math.random().toString(16).slice(2, 12)}-not-a-page`, site), { timeout: 15000 });
  const robotsResp = await get(normalizeUrl("/robots.txt", site));
  const rp = robotsFrom(robotsResp), robotsUnknown = robotsResp.status == null;
  const declared = robotsResp.status === 200 ? robotsResp.body.split(/\r?\n/).filter((l) => l.toLowerCase().startsWith("sitemap:")).map((l) => l.split(/:(.*)/s)[1].trim()) : [];
  const sitemap = declared[0] || normalizeUrl("/sitemap.xml", site);
  const smOk = (await get(sitemap)).status === 200;

  // ---- crawl.py
  const root = site, queue = [root], seen = new Set([root]), pages = [], inlinks = new Map();
  if (smOk) for (let u of await sitemapUrls(sitemap, get)) { u = normalizeUrl(u); if (!seen.has(u) && sameSite(u, root)) { seen.add(u); queue.push(u); } }
  // Pages are taken in the queue's order, so the same ones are read every time. Those further down are already loading.
  const ahead = () => { for (const u of queue.slice(0, maxPages - pages.length)) if (canFetch(rp, CRAWL_UA, u)) getPage(u); };
  ahead();
  while (queue.length && pages.length < maxPages) {
    stop();
    const url = queue.shift();
    onProgress(`Crawling page ${pages.length + 1} of up to ${maxPages}…`);
    if (!canFetch(rp, CRAWL_UA, url)) { pages.push({ url, status: null, blocked_by_robots: true, indexable: false }); continue; }
    const [page, links] = analyse(await getPage(url), root, rp);
    pages.push(page);
    const final = page.final_url;
    if (final && final !== url && !seen.has(final) && sameSite(final, root)) { seen.add(final); queue.push(final); }
    for (const link of links) {
      if (link === url || link === final) continue;
      if (!inlinks.has(link)) inlinks.set(link, new Set());
      inlinks.get(link).add(url);
      const path = new URL(link).pathname.toLowerCase();
      if (seen.has(link) || SKIP_EXT.some((e) => path.endsWith(e)) || link.includes("?")) continue;
      seen.add(link); queue.push(link);
    }
    ahead();
  }
  for (const p of pages) p.inlinks = new Set([...(inlinks.get(p.url) || []), ...(inlinks.get(p.final_url) || [])]).size;
  const hitLimit = queue.length > 0;

  // ---- sitemap_check.py (first 60 URLs)
  onProgress("Checking sitemap URLs…");
  const problems = [], entries = await loadSitemap(sitemap, problems, get);
  if (entries.some((e) => !sameSite(e.loc, sitemap))) problems.push("URL(s) on a different host than the sitemap");
  if (entries.length !== new Set(entries.map((e) => e.loc)).size) problems.push("duplicate URL(s) in sitemap");
  const urlIssues = (await pLimit(entries.slice(0, 60), CRAWL_AT_ONCE, async (e) => {
    let r = await getPage(e.loc);
    if (r.status == null) { cache.delete(e.loc); r = await getPage(e.loc); } // no answer once can be a hiccup: only twice counts
    if (r.status == null) return { url: e.loc, issue: "error" };
    if (r.chain.length > 1) return { url: e.loc, issue: "redirects" };
    if (r.status !== 200) return { url: e.loc, issue: `status ${r.status}` };
    const p = r._parsed || (r._parsed = parsePage(r.body));
    if (isNoindex(p.robotsMeta + "," + (r.headers["x-robots-tag"] || ""))) return { url: e.loc, issue: "noindex" };
    if (p.canonical && normalizeUrl(p.canonical, e.loc) !== normalizeUrl(e.loc)) return { url: e.loc, issue: "canonical elsewhere" };
    return null;
  })).filter(Boolean);

  // ---- link_check.py
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  const broken = new Set(), redirected = new Set();
  for (const p of pages) for (const l of p.internal_links || []) {
    const t = byUrl.get(l.url);
    if (!t) continue;
    if (t.status && t.status >= 400) broken.add(l.url); else if (t.redirect_chain?.length) redirected.add(l.url);
  }

  // ---- answer_check.py
  onProgress("Checking answers and AI crawler access…");
  let urls = [...new Set(pages.filter((p) => p.indexable).map((p) => p.url))].slice(0, maxPages);
  if (!urls.length) urls = [site];
  const access = {};
  for (const bot of [...Object.keys(SEARCH_BOTS), ...POLICY_BOTS]) access[bot] = [site, ...urls.slice(0, 5)].every((u) => canFetch(rp, bot, u));
  const rows = [], findings = [];
  for (const u of urls) {
    const crawled = byUrl.get(u);
    const r = crawled?._body != null ? { status: crawled.status, final_url: crawled.final_url, headers: crawled._headers, body: crawled._body, _parsed: crawled._parsed } : await get(u);
    const [row, fs] = checkPage(u, r);
    rows.push(row); findings.push(...fs);
  }

  // ================================================================ scoring (rate_site.py main)
  const ok = pages.filter((p) => p.status === 200 && "title" in p && !p.redirect_chain?.length);
  const idx = ok.filter((p) => p.indexable);
  const reached = pages.filter((p) => p.status != null);
  const homeMeta = home._parsed || parsePage(home.body);
  const { items } = parseJsonld(homeMeta.jsonld);
  const allTypes = new Set(ok.flatMap((p) => p.jsonld_types || []));
  const entity = items.find((i) => schemaTypes(i).some((t) => ENTITY_TYPES.has(t))) || null;
  const localBiz = !!entity && schemaTypes(entity).some((t) => !NON_LOCAL.has(t));
  const checks = [], kits = [];
  const add = (id, cat, name, ratio, weight, detail, tip = "", tag = "OBSERVED", impact = null, pagesList = []) => {
    ratio = ratio == null ? null : Math.max(0, Math.min(1, ratio));
    checks.push({ id, category: cat, cat: cat === "aeo" ? "aeo" : cat === "geo" || cat === "info" ? "geo" : "seo", group: GROUPS[cat], name, ratio, weight,
      points: ratio == null ? null : pyRound(ratio * weight, 2), tag: ratio == null ? "UNKNOWN" : tag, detail: ws(detail), tip, impact, pages: pagesList || [] });
  };
  const kit = (check, title, lang, body) => kits.push({ check, title, lang, body });

  // ---- crawl & index
  // robots.txt didn't answer at all: what it allows is unknown, not "blocked".
  add("site-crawlable", "crawl", "Homepage crawlable by Googlebot and Bingbot", robotsUnknown ? null : canFetch(rp, "Googlebot", site) && canFetch(rp, "Bingbot", site) ? 1 : 0, 6,
    `robots.txt HTTP ${robotsResp.status}${robotsUnknown ? " (couldn't be fetched, so unknown)" : ""}`, "Remove robots.txt rules that block Googlebot/Bingbot from the homepage.", "OBSERVED", "High");
  add("site-https", "crawl", "HTTPS", site.startsWith("https://") ? 1 : 0, 3, site, "Serve the whole site over HTTPS and 301 http to https.", "OBSERVED", "High");
  const consolidated = [];
  // A browser that has seen the site's HSTS header upgrades http:// to https:// by itself, which looks just like a
  // redirect. So when the site sends HSTS, an http:// "redirect" seen here can't be told from the browser's own: unsure.
  const hsts = !!home.headers["strict-transport-security"], unsure = [];
  for (const [v, page] of variantPages) {
    const r = await page;
    if (r.status == null) continue;
    const redirects = normalizeUrl(r.final_url) === site && r.chain.length > 1;
    if (redirects && hsts && v.startsWith("http://") && !globalThis.sgmCanSetUA) unsure.push(v);
    else consolidated.push([v, redirects]);
  }
  add("site-host", "crawl", "One canonical host (http and www variants redirect)", consolidated.length ? share(consolidated, (x) => x[1]) : unsure.length ? null : 1, 3,
    [...consolidated.map(([v, k]) => `${v} → ${k ? "redirects" : "does not redirect to " + site}`), ...unsure.map((v) => `${v} → can't tell (the browser upgrades it to https itself)`)].join("; ") || "variants don't resolve",
    "301-redirect http:// and the other www/non-www variant to one canonical https host.", "OBSERVED", "High");
  add("site-sitemap", "crawl", "XML sitemap reachable and clean", (smOk ? 0.5 : 0) + (smOk && !urlIssues.length && !problems.length ? 0.5 : 0), 5,
    `${pathOf(sitemap)}: ${smOk ? "200" : "missing"}; ${urlIssues.length} non-indexable URL(s) listed`,
    "Publish an XML sitemap with only 200, indexable, canonical URLs and list it in robots.txt.", "OBSERVED", "High", urlIssues.map((u) => pathOf(u.url)));
  if (!smOk) kit("site-sitemap", "Sitemap to publish (URLs this scan found)", "xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${idx.map((p) => `  <url><loc>${p.url}</loc></url>`).join("\n")}\n</urlset>\n\nAdd to robots.txt:\nSitemap: ${normalizeUrl("/sitemap.xml", site)}`);
  const bad200 = failing(reached, (p) => p.status === 200);
  add("site-200", "crawl", "Pages return 200", share(reached, (p) => p.status === 200), 5, `${reached.length - bad200.length}/${reached.length} crawled URLs returned 200${eg(bad200)}`,
    "Fix pages that return 5xx. For removed pages, 301 only to a close replacement; otherwise leave the 404/410 and remove links and sitemap entries. Never send them all to the homepage.", "OBSERVED", "High", bad200);
  const notidx = failing(ok, (p) => p.indexable);
  add("site-indexable", "crawl", "Pages are indexable", share(ok, (p) => p.indexable), 6, `${idx.length}/${ok.length} HTML pages indexable${eg(notidx)}`,
    "Remove unintended noindex tags and make canonicals self-referencing.", "OBSERVED", "High", notidx);
  const bogus = await bogusPage;
  add("site-404", "crawl", "Missing pages return a real 404", bogus.status == null ? null : [404, 410].includes(bogus.status) ? 1 : 0, 3, bogus.status == null ? "the test address didn't answer, so unknown" : `random URL returned HTTP ${bogus.status}` + (bogus.status === 200 ? " (soft 404)" : ""),
    "Make unknown URLs return HTTP 404/410 instead of 200, so Google doesn't waste crawling on them.", "OBSERVED", "Medium");
  const nocanon = failing(ok, (p) => p.canonical);
  add("site-canonical", "crawl", "Canonical tag on every page", share(ok, (p) => p.canonical), 2, `${ok.length - nocanon.length}/${ok.length} pages${eg(nocanon)}`,
    "Add a self-referencing <link rel=canonical> to every indexable page.", "OBSERVED", "Low", nocanon);
  const nBroken = broken.size + redirected.size;
  add("site-links", "crawl", "No broken or redirected internal links", nBroken === 0 ? 1 : Math.max(0, 1 - nBroken / 10), 3, `${broken.size} broken, ${redirected.size} pointing at redirects`,
    "Update internal links to point straight at final 200 URLs.", "OBSERVED", "Medium", [...broken, ...redirected].map(pathOf));
  const js = failing(ok, (p) => !p.js_shell_suspect);
  add("site-ssr", "crawl", "Server-rendered content (not JS-only)", share(ok, (p) => !p.js_shell_suspect), 2, `${js.length} page(s) look JS-rendered${eg(js)}`,
    "Server-render or prerender main content; many crawlers and AI bots don't run JavaScript.", "OBSERVED", "High", js);

  // ---- on-page
  // Google sets no length limit for titles or descriptions (it cuts them to fit the screen), so length is only noted.
  const titleOk = (p) => clen(p.title.trim()) >= 10;
  const titles = ok.filter((p) => p.title).map((p) => p.title.toLowerCase());
  const dupTitles = new Set(titles.filter((t) => titles.indexOf(t) !== titles.lastIndexOf(t)));
  const uniq = new Set(titles).size / Math.max(1, ok.length);
  let bad = failing(ok, titleOk);
  add("site-titles", "onpage", "Titles descriptive and unique", (share(ok, titleOk) || 0) * uniq, 7, `${ok.length - bad.length}/${ok.length} descriptive; ${dupTitles.size} duplicated; ${ok.filter((p) => clen(p.title) > 60).length} may be cut off in results (over 60 characters, not scored)${eg(bad)}`,
    "Give every page its own descriptive title: topic first, brand last. Long titles may be cut off, so put the important words first.", "OBSERVED", "High", bad);
  if (bad.length) kit("site-titles", "Titles to rewrite (path, length, current title)", "text", ok.filter((p) => !titleOk(p)).map((p) => `${pathOf(p.url)}  [${clen(p.title)} chars]  ${p.title || "(missing)"}`).join("\n").slice(0, 3000));
  const descs = ok.map((p) => (p.meta_description || "").trim().toLowerCase());
  const descOk = (p) => clen((p.meta_description || "").trim()) >= 50 && descs.filter((d) => d === p.meta_description.trim().toLowerCase()).length === 1;
  bad = failing(ok, descOk);
  add("site-desc", "onpage", "Meta descriptions present and unique", share(ok, descOk), 4, `${ok.length - bad.length}/${ok.length} pages${eg(bad)}`,
    "Write a unique description per page: benefit, proof, call to action. Google cuts long ones to fit, so lead with what matters.", "OBSERVED", "Medium", bad);
  if (bad.length) kit("site-desc", "Meta descriptions to rewrite (path, length, current)", "text", ok.filter((p) => !descOk(p)).map((p) => `${pathOf(p.url)}  [${clen(p.meta_description)} chars]  ${p.meta_description || "(missing)"}`).join("\n").slice(0, 3000));
  const h1Ok = (p) => p.h1.some((h) => h.trim());
  bad = failing(ok, h1Ok);
  add("site-h1", "onpage", "Clear main heading (H1)", share(ok, h1Ok), 4, `${ok.length - bad.length}/${ok.length} pages${eg(bad)}`,
    "Give every page a clear main heading (H1) that says what the page is about.", "OBSERVED", "Medium", bad);
  const skips = ok.map((p) => [pathOf(p.url), skippedLevels(p.heading_levels)]);
  bad = skips.filter(([, s]) => s.length).map(([u]) => u);
  // Google: heading order doesn't matter for Search. Screen readers do use it, so it is reported.
  add("site-headings", "info", "Heading order (accessibility, not scored)", null, 0,
    bad.length ? ("skips: " + skips.filter(([, s]) => s.length).map(([u, s]) => `${u} (${[...new Set(s)].sort().join(", ")})`).join("; ")).slice(0, 300) : "no skipped levels",
    "", "OBSERVED", "Medium", bad);
  const imgs = ok.flatMap((p) => p.images).filter((i) => i.src);
  const withAlt = imgs.filter((i) => i.alt != null).length;
  add("site-alt", "onpage", "Images have alt text", imgs.length ? withAlt / imgs.length : 1, 3, `${withAlt}/${imgs.length} images`,
    "Add descriptive alt text to meaningful images (alt=\"\" for decorative ones).", "OBSERVED", "Medium");
  const vp = (p) => !!p.viewport && !!p.lang;
  bad = failing(ok, vp);
  add("site-mobile", "onpage", "Mobile viewport + html lang", share(ok, vp), 3, `${ok.length - bad.length}/${ok.length} pages${eg(bad)}`,
    "Add <meta name=viewport> and <html lang> on every page.", "OBSERVED", "High", bad);
  const social = (p) => ["og:title", "og:description", "og:image"].every((k) => p.og[k]);
  bad = failing(ok, social);
  add("site-social", "onpage", "Social cards (og:title, og:description, og:image)", share(ok, social), 2, `${ok.length - bad.length}/${ok.length} complete${eg(bad)}`,
    "Add og:title, og:description, og:image (1200×630) and twitter:card to every page.", "OBSERVED", "Low", bad);
  if (bad.length) { const p0 = ok.find((p) => !social(p)); const e = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    kit("site-social", `Social card tags (example for ${pathOf(p0.url)})`, "html", `<meta property="og:title" content="${e(p0.title)}">\n<meta property="og:description" content="${e(p0.meta_description || "[CONFIRM: 120-160 char summary]")}">\n<meta property="og:image" content="${normalizeUrl("/og-image.png", site)}">  <!-- [CONFIRM] 1200x630 image -->\n<meta property="og:url" content="${p0.url}">\n<meta name="twitter:card" content="summary_large_image">`); }

  // ---- content
  bad = failing(idx, (p) => p.word_count >= 250);
  add("site-words", "info", "Short pages to look at (not scored)", null, 0, `${bad.length} indexable page(s) under 250 words${eg(bad)}. Google has no word-count target; add to a page only if a visitor would still have questions`,
    "", "INFERRED", "Medium", bad);
  const twins = nearDuplicates(rows.filter((r) => r.phrases).map((r) => [r.url, r.phrases]));
  bad = [...new Set(twins.flatMap((t) => [pathOf(t.a), pathOf(t.b)]))];
  add("site-twins", "info", "Pages that nearly repeat each other (not scored)", null, 0,
    twins.slice(0, 4).map((t) => `${pathOf(t.a)} and ${pathOf(t.b)} (${pyRound(t.share * 100)}% the same)`).join("; ") + (twins.length > 4 ? ` (+${twins.length - 4} more pairs)` : "")
    + (twins.length ? ". Town or service pages with only the name swapped can count as doorway pages: give each its own facts, or merge them" : "no two pages share most of their sentences"), "", "OBSERVED", "Medium", bad);
  const others = idx.filter((p) => p.url !== site);
  // With only a few pages crawled, most links point at pages that were never fetched, so a page's inlink count is
  // mostly missing data, not a site problem: report it as unknown instead of failing it (rate_site.py does the same).
  // When pages were left uncrawled, their links weren't counted either: a page short of 2 is unknown, not a problem.
  bad = failing(others, (p) => p.inlinks >= 2);
  const partial = hitLimit && bad.length > 0, fewPages = idx.length < 5 || partial;
  if (fewPages) bad = [];
  add("site-inlinks", "content", "Pages are internally linked (2+ inlinks)", fewPages ? null : others.length ? share(others, (p) => p.inlinks >= 2) : 1, 4,
    fewPages ? (partial ? `${idx.length} pages crawled and more left: links from the rest weren't counted` : `only ${idx.length} page(s) crawled: too few to count links between pages`) : `${others.length - bad.length}/${others.length} pages${eg(bad)}`,
    "Link every important page from the nav or 2–3 related pages with descriptive anchors.", "OBSERVED", "Medium", bad);
  // Server speed: time to first byte, one request at a time (not the crawl's parallel downloads), the middle of
  // 3 tries, on the homepage and up to 4 more pages (rate_site.py does the same).
  onProgress("Timing the server…");
  const speed = [...ok.filter((p) => p.url === site).slice(0, 1), ...ok.filter((p) => p.url !== site).slice(0, 4)].map((p) => ({ url: p.url }));
  // A page that answered within a second while the crawl kept the server busy is fast. Only a slow one is timed again,
  // three times, with nothing else running.
  for (const p of speed) { stop(); const seen = (await get(p.url)).ttfb_ms; p.ttfb = seen != null && seen < 1000 ? seen : await medianTtfb(p.url, signal); }
  const timed = speed.filter((p) => p.ttfb != null), times = timed.map((p) => p.ttfb).sort((a, b) => a - b);
  bad = failing(timed, (p) => p.ttfb < 1000);
  add("site-ttfb", "content", "Server responds fast (HTML < 1 s)", share(timed, (p) => p.ttfb < 1000), 3, `median time to first byte ${times.length ? times[Math.floor(times.length / 2)] : "?"} ms over ${timed.length} page(s)${eg(bad)}`,
    "Add page caching/CDN; slow HTML hurts crawling and users.", "OBSERVED", "Medium", bad);

  // ---- structured data
  const homeTypes = [...new Set(items.flatMap((i) => schemaTypes(i)))].sort();
  add("site-entity", "schema", "Organization/LocalBusiness schema on homepage", entity ? 1 : 0, 5, `homepage types: ${homeTypes.join(", ") || "none"}`,
    "Add Organization or LocalBusiness JSON-LD (name, url, logo, phone, address/areaServed, sameAs).", "OBSERVED", "High");
  if (!entity) { const name = homeMeta.og["og:site_name"] || homeMeta.title.split("|").pop().split("–").pop().trim();
    kit("site-entity", "Starter Organization JSON-LD (fill every [CONFIRM])", "html", '<script type="application/ld+json">\n' + JSON.stringify({ "@context": "https://schema.org", "@type": "Organization",
      "@id": site + "#organization", name: name || "[CONFIRM: business name]", url: site, logo: "[CONFIRM: logo URL]", telephone: "[CONFIRM]",
      sameAs: ["[CONFIRM: Google Business Profile URL]", "[CONFIRM: LinkedIn/Facebook URL]"] }, null, 2) + "\n</script>"); }
  bad = failing(ok, (p) => !p.jsonld_errors.length);
  add("site-jsonld", "schema", "JSON-LD is valid", share(ok, (p) => !p.jsonld_errors.length), 3, `${bad.length} page(s) with invalid JSON-LD${eg(bad)}`,
    "Fix JSON syntax errors in structured data.", "OBSERVED", "Medium", bad);
  add("site-pageschema", "schema", "Page-level schema (Breadcrumb, Service, Article…)", ["BreadcrumbList", "Service", "Product", "Article", "BlogPosting", "FAQPage", "WebPage"].some((t) => allTypes.has(t)) ? 1 : 0, 2,
    `site-wide types: ${[...allTypes].sort().join(", ") || "none"}`, "Add BreadcrumbList and page-type schema (Service, Product, Article) that matches visible content.", "OBSERVED", "Low");

  // ---- performance
  onProgress("Scoring…");
  const sp = pageSpeed(home.body);
  add("site-perf", "performance", "Page speed (homepage weight and blocking files)", sp.ratio, 10,
    `homepage ${sp.kb} KB of HTML, ${sp.blocking} render-blocking script(s), ${sp.styles} stylesheet(s), ${sp.later ? `${sp.lazy} of ${sp.later} lower images lazy-loaded` : "few images"}`,
    "Trim the homepage HTML, add defer to scripts in <head>, combine stylesheets, add loading=\"lazy\" to images below the fold.", "OBSERVED", "High");

  // ---- AEO
  const blockers = findings.filter((f) => f.area === "eligibility" && f.tag === "OBSERVED");
  // A page with two blockers (noindex and nosnippet) is still one page that can't be quoted.
  const blockedPages = [...new Set(blockers.map((f) => f.url).filter(Boolean))];
  add("site-eligible", "aeo", "Pages eligible for snippets (no nosnippet/noindex)", Math.max(0, (share(rows, (r) => r.status === 200) || 0) - blockedPages.length / Math.max(1, rows.length)), 25,
    `${blockedPages.length} page(s) with a snippet/index blocker`, "Remove nosnippet / max-snippet:0 / noindex from pages you want quoted.", "OBSERVED", "High", blockedPages.map(pathOf));
  bad = failing(rows, (r) => (r.question_headings || 0) >= 1);
  add("site-questions", "aeo", "Question-style headings (what/how/why/cost…)", share(rows, (r) => (r.question_headings || 0) >= 1), 5, `${rows.length - bad.length}/${rows.length} pages${eg(bad)}`,
    "Where customers really ask it, use the question as a heading and answer it right below. A readability habit: Google says AI features need no special format.", "INFERRED", "Medium", bad);
  const leadOk = (r) => (r.lead_words || 0) >= 25 && (r.lead_words || 0) <= 90;
  bad = failing(rows, leadOk);
  add("site-lead", "aeo", "Direct answer near the top (25–90 word opener)", share(rows, leadOk), 5, `${rows.length - bad.length}/${rows.length} pages${eg(bad)}`,
    "Open key pages with a plain 1–3 sentence answer to the page's main question, then the detail. It helps readers; Google asks for no special format.", "INFERRED", "Medium", bad);
  const faqBad = findings.filter((f) => f.finding.includes("FAQPage question not in visible text"));
  const hasFaq = allTypes.has("FAQPage");
  add("site-faq", "aeo", "Answers customer questions (FAQ; any FAQ schema matches the page)", hasFaq && faqBad.length ? 0.5 : hasFaq || rows.some((r) => (r.question_headings || 0) >= 3) ? 1 : 0, 10,
    `FAQPage schema: ${hasFaq ? "yes" : "no"}; mismatches: ${faqBad.length}`, "Answer real customer questions on the page. FAQPage schema is optional, earns no Google rich result, and must match the visible text.", "OBSERVED", "Low");
  const twoH2 = (p) => p.heading_levels.filter((l) => l === 2).length >= 2;
  bad = failing(ok, twoH2);
  add("site-h2", "aeo", "Scannable structure (2+ H2 sections)", share(ok, twoH2), 5, `${ok.length - bad.length}/${ok.length} pages${eg(bad)}`,
    "Break long pages into sections with H2s, lists, and tables.", "INFERRED", "Low", bad);
  add("site-rawhtml", "aeo", "Content in raw HTML (no JS-only rendering)", share(ok, (p) => !p.js_shell_suspect), 10, "raw HTML text present",
    "Server-render content so answer engines can read it without JavaScript.", "OBSERVED", "High", js);

  // ---- GEO
  const botNames = Object.keys(SEARCH_BOTS);
  const allowed = botNames.filter((b) => access[b]), blocked = botNames.filter((b) => !access[b]);
  add("site-aibots", "geo", "AI search crawlers allowed in robots.txt", robotsUnknown ? null : allowed.length / botNames.length, 20, `allowed: ${allowed.join(", ") || "none"}; blocked: ${blocked.join(", ") || "none"}`,
    "Allow Googlebot, Bingbot, OAI-SearchBot, PerplexityBot, and Claude-SearchBot in robots.txt.", "OBSERVED", "High");
  if (blocked.length) kit("site-aibots", "robots.txt groups to allow AI search crawlers", "text", blocked.map((b) => `User-agent: ${b}\nAllow: /`).join("\n\n"));
  onProgress("Testing how the server treats AI crawlers…");
  const probe = {}, spoof = {};
  let i = 0;
  const asBots = [...Object.entries(AI_PROBE).map(([b, ua]) => async () => { stop(); probe[b] = await probeUA(site, ua, 7100 + i++, signal); }),
    ...SPOOF_PROBE.map((b) => async () => { stop(); spoof[b] = await probeUA(site, SEARCH_BOTS[b], 7100 + i++, signal); })];
  // The app sets the name per request, so all at once. The extension sets it with a rule for the address: one at a time.
  await pLimit(asBots, globalThis.sgmCanSetUA ? asBots.length : 1, (f) => f());
  // The homepage was fetched as a normal browser (checked above to be a real 200 page).
  const waf = wafVerdict(home.status, probe);
  // The app names Anthropic's training crawler by its maker (the app's wording never says "Claude" beyond Claude-SearchBot).
  const label = (b) => (b === "ClaudeBot" ? "Anthropic's training crawler" : b);
  add("site-waf", "geo", "No CDN/WAF blocking of AI crawler user-agents", waf.ratio, 15,
    waf.ratio != null ? `homepage HTTP by stand-in user-agent (sent from here, not from the crawlers' own addresses): browser ${home.status}, ${Object.keys(AI_PROBE).map((b) => `${label(b)} ${probe[b]}`).join(", ")}; for information only: fake ${SPOOF_PROBE.map((b) => `${b} ${spoof[b]}`).join(", ")} (CDNs often block fake Googlebot/Bingbot on purpose, so those don't count)`
      : "user-agent probe unavailable in this browser",
    `Check CDN/WAF bot settings: ${waf.blocked.map(label).join(", ") || "a crawler"} got an error status.`, "INFERRED", "High");
  // Two newer ways to say "don't use this in AI answers": Content-Signal ai-input=no in robots.txt (the whole site), and
  // Bing's page-level ai-grounding:disallow (Copilot). Often switched on by a plugin or CDN without anyone noticing.
  const optedOut = robotsResp.status === 200 ? aiInputOptOut(robotsResp.body) : [];
  const grounds = (p) => !/\bai-grounding\s*:\s*disallow/i.test(p.bingbot_meta);
  bad = failing(ok, grounds);
  add("site-aiuse", "geo", "No opt-out from AI answers (Content-Signal, Bing grounding)", optedOut.length ? 0 : share(ok, grounds), 10,
    `robots.txt: ${optedOut.length ? "ai-input=no for " + optedOut.join(", ") : "no ai-input=no"}; ${bad.length} page(s) with ai-grounding:disallow${eg(bad)}`,
    "Remove ai-input=no from Content-Signal in robots.txt and ai-grounding:disallow from the bingbot meta tag, unless you chose to stay out of AI answers. Opting out of training (ai-train=no) can stay.",
    "OBSERVED", "High", bad);
  const name = entity?.name || homeMeta.og["og:site_name"] || "";
  // "Summit Ridge Roofing LLC" in schema and "Summit Ridge Roofing" on the page are the same name.
  const core = typeof name === "string" ? nameCore(name) : "";
  add("site-name", "geo", "Clear entity: business name stated in homepage text", core && ` ${nameCore(homeMeta.text)} `.includes(` ${core} `) ? 1 : 0, 15, `entity name: ${name || "not found"}`,
    "State the business name, what it does, and for whom in the first lines of the homepage.", "OBSERVED", "High");
  const loc = localityOf(entity?.address);
  const area = entity?.areaServed;
  const hasWhere = !!(loc || area);
  add("site-where", "geo", "Location/service area declared (schema)", localBiz || hasWhere ? (hasWhere ? 1 : 0) : null, 10,
    localBiz || hasWhere ? `addressLocality: ${loc || "-"}; areaServed: ${area ? "yes" : "-"}` : "not a local-business entity",
    "Declare address or areaServed in schema and say where you operate on the homepage.", "OBSERVED", "Medium");
  // Same phone in the schema and on the page (NAP), and opening hours declared.
  let tel = entity?.telephone;
  tel = Array.isArray(tel) ? tel[0] : tel;
  // Outside the US and Canada: the same number is written +44 20 7946 0958 and 020 7946 0958, so its last 9 digits decide.
  const abroad = typeof tel === "string" && /^\s*(\+|00)(?!1\b|1[\s.(-]|1\d{10}\b)/.test(tel) ? tel.replace(/\D/g, "").slice(-9) : "";
  tel = typeof tel === "string" && tel.replace(/\D/g, "").length >= 10 ? tel.replace(/\D/g, "").slice(-10) : "";
  const shown = new Set((homeMeta.text.match(PHONE_RE) || []).concat(homeMeta.links.filter((l) => l.href.startsWith("tel:")).map((l) => l.href)).map((m) => m.replace(/\D/g, "").slice(-10)).filter((d) => d.length === 10));
  const telOk = shown.has(tel) || (abroad.length === 9 && [...(homeMeta.text.match(/\+?\d[\d\s().-]{7,}\d/g) || []), ...shown].some((m) => m.replace(/\D/g, "").endsWith(abroad)));
  add("site-nap", "geo", "Phone in business schema matches the homepage", tel ? (telOk ? 1 : 0) : null, 10,
    tel ? `schema ${tel}; homepage shows ${[...shown].sort().join(", ") || "no phone"}` : "no telephone in business schema",
    "Show the same phone number on the homepage as in your LocalBusiness schema, and on Google and every listing.", "OBSERVED", "Medium");
  const hours = !!(entity?.openingHours || entity?.openingHoursSpecification);
  add("site-hours", "geo", "Opening hours declared (schema)", localBiz ? (hours ? 1 : 0) : null, 5,
    hours ? "openingHours in schema" : localBiz ? "no opening hours in schema" : "not a local-business entity",
    "Add openingHoursSpecification to your LocalBusiness schema, matching your Google Business Profile hours.", "OBSERVED", "Low");
  let sameAs = entity?.sameAs || [];
  sameAs = Array.isArray(sameAs) ? sameAs : [sameAs];
  const hostOf = (s) => { try { return new URL(s).host; } catch { return ""; } };
  add("site-sameas", "geo", "Consistent identity across the web (sameAs)", Math.min(1, sameAs.length / 3), 10,
    `${sameAs.length} sameAs link(s)${sameAs.length ? ": " + sameAs.slice(0, 4).map(hostOf).join(", ") : ""}`,
    "List your real profiles (Google Business Profile, LinkedIn, Facebook, industry directories) in sameAs.", "OBSERVED", "Medium");
  if (sameAs.length < 3 && entity) kit("site-sameas", "sameAs to add to your existing Organization/LocalBusiness JSON-LD", "json",
    JSON.stringify({ sameAs: [...sameAs, ...["[CONFIRM: Google Business Profile / Maps URL]", "[CONFIRM: LinkedIn URL]", "[CONFIRM: Facebook or industry directory URL]"].slice(0, Math.max(0, 4 - sameAs.length))] }, null, 2));
  const homeLinks = [...home.body.matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1]).join(" ").toLowerCase();
  const urlsL = ok.map((p) => p.url.toLowerCase()).join(" ") + " " + homeLinks;
  const trust = Number(urlsL.includes("about") || allTypes.has("AboutPage")) + Number(urlsL.includes("contact") || allTypes.has("ContactPage"));
  add("site-trust", "geo", "About and Contact pages exist", trust / 2, 10, `found ${trust}/2`, "Publish About (who, credentials, history) and Contact (how to reach you) pages.", "OBSERVED", "Medium");
  const contact = /href=["'](tel:|mailto:)/i.test(home.body) || !!(entity?.telephone || entity?.email);
  add("site-contact", "geo", "Contact details findable (tel/mailto link or schema)", contact ? 1 : 0, 5, contact ? "found on homepage" : "no tel:/mailto: link or schema telephone/email on homepage",
    "Show a clickable phone number or email on the homepage and in schema.", "OBSERVED", "Medium");
  bad = failing(rows, (r) => (r.external_links || 0) >= 1);
  add("site-cites", "geo", "Cites sources (outbound links to evidence)", share(rows, (r) => (r.external_links || 0) >= 1), 10, `${rows.length - bad.length}/${rows.length} pages link out${eg(bad)}`,
    "Back claims and statistics with links to their sources; never publish unsourced numbers.", "INFERRED", "Low", bad);
  add("site-bing", "geo", "Bing access (ChatGPT search and Copilot use Bing's index)", robotsUnknown ? null : access.Bingbot ? 1 : 0, 5, access.Bingbot ? "Bingbot allowed" : "Bingbot blocked",
    "Allow Bingbot and register the site in Bing Webmaster Tools.", "OBSERVED", "Medium");
  const llms = (await get(normalizeUrl("/llms.txt", site))).status === 200;
  add("site-llms", "info", "llms.txt (optional, not scored)", null, 0, `/llms.txt ${llms ? "present" : "absent"}; Google Search does not use it`);

  // ---- scores
  const scoreOf = (cats) => { const s = checks.filter((c) => cats.includes(c.category) && c.ratio != null); const tot = s.reduce((a, c) => a + c.weight, 0);
    return tot ? pyRound(100 * s.reduce((a, c) => a + c.points, 0) / tot) : null; };
  const seo = scoreOf(SEO_CATS), aeo = scoreOf(["aeo"]), geo = scoreOf(["geo"]);
  const overall = [seo, aeo, geo].includes(null) ? seo : pyRound(WEIGHTS.seo * seo + WEIGHTS.aeo * aeo + WEIGHTS.geo * geo);
  const groups = [[SEO_CATS, WEIGHTS.seo], [["aeo"], WEIGHTS.aeo], [["geo"], WEIGHTS.geo]];
  for (const x of checks) for (const [cats, w] of groups) {
    if (!cats.includes(x.category) || x.ratio == null) continue;
    const tot = checks.filter((y) => cats.includes(y.category) && y.ratio != null).reduce((a, y) => a + y.weight, 0);
    x.gain = pyRound(100 * w * x.weight * (1 - x.ratio) / tot, 1);
  }
  const prio = (x) => (x.gain || 0) * (MULT[x.impact] ?? 1) * (x.tag === "INFERRED" ? 0.8 : 1);
  const tips = checks.filter((x) => x.ratio != null && x.ratio < 0.999 && x.tip).sort((a, b) => prio(b) - prio(a));
  const potential = Math.min(100, overall + pyRound(tips.slice(0, 5).reduce((a, t) => a + (t.gain || 0), 0)));
  const cats = Object.fromEntries(SEO_CATS.map((k) => [k, scoreOf([k])]));
  const unknown = ["Rankings, clicks, impressions and queries (needs Google Search Console)", "Whether pages are actually indexed (needs Search Console URL Inspection)",
    "Whether Search Console > Settings > Search generative AI includes this site (it does by default; if switched off, the site can't appear in AI Overviews or AI Mode)", "Bing index coverage and Copilot/ChatGPT search traffic (needs Bing Webmaster Tools)", "Backlinks and brand mentions (needs a backlink data source)",
    "Whether AI assistants cite the site today (needs prompt checks or a tracker)", "Google Business Profile completeness (manual check)"];
  return {
    site, host, rubric_version: RUBRIC_VERSION, pages_rated: ok.length, hit_page_limit: hitLimit, priority: tips.map((t) => t.id),
    scores: { overall, seo, aeo, geo, potential_after_top5: potential, ...Object.fromEntries(Object.entries(cats).map(([k, v]) => ["seo_" + k, v])) },
    checks, kits, unknown, entity: placeOf(entity),
    pages: ok.map((p) => ({ path: pathOf(p.url), title: p.title, words: p.word_count, indexable: !!p.indexable })),
  };
}

/** What the business says about itself in its Organization/LocalBusiness schema: name, address, coordinates (for maps), phone and whether hours are given. */
function placeOf(e) {
  if (!e) return null;
  const a = Array.isArray(e.address) ? e.address[0] : e.address;
  const parts = a && typeof a === "object" ? [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode, typeof a.addressCountry === "object" ? a.addressCountry?.name : a.addressCountry] : [];
  const address = typeof a === "string" ? a.trim() : parts.filter((x) => typeof x === "string" && x.trim()).join(", ");
  const g = Array.isArray(e.geo) ? e.geo[0] : e.geo;
  const lat = Number(g?.latitude), lng = Number(g?.longitude);
  const ok = Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const tel = Array.isArray(e.telephone) ? e.telephone[0] : e.telephone;
  return { name: typeof e.name === "string" ? e.name : null, address: address || null, city: (a && typeof a === "object" && typeof a.addressLocality === "string" ? a.addressLocality : null),
    lat: ok ? lat : null, lng: ok ? lng : null, phone: typeof tel === "string" && tel.trim() ? tel.trim() : null,
    hours: !!(e.openingHours || e.openingHoursSpecification), category: [].concat(e["@type"] || []).find((x) => x !== "Organization" && x !== "LocalBusiness") || null };
}
