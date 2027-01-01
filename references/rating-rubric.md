# Rating rubric v2.3 (scripts/rate_site.py)

Published so every score is explainable and repeatable. Each check earns `ratio × weight` points. A score is points earned ÷ points possible × 100, counted only over checks that could be measured. UNKNOWN checks are left out; they are never scored as a pass or a fail.

**Overall = 60% SEO + 20% AEO + 20% GEO.** Grades: A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, F < 60.

**Fix order:** estimated overall points gained if fixed × impact (High 1.5, Medium 1, Low 0.6), with INFERRED checks discounted 20%. "Potential" = overall + the gains from the top 5 fixes (capped at 100).

## SEO

| Category | Check | Weight | How measured |
|---|---|---|---|
| Crawl & index | Homepage crawlable by Googlebot and Bingbot | 6 | robots.txt, Google longest-match rules |
| | HTTPS | 3 | final URL scheme |
| | One canonical host | 3 | http:// and www/non-www variants must redirect to the canonical https host (variants that don't resolve are skipped) |
| | XML sitemap reachable and clean | 5 | 50% if present, plus 50% if it lists no non-indexable URLs and has no problems |
| | Pages return 200 | 5 | share of crawled URLs |
| | Pages indexable | 6 | no noindex, robots allowed, self or absent canonical, no redirect |
| | Missing pages return a real 404 | 3 | random URL returns 404/410 (a 200 is a soft 404) |
| | Canonical tag on every page | 2 | share |
| | No broken or redirected internal links | 3 | −10% per broken or redirecting target |
| | Server-rendered content | 2 | pages not flagged as JS-only |
| On-page | Titles descriptive and unique | 7 | share with 10+ characters × uniqueness (length over 60 is only noted: Google sets no limit) |
| | Meta descriptions present and unique | 4 | share with 50+ characters that no other page repeats |
| | Clear main heading (H1) | 4 | share with a non-empty H1 |
| | Heading order | 0 | reported for accessibility; Google says order doesn't matter for Search |
| | Image alt attributes | 3 | share of images |
| | Viewport + html lang | 3 | share |
| | Social cards (og:title, og:description, og:image) | 2 | share |
| Content | Short pages (under 250 words) | 0 | listed to look at; Google has no word-count target |
| | Pages that nearly repeat each other | 0 | listed to look at: 70% or more of one page's 3-word phrases are also on another (phrases on every page left out). Usually a town page copied with the name swapped |
| | 2+ internal inlinks | 4 | share, excluding the homepage |
| | HTML response < 1 s | 3 | share |
| Structured data | Organization/LocalBusiness on homepage | 5 | JSON-LD types |
| | Valid JSON-LD | 3 | parse errors |
| | Page-level schema (Breadcrumb, Service, Article…) | 2 | any present |
| Performance | Page speed (homepage weight and blocking files) | 10 | average of 4 equal parts, measured from the homepage HTML (no outside service): HTML size (full at ≤ 100 KB, zero at ≥ 500 KB); render-blocking scripts in `<head>` (`src` and no async/defer/module; zero at 4+); stylesheets (full at ≤ 3, zero at 10+); share of images after the first 3 with `loading="lazy"`. Not Core Web Vitals. |

## AEO (answer engine readiness)

| Check | Weight | How measured |
|---|---|---|
| Snippet eligibility (no noindex/nosnippet/max-snippet:0) | 25 | observed blockers |
| Question-style headings | 5 | pages with at least one question H2/H3 (INFERRED: a readability habit) |
| Direct answer near the top (25–90 word opener) | 5 | opening paragraph length (INFERRED: a readability habit) |
| Answers customer questions (FAQ) | 10 | 1.0 with three or more question headings, or FAQ schema that matches the page; 0.5 when the schema doesn't match |
| Scannable structure (2+ H2 sections) | 5 | share (INFERRED: a readability habit) |
| Content in raw HTML | 10 | not JS-only |

## GEO (generative AI search readiness)

| Check | Weight | How measured |
|---|---|---|
| AI search crawlers allowed in robots.txt (Googlebot, Bingbot, OAI-SearchBot, PerplexityBot, Claude-SearchBot) | 20 | share allowed |
| No CDN/WAF blocking of those user agents | 15 | live homepage fetch per user agent; 401/403/429/503 = blocked (INFERRED: some WAFs verify by IP) |
| No opt-out from AI answers | 10 | 0 when robots.txt says `Content-Signal: ai-input=no` for the whole site; otherwise the share of pages without Bing's `ai-grounding:disallow`. `ai-train=no` (training only) never counts against a site |
| Business name stated in homepage text | 15 | entity name from schema or og:site_name |
| Location/service area in schema | 10 | scored only for local-type entities, or when declared |
| Phone in business schema matches the homepage | 10 | same 10 digits shown on the homepage; scored only when the schema has a telephone |
| Opening hours declared (schema) | 5 | openingHours or openingHoursSpecification; scored only for local-type entities |
| sameAs profiles | 10 | 3 or more = full |
| About and Contact pages | 10 | URL patterns |
| Contact details findable | 5 | tel:/mailto: link on the homepage, or schema telephone/email |
| Outbound source links | 10 | share of pages linking out (INFERRED) |
| Bing access | 5 | Bingbot allowed (ChatGPT search and Copilot use Bing's index) |
| llms.txt | 0 | reported only; Google Search doesn't use it |

## Never scored (UNKNOWN from a public crawl)

Rankings, clicks, impressions, queries, index status, backlinks, brand mentions, AI citations, Google Business Profile, and real-user Core Web Vitals (Search Console's Core Web Vitals report has those).

## Changelog

- **v2.3 (January 2027):** added "No opt-out from AI answers" (Content-Signal `ai-input=no`, Bing's `ai-grounding:disallow`), and a list of pages that nearly repeat each other (not scored). The crawler test uses OpenAI's current user agents. Scores move by a point at most.
- **v2.2 (December 2026, after checking every rule against Google's documentation):** stopped scoring what Google says it doesn't use: title and description length, exactly one H1, heading order, word count and FAQ markup (FAQ results ended in May 2026). Answer-format habits (question headings, short opener, H2 sections) went from half of AEO to a quarter, because Google says AI features need no special format. A robots.txt that answers 429 now counts as blocked, as Google treats it. Scores from v2.1 and v2.2 can't be compared: rescan once to get a new starting point.
- **v2.1:** added two local-business checks to GEO: the business schema's phone matches the homepage (NAP), and opening hours are declared.
- **v2.0:** added canonical host, soft 404, canonical tag, contact details, og:description, start-of-page heading skips, estimated performance, fix kits, and potential score. Rebalanced GEO (Bing 10→5, contact details 5).
- **v1.0:** initial rubric.
