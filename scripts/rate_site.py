#!/usr/bin/env python3
"""Rate any website: Overall, SEO, AEO, and GEO scores out of 100, prioritized fixes, and ready-to-use fix kits.

One command, no credentials needed. Crawls a sample of the site politely, runs this repo's deterministic checks,
and scores them with a published rubric (references/rating-rubric.md). Every point comes from something measured
on the live site (OBSERVED) or a stated heuristic (INFERRED). Things a public crawl cannot see (rankings, traffic,
backlinks, Search Console data) are listed as UNKNOWN, never guessed.

Usage:
  rate_site.py https://example.com
  rate_site.py example.com --max-pages 50 --out ./rating-example

Writes to <out>/: report.html (visual report), scorecard.md (chat-friendly), rating.json (machine-readable).

Adding a check: see CONTRIBUTING.md § "Add a rating check" (code here + rubric row + fixture test).
"""
from __future__ import annotations

import argparse
import html as htmllib
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402

S = Path(__file__).resolve().parent
RUBRIC_VERSION = "2.3"
PHONE_RE = re.compile(r"(?<![\w+])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b")
SEARCH_BOTS = {  # robots token -> user-agent string used for the live CDN/WAF probe
    "Googlebot": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Bingbot": "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "OAI-SearchBot": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
    "PerplexityBot": "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
    "Claude-SearchBot": "Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)",
}
# The CDN/WAF probe. Fake Googlebot and Bingbot requests are blocked on purpose by many CDNs (real ones come from
# Google's and Microsoft's own addresses), so those are shown for information only. A block counts only when a
# normal browser got the homepage and an AI crawler's user-agent got an error.
AI_PROBE = {
    "OAI-SearchBot": SEARCH_BOTS["OAI-SearchBot"], "PerplexityBot": SEARCH_BOTS["PerplexityBot"], "Claude-SearchBot": SEARCH_BOTS["Claude-SearchBot"],
    "GPTBot": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.4; +https://openai.com/gptbot",
    "ClaudeBot": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
}
SPOOF_PROBE = ("Googlebot", "Bingbot")
WAF_CODES = (401, 403, 429, 503)
LEGAL = re.compile(r"\b(llc|l\.l\.c|inc|incorporated|co|company|corp|corporation|ltd|limited|pllc|llp|lp)\b\.?", re.I)


def name_core(s) -> str:
    """A business name for comparing: lowercase, no punctuation, no LLC/Inc/Co. "Summit Ridge Roofing, LLC" -> "summit ridge roofing"."""
    s = re.sub(r"[^a-z0-9& ]+", " ", re.sub(r"['\u2019]", "", str(s or "").lower()))
    return " ".join(LEGAL.sub(" ", s).split())


def locality_of(addr) -> str:
    """Where a schema address says the business is: a PostalAddress, a plain string, or a list of either."""
    a = addr[0] if isinstance(addr, list) and addr else addr
    if isinstance(a, dict):
        return a.get("addressLocality") or a.get("streetAddress") or ""
    return a.strip() if isinstance(a, str) else ""


BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
ENTITY_TYPES = common.LOCAL_TYPES | {"Organization", "Corporation", "Person", "NGO", "EducationalOrganization",
                                     "SoftwareApplication", "OnlineStore", "OnlineBusiness"}
NON_LOCAL = {"Organization", "Corporation", "Person", "NGO", "SoftwareApplication", "OnlineBusiness", "EducationalOrganization"}
CATEGORY_NAMES = {"crawl": "Crawl & index", "onpage": "On-page", "content": "Content", "schema": "Structured data",
                  "performance": "Performance", "aeo": "AEO", "geo": "GEO", "info": "Info"}
SEO_CATS = ["crawl", "onpage", "content", "schema", "performance"]
WEIGHTS = {"seo": 0.6, "aeo": 0.2, "geo": 0.2}


def run(rel: str, *args: str) -> str:
    r = subprocess.run([sys.executable, str(S / rel), *args], capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    return r.stdout


class Card:
    """Scored checks: category, name, ratio 0..1 (None = UNKNOWN), weight, evidence tag, detail, tip, impact."""

    def __init__(self):
        self.checks: list[dict] = []

    def add(self, cat, name, ratio, weight, detail, tip="", tag="OBSERVED", impact=None, pages=None):
        ratio = None if ratio is None else max(0.0, min(1.0, ratio))
        self.checks.append({"category": cat, "check": name, "ratio": ratio, "weight": weight,
                            "points": None if ratio is None else round(ratio * weight, 2),
                            "tag": tag if ratio is not None else "UNKNOWN", "detail": " ".join(str(detail).split()),
                            "tip": tip, "impact": impact, "pages": pages or []})

    def score(self, cats) -> int | None:
        scored = [c for c in self.checks if c["category"] in cats and c["ratio"] is not None]
        total = sum(c["weight"] for c in scored)
        return round(100 * sum(c["points"] for c in scored) / total) if total else None


def share(items, pred):
    return (sum(1 for p in items if pred(p)) / len(items)) if items else None


def path_of(url: str) -> str:
    return urlparse(url).path or "/"


def failing(items, pred, key="url") -> list[str]:
    return [path_of(p[key]) for p in items if not pred(p)]


def eg(paths: list[str], n=3) -> str:
    if not paths:
        return ""
    return f"; e.g. {', '.join(paths[:n])}" + (f" (+{len(paths) - n} more)" if len(paths) > n else "")


def grade(n):
    if n is None:
        return "?"
    return "A" if n >= 90 else "B" if n >= 80 else "C" if n >= 70 else "D" if n >= 60 else "F"


def bar(n, width=20):
    if n is None:
        return "·" * width
    filled = round(width * n / 100)
    return "█" * filled + "░" * (width - filled)


def icon(ratio):
    return "⚪" if ratio is None else "✅" if ratio >= 0.999 else "🟡" if ratio >= 0.6 else "🔴"


def skipped_levels(levels):
    seq = [1] + list(levels)  # a page is expected to start at H1; an H3 before any H1/H2 is a skip
    return [f"{'start' if i == 0 else f'H{a}'}→H{b}" for i, (a, b) in enumerate(zip(seq, seq[1:])) if b - a > 1]


# ---------------------------------------------------------------------------------------------- performance

def page_speed(body: str) -> dict:
    """Page speed, measured from the homepage itself (no outside service): how heavy its HTML is, how many scripts
    block the first paint, how many stylesheets it loads, and whether images below the first few wait until they're
    needed. Each part is 0-1; the check is their average. The app's pageSpeed() does exactly the same."""
    body = body or ""
    kb = len(body.encode("utf-8")) / 1024
    m = re.search(r"</head>", body, re.I)
    head = body[:m.start()] if m else body
    blocking = sum(1 for t in re.findall(r"<script\b[^>]*>", head, re.I)
                   if re.search(r"\bsrc\s*=", t, re.I) and not re.search(r"\b(async|defer)\b", t, re.I) and not re.search(r"type\s*=\s*[\"']?module", t, re.I))
    styles = sum(1 for t in re.findall(r"<link\b[^>]*>", body, re.I) if re.search(r"rel\s*=\s*[\"']?stylesheet", t, re.I))
    later = re.findall(r"<img\b[^>]*>", body, re.I)[3:]
    lazy = sum(1 for t in later if re.search(r"loading\s*=\s*[\"']?lazy", t, re.I))
    clamp = lambda x: max(0.0, min(1.0, x))
    ratio = (clamp((500 - kb) / 400) + clamp(1 - blocking / 4) + clamp((10 - styles) / 7) + (lazy / len(later) if later else 1)) / 4
    return {"ratio": ratio, "kb": round(kb), "blocking": blocking, "styles": styles, "lazy": lazy, "later": len(later)}


# ---------------------------------------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("site")
    ap.add_argument("--max-pages", type=int, default=30)
    ap.add_argument("--delay", type=float, default=0.3)
    ap.add_argument("--no-psi", action="store_true", help=argparse.SUPPRESS)  # no longer used: speed is measured here
    ap.add_argument("--out")
    a = ap.parse_args()

    site = common.site_arg(a.site)
    home = common.fetch(site, user_agent=BROWSER_UA)
    if home["status"] is None:
        sys.exit(f"Cannot reach {site}: {home['error']}")
    # A homepage that isn't the real page (an error, or a firewall's bot check) can't be rated: the score would be made up.
    challenge = common.bot_challenge(home["status"], home["headers"], home["body"])
    if challenge or home["status"] in (403, 429):  # some hosts only stop a script posing as a browser: ask again under this tool's own name
        again = common.fetch(site)
        if again["status"] == 200 and not common.bot_challenge(200, again["headers"], again["body"]):
            home, challenge = again, None
    if home["status"] != 200 or challenge:
        sys.exit(f"Cannot rate {site}: the homepage returned {('a ' + challenge.removeprefix('a ') + ' page') if challenge else 'HTTP ' + str(home['status'])}, not the site itself.")
    site = common.normalize_url(urlparse(home["final_url"])._replace(path="/", query="").geturl())
    host = urlparse(site).netloc
    out = Path(a.out or Path(tempfile.gettempdir()) / f"rating-{host}-{common.today()}")
    out.mkdir(parents=True, exist_ok=True)
    print(f"Rating {site} -> {out}", file=sys.stderr)

    # ---- data collection (deterministic scripts)
    run("crawling/robots_check.py", site, "--json", str(out / "robots.json"))
    robots = common.read_json(out / "robots.json")
    sitemap = robots["sitemaps"][0] if robots.get("sitemaps") else common.normalize_url("/sitemap.xml", site)
    sm_ok = common.fetch(sitemap)["status"] == 200
    run("crawling/crawl.py", site, "--max-pages", str(a.max_pages), "--delay", str(a.delay), "--out", str(out),
        *(["--seed-sitemap", sitemap] if sm_ok else []))
    crawl = common.read_json(out / "crawl.json")
    run("sitemap/sitemap_check.py", sitemap, "--crawl", str(out / "crawl.json"), "--check-limit", "60", "--out", str(out))
    run("links/link_check.py", str(out / "crawl.json"), "--out", str(out))
    run("ai_answer/answer_check.py", "--site", site, "--crawl", str(out / "crawl.json"),
        "--max-pages", str(a.max_pages), "--out", str(out))
    smc = common.read_json(out / "sitemap-check.json")
    links = common.read_json(out / "links.json")
    ans = common.read_json(out / "answer-check.json")

    pages = [p for p in crawl["pages"] if p.get("status") == 200 and "title" in p and not p.get("redirect_chain")]
    if not pages:
        blocked = next((p for p in crawl["pages"] if p.get("url") == site), {})
        why = "robots.txt doesn't let it in" if blocked.get("skipped") else f"it got HTTP {blocked.get('status')}" if blocked.get("status") else blocked.get("error") or "no page could be read"
        sys.exit(f"Cannot rate {site}: a browser gets the homepage, but the site turns this crawler away ({why}). "
                 "A score from 0 pages would be made up. Allow the user agent AgencyZeroSEO in the firewall, or rate it from the Chrome extension.")
    idx = [p for p in pages if p.get("indexable")]
    reached = [p for p in crawl["pages"] if p.get("status") is not None]
    rows = ans["pages"]
    home_meta = common.parse_html(home["body"])
    items, _ = common.parse_jsonld(home_meta.jsonld)
    all_types = {t for p in pages for t in p.get("jsonld_types", [])}
    entity = next((i for i in items if set(common.schema_types(i)) & ENTITY_TYPES), None)
    is_local = bool(entity) and bool(set(common.schema_types(entity)) - NON_LOCAL)
    c = Card()
    kits: list[dict] = []

    # ================================================================ SEO: crawl & index
    rb = common.Robots.fetch(site)
    # robots.txt didn't answer at all: what it allows is unknown, not "blocked".
    c.add("crawl", "Homepage crawlable by Googlebot and Bingbot", None if rb.unknown else 1.0 if rb.can_fetch("Googlebot", site) and rb.can_fetch("Bingbot", site) else 0.0, 6,
          f"robots.txt HTTP {robots.get('status')}" + (" (couldn't be fetched, so unknown)" if rb.unknown else ""), "Make robots.txt answer 200 or 404: while it returns 429 or 5xx, Google stops crawling the site." if robots.get("status") == 429 or (robots.get("status") or 0) >= 500 else
          "Remove robots.txt rules that block Googlebot/Bingbot from the homepage.", impact="High")
    c.add("crawl", "HTTPS", 1.0 if site.startswith("https://") else 0.0, 3, site, "Serve the whole site over HTTPS and 301 http to https.", impact="High")
    variants = {"http://" + host + "/"}
    variants.add(("https://" + host[4:] if host.startswith("www.") else "https://www." + host) + "/")
    variants.discard(site)
    consolidated = []
    for v in variants:
        r = common.fetch(v, timeout=15)
        if r["status"] is not None:  # an unresolvable www/non-www variant isn't a duplicate
            consolidated.append((v, common.normalize_url(r["final_url"]) == site and len(r["chain"]) > 1))
    c.add("crawl", "One canonical host (http and www variants redirect)", share(consolidated, lambda x: x[1]) if consolidated else 1.0, 3,
          "; ".join(f"{v} → {'redirects' if ok else 'does not redirect to ' + site}" for v, ok in consolidated) or "variants don't resolve",
          "301-redirect http:// and the other www/non-www variant to one canonical https host.", impact="High")
    c.add("crawl", "XML sitemap reachable and clean", (0.5 if sm_ok else 0.0) + (0.5 if sm_ok and not smc["url_issues"] and not smc["problems"] else 0.0), 5,
          f"{path_of(sitemap)}: {'200' if sm_ok else 'missing'}; {len(smc['url_issues'])} non-indexable URL(s) listed",
          "Publish an XML sitemap with only 200, indexable, canonical URLs and list it in robots.txt.", impact="High",
          pages=[path_of(u['url']) for u in smc["url_issues"]])
    if not sm_ok:
        kits.append({"title": "Generate a sitemap from this crawl", "lang": "bash",
                     "body": f"python scripts/sitemap/generate_sitemap.py {out / 'crawl.json'} --out sitemap.xml\n"
                             f"# then add to robots.txt:\nSitemap: {common.normalize_url('/sitemap.xml', site)}"})
    bad200 = failing(reached, lambda p: p["status"] == 200)
    c.add("crawl", "Pages return 200", share(reached, lambda p: p["status"] == 200), 5,
          f"{len(reached) - len(bad200)}/{len(reached)} crawled URLs returned 200{eg(bad200)}",
          "Fix pages that return 5xx. For removed pages, 301 only to a close replacement; otherwise leave the 404/410 and remove links and sitemap entries. Never send them all to the homepage.", impact="High", pages=bad200)
    notidx = failing(pages, lambda p: p.get("indexable"))
    c.add("crawl", "Pages are indexable", share(pages, lambda p: p.get("indexable")), 6,
          f"{len(idx)}/{len(pages)} HTML pages indexable{eg(notidx)}", "Remove unintended noindex tags and make canonicals self-referencing.",
          impact="High", pages=notidx)
    bogus = common.fetch(common.normalize_url(f"/zz-{secrets.token_hex(5)}-not-a-page", site), timeout=15)
    c.add("crawl", "Missing pages return a real 404", None if bogus["status"] is None else 1.0 if bogus["status"] in (404, 410) else 0.0, 3,
          "the test address didn't answer, so unknown" if bogus["status"] is None else f"random URL returned HTTP {bogus['status']}" + (" (soft 404)" if bogus["status"] == 200 else ""),
          "Make unknown URLs return HTTP 404/410 instead of 200, so Google doesn't waste crawling on them.", impact="Medium")
    nocanon = failing(pages, lambda p: p.get("canonical"))
    c.add("crawl", "Canonical tag on every page", share(pages, lambda p: p.get("canonical")), 2,
          f"{len(pages) - len(nocanon)}/{len(pages)} pages{eg(nocanon)}", "Add a self-referencing <link rel=canonical> to every indexable page.",
          impact="Low", pages=nocanon)
    broken = len(links["broken_internal"]) + len(links["links_to_redirects"])
    c.add("crawl", "No broken or redirected internal links", 1.0 if broken == 0 else max(0, 1 - broken / 10), 3,
          f"{len(links['broken_internal'])} broken, {len(links['links_to_redirects'])} pointing at redirects",
          "Update internal links to point straight at final 200 URLs.", impact="Medium",
          pages=[path_of(b["target"]) for b in links["broken_internal"] + links["links_to_redirects"]])
    js = failing(pages, lambda p: not p.get("js_shell_suspect"))
    c.add("crawl", "Server-rendered content (not JS-only)", share(pages, lambda p: not p.get("js_shell_suspect")), 2,
          f"{len(js)} page(s) look JS-rendered{eg(js)}",
          "Server-render or prerender main content; many crawlers and AI bots don't run JavaScript.", impact="High", pages=js)

    # ================================================================ SEO: on-page
    # Google sets no length limit for titles or descriptions (it cuts them to fit the screen), so length is only noted.
    title_ok = lambda p: len(p.get("title", "").strip()) >= 10
    titles = [p.get("title", "").lower() for p in pages if p.get("title")]
    dup_titles = {t for t in titles if titles.count(t) > 1}
    uniq = len(set(titles)) / max(1, len(pages))
    bad = failing(pages, title_ok)
    c.add("onpage", "Titles descriptive and unique", (share(pages, title_ok) or 0) * uniq, 7,
          f"{len(pages) - len(bad)}/{len(pages)} descriptive; {len(dup_titles)} duplicated; {sum(1 for p in pages if len(p.get('title', '')) > 60)} may be cut off in results (over 60 characters, not scored){eg(bad)}",
          "Give every page its own descriptive title: topic first, brand last. Long titles may be cut off, so put the important words first.", impact="High", pages=bad)
    if bad:
        kits.append({"title": "Titles to rewrite (current → length)", "lang": "text",
                     "body": "\n".join(f"{path_of(p['url'])}  [{len(p.get('title', ''))} chars]  {p.get('title', '') or '(missing)'}"
                                       for p in pages if not title_ok(p))[:3000]})
    descs = [p.get("meta_description", "").strip().lower() for p in pages]
    desc_ok = lambda p: len(p.get("meta_description", "").strip()) >= 50 and descs.count(p["meta_description"].strip().lower()) == 1
    bad = failing(pages, desc_ok)
    c.add("onpage", "Meta descriptions present and unique", share(pages, desc_ok), 4,
          f"{len(pages) - len(bad)}/{len(pages)} pages{eg(bad)}",
          "Write a unique description per page: benefit, proof, call to action. Google cuts long ones to fit, so lead with what matters.", impact="Medium", pages=bad)
    if bad:
        kits.append({"title": "Meta descriptions to rewrite (current → length)", "lang": "text",
                     "body": "\n".join(f"{path_of(p['url'])}  [{len(p.get('meta_description', ''))} chars]  {p.get('meta_description', '') or '(missing)'}"
                                       for p in pages if not desc_ok(p))[:3000]})
    h1_ok = lambda p: any(h.strip() for h in p.get("h1", []))
    bad = failing(pages, h1_ok)
    c.add("onpage", "Clear main heading (H1)", share(pages, h1_ok), 4,
          f"{len(pages) - len(bad)}/{len(pages)} pages{eg(bad)}", "Give every page a clear main heading (H1) that says what the page is about.",
          impact="Medium", pages=bad)
    skips = [(path_of(p["url"]), skipped_levels(p.get("heading_levels", []))) for p in pages]
    bad = [u for u, s in skips if s]
    # Google: heading order doesn't matter for Search. Screen readers do use it, so it is reported.
    c.add("info", "Heading order (accessibility, not scored)", None, 0,
          (f"skips: " + "; ".join(f"{u} ({', '.join(sorted(set(s)))})" for u, s in skips if s)[:300]) if bad else "no skipped levels",
          pages=bad)
    imgs = [i for p in pages for i in p.get("images", []) if i.get("src")]
    c.add("onpage", "Images have alt text", (sum(1 for i in imgs if i.get("alt") is not None) / len(imgs)) if imgs else 1.0, 3,
          f"{sum(1 for i in imgs if i.get('alt') is not None)}/{len(imgs)} images",
          "Add descriptive alt text to meaningful images (alt=\"\" for decorative ones).", impact="Medium")
    bad = failing(pages, lambda p: bool(p.get("viewport")) and bool(p.get("lang")))
    c.add("onpage", "Mobile viewport + html lang", share(pages, lambda p: bool(p.get("viewport")) and bool(p.get("lang"))), 3,
          f"{len(pages) - len(bad)}/{len(pages)} pages{eg(bad)}", "Add <meta name=viewport> and <html lang> on every page.", impact="High", pages=bad)
    social = lambda p: all(p.get("og", {}).get(k) for k in ("og:title", "og:description", "og:image"))
    bad = failing(pages, social)
    c.add("onpage", "Social cards (og:title, og:description, og:image)", share(pages, social), 2,
          f"{len(pages) - len(bad)}/{len(pages)} complete{eg(bad)}",
          "Add og:title, og:description, og:image (1200×630) and twitter:card to every page.", impact="Low", pages=bad)
    if bad:
        p0 = next(p for p in pages if not social(p))
        kits.append({"title": f"Social card tags (example for {path_of(p0['url'])})", "lang": "html",
                     "body": f'<meta property="og:title" content="{htmllib.escape(p0.get("title", ""))}">\n'
                             f'<meta property="og:description" content="{htmllib.escape(p0.get("meta_description", "") or "[CONFIRM: 120-160 char summary]")}">\n'
                             f'<meta property="og:image" content="{common.normalize_url("/og-image.png", site)}">  <!-- [CONFIRM] 1200x630 image -->\n'
                             f'<meta property="og:url" content="{p0["url"]}">\n<meta name="twitter:card" content="summary_large_image">'})

    # ================================================================ SEO: content
    # Google has no preferred word count: short pages are listed to look at, never scored.
    bad = failing(idx, lambda p: p.get("word_count", 0) >= 250)
    c.add("info", "Short pages to look at (not scored)", None, 0,
          f"{len(bad)} indexable page(s) under 250 words{eg(bad)}. Google has no word-count target; add to a page only if a visitor would still have questions", tag="INFERRED", pages=bad)
    twins = ans["near_duplicates"]
    bad = list(dict.fromkeys(path_of(u) for t in twins for u in (t["a"], t["b"])))
    c.add("info", "Pages that nearly repeat each other (not scored)", None, 0,
          "; ".join(f"{path_of(t['a'])} and {path_of(t['b'])} ({round(t['share'] * 100)}% the same)" for t in twins[:4]) + (f" (+{len(twins) - 4} more pairs)" if len(twins) > 4 else "")
          + (". Town or service pages with only the name swapped can count as doorway pages: give each its own facts, or merge them" if twins else "no two pages share most of their sentences"), pages=bad)
    others = [p for p in idx if p["url"] != site]
    # With only a few pages crawled, most links point at pages that were never fetched, so a page's inlink count
    # is mostly missing data, not a site problem: report it as unknown instead of failing it.
    more = bool(crawl["summary"].get("hit_page_limit"))  # links from the pages not crawled weren't counted
    bad = failing(others, lambda p: p.get("inlinks", 0) >= 2)
    more = more and bool(bad)  # pages that already have 2 are fine whatever the rest holds
    few = len(idx) < 5 or more
    bad = [] if few else bad
    c.add("content", "Pages are internally linked (2+ inlinks)",
          None if few else 1.0 if not others else share(others, lambda p: p.get("inlinks", 0) >= 2), 4,
          f"{len(idx)} pages crawled and more left: links from the rest weren't counted" if more else f"only {len(idx)} page(s) crawled: too few to count links between pages" if few else f"{len(others) - len(bad)}/{len(others)} pages{eg(bad)}",
          "Link every important page from the nav or 2–3 related pages with descriptive anchors.", impact="Medium", pages=bad)
    # Server speed: time to first byte, one request at a time (not the crawl's parallel downloads), the middle of
    # 3 tries, on the homepage and up to 4 more pages.
    speed = [p for p in pages if p["url"] == site][:1] + [p for p in pages if p["url"] != site][:4]
    for p in speed:
        p["ttfb_ms"] = common.median_ttfb(p["url"], user_agent=BROWSER_UA)
    speed = [p for p in speed if p.get("ttfb_ms") is not None]
    times = sorted(p["ttfb_ms"] for p in speed)
    bad = failing(speed, lambda p: p["ttfb_ms"] < 1000)
    c.add("content", "Server responds fast (HTML < 1 s)", share(speed, lambda p: p["ttfb_ms"] < 1000), 3,
          f"median time to first byte {times[len(times) // 2] if times else '?'} ms over {len(speed)} page(s){eg(bad)}", "Add page caching/CDN; slow HTML hurts crawling and users.",
          impact="Medium", pages=bad)

    # ================================================================ SEO: structured data
    home_types = sorted({t for i in items for t in common.schema_types(i)})
    c.add("schema", "Organization/LocalBusiness schema on homepage", 1.0 if entity else 0.0, 5,
          f"homepage types: {', '.join(home_types) or 'none'}",
          "Add Organization or LocalBusiness JSON-LD (name, url, logo, phone, address/areaServed, sameAs).", impact="High")
    if not entity:
        name = home_meta.og.get("og:site_name") or home_meta.title.split("|")[-1].split("–")[-1].strip()
        kits.append({"title": "Starter Organization JSON-LD (fill every [CONFIRM])", "lang": "html",
                     "body": '<script type="application/ld+json">\n' + json.dumps({
                         "@context": "https://schema.org", "@type": "Organization", "@id": site + "#organization",
                         "name": name or "[CONFIRM: business name]", "url": site, "logo": "[CONFIRM: logo URL]",
                         "telephone": "[CONFIRM]", "sameAs": ["[CONFIRM: Google Business Profile URL]", "[CONFIRM: LinkedIn/Facebook URL]"]},
                         indent=2) + "\n</script>"})
    bad = failing(pages, lambda p: not p.get("jsonld_errors"))
    c.add("schema", "JSON-LD is valid", share(pages, lambda p: not p.get("jsonld_errors")), 3,
          f"{len(bad)} page(s) with invalid JSON-LD{eg(bad)}", "Fix JSON syntax errors in structured data.", impact="Medium", pages=bad)
    c.add("schema", "Page-level schema (Breadcrumb, Service, Article…)", 1.0 if all_types & {"BreadcrumbList", "Service", "Product", "Article", "BlogPosting", "FAQPage", "WebPage"} else 0.0, 2,
          f"site-wide types: {', '.join(sorted(all_types)) or 'none'}",
          "Add BreadcrumbList and page-type schema (Service, Product, Article) that matches visible content.", impact="Low")

    # ================================================================ Performance
    sp = page_speed(home["body"])
    c.add("performance", "Page speed (homepage weight and blocking files)", sp["ratio"], 10,
          f"homepage {sp['kb']} KB of HTML, {sp['blocking']} render-blocking script(s), {sp['styles']} stylesheet(s), "
          + (f"{sp['lazy']} of {sp['later']} lower images lazy-loaded" if sp["later"] else "few images"),
          'Trim the homepage HTML, add defer to scripts in <head>, combine stylesheets, add loading="lazy" to images below the fold.', impact="High")

    # ================================================================ AEO
    blockers = [f for f in ans["findings"] if f["area"] == "eligibility" and f["tag"] == "OBSERVED"]
    # A page with two blockers (noindex and nosnippet) is still one page that can't be quoted.
    blocked_pages = list(dict.fromkeys(f["url"] for f in blockers if f.get("url")))
    c.add("aeo", "Pages eligible for snippets (no nosnippet/noindex)", max(0.0, (share(rows, lambda r: r.get("status") == 200) or 0) - len(blocked_pages) / max(1, len(rows))), 25,
          f"{len(blocked_pages)} page(s) with a snippet/index blocker", "Remove nosnippet / max-snippet:0 / noindex from pages you want quoted.", impact="High",
          pages=[path_of(u) for u in blocked_pages])
    bad = failing(rows, lambda r: r.get("question_headings", 0) >= 1)
    c.add("aeo", "Question-style headings (what/how/why/cost…)", share(rows, lambda r: r.get("question_headings", 0) >= 1), 5,
          f"{len(rows) - len(bad)}/{len(rows)} pages{eg(bad)}", tag="INFERRED",
          tip="Where customers really ask it, use the question as a heading and answer it right below. A readability habit: Google says AI features need no special format.", impact="Medium", pages=bad)
    lead_ok = lambda r: 25 <= r.get("lead_words", 0) <= 90
    bad = failing(rows, lead_ok)
    c.add("aeo", "Direct answer near the top (25–90 word opener)", share(rows, lead_ok), 5,
          f"{len(rows) - len(bad)}/{len(rows)} pages{eg(bad)}", tag="INFERRED",
          tip="Open key pages with a plain 1–3 sentence answer to the page's main question, then the detail. It helps readers; Google asks for no special format.", impact="Medium", pages=bad)
    faq_bad = [f for f in ans["findings"] if "FAQPage question not in visible text" in f["finding"]]
    has_faq = "FAQPage" in all_types
    # The answers count, not the markup: Google shows no FAQ rich results any more (May 2026). Wrong markup still costs.
    c.add("aeo", "Answers customer questions (FAQ; any FAQ schema matches the page)", (0.5 if has_faq and faq_bad else 1.0 if has_faq or
          any(r.get("question_headings", 0) >= 3 for r in rows) else 0.0), 10,
          f"FAQPage schema: {'yes' if has_faq else 'no'}; mismatches: {len(faq_bad)}",
          "Answer real customer questions on the page. FAQPage schema is optional, earns no Google rich result, and must match the visible text.", impact="Low")
    two_h2 = lambda p: sum(1 for l in p.get("heading_levels", []) if l == 2) >= 2
    bad = failing(pages, two_h2)
    c.add("aeo", "Scannable structure (2+ H2 sections)", share(pages, two_h2), 5,
          f"{len(pages) - len(bad)}/{len(pages)} pages{eg(bad)}", "Break long pages into sections with H2s, lists, and tables.",
          tag="INFERRED", impact="Low", pages=bad)
    c.add("aeo", "Content in raw HTML (no JS-only rendering)", share(pages, lambda p: not p.get("js_shell_suspect")), 10,
          "raw HTML text present", "Server-render content so answer engines can read it without JavaScript.", impact="High", pages=js)

    # ================================================================ GEO
    acc = ans["crawler_access"]
    allowed = [b for b in SEARCH_BOTS if acc.get(b)]
    blocked = [b for b in SEARCH_BOTS if not acc.get(b)]
    c.add("geo", "AI search crawlers allowed in robots.txt", None if rb.unknown else len(allowed) / len(SEARCH_BOTS), 20,
          f"allowed: {', '.join(allowed) or 'none'}; blocked: {', '.join(blocked) or 'none'}",
          "Allow Googlebot, Bingbot, OAI-SearchBot, PerplexityBot, and Claude-SearchBot in robots.txt.", impact="High")
    if blocked:
        kits.append({"title": "robots.txt groups to allow AI search crawlers", "lang": "text",
                     "body": "\n\n".join(f"User-agent: {b}\nAllow: /" for b in blocked)})
    probe = {b: common.fetch(site, user_agent=ua, timeout=15)["status"] for b, ua in AI_PROBE.items()}
    spoof = {b: common.fetch(site, user_agent=SEARCH_BOTS[b], timeout=15)["status"] for b in SPOOF_PROBE}
    # Counts only when a normal browser got the homepage (checked above) and some AI crawler got an answer.
    browser_ok = home["status"] == 200 and any(s is not None for s in probe.values())
    waf_blocked = [b for b, s in probe.items() if s in WAF_CODES] if browser_ok else []
    c.add("geo", "No CDN/WAF blocking of AI crawler user-agents", (1 - len(waf_blocked) / len(AI_PROBE)) if browser_ok else None, 15,
          f"homepage HTTP by stand-in user-agent (sent from here, not from the crawlers' own addresses): browser {home['status']}, "
          f"{', '.join(f'{b} {s}' for b, s in probe.items())}; for information only: fake {', '.join(f'{b} {s}' for b, s in spoof.items())} "
          "(CDNs often block fake Googlebot/Bingbot on purpose, so those don't count)", tag="INFERRED",
          tip=f"Check CDN/WAF bot settings: {', '.join(waf_blocked) or 'a crawler'} got an error status.", impact="High")
    # Two newer ways to say "don't use this in AI answers": Content-Signal ai-input=no in robots.txt (the whole site), and
    # Bing's page-level ai-grounding:disallow (Copilot). Often switched on by a plugin or CDN without anyone noticing.
    opted_out = ans["ai_input_opt_out"]
    no_ground = lambda p: bool(re.search(r"\bai-grounding\s*:\s*disallow", p.get("bingbot_meta", ""), re.I))
    bad = failing(pages, lambda p: not no_ground(p))
    c.add("geo", "No opt-out from AI answers (Content-Signal, Bing grounding)", 0.0 if opted_out else share(pages, lambda p: not no_ground(p)), 10,
          f"robots.txt: {'ai-input=no for ' + ', '.join(opted_out) if opted_out else 'no ai-input=no'}; {len(bad)} page(s) with ai-grounding:disallow{eg(bad)}",
          "Remove ai-input=no from Content-Signal in robots.txt and ai-grounding:disallow from the bingbot meta tag, unless you chose to stay out of AI answers. Opting out of training (ai-train=no) can stay.",
          impact="High", pages=bad)
    name = (entity or {}).get("name") or home_meta.og.get("og:site_name") or ""
    text = home_meta.text.lower()
    # "Summit Ridge Roofing LLC" in schema and "Summit Ridge Roofing" on the page are the same name.
    core = name_core(name) if isinstance(name, str) else ""
    named = bool(core) and f" {core} " in f" {name_core(text)} "
    c.add("geo", "Clear entity: business name stated in homepage text", 1.0 if named else 0.0, 15,
          f"entity name: {name or 'not found'}", "State the business name, what it does, and for whom in the first lines of the homepage.", impact="High")
    loc = locality_of((entity or {}).get("address"))
    area = (entity or {}).get("areaServed")
    has_where = bool(loc or area)
    c.add("geo", "Location/service area declared (schema)", (1.0 if has_where else 0.0) if (is_local or has_where) else None, 10,
          f"addressLocality: {loc or '-'}; areaServed: {'yes' if area else '-'}" if (is_local or has_where) else "not a local-business entity",
          "Declare address or areaServed in schema and say where you operate on the homepage.", impact="Medium")
    # Same phone in the schema and on the page (NAP), and opening hours declared.
    tel = (entity or {}).get("telephone")
    tel = tel[0] if isinstance(tel, list) and tel else tel
    # Outside the US and Canada: the same number is written +44 20 7946 0958 and 020 7946 0958, so its last 9 digits decide.
    abroad = re.sub(r"\D", "", tel)[-9:] if isinstance(tel, str) and re.match(r"\s*(\+|00)(?!1\b|1[\s.(-]|1\d{10}\b)", tel) else ""
    tel = re.sub(r"\D", "", tel)[-10:] if isinstance(tel, str) and len(re.sub(r"\D", "", tel)) >= 10 else ""
    found = PHONE_RE.findall(home_meta.text) + [l["href"] for l in home_meta.links if l["href"].startswith("tel:")]
    shown = {d for d in (re.sub(r"\D", "", m)[-10:] for m in found) if len(d) == 10}
    tel_ok = tel in shown or (len(abroad) == 9 and any(re.sub(r"\D", "", m).endswith(abroad)
                              for m in re.findall(r"\+?\d[\d\s().-]{7,}\d", home_meta.text) + sorted(shown)))
    c.add("geo", "Phone in business schema matches the homepage", (1.0 if tel_ok else 0.0) if tel else None, 10,
          (f"schema {tel}; homepage shows {', '.join(sorted(shown)) or 'no phone'}" if tel else "no telephone in business schema"),
          "Show the same phone number on the homepage as in your LocalBusiness schema, and on Google and every listing.", impact="Medium")
    hours = bool((entity or {}).get("openingHours") or (entity or {}).get("openingHoursSpecification"))
    c.add("geo", "Opening hours declared (schema)", (1.0 if hours else 0.0) if is_local else None, 5,
          "openingHours in schema" if hours else ("no opening hours in schema" if is_local else "not a local-business entity"),
          "Add openingHoursSpecification to your LocalBusiness schema, matching your Google Business Profile hours.", impact="Low")
    same_as = (entity or {}).get("sameAs") or []
    same_as = same_as if isinstance(same_as, list) else [same_as]
    c.add("geo", "Consistent identity across the web (sameAs)", min(1.0, len(same_as) / 3), 10,
          f"{len(same_as)} sameAs link(s){': ' + ', '.join(urlparse(s).netloc for s in same_as[:4]) if same_as else ''}",
          "List your real profiles (Google Business Profile, LinkedIn, Facebook, industry directories) in sameAs.", impact="Medium")
    if len(same_as) < 3 and entity:
        kits.append({"title": "sameAs to add to your existing Organization/LocalBusiness JSON-LD", "lang": "json",
                     "body": json.dumps({"sameAs": same_as + ["[CONFIRM: Google Business Profile / Maps URL]", "[CONFIRM: LinkedIn URL]",
                                                              "[CONFIRM: Facebook or industry directory URL]"][:max(0, 4 - len(same_as))]}, indent=2)})
    # Sampled URLs plus the homepage's own links, so a sample that skips /contact doesn't report it missing.
    home_links = " ".join(re.findall(r'href=["\']([^"\']+)["\']', home["body"], re.I)).lower()
    urls_l = " ".join(p["url"].lower() for p in pages) + " " + home_links
    # A URL with the word, or the matching schema type (a contact page can live at /quote or /get-in-touch).
    trust = int("about" in urls_l or "AboutPage" in all_types) + int("contact" in urls_l or "ContactPage" in all_types)
    c.add("geo", "About and Contact pages exist", trust / 2, 10, f"found {trust}/2",
          "Publish About (who, credentials, history) and Contact (how to reach you) pages.", impact="Medium")
    contact = bool(re.search(r'href=["\'](tel:|mailto:)', home["body"], re.I)) or bool((entity or {}).get("telephone") or (entity or {}).get("email"))
    c.add("geo", "Contact details findable (tel/mailto link or schema)", 1.0 if contact else 0.0, 5,
          "found on homepage" if contact else "no tel:/mailto: link or schema telephone/email on homepage",
          "Show a clickable phone number or email on the homepage and in schema.", impact="Medium")
    cited = share(rows, lambda r: r.get("external_links", 0) >= 1)
    bad = failing(rows, lambda r: r.get("external_links", 0) >= 1)
    c.add("geo", "Cites sources (outbound links to evidence)", cited, 10, f"{len(rows) - len(bad)}/{len(rows)} pages link out{eg(bad)}",
          tag="INFERRED", tip="Back claims and statistics with links to their sources; never publish unsourced numbers.", impact="Low", pages=bad)
    c.add("geo", "Bing access (ChatGPT search and Copilot use Bing's index)", None if rb.unknown else 1.0 if acc.get("Bingbot") else 0.0, 5,
          "Bingbot allowed" if acc.get("Bingbot") else "Bingbot blocked", "Allow Bingbot and register the site in Bing Webmaster Tools.", impact="Medium")
    llms = common.fetch(common.normalize_url("/llms.txt", site))["status"] == 200
    c.add("info", "llms.txt (optional, not scored)", None, 0, f"/llms.txt {'present' if llms else 'absent'}; Google Search does not use it")

    # ================================================================ scoring
    seo = c.score(set(SEO_CATS))
    aeo, geo = c.score({"aeo"}), c.score({"geo"})
    overall = round(WEIGHTS["seo"] * seo + WEIGHTS["aeo"] * aeo + WEIGHTS["geo"] * geo) if None not in (seo, aeo, geo) else seo
    cats = {k: c.score({k}) for k in SEO_CATS}
    groups = [(set(SEO_CATS), WEIGHTS["seo"]), ({"aeo"}, WEIGHTS["aeo"]), ({"geo"}, WEIGHTS["geo"])]
    for x in c.checks:
        for cats_, w in groups:
            if x["category"] in cats_ and x["ratio"] is not None:
                tot = sum(y["weight"] for y in c.checks if y["category"] in cats_ and y["ratio"] is not None)
                x["gain"] = round(100 * w * x["weight"] * (1 - x["ratio"]) / tot, 1)
    mult = {"High": 1.5, "Medium": 1.0, "Low": 0.6}
    tips = sorted([x for x in c.checks if x["ratio"] is not None and x["ratio"] < 0.999 and x["tip"]],
                  key=lambda x: -(x.get("gain", 0) * mult.get(x["impact"], 1) * (0.8 if x["tag"] == "INFERRED" else 1)))
    potential = min(100, overall + round(sum(t.get("gain", 0) for t in tips[:5])))
    unknown = ["Rankings, clicks, impressions, and queries (needs Google Search Console)",
               "Whether pages are actually indexed (needs Search Console URL Inspection)",
               "Whether Search Console > Settings > Search generative AI includes this site (it does by default; if switched off, the site can't appear in AI Overviews or AI Mode)",
               "Bing index coverage and Copilot/ChatGPT search traffic (needs Bing Webmaster Tools)",
               "Backlinks and brand mentions (needs a backlink data source)",
               "Whether AI assistants cite the site today (needs prompt checks or a tracker)",
               "Google Business Profile completeness (manual check)"]
    page_rows = [{"path": path_of(p["url"]), "title_len": len(p.get("title", "")), "desc_len": len(p.get("meta_description", "")),
                  "h1": len(p.get("h1", [])), "words": p.get("word_count", 0), "indexable": bool(p.get("indexable")),
                  "schema": ", ".join(p.get("jsonld_types", [])[:4]), "issues": sum(1 for x in c.checks if x["category"] != "info" and path_of(p["url"]) in x["pages"])}
                 for p in pages]
    result = {"site": site, "host": host, "date": common.today(), "rubric_version": RUBRIC_VERSION, "pages_rated": len(pages),
              "hit_page_limit": crawl["summary"]["hit_page_limit"],
              "scores": {"overall": overall, "seo": seo, "aeo": aeo, "geo": geo, "potential_after_top5": potential,
                         **{f"seo_{k}": v for k, v in cats.items()}},
              "checks": c.checks, "top_fixes": tips[:10], "fix_kits": kits, "pages": page_rows, "unknown": unknown}
    common.write_json(out / "rating.json", result)

    md = render_markdown(result, cats, tips)
    (out / "scorecard.md").write_text(md, encoding="utf-8")
    sys.path.insert(0, str(S / "rating"))
    from report_html import render  # noqa: E402
    (out / "report.html").write_text(render(result), encoding="utf-8")
    print(md)
    print(f"\n[files] report: {out / 'report.html'} · scorecard: {out / 'scorecard.md'} · data: {out / 'rating.json'}", file=sys.stderr)


def render_markdown(r: dict, cats: dict, tips: list) -> str:
    s = r["scores"]
    md = [f"# SEO rating: {r['host']}", "",
          f"_{r['date']} · {r['pages_rated']} pages checked{' (sample)' if r['hit_page_limit'] else ''} · rubric v{r['rubric_version']} (references/rating-rubric.md)_", "",
          "| Score | | Grade |", "|---|---|---|",
          f"| **Overall** | `{bar(s['overall'])}` **{s['overall']}/100** | **{grade(s['overall'])}** |",
          f"| SEO | `{bar(s['seo'])}` {s['seo']}/100 | {grade(s['seo'])} |",
          f"| AEO (answer engines) | `{bar(s['aeo'])}` {s['aeo']}/100 | {grade(s['aeo'])} |",
          f"| GEO (generative AI search) | `{bar(s['geo'])}` {s['geo']}/100 | {grade(s['geo'])} |", "",
          "SEO breakdown: " + " · ".join(f"{CATEGORY_NAMES[k]} {v if v is not None else '?'}" for k, v in cats.items()), "",
          f"**Potential:** fixing the top 5 items could lift the overall score to about **{s['potential_after_top5']}**.", "",
          "## Top fixes", ""]
    for i, t in enumerate(tips[:8], 1):
        md.append(f"{i}. {icon(t['ratio'])} **{t['tip']}** `+{t.get('gain', 0)} pts`  \n   _{t['impact']} impact · {t['check']} · {t['tag']}: {t['detail']}_")
    if not tips:
        md.append("No failed checks. Next gains come from data a public crawl can't see (below).")
    md += ["", "## What's working", ""]
    md += [f"- ✅ {x['check']}: {x['detail']}" for x in r["checks"] if x["ratio"] is not None and x["ratio"] >= 0.999][:12]
    if r["fix_kits"]:
        md += ["", "## Fix kits (copy, fill every [CONFIRM], then apply)", ""]
        for k in r["fix_kits"]:
            md += [f"**{k['title']}**", f"```{k['lang']}", k["body"], "```", ""]
    md += ["", "## All checks", "", "| | Area | Check | Score | Evidence | Detail |", "|---|---|---|---|---|---|"]
    for x in r["checks"]:
        sc = "n/a" if x["ratio"] is None else f"{round(x['ratio'] * 100)}%"
        md.append(f"| {icon(x['ratio'])} | {CATEGORY_NAMES[x['category']]} | {x['check']} | {sc} | {x['tag']} | {x['detail'].replace('|', '/')} |")
    md += ["", "## UNKNOWN (a public crawl can't see these)", ""] + [f"- {u}" for u in r["unknown"]]
    md += ["", "_Scores measure SEO hygiene and AI-search readiness from the live site. They are not rankings and don't predict "
           "traffic. Google states that appearing in AI Overviews/AI Mode isn't guaranteed._"]
    return "\n".join(md) + "\n"


if __name__ == "__main__":
    main()
