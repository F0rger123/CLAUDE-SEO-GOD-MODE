// Area scan accuracy (no browser needed): a town the main search misses is still found by the other searches
// customers make, and the scan keeps going outward while the business shows up at the edge.
// Run: node extension/tests/areascan.test.mjs      (exits non-zero if any check fails)
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { areaSummary, spread, suggestSearches, coreKeyword, isMe, sameName, scanArea, searchesFor, searchPlan, townFor, townNames, upgradeArea } from "../lib/localscan.js";
import { distanceKm, hoursOf } from "../lib/business.js";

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
  const rows = TOWNS.split("\n").map((l) => l.split("|"));
  const m = rows.find(([n, st]) => town.startsWith(`${n}, ${st}`)) || rows.find(([n]) => town.startsWith(`${n}, `));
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
  // The searches in the plan in turn: the main keyword, then the tracked one, which puts it at #1, so the
  // category search is skipped there.
  assert.deepEqual(home.results.map((r) => [r.site, r.pack, r.rank]), [[4, 2, 2], [1, 2, 1]]);
  assert.deepEqual(web.searches, ["LED lighting", "govee light installer", "Lighting contractor"]);
  assert.equal(home.results[0].list.find((p) => p.me).p, 4);
  assert.equal(home.results[0].box[1].me, 1);
  assert.equal(home.maps.rank, 2); // one Maps search a town once Google has read it: the main one
  assert.equal(home.maps.results.length, 1);
  assert.deepEqual(home.above, []);
});
await test("a town where the site isn't on Google's first page shows its Google Maps spot", () => {
  const t = web.towns.find((x) => x.src && !x.home);
  assert.ok(t, web.towns.map((x) => x.label).join(", "));
  assert.equal(t.site, null);
  assert.equal(t.pack, null);
  assert.equal(t.rank, t.maps.rank);
  assert.equal(t.viaMaps, !!t.maps.rank);
  assert.equal(t.tried.length, 3);
  assert.ok(t.maps.read);
});
await test("one Google window per search, every town in each; one Maps search a town", () => {
  // Every town gets the first search; a town already #1 gets no more.
  assert.equal(batches[0], web.towns.length);
  assert.equal(batches.length, 3);
  const ones = (k) => web.towns.filter((t) => t.results.slice(0, k).some((r) => r.rank === 1)).length;
  assert.deepEqual(batches.slice(1), [web.towns.length - ones(1), web.towns.length - ones(2)]);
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

await test("same business name: suffixes and one filler word, never another trade's name", () => {
  assert.ok(sameName("Mason-Dixon LED Co.", "Mason-Dixon LED"));
  assert.ok(sameName("Mason Dixon LED Lighting", "Mason-Dixon LED"));
  assert.ok(!sameName("Mason Dixon Electric", "Mason-Dixon LED"));
  assert.ok(!sameName("Mason Dixon Home Services", "Mason-Dixon LED Co."));
  assert.ok(!sameName("LED Solutions LLC", "Mason-Dixon LED"));
  const md = { name: "Mason-Dixon LED", origin: "https://masondixonled.com" };
  assert.ok(isMe({ name: "Mason-Dixon LED Co.", website: "https://www.google.com/goto?url=abc" }, md));
  assert.ok(isMe({ name: "ML Co", website: "https://masondixonled.com/" }, md));
  assert.ok(!isMe({ name: "Mason Dixon Electric", website: "https://mdelectric.com" }, md));
});
await test("keywords lose any town and state at the end, nothing in the middle", async () => {
  const names = await townNames();
  const b = { city: "Gettysburg, PA" };
  assert.equal(coreKeyword("led lighting hanover pa", b, names), "led lighting");
  assert.equal(coreKeyword("roof repair or replacement", b, names), "roof repair or replacement");
  assert.equal(coreKeyword("new york style pizza", b, names), "new york style pizza");
  assert.equal(coreKeyword("lighting contractor gettysburg pa", b, names), "lighting contractor");
  assert.deepEqual(searchPlan("Lighting contractor Gettysburg PA", b, ["led lighting hanover pa"], 3, names), ["lighting contractor", "led lighting"]);
});
await test("a map box Google showed but couldn't be read is unknown, not a miss", async () => {
  const sg = async (qs) => qs.map((q) => ({ kind: "serp", organic: [{ url: "https://other.example/", title: "Other", position: 1 }], local: /York, PA$/.test(q) ? null : [], ai: null }));
  const r = await scanArea({ biz, keyword: "LED lighting", searchMaps, searchGoogle: sg, maxTowns: 3, radiusKm: 30, maxRings: 0, nSearches: 1 });
  const home = r.towns[0];
  assert.notEqual(home.src, "google");
  assert.equal(home.web.read, false);
  assert.match(home.web.why, /map box/);
  assert.ok(r.towns.slice(1).every((t) => t.src === "google"), "one unread page doesn't stop Google");
});
await test("each search has its own map; old scans show their Maps rank", () => {
  const h = web.towns[0];
  assert.deepEqual([0, 1].map((i) => townFor(web, h, i).rank), [2, 1]);
  assert.equal(townFor(web, h, 2).read, false); // not searched: already #1
  assert.equal(townFor(web, h).rank, 1);
  const old = { towns: [{ label: "A, PA", src: "google", read: false, rank: null, maps: { read: true, rank: 4, count: 20, q: "x A, PA", results: [], tried: [] } }] };
  upgradeArea(old);
  assert.deepEqual([old.towns[0].read, old.towns[0].rank, old.towns[0].src], [true, 4, undefined]);
});
await test("the home town listed as an area served is searched once", async () => {
  const r = await scanArea({ biz: { ...biz, areas: ["York, PA", "York County"] }, keyword: "LED lighting", searchMaps, maxTowns: 4, radiusKm: 30, maxRings: 0 });
  assert.equal(r.towns.filter((t) => t.label === "York, PA").length, 1);
});

await test("a page with only a map box still counts: you're #1 in it", async () => {
  const sg = async (qs) => qs.map(() => ({ kind: "serp", organic: [], local: [{ name: "Mason-Dixon LED Co.", position: 1 }, { name: "Keystone Glow", position: 2 }], ai: null }));
  const r = await scanArea({ biz, keyword: "LED lighting", searchMaps, searchGoogle: sg, maxTowns: 3, radiusKm: 30, maxRings: 0, nSearches: 2 });
  assert.ok(r.towns.every((t) => t.src === "google" && t.rank === 1 && t.pack === 1), r.towns.map((t) => `${t.label} ${t.src} ${t.rank}`).join("; "));
});

await test("towns: a big town next door beats a bigger one an hour away", () => {
  const home = { name: "Thomasville", lat: 39.92, lng: -76.87, pop: 1e7 };
  const york = { name: "York", lat: 39.9626, lng: -76.7277, pop: 43992 }, lancaster = { name: "Lancaster", lat: 40.0379, lng: -76.3055, pop: 58039 };
  assert.equal(spread([lancaster, york], 2, [home], home)[1].name, "York");
  assert.equal(spread([lancaster, york], 2, [home])[1].name, "Lancaster"); // without the business's spot: the old way
});

await test("suggested searches: from the website's services and category, no near-repeats", async () => {
  const names = await townNames();
  const md = { category: "lighting contractor", services: ["permanent lighting", "permanent christmas lights", "govee permanent lighting", "govee light installation"] };
  assert.deepEqual(suggestSearches(md, [], 3, names), ["permanent lighting", "lighting contractor", "permanent christmas lights"]);
  // A tracked keyword leads, without its town.
  assert.deepEqual(suggestSearches(md, ["govee light installer york pa"], 3, names), ["govee light installer", "lighting contractor", "permanent lighting"]);
  assert.deepEqual(suggestSearches({}, [], 3, names), []);
});
await test("opening hours from the schema, as one line", () => {
  assert.equal(hoursOf({ openingHoursSpecification: [{ dayOfWeek: ["https://schema.org/Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: "09:00", closes: "17:00" }, { dayOfWeek: "Saturday", opens: "10:00", closes: "14:30" }] }), "Mon–Fri 9 AM–5 PM, Sat 10 AM–2:30 PM");
  assert.equal(hoursOf({ openingHours: ["Mo-Fr 08:00-18:00", "Sa 09:00-12:00"] }), "Mon–Fri 8 AM–6 PM, Sat 9 AM–12 PM");
  assert.equal(hoursOf({}), null);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
