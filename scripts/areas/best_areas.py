#!/usr/bin/env python3
"""Best areas to win: which ZIP codes around a business have the customers it wants (expensive homes, higher incomes,
most homeowners, older or newer homes), best fit first.

Offline: reads extension/lib/areas.txt (US Census Bureau, American Community Survey 5-year estimates) and towns.txt.
Same data and same math as the extension and the phone app (extension/lib/bestareas.js). Figures are OBSERVED census
estimates; the fit score is INFERRED: 50% how the area compares on the goal, 30% how many such homes, 20% how close.
It does not know where the business ranks: check those towns next (workflows/best-areas.md).

Usage:
  best_areas.py "York, PA"                                  # expensive homes within 25 miles
  best_areas.py "York, PA" --goal income --miles 40 --top 20
  best_areas.py "York, PA" --json best-areas.json           # input for growth_prompts.py
"""
from __future__ import annotations

import argparse
import math
import re
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import common  # noqa: E402

LIB = ROOT / "extension" / "lib"
MILE = 1.609344
FIELDS = ["zip", "name", "state", "lat", "lng", "pop", "income", "value", "owners", "h500", "i150", "built"]
GOALS = {
    "value": ("Expensive homes", lambda a: a["value"], lambda a: a["h500"]),
    "income": ("Higher incomes", lambda a: a["income"], lambda a: a["i150"]),
    "owners": ("Most homeowners", lambda a: a["owners"], lambda a: a["owners"]),
    "older": ("Older homes", lambda a: -a["built"] if a["built"] else None, lambda a: a["owners"]),
    "newer": ("Newer homes", lambda a: a["built"], lambda a: a["owners"]),
}


def km_between(a: dict, b: dict) -> float:
    la, lb = math.radians(a["lat"]), math.radians(b["lat"])
    h = math.sin((lb - la) / 2) ** 2 + math.cos(la) * math.cos(lb) * math.sin(math.radians(b["lng"] - a["lng"]) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def load_areas() -> tuple[list[dict], str]:
    text = (LIB / "areas.txt").read_text(encoding="utf-8")
    out = []
    for line in text.splitlines():
        if line and line[0] != "#":
            v = line.split("|")
            out.append({k: (x if i < 3 else float(x) if i < 5 else int(x) if x else None) for i, (k, x) in enumerate(zip(FIELDS, v))})
    years = re.search(r"areas, (\d{4}-\d{4})", text)
    return out, years.group(1) if years else ""


def locate(place: str) -> dict:
    """"York, PA" (or a ZIP code) -> { label, lat, lng }. Raises SystemExit in words when it isn't known."""
    place = place.strip()
    if re.fullmatch(r"\d{5}", place):
        a = next((x for x in load_areas()[0] if x["zip"] == place), None)
        if a:
            return {"label": f"{a['name']}, {a['state']}", "lat": a["lat"], "lng": a["lng"]}
    m = re.fullmatch(r"(.+?)[,\s]+([A-Za-z]{2})(?:\s+\d{5})?", place)
    if not m:
        raise SystemExit(f'Write the town as "Town, ST" (got "{place}").')
    norm = lambda s: re.sub(r"[^a-z0-9]+", " ", re.sub(r"\bsaint\b", "st", s.lower())).strip()  # noqa: E731
    want, st = norm(m[1].split(",")[-1]), m[2].upper()
    hits = []
    for line in (LIB / "towns.txt").read_text(encoding="utf-8").splitlines():
        v = line.split("|")
        if line[:1] != "#" and len(v) == 5 and v[1] == st and norm(v[0]) == want:
            hits.append((int(v[4]), {"label": f"{v[0]}, {st}", "lat": float(v[2]), "lng": float(v[3])}))
    if hits:
        return max(hits, key=lambda x: x[0])[1]
    near = [a for a in load_areas()[0] if a["state"] == st and norm(a["name"]) == want]
    if near:
        a = max(near, key=lambda x: x["pop"] or 0)
        return {"label": f"{a['name']}, {st}", "lat": a["lat"], "lng": a["lng"]}
    raise SystemExit(f'Could not find "{place}". Use a town in the United States written as "Town, ST", or a ZIP code.')


def places(values: list) -> list:
    """Each value's place among the others, 0 to 1 (ties share the middle). None stays None."""
    have = sorted(v for v in values if v is not None)
    first, last = {}, {}
    for i, v in enumerate(have):
        first.setdefault(v, i)
        last[v] = i
    n = len(have)
    return [None if v is None else 1 if n < 2 else (first[v] + last[v]) / 2 / (n - 1) for v in values]


def rank(areas: list[dict], home: dict, goal: str = "value", km: float = 25 * MILE) -> list[dict]:
    _, q, n = GOALS[goal]
    near = [{**a, "km": km_between(home, a)} for a in areas]
    near = [a for a in near if a["km"] <= km and q(a) is not None]
    qs, ns = places([q(a) for a in near]), places([n(a) for a in near])
    for a, x, y in zip(near, qs, ns):
        a["fit"] = math.floor(100 * (0.5 * x + 0.3 * (y or 0) + 0.2 * (1 - a["km"] / km)) + 0.5)
        a["label"] = f"{a['name']}, {a['state']}"
    near.sort(key=lambda a: (-a["fit"], a["km"], a["zip"]))
    for a in near:
        a["km"] = math.floor(a["km"] * 10 + 0.5) / 10
    return near


def usd(n) -> str:
    return "–" if n is None else "over $2M" if n >= 2_000_001 else f"${n / 1e6:.1f}M" if n >= 1e6 else f"${math.floor(n / 1000 + 0.5)}k"


def facts(a: dict, goal: str = "value") -> str:
    f = {"value": f"typical home {usd(a['value'])}", "h500": f"{a['h500']:,} homes over $500k" if a["h500"] is not None else "",
         "income": f"income {usd(a['income'])}" if a["income"] is not None else "",
         "i150": f"{a['i150']:,} households over $150k" if a["i150"] is not None else "",
         "owners": f"{a['owners'] or 0:,} owner-occupied homes", "built": f"typical home built {a['built']}" if a["built"] else ""}
    order = {"value": ["value", "h500", "income"], "income": ["income", "i150", "value"], "owners": ["owners", "value", "income"]}
    return ", ".join(x for x in (f[k] for k in order.get(goal, ["built", "owners", "value"])) if x)


def find(place: str, goal: str = "value", miles: float = 25, top: int = 15) -> dict:
    home, (areas, years) = locate(place), load_areas()
    ranked = rank(areas, home, goal, miles * MILE)
    if not ranked:
        raise SystemExit("No census figures in that circle. Try more miles.")
    return {"date": date.today().isoformat(), "goal": goal, "miles": miles, "years": years, "home": home, "total": len(ranked), "areas": ranked[:top]}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("place", help='home town, "York, PA", or a ZIP code')
    ap.add_argument("--goal", choices=list(GOALS), default="value", help="value: expensive homes (default)")
    ap.add_argument("--miles", type=float, default=25)
    ap.add_argument("--top", type=int, default=15)
    ap.add_argument("--json", metavar="FILE", help="also save the result, for growth_prompts.py")
    a = ap.parse_args()
    r = find(a.place, a.goal, a.miles, a.top)
    print(f"# Best areas within {a.miles:g} miles of {r['home']['label']}: {GOALS[a.goal][0].lower()}\n")
    print(f"{len(r['areas'])} of {r['total']} ZIP codes. US Census Bureau estimates {r['years']} (OBSERVED); fit out of 100 is INFERRED.\n")
    print("| # | Area | ZIP | Miles | Fit | Figures |\n|---|---|---|---|---|---|")
    for i, x in enumerate(r["areas"], 1):
        print(f"| {i} | {x['label']} | {x['zip']} | {x['km'] / MILE:.0f} | {x['fit']} | {facts(x, a.goal)} |")
    print("\nNot known from this: where the business ranks in these towns. Small ZIP codes are less exact.")
    if a.json:
        print(f"\n[saved: {common.write_json(Path(a.json), r)}]")
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    raise SystemExit(main())
