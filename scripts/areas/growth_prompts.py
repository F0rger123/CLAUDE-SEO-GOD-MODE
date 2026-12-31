#!/usr/bin/env python3
"""Two complete, ready-to-paste prompts from what was measured: one for the website in general, one for the areas.

  website-prompt.md   what the rating found, then the plan for service pages, proof, AI answers and links
  area-prompt.md      the best areas (best_areas.py), where the business ranks now, then what to do town by town

Only facts from the files given go in; anything missing is written as "not measured". The extension and phone app build
the same prompts from their own scans (extension/lib/growth.js).

Usage:
  growth_prompts.py --name "Example Roofing" --site https://example.com --home "York, PA" \\
      --service "Roof replacement" --service "Roof repair" \\
      --rating seo-rating-example.com/rating.json --areas best-areas.json --ranks ranks.csv --out ./prompts

ranks.csv (optional, from a rank check): columns town, rank, and optionally above. An empty rank means it was searched
and not found. A town that isn't in the file is "not checked".
"""
from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402
from best_areas import GOALS, MILE, facts, find  # noqa: E402

RULES = """RULES
- Every fact must come from the website or from me. Anything else gets [CONFIRM: ...]. Never invent reviews, jobs, prices, years, licences or awards.
- No doorway pages: a page that is the same as another with the town name swapped breaks Google's rules and can hurt the whole site.
- Never write about income, home values or what kind of people live in a place, and never turn anyone away because of where they live.
- Don't buy reviews or links. Don't promise rankings.
- Don't publish, deploy or edit a live site or a business listing without my yes. Show me each change first.
- Keep every address that works. If one must change, redirect it to its closest replacement."""
PROTECT = "PROTECT WHAT WORKS\n- Don't delete, rename or move a page, or change the title or main heading of a page that's winning. Add to it.\n- Keep the name, address and phone the same everywhere. Don't add an address where there is no real office."
END = "Finish with: what you changed (page by page), what you checked on the live site, and what I still have to do by hand."


def about(d: dict) -> str:
    return (f"Business: {d['name']} ({d['site']}).\nServices: {', '.join(d['services']) or '[CONFIRM: the services it offers]'}. "
            f"Based in: {d['home'] or '[CONFIRM: town]'}.")


def numbered(xs: list[str]) -> str:
    return "\n".join(f"{i}. {x}" for i, x in enumerate(xs, 1))


def website_prompt(d: dict) -> str:
    r = d.get("rating")
    if r:
        s, fixes = r["scores"], r.get("top_fixes") or []
        facts_ = f"WEBSITE CHECKS ({r['date']}: overall {s['overall']}, SEO {s['seo']}, answer engines {s['aeo']}, AI search {s['geo']})\n"
        facts_ += "\n".join(f"{i}. {f['tip']} [+{f.get('gain', 0)}] ({f['tag']}: {f['detail']})" + (f"\n   Pages: {', '.join(f['pages'][:8])}" if f.get("pages") else "")
                            for i, f in enumerate(fixes, 1)) or "Every measured check passes. The technical side isn't what holds this site back, so spend the time on the plan below."
    else:
        fixes, facts_ = [], "WEBSITE CHECKS\nNot measured yet (UNKNOWN)."
    svc = f" ({', '.join(d['services'][:8])})" if d["services"] else ""
    plan = ["Look before you change anything. List every page, what it's for and the one search it should answer. Tell me which services have no page and which pages compete for the same search."]
    if fixes:
        plan.append("Fix the checks above, in order. Do the safe, factual ones now; ask me before the rest.")
    plan += [
        f"One strong page for each core service{svc}. Improve the page that exists; add one only where there is none. Each says what's included, how it works, how pricing works [CONFIRM], where it's done, what makes it different, real photos of jobs, questions customers ask with short answers, and one clear way to call or book near the top.",
        "Show proof. Add finished jobs (photos, what was done, the town, the result) to a projects section and link each from its service page. Put real reviews, licences, insurance and guarantees where people decide [CONFIRM each].",
        "Make it easy to quote for AI answers. Under each main question, a plain answer of one to three sentences, then the detail. Say who the business is, what it does and where in the same words on the homepage, the about page and the LocalBusiness schema.",
        "Link the pages together: homepage to each service, services to related jobs, jobs back to the service. Keep the sitemap and schema matching what's on the pages.",
        "Check it as a customer on a phone: can I tell what it does, where, and how to call within five seconds? Fix what gets in the way.",
    ]
    return f"Make this website bring in more customers from Google and from AI answers (ChatGPT, Google AI Overviews, Perplexity). You have the website's code open.\n\n{about(d)}\n\n{facts_}\n\nNOT MEASURED HERE (UNKNOWN, don't guess): real clicks and searches (Search Console), backlinks, what AI assistants answer.\n\nTHE PLAN, IN ORDER\n{numbered(plan)}\n\n{PROTECT}\n\n{RULES}\n\n{END}\n"


def standing(d: dict, label: str) -> str:
    r = d["ranks"].get(label.lower())
    return "not checked yet" if r is None else f"#{r['rank']}" if r["rank"] else "searched, not on page one"


def area_prompt(d: dict) -> str:
    best, parts = d.get("best"), []
    if best:
        parts.append(f"THE AREAS I WANT MOST ({GOALS[best['goal']][0].lower()} within {best['miles']:g} miles of {best['home']['label']}; US Census Bureau estimates {best['years']})\n"
                     + "\n".join(f"{i}. {a['label']} {a['zip']}: {facts(a, best['goal'])}. {a['km'] / MILE:.0f} mi away. On Google: {standing(d, a['label'])}. Fit {a['fit']}/100." for i, a in enumerate(best["areas"][:10], 1))
                     + "\nHow to use this: it decides where to work first and which jobs to show, not what the pages say about people. Show the size and quality of work these homes need: larger projects, materials, design help, warranty, tidy crews [CONFIRM each].")
    if d["ranks"]:
        rows = sorted(d["ranks"].values(), key=lambda r: r["rank"] or 999)
        parts.append("WHERE IT RANKS NOW (OBSERVED)\n" + "\n".join(f"- {r['town']}: {'#' + str(r['rank']) if r['rank'] else 'not on page one'}{'. Above it: ' + r['above'] if r['above'] and r['rank'] != 1 else ''}" for r in rows))
    else:
        parts.append("WHERE IT RANKS NOW\nNot checked yet (UNKNOWN). Check these towns first; don't guess.")
    first = [r["town"] for r in d["ranks"].values() if r["rank"] and r["rank"] <= 3]
    order = list(dict.fromkeys(a["label"] for a in (best or {}).get("areas", []) if a["label"] not in first))[:6]
    plan = [
        "Find what the website already says about each place. Search the pages, titles, schema and sitemap for every town above. List: has its own page, only mentioned, or not there.",
        f"Work in this order: {', '.join(order) if order else 'closest towns first'}. Do two towns at a time, then stop and show me.",
        "For each one, ask me first: jobs done there (what, when, which neighbourhood), photos I can use, a customer who agreed to be quoted, and anything local that changes the work. If I can't give you anything real, don't make a page. Mention the town where it's true and move on.",
        "If a page for the town exists, improve that one. If not, and I gave you real details, add one page: the service and the town in the title and main heading in natural words, a direct answer (what we do there, how to book), the real job with photos, how pricing works [CONFIRM], local questions with short answers, and a way to call. It must be impossible to reuse for another town.",
        'Connect it: link from the homepage or a "where we work" page and from the matching service page, add it to the sitemap, and add the town to areaServed in the LocalBusiness schema only if it\'s really served.',
        "Give me my own list: towns to add as service areas in the Google Business Profile (up to 20), a short Google post for each town with a real job, a review request I can text to customers there, and two or three local places that could truly link to us.",
        "Tell me honestly which towns are too far for the map box. Google ranks the map mostly by distance, so for those aim for the ordinary results.",
    ]
    keep = f"\n- Top 3 now, so be careful with anything that mentions them: {', '.join(first[:15])}." if first else ""
    return f"Get this business found in more of the towns it wants to work in, on Google and Google Maps, without losing the towns where it already leads. You have the website's code open.\n\n{about(d)}\n\n" + "\n\n".join(parts) + f"\n\nTHE PLAN, IN ORDER\n{numbered(plan)}\n\n{PROTECT}{keep}\n\n{RULES}\n\n{END}\n"


def read_ranks(path: str | None) -> dict:
    if not path:
        return {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        out = {}
        for row in csv.DictReader(f):
            raw = (row.get("rank") or "").strip().lstrip("#")
            if row.get("town"):
                out[row["town"].strip().lower()] = {"town": row["town"].strip(), "rank": int(raw) if raw.isdigit() else None, "above": (row.get("above") or "").strip()}
        return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--name", required=True)
    ap.add_argument("--site", required=True)
    ap.add_argument("--home", default="", help='"Town, ST"')
    ap.add_argument("--service", action="append", default=[], help="repeat for each service")
    ap.add_argument("--rating", help="rating.json from rate_site.py")
    ap.add_argument("--areas", help="JSON from best_areas.py --json; without it, found from --home")
    ap.add_argument("--goal", choices=list(GOALS), default="value")
    ap.add_argument("--miles", type=float, default=25)
    ap.add_argument("--ranks", help="CSV: town, rank, above")
    ap.add_argument("--out", default="prompts")
    a = ap.parse_args()
    best = common.read_json(Path(a.areas)) if a.areas else find(a.home, a.goal, a.miles) if a.home else None
    d = {"name": a.name, "site": a.site, "home": a.home or (best or {}).get("home", {}).get("label", ""), "services": a.service,
         "rating": common.read_json(Path(a.rating)) if a.rating else None, "best": best, "ranks": read_ranks(a.ranks)}
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    for name, text in (("website-prompt.md", website_prompt(d)), ("area-prompt.md", area_prompt(d))):
        (out / name).write_text(text, encoding="utf-8")
        print(f"Wrote {out / name} ({len(text):,} characters)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
