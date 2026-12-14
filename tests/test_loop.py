"""Tests for the SEO loop's opportunity finder (scripts/loop/seo_loop.py)."""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "loop"))

import seo_loop  # noqa: E402

CFG = {"min_impressions": 15, "service_terms": ["govee", "light", "christmas"]}
SITE = "https://example.com"


def row(query, page, impressions, clicks=0, position=20.0):
    return {"query": query, "page": SITE + page, "impressions": impressions, "clicks": clicks,
            "ctr": clicks / impressions if impressions else 0, "position": position}


class QuestionClusterTest(unittest.TestCase):
    def test_many_small_questions_on_one_page_are_flagged(self):
        qp = [row(q, "/guide", 3) for q in ("how to install on slanted soffit", "where do i start the run",
                                             "can you install without screws", "do they go under the eaves",
                                             "what ladder for a second story", "how far from the wall")]
        ops = seo_loop.find_opportunities(qp, [], [], CFG, {}, set())
        clusters = [o for o in ops if o["type"] == "question_cluster"]
        self.assertEqual(len(clusters), 1)
        self.assertEqual(clusters[0]["page"], "/guide")
        self.assertEqual(clusters[0]["impressions"], 18)

    def test_clicked_or_too_few_questions_are_not_flagged(self):
        few = [row(q, "/guide", 5) for q in ("how to a", "how to b", "how to c", "how to d")]
        clicked = [row(f"how to thing {i}", "/other", 4, clicks=2) for i in range(6)]
        ops = seo_loop.find_opportunities(few + clicked, [], [], CFG, {}, set())
        self.assertFalse([o for o in ops if o["type"] == "question_cluster"])

    def test_non_questions_and_big_queries_are_ignored(self):
        qp = [row(f"permanent lights town {i}", "/guide", 3) for i in range(8)] + [row("how to install", "/guide", 40)]
        ops = seo_loop.find_opportunities(qp, [], [], CFG, {}, set())
        self.assertFalse([o for o in ops if o["type"] == "question_cluster"])


class BrandCtrTest(unittest.TestCase):
    def test_brand_sitelink_impressions_are_not_a_ctr_gap(self):
        cfg = dict(CFG, brand_terms=["acme lights"])
        qp = [row("acme lights", "/services", 200, 1, 5.0), row("acme lights near me", "/services", 20, 0, 5.0)]
        page = {"page": SITE + "/services", "impressions": 230, "clicks": 1, "ctr": 1 / 230, "position": 5.0}
        self.assertFalse([o for o in seo_loop.find_opportunities(qp, [page], [], cfg, {}, set()) if o["type"] == "ctr_gap"])
        # Without brand_terms the same numbers look like a CTR problem.
        self.assertTrue([o for o in seo_loop.find_opportunities(qp, [page], [], CFG, {}, set()) if o["type"] == "ctr_gap"])

    def test_non_brand_ctr_gap_still_found(self):
        cfg = dict(CFG, brand_terms=["acme lights"])
        qp = [row("acme lights", "/cost", 10, 1, 3.0), row("install cost per foot", "/cost", 100, 0, 3.0)]
        page = {"page": SITE + "/cost", "impressions": 110, "clicks": 1, "ctr": 1 / 110, "position": 3.0}
        gaps = [o for o in seo_loop.find_opportunities(qp, [page], [], cfg, {}, set()) if o["type"] == "ctr_gap"]
        self.assertEqual(len(gaps), 1)
        self.assertEqual(gaps[0]["query"], "install cost per foot")
        self.assertEqual(gaps[0]["impressions"], 100)


class AiFollowupTest(unittest.TestCase):
    def test_followup_wording_is_detected(self):
        for q in ("can you show me a picture", "show me a photo", "how much would this cost?", "any pictures",
                  "can i see more pics of it", "for the garage door", "a real image"):
            self.assertTrue(seo_loop.is_ai_followup(q, CFG["service_terms"]), q)

    def test_real_searches_are_not_followups(self):
        for q in ("govee light installation cost", "christmas lights near me", "how do govee lights attach to house",
                  "show me a picture of govee lights on a brick house", "permanent lights york pa"):
            self.assertFalse(seo_loop.is_ai_followup(q, CFG["service_terms"]), q)

    def test_followups_grouped_by_page_and_never_actionable(self):
        qp = [row("can you show me a picture", "/cost", 2), row("any pictures", "/cost", 1), row("show me a photo", "/york", 5)]
        groups = seo_loop.ai_followups(qp, CFG)
        self.assertEqual([g["page"] for g in groups], ["/york", "/cost"])
        ops = seo_loop.find_opportunities(qp, [], [], CFG, {}, set())
        self.assertFalse(ops)


if __name__ == "__main__":
    unittest.main()
