// Next moves (lib/moves.js): what it says, and what it must keep quiet about. Run: node extension/tests/moves.test.mjs
import assert from "node:assert/strict";
import { areaMark, checkMoves, hideMove, movesFor, movesHtml, newsLine, scanMark, townMoves, visibleMoves } from "../lib/moves.js";

import { parseUpdates, settling } from "../lib/gupdates.js";

let n = 0;
const test = (name, fn) => { fn(); n++; console.log("ok -", name); };
const NOW = Date.parse("2026-12-27T12:00:00Z"), T1 = "2026-12-19T10:00:00Z", T2 = "2026-12-26T10:00:00Z";
const site = { origin: "https://a.com", name: "A Lighting", keywords: ["lighting york pa"] };
const town = (label, rank, x = {}) => ({ label, rank, read: true, src: "google", above: [], ...x });
const area = (towns, x = {}) => ({ t: T2, biz: 1, keyword: "lighting", searches: ["lighting", "lights"], towns, ...x });
const scan = (results, x = {}) => ({ page: { scannedAt: T2 }, rubricVersion: "2.1", scores: { overall: 80 }, results, ...x });
const run = (d) => movesFor({ site, now: NOW, ...d });
const kinds = (ms) => ms.map((m) => m.id.split("|")[1].split(":")[0]);

test("a town that fell off the top spot is an alert, and names who is above", () => {
  const was = areaMark(area([town("York, PA", 1)], { t: T1 }));
  const ms = run({ area: area([town("York, PA", 4, { above: ["Rival Co"] })], { was }), scan: scan([]) });
  assert.equal(ms[0].kind, "alert");
  assert.match(ms[0].why, /York, PA \(#1 to #4\)/);
  assert.match(ms[0].why, /Rival Co/);
  assert.ok(!kinds(ms).includes("close"), "a town that just fell isn't also offered as nearly there");
});
test("a map from before places counted businesses only is never compared with a new one", () => {
  const was = areaMark(area([town("York, PA", 6)], { t: T1, biz: undefined }));
  assert.deepEqual(townMoves(area([town("York, PA", 1)], { was })), { down: [], up: [] });
});
test("everyday movement (#5 to #6) says nothing", () => {
  const was = areaMark(area([town("York, PA", 5)], { t: T1 }));
  assert.deepEqual(townMoves(area([town("York, PA", 6)], { was })), { down: [], up: [] });
});
test("Google and Maps ranks are never compared with each other", () => {
  const was = areaMark(area([town("York, PA", 1)], { t: T1 }));
  assert.deepEqual(townMoves(area([town("York, PA", 9, { src: undefined })], { was })), { down: [], up: [] });
});
test("maps made with different searches are never compared", () => {
  const was = areaMark(area([town("York, PA", 1)], { t: T1, searches: ["roofing"] }));
  assert.deepEqual(townMoves(area([town("York, PA", 9)], { was })), { down: [], up: [] });
});
test("the same searches in another order are the same map", () => {
  const was = areaMark(area([town("York, PA", 1)], { t: T1, searches: ["lights", "Lighting"] }));
  assert.equal(townMoves(area([town("York, PA", 5)], { was })).down.length, 1);
});
test("a town that couldn't be read isn't a drop", () => {
  const was = areaMark(area([town("York, PA", 1)], { t: T1 }));
  assert.equal(townMoves(area([town("York, PA", null, { read: false })], { was })).down.length, 0);
});
test("Google page one to only on Maps reads as off page one", () => {
  const was = areaMark(area([town("York, PA", 2)], { t: T1 }));
  const m = townMoves(area([town("York, PA", 3, { viaMaps: true })], { was }));
  assert.deepEqual([m.down[0].from, m.down[0].to], [2, null]);
});
test("a check that broke is the first thing said", () => {
  const before = scan([{ id: "x", name: "Pages can be indexed", ratio: 1 }]);
  const ms = run({ scan: scan([{ id: "x", name: "Pages can be indexed", ratio: 0, gain: 6, detail: "noindex on 3 pages" }], { was: scanMark(before) }) });
  assert.equal(kinds(ms)[0], "broke");
  assert.match(ms[0].why, /noindex on 3 pages/);
  assert.ok(!kinds(ms).includes("fix"), "not listed twice");
});
test("a new rubric version doesn't look like the site broke", () => {
  const before = scan([{ id: "x", ratio: 1 }], { rubricVersion: "2.0" }), now = scan([{ id: "x", ratio: 0, gain: 3 }], { was: scanMark(before) });
  assert.deepEqual(checkMoves(now), { broke: [], fixed: [] });
  assert.ok(!kinds(run({ scan: now, trend: [{ t: T1, overall: 95 }, { t: T2, overall: 80 }] })).includes("score"));
});
test("a check that couldn't be measured isn't broken", () => {
  assert.equal(checkMoves(scan([{ id: "x", ratio: null }], { was: scanMark(scan([{ id: "x", ratio: 1 }])) })).broke.length, 0);
});
test("near the top and missing towns become to-dos; only towns the business serves count as missing", () => {
  const ms = run({ biz: { areas: ["Dover"], locations: [] }, scan: scan([]), area: area([town("Lewisberry, PA", 2, { above: ["B"] }), town("Dover, PA", null), town("Lancaster, PA", null)]) });
  assert.ok(ms.find((m) => /Lewisberry, PA: you're #2/.test(m.title)));
  const gone = ms.find((m) => m.id.includes("|gone:"));
  assert.match(gone.title, /Dover, PA/); assert.doesNotMatch(gone.why, /Lancaster/);
});
test("a keyword that dropped out of the top 3", () => {
  const ms = run({ scan: scan([]), kwpos: [{ q: "lighting york pa", pos: 2, t: T1 }, { q: "lighting york pa", pos: null, t: T2 }] });
  assert.match(ms.find((m) => m.id.includes("|kw:")).why, /#2 to off page one/);
});
test("ChatGPT leaving you out names the sites it used", () => {
  const ms = run({ scan: scan([]), ai: { t: T2, rows: [{ q: "best lights york", mentioned: [], others: ["houzz.com"], was: true }] } });
  const m = ms.find((x) => x.id.includes("|ai:"));
  assert.match(m.why, /houzz\.com/); assert.match(m.why, /named you last time/);
});
test("nothing saved: one move, scan it. Everything fine: silence", () => {
  assert.deepEqual(kinds(run({})), ["scan"]);
  assert.deepEqual(run({ scan: scan([{ id: "x", ratio: 1 }]), area: area([town("York, PA", 1)]) }), []);
});
test("Done and Later hide a move until their time; the news line leads with what got worse", () => {
  const ms = run({}), hidden = hideMove({ old: NOW - 1 }, ms[0].id, 1000, NOW);
  assert.deepEqual(Object.keys(hidden), [ms[0].id]);
  assert.equal(visibleMoves(ms, hidden, NOW).length, 0);
  assert.equal(visibleMoves(ms, hidden, NOW + 1001).length, 1);
  assert.equal(newsLine(ms), null);
  assert.match(newsLine([{ kind: "win", title: "Up", origin: "a" }, { kind: "alert", title: "Down", origin: "a" }]).body, /^Down/);
});
test("names from websites can't add HTML", () => {
  const ms = run({ scan: scan([{ id: "x", name: "<img src=x>", ratio: 0, gain: 5, detail: "\"><script>" }]) });
  assert.doesNotMatch(movesHtml(ms), /<img|<script/);
});
test("a core update explains a drop: said once, and next to the drop; a week after it ends it's silent", () => {
  const inc = (x) => ({ service_name: "Ranking", external_desc: "December 2026 core update", ...x });
  const list = parseUpdates([inc({ end: "2026-12-22T10:00:00Z", updates: [{ when: "2026-12-16T10:00:00Z", text: "Released the December 2026 core update on December 2, 2026." }, { when: "2026-11-24T10:00:00Z", text: "Preannounced the update" }] }),
    { ...inc({ updates: [{ when: "2026-12-16T10:00:00Z", text: "Preannounced the January update." }] }), external_desc: "January 2027 core update" }]);
  assert.deepEqual(list.map((u) => [u.kind, u.start, u.end]), [["core", "2026-12-02", "2026-12-22"]]);
  const was = areaMark(area([town("York, PA", 1)], { t: T1 })), updates = { t: NOW, list };
  const ms = run({ area: area([town("York, PA", 5)], { was }), scan: scan([]), updates });
  assert.match(ms.find((m) => m.kind === "alert").how, /core update may be behind this/);
  assert.equal(kinds(ms).filter((k) => k === "google").length, 1);
  assert.equal(settling(updates, NOW + 5 * 864e5), null);
  assert.equal(settling({ t: NOW - 9 * 864e5, list: [{ ...list[0], end: null }] }, NOW), null, "an old list can't say one is still running");
});

console.log(`${n} passed`);
