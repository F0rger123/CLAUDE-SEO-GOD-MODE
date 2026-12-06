// The phone app reads Google one search after another in the same window. A read that arrives late, from the page
// before, must not count for the next search (it put one town's results on the next town of the area map).
// Run: node extension/tests/pageorder.test.mjs      (exits non-zero if any check fails)
import assert from "node:assert/strict";
globalThis.window = globalThis;
const { pageSearch, readFor } = await import("../../mobile/src/native.js");

const g = (q) => ({ url: "https://www.google.com/search?" + new URLSearchParams({ q, hl: "en", gl: "us", pws: "0" }) });
const batch = ["led lighting Hershey, PA", "led lighting Hanover, PA", "led lighting Gettysburg, PA"];

assert.equal(pageSearch(g("Lighting  Contractor Hanover, PA")), "lighting contractor hanover, pa");
assert.equal(pageSearch({ url: "https://www.google.com/maps/search/led+lighting+Hanover,+PA/@39.8,-76.9,12z?hl=en" }), "led lighting hanover, pa");
assert.equal(pageSearch({ url: "https://www.google.com/maps/place/Mason-Dixon+LED/@39.8" }), null);
assert.equal(pageSearch({ url: "https://chatgpt.com/c/123" }), null);

// Hanover's search, but the window still showed Hershey's page: not Hanover's.
assert.equal(readFor(g("led lighting Hershey, PA"), batch[1], batch), false);
assert.equal(readFor(g("led lighting Hanover, PA"), batch[1], batch), true);
// Google reworded the search (or the page doesn't say): still counts.
assert.equal(readFor(g("led lights Hanover PA"), batch[1], batch), true);
assert.equal(readFor({ url: "https://www.google.com/maps/place/x" }, batch[1], batch), true);
// Maps searches, written the way Google rewrites them.
const maps = ["led lighting Hershey, PA", "led lighting Hanover, PA"];
assert.equal(readFor({ url: "https://www.google.com/maps/search/led+lighting+Hershey,+PA/@40.2,-76.6,12z" }, maps[1], maps), false);
assert.equal(readFor({ url: "https://www.google.com/maps/search/led%20lighting%20Hanover%2C%20PA?hl=en&gl=us" }, maps[1], maps), true);
console.log("page order: all checks passed");
