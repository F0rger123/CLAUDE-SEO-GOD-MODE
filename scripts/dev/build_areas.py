#!/usr/bin/env python3
"""Build extension/lib/areas.txt: income, home values and owner-occupied homes for every US ZIP code area.

Sources (no key needed):
- US Census Bureau, American Community Survey 5-year estimates, read through Census Reporter's API.
- US Census Bureau TIGERweb, for where each ZIP code area and each town is.
- SimpleMaps US ZIP codes (CC BY 4.0) through Opendatasoft, for the post office name people use ("York" for 17402).
  A ZIP it doesn't have is named after the nearest town.

Run once a year, after the new estimates come out (usually December or January):
    python scripts/dev/build_areas.py
One area per line: zip|town|state|lat|lng|people|median household income|median home value|owner-occupied
homes|owner-occupied homes worth $500,000 or more|households earning $150,000 or more|median year built. An empty
field means the Census Bureau doesn't publish it for that ZIP (too few homes).
"""
from __future__ import annotations

import json
import math
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "extension" / "lib" / "areas.txt"
CR = "https://api.censusreporter.org/1.0/data/show/latest"
ZIPS = "https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/georef-united-states-of-america-zc-point/exports/json"
TIGER = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb"
FIPS = dict(AL="01", AK="02", AZ="04", AR="05", CA="06", CO="08", CT="09", DE="10", DC="11", FL="12", GA="13", HI="15", ID="16", IL="17", IN="18", IA="19", KS="20", KY="21", LA="22", ME="23", MD="24", MA="25", MI="26", MN="27", MS="28", MO="29", MT="30", NE="31", NV="32", NH="33", NJ="34", NM="35", NY="36", NC="37", ND="38", OH="39", OK="40", OR="41", PA="42", RI="44", SC="45", SD="46", TN="47", TX="48", UT="49", VT="50", VA="51", WA="53", WV="54", WI="55", WY="56")
MIN_OWNERS = 150  # smaller ZIPs (PO boxes, campuses) have estimates too rough to rank


def get(url: str, params: dict) -> dict:
    full = f"{url}?{urllib.parse.urlencode(params)}"
    for attempt in range(5):
        try:
            req = urllib.request.Request(full, headers={"User-Agent": "seo-god-mode-build/1.0"})
            with urllib.request.urlopen(req, timeout=90) as r:
                data = json.load(r)
            if "error" in data:
                raise RuntimeError(str(data["error"])[:200])
            return data
        except Exception as e:  # noqa: BLE001 - retried, then raised
            if attempt == 4:
                raise RuntimeError(f"{url}: {e}") from e
            time.sleep(60 if '429' in str(e) else 3 * (attempt + 1))
    raise AssertionError


def pages(url: str, where: str, fields: str) -> list[dict]:
    out: list[dict] = []
    while True:
        d = get(url, {"where": where, "outFields": fields, "returnGeometry": "false", "f": "json", "orderByFields": "GEOID",
                      "resultOffset": len(out), "resultRecordCount": 20000})
        rows = [f["attributes"] for f in d.get("features", [])]
        out += rows
        if not rows or not d.get("exceededTransferLimit"):
            return out


def post_offices() -> dict[str, str]:
    """ZIP code -> the town its mail is addressed to."""
    req = urllib.request.Request(f"{ZIPS}?{urllib.parse.urlencode({'select': 'zip_code,usps_city'})}", headers={"User-Agent": "seo-god-mode-build/1.0"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return {x["zip_code"].zfill(5): x["usps_city"].strip() for x in json.load(r) if x.get("usps_city")}


def state_rows(st: str) -> tuple[str, str, dict]:
    time.sleep(3)  # the free API turns away bursts
    d = get(CR, {"table_ids": "B19013,B25077,B25003,B25075,B19001,B25035", "geo_ids": f"860|04000US{FIPS[st]}"})
    return st, d["release"]["years"], d["data"]


def num(t: dict, table: str, *cols: int) -> int | None:
    est = t.get(table, {}).get("estimate", {})
    vals = [est.get(f"{table}{c:03d}") for c in cols]
    if any(v is None or v < 0 for v in vals):
        return None
    return round(sum(vals))


def km(a: tuple[float, float], b: tuple[float, float]) -> float:
    x = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    return 6371 * math.hypot(x, math.radians(b[0] - a[0]))


def main() -> int:
    layers = {x["name"]: x["id"] for x in get(f"{TIGER}/PUMA_TAD_TAZ_UGA_ZCTA/MapServer", {"f": "json"})["layers"]}
    zcta = layers["2020 Census ZIP Code Tabulation Areas"]
    spots = {r["GEOID"]: (float(r["INTPTLAT"]), float(r["INTPTLON"]), r["POP100"] or 0) for r in pages(f"{TIGER}/PUMA_TAD_TAZ_UGA_ZCTA/MapServer/{zcta}/query", "1=1", "GEOID,INTPTLAT,INTPTLON,POP100")}
    print(len(spots), "ZIP code areas", file=sys.stderr)

    post = post_offices()
    print(len(post), "post office names", file=sys.stderr)
    if len(post) < 30000:
        raise SystemExit("Too few post office names read; nothing written.")

    # Towns to name the rest after: cities, boroughs and census-designated places, in half-degree boxes.
    base = f"{TIGER}/tigerWMS_Census2020/MapServer"
    try:
        info = get(base, {"f": "json"})["layers"]
    except RuntimeError:
        base = f"{TIGER}/Places_CouSub_ConCity_SubMCD/MapServer"
        info = get(base, {"f": "json"})["layers"]
    want = [x["id"] for x in info if x["name"] in ("Incorporated Places", "Census Designated Places")]
    code = {v: k for k, v in FIPS.items()}
    boxes: dict[tuple[int, int], list] = {}
    n = 0
    for i in want:
        for r in pages(f"{base}/{i}/query", "1=1", "GEOID,BASENAME,STATE,INTPTLAT,INTPTLON,POP100"):
            if r["STATE"] not in code:
                continue
            la, lo = float(r["INTPTLAT"]), float(r["INTPTLON"])
            boxes.setdefault((math.floor(la * 2), math.floor(lo * 2)), []).append((la, lo, r["POP100"] or 0, r["BASENAME"], code[r["STATE"]]))
            n += 1
    print(n, "towns", file=sys.stderr)
    if n < 20000 or len(spots) < 30000:
        raise SystemExit("Too few places read; nothing written.")

    def near(la: float, lo: float, st: str) -> str:
        best, bd = "", 1e9
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                for t in boxes.get((math.floor(la * 2) + dy, math.floor(lo * 2) + dx), []):
                    if t[4] != st:
                        continue
                    # A bigger town reaches further: its centre can be a few km away and still be the name people use.
                    d = km((la, lo), (t[0], t[1])) - 1.2 * math.log10(max(t[2], 100) / 100)
                    if d < bd:
                        best, bd = t[3], d
        return best

    lines, years, seen = [], "", set()
    with ThreadPoolExecutor(1) as pool:
        for st, years, data in pool.map(state_rows, FIPS):
            for geo, t in data.items():
                z = geo[-5:]
                owners = num(t, "B25003", 2)
                if z in seen or z not in spots or not owners or owners < MIN_OWNERS:
                    continue
                la, lo, pop = spots[z]
                name = post.get(z) or near(la, lo, st)
                if not name:
                    continue
                seen.add(z)
                vals = [pop, num(t, "B19013", 1), num(t, "B25077", 1), owners, num(t, "B25075", 23, 24, 25, 26, 27), num(t, "B19001", 16, 17), num(t, "B25035", 1)]
                lines.append("|".join([z, name.replace("|", " "), st, f"{la:.3f}", f"{lo:.3f}", *("" if v is None or (i == 6 and v < 1900) else str(v) for i, v in enumerate(vals))]))
    if len(lines) < 20000:
        raise SystemExit(f"Only {len(lines)} areas read; nothing written.")
    lines.sort()
    head = f"# US ZIP code areas, {years} estimates. Source: US Census Bureau, American Community Survey 5-year (public domain). Town names: SimpleMaps (CC BY 4.0): zip|town|state|lat|lng|people|income|homevalue|owners|homes500k|income150k|built"
    OUT.write_text(head + "\n" + "\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print(len(lines), "areas,", OUT.stat().st_size // 1024, "KB,", years)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
