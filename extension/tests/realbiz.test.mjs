// Ranks count businesses only (lib/realbiz.js), and where a business is and shows up is worked out (lib/places.js).
// Opening the websites above (checkBusiness) needs a real page parser: e2e.mjs tests it. Run: node extension/tests/realbiz.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { businessPlace, notBusiness, placeOnPage } from "../lib/realbiz.js";
import { distanceKm, locateTown, parsePlace, provenTowns, townsInText } from "../lib/places.js";
import { keepTowns, scanArea, upgradeArea } from "../lib/localscan.js";

const TOWNS = fs.readFileSync(fileURLToPath(new URL("../lib/towns.txt", import.meta.url)), "utf8");
let nominatim = 0;
globalThis.fetch = async (url) => {
  url = String(url);
  if (url.endsWith("towns.txt")) return new Response(TOWNS);
  if (url.includes("/reverse")) return Response.json({ address: { county: "York County", "ISO3166-2-lvl4": "US-PA" } });
  if (url.includes("nominatim")) { nominatim++; return Response.json([]); }
  throw new Error("no such page " + url);
};
let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const org = (...rows) => rows.map(([url, title = "Page"], i) => ({ url, title, position: i + 1 }));
const ME = "https://mason-dixon-led.example";

await test("forums, directories, stores, videos and guides aren't businesses; companies are", () => {
  for (const [u, t] of [["https://www.reddit.com/r/lighting/comments/1/x", "Best permanent lights?"], ["https://www.contractortalk.com/threads/led.1/", "LED"], ["https://www.yelp.com/search?x", "Top 10 Best Lighting"],
    ["https://www.homedepot.com/b/Lighting", "Lighting"], ["https://www.youtube.com/watch?v=1", "LED"], ["https://www.facebook.com/x", "X"], ["https://www.bobvila.com/articles/x", "Lights"], ["https://www.houzz.com/professionals/x", "Lighting"],
    ["https://unread.invalid/1#Reddit", "Anyone used permanent lights?"], ["https://someblog.example/best", "10 Best Permanent Lights of 2026"], ["https://www.yorkcity.gov/x", "Permits"]])
    assert.ok(notBusiness(u, t), u);
  for (const [u, t] of [["https://brightnights.example/", "Bright Nights | Permanent Lighting York PA"], ["https://yorkelectric.example/lighting", "LED Lighting Installation"], ["https://x-y.example/best-lighting-company", "Best Lighting Company in York"]])
    assert.equal(notBusiness(u, t), null, u);
});
await test("a store competes with stores; a brand's own site isn't a local company", () => {
  assert.ok(notBusiness("https://www.lowes.com/x", "Lights")); assert.equal(notBusiness("https://www.lowes.com/x", "Lights", { retail: true }), null);
  assert.ok(notBusiness("https://us.govee.com/x", "Govee", { brand: ["govee"] })); assert.equal(notBusiness("https://us.govee.com/x", "Govee"), null);
});
await test("behind a forum and a directory you're #1; a real company above still counts, once", () => {
  assert.equal(placeOnPage(org(["https://www.reddit.com/r/x"], ["https://www.yelp.com/x"], [ME + "/"]), ME), 1);
  assert.equal(placeOnPage(org(["https://a.example/1"], ["https://a.example/2"], ["https://www.reddit.com/x"], [ME + "/"]), ME), 2);
  assert.equal(placeOnPage(org(["https://a.example/"]), ME), null);
  assert.equal(businessPlace([{ p: 7, w: "me", me: 1 }]), 7, "results that weren't kept count");
});
await test("a place is read however it's typed", () => {
  for (const s of ["York PA", "york, pa", "York, Pennsylvania", "1 Main St, York, PA 17401", "York, PA, USA"]) { const p = parsePlace(s); assert.equal(p.name.toLowerCase(), "york", s); assert.equal(p.state, "PA", s); }
  assert.deepEqual(parsePlace("Charleston, West Virginia"), { name: "Charleston", state: "WV" });
  assert.deepEqual(parsePlace("Hanover"), { name: "Hanover", state: "" });
});
await test("towns are found without a lookup server, the near one of several", async () => {
  const york = await locateTown("York PA"); assert.equal(york.label, "York, PA");
  const h = await locateTown("Hanover", { near: york }); assert.equal(h.state, "PA");
  assert.ok(distanceKm(york, await locateTown("Westminster, MD", { near: york })) < 60);
  assert.equal(nominatim, 0);
  assert.equal(await locateTown("Nowhereville, PA"), null);
});
await test("the town a website names most, an address counting more", async () => {
  const [t] = await townsInText("Serving Hanover, PA and Red Lion, PA. Visit us at 5 Main St, York, PA 17401. We love York, Pennsylvania.");
  assert.equal(t.label, "York, PA");
});
await test("towns it already shows up for come from Search Console and tracked keywords, never the trade's words", async () => {
  const york = await locateTown("York, PA");
  const got = await provenTowns({ home: york, gsc: { queries: [{ k: "permanent lights gettysburg pa", i: 90 }, { k: "led light repair", i: 500 }] }, keywords: ["lighting contractor hershey pa"], places: ["Lancaster, PA"] });
  assert.deepEqual(got.map((t) => t.name), ["Gettysburg", "Hershey", "Lancaster"]);
  assert.match(got[0].why, /90 times/);
});

const biz = { name: "Mason-Dixon LED", origin: ME, category: "Lighting contractor", locations: ["York PA"] };
const maps = async () => ({ kind: "maps", places: [] });
const page = async (qs) => qs.map((q) => ({ kind: "serp", local: [], ai: null, organic: org(["https://www.reddit.com/r/lighting", "Who installs lights?"], ["https://shop.example/", "Lights"], ["https://www.angi.com/x", "Angi"], [ME + "/", "Mason-Dixon LED"], ["https://z.example/", "Z"]) }));
const small = { keyword: "led lighting", searchMaps: maps, searchGoogle: page, maxTowns: 3, radiusKm: 30, maxRings: 0, nSearches: 1 };
await test("the area scan ranks among businesses and keeps Google's own position", async () => {
  const r = await scanArea({ biz, ...small }), t = r.towns[0];
  assert.deepEqual([t.rank, t.site, t.gpos], [2, 2, 4]);
  assert.equal(t.results[0].list.filter((x) => x.x).length, 2);
  const c = await scanArea({ biz, ...small, checkSite: async (h) => (h === "shop.example" ? "an online store" : null) });
  assert.equal(c.towns[0].rank, 1);
});
await test("no town given: the first area served, else what the website names; served towns nearby are scanned", async () => {
  const r = await scanArea({ biz: { ...biz, locations: [], areas: ["York County", "Hanover, PA"] }, ...small });
  assert.equal(r.home.label, "Hanover, PA"); assert.ok(r.home.guessed);
  const e = await scanArea({ biz, ...small, evidence: { gsc: { queries: [{ k: "led lights hagerstown md", i: 40 }] }, places: [] } });
  assert.ok(e.towns.some((t) => t.label === "Hagerstown, MD"), "beyond the circle, but people find it from there: " + e.towns.map((t) => t.label));
  await assert.rejects(scanArea({ biz: { ...biz, locations: [] }, ...small }), /which town/);
});
await test("an old saved map is worked out again from the results it kept", () => {
  const a = upgradeArea({ towns: [{ label: "York, PA", src: "google", read: true, rank: 3, results: [{ q: "x", read: true, rank: 3, site: 3, pack: null, ai: null, box: [], list: [{ p: 1, n: "Reddit", w: "reddit.com" }, { p: 2, n: "Yelp", w: "yelp.com" }, { p: 3, n: "Me", w: "me.example", me: 1 }] }] }] });
  assert.equal(a.towns[0].rank, 1); assert.equal(a.biz, 1);
});
await test("a town Google couldn't be read in keeps its last reading, dated, for the same searches only", () => {
  const old = { t: new Date(Date.now() - 864e5).toISOString(), biz: 1, searches: ["a"], towns: [{ label: "York, PA", src: "google", read: true, rank: 1, results: [] }, { label: "Dover, PA", src: "google", read: true, rank: 2, results: [] }] };
  const fresh = (s) => ({ searches: [s], googleStopped: true, towns: [{ label: "York, PA", read: true, rank: 8 }] });
  const k = keepTowns(fresh("a"), old);
  assert.deepEqual(k.towns.map((t) => [t.label, t.rank, t.kept]), [["York, PA", 1, old.t], ["Dover, PA", 2, old.t]]);
  assert.equal(keepTowns(fresh("b"), old).towns.length, 1);
});
console.log(`${n} passed`);
