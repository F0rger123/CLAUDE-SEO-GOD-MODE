"""Search Console alerts (scripts/integrations/gsc.py): real changes only. Run: python -m unittest tests/test_gsc_alerts.py"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "integrations"))
import gsc  # noqa: E402

T = lambda c, i=1000: {"clicks": c, "impressions": i}
R = lambda c, i, p: {"clicks": c, "impressions": i, "position": p}


class Alerts(unittest.TestCase):
    def test_small_counts_bouncing_are_quiet(self):
        self.assertEqual(gsc.find_alerts((T(20), T(26), True), {}, {"/a": (R(3, 9, 2), R(8, 9, 2))}), [])

    def test_a_real_drop_names_the_page(self):
        out = gsc.find_alerts((T(60), T(120), True), {}, {"/a": (R(10, 90, 5), R(60, 90, 3)), "/new": (R(5, 9, 5), None)})
        self.assertEqual([k for k, _ in out], ["alert", "alert"])
        self.assertIn("/a (60 to 10)", out[1][1])

    def test_no_comparison_without_a_full_period_before(self):
        self.assertEqual(gsc.find_alerts((T(1), T(90), False), {"q": (R(0, 25, 19), R(5, 40, 3))}, {}), [])

    def test_searches_that_fell_and_that_are_close(self):
        out = gsc.find_alerts((T(50), T(50), True), {"q": (R(1, 60, 9.5), R(5, 80, 4)), "gone": (None, R(1, 30, 5))}, {})
        self.assertEqual([k for k, _ in out], ["alert", "do"])

    def test_sitemap_errors(self):
        self.assertIn("2 error", gsc.find_alerts((T(1), T(1), True), {}, {}, [("/s.xml", 2)])[0][1])


if __name__ == "__main__":
    unittest.main()
