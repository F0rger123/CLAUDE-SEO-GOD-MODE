"""Regression tests for the accuracy fixes on the skill side (mirrors extension/tests/accuracy.test.mjs).

Run: python -m unittest tests/test_accuracy.py      (no internet needed)
Each test is a case that used to give a wrong answer: a fail where the truth was "unknown", or a wrong number.
"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "scripts" / "business"))
import common  # noqa: E402
import rate_site  # noqa: E402
import business_audit  # noqa: E402


class RobotsDirectives(unittest.TestCase):
    def test_whole_directives(self):
        self.assertFalse(common.is_noindex("index, follow, max-image-preview:none"))
        self.assertTrue(common.is_noindex("noindex, nofollow"))
        self.assertTrue(common.is_noindex("none"))
        self.assertTrue(common.is_noindex("googlebot: noindex"))
        self.assertTrue(common.is_nosnippet("max-snippet : 0"))
        self.assertFalse(common.is_nosnippet("max-snippet:50"))
        self.assertFalse(common.is_nosnippet("index"))

    def test_robots_no_answer_is_unknown(self):
        rb = common.Robots.from_response({"status": None, "body": ""})
        self.assertTrue(rb.unknown)
        self.assertTrue(rb.can_fetch("Googlebot", "https://example.com/"))   # crawl as if allowed
        self.assertFalse(common.Robots.from_response({"status": 404, "body": ""}).unknown)
        self.assertFalse(common.Robots.from_response({"status": 503, "body": ""}).can_fetch("Googlebot", "https://example.com/"))


class Challenge(unittest.TestCase):
    def test_bot_check_pages(self):
        self.assertEqual(common.bot_challenge(403, {}, "<title>Just a moment...</title>"), "Cloudflare bot check")
        self.assertEqual(common.bot_challenge(200, {"cf-mitigated": "challenge"}, ""), "Cloudflare bot check")
        self.assertEqual(common.bot_challenge(403, {}, "<title>Sucuri WebSite Firewall - Access Denied</title>"), "Sucuri firewall")
        self.assertIsNone(common.bot_challenge(200, {}, "<title>Summit Ridge Roofing</title><p>Just a moment of your time</p>"))


class Names(unittest.TestCase):
    def test_name_core(self):
        self.assertEqual(rate_site.name_core("Summit Ridge Roofing, LLC"), "summit ridge roofing")
        self.assertEqual(rate_site.name_core("Joe's Pizza Co."), "joes pizza")

    def test_locality(self):
        self.assertEqual(rate_site.locality_of("123 Main St, York, PA"), "123 Main St, York, PA")
        self.assertEqual(rate_site.locality_of([{"addressLocality": "York"}]), "York")
        self.assertEqual(rate_site.locality_of(None), "")

    def test_phone_needs_its_own_start(self):
        self.assertEqual(rate_site.PHONE_RE.findall("Order 98717-555-0142"), [])
        self.assertEqual(len(rate_site.PHONE_RE.findall("Call (717) 555-0142")), 1)

    def test_waf_probe_skips_search_engine_spoofs(self):
        self.assertNotIn("Googlebot", rate_site.AI_PROBE)
        self.assertNotIn("Bingbot", rate_site.AI_PROBE)
        self.assertIn("GPTBot", rate_site.AI_PROBE)


class BusinessScore(unittest.TestCase):
    def test_unread_profile_search_is_unknown(self):
        self.assertEqual(business_audit.parts_from({"profile": {"found": False}})["profile"], 0)
        self.assertIsNone(business_audit.parts_from({"profile": {"found": False, "read": False}})["profile"])


if __name__ == "__main__":
    unittest.main()
