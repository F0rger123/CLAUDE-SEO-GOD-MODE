#!/usr/bin/env python3
"""Link gap: which websites link to a competitor and not to you. Free; opens each page and checks the link is really there.

  link_gap.py --you https://client.com --rival https://rival.com --pages urls.txt [--out dir]

--pages: one address per line, found by searching for the competitor ("Rival Name" town, "rival.com" -site:rival.com, supplier
dealer lists, chambers, associations, local news). Prints a table: links to them, links to you, or couldn't be read.
OBSERVED per page. Never a full backlink list: a site not in the file isn't "missing", it wasn't looked at.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urljoin, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import common  # noqa: E402

SELF_MADE = re.compile(r"(^|\.)(simdif|weebly|wixsite|wordpress|blogspot|tumblr|medium|ranker|strikingly|webnode|site123|contractorplus|amazonaws|squarespace)\.[a-z.]+$|^sites\.google\.com$", re.I)


def host(u: str) -> str:
    return (urlparse(u if "//" in u else "https://" + u).hostname or "").lower().removeprefix("www.")


def links_to(html: str, page: str, target: str) -> tuple[bool, bool]:
    """(links to target, only with nofollow/sponsored/ugc). Subdomains of the target count."""
    found, followed = False, False
    for tag in re.findall(r"<a\b[^>]*>", html, re.I):
        m = re.search(r"""href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", tag, re.I)
        if not m:
            continue
        try:
            h = host(urljoin(page, next(g for g in m.groups() if g is not None).replace("&amp;", "&")))
        except ValueError:
            continue
        if h == target or h.endswith("." + target):
            found = True
            rel = re.search(r"""rel\s*=\s*["']?([^"'>]+)""", tag, re.I)
            followed = followed or not re.search(r"nofollow|sponsored|ugc", rel.group(1) if rel else "", re.I)
    return found, found and not followed


def check(url: str, you: str, rival: str) -> dict:
    r = common.fetch(url)
    out = {"url": url, "host": host(url), "self_made": bool(SELF_MADE.search(host(url))), "read": False, "rival": None, "you": None, "nofollow": None}
    if r["status"] != 200 or common.bot_challenge(200, r["headers"], r["body"]):
        return {**out, "why": r["error"] or (f"HTTP {r['status']}" if r["status"] != 200 else "bot check")}
    theirs, nf = links_to(r["body"], r["final_url"], rival)
    return {**out, "read": True, "rival": theirs, "you": links_to(r["body"], r["final_url"], you)[0], "nofollow": nf}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--you", required=True)
    ap.add_argument("--rival", required=True)
    ap.add_argument("--pages", required=True)
    ap.add_argument("--out")
    a = ap.parse_args()
    you, rival = host(a.you), host(a.rival)
    urls = [u for u in dict.fromkeys(x.strip() for x in Path(a.pages).read_text(encoding="utf-8").splitlines()) if u.startswith("http") and host(u) not in (you, rival)][:60]
    with ThreadPoolExecutor(4) as ex:
        rows = list(ex.map(lambda u: check(u, you, rival), urls))
    gap = [r for r in rows if r["rival"] and not r["you"] and not r["self_made"]]
    print(f"# Link gap: {rival} vs {you} ({common.today()})\n\nPages checked: {len(rows)}. Links to them and not to you: {len(gap)}.\n")
    for r in gap:
        print(f"- **{r['host']}**{' (nofollow)' if r['nofollow'] else ''}: {r['url']}")
    for title, rows2 in (("Links to both", [r for r in rows if r["rival"] and r["you"]]), ("No link to them on the page (a mention, or added by script)", [r for r in rows if r["read"] and not r["rival"]]),
                         ("Couldn't be read (check by hand)", [r for r in rows if not r["read"]]), ("Self-made pages on free sites (spam to Google, don't copy)", [r for r in rows if r["rival"] and r["self_made"]])):
        if rows2:
            print(f"\n{title}: " + ", ".join(f"{r['host']}{' [' + r['why'] + ']' if r.get('why') else ''}" for r in rows2))
    if a.out:
        Path(a.out).mkdir(parents=True, exist_ok=True)
        (Path(a.out) / f"link-gap-{rival}.json").write_text(json.dumps(rows, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
