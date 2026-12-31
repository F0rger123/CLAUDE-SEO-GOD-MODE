"""Best areas and the two prompts (offline). The finder must give the same answer as extension/lib/bestareas.js."""
import csv
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "areas"))
import best_areas as B  # noqa: E402
import growth_prompts as G  # noqa: E402

JS = """import fs from "node:fs"; globalThis.fetch = async (u) => new Response(fs.readFileSync(new URL(u), "utf8"));
const { findBest, factsOf } = await import(process.argv[1]); const out = [];
for (const [home, goal, miles] of JSON.parse(process.argv[2])) { const r = await findBest({ home, goal, miles }); out.push([r.total, r.areas.map((a) => [a.zip, a.fit, a.km, factsOf(a, goal)])]); }
console.log(JSON.stringify(out));"""


class BestAreas(unittest.TestCase):
    def test_expensive_homes_near_york(self):
        r = B.find("York, PA")
        self.assertEqual(r["areas"][0]["label"], "Parkton, MD")
        self.assertTrue(all(a["km"] <= 25 * B.MILE + 0.1 for a in r["areas"]))
        fits = [a["fit"] for a in r["areas"]]
        self.assertEqual(fits, sorted(fits, reverse=True))

    def test_post_office_names(self):
        names = {a["zip"]: a["name"] for a in B.load_areas()[0]}
        self.assertEqual([names[z] for z in ("17402", "17055", "21131", "01001")], ["York", "Mechanicsburg", "Phoenix", "Agawam"])

    def test_zip_as_home_and_unknown_town(self):
        self.assertEqual(B.locate("17402")["label"], "York, PA")
        with self.assertRaises(SystemExit):
            B.locate("Nowhereville, PA")

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_same_answer_as_the_app(self):
        cases = [["York, PA", "value", 25], ["York, PA", "income", 40], ["Phoenix, AZ", "older", 25], ["Austin, TX", "newer", 60], ["Hanover, PA", "owners", 10]]
        js = subprocess.run(["node", "--input-type=module", "-e", JS, (ROOT / "extension/lib/bestareas.js").as_uri(), json.dumps(cases)], capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(js.returncode, 0, js.stderr)
        for case, (total, areas) in zip(cases, json.loads(js.stdout)):
            r = B.find(*case)
            self.assertEqual(r["total"], total, case)
            self.assertEqual([[a["zip"], a["fit"], a["km"], B.facts(a, case[1])] for a in r["areas"]], areas, case)


class Prompts(unittest.TestCase):
    def setUp(self):
        self.best = B.find("York, PA")
        self.d = {"name": "Example Lighting", "site": "https://example.com", "home": "York, PA", "services": ["Outdoor lighting"], "rating": None, "best": self.best, "ranks": {}}

    def test_unknown_is_said_not_guessed(self):
        self.assertIn("Not measured yet (UNKNOWN)", G.website_prompt(self.d))
        a = G.area_prompt(self.d)
        self.assertIn("Not checked yet (UNKNOWN)", a)
        self.assertIn("Parkton, MD 21120", a)
        self.assertNotIn("not on page one", a)

    def test_a_perfect_site_still_gets_a_plan(self):
        self.d["rating"] = {"date": "2026-12-31", "scores": {"overall": 99, "seo": 99, "aeo": 98, "geo": 100}, "top_fixes": []}
        w = G.website_prompt(self.d)
        self.assertIn("Every measured check passes", w)
        self.assertIn("One strong page for each core service (Outdoor lighting)", w)

    def test_ranks_csv(self):
        with tempfile.TemporaryDirectory() as t:
            f = Path(t) / "ranks.csv"
            with open(f, "w", newline="", encoding="utf-8") as h:
                csv.writer(h).writerows([["town", "rank", "above"], ["York, PA", "1", "x"], ["Parkton, MD", "", ""], ["Hershey, PA", "#5", "Rival Co"]])
            self.d["ranks"] = G.read_ranks(str(f))
        a = G.area_prompt(self.d)
        self.assertIn("Parkton, MD: not on page one", a)
        self.assertIn("Hershey, PA: #5. Above it: Rival Co", a)
        self.assertIn("Top 3 now, so be careful with anything that mentions them: York, PA", a)


if __name__ == "__main__":
    unittest.main()
