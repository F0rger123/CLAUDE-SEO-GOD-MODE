// Search Console, competitor watch and the monthly report. Run: node extension/tests/gsc.test.mjs
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { clear, fillDays, gscHtml, gscMoves, makeGsc, pair, parseKey, periods, points, propertyFor } from "../lib/gsc.js";
import { change, logMoves, passedYou, reviewGains, rivalMoves, rivalsOf, sitemapPaths } from "../lib/rivals.js";
import { monthData, monthsWith, pdfOf, reportHtml, summaryOf } from "../lib/clientreport.js";
import { areaMark, movesFor, newsLine } from "../lib/moves.js";
import { mergeReadings } from "../lib/cloud.js";

let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log("ok -", name); };
const DAY = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 10), END = "2026-12-24", NOW = Date.parse("2026-12-27T18:00:00Z");
/** days of numbers ending on END; f(k) gives [clicks, impressions, position] k days back. */
const daysOf = (count, f) => Array.from({ length: count }, (_, i) => { const k = count - 1 - i; return [iso(Date.parse(END) - k * DAY), ...f(k)]; });
const G = (x = {}) => ({ t: "2026-12-27T10:00:00Z", property: "sc-domain:a.com", start: "2026-11-27", end: END, days: daysOf(70, () => [4, 100, 8]), queries: [], pages: [], devices: [], countries: [], ai: null, sitemaps: [], index: [], month: null, ...x });
const kinds = (ms) => ms.map((m) => m.key.split(":")[0]);

await test("a key file is checked, and a wrong file says what to pick instead", () => {
  assert.throws(() => parseKey("nope"), /isn't a key file/);
  assert.throws(() => parseKey(JSON.stringify({ installed: { client_id: "x" } })), /app sign-in file/);
  assert.deepEqual(Object.keys(parseKey(JSON.stringify({ type: "service_account", client_email: "a@b", private_key: "-----BEGIN PRIVATE KEY-----", project_id: "p" }))), ["email", "key"]);
});
await test("the property that covers a site: closest domain first, never someone else's", () => {
  const l = [{ url: "sc-domain:a.com" }, { url: "https://b.com/" }, { url: "https://b.com/blog/" }];
  assert.deepEqual(propertyFor("https://www.a.com", l).only, null);
  assert.equal(propertyFor("https://shop.a.com", l).only, "//shop.a.com/");
  assert.equal(propertyFor("https://www.b.com", l).url, "https://b.com/");
  assert.equal(propertyFor("https://nota.com", l), null);
});
await test("days nobody saw the site are zeros, and Google being late isn't a drop", () => {
  const rows = (ds, i) => ds.map((d) => ({ keys: [d], clicks: 1, impressions: i, position: 3 }));
  const d = fillDays(rows(["2026-12-20", "2026-12-23"], 1), "2026-12-27");
  assert.deepEqual(d.map((x) => x[2]), [1, 0, 0, 1, 0]);
  assert.equal(fillDays(rows(["2026-12-19", "2026-12-20", "2026-12-21"], 50), "2026-12-27").at(-1)[0], "2026-12-21");
  assert.equal(fillDays(rows(["2026-12-01", "2026-12-02"], 50), "2026-12-27").at(-1)[0], "2026-12-24");
});
await test("small counts bouncing around are not a change", () => {
  assert.equal(clear(3, 8), false); assert.equal(clear(20, 26), false); assert.equal(clear(60, 110), true);
});
await test("a real drop in clicks is an alert; the same numbers say nothing", () => {
  assert.deepEqual(kinds(gscMoves(G())), []);
  const ms = gscMoves(G({ days: daysOf(70, (k) => (k < 28 ? [2, 50, 9] : [5, 100, 7])) }));
  assert.deepEqual(kinds(ms), ["gscclicks"]); assert.match(ms[0].title, /140 to 56/); assert.equal(ms[0].kind, "alert");
});
await test("a new site with no full period before gets no comparisons", () => {
  const g = G({ days: daysOf(40, (k) => (k < 28 ? [1, 10, 9] : [9, 100, 4])), pages: [{ k: "https://a.com/x", c: 0, i: 5, p: 9, pc: 40, pi: 90, pp: 3 }] });
  assert.deepEqual(gscMoves(g), []); assert.doesNotMatch(gscHtml(g), /▲|▼|The 28 days before<|class="(up|down)"/);
});
await test("a page Google dropped is an alert; a redirect or a never-listed page isn't", () => {
  const index = [{ u: "https://a.com/roofs", ok: false, state: "Crawled - currently not indexed", had: true }, { u: "https://a.com/old", ok: false, state: "Page with redirect", had: true }, { u: "https://a.com/new", ok: false, state: "Discovered", had: false }];
  const ms = gscMoves(G({ index })); assert.deepEqual(kinds(ms), ["gscindex"]); assert.match(ms[0].title, /dropped \/roofs/); assert.doesNotMatch(ms[0].why, /old|new/);
});
await test("a search on page 1 that fell, and one that is nearly there", () => {
  const ms = gscMoves(G({ queries: [{ k: "roof repair", c: 1, i: 60, p: 9.5, pc: 5, pi: 80, pp: 4, u: "https://a.com/repair" }] }));
  assert.deepEqual(kinds(ms).sort(), ["gscfell", "gscnear"]); assert.match(ms.find((m) => m.kind === "do").how, /\/repair/);
});
await test("lists keep what vanished", () => {
  const p = pair([{ keys: ["a"], clicks: 1, impressions: 2, position: 1 }], [{ keys: ["b"], clicks: 9, impressions: 9, position: 1 }], 1);
  assert.deepEqual(p.map((x) => [x.k, x.c, x.pc]), [["a", 1, 0], ["b", 0, 9]]);
});
await test("long charts are weekly and lose no recent day", () => {
  const g = G({ days: daysOf(365, () => [1, 10, 5]) }), ps = points(g.days, g.days[0][0], END, "c");
  assert.equal(ps.length, 52); assert.ok(ps.every((p) => p.v === 7)); assert.equal(iso(Date.parse(ps.at(-1).d) + 6 * DAY), END);
  assert.equal(periods(g).before.full, true);
});
await test("words from Google can't add HTML", () => {
  const x = '<img src=x onerror=1>', g = G({ queries: [{ k: x, c: 1, i: 40, p: 5, pc: 0, pi: 0, pp: null }], pages: [{ k: x, c: 1, i: 1, p: 1, pc: 0, pi: 0 }], index: [{ u: x, ok: false, state: x }] });
  for (const list of ["queries", "pages"]) assert.doesNotMatch(gscHtml(g, { list }), /<img/);
  const m = monthData({ site: { origin: "https://a.com", name: x }, gsc: { ...g, start: "2026-12-01" }, log: [{ t: "2026-12-02T00:00:00Z", id: "1", kind: "rival", title: x, why: x }] }, "2026-12", "2026-12-27");
  assert.doesNotMatch(reportHtml(m, { by: x, note: x }), /<img/);
});
await test("connecting: signs in with the key, reads the site, and keeps nothing but the key", async () => {
  const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
  let kept = null; const calls = [], real = globalThis.fetch;
  globalThis.fetch = async (u, o = {}) => {
    calls.push([String(u), o]); const body = o.body && o.body[0] === "{" ? JSON.parse(o.body) : null, json = (j) => new Response(JSON.stringify(j));
    if (/\/token$/.test(u)) return json({ access_token: "T" });
    assert.equal(o.headers.authorization, "Bearer T");
    if (/\/sites$/.test(u)) return json({ siteEntry: [{ siteUrl: "sc-domain:a.com", permissionLevel: "siteFullUser" }, { siteUrl: "sc-domain:x.com", permissionLevel: "siteUnverifiedUser" }] });
    if (/sitemaps$/.test(u)) return json({ sitemap: [{ path: "https://a.com/sitemap.xml", errors: "0", warnings: "0" }] });
    if (/inspect$/.test(u)) return json({ inspectionResult: { indexStatusResult: { verdict: "PASS", coverageState: "Submitted and indexed" } } });
    if (body.scope) { assert.ok(!body.dimensions.includes("query")); const d = body.dimensions[0]; return json({ rows: d === "date" ? [{ keys: ["2026-12-20"], clicks: 1, impressions: 5 }] : d === "page" ? [{ keys: ["https://a.com/x"], clicks: 1, impressions: 3 }, { keys: ["http://www.a.com/x/"], clicks: 0, impressions: 2 }, { keys: ["https://shop.a.com/y"], clicks: 9, impressions: 9 }] : [{ keys: ["MOBILE"], clicks: 1, impressions: 5 }] }); }
    const k = { date: "2026-12-23", query: "roofs", page: "https://a.com/roofs", device: "MOBILE", country: "usa" };
    return json({ rows: [{ keys: body.dimensions.map((d) => k[d]), clicks: 2, impressions: 9, position: 4.04 }] });
  };
  try {
    const gsc = makeGsc({ load: async () => kept, save: async (x) => { kept = x; } });
    await assert.rejects(gsc.sites(), /isn't connected/);
    const r = await gsc.connect(JSON.stringify({ type: "service_account", client_email: "seo@p.iam", private_key: pem }));
    assert.deepEqual([r.email, r.sites.length], ["seo@p.iam", 1]);
    assert.match(new URLSearchParams(calls[0][1].body).get("assertion"), /^[\w-]+\.[\w-]+\.[\w-]+$/);
    const g = await gsc.read("https://a.com", { now: NOW });
    assert.equal(g.end, "2026-12-23"); assert.equal(g.queries[0].u, "https://a.com/roofs"); assert.equal(g.index[0].ok, true);
    assert.equal(g.ai.days.length, 4); assert.equal(g.ai.c, 1); assert.deepEqual(g.ai.pages.map((x) => [x.k, x.c, x.i]), [["https://a.com/x", 1, 5]]);
    assert.doesNotMatch(JSON.stringify(g), /PRIVATE|seo@p/);
    await assert.rejects(gsc.read("https://other.com"), /isn't in your Search Console/);
    await gsc.disconnect(); assert.equal(kept, null);
  } finally { globalThis.fetch = real; }
});

// ---- Google's AI answers
const AI = (f, x = {}) => ({ c: 0, i: 0, pc: 0, pi: 0, days: daysOf(70, (k) => [...f(k), null]), pages: [], devices: [], ...x });
await test("AI answers: tiles, chart and pages, and the change from the 28 days before", () => {
  const h = gscHtml(G({ ai: AI((k) => (k < 28 ? [2, 50] : [1, 50]), { pages: [{ k: "https://a.com/<b>", c: 56, i: 1400, pc: 28, pi: 1400 }], devices: [{ k: "MOBILE", c: 42, i: 1 }, { k: "DESKTOP", c: 14, i: 1 }] }) }));
  assert.match(h, /56 of 112 clicks/); assert.match(h, /▲ 100%/); assert.match(h, /4\.0%/); assert.match(h, /mobile 75%, desktop 25%/); assert.doesNotMatch(h, /\/<b>|NaN|undefined/);
});
await test("AI answers: never shown, an older save, and no access are all said honestly", () => {
  assert.match(gscHtml(G({ ai: AI(() => [0, 0], { days: [] }) })), /haven't shown this site yet/); assert.match(gscHtml(G({ ai: { c: 3, i: 40, pc: 1, pi: 2 } })), /showed the site 40 times in 28 days, with 3 clicks/);
  assert.doesNotMatch(gscHtml(G()), /AI answers/); assert.deepEqual(gscMoves(G({ ai: { c: 3, i: 40, pc: 90, pi: 900 } })), []);
});
await test("AI answers: a real drop, a page used less, and one nobody clicks", () => {
  const ms = gscMoves(G({ ai: AI((k) => (k < 28 ? [1, 60] : [3, 90]), { pages: [{ k: "https://a.com/cost", c: 20, i: 600, pc: 40, pi: 700 }, { k: "https://a.com/old", c: 0, i: 10, pc: 9, pi: 400 }, { k: "https://a.com/idle", c: 0, i: 500, pc: 0, pi: 480 }] }) }));
  assert.deepEqual(kinds(ms).sort(), ["gscaidown", "gscaidull", "gscaigone"]); assert.match(ms.find((m) => m.key.startsWith("gscaigone")).why, /\/old \(400 to 10\)/); assert.match(ms.find((m) => m.key.startsWith("gscaidull")).title, /\/idle/);
  assert.deepEqual(gscMoves(G({ ai: AI(() => [1, 20]) })), []);
});
await test("AI answers in the client report use only that month", () => {
  const d = { site: { origin: "https://a.com", name: "A", keywords: [] }, gsc: G({ days: daysOf(90, () => [4, 100, 6]), ai: AI(() => [1, 20], { days: daysOf(90, () => [1, 20, null]) }), month: { m: "2026-11", queries: [], pages: [], aiPages: [{ k: "https://a.com/cost", c: 30, i: 600, pc: 0, pi: 0 }] } }) };
  const x = monthData(d, "2026-11", "2026-12-27"), h = reportHtml(x); assert.equal(x.google.ai.now.c, 30); assert.match(h, /30 of those came from Google&#39;s AI answers/); assert.match(h, /\/cost/); assert.doesNotMatch(h, /NaN|undefined/);
});

// ---- competitors
const R = { origin: "https://rival.com", name: "Rival" };
await test("the first look only remembers; a new page is news once", () => {
  const a = change(R, null, ["/", "/a", "/b"], "Rival", NOW - 5 * DAY); assert.equal(a.events.length, 0);
  const b = change(R, a, ["/", "/a", "/b", "/york"], "Rival", NOW - 2 * DAY); assert.deepEqual(b.events[0].paths, ["/york"]);
  const c = change(R, change(R, b, ["/", "/a", "/b"], "Rival", NOW - DAY), ["/", "/a", "/b", "/york"], "Rival", NOW); assert.equal(c.events.length, 1);
  assert.match(rivalMoves({ rivals: { list: { [R.origin]: c } }, now: NOW })[0].title, /Rival added a page/);
  assert.equal(rivalMoves({ rivals: { list: { [R.origin]: c } }, now: NOW + 40 * DAY }).length, 0);
});
await test("a sitemap that can't be read isn't a change; all new addresses is a new website", () => {
  const a = change(R, null, ["/", "/a", "/b", "/c"], "Rival", NOW), b = change(R, a, null, null, NOW + 1); assert.equal(b.events.length, 0); assert.equal(b.seen.length, 4);
  assert.deepEqual(change(R, a, ["/", "/x", "/y", "/z"], "Rival", NOW + 1).events.map((e) => e.kind), ["rebuilt"]);
});
await test("half a sitemap is not used, and tag pages don't count", async () => {
  const real = globalThis.fetch, files = { "/robots.txt": "Sitemap: https://rival.com/s.xml", "/s.xml": "<sitemapindex><loc>https://rival.com/1.xml</loc><loc>https://rival.com/2.xml</loc></sitemapindex>", "/1.xml": "<urlset><loc>https://rival.com/a</loc><loc>https://rival.com/tag/x</loc><loc>https://evil.com/z</loc></urlset>" };
  globalThis.fetch = async (u) => { const t = files[new URL(u).pathname]; return new Response(t || "", { status: t ? 200 : 500 }); };
  try { assert.equal(await sitemapPaths("https://rival.com"), null); files["/2.xml"] = "<urlset><loc>https://www.rival.com/b/</loc></urlset>"; assert.deepEqual(await sitemapPaths("https://rival.com"), ["/a", "/b"]); } finally { globalThis.fetch = real; }
});
const pin = (v, me) => ({ name: me ? "Me" : "Rival", me, v });
const area = (rank, above, rv, mv, x = {}) => ({ t: "2026-12-26T10:00:00Z", keyword: "roof", searches: ["roof"], competitors: [{ name: "Rival", origin: R.origin, reviews: rv }], towns: [{ label: "York, PA", rank, read: true, src: "google", above, results: [{ list: [pin(mv, true)] }] }], ...x });
await test("who passed you, and who is getting reviews faster", () => {
  const was = areaMark(area(4, [], 10, 5, { t: "2026-12-12T10:00:00Z" })), a = area(5, ["Rival"], 18, 6, { was });
  assert.deepEqual(passedYou(a), [{ name: "Rival", towns: ["York, PA"] }]); assert.deepEqual([reviewGains(a).mine, reviewGains(a).rows[0].gain], [1, 8]);
  assert.deepEqual(kinds(rivalMoves({ area: a, now: NOW })), ["rival", "rival"]);
  assert.deepEqual(rivalMoves({ area: area(4, [], 11, 5, { was }), now: NOW }), []);
});
await test("who to watch: tracked first, no doubles, never yourself", () => {
  const l = rivalsOf("https://www.me.com", [R], { competitors: [{ origin: "https://www.rival.com", name: "x" }, { origin: "https://me.com" }, { origin: "https://two.com", name: "Two" }] }, null);
  assert.deepEqual(l.map((x) => x.name), ["Rival", "Two"]);
});
await test("the log keeps each thing once, also from two devices", () => {
  const ms = [{ id: "a|rival:x:2026-12-20", kind: "rival", title: "t", why: "w" }, { id: "a|gscnear", kind: "do", title: "d", why: "" }], log = logMoves(null, ms, NOW);
  assert.equal(log.length, 1); assert.equal(log[0].t.slice(0, 10), "2026-12-20"); assert.equal(logMoves(log, ms, NOW), null);
  assert.equal(mergeReadings("log:https://a.com", log, structuredClone(log)).length, 1);
});
await test("competitor news and the report reminder reach the moves list", () => {
  const rivals = { list: { [R.origin]: { name: "Rival", events: [{ t: "2026-12-26T10:00:00Z", kind: "title", from: "a", to: "b" }] } } }, base = { site: { origin: "https://a.com", name: "A", role: "client", keywords: [] }, rivals };
  assert.match(newsLine(movesFor({ ...base, now: NOW }).filter((m) => m.kind === "rival")).body, /Rival/);
  const jan = Date.parse("2027-01-05T12:00:00Z"), has = (d) => movesFor(d).some((m) => m.id.includes("|month:2026-12"));
  assert.ok(has({ ...base, now: jan, gsc: G() })); assert.ok(!has({ ...base, now: jan })); assert.ok(!has({ ...base, now: NOW, gsc: G() }));
});

// ---- the report
await test("the report uses only that month, and leaves out what it doesn't know", () => {
  const d = { site: { origin: "https://a.com", name: "A", keywords: [] }, gsc: G({ days: daysOf(90, () => [2, 40, 6]) }), log: [{ t: "2026-11-05T00:00:00Z", id: "1", kind: "rival", title: "Nov thing", why: "" }, { t: "2026-12-05T00:00:00Z", id: "2", kind: "rival", title: "Dec thing", why: "" }] };
  const x = monthData(d, "2026-11", "2026-12-27"), h = reportHtml(x);
  assert.equal(x.google.now.c, 60); assert.equal(x.google.compared, true); assert.match(h, /Nov thing/); assert.doesNotMatch(h, /Dec thing|Website health|ChatGPT|NaN|undefined|null/);
  assert.match(summaryOf(x)[0], /60 people clicked through, down from 62 in October/);
  const cur = monthData(d, "2026-12", "2026-12-27"); assert.equal(cur.part, true); assert.equal(cur.google.now.c, 48); assert.equal(cur.google.before.c, 48);
  assert.deepEqual(monthsWith(d, "2026-12-27").slice(0, 2), ["2026-11", "2026-12"]);
});
await test("the PDF's index points at its parts", async () => {
  const s = Buffer.from(await pdfOf([{ w: 1, h: 1, jpg: new Uint8Array([1, 2, 3]) }, { w: 1, h: 1, jpg: new Uint8Array([4]) }], "Ünï").arrayBuffer()).toString("latin1");
  const at = +s.match(/startxref\n(\d+)/)[1]; assert.equal(s.slice(at, at + 4), "xref");
  [...s.slice(at).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.ok(s.slice(+m[1]).startsWith(`${i + 1} 0 obj`)));
});
console.log(n, "passed");
