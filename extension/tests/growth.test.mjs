// Best areas (lib/bestareas.js), the complete prompts (lib/growth.js) and adding a small scan to the map.
// Run: node extension/tests/growth.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { bestHtml, findBest, spotOf, spotText, townsToCheck } from "../lib/bestareas.js";
import { areasPrompt, bothPrompt, diagnose, jobPrompt, movePrompt, townPrompt, websitePrompt } from "../lib/growth.js";
import { mergeTowns, scanArea } from "../lib/localscan.js";
import { movesFor, movesHtml } from "../lib/moves.js";

globalThis.fetch = async (u) => { u = String(u); if (/(towns|areas)\.txt$/.test(u)) return new Response(fs.readFileSync(new URL(u), "utf8")); if (u.includes("/reverse")) return Response.json({ address: { county: "York County", "ISO3166-2-lvl4": "US-PA" } }); throw new Error("no network: " + u); };
let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log("ok -", name); };

const T = "2026-12-30T10:00:00Z", origin = "https://a.com";
const biz = { name: "A Lighting", origin, category: "Lighting contractor", services: ["Outdoor lighting", "Roofline lights"], locations: ["York, PA"], areas: [] };
const row = (n, w, me) => ({ p: 0, n, w, me });
const g = (q, site, pack, o = {}) => ({ q, read: true, rank: site || pack || null, site, gpos: site ? site + 2 : null, pack, list: ["Rival Co", "Glow Pros", "Bright Bros"].map((x, i) => ({ ...row(x, `${x.toLowerCase().replace(/ /g, "")}.com`), p: i + 1 })).slice(0, site ? site - 1 : 3).concat(site ? [{ ...row("A Lighting", "a.com", true), p: site }] : []), box: [{ n: "Map Rival", r: 4.8 }, ...(pack ? [{ n: "A Lighting", r: 5, me: true }] : [])], ...o });
const town = (label, km, site, pack, o = {}) => ({ label, name: label.split(",")[0], state: label.split(", ")[1], lat: 39.9 + km / 200, lng: -76.7, km, rank: site || pack || null, site, pack, read: true, src: "google", above: ["Rival Co"], q: `lighting ${label}`, results: [g(`lighting ${label}`, site, pack)], ...o });
const area = { t: T, biz: 1, keyword: "lighting", searches: ["lighting"], home: { label: "York, PA" }, towns: [town("York, PA", 0, 1, 1, { home: true }), town("Hanover, PA", 30, 2, null), town("Lancaster, PA", 36, 6, null), town("Dover, PA", 10, null, 2), town("Manchester, MD", 32, null, null), town("Bel Air, MD", 60, null, null, { read: false, rank: null })] };
const scan = { page: { scannedAt: T, platform: "" }, scores: { overall: 99, seo: 99, aeo: 98, geo: 100 }, results: [] };
const best = await findBest({ home: "York, PA", goal: "value", miles: 25 });
const d = { biz, scan, area, best };

await test("the finder knows the towns by the name people use, and finds the expensive ones", () => {
  assert.equal(best.home.label, "York, PA");
  assert.equal(`${best.areas[0].label} ${best.areas[0].zip}`, "Parkton, MD 21120");
  assert.ok(best.areas.every((a) => a.fit <= 100 && a.fit >= 0 && a.value));
});
await test("a town that couldn't be read is not checked, never a miss", () => {
  const a = { label: "Bel Air, MD", lat: 40.2, lng: -76.7 };
  assert.equal(spotOf(a, { towns: [area.towns[5]] }), null);
  assert.equal(spotText(null), "not checked yet");
  assert.equal(diagnose(area.towns[5]).state, "unknown");
});
await test("only towns not searched yet are offered for a check, each once", () => {
  const xs = townsToCheck(best, area);
  assert.ok(!xs.some((t) => t.name === "Manchester"));
  assert.equal(new Set(xs.map((t) => t.name + t.state)).size, xs.length);
  assert.ok(xs.length && xs.length <= 8);
});
await test("a perfect website still gets a full plan, and says what wasn't measured", () => {
  const p = websitePrompt({ biz, scan });
  assert.match(p, /Every measured check passes/); assert.match(p, /One strong page for each core service \(Outdoor lighting, Roofline lights\)/);
  assert.match(p, /NOT MEASURED YET \(UNKNOWN, don't guess\):.*Search Console/); assert.ok(!/undefined|NaN|null/.test(p), p);
});
await test("the area prompt sorts every town by what's wrong there and names who is above", () => {
  const p = areasPrompt(d);
  for (const re of [/First place, keep it: York, PA/, /Hanover, PA, 30 km away: #2/, /Lancaster, PA, 36 km away: #6[\s\S]*?Above it: Rival Co/, /DOESN'T SHOW UP[\s\S]*Manchester, MD/, /Parkton, MD 21120: typical home \$581k/, /doorway page/, /Top 3 now[^\n]*York, PA/]) assert.match(p, re);
  assert.ok(!p.includes("Bel Air, MD"), "an unread town isn't listed as a result"); assert.ok(!/undefined|NaN|\bnull\b/.test(p), p);
});
await test("before any scan the area prompt says so instead of guessing", () => { const p = areasPrompt({ biz }); assert.match(p, /Not scanned yet \(UNKNOWN\)/); assert.ok(!/undefined|NaN|\bnull\b/.test(p)); });
await test("website and areas in one has both parts", () => { const p = bothPrompt(d); assert.ok(p.indexOf("PART 1: THE WEBSITE") < p.indexOf("PART 2: THE AREAS") && p.indexOf("PART 1") > 0); });
await test("one town: the advice fits what is wrong there", () => {
  assert.match(townPrompt(d, "Hanover, PA"), /about the Google profile, not the website/);
  assert.match(townPrompt(d, "Dover, PA"), /something real about this town/);
  assert.match(townPrompt(d, "York, PA"), /^Keep A Lighting first on Google in York, PA/);
  const p = townPrompt(d, best.areas[0].label, best.areas[0]);
  assert.match(p, /Not checked yet \(UNKNOWN\)/); assert.match(p, /21120: typical home/); assert.match(p, /Never write about income or home values/);
  for (const t of area.towns) assert.ok(!/undefined|NaN|\bnull\b/.test(townPrompt(d, t.label)), t.label);
});
await test("a finished job becomes a page, a post and a review request", () => assert.match(jobPrompt(d, { town: "Hanover, PA", what: "Roofline lights" }), /The job: Roofline lights, in Hanover, PA[\s\S]*Business Profile post[\s\S]*asking this customer for a review/));
await test("next moves: the best area not won yet is one, with a prompt for that town", () => {
  const ms = movesFor({ site: { name: biz.name, origin, keywords: [] }, scan, area: { ...area, towns: [area.towns[0], area.towns[4]] }, best, now: Date.parse(T) + 864e5 });
  const m = ms.find((x) => x.id === `${origin}|best:Manchester, MD`);
  assert.ok(m, ms.map((x) => x.id).join()); assert.match(movePrompt(m, d), /in Manchester, MD\. This is about one town only/);
  assert.match(movesHtml(ms), /data-mvcopy=/);
  assert.match(movePrompt({ id: `${origin}|gone:x`, title: "t", why: "w" }, d), /WHERE IT RANKS NOW/);
  assert.match(movePrompt({ id: `${origin}|kw:x`, title: "Fell for x", why: "It did." }, d), /Fell for x[\s\S]*It did\./);
});
await test("checking a few towns searches only those, and the map keeps everything else", async () => {
  const asked = [], searchMaps = async (q) => { asked.push(q); return { kind: "maps", places: [{ name: "Rival Co", position: 1, category: "Lighting contractor" }, { name: "A Lighting", website: "https://a.com/", position: 2, category: "Lighting contractor" }] }; };
  const more = await scanArea({ biz: { ...biz, city: "York, PA" }, keyword: "lighting", searches: ["lighting"], searchMaps, only: [{ name: "Parkton", state: "MD", lat: 39.65, lng: -76.67, pop: 0 }] });
  assert.deepEqual(more.towns.map((t) => t.label), ["York, PA", "Parkton, MD"]);
  assert.ok(asked.every((q) => /York|Parkton/.test(q)), asked.join());
  const m = mergeTowns(area, more);
  assert.equal(m.towns.length, area.towns.length + 1); assert.equal(m.t, area.t); assert.equal(m.towns.find((t) => t.label === "Parkton, MD").rank, 2); assert.ok(m.towns.find((t) => t.label === "York, PA").home);
});
await test("the block shows the figures, the spot and nothing unsafe", () => {
  const h = bestHtml({ ...best, home: { ...best.home, label: '"><script>' } }, area, { canCheck: true });
  assert.ok(!h.includes("<script>")); assert.match(h, /not on page 1/); assert.match(h, /id="bestcheck"/); assert.match(bestHtml(null, null), /Find my best areas/);
});
console.log(`${n} checks passed`);
