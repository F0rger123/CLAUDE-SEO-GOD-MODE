// Area scan accuracy (no browser needed): a town the main search misses is still found by the other searches
// customers make, and the scan keeps going outward while the business shows up at the edge.
// Run: node extension/tests/areascan.test.mjs      (exits non-zero if any check fails)
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { areaSummary, coreKeyword, scanArea, searchesFor } from "../lib/localscan.js";
import { distanceKm } from "../lib/business.js";

const TOWNS = fs.readFileSync(fileURLToPath(new URL("../lib/towns.txt", import.meta.url)), "utf8");
const YORK = { lat: 39.9626, lng: -76.7277 };
// The address lookups, as OpenStreetMap would answer: York for the business; a county and state for each point.
globalThis.fetch = async (url) => {
  url = String(url);
  if (url.endsWith("towns.txt")) return new Response(TOWNS);
  if (url.includes("/reverse")) {
    const lat = +new URL(url).searchParams.get("lat");
    return Response.json({ address: { county: lat > 40.1 ? "Dauphin County" : "York County", "ISO3166-2-lvl4": lat < 39.72 ? "US-MD" : "US-PA" } });
  }
  if (url.includes("nominatim")) return Response.json([{ lat: String(YORK.lat), lon: String(YORK.lng), display_name: "York, Pennsylvania" }]);
  throw new Error("unexpected fetch " + url);
};

let failed = 0, passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${e.message.split("\n").join("\n  ")}`); }
};

const biz = { name: "Mason-Dixon LED", origin: "https://mason-dixon-led.example", city: "York, PA", category: "Lighting contractor", services: ["Commercial LED lighting"] };
const rivals = (n) => Array.from({ length: n }, (_, i) => ({ name: `Rival Lights ${i + 1}`, category: "Lighting contractor" }));
const list = (before, me = true) => [...rivals(before), ...(me ? [{ name: "Mason Dixon LED", website: "https://mason-dixon-led.example/" }] : []), ...["Keystone Glow", "Susquehanna Electric", "Penn Bright"].map((name) => ({ name, category: "Lighting contractor" }))]
  .map((p, i) => ({ ...p, position: i + 1 }));
const queries = [];
// Maps as a customer would see it: shown within 110 km of York; in Harrisburg only for the category search.
const searchMaps = async (q) => {
  queries.push(q);
  const town = q.replace(/^(LED lighting near |LED lighting |Lighting contractor |Commercial LED lighting |govee light installer )/, "");
  const m = TOWNS.split("\n").map((l) => l.split("|")).find(([n, st]) => town.startsWith(`${n}, ${st}`) || town.startsWith(`${n}, `));
  const km = m ? distanceKm(YORK, { lat: +m[2], lng: +m[3] }) : 999;
  if (/^Harrisburg/.test(town)) return { kind: "maps", places: list(4, /^Lighting contractor /.test(q)) };
  // Home: #2 on the main search, #1 for a tracked keyword.
  if (/^York, PA/.test(town)) return { kind: "maps", places: list(/^govee/.test(q) ? 0 : 1, true) };
  return { kind: "maps", places: list(km < 30 ? 1 : 8, km <= 110) };
};

await test("searches: keyword first, then category and services, then near", () => {
  assert.deepEqual(searchesFor("LED lighting", biz, "Harrisburg, PA", 3), ["LED lighting Harrisburg, PA", "Lighting contractor Harrisburg, PA", "LED lighting near Harrisburg, PA"]);
  assert.deepEqual(searchesFor("LED lighting", biz, "Mount Joy, PA", 8, ["govee light installer york pa", "led lighting near me"]),
    ["LED lighting Mount Joy, PA", "govee light installer Mount Joy, PA", "Lighting contractor Mount Joy, PA", "Commercial LED lighting Mount Joy, PA", "LED lighting near Mount Joy, PA"]);
  assert.equal(coreKeyword("permanent lights in Hanover PA 17331", biz), "permanent lights");
  assert.deepEqual(searchesFor("LED lighting", { category: "led lighting" }, "York, PA", 3), ["LED lighting York, PA", "LED lighting near York, PA"]);
});

const res = await scanArea({ biz, keyword: "LED lighting", also: ["govee light installer york pa"], searchMaps, maxTowns: 8, radiusKm: 50, ringTowns: 4 });
const hbg = res.towns.find((t) => t.name === "Harrisburg");
await test("a town the main search misses is found by another search", () => {
  assert.ok(hbg, "Harrisburg is one of the towns: " + res.towns.map((t) => t.label).join(", "));
  assert.equal(hbg.rank, 5);
  assert.match(hbg.q, /^Lighting contractor Harrisburg/);
});
await test("a tracked keyword finds the best spot; #1 stops the searches", () => {
  const home = res.towns[0];
  assert.equal(home.rank, 1);
  assert.match(home.q, /^govee light installer York/);
  assert.deepEqual(home.results.map((r) => r.rank), [2, 1]);
  assert.equal(queries.filter((q) => q.endsWith(home.label)).length, 2);
  // Proof: each search keeps what Maps listed, with this business marked where it was.
  assert.equal(home.results[0].list.find((p) => p.me).p, 2);
  assert.equal(home.results[1].list[0].me, 1);
  assert.equal(home.results[0].count, 5);
});
await test("shows up at the edge: searches further out, and stops where it no longer shows", () => {
  const out = res.towns.filter((t) => t.ring);
  assert.ok(out.length >= 3, "towns further out were searched");
  assert.ok(out.some((t) => t.rank), "found further out");
  assert.ok(out.every((t) => (t.km <= 110) === !!t.rank), out.map((t) => `${t.label} ${t.km} ${t.rank}`).join("; "));
  assert.match(areaSummary(res).beyond, /^Found you further out too: /);
});
await test("competitors come from the main search only", () => {
  const r1 = res.competitors.find((c) => c.name === "Rival Lights 1");
  assert.equal(r1.hits.length, res.towns.filter((t) => t.read).length);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
