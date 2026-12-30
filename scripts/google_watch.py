#!/usr/bin/env python3
"""What Google changed about Search, from Google's own pages. Standard library only, no keys.

Reads four official sources and prints what is new since the last time you marked it as handled:
  - ranking updates (core, spam, Discover): status.search.google.com
  - changes to the Search documentation:    developers.google.com/search/updates
  - changes to the crawling documentation:  developers.google.com/crawling/docs/changelog
  - the Search Central blog

  python scripts/google_watch.py check                 what's new (nothing is marked as handled)
  python scripts/google_watch.py check --json --full   the same for a program, with the whole text
  python scripts/google_watch.py ack                   mark everything the last check showed as handled
  python scripts/google_watch.py updates --days 120    ranking updates, with release and finish dates

`ack` only marks what `check` showed, so news that arrives in between, or a run that stops half way, is never lost.
workflows/google-updates.md says what to do with each kind.
"""
from __future__ import annotations

import argparse
import html
import json
import re
import sys
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import clients_dir, fetch, read_json, write_json  # noqa: E402

STATUS = "https://status.search.google.com/incidents.json"
SOURCES = {
    "ranking": STATUS,
    "docs": "https://developers.google.com/search/updates/search_docs_updates.rss",
    "crawling": "https://developers.google.com/crawling/docs/changelog",
    "blog": "https://feeds.feedburner.com/blogspot/amDG",
}
UA = "Mozilla/5.0 (compatible; seo-god-mode google-watch)"
FIRST_RUN_DAYS = 30
MONTHS = {m: i for i, m in enumerate("January February March April May June July August September October November December".split(), 1)}


def text_of(markup: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", re.sub(r"(?s)<(script|style)\b.*?</\1>", " ", markup or ""))).split())


def links_of(markup: str) -> list[str]:
    seen = dict.fromkeys(html.unescape(u) for u in re.findall(r'href="([^"]+)"', markup or ""))
    return [("https://developers.google.com" + u if u.startswith("/") else u) for u in seen if not u.startswith("#")][:8]


def parse_ranking(body: str) -> list[dict]:
    """One item per step of each update (announced, released, finished), so each step is news once."""
    out = []
    for i in json.loads(body):
        ups = i.get("updates") or []
        if i.get("service_name") != "Ranking" or not ups:
            continue
        last = max(ups, key=lambda u: u.get("when") or "")
        phase = "finished" if i.get("end") else "running" if released(i) else "announced"
        out.append({"id": f"ranking:{i['id']}:{phase}", "source": "ranking", "date": last["when"][:10], "phase": phase,
                    "title": f"{i['external_desc']}: {phase}", "text": last.get("text", ""), "url": "https://status.search.google.com/" + i.get("uri", "")})
    return out


def released(i: dict) -> str | None:
    """The day an update started to roll out (YYYY-MM-DD). `begin` can't be used: for an update announced ahead it is the
    day of the announcement."""
    for u in sorted(i.get("updates") or [], key=lambda u: u.get("when") or ""):
        t = u.get("text") or ""
        if re.match(r"\s*released\b", t, re.I):
            m = re.search(r"\bon (%s) (\d{1,2}), (\d{4})" % "|".join(MONTHS), t)
            return f"{m[3]}-{MONTHS[m[1]]:02d}-{int(m[2]):02d}" if m else u["when"][:10]
    return None


def ranking_updates(body: str | None = None) -> list[dict]:
    """[{name, kind, start, end}] of ranking updates that were released, newest first; end is None while one runs.
    Raises RuntimeError when the status page can't be read."""
    if body is None:
        r = fetch(STATUS, user_agent=UA)
        if r["status"] != 200:
            raise RuntimeError(f"Google's status page couldn't be read ({r['status'] or r['error']})")
        body = r["body"]
    out = []
    for i in json.loads(body):
        start = released(i) if i.get("service_name") == "Ranking" else None
        if start:
            name = i["external_desc"]
            kind = next((k for k in ("spam", "discover", "core") if k in name.lower()), "other")
            out.append({"name": name, "kind": kind, "start": start, "end": (i.get("end") or "")[:10] or None})
    return sorted(out, key=lambda u: u["start"], reverse=True)


def overlapping(updates: list[dict], start: date, end: date, settle: int = 7, kinds: tuple = ("core",)) -> list[dict]:
    """Updates that ran, or were still settling (Google says to wait a full week after one finishes), between two days."""
    hit = lambda u: date.fromisoformat(u["start"]) <= end and (u["end"] is None or date.fromisoformat(u["end"]) + timedelta(days=settle) >= start)
    return [u for u in updates if u["kind"] in kinds and hit(u)]


def parse_rss(body: str, source: str) -> list[dict]:
    out = []
    for it in ET.fromstring(body.encode("utf-8")).iter("item"):
        get = lambda tag: (it.findtext(tag) or "").strip()
        full = it.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or get("description")
        when = parsedate_to_datetime(get("pubDate")).date().isoformat()
        title = text_of(get("title"))
        # The documentation feed links every entry to the page's month, so its own id (or the title) tells them apart.
        out.append({"id": f"{source}:{get('guid') or get('link') + '#' + title}", "source": source, "date": when, "title": title, "text": text_of(full),
                    "url": get("link"), "links": links_of(full)})
    return out


def parse_changelog(body: str) -> list[dict]:
    """The crawling changelog has no feed: <h2>Month Year</h2>, then <dt>Month day</dt><dd><h3>title</h3>text</dd>."""
    out, year = [], None
    for m in re.finditer(r"(?s)<h2[^>]*>(?P<h2>.*?)</h2>|<dt[^>]*>(?P<dt>[^<]*)(?:</dt>)?\s*<dd[^>]*>(?P<dd>.*?)(?=<dt|</dl>|<h2)", body):
        if m["h2"] is not None:
            y = re.search(r"\b(20\d\d)\b", text_of(m["h2"]))
            year = int(y[1]) if y else year
            continue
        d = re.match(r"\s*([A-Z][a-z]+)\s+(\d{1,2})", m["dt"])
        if not d or d[1] not in MONTHS or not year:
            continue
        when = f"{year}-{MONTHS[d[1]]:02d}-{int(d[2]):02d}"
        parts = re.split(r"(?s)<h3[^>]*>(.*?)</h3>", m["dd"])
        for title, rest in zip(parts[1::2], parts[2::2]):
            t = text_of(title)
            out.append({"id": f"crawling:{when}:{t}", "source": "crawling", "date": when, "title": t, "text": text_of(rest),
                        "url": SOURCES["crawling"] + f"#{d[1].lower()}-{year}", "links": links_of(rest)})
    return out


PARSE = {"ranking": parse_ranking, "docs": lambda b: parse_rss(b, "docs"), "crawling": parse_changelog, "blog": lambda b: parse_rss(b, "blog")}


def read_all(get=None) -> tuple[list[dict], list[str]]:
    """(items newest first, problems). A source that can't be read, or suddenly has no entries, is a problem, never "no news"."""
    get = get or (lambda u: fetch(u, user_agent=UA, timeout=30))
    items, problems = [], []
    for name, url in SOURCES.items():
        r = get(url)
        if r["status"] != 200:
            problems.append(f"{name}: couldn't read {url} ({r['status'] or r['error']})")
            continue
        try:
            got = PARSE[name](r["body"])
        except Exception as e:  # one page changing its format must not hide the others
            problems.append(f"{name}: couldn't understand {url} ({type(e).__name__}: {e})")
            continue
        if not got:
            problems.append(f"{name}: no entries found at {url}; the page's format may have changed")
        items += got
    return sorted(items, key=lambda x: x["date"], reverse=True), problems


def new_items(items: list[dict], state: dict, today: date | None = None) -> list[dict]:
    """What isn't handled yet. The first time (no state for a source): the last 30 days."""
    today = today or date.today()
    since = (today - timedelta(days=FIRST_RUN_DAYS)).isoformat()
    seen = state.get("seen") or {}
    return [x for x in items if (x["id"] not in seen[x["source"]] if x["source"] in seen else x["date"] >= since)]


def state_path(a) -> Path:
    return Path(a.state) if a.state else clients_dir() / "google-watch.json"


def load_state(p: Path) -> dict:
    return read_json(p) if p.exists() else {}


def cmd_check(a) -> int:
    p = state_path(a)
    state = load_state(p)
    items, problems = read_all()
    news = new_items(items, state)
    shown: dict[str, list[str]] = {}
    for x in items:
        shown.setdefault(x["source"], []).append(x["id"])
    state["shown"], state["checked"] = shown, datetime.now().isoformat(timespec="seconds")
    write_json(p, state)
    if a.json:
        print(json.dumps({"new": news if a.full else [{**x, "text": x["text"][:600]} for x in news], "problems": problems}, indent=2, ensure_ascii=False))
    else:
        for x in news:
            t = x["text"] if a.full else x["text"][:600] + ("..." if len(x["text"]) > 600 else "")
            print(f"[{x['source']}] {x['date']}  {x['title']}\n  {t}\n  {x['url']}" + "".join(f"\n    {u}" for u in x.get("links", [])[:4]) + "\n")
        for w in problems:
            print("PROBLEM", w)
        print(f"NEW: {len(news)}")
    return 1 if len(problems) == len(SOURCES) else 0


def cmd_ack(a) -> int:
    p = state_path(a)
    state = load_state(p)
    if not state.get("shown"):
        print("Nothing to mark: run check first.")
        return 1
    # A source that couldn't be read last time keeps what was handled before.
    seen = state.setdefault("seen", {})
    for source, ids in state.pop("shown").items():
        seen[source] = list(dict.fromkeys(ids + seen.get(source, [])))[:1000]
    write_json(p, state)
    print("Marked as handled: " + ", ".join(f"{k} {len(v)}" for k, v in seen.items()))
    return 0


def cmd_updates(a) -> int:
    since = (date.today() - timedelta(days=a.days)).isoformat()
    ups = [u for u in ranking_updates() if u["end"] is None or u["end"] >= since]
    if a.json:
        print(json.dumps(ups, indent=2))
        return 0
    for u in ups:
        print(f"{u['name']}: {u['start']} to {u['end'] or 'now (still rolling out)'}")
    print("Don't compare a period that overlaps a core update, or that starts less than 7 days after one finished, with an earlier one.")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check", help="what's new since the last ack")
    c.add_argument("--full", action="store_true", help="whole text of each item")
    k = sub.add_parser("ack", help="mark what the last check showed as handled")
    u = sub.add_parser("updates", help="ranking updates with their dates")
    u.add_argument("--days", type=int, default=120)
    for p in (c, u):
        p.add_argument("--json", action="store_true")
    for p in (c, k):
        p.add_argument("--state", help="state file (default: google-watch.json in the client data folder)")
    for p, fn in ((c, cmd_check), (k, cmd_ack), (u, cmd_updates)):
        p.set_defaults(fn=fn)
    a = ap.parse_args()
    try:
        return a.fn(a)
    except RuntimeError as e:
        print(e)
        return 1


if __name__ == "__main__":
    sys.exit(main())
