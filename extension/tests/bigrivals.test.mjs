// Biggest competitors (lib/bigrivals.js). Run: node extension/tests/bigrivals.test.mjs
import assert from "node:assert/strict";
import { askAbout, beatPlan, beatPrompt, bigRivals, bigRivalsHtml, howToGet, linkSearches, pageGap, readLinks, studyRival } from "../lib/bigrivals.js";
import { lookAtRivals } from "../lib/rivals.js";
import { movesFor } from "../lib/moves.js";

let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const me = "https://a-lights.com", me1 = { name: "A Lights", origin: me, town: "York, PA" };
const t = (label, above, mine = 9) => ({ label, read: true, rank: 3, above, results: [{ list: [{ me: true, v: mine }] }] });
const area = { towns: [t("York", ["Big Glow", "Mid Glow"]), t("Hanover", ["Big Glow"]), t("Dover", [])], competitors: [
  { name: "Mid Glow", origin: "https://midglow.com", towns: 1, best: 2, reviews: 5 }, { name: "Big Glow LLC", origin: "https://bigglow.com", towns: 2, best: 1, reviews: 80, rating: 4.9 },
  { name: "A Lights", origin: "https://www.a-lights.com", towns: 3, best: 1 }, { name: "Sister Lights", origin: "https://sister.com", towns: 3, best: 1 }] };
area.towns.forEach((x) => (x.above = x.above.map((a) => (a === "Big Glow" ? "Big Glow LLC" : a))));

await test("the biggest is the one above you in the most towns; you and your other businesses are left out", () => {
  const r = bigRivals({ origin: me, area, own: ["https://sister.com"] });
  assert.deepEqual(r.map((x) => x.name), ["Big Glow LLC", "Mid Glow"]);
  assert.match(r[0].why.join(), /Above you in 2 of 3 towns/); assert.match(r[0].why.join(), /80 Google reviews/);
});
await test("a website before yours in the results is above you; one after it, or in a town where you're #1, isn't", () => {
  const list = [{ w: "bigglow.com", p: 1 }, { w: "a-lights.com", p: 2, me: 1 }, { w: "midglow.com", p: 3 }], w = (label, rank) => ({ label, read: true, src: "google", rank, q: "q", above: [], results: [{ q: "q", read: true, list }] });
  const r = bigRivals({ origin: me, area: { ...area, towns: [w("York", 2), w("Dover", 1)] }, own: ["https://sister.com"] });
  assert.deepEqual(r.map((x) => x.above), [["York"], []]);
});
await test("the same business in the area map, the audit and your list is one entry", () => {
  const r = bigRivals({ origin: me, area, tracked: [{ origin: "https://www.bigglow.com", name: "Big Glow" }], audit: { competitors: [{ name: "Big Glow", origin: "https://bigglow.com", position: 2, services: ["Landscape lighting"] }] } });
  assert.equal(r.filter((x) => /Big Glow/.test(x.name)).length, 1); assert.equal(r[0].tracked, true);
});
await test("not a competitor stays out, by website or by name", () => {
  assert.deepEqual(bigRivals({ origin: me, area, not: ["https://bigglow.com", "mid glow", "https://sister.com"] }), []);
});
await test("asks about them only while none is tracked, as a next move", () => {
  const big = bigRivals({ origin: me, area }); assert.equal(askAbout(big, [{}]).length, 0);
  const m = movesFor({ site: { origin: me, name: "A" }, suggest: askAbout(big, []) }).find((x) => /suggest/.test(x.id)); assert.match(m.why, /above you in/);
});
await test("the plan says how far behind on reviews, and what you already win", () => {
  const [big, mid] = bigRivals({ origin: me, area, own: ["https://sister.com"] });
  const p = beatPlan(big, { area }); assert.ok(p.ahead.some((a) => a.what === "Google reviews" && a.them === "80" && a.you === "9" && /^71 more/.test(a.how)));
  assert.match(beatPlan(mid, { area }).you.join(), /More Google reviews \(9 to 5\)/);
});
await test("pages: subjects you don't cover; posts, plain pages and ones you have are skipped", () => {
  const g = pageGap(["/", "/about", "/blog/ten-tips", "/service-areas/dover-pa", "/landscape-lighting", "/service-areas/hanover"], ["/", "/areas/hanover-pa"]);
  assert.deepEqual(g.gap.map((x) => x.label), ["Dover pa", "Landscape lighting"]); assert.equal(pageGap(null, ["/"]), null);
});
const serp = (...o) => ({ kind: "serp", organic: o.map(([url, title], i) => ({ position: i + 1, url, title, snippet: "" })) });
await test("links: results that don't name the business are ignored", () => {
  const l = readLinks([serp(["https://x.com/1", "Big Glow of York"], ["https://y.com", "Other"], ["https://bigglow.com/a", "Big Glow"])], { name: "Big Glow LLC", origin: "https://bigglow.com" });
  assert.deepEqual(l.map((x) => x.host), ["x.com"]);
});
const them = { name: "Big Glow", origin: "https://bigglow.com", town: "York" }, page = (h) => ({ html: h, status: 200 });
await test("study: checks each link is there, drops the ones you have, never recommends self-made pages", async () => {
  const q = linkSearches(them), search = async (qs) => qs.map((x) => ({ q: x, serp: q.includes(x) ? serp(["https://yorkchamber.com/m", "Big Glow"], ["https://both.com/list", "Big Glow"], ["https://yelp.com/biz/bg", "Big Glow"], ["https://bigglow.simdif.com/", "Big Glow"], ["https://named.com/p", "Big Glow"]) : serp(["https://yelp.com/biz/a", "A Lights"]) }));
  const fetcher = async (u) => page({ "https://yorkchamber.com/m": 'Big Glow <a href="https://bigglow.com/">x</a>', "https://both.com/list": '<a href="https://bigglow.com">1</a><a href="https://a-lights.com">2</a>', "https://named.com/p": "Big Glow did it" }[u] || "x");
  const s = await studyRival(them, me1, { search, fetcher, sitemap: async () => ["/"] });
  assert.deepEqual(s.links.gap.map((l) => [l.host, l.links]), [["yorkchamber.com", true], ["named.com", false], ["bigglow.simdif.com", null]].sort((a, b) => ["named.com", "yorkchamber.com", "bigglow.simdif.com"].indexOf(a[0]) - ["named.com", "yorkchamber.com", "bigglow.simdif.com"].indexOf(b[0])));
  assert.match(howToGet(s.links.gap.at(-1)), /don't copy/);
  assert.equal(beatPlan({ ...them, why: [] }, { study: s }).ahead.find((a) => /Links/.test(a.what)).them, "yorkchamber.com");
  assert.ok(!beatPrompt(me1, { ...them, why: [] }, {}, { study: s }).includes("simdif"));
});
await test("study: Google not read for you means links aren't compared", async () => {
  const q = linkSearches(them), s = await studyRival(them, me1, { search: async (qs) => qs.map((x) => ({ q: x, serp: q.includes(x) ? serp(["https://z.com", "Big Glow"]) : null })), fetcher: async () => null, sitemap: async () => null });
  assert.equal(s.links, null); assert.equal(s.pages, null);
});
await test("what you decided survives the next look at competitors, and names are escaped", async () => {
  globalThis.fetch = async () => new Response("<title>T</title>");
  const r = await lookAtRivals([{ origin: them.origin, name: "B" }], { study: { x: 1 }, not: ["y"], list: {} }); assert.deepEqual([r.study, r.not], [{ x: 1 }, ["y"]]);
  assert.ok(!bigRivalsHtml([{ name: "<img src=x>", origin: null, why: ["<b>"], above: [], services: [] }], {}, () => ({})).includes("<img"));
});
await test("listing sites aren't mistaken for clubs", () => { assert.match(howToGet({ host: "bbb.org", url: "https://bbb.org/x", kind: "reviews" }), /listing site/); });
console.log(`${n} passed`);
