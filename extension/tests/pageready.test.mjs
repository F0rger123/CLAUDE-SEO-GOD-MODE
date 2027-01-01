// When the phone app stops waiting for a Google page (mobile/src/pageready.js). No browser needed.
// Run: node extension/tests/pageready.test.mjs      (exits non-zero if any check fails)
import assert from "node:assert/strict";
import { mapsReady, serpReady } from "../../mobile/src/pageready.js";

let failed = 0, passed = 0;
const test = (name, fn) => { try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${e.message.split("\n").join("\n  ")}`); } };
/** Read a page every 400 ms; at(ms) is what it shows then. Returns when it was taken and what was on it. */
const play = (fn, at, page = () => ({}), arg) => {
  const mem = {};
  for (let ms = 800; ms < 60000; ms += 400) { const v = at(ms), r = fn(v, { ready: "loading", sinceLoad: -1, ms, mem, ...page(ms) }, arg); if (r === "done" || r === "blocked") return { ms, v, r }; }
  return null;
};
const serp = (n, ai = null, x = {}) => ({ kind: "serp", ended: n > 6, organic: Array(n).fill({}), local: [], ai: ai && { places: Array(ai[0]).fill({}), text: "x".repeat(ai[1]) }, ...(ai ? { aiPending: !ai[0] && ai[1] < 200 } : {}), ...x });

test("a page Google keeps loading is taken once what it shows stands still", () => {
  const r = play(serpReady, (ms) => serp(ms < 1600 ? 3 : 8));
  assert.ok(r.ms >= 4000 && r.ms <= 4800, `taken at ${r.ms} ms`); assert.equal(r.v.organic.length, 8);
});
test("an AI answer that comes after the results is waited for, until it's written", () => {
  const r = play(serpReady, (ms) => (ms < 3600 ? serp(9) : ms < 5200 ? serp(9, [0, 20]) : ms < 6400 ? serp(9, [0, 300]) : serp(9, [4, 700])));
  assert.equal(r.v.ai.places.length, 4); assert.ok(r.ms <= 9000, `taken at ${r.ms} ms`);
});
test("results that stop coming halfway are never taken while the page loads", () => {
  assert.equal(play(serpReady, (ms) => serp(ms < 20000 ? 2 : 9)).v.organic.length, 9);
});
test("a finished page with its AI answer is taken at once; an AI answer that never comes doesn't hold it forever", () => {
  assert.equal(play(serpReady, () => serp(8, [3, 400]), () => ({ ready: "complete", sinceLoad: 100 })).ms, 800);
  assert.ok(play(serpReady, () => serp(8, [0, 10])).ms <= 15600);
});
test("no results yet: never taken while it's loading", () => {
  assert.equal(play(serpReady, () => serp(0)), null);
  assert.ok(play(serpReady, () => serp(0), (ms) => ({ ready: "complete", sinceLoad: ms - 1000 })).ms <= 6800);
});
test("a robot check is shown to you, or ends the searches", () => {
  assert.equal(play(serpReady, () => ({ kind: "other", blocked: true })).r, "blocked");
  assert.equal(play(serpReady, () => ({ kind: "other", blocked: true }), undefined, false).r, "done");
});
const maps = (n, x = {}) => ({ kind: "maps", places: Array(n).fill({}), ...x });
test("Maps: 20 places, the end of the list, or six seconds with nothing new", () => {
  assert.equal(play(mapsReady, (ms) => maps(ms < 3000 ? 10 : 20), undefined, 20).v.places.length, 20);
  assert.equal(play(mapsReady, () => maps(7, { end: true }), undefined, 20).ms, 800);
  const r = play(mapsReady, (ms) => maps(ms < 2000 ? 0 : ms < 3600 ? 10 : 13), undefined, 20);
  assert.equal(r.v.places.length, 13); assert.ok(r.ms >= 9600 && r.ms <= 10200, `taken at ${r.ms} ms`);
  assert.equal(play(mapsReady, () => maps(0, { business: { name: "X" } })).ms, 800);
});
console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
