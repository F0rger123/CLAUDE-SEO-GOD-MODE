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

// Google Search, the main rank: in York the website is #4 for the main search and #1 for the tracked keyword, and the
// listing is #2 in the map box. Elsewhere the website is not on the page.
const webQs = [];
const googleOne = (q) => {
  webQs.push(q);
  if (globalThis.blockFrom && webQs.length >= globalThis.blockFrom) return { blocked: true };
  const site = (u, t) => ({ url: u, title: t });
  const others = Array.from({ length: 9 }, (_, i) => site(`https://other${i}.example/`, `Other ${i}`));
  const york = /York, PA$/.test(q) && !/West York/.test(q), govee = /^govee/.test(q);
  const organic = (york ? (govee ? [site("https://mason-dixon-led.example/govee", "Govee installs"), ...others] : [...others.slice(0, 3), site("https://www.mason-dixon-led.example/", "Mason-Dixon LED"), ...others.slice(3)]) : others)
    .map((o, i) => ({ ...o, position: i + 1 }));
  const local = (york ? [{ name: "Rival Lights 1" }, { name: "Mason Dixon LED" }, { name: "Keystone Glow" }] : [{ name: "Rival Lights 1" }, { name: "Keystone Glow" }, { name: "Penn Bright" }]).map((m, i) => ({ ...m, position: i + 1 }));
  // Harrisburg: Google's AI Overview at the top lists this business first, though its website isn't on the page.
  const ai = /Harrisburg/.test(q) ? { places: [{ name: "Mason-Dixon LED Co.", position: 1 }, { name: "Spark Address", position: 2 }], text: "", sites: [] } : null;
  return { kind: "serp", organic, local, ai };
};
// One window for all the towns, as the app does; stops at a robot check like the app's quick mode.
const batches = [];
const searchGoogle = async (qs, step) => {
  batches.push(qs.length);
  const out = [];
  for (const [k, q] of qs.entries()) { step(k); const v = googleOne(q); out.push(v); if (v.blocked) break; }
  return qs.map((q, i) => out[i] || null);
};
const mapsBatches = [];
const searchMapsAll = async (qs, step) => { mapsBatches.push(qs.length); const out = []; for (const [k, q] of qs.entries()) { step(k); out.push(await searchMaps(q)); } return out; };
const web = await scanArea({ biz, keyword: "LED lighting", also: ["govee light installer york pa"], searchMaps, searchGoogle, searchMapsAll, maxTowns: 6, radiusKm: 50, maxRings: 0 });
await test("Google Search is the main rank; Maps is kept as a second number", () => {
  const home = web.towns[0];
  assert.equal(home.src, "google");
  assert.equal(home.rank, 1);
  assert.equal(home.site, 1);
  assert.match(home.q, /^govee light installer York/);
  assert.deepEqual(home.results.map((r) => [r.site, r.pack, r.rank]), [[4, 2, 2], [1, 2, 1]]);
  assert.equal(home.results[0].list.find((p) => p.me).p, 4);
  assert.equal(home.results[0].box[1].me, 1);
  assert.equal(home.maps.rank, 2); // one Maps search a town once Google has read it: the main one
  assert.equal(home.maps.results.length, 1);
  assert.deepEqual(home.above, []);
});
await test("a town where the site isn't on Google is a miss there, whatever Maps says", () => {
  const t = web.towns.find((x) => x.src && !x.home);
  assert.ok(t, web.towns.map((x) => x.label).join(", "));
  assert.equal(t.rank, null);
  assert.equal(t.tried.length, 2);
  assert.ok(t.maps.read);
});
await test("one Google window: every town's main search, then your keyword where you aren't #1; one Maps search a town", () => {
  assert.equal(batches[0], web.towns.length);
  assert.equal(batches[1], web.towns.length - 1); // Harrisburg is #1 on the main search (the AI Overview)
  assert.ok(web.towns.every((t) => t.maps.tried.length === 1), web.towns.map((t) => t.maps.tried.length).join(","));
  assert.deepEqual(mapsBatches, [web.towns.length]); // all towns' Maps searches in one window
});
// A robot check at the second search: Google stops at once; the towns it didn't read keep their Maps rank (with more
// Maps searches there), marked so.
webQs.length = 0; batches.length = 0; globalThis.blockFrom = 2;
const blocked = await scanArea({ biz, keyword: "LED lighting", also: ["govee light installer york pa"], searchMaps, searchGoogle, maxTowns: 6, radiusKm: 50, maxRings: 0 });
await test("robot check: Google stops at once; other towns keep their Maps rank", () => {
  assert.equal(webQs.length, 2);
  assert.equal(batches.length, 1);
  assert.equal(blocked.towns[0].src, "google");
  assert.equal(blocked.towns[0].rank, 2);
  const rest = blocked.towns.slice(1);
  assert.ok(rest.every((t) => !t.src && t.web && t.web.read === false && t.read));
  assert.ok(rest.some((t) => t.tried.length > 1), "Maps tries more where Google couldn't read");
  assert.equal(areaSummary(blocked).mapsOnly, rest.length);
});

await test("the AI Overview counts: first in its list is #1, with its list kept as proof", () => {
  const t = web.towns.find((x) => /Harrisburg/.test(x.label));
  assert.equal(t.rank, 1);
  assert.equal(t.ai, 1);
  assert.equal(t.site, null);
  assert.equal(t.results[0].aiList[0].me, 1);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
