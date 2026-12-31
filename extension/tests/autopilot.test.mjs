// Autopilot: the grade, the stage, goals and their progress, how long it runs, and the PC side (scripts/autopilot).
// Run: node extension/tests/autopilot.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addRun, autopilotHtml, autopilotRows, briefText, fillStart, goalProgress, goalsForm, gradeOf, reachOf, setupPrompt, stageOf, stateOf, suggestGoals, turnOff, turnOn } from "../lib/autopilot.js";

let n = 0; const test = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const T = Date.parse("2026-12-31T12:00:00Z"), DAY = 864e5, origin = "https://a.com";
const biz = { name: "A <Lighting>", origin, category: "Lighting contractor", services: ["Roofline lights"], locations: ["York, PA"] };
const town = (label, km, rank, above = []) => ({ label, km, rank, read: true, src: "google", above, home: km === 0, results: [{ list: [{ me: true, v: 12 }] }] });
const area = (ranks, rivals = [80, 60, 40]) => ({ t: new Date(T).toISOString(), towns: ranks.map(([km, r, a], i) => town(`Town ${i}`, km, r, a)), competitors: rivals.map((v, i) => ({ name: "R" + i, reviews: v })) });
const scan = { page: { scannedAt: new Date(T).toISOString() }, scores: { overall: 90 }, results: [{ id: "site-contact", ratio: 1 }, { id: "site-trust", ratio: 0.5 }] };
const strong = { biz, scan, area: area([[0, 1], [10, 1], [20, 2], [30, 3], [60, null], [70, null]]) };
const weak = { biz, area: { ...area([[0, null], [10, null], [20, 14]]), towns: area([[0, null], [10, null], [20, 14]]).towns.map((t) => ({ ...t, results: [{ list: [{ me: true, v: 2 }] }] })) } };

await test("nothing measured is no grade, never a zero", () => {
  const g = gradeOf({ biz }); assert.equal(g.score, null); assert.equal(g.letter, null); assert.equal(g.measured, 0); assert.equal(stageOf({ biz }), "unknown");
  assert.equal(gradeOf({ biz, scan }).score, null, "a website alone isn't a grade of the business");
  assert.equal(gradeOf({ biz, scan, audit: { me: { reviews: 30 } } }).score, null, "nor without knowing where it ranks");
});
await test("a part that wasn't measured doesn't pull the grade down", () => {
  const g = gradeOf(strong), w = g.parts.filter((p) => p.score != null);
  assert.equal(g.parts.find((p) => p.id === "ai").score, null);
  assert.equal(g.score, Math.round(w.reduce((a, p) => a + p.score * p.weight, 0) / w.reduce((a, p) => a + p.weight, 0)));
  assert.equal(g.parts.find((p) => p.id === "trust").score, 75);
  assert.equal(g.parts.reduce((a, p) => a + p.weight, 0), 100);
});
await test("reach is how far out it holds the top three, not the furthest lucky town", () => {
  assert.equal(reachOf(strong.area), 19); assert.equal(reachOf(null), null); assert.equal(reachOf(weak.area), 0);
  assert.equal(reachOf(area([[0, 1], [10, null], [20, null], [30, null], [90, 1]])), 1);
});
await test("the stage and the goals fit where the business is", () => {
  assert.equal(stageOf(weak), "zero"); assert.equal(suggestGoals(weak)[0].k, "home"); assert.ok(!suggestGoals(weak).some((g) => g.k === "reach"));
  assert.equal(stageOf(strong), "established"); assert.equal(suggestGoals(strong).find((g) => g.k === "reach").miles, 40, "19 miles doubled");
});
await test("progress comes from measurements, and unknown stays unknown", () => {
  const p = goalProgress({ k: "reach", miles: 20 }, strong); assert.deepEqual([p.now, p.done], [4, true]);
  const far = goalProgress({ k: "reach", miles: 100 }, strong); assert.equal(far.done, false); assert.match(far.text, /aren't scanned yet/);
  assert.equal(goalProgress({ k: "reviews", n: 40 }, strong).text, "12 of 40"); assert.equal(goalProgress({ k: "clicks" }, strong).share, null);
  for (const k of ["home", "clients", "service", "rival"]) assert.equal(goalProgress({ k, name: "x" }, { biz }).done, false);
  assert.equal(goalProgress({ k: "clicks" }, { biz, gsc: { days: [["d", 9], ["e", 9]] } }, { clicks: 12 }).done, true);
});
await test("it stops by itself: after its time, or when the goals are reached", () => {
  const on = turnOn(null, { goals: [{ k: "reach", miles: 20 }], until: "week" }, strong, T);
  assert.equal(stateOf(on, strong, T + 6 * DAY).on, true); assert.equal(stateOf(on, strong, T + 8 * DAY).why, "ended");
  assert.equal(stateOf(turnOn(null, { goals: on.goals, until: "goal" }, strong, T), strong, T).why, "reached");
  assert.equal(stateOf(turnOn(null, { goals: on.goals, until: "open" }, strong, T), strong, T + 900 * DAY).on, true); assert.equal(stateOf(turnOff(on), strong, T).why, "off");
});
await test("changing goals keeps the start and the end date; turning it on again after it ended starts over", () => {
  const on = turnOn(null, { goals: [{ k: "home" }], until: "week" }, strong, T), more = turnOn(on, { goals: [{ k: "reviews", n: 30 }], until: "week" }, weak, T + DAY);
  assert.deepEqual(more.start, on.start); assert.equal(more.until.ends, on.until.ends);
  const again = turnOn(on, { goals: [{ k: "home" }], until: "week" }, weak, T + 20 * DAY); assert.notEqual(again.start.score, on.start.score); assert.ok(Date.parse(again.until.ends) > T + 26 * DAY);
});
await test("what wasn't measured at the start is filled in once", () => {
  const on = turnOn(null, { goals: [{ k: "home" }], until: "open" }, { biz, scan }, T); assert.equal(on.start.score, null);
  const s = fillStart(on.start, strong, T); assert.equal(s.score, gradeOf(strong).score); assert.equal(s.parts.website, 90); assert.equal(fillStart(s, { ...strong, scan: { ...scan, scores: { overall: 50 } } }), null);
});
await test("the card, the home line and the messages: nothing broken, names escaped", () => {
  const cfg = turnOn(null, { goals: [{ k: "reach", miles: 40 }, { k: "rival", name: "R<0>" }, { k: "service", name: "Roof" }], until: "month" }, strong, Date.now()), log = addRun({ chat: { title: "My chat" } }, { did: "Added <b>a job</b>", ask: "A photo?" });
  const all = [autopilotHtml(strong, cfg, log), autopilotHtml({ biz }, null, null), autopilotHtml(strong, cfg, null), goalsForm(strong, cfg, ["Riv\"al"]), autopilotRows([{ site: { name: biz.name, origin }, cfg, log, d: strong }]), briefText(strong, cfg), setupPrompt({ biz }, cfg)];
  for (const h of all) assert.ok(!/undefined|NaN|\bnull\b|\[object/.test(h), h);
  assert.ok(!/<Lighting>|<b>a job|R<0>/.test(all.slice(0, 5).join(""))); assert.match(all[0], /Needs you:/); assert.match(all[2], /id="apcopy"/); assert.ok(!all[0].includes("apcopy")); assert.match(all[4], /Needs you: A photo/);
  assert.equal(autopilotRows([{ site: {}, cfg: null, d: {} }]), "");
});
await test("the PC side: goals, a linked chat, reports, off; nothing sent without sync", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sgm-ap-")), cli = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../scripts/autopilot/autopilot.mjs");
  const run = (...a) => { const r = spawnSync(process.execPath, [cli, ...a], { encoding: "utf8", env: { ...process.env, SGM_AUTOPILOT_DIR: dir } }); return { ...r, out: r.stdout + r.stderr }; };
  assert.match(run("brief", "a.com").out, /^AUTOPILOT: OFF/); assert.equal(run("goals", "a.com", "--goal", "fame").status, 1); assert.equal(run("join", "a.com", "--dir", path.join(dir, "no")).status, 1);
  assert.match(run("goals", "a.com", "--goal", "reach:40", "--goal", "clients", "--until", "month").out, /on until .*out to 40 miles; .*expensive homes/);
  assert.match(run("join", "https://a.com/x", "--name", "A", "--dir", dir, "--chat", "local_1", "--chat-title", "Chat A").out, /chat Chat A/);
  run("report", "a.com", "--did", "Fixed the title", "--ask", "Photos?");
  const b = run("brief", "a.com").out; assert.match(b, /^AUTOPILOT: ON/); assert.match(b, /Chat A \(local_1\)/); assert.match(b, /Fixed the title Asked the owner: Photos\?/); assert.match(b, /UNKNOWN/);
  assert.match(run("list").out, /https:\/\/a\.com: on until .*; chat Chat A; last run \d{4}/); run("off", "a.com"); assert.match(run("brief", "a.com").out, /^AUTOPILOT: OFF/);
  assert.match(run("link").out, /terminal yourself/); fs.rmSync(dir, { recursive: true, force: true });
});
console.log(`\n${n} tests passed`);
