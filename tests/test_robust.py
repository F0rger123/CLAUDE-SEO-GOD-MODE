"""Things a real website throws at the scripts: broken links, bad headers, image sitemaps, redirects to files, bare domains."""
import json
import re
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "scripts/crawling"), str(ROOT / "scripts/reporting"),
                str(ROOT / "scripts/loop"), str(ROOT / "scripts/ai_answer")]
import common  # noqa: E402

PAGE = """<html lang=en><head><title>Acme Painting in York</title></head><body><h1>Acme</h1><a href="http://[your-site]/x">bad</a>
<a href="/about">About</a><p>Acme paints houses in York.</p></body></html>"""


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        host = f"http://127.0.0.1:{self.server.server_port}"
        ua = self.headers.get("User-Agent", "")
        if self.path == "/to-file":
            self.send_response(302); self.send_header("Location", "file:///etc/hosts"); self.end_headers(); return
        code, ctype, body = 200, "text/html; charset=utf8mb4", PAGE
        if self.server.block and "AgencyZeroSEO" in ua and self.path != "/robots.txt":
            code, body = 403, "no"
        elif self.path == "/robots.txt":
            ctype, body = "text/plain", f"User-agent: *\nAllow: /\nSitemap: {host}/sitemap.xml"
        elif self.path == "/sitemap.xml":
            ctype = "application/xml"
            body = ('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">'
                    f"<url><loc>{host}/</loc><image:image><image:loc>{host}/a.jpg</image:loc></image:image></url>"
                    f"<url><loc>{host}/café</loc></url></urlset>")
        raw = body.encode("utf-8")
        self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(raw)))
        self.end_headers(); self.wfile.write(raw)

    def log_message(self, *a):
        pass


def serve(block=False):
    s = HTTPServer(("127.0.0.1", 0), Site)
    s.block = block
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_port}"


class Robust(unittest.TestCase):
    def test_broken_link_and_charset_do_not_crash_the_crawl(self):
        s, url = serve()
        with tempfile.TemporaryDirectory() as d:
            r = subprocess.run([sys.executable, str(ROOT / "scripts/crawling/crawl.py"), url, "--seed-sitemap", url + "/sitemap.xml",
                                "--delay", "0", "--out", d], capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(r.returncode, 0, r.stderr[-600:])
            pages = {p["url"]: p["status"] for p in json.loads((Path(d) / "crawl.json").read_text(encoding="utf-8"))["pages"]}
        s.shutdown()
        self.assertNotIn(url + "/a.jpg", pages, "a picture in the sitemap is not a page")
        self.assertEqual(pages.get(url + "/café"), 200)

    def test_redirect_to_a_file_is_refused(self):
        s, url = serve()
        r = common.fetch(url + "/to-file")
        s.shutdown()
        self.assertIsNone(r["status"])
        self.assertEqual(r["body"], "")

    def test_site_that_blocks_the_crawler_gets_no_score(self):
        s, url = serve(block=True)
        with tempfile.TemporaryDirectory() as d:
            r = subprocess.run([sys.executable, str(ROOT / "scripts/rate_site.py"), url, "--delay", "0", "--out", d],
                               capture_output=True, text=True, encoding="utf-8")
        s.shutdown()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("Cannot rate", r.stderr)

    def test_bare_domains(self):
        self.assertEqual(common.site_arg("example.com"), "https://example.com/")
        self.assertEqual(common.site_arg("httpbin.org"), "https://httpbin.org/")
        self.assertEqual(common.site_arg("http://example.com/a"), "http://example.com/a")

    def test_faq_text_with_curly_quotes_matches(self):
        import answer_check
        self.assertEqual(answer_check.plain_text("What’s  included ?"), answer_check.plain_text("what's included?"))

    def test_same_local_types_in_python_and_javascript(self):
        js = (ROOT / "extension/lib/pyparse.js").read_text(encoding="utf-8")
        block = js[js.index("LOCAL_TYPES = new Set(["):]
        names = set(re.findall(r'"(\w+)"', block[: block.index("]")]))
        self.assertEqual(names, common.LOCAL_TYPES)
        self.assertTrue({"HousePainter", "Attorney", "MovingCompany"} <= names)

    def test_compare_periods_adds_up_and_takes_an_empty_period(self):
        with tempfile.TemporaryDirectory() as d:
            cur, prev = Path(d) / "cur.csv", Path(d) / "prev.csv"
            cur.write_text("query,page,clicks,impressions,position\na,/1,10,100,2\na,/2,5,100,4\n", encoding="utf-8")
            prev.write_text("query,page,clicks,impressions,position\n", encoding="utf-8")
            r = subprocess.run([sys.executable, str(ROOT / "scripts/reporting/compare_periods.py"), str(prev), str(cur), "--out", str(Path(d) / "o.json")],
                               capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(r.returncode, 0, r.stderr)
            o = json.loads((Path(d) / "o.json").read_text(encoding="utf-8"))
        self.assertEqual(o["totals"]["clicks"]["current"], 15)
        self.assertEqual(o["winners"][0]["pos_cur"], 3.0)

    def test_loop_ignores_chance_and_single_rivals(self):
        import compete
        import seo_loop
        m = lambda c, i, p=8.0: {"clicks": c, "impressions": i, "ctr": c / i, "position": p}
        self.assertEqual(seo_loop.judge(m(0, 30), m(1, 30)), "flat")
        self.assertEqual(seo_loop.judge(m(1, 400), m(0, 400)), "flat")
        self.assertEqual(seo_loop.judge(m(10, 400), m(25, 420)), "win")
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "competitors.json").write_text(json.dumps({"date": common.today(), "question_gaps": [
                {"question": "how long does it take", "competitors": 1}, {"question": "do you do repairs", "competitors": 2}], "topic_gaps": []}), encoding="utf-8")
            self.assertEqual([o["query"] for o in compete.loop_opportunities(Path(d))], ["do you do repairs"])


if __name__ == "__main__":
    unittest.main()
