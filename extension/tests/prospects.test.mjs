// The phone's Prospect tab: finding businesses, what to offer them, the list, messages, follow-ups and the export.
// Run: node extension/tests/prospects.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// The app's files import ./lib, which the build fills in: the same layout is made in a temporary folder.
const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sgm-prospects-"));
fs.writeFileSync(path.join(tmp, "package.json"), '{"type":"module"}');
for (const f of ["leads.js", "prospect.js"]) fs.copyFileSync(path.join(repo, "mobile", "src", f), path.join(tmp, f));
fs.cpSync(path.join(repo, "extension", "lib"), path.join(tmp, "lib"), { recursive: true });
const L = await import(pathToFileURL(path.join(tmp, "leads.js"))), P = await import(pathToFileURL(path.join(tmp, "prospect.js")));

let n = 0; const test = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const DAY = 864e5, T = new Date(2026, 11, 30, 12).getTime(); // a Wednesday
const me = { ...L.blankMe(), name: "Sam Rivers", business: "Rivers Studio", phone: "(555) 010-0100", trades: ["Roofer", "Painter"], towns: ["York, PA", "Hanover, PA"] };
const bare = { name: "Hi Roofing LLC", trade: "Roofer", town: "York, PA", noSite: true, phone: "(717) 555-0100", reviews: 24, rating: 4.8, position: 12 };
const weak = { name: "Old Roof Co", trade: "Roofer", town: "York, PA", origin: "https://oldroof.example", scores: { overall: 48, seo: 50, aeo: 40, geo: 45 }, fixes: ["Page titles"], reviews: 60, rating: 4.7, position: 2, phone: "717-555-0101" };
const good = { name: "Fine Roofs", trade: "Roofer", town: "York, PA", origin: "https://fine.example", scores: { overall: 95 }, reviews: 200, rating: 4.9, position: 1 };

await test("offers come only from what was measured", () => {
  assert.deepEqual(L.offersFor({ name: "X", trade: "Roofer", town: "York, PA" }), [], "nothing measured, nothing offered");
  assert.equal(L.offersFor(bare)[0].k, "websites"); assert.ok(L.offersFor(bare).some((o) => o.k === "seo" && /12th/.test(o.fact)));
  assert.ok(!L.offersFor(weak).some((o) => ["software", "ads", "social", "video"].includes(o.k)), "the website's pages weren't read");
  assert.ok(L.offersFor({ ...weak, site: { read: true, socials: [], form: false, booking: false, ads: false, video: false } }).some((o) => o.k === "software"));
  assert.ok(L.offersFor(bare, ["seo"]).every((o) => o.k === "seo"), "only what you sell");
  assert.ok(!L.offersFor({ ...bare, noSite: null }).some((o) => o.k === "websites"), "not opened isn't 'no website'");
});
await test("busy businesses with a real need come first", () => {
  assert.equal(L.fitOf(bare).label, "Strong"); assert.ok(L.fitOf(bare).score > L.fitOf({ ...bare, reviews: 0, rating: null }).score); assert.ok(L.fitOf(good).need < 16);
  const f = L.fitOf(bare); assert.equal(f.score, f.need + f.busy + f.reach); assert.ok(f.score <= 100);
});
await test("a new search adds people and never loses anyone", () => {
  const a = L.addFound([], [bare, weak, good], { me, now: T }); assert.equal(a.added.length, 2); assert.equal(a.fine, 1);
  let list = a.list.map((l) => (l.name === "Hi Roofing LLC" ? { ...L.logTouch(l, "text", T), note: "call after 5" } : l));
  const b = L.addFound(list, [{ ...bare, name: "Hi Roofing", reviews: 31, phone: "7175550100" }], { me, now: T + DAY });
  assert.equal(b.list.length, 2); assert.equal(b.known, 1); const hi = b.list.find((l) => l.name === "Hi Roofing LLC");
  assert.equal(hi.stage, "contacted"); assert.equal(hi.note, "call after 5"); assert.equal(hi.reviews, 31);
  assert.equal(L.addFound(list, [], { me }).list.length, 2);
});
await test("your own clients and the ones you skip stay out", () => {
  assert.equal(L.addFound([], [weak], { me, mine: [{ name: "Old Roof", origin: "https://www.oldroof.example" }] }).left, 1);
  assert.equal(L.addFound([], [bare], { me: { ...me, skip: ["hi roofing"] } }).left, 1);
  assert.equal(L.addFound([], [weak], { me: { ...me, skip: ["oldroof.example"] } }).left, 1); assert.equal(L.addFound([], [bare], { me: { ...me, skip: [" "] } }).left, 0);
});
await test("follow-ups are set by themselves and never on a weekend", () => {
  let l = L.addFound([], [bare], { me, now: T }).list[0];
  l = L.logTouch(l, "text", T); assert.equal(l.next, "2027-01-04", "three days on is a Saturday, so Monday"); assert.equal(L.stepOf(l), 1);
  const at = new Date(2027, 0, 4, 9).getTime(); assert.equal(L.todayList([l], { me, now: at }).due.length, 1); assert.equal(L.todayList([l], { me, now: T }).due.length, 0);
  l = L.logTouch(l, "email", at); assert.equal(l.next, "2027-01-11"); l = L.setStage(l, "talking", at); assert.ok(l.repliedAt); assert.equal(L.stepOf(l), 0);
  assert.equal(L.setStage(l, "won", at).next, null); assert.equal(L.setStage(l, "nope").stage, "talking");
  const r = L.reminders([{ ...l, next: "2026-12-01" }, { ...l, name: "B", next: "2027-01-06" }], at); assert.deepEqual(r.map((x) => x.day), ["2027-01-05", "2027-01-06"]);
});
await test("today stops at your daily number and leaves out a client's competitor", () => {
  const list = L.addFound([], [bare, weak], { me, now: T }).list; assert.equal(L.todayList(list, { me: { ...me, goal: 1 }, now: T }).fresh.length, 1);
  assert.equal(L.todayList(list, { me, conflict: (l) => l.name.startsWith("Old"), now: T }).fresh.length, 1);
  assert.equal(L.todayList([L.logTouch(list[0], "text", T), list[1]], { me: { ...me, goal: 1 }, now: T }).fresh.length, 0, "today's one is done");
});
await test("messages use the facts, change with each follow-up, and leave blanks when you aren't set up", () => {
  const first = L.draft(bare, me, "text").body; assert.match(first, /Sam Rivers with Rivers Studio/); assert.match(first, /doesn't link to a website/); assert.ok(first.length < 320, first.length);
  const l = L.logTouch({ ...bare, stage: "new" }, "text", T); assert.notEqual(L.draft(l, me, "text").body, first);
  const mail = L.draft(bare, { ...me, address: "1 Main St" }, "email"); assert.ok(mail.subject); assert.match(mail.body, /no thanks/); assert.match(mail.body, /1 Main St/);
  assert.match(L.draft(bare, L.blankMe(), "email").body, /\[Your name\]/);
  for (const k of Object.keys(L.KINDS)) for (let s = 0; s < 4; s++) for (const p of [bare, weak, { name: "Zed" }]) { const d = L.draft(p, me, k, s).body; assert.ok(d && !/undefined|null|NaN/.test(d), k + s + d); }
});
await test("prompts carry the facts, keep to them, and say what wasn't found", () => {
  const d = L.promptFor(bare, me, "demo"); assert.match(d, /Website: none/); assert.match(d, /noindex/); assert.match(d, /Don't make up reviews/); assert.match(L.promptFor(weak, me, "pitch"), /\[price\]/);
  assert.match(L.promptFor({ name: "Zed" }, me, "prep"), /Nothing clear yet/); for (const k of Object.keys(L.PROMPTS)) assert.ok(!/undefined|null/.test(L.promptFor(weak, me, k)));
});
await test("searches rotate through every trade and town, then wait a month", () => {
  let log = {}; const seen = []; for (let i = 0; i < 4; i++) { const [x] = L.nextSearches(me, log, 1, T + i); seen.push(x.trade + x.town); log = L.logSearch(log, x, { added: 0 }, T + i); }
  assert.equal(new Set(seen).size, 4); assert.equal(seen[0], "RooferYork, PA"); assert.deepEqual(L.nextSearches(me, log, 3, T + 5), []); assert.equal(L.nextSearches(me, log, 3, T + 31 * DAY).length, 3);
  assert.equal(L.searchDue({ auto: "off" }, 0), false); assert.equal(L.searchDue({ auto: "day" }, T, T + DAY), true); assert.equal(L.searchDue({ auto: "week" }, T, T + DAY), false);
});
await test("the spreadsheet has Outreach's columns and can't run a formula", () => {
  const l = { ...L.logTouch({ ...bare, stage: "new", name: '=cmd|"x"' }, "call", T), note: "a, b" }, csv = L.toCsv([l], me).split("\r\n");
  assert.equal(csv[0], "name,business,email,phone,channel,link,notes,status,contacted_on,follow_up_on"); assert.ok(csv[1].startsWith(`"'=cmd`)); assert.match(csv[1], /,phone,.*,contacted,2026-12-30,2027-01-04$/);
});
await test("a website's own pages give an email, socials and what's missing", () => {
  const f = P.siteFacts([{ url: "https://oldroof.example/", html: `<p>Mail info@oldroof.example</p><img src="a@2x.png"><a href="https://www.facebook.com/oldroof/">f</a><a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a><footer>© 2015-2019 Old Roof</footer>` }], new Date(T));
  assert.deepEqual(f.emails, ["info@oldroof.example"]); assert.deepEqual(f.socials, ["https://www.facebook.com/oldroof"]); assert.equal(f.year, 2019); assert.equal(f.form, false); assert.equal(f.mobile, false); assert.equal(f.https, true);
  const g = P.siteFacts([{ url: "https://a.example/", html: `<meta name="viewport" content="x"><form><input type="email"></form><script>fbq('init')</script><a data-cfemail="422b2c242d02236c272d">x</a><a href="https://calendly.com/a">Book</a>` }], new Date(T));
  assert.ok(g.form && g.ads && g.booking && g.mobile); assert.equal(g.year, null);
});
await test("a page drawn by scripts says nothing about a missing form", async () => {
  assert.equal(await P.readSite("https://a.example", async (u) => ({ url: u, status: 200, html: "<div id=root></div><script>lots of words here that are code and not text on the page at all</script>" })), null);
  assert.equal(await P.readSite("https://a.example", async (u) => ({ url: u, status: 403, html: "" })), null);
});
await test("a search opens only the unsure ones, rates the busiest first and skips who's known", async () => {
  const asked = [], rated = [], maps = async (q, { list }) => { asked.push(q); return list ? { places: [{ name: "A Roof", website: "https://a.example/", reviews: 5, position: 1 }, { name: "B Roof", website: "https://b.example/", reviews: 90, position: 2 },
    { name: "C Roof", position: 3 }, { name: "D Roof", website: "https://facebook.com/d", position: 4 }, { name: "Ad", sponsored: true }, { name: "Client Roof", website: "https://client.example", position: 5 }] } : { business: { name: "C Roof", phone: "1", website: null } }; };
  const r = await P.findProspects({ trade: "Roofer", town: "York, PA", searchMaps: maps, rate: async (o) => { rated.push(o); return { scores: { overall: 50 }, checks: [{ name: "Titles", ratio: 0, gain: 3 }] }; }, read: async () => null, skip: (p) => p.name === "Client Roof", known: (p) => (p.name === "A Roof" ? { ratedAt: T } : null), now: T });
  assert.equal(asked.length, 2); assert.deepEqual(rated, ["https://b.example"]); assert.equal(r.list.length, 4); assert.equal(r.list.find((p) => p.name === "C Roof").noSite, true);
  assert.equal(r.list.find((p) => p.name === "D Roof").socialOnly, "Facebook"); assert.deepEqual(r.list[0].top, { name: "B Roof", reviews: 90 }); assert.deepEqual(r.list.find((p) => p.name === "B Roof").fixes, ["Titles"]);
  await assert.rejects(P.findProspects({ trade: "x", town: "y", searchMaps: async () => null, rate: null }), /Google Maps/);
});
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${n} tests passed`);
