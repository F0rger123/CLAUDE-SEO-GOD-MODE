"""The Google watcher (scripts/google_watch.py): what counts as news, and never losing any. No network.

Run: python -m unittest tests.test_google_watch
"""
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import date
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "scripts" / "loop")]
import google_watch as gw  # noqa: E402
import seo_loop  # noqa: E402

up = lambda when, text: {"when": when + "T10:00:00+00:00", "text": text}
STATUS = [
    {"id": "jan", "service_name": "Ranking", "external_desc": "January 2027 core update", "begin": "2026-12-16T18:00:00+00:00", "uri": "incidents/jan",
     "updates": [up("2026-12-16", "Preannounced the January 2027 core update. This update is scheduled to be released in January 2027.")]},
    {"id": "dec", "service_name": "Ranking", "external_desc": "December 2026 core update", "begin": "2026-11-24T15:02:00+00:00", "end": "2026-12-18T10:10:00+00:00", "uri": "incidents/dec",
     "updates": [up("2026-12-18", "The rollout was complete as of December 18, 2026."), up("2026-12-16", "Released the December 2026 core update on December 2, 2026."), up("2026-11-24", "Preannounced the December 2026 core update")]},
    {"id": "spam", "service_name": "Ranking", "external_desc": "December 2026 spam update", "begin": "2026-12-08T08:29:00+00:00", "end": "2026-12-09T12:45:00+00:00", "uri": "incidents/spam",
     "updates": [up("2026-12-09", "The rollout was complete"), up("2026-12-08", "Released the December 2026 spam update <https://x>. The rollout may take a few days.")]},
    {"id": "serv", "service_name": "Serving", "external_desc": "Serving issue", "begin": "2026-02-25T03:55:00+00:00", "updates": [up("2026-02-25", "Fixed")]},
]
RSS = """<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<item><title>Updated A &amp;amp; B</title><link>https://developers.google.com/search/updates#december-2026</link><guid>2026-12-11-A</guid><pubDate>Fri, 11 Dec 2026 00:00:00 +0000</pubDate>
<description>&lt;p&gt;&lt;b&gt;What&lt;/b&gt;: See &lt;a href="/search/docs/x"&gt;x&lt;/a&gt;&lt;/p&gt;</description></item>
<item><title>Second the same day</title><link>https://developers.google.com/search/updates#december-2026</link><guid>2026-12-11-B</guid><pubDate>Fri, 11 Dec 2026 00:00:00 +0000</pubDate><description>b</description></item>
</channel></rss>"""
CHANGELOG = """<h2 id="december-2026" data-text="December 2026">December 2026</h2><dl><dt>December 4</dt><dd><h3 id="a">Moved <code>X</code></h3><p>What: moved.</p></dd>
<dt>December 2</dt><dd><h3>First</h3><p>one</p><h3>Second</h3><p>two</p></dd></dl><h2 id="november-2026">November 2026</h2><dl><dt>November 27</dt><dd><h3>Old</h3><p>o</p></dd></dl>"""
PAGES = {"ranking": json.dumps(STATUS), "docs": RSS, "blog": RSS, "crawling": CHANGELOG}


def get(broken=()):
    return lambda url: next(({"status": 500 if k in broken else 200, "body": PAGES[k], "error": None} for k, u in gw.SOURCES.items() if u == url))


class Reading(unittest.TestCase):
    def test_every_source_is_understood(self):
        items, problems = gw.read_all(get())
        self.assertEqual(problems, [])
        by = lambda s: [x for x in items if x["source"] == s]
        self.assertEqual([(x["date"], x["title"]) for x in by("crawling")], [("2026-12-04", "Moved X"), ("2026-12-02", "First"), ("2026-12-02", "Second"), ("2026-11-27", "Old")])
        self.assertEqual(len({x["id"] for x in by("docs")}), 2, "two changes on one day are two items")
        self.assertEqual(by("docs")[0]["links"], ["https://developers.google.com/search/docs/x"])
        self.assertEqual({x["phase"] for x in by("ranking")}, {"announced", "finished"})

    def test_a_page_that_fails_or_changes_format_is_a_problem_not_silence(self):
        _, problems = gw.read_all(get(broken=("docs",)))
        self.assertEqual(len(problems), 1)
        with mock.patch.dict(PAGES, {"crawling": "<html>new design</html>"}):
            _, problems = gw.read_all(get())
        self.assertIn("format may have changed", problems[0])

    def test_release_date_is_not_the_announcement(self):
        ups = {u["name"]: u for u in gw.ranking_updates(json.dumps(STATUS))}
        self.assertEqual((ups["December 2026 core update"]["start"], ups["December 2026 core update"]["end"]), ("2026-12-02", "2026-12-18"))
        self.assertNotIn("January 2027 core update", ups)
        self.assertEqual(ups["December 2026 spam update"]["kind"], "spam")

    def test_overlap_includes_the_week_after(self):
        ups = gw.ranking_updates(json.dumps(STATUS))
        hit = lambda a, b: [u["name"] for u in gw.overlapping(ups, date.fromisoformat(a), date.fromisoformat(b))]
        self.assertEqual(hit("2026-12-24", "2027-01-10"), ["December 2026 core update"])
        self.assertEqual(hit("2026-12-26", "2027-01-10"), [])
        self.assertEqual(hit("2026-11-01", "2026-12-01"), [])


class State(unittest.TestCase):
    def run_cmd(self, fn, path, broken=(), **kw):
        out = StringIO()
        with mock.patch.object(gw, "fetch", lambda u, **_: get(broken)(u)), redirect_stdout(out):
            fn(SimpleNamespace(state=str(path), json=True, full=False, **kw))
        return out.getvalue()

    def test_news_stays_news_until_marked_and_a_failed_source_keeps_its_place(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "s.json"
            new = lambda **k: len(json.loads(self.run_cmd(gw.cmd_check, p, **k))["new"])
            with mock.patch.object(gw, "date", wraps=date) as fake:
                fake.today.return_value = date(2026, 12, 30)
                first = new()
                self.assertGreater(first, 0)
                self.assertEqual(new(), first, "looking doesn't mark anything as handled")
                self.run_cmd(gw.cmd_ack, p)
                self.assertEqual(new(), 0)
                self.assertEqual(new(broken=("docs",)), 0)
                self.run_cmd(gw.cmd_ack, p)
                self.assertEqual(new(), 0, "a source that failed once isn't all new again")


class Loop(unittest.TestCase):
    """The SEO loop learns nothing from a period a core update moved."""

    def evaluate(self, updates, changed="2026-10-01"):
        with tempfile.TemporaryDirectory() as d:
            st = Path(d)
            m = lambda c, i: {"clicks": c, "impressions": i, "ctr": c / i, "position": 5.0}
            (st / "history.jsonl").write_text(json.dumps({"id": "x", "date": changed, "page": "/a", "type": "title", "opportunity": None, "before": m(10, 500), "outcome": None}) + "\n", encoding="utf-8")
            side = {"side_effect": updates} if isinstance(updates, Exception) else {"return_value": updates}
            with mock.patch.object(seo_loop, "load_config", return_value={"_state": st, "evaluate_after_days": 28, "window_days": 28}), \
                    mock.patch.object(seo_loop, "page_metrics", return_value=m(40, 600)), mock.patch.object(seo_loop, "ranking_updates", **side), redirect_stdout(StringIO()):
                seo_loop.cmd_evaluate(SimpleNamespace(config="x"))
            learn = st / "learnings.json"
            return json.loads((st / "history.jsonl").read_text(encoding="utf-8").splitlines()[0])["outcome"], (json.loads(learn.read_text(encoding="utf-8")) if learn.exists() else {})

    def test_outcomes(self):
        out, learn = self.evaluate([])
        self.assertEqual((out, learn["title"]["wins"]), ("win", 1))
        out, learn = self.evaluate([{"name": "October 2026 core update", "kind": "core", "start": "2026-10-10", "end": "2026-10-20"}])
        self.assertEqual(out, "confounded")
        self.assertEqual(learn.get("title", {}).get("wins", 0), 0)
        self.assertEqual(self.evaluate([{"name": "s", "kind": "spam", "start": "2026-10-10", "end": "2026-10-12"}])[0], "win")
        self.assertIsNone(self.evaluate(RuntimeError("status page down"))[0], "waits when Google's page can't be read")


if __name__ == "__main__":
    unittest.main()
