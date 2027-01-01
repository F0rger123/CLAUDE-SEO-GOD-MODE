/**
 * Page-level rubric. Each check: id, cat (seo|aeo|geo), group (sub-area shown in the UI), name, weight,
 * tag (OBSERVED measured | INFERRED heuristic), test(p, s) -> {ratio 0..1 | null (not measurable), detail},
 * why, steps, platform (extra steps by detected platform), goal (used in the fix prompt).
 * Add a check: one entry here, a fixture assertion in tests/e2e.mjs, and a guide link in lib/skills.js.
 */
import { isNoindex, isNosnippet, LOCAL_TYPES } from "./pyparse.js";
import { nameCore } from "./siterate.js";

const share = (arr, pred) => (arr.length ? arr.filter(pred).length / arr.length : null);
const LOCAL = /LocalBusiness|Store|Restaurant|Contractor|Plumber|Electrician|Roofing|HVAC|Dentist|AutoRepair|LegalService|ProfessionalService|HomeAndConstruction|MedicalBusiness|CleaningService/;
const ENTITY = /Organization|LocalBusiness|Corporation|ProfessionalService|Store|Restaurant|Contractor|Person|NGO|OnlineStore|OnlineBusiness/;
const isEntity = { test: (t) => ENTITY.test(t) || LOCAL.test(t) || LOCAL_TYPES.has(t) };
const types = (o) => [].concat(o?.["@type"] || []).map(String);
const ofType = (p, re) => p.jsonld.find((o) => types(o).some((t) => re.test(t)));
const entityOf = (p) => ofType(p, isEntity);
const isLocal = (p) => types(entityOf(p) || {}).some((t) => LOCAL.test(t));
const isHome = (p) => p.path === "/" || p.path === "";
const skips = (levels) => { const seq = [1, ...levels]; return seq.slice(1).filter((b, i) => b - seq[i] > 1).length; };
/** Is the business name on the page (anywhere on it, header and footer too), with or without LLC, Inc or Co.? */
const nameShown = (p, name) => { const c = nameCore(name); return !!c && ((p.namesShown || []).includes(name) || ` ${nameCore(p.renderedText + " " + p.title)} `.includes(` ${c} `)); };
const brand = (p) => entityOf(p)?.name || p.og.siteName || "";
const brandCore = (b) => b.replace(/[,.]?\s+(co|company|llc|inc|ltd|corp|corporation|group)\.?$/i, "").trim().toLowerCase();
const KG = /wikipedia\.org|wikidata\.org|linkedin\.com|crunchbase\.com|google\.[a-z.]+\/maps|maps\.google|goo\.gl\/maps|maps\.app\.goo\.gl|g\.page|share\.google|business\.google|maps\.apple|yelp\.com|bbb\.org/i;
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return String(u); } };
const wordsOf = (s) => new Set((s || "").toLowerCase().match(/[a-z0-9]{3,}/g) || []);
const overlap = (a, b) => { const A = wordsOf(a), B = wordsOf(b); return A.size && B.size ? [...A].filter((w) => B.has(w)).length / Math.min(A.size, B.size) : 0; };
const n = (v, good, bad) => (v == null ? null : v <= good ? 1 : v >= bad ? 0 : 1 - (v - good) / (bad - good));
const yes = (b) => (b ? 1 : 0);
// robots.txt couldn't be fetched (no answer at all): which crawlers it allows is unknown, so those checks are left out.
const robotsUnknown = (s) => s.robotsStatus == null;
const unknownRobots = { ratio: null, detail: "robots.txt couldn't be fetched, so unknown" };

export const CHECKS = [
  // ===================================================================== SEO: crawl & index
  { id: "indexable", cat: "seo", group: "Crawl & index", name: "Indexable (no noindex)", weight: 8, tag: "OBSERVED",
    // Whole directives only: "max-image-preview:none" isn't "none".
    test: (p, s) => { const ni = isNoindex(p.robotsMeta + "," + (s.xRobotsTag || "")); return { ratio: ni ? 0 : 1, detail: ni ? "noindex found" : "no noindex" }; },
    why: "A noindex page can't appear in Google or AI Overviews.", steps: ["Remove noindex from the robots meta tag or X-Robots-Tag header if this page should rank."],
    platform: { WordPress: ["Settings → Reading: untick 'Discourage search engines'. Check the page's SEO plugin 'Allow in search results'."] },
    goal: "Remove the noindex directive from this page if it should be in search results; confirm with me first if unsure." },
  { id: "status", cat: "seo", group: "Crawl & index", name: "Page answers with HTTP 200", weight: 5, tag: "OBSERVED",
    test: (p, s) => ({ ratio: s.rawStatus == null ? null : s.rawStatus === 200 ? 1 : 0, detail: s.pageRedirects ? "this URL redirects (link to the final URL instead)" : `HTTP ${s.rawStatus}` }),
    why: "Search engines index final 200 pages; redirects and errors waste crawl and dilute links.", steps: ["Link to the final URL directly; fix or redirect error pages."], platform: {},
    goal: "Make sure this URL returns 200 directly (no redirect hop) and update internal links to the final URL." },
  { id: "robots", cat: "seo", group: "Crawl & index", name: "robots.txt allows Googlebot and Bingbot", weight: 6, tag: "OBSERVED",
    test: (p, s) => robotsUnknown(s) ? unknownRobots : ({ ratio: (s.bots.Googlebot ? 0.5 : 0) + (s.bots.Bingbot ? 0.5 : 0), detail: `Googlebot ${s.bots.Googlebot ? "allowed" : "blocked"}, Bingbot ${s.bots.Bingbot ? "allowed" : "blocked"} (robots.txt HTTP ${s.robotsStatus})` }),
    why: "Blocked pages can't be crawled or described properly.", steps: ["Remove the Disallow rule that matches this page for Googlebot and Bingbot."], platform: {},
    goal: "Fix robots.txt so Googlebot and Bingbot can crawl this page; keep private areas disallowed." },
  { id: "sitemap", cat: "seo", group: "Crawl & index", name: "XML sitemap reachable", weight: 4, tag: "OBSERVED",
    test: (p, s) => ({ ratio: yes(s.sitemapOk), detail: `${s.sitemapUrl} ${s.sitemapOk ? "found" : "missing or invalid"}` }),
    why: "Helps search engines find every page.", steps: ["Publish /sitemap.xml with your indexable pages.", "Submit it in Search Console and Bing Webmaster Tools."],
    platform: { WordPress: ["Core serves /wp-sitemap.xml; Yoast and Rank Math serve /sitemap_index.xml."], "Next.js": ["Add app/sitemap.ts."], Shopify: ["Shopify serves /sitemap.xml automatically."] },
    goal: "Create an XML sitemap listing only indexable 200 pages, reference it in robots.txt, and tell me how to submit it." },
  { id: "sitemapdecl", cat: "seo", group: "Crawl & index", name: "Sitemap listed in robots.txt", weight: 2, tag: "OBSERVED",
    test: (p, s) => ({ ratio: yes(s.robotsDeclaresSitemap), detail: s.robotsDeclaresSitemap ? "Sitemap: line present" : "no Sitemap: line" }),
    why: "Every crawler, including AI crawlers, finds the sitemap without a Search Console account.", steps: ["Add `Sitemap: https://yoursite.com/sitemap.xml` to robots.txt."], platform: {},
    goal: "Add a Sitemap: line to robots.txt pointing at the live sitemap." },
  { id: "insitemap", cat: "seo", group: "Crawl & index", name: "This page is in the sitemap", weight: 2, tag: "OBSERVED",
    test: (p, s) => ({ ratio: s.pageInSitemap == null ? null : yes(s.pageInSitemap), detail: s.pageInSitemap == null ? "sitemap index (not checked)" : s.pageInSitemap ? "listed" : "not listed" }),
    why: "Pages missing from the sitemap get found later, or not at all.", steps: ["Include this URL in the sitemap if it should rank."], platform: {},
    goal: "Add this page to the XML sitemap if it should be indexed." },
  { id: "soft404", cat: "seo", group: "Crawl & index", name: "Missing pages return 404", weight: 3, tag: "OBSERVED",
    test: (p, s) => ({ ratio: s.soft404Status == null ? null : yes([404, 410].includes(s.soft404Status)), detail: `random URL returns HTTP ${s.soft404Status}` }),
    why: "A 200 on junk URLs makes Google spend crawling on pages that don't exist (soft 404).", steps: ["Return HTTP 404 (or 410) for unknown URLs with a helpful not-found page."], platform: {},
    goal: "Make unknown URLs return HTTP 404 with a helpful not-found page." },
  { id: "canonical", cat: "seo", group: "Crawl & index", name: "Canonical tag present", weight: 4, tag: "OBSERVED",
    test: (p) => ({ ratio: p.canonical ? (p.canonicalCount > 1 ? 0.3 : 1) : 0, detail: p.canonicalCount > 1 ? `${p.canonicalCount} canonical tags (should be one)` : p.canonical || "missing" }),
    why: "Stops duplicate URLs (tracking parameters, http/www variants) splitting signals.", steps: ["Add exactly one `<link rel=\"canonical\" href=\"<clean URL>\">`."],
    platform: { WordPress: ["Yoast and Rank Math add it automatically."], "Next.js": ["Set `alternates.canonical` in metadata."] },
    goal: "Give this page exactly one self-referencing canonical tag (and its template)." },
  { id: "canonicalself", cat: "seo", group: "Crawl & index", name: "Canonical points to this page", weight: 3, tag: "OBSERVED",
    test: (p) => { if (!p.canonical) return { ratio: null, detail: "no canonical" }; const a = p.canonical.replace(/\/$/, ""), b = (p.origin + p.path).replace(/\/$/, "");
      return { ratio: yes(a === b), detail: a === b ? "self-referencing" : `points elsewhere: ${p.canonical}` }; },
    why: "A canonical pointing elsewhere tells Google not to index this URL.", steps: ["Point the canonical at this page's own clean URL unless it's a deliberate duplicate."], platform: {},
    goal: "Check whether this page's canonical should point to itself; fix it if it's pointing elsewhere by mistake." },
  { id: "https", cat: "seo", group: "Crawl & index", name: "HTTPS", weight: 4, tag: "OBSERVED",
    test: (p) => ({ ratio: yes(p.protocol === "https:"), detail: p.protocol }), why: "Browsers warn on http; Google prefers https.",
    steps: ["Install a TLS certificate (most hosts do it free) and serve every page over https."], platform: {}, goal: "Serve this site over HTTPS." },
  { id: "httpredirect", cat: "seo", group: "Crawl & index", name: "http:// redirects to https://", weight: 3, tag: "OBSERVED",
    test: (p, s) => ({ ratio: s.httpVariant == null || s.httpVariant === "unreachable" ? null : yes(s.httpVariant === "redirects"), detail: `http:// ${s.httpVariant || "not checked"}` }),
    why: "Two versions of the site split signals and can show 'Not secure'.", steps: ["Turn on the host or CDN setting that forces HTTPS. Don't do it in app code behind a CDN."],
    platform: { "Next.js": ["Behind Cloudflare: SSL/TLS → Edge Certificates → Always Use HTTPS. Never key a redirect on x-forwarded-proto."], WordPress: ["Hosting panel 'Force HTTPS' or Really Simple SSL."] },
    goal: "Make http:// permanently redirect to https:// at the host/CDN level (not in app code). Tell me the exact setting; verify the live site returns 200 afterwards." },
  { id: "mixed", cat: "seo", group: "Crawl & index", name: "No insecure (http) resources", weight: 2, tag: "OBSERVED",
    test: (p) => ({ ratio: p.protocol !== "https:" ? null : yes(!p.mixed), detail: `${p.mixed} http:// resource(s)` }),
    why: "Mixed content gets blocked by browsers and breaks the padlock.", steps: ["Change http:// image, script and style URLs to https:// or relative URLs."], platform: {},
    goal: "Find and switch every http:// resource on this page to https://." },
  { id: "refresh", cat: "seo", group: "Crawl & index", name: "No meta refresh redirect", weight: 2, tag: "OBSERVED",
    test: (p) => ({ ratio: yes(!p.metaRefresh), detail: p.metaRefresh ? "meta refresh found" : "none" }), why: "Meta refresh redirects are slow and poorly understood; use a 301.",
    steps: ["Replace the meta refresh with a server 301 redirect."], platform: {}, goal: "Replace the meta refresh with a proper 301 redirect." },
  { id: "rawhtml", cat: "seo", group: "Crawl & index", name: "Content in raw HTML (not JS-only)", weight: 5, tag: "OBSERVED",
    test: (p, s) => { if (!s.rawTextWords && s.rawStatus == null) return { ratio: null, detail: "couldn't fetch raw HTML" };
      const r = p.wordCount ? Math.min(1, s.rawTextWords / p.wordCount) : 1; return { ratio: r >= 0.6 ? 1 : r, detail: `raw HTML ${s.rawTextWords} words vs ${p.wordCount} rendered` }; },
    why: "Most AI crawlers and some search crawlers don't run JavaScript.", steps: ["Server-render or prerender the main content (SSR/SSG)."],
    platform: { "Next.js": ["Keep main copy in Server Components or static pages, not client-only components."] },
    goal: "Make this page's main content present in the server-rendered HTML so non-JS crawlers can read it." },
  { id: "hreflang", cat: "seo", group: "Crawl & index", name: "hreflang set up correctly", weight: 2, tag: "OBSERVED",
    test: (p) => { if (!p.hreflang.length) return { ratio: null, detail: "no hreflang (fine for single-language sites)" };
      const self = p.hreflang.some((h) => h.href.replace(/\/$/, "") === (p.origin + p.path).replace(/\/$/, "")); const xd = p.hreflang.some((h) => h.lang === "x-default");
      return { ratio: self ? 1 : 0, detail: `${p.hreflang.length} alternates, self-reference ${self ? "yes" : "no"}, x-default ${xd ? "yes" : "no"}` }; },
    why: "Wrong hreflang shows the wrong language version.", steps: ["Each language version lists all versions, including itself. x-default is optional (useful for a language picker)."], platform: {},
    goal: "Fix hreflang so every version references itself and all the others." },

  // ===================================================================== SEO: on-page
  { id: "title", cat: "seo", group: "On-page", name: "Descriptive title", weight: 7, tag: "OBSERVED",
    test: (p) => ({ ratio: p.title.trim().length >= 10 ? 1 : p.title.trim() ? 0.4 : 0, detail: p.title ? `"${p.title}"${p.title.length > 60 ? ` (${p.title.length} characters: may be cut off in results, not scored)` : ""}` : "missing" }),
    why: "The title is the blue link in Google and the strongest on-page relevance signal.",
    steps: ["Write a unique, descriptive title: main topic first, location if local, brand last. Google sets no length limit but cuts long ones."],
    platform: { WordPress: ["Yoast or Rank Math → SEO title."], Shopify: ["Search engine listing → Page title."], Wix: ["SEO basics → Title tag."], Squarespace: ["Page settings → SEO → SEO title."], "Next.js": ["Set `metadata.title`."] },
    goal: "Rewrite this page's title so it says what the page is about, topic first and brand last, using only facts on the page. Keep it concise." },
  { id: "titlebrand", cat: "seo", group: "On-page", name: "Title includes the brand", weight: 2, tag: "OBSERVED",
    test: (p) => { const b = brand(p); const ok = !!b && p.title.toLowerCase().includes(brandCore(b)); return { ratio: b ? yes(ok) : null, detail: b ? `brand "${brandCore(b)}" ${ok ? "in title" : "not in title"}` : "brand unknown" }; },
    why: "Brand in the title builds recognition and helps branded searches.", steps: ["End the title with ' | Brand'."], platform: {}, goal: "Append the brand name to this page's title if it stays concise." },
  { id: "description", cat: "seo", group: "On-page", name: "Meta description written", weight: 5, tag: "OBSERVED",
    test: (p) => { const len = (p.description || "").length; return { ratio: len >= 50 ? 1 : len ? 0.4 : 0, detail: len ? `${len} characters${len > 170 ? " (may be cut off in results, not scored)" : ""}` : "missing" }; },
    why: "It's the snippet under the link; a clear one earns more clicks.", steps: ["Say what the page offers, one proof point and a call to action. Google cuts long ones, so lead with what matters."],
    platform: { WordPress: ["Yoast or Rank Math → Meta description."], Shopify: ["Search engine listing → Description."], "Next.js": ["Set `metadata.description`."] },
    goal: "Write a concise meta description for this page from its existing content, the most important words first." },
  { id: "h1", cat: "seo", group: "On-page", name: "Clear main heading (H1)", weight: 5, tag: "OBSERVED",
    test: (p) => ({ ratio: yes(p.headings.some((h) => h.level === 1 && h.text?.trim())), detail: `${p.h1Count} H1 tag(s)` }), why: "A clear main heading tells readers and Google what the page is about.",
    steps: ["Add a main heading (H1) that names the topic."], platform: {}, goal: "Give this page a clear main heading (H1) that states its topic, keeping the design." },
  { id: "h1title", cat: "seo", group: "On-page", name: "H1 matches the title's topic", weight: 2, tag: "INFERRED",
    test: (p) => { const h1 = p.headings.find((h) => h.level === 1)?.text; if (!h1 || !p.title) return { ratio: null, detail: "no H1 or title" };
      const o = overlap(h1, p.title); return { ratio: o >= 0.3 ? 1 : o / 0.3, detail: `${Math.round(o * 100)}% word overlap` }; },
    why: "When the H1 and title agree, the page's topic is unambiguous.", steps: ["Use the main topic words in both the H1 and the title."], platform: {},
    goal: "Align this page's H1 and title around the same main topic, keeping the brand voice." },
  { id: "headings", cat: "seo", group: "On-page", name: "Heading levels in order (accessibility)", weight: 0, tag: "OBSERVED",
    test: (p) => { const k = skips(p.headings.map((h) => h.level)); return { ratio: k ? 0 : 1, detail: k ? `${k} skipped level(s)` : "in order" }; },
    why: "Screen readers use headings as an outline. Google says their order doesn't matter for Search, so it isn't scored.", steps: ["Go H1 → H2 → H3 without skipping; use CSS for size."], platform: {},
    goal: "Fix skipped heading levels on this page so they form a proper outline, keeping the design." },
  { id: "emptyh", cat: "seo", group: "On-page", name: "No empty headings", weight: 1, tag: "OBSERVED",
    test: (p) => ({ ratio: yes(!p.emptyHeadings), detail: `${p.emptyHeadings} empty heading(s)` }), why: "Empty headings confuse screen readers and outlines.",
    steps: ["Remove empty heading tags or give them text."], platform: {}, goal: "Remove or fill empty heading tags on this page." },
  { id: "url", cat: "seo", group: "On-page", name: "Clean URL", weight: 2, tag: "OBSERVED",
    test: (p) => { const bad = [p.path.length > 90 && "long", /[A-Z]/.test(p.path) && "uppercase", /_/.test(p.path) && "underscores", p.search && "query string"].filter(Boolean);
      return { ratio: bad.length ? Math.max(0, 1 - bad.length * 0.35) : 1, detail: bad.length ? bad.join(", ") : "short, lowercase, hyphenated" }; },
    why: "Short readable URLs are easier to share and understand.", steps: ["Use short, lowercase, hyphenated URLs; 301 old URLs when you change them."], platform: {},
    goal: "Suggest a cleaner URL for this page and the 301 redirect needed. Don't change URLs without my OK." },
  { id: "lang", cat: "seo", group: "On-page", name: "Language declared", weight: 2, tag: "OBSERVED",
    test: (p) => ({ ratio: yes(p.lang), detail: p.lang || "missing" }), why: "Helps search engines and screen readers pick the right language.",
    steps: ["Add `lang=\"en\"` (or your language) to the html tag."], platform: {}, goal: "Add the html lang attribute to the site template." },
  { id: "basics", cat: "seo", group: "On-page", name: "Doctype, charset, favicon", weight: 1, tag: "OBSERVED",
    test: (p) => ({ ratio: (yes(p.doctype) + yes(p.charset) + yes(p.favicon)) / 3, detail: `doctype ${p.doctype ? "✓" : "✗"}, charset ${p.charset ? "✓" : "✗"}, favicon ${p.favicon ? "✓" : "✗"}` }),
    why: "Small basics; the favicon also shows in Google's mobile results.", steps: ["Add <!doctype html>, <meta charset=\"utf-8\"> and a favicon link."], platform: {},
    goal: "Add any missing doctype, charset meta or favicon to the site template." },
  { id: "og", cat: "seo", group: "On-page", name: "Social share tags", weight: 3, tag: "OBSERVED",
    test: (p) => { const k = ["title", "description", "image"].filter((x) => p.og[x]).length; return { ratio: k / 3, detail: `og:title ${p.og.title ? "✓" : "✗"}, og:description ${p.og.description ? "✓" : "✗"}, og:image ${p.og.image ? "✓" : "✗"}` }; },
    why: "Controls the preview when the page is shared, and helps Google choose the thumbnail in Search and Discover.", steps: ["Add og:title, og:description and og:image (1200×630)."],
    platform: { "Next.js": ["Page-level `openGraph` replaces the layout's: spread shared defaults (with images) into each page."] },
    goal: "Add complete Open Graph tags (title, description, 1200×630 image) to this page and its template." },
  { id: "twitter", cat: "seo", group: "On-page", name: "Twitter/X card", weight: 1, tag: "OBSERVED",
    test: (p) => ({ ratio: yes(p.twitterCard), detail: p.twitterCard || "missing" }), why: "Gives X/Twitter a large image preview.",
    steps: ["Add `<meta name=\"twitter:card\" content=\"summary_large_image\">`."], platform: {}, goal: "Add a twitter:card meta tag to the site template." },
  { id: "words", cat: "seo", group: "On-page", name: "Amount of text (not scored)", weight: 0, tag: "INFERRED",
    test: (p) => ({ ratio: Math.min(1, p.wordCount / 250), detail: `${p.wordCount} words` }), why: "Google has no word-count target. A short page is fine when it answers everything a visitor came for.",
    steps: ["Add specifics (process, price factors, proof) only where a visitor would still have questions."], platform: {},
    goal: "Suggest additions that make this page more useful. Mark facts I must confirm as [CONFIRM]." },
  { id: "textratio", cat: "seo", group: "On-page", name: "Text-to-code ratio", weight: 1, tag: "INFERRED",
    test: (p) => ({ ratio: Math.min(1, p.textRatio / 8), detail: `${p.textRatio}% of the markup (scripts excluded) is visible text` }), why: "Very heavy markup with little text is slow and thin.",
    steps: ["Trim unused markup and inline scripts; add useful text."], platform: {}, goal: "Find what bloats this page's HTML (inline scripts, unused markup) and suggest trims." },

  // ===================================================================== SEO: links & images
  { id: "internal", cat: "seo", group: "Links & images", name: "Links to other pages (3+)", weight: 3, tag: "OBSERVED",
    test: (p) => ({ ratio: Math.min(1, p.internalLinks / 3), detail: `${p.internalLinks} internal link(s)` }), why: "Internal links help crawlers and readers reach related pages.",
    steps: ["Link to related services, the contact page and supporting articles with descriptive anchors."], platform: {},
    goal: "Suggest 3–5 internal links from this page to related pages, with descriptive anchor text." },
  { id: "anchors", cat: "seo", group: "Links & images", name: "Descriptive link text", weight: 2, tag: "OBSERVED",
    test: (p) => { const bad = p.genericAnchors + p.emptyAnchors; const tot = p.internalLinks + p.externalLinks; return { ratio: tot ? Math.max(0, 1 - bad / Math.max(5, tot) * 3) : null, detail: `${p.genericAnchors} generic ("click here"), ${p.emptyAnchors} empty` }; },
    why: "Link text tells search engines and screen readers where a link goes.", steps: ["Replace 'click here' and empty links with words describing the destination."], platform: {},
    goal: "Rewrite generic or empty link text on this page to describe each destination." },
  { id: "nofollowint", cat: "seo", group: "Links & images", name: "No nofollow on internal links", weight: 1, tag: "OBSERVED",
    test: (p) => ({ ratio: yes(!p.nofollowInternal), detail: `${p.nofollowInternal} nofollow internal link(s)` }), why: "Nofollow on your own links wastes internal link value.",
    steps: ["Remove rel=nofollow from links to your own pages."], platform: {}, goal: "Remove rel=nofollow from internal links on this page." },
  { id: "alt", cat: "seo", group: "Links & images", name: "Images have alt text", weight: 3, tag: "OBSERVED",
    test: (p) => { const r = share(p.images, (i) => i.alt !== null); return { ratio: r ?? 1, detail: `${p.images.filter((i) => i.alt !== null).length}/${p.images.length} images` }; },
    why: "Alt text describes images for screen readers and image search.", steps: ["Describe meaningful images in a few words; use alt=\"\" for decorative ones."],
    platform: { WordPress: ["Media Library → image → Alternative Text."] }, goal: "Add accurate alt text to this page's images; don't invent details." },
  { id: "imgsize", cat: "seo", group: "Links & images", name: "Images have width and height", weight: 2, tag: "OBSERVED",
    test: (p) => { const r = share(p.images, (i) => i.sized); return { ratio: r ?? 1, detail: `${p.images.filter((i) => i.sized).length}/${p.images.length} sized` }; },
    why: "Set dimensions stop the layout jumping while images load (CLS).", steps: ["Add width and height (or CSS aspect-ratio) to every image."], platform: { "Next.js": ["Use next/image with width and height."] },
    goal: "Give every image on this page width/height (or aspect-ratio) to prevent layout shift." },
  { id: "imgformat", cat: "seo", group: "Links & images", name: "Modern image formats", weight: 2, tag: "OBSERVED",
    test: (p) => { const r = share(p.images, (i) => i.modern); return { ratio: r ?? 1, detail: `${p.images.filter((i) => i.modern).length}/${p.images.length} WebP/AVIF/SVG` }; },
    why: "WebP and AVIF are much smaller than JPG/PNG at the same quality.", steps: ["Serve WebP or AVIF (most CDNs and image plugins do it automatically)."],
    platform: { WordPress: ["An image optimization plugin can convert to WebP."], "Next.js": ["next/image serves WebP/AVIF automatically."] },
    goal: "Convert this page's JPG/PNG images to WebP/AVIF without visible quality loss." },
  { id: "imgresp", cat: "seo", group: "Links & images", name: "Responsive images (srcset)", weight: 1, tag: "OBSERVED",
    test: (p) => { const big = p.images.filter((i) => !/\.svg/i.test(i.src)); const r = share(big, (i) => i.srcset || i.modern); return { ratio: r ?? 1, detail: `${big.filter((i) => i.srcset).length}/${big.length} with srcset` }; },
    why: "Phones shouldn't download desktop-sized images.", steps: ["Use srcset/sizes or <picture> so each device gets a fitting size."], platform: {},
    goal: "Add srcset/sizes to this page's large images." },

  // ===================================================================== SEO: speed
  { id: "speed", cat: "seo", group: "Speed", name: "Largest paint (LCP) in this visit", weight: 5, tag: "OBSERVED",
    test: (p) => ({ ratio: p.lcpMs == null ? null : n(p.lcpMs, 2500, 4500), detail: p.lcpMs == null ? "no LCP entry (reload the page, then scan)" : `${(p.lcpMs / 1000).toFixed(1)}s on your device (good ≤ 2.5s)` }),
    why: "LCP is a Core Web Vital; slow pages rank and convert worse.", steps: ["Compress and resize the largest image, preload it, defer non-critical scripts."],
    platform: { WordPress: ["A caching and image-optimization plugin; remove unused plugins."] }, goal: "Improve this page's LCP without changing its design. Measure before and after." },
  { id: "cls", cat: "seo", group: "Speed", name: "Layout shift (CLS) in this visit", weight: 3, tag: "OBSERVED",
    test: (p) => ({ ratio: n(p.cls, 0.1, 0.25), detail: `CLS ${p.cls.toFixed(2)} (good ≤ 0.10)` }), why: "Jumping layouts frustrate users; CLS is a Core Web Vital.",
    steps: ["Set image dimensions, reserve space for embeds and banners, avoid inserting content above existing content."], platform: {},
    goal: "Find and fix what causes layout shift on this page." },
  { id: "ttfb", cat: "seo", group: "Speed", name: "Server response (TTFB)", weight: 2, tag: "OBSERVED",
    test: (p) => ({ ratio: p.ttfbMs == null ? null : n(p.ttfbMs, 800, 1800), detail: p.ttfbMs == null ? "not available" : `${p.ttfbMs} ms (good ≤ 800)` }),
    why: "A slow server delays everything else.", steps: ["Use page caching or a CDN; check slow plugins or database queries."], platform: {},
    goal: "Reduce this page's server response time (caching/CDN)." },
  { id: "lcplazy", cat: "seo", group: "Speed", name: "Main image isn't lazy-loaded", weight: 2, tag: "OBSERVED",
    test: (p) => ({ ratio: p.lcpTag === "img" ? yes(!p.lcpLazy) : null, detail: p.lcpTag === "img" ? (p.lcpLazy ? "largest image has loading=lazy" : "loads eagerly") : `largest element is ${p.lcpTag || "unknown"}` }),
    why: "Lazy-loading the hero image delays the largest paint.", steps: ["Remove loading=lazy from the hero image and add fetchpriority=\"high\"."], platform: { "Next.js": ["Use the `priority` prop on the hero next/image."] },
    goal: "Make this page's hero image load eagerly with high priority." },
  { id: "blocking", cat: "seo", group: "Speed", name: "Few render-blocking scripts", weight: 2, tag: "OBSERVED",
    test: (p) => ({ ratio: p.blockingScripts <= 2 ? 1 : Math.max(0, 1 - (p.blockingScripts - 2) / 8), detail: `${p.blockingScripts} blocking script(s) in <head>` }),
    why: "Blocking scripts delay first paint.", steps: ["Add defer or async to scripts in <head>."], platform: {}, goal: "Add defer/async to non-critical head scripts without breaking anything." },
  { id: "weight", cat: "seo", group: "Speed", name: "Page weight and requests", weight: 2, tag: "OBSERVED",
    test: (p) => ({ ratio: (n(p.requests, 80, 200) ?? 1) * 0.5 + (n(p.domNodes, 1500, 4000) ?? 1) * 0.5, detail: `${p.requests} requests, ${p.domNodes} DOM nodes, ${p.thirdParty.length} third-party hosts` }),
    why: "Fewer requests and a smaller DOM load faster, especially on phones.", steps: ["Remove unused scripts and widgets; trim deeply nested markup."], platform: {},
    goal: "List the heaviest scripts and widgets on this page and suggest which to remove or defer." },
  { id: "compression", cat: "seo", group: "Speed", name: "Text compression and caching", weight: 1, tag: "OBSERVED",
    test: (p, s) => ({ ratio: s.compressed ? 1 : null, detail: `compression ${s.compressed ? "on" : "not visible to the browser"}; cache-control ${s.cacheControl || "not set"}` }),
    why: "Compressed, cacheable pages load faster on repeat visits.", steps: ["Turn on gzip or Brotli and set Cache-Control headers (most hosts and CDNs have a switch)."], platform: {},
    goal: "Turn on compression and sensible Cache-Control headers for this site." },
  { id: "zoom", cat: "seo", group: "Speed", name: "Mobile viewport allows zoom", weight: 2, tag: "OBSERVED",
    test: (p) => ({ ratio: p.viewport ? yes(!p.viewportBlocksZoom) : 0, detail: p.viewport ? (p.viewportBlocksZoom ? "zoom blocked" : "responsive, zoom allowed") : "no viewport meta" }),
    why: "Google indexes the mobile version; blocking zoom hurts accessibility.", steps: ["Use `<meta name=viewport content=\"width=device-width, initial-scale=1\">` without maximum-scale or user-scalable=no."], platform: {},
    goal: "Fix the viewport meta tag so the page is responsive and zoomable." },

  // ===================================================================== SEO: structured data
  { id: "jsonld", cat: "seo", group: "Structured data", name: "Structured data is valid JSON", weight: 3, tag: "OBSERVED",
    test: (p) => ({ ratio: yes(!p.jsonldErrors.length), detail: p.jsonldErrors.length ? p.jsonldErrors[0] : `${p.jsonld.length} item(s)` }), why: "Broken JSON-LD is ignored.",
    steps: ["Fix the JSON syntax; validate in Google's Rich Results Test."], platform: {}, goal: "Fix the invalid JSON-LD on this page and validate it." },
  { id: "schemaany", cat: "seo", group: "Structured data", name: "Page has structured data", weight: 3, tag: "OBSERVED",
    test: (p) => ({ ratio: yes(p.jsonld.length || p.microdata.length), detail: p.jsonld.length ? [...new Set(p.jsonld.flatMap(types))].slice(0, 6).join(", ") : p.microdata.length ? "microdata only" : "none" }),
    why: "Structured data helps search engines read the page's facts. Google says it isn't required for AI features.", steps: ["Add JSON-LD for the page type: WebPage, Service, Article, Product, BreadcrumbList."], platform: {},
    goal: "Add JSON-LD matching this page's type, using only facts on the page." },
  { id: "breadcrumb", cat: "seo", group: "Structured data", name: "Breadcrumb schema (inner pages)", weight: 1, tag: "OBSERVED",
    test: (p) => ({ ratio: isHome(p) ? null : yes(ofType(p, /BreadcrumbList/)), detail: isHome(p) ? "homepage" : ofType(p, /BreadcrumbList/) ? "present" : "missing" }),
    why: "Breadcrumbs show the page's place in the site in Google results.", steps: ["Add BreadcrumbList JSON-LD matching the visible path."], platform: {},
    goal: "Add BreadcrumbList JSON-LD to this page and its template." },
  { id: "website", cat: "seo", group: "Structured data", name: "WebSite schema on homepage", weight: 1, tag: "OBSERVED",
    test: (p) => ({ ratio: isHome(p) ? yes(ofType(p, /^WebSite$/)) : null, detail: isHome(p) ? (ofType(p, /^WebSite$/) ? "present" : "missing") : "not the homepage" }),
    why: "Helps Google show the right site name.", steps: ["Add WebSite JSON-LD with name and url on the homepage."], platform: {}, goal: "Add WebSite JSON-LD (name, url) to the homepage." },
  { id: "article", cat: "seo", group: "Structured data", name: "Article schema is complete", weight: 2, tag: "OBSERVED",
    test: (p) => { const a = ofType(p, /Article|BlogPosting|NewsArticle/); if (!a) return { ratio: null, detail: "not an article" };
      const miss = ["headline", "author", "datePublished", "image"].filter((k) => !a[k]); return { ratio: 1 - miss.length / 4, detail: miss.length ? `missing ${miss.join(", ")}` : "complete" }; },
    why: "Complete Article markup is eligible for richer results.", steps: ["Add headline, author, datePublished, dateModified and image."], platform: {},
    goal: "Complete this page's Article JSON-LD (headline, author, dates, image) from facts on the page." },
  { id: "selfreview", cat: "seo", group: "Structured data", name: "No self-serving review stars", weight: 1, tag: "OBSERVED",
    test: (p) => { const e = entityOf(p); const bad = e && (e.aggregateRating || e.review); return { ratio: e ? yes(!bad) : null, detail: bad ? "business rates itself in schema" : e ? "none" : "no business schema" }; },
    why: "Google ignores, and may penalise, review stars a business adds about itself.", steps: ["Remove aggregateRating/review from your own Organization/LocalBusiness schema."], platform: {},
    goal: "Remove self-serving aggregateRating/review from the business schema." },

  // ===================================================================== AEO
  { id: "snippet", cat: "aeo", group: "Eligibility", name: "Eligible for snippets", weight: 14, tag: "OBSERVED",
    // Only the page-wide meta tag or X-Robots-Tag header blocks snippets. data-nosnippet hides just that element's
    // text, so it's mentioned, not marked down.
    test: (p, s = {}) => { const bad = isNosnippet(p.robotsMeta + "," + (s.xRobotsTag || "")); return { ratio: bad ? 0 : 1, detail: bad ? "nosnippet/max-snippet:0 set" : p.nosnippetEls ? `no snippet blockers (${p.nosnippetEls} data-nosnippet element(s) keep only their own text out of snippets)` : "no snippet blockers" }; },
    why: "Google says a page must be snippet-eligible to appear in AI Overviews and AI Mode.", steps: ["Remove nosnippet / max-snippet:0 unless intentional."], platform: {},
    goal: "Remove snippet blockers (nosnippet, max-snippet:0) from this page unless they're intentional; ask me first." },
  { id: "imagepreview", cat: "aeo", group: "Eligibility", name: "Large image previews allowed", weight: 3, tag: "OBSERVED",
    test: (p) => ({ ratio: /max-image-preview\s*:\s*(none|standard)/.test(p.robotsMeta) ? 0 : 1, detail: /max-image-preview/.test(p.robotsMeta) ? p.robotsMeta.match(/max-image-preview\s*:\s*\w+/)[0] : "default (large allowed)" }),
    why: "Big images make results, Discover and AI answers more visible.", steps: ["Use `max-image-preview:large` or leave it unset."], platform: {}, goal: "Allow large image previews in the robots meta tag." },
  { id: "answer", cat: "aeo", group: "Answers", name: "Direct answer near the top", weight: 4, tag: "INFERRED",
    test: (p) => ({ ratio: p.firstParaWords >= 25 && p.firstParaWords <= 90 ? 1 : p.firstParaWords ? 0.4 : 0, detail: `opening paragraph ${p.firstParaWords} words (aim for 25–90)` }),
    why: "A plain 1–3 sentence answer up top helps readers. Our readability check: Google says AI features need no special format.",
    steps: ["Open with what this page answers in 1–3 plain sentences, then the detail."], platform: {},
    goal: "Draft a 40–60 word opening paragraph that directly answers this page's main question, using only facts on the site." },
  { id: "definition", cat: "aeo", group: "Answers", name: "Says what it is ('X is…')", weight: 2, tag: "INFERRED",
    test: (p) => ({ ratio: yes(p.definition), detail: p.definition ? "definition sentence found" : "no 'X is a…' sentence in the opener" }),
    why: "A clear definition tells a stranger at once who you are and what you do. Our readability check, not a Google rule.", steps: ["Start with a sentence like 'Acme Roofing is a York, PA roofer that…'."], platform: {},
    goal: "Write a one-sentence definition ('<Name> is a … that …') for the top of this page from facts on the site." },
  { id: "questions", cat: "aeo", group: "Answers", name: "Question-style headings", weight: 4, tag: "INFERRED",
    test: (p) => ({ ratio: Math.min(1, p.questionHeadings.length / 2), detail: p.questionHeadings.length ? p.questionHeadings.slice(0, 3).join(" | ") : "none" }),
    why: "Headings that say what people ask make answers easy to find. Our readability check, not a Google rule.", steps: ["Use real customer questions as H2/H3s (Search Console queries, calls, reviews)."], platform: {},
    goal: "Propose 3–5 question-style H2s for this page from real customer questions. Don't invent facts in the answers." },
  { id: "faq", cat: "aeo", group: "Answers", name: "Answers customer questions (FAQ)", weight: 6, tag: "OBSERVED",
    test: (p) => { const f = p.faq; if (!f.total) return { ratio: p.questionHeadings.length >= 3 ? 1 : 0, detail: p.questionHeadings.length ? `${p.questionHeadings.length} question heading(s)` : "no questions answered on this page" };
      return { ratio: f.missing ? 0.5 : 1, detail: f.missing ? `${f.missing} of ${f.total} schema question(s) not on the page` : `${f.total} FAQ question(s) match` }; },
    why: "Answering real questions helps people decide. FAQ schema is optional: Google stopped showing FAQ results in May 2026.", steps: ["Add an FAQ section with real questions. If you use FAQPage schema, it must match the page word for word."], platform: {},
    goal: "Add an FAQ section that answers real customer questions, using only facts I confirm." },
  { id: "passages", cat: "aeo", group: "Readability", name: "Quotable paragraphs (40–160 words)", weight: 3, tag: "INFERRED",
    test: (p) => ({ ratio: p.paraCount ? Math.min(1, p.paraQuotable / 3) : 0, detail: `${p.paraQuotable} of ${p.paraCount} paragraphs (aim for 3+)` }),
    why: "Self-contained paragraphs of moderate length are easiest to lift into an answer.", steps: ["Make key paragraphs stand alone: name the subject, give the fact, keep it under ~160 words."], platform: {},
    goal: "Rewrite the key paragraphs on this page so each stands alone (names its subject, states the fact). Keep the facts." },
  { id: "longparas", cat: "aeo", group: "Readability", name: "No walls of text", weight: 2, tag: "INFERRED",
    test: (p) => ({ ratio: yes(!p.paraLong), detail: `${p.paraLong} paragraph(s) over 150 words, average ${p.paraAvg}` }), why: "Long paragraphs are hard to scan and quote.",
    steps: ["Split paragraphs over ~150 words; use lists for steps and options."], platform: {}, goal: "Split this page's long paragraphs into shorter ones or lists without changing meaning." },
  { id: "structure", cat: "aeo", group: "Readability", name: "Scannable sections (2+ H2s)", weight: 3, tag: "INFERRED",
    test: (p) => ({ ratio: Math.min(1, p.h2Count / 2), detail: `${p.h2Count} H2(s)` }), why: "Sections make passages easy to extract.",
    steps: ["Break long text into H2 sections."], platform: {}, goal: "Restructure this page into clear H2 sections, without changing the facts." },
  { id: "lists", cat: "aeo", group: "Readability", name: "Lists or tables", weight: 2, tag: "INFERRED",
    test: (p) => ({ ratio: yes(p.lists + p.tables), detail: `${p.lists} list(s), ${p.tables} table(s)` }), why: "Steps, options and comparisons are easier to follow in a list or table.",
    steps: ["Use a numbered list for steps and a table for comparisons or prices."], platform: {}, goal: "Turn steps or comparisons on this page into a list or table." },
  { id: "reading", cat: "aeo", group: "Readability", name: "Plain-language reading level", weight: 2, tag: "INFERRED",
    test: (p) => ({ ratio: p.readingEase == null ? null : p.readingEase >= 50 ? 1 : Math.max(0, p.readingEase / 50), detail: p.readingEase == null ? "too little text" : `reading ease ${p.readingEase} (50+ is plain English)` }),
    why: "Plain language is easier for people and is quoted more cleanly.", steps: ["Shorter sentences, everyday words, one idea per sentence."], platform: {},
    goal: "Simplify this page's wording to plain English (shorter sentences) without losing facts." },
  { id: "freshness", cat: "aeo", group: "Trust", name: "Updated in the last 12 months", weight: 5, tag: "OBSERVED",
    test: (p) => ({ ratio: p.ageDays == null ? null : n(p.ageDays, 365, 900), detail: p.ageDays == null ? "no date found" : `last dated ${p.ageDays} days ago` }),
    why: "Fresh, dated content is preferred for time-sensitive answers.", steps: ["Fix facts that are out of date. Change the visible date and dateModified only when the content really changed: Google treats fresh dates on unchanged pages as a warning sign."], platform: {},
    goal: "Review this page for outdated facts and update them. Change the visible date and dateModified only if the content really changed." },

  // ===================================================================== GEO
  { id: "aibots", cat: "geo", group: "Access", name: "AI search crawlers allowed", weight: 14, tag: "OBSERVED",
    test: (p, s) => { if (robotsUnknown(s)) return unknownRobots; const bots = ["OAI-SearchBot", "PerplexityBot", "Claude-SearchBot", "Googlebot", "Bingbot"]; const ok = bots.filter((b) => s.bots[b]);
      return { ratio: ok.length / bots.length, detail: `blocked: ${bots.filter((b) => !s.bots[b]).join(", ") || "none"}` }; },
    why: "ChatGPT, Perplexity and Claude search can only cite pages their crawlers can fetch.",
    steps: ["In robots.txt allow OAI-SearchBot, PerplexityBot and Claude-SearchBot (training bots are your call).", "Check Cloudflare/CDN 'block AI bots' settings too."], platform: {},
    goal: "Update robots.txt to allow OAI-SearchBot, PerplexityBot and Claude-SearchBot (keep my choice for training bots). Check CDN bot settings." },
  { id: "userbots", cat: "geo", group: "Access", name: "AI 'fetch for user' agents allowed", weight: 4, tag: "OBSERVED",
    test: (p, s) => { if (robotsUnknown(s)) return unknownRobots; const bots = ["ChatGPT-User", "Claude-User", "Perplexity-User"];
      // OpenAI and Perplexity say theirs may ignore robots.txt, so only Anthropic's is really kept out by it.
      return { ratio: yes(s.bots["Claude-User"]), detail: `disallowed in robots.txt: ${bots.filter((b) => !s.bots[b]).join(", ") || "none"} (only Claude-User always obeys it)` }; },
    why: "These fetch your page when someone asks an assistant about it directly.", steps: ["Don't disallow Claude-User in robots.txt. ChatGPT-User and Perplexity-User may fetch pages whatever robots.txt says."], platform: {},
    goal: "Make sure robots.txt doesn't block ChatGPT-User, Claude-User or Perplexity-User." },
  { id: "bing", cat: "geo", group: "Access", name: "Bing can crawl (ChatGPT/Copilot)", weight: 5, tag: "OBSERVED",
    test: (p, s) => (robotsUnknown(s) ? unknownRobots : { ratio: yes(s.bots.Bingbot), detail: s.bots.Bingbot ? "Bingbot allowed" : "Bingbot blocked" }), why: "ChatGPT search and Copilot use Bing's index.",
    steps: ["Allow Bingbot; add the site in Bing Webmaster Tools (import from Search Console)."], platform: {}, goal: "Allow Bingbot and walk me through adding the site to Bing Webmaster Tools." },
  { id: "entity", cat: "geo", group: "Entity", name: "Business/organization schema", weight: 10, tag: "OBSERVED",
    test: (p) => { const e = entityOf(p); return { ratio: e ? (nameShown(p, e.name) ? 1 : 0.6) : 0, detail: e ? `${types(e).join("/")}: ${e.name || "no name"}${nameShown(p, e.name) ? "" : " (name not in page text)"}` : "none on this page" }; },
    why: "It helps search engines read your business facts the same way everywhere. Google says it isn't required for AI features.", steps: ["Add Organization or LocalBusiness JSON-LD; say the business name in visible text."],
    platform: { WordPress: ["Yoast or Rank Math → Site representation / Local SEO."] },
    goal: "Add Organization/LocalBusiness JSON-LD to the site template using facts on the site; list facts I must confirm as [CONFIRM]." },
  { id: "entityfields", cat: "geo", group: "Entity", name: "Entity details complete", weight: 6, tag: "OBSERVED",
    test: (p) => { const e = entityOf(p); if (!e) return { ratio: null, detail: "no entity schema" }; const want = ["name", "url", "logo", "description", "telephone"].concat(isLocal(p) ? ["address"] : []);
      const miss = want.filter((k) => !e[k] && !(k === "address" && e.areaServed)); return { ratio: 1 - miss.length / want.length, detail: miss.length ? `missing ${miss.join(", ")}` : "name, url, logo, description, phone" + (isLocal(p) ? ", address/area" : "") }; },
    why: "Complete facts help search engines match your site to your business profile.", steps: ["Fill name, url, logo, description, telephone (and address or areaServed for local businesses)."], platform: {},
    goal: "Complete the business schema (logo, description, telephone, address/areaServed). Ask me for any fact you don't have." },
  { id: "sameas", cat: "geo", group: "Entity", name: "sameAs profiles (3+)", weight: 6, tag: "OBSERVED",
    test: (p) => { const e = entityOf(p); const k = [].concat(e?.sameAs || []).length; return { ratio: e ? Math.min(1, k / 3) : null, detail: e ? `${k} profile link(s)` : "no entity schema" }; },
    why: "Links to your real profiles help AI systems confirm it's the same business everywhere.", steps: ["Add your real Google Business Profile, Apple Maps, Facebook, LinkedIn and Yelp URLs to sameAs."], platform: {},
    goal: "Add a sameAs list to the business schema. Ask me for each real profile URL; never guess one." },
  { id: "authority", cat: "geo", group: "Entity", name: "Knowledge-graph profiles", weight: 3, tag: "INFERRED",
    test: (p) => { const e = entityOf(p); const hits = [...new Set([].concat(e?.sameAs || [], e?.hasMap || []).filter((u) => KG.test(String(u))).map(hostOf))];
      return { ratio: e ? yes(hits.length) : null, detail: e ? (hits.length ? `linked: ${hits.join(", ")}` : "none of Google/Apple Maps, LinkedIn, Wikidata, Yelp, BBB") : "no entity schema" }; },
    why: "AI systems lean on well-known profile sources to confirm an entity.", steps: ["Link your Google Business Profile, Apple Maps and LinkedIn (Wikidata only if you genuinely qualify)."], platform: {},
    goal: "Add links to my Google Business Profile, Apple Maps and LinkedIn in sameAs (I'll provide the URLs)." },
  { id: "where", cat: "geo", group: "Entity", name: "Location / service area", weight: 5, tag: "OBSERVED",
    test: (p) => { const e = entityOf(p); if (!e || !isLocal(p)) return { ratio: null, detail: "not a local business entity" };
      return { ratio: yes(e.address || e.areaServed), detail: e.address ? "address set" : e.areaServed ? "areaServed set" : "no address or areaServed" }; },
    why: "Local answers need to know where you work.", steps: ["Add address (or areaServed for service-area businesses); say where you work in the text."], platform: {},
    goal: "Add address or areaServed to the LocalBusiness schema and mention the service area in the text, using facts I confirm." },
  { id: "contact", cat: "geo", group: "Trust", name: "Contact details findable", weight: 5, tag: "OBSERVED",
    test: (p) => ({ ratio: yes(p.hasTel || p.hasMail || p.phoneInText || entityOf(p)?.telephone), detail: `tel link ${p.hasTel ? "✓" : "✗"}, email link ${p.hasMail ? "✓" : "✗"}, phone in text ${p.phoneInText ? "✓" : "✗"}` }),
    why: "A real, consistent phone or email is a trust signal.", steps: ["Show a clickable phone (tel:) or email (mailto:) and put the same in schema."], platform: {},
    goal: "Add a clickable phone or email link and matching schema telephone/email (ask me for the real values)." },
  { id: "aboutcontact", cat: "geo", group: "Trust", name: "Links to About and Contact", weight: 4, tag: "OBSERVED",
    test: (p) => ({ ratio: (yes(p.aboutLink) + yes(p.contactLink)) / 2, detail: `About ${p.aboutLink ? "✓" : "✗"}, Contact ${p.contactLink ? "✓" : "✗"}` }),
    why: "Who's behind a site is a core trust signal for people and AI.", steps: ["Link About (who, credentials, history) and Contact pages from every page (nav or footer)."], platform: {},
    goal: "Make sure every page links to About and Contact pages (create them if missing, with facts I confirm)." },
  { id: "eeat", cat: "geo", group: "Trust", name: "Author / date signals", weight: 5, tag: "INFERRED",
    test: (p) => { const has = !!p.authorMeta || p.bylineEl || p.timeEls > 0 || p.jsonld.some((o) => o.author || o.dateModified || types(o).includes("Person")); return { ratio: yes(has), detail: has ? "author or date present" : "no author or date" }; },
    why: "Who wrote it and when helps readers and AI judge credibility.", steps: ["Show author (with a short bio link) and an updated date on articles and guides."], platform: {},
    goal: "Add author and updated-date info (visible and in schema) to this page if it's an article or guide." },
  { id: "sources", cat: "geo", group: "Citations", name: "Cites outside sources", weight: 5, tag: "INFERRED",
    test: (p) => ({ ratio: Math.min(1, p.extDomains.length / 2), detail: `${p.extDomains.length} outside domain(s) linked` }), why: "Sourced claims are more trustworthy and more citable.",
    steps: ["Link statistics and claims to their original sources."], platform: {}, goal: "Find claims on this page that need a source and suggest real sources; flag any number that can't be verified." },
  { id: "authoritylinks", cat: "geo", group: "Citations", name: "Links to authoritative sources", weight: 3, tag: "INFERRED",
    test: (p) => ({ ratio: Math.min(1, p.authorityLinks), detail: `${p.authorityLinks} .gov/.edu/.org/Wikipedia link(s)` }), why: "Citing authorities makes claims easier to verify.",
    steps: ["Where you cite facts, prefer official or academic sources."], platform: {}, goal: "Suggest authoritative sources (.gov, .edu, standards bodies) for this page's key facts." },
  { id: "stats", cat: "geo", group: "Citations", name: "Specific facts and numbers", weight: 5, tag: "INFERRED",
    test: (p) => ({ ratio: Math.min(1, p.statCount / 3), detail: `${p.statCount} figure(s) (prices, %, years, counts)` }),
    why: "Specific, checkable facts get cited more than general claims (GEO research).", steps: ["Add real figures you can back up: years in business, jobs completed, price ranges, warranty terms."], platform: {},
    goal: "Suggest where real, verifiable figures would strengthen this page. List each as [CONFIRM: …]; never invent numbers." },
  { id: "proof", cat: "geo", group: "Citations", name: "Reviews or testimonials mentioned", weight: 3, tag: "INFERRED",
    test: (p) => ({ ratio: yes(p.reviewsMention), detail: p.reviewsMention ? "reviews/testimonials on the page" : "none found" }), why: "Third-party proof is a strong trust signal.",
    steps: ["Show real reviews (with permission) or link to your Google reviews."], platform: {}, goal: "Add real customer reviews or a link to our Google reviews (I'll provide them; don't write any)." },
  { id: "llms", cat: "geo", group: "Access", name: "llms.txt (optional)", weight: 0, tag: "OBSERVED",
    test: (p, s) => ({ ratio: null, detail: s.llmsTxt ? `present (${s.llmsBytes} bytes)` : "not present. Optional; Google Search doesn't use it" }),
    why: "A map of key pages for AI agents. Optional and unproven.", steps: ["Optional: publish /llms.txt listing your key pages."], platform: {}, goal: "Optionally create an llms.txt listing this site's key pages." },
];

export const CATS = { seo: "SEO", aeo: "AEO", geo: "GEO" };
export const WEIGHTS = { seo: 0.6, aeo: 0.2, geo: 0.2 };
export const grade = (v) => (v == null ? "?" : v >= 90 ? "A" : v >= 80 ? "B" : v >= 70 ? "C" : v >= 60 ? "D" : "F");

export function score(page, site) {
  const results = CHECKS.map((c) => {
    let r;
    try { r = c.test(page, site); } catch (e) { r = { ratio: null, detail: "check failed: " + e.message }; }
    const ratio = r.ratio == null || c.weight === 0 ? null : Math.max(0, Math.min(1, r.ratio));
    return { id: c.id, cat: c.cat, group: c.group, name: c.name, weight: c.weight, tag: ratio == null ? "UNKNOWN" : c.tag, ratio, detail: r.detail };
  });
  const catScore = (cat) => { const s = results.filter((x) => x.cat === cat && x.ratio != null); const w = s.reduce((a, x) => a + x.weight, 0);
    return w ? Math.round((100 * s.reduce((a, x) => a + x.ratio * x.weight, 0)) / w) : null; };
  const scores = { seo: catScore("seo"), aeo: catScore("aeo"), geo: catScore("geo") };
  scores.overall = Math.round(WEIGHTS.seo * scores.seo + WEIGHTS.aeo * scores.aeo + WEIGHTS.geo * scores.geo);
  for (const x of results) {
    if (x.ratio == null) continue;
    const tot = results.filter((y) => y.cat === x.cat && y.ratio != null).reduce((a, y) => a + y.weight, 0);
    x.gain = Math.round(1000 * WEIGHTS[x.cat] * x.weight * (1 - x.ratio) / tot) / 10;
  }
  return { scores, results };
}

export const checkById = Object.fromEntries(CHECKS.map((c) => [c.id, c]));
