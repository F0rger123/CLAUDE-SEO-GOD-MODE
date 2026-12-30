// Two devices, one truth: sync, competitor history, news said once, report periods. Run: node extension/tests/sync.test.mjs
import assert from "node:assert/strict";

// A small chrome.storage that, like Chrome, gives objects back with their keys in alphabetical order.
const store = new Map(), sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : x);
let onChange = () => {};
globalThis.chrome = { alarms: { create: async () => {}, clear: async () => {} }, storage: { local: {
  get: async (k) => Object.fromEntries((k == null ? [...store.keys()] : [].concat(k)).filter((x) => store.has(x)).map((x) => [x, structuredClone(store.get(x))])),
  set: async (o) => { for (const [k, v] of Object.entries(o)) { const oldValue = store.get(k); store.set(k, sorted(structuredClone(v))); onChange({ [k]: { oldValue, newValue: store.get(k) } }, "local"); } },
  remove: async (k) => { for (const x of [].concat(k)) store.delete(x); },
} } };
const { cloud, onStorageChange, startSync, syncNow } = await import("../lib/sync.js");
onChange = onStorageChange;
const { change, lookAtRivals, rivalsDue } = await import("../lib/rivals.js");
const { freshMoves, movesFor } = await import("../lib/moves.js");
const { monthData, summaryOf } = await import("../lib/clientreport.js");

let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log("ok - " + name); };
const O = "https://a.com", DAY = 864e5;
// The server: rows by key, and what this device sent.
const rows = { sites: [], site_data: [] }; let sent = [];
Object.assign(cloud, { current: async () => ({ code: "x" }), changes: async (t) => rows[t].splice(0), putSites: async (xs) => { sent.push(...xs); }, putData: async (xs) => { sent.push(...xs); } });
const row = (key, value) => ({ key, value, deleted_at: null, updated_at: "2026-12-30T10:00:00Z" });

await test("turning sync on keeps the newer of two area maps, and the keywords of both sides", async () => {
  store.set("tracked", [{ origin: O, name: "A", role: "mine", keywords: ["one"], addedAt: "2026-01-01" }]);
  store.set("area:" + O, { t: "2026-12-01T00:00:00Z", from: "computer" }); store.set("baudit:" + O, { t: "2026-12-20T00:00:00Z", from: "computer" });
  rows.sites.push({ origin: O, name: "A", role: "mine", keywords: ["two"], added_at: "2026-01-01", updated_at: "2026-12-30T10:00:00Z" });
  rows.site_data.push(row("area:" + O, { t: "2026-12-29T00:00:00Z", from: "phone" }), row("baudit:" + O, { t: "2026-12-02T00:00:00Z", from: "phone" }));
  assert.equal((await startSync()).ok, true);
  assert.equal(store.get("area:" + O).from, "phone"); assert.equal(store.get("baudit:" + O).from, "computer");
  assert.ok(!sent.some((x) => x.key === "area:" + O), "the older map is not sent"); assert.ok(sent.some((x) => x.key === "baudit:" + O));
  assert.deepEqual(sent.find((x) => x.origin === O).keywords, ["one", "two"]);
});
await test("what arrives is not sent back", async () => {
  sent = []; rows.site_data.push(row("binfo:" + O, { phone: "1", category: "roofer", areas: [{ z: 1, a: 2 }] }));
  await syncNow(); await syncNow();
  assert.equal(store.get("binfo:" + O).category, "roofer"); assert.deepEqual(sent, []);
});
await test("the scan marked \"before\" stays, however many newer ones arrive", async () => {
  const k = "sitescans:" + O, id = (i) => new Date(Date.UTC(2026, 0, 1) + i * DAY).toISOString();
  store.set(k, [...Array(25).keys()].map((i) => ({ id: id(30 - i) })).concat({ id: id(0) })); store.set("baseline:" + k, id(0));
  rows.site_data.push(row("scan:" + O, { id: id(40) })); await syncNow();
  const got = store.get(k).map((x) => x.id); assert.equal(got[0], id(40)); assert.ok(got.includes(id(0))); assert.equal(got.length, 26);
});

const R = (i) => ({ origin: `https://r${i}.com`, name: "R" + i }), T0 = Date.UTC(2026, 11, 1), at = (d) => new Date(T0 + d * DAY).toISOString();
await test("a listing site that swaps some pages at each look is not a new website", () => {
  let x = change(R(1), null, Array.from({ length: 43 }, (_, i) => "/p" + i), "R", T0);
  for (let k = 1; k < 12; k++) x = change(R(1), x, Array.from({ length: 43 }, (_, i) => "/p" + (i + k * 10)), "R", T0 + k * DAY);
  assert.ok(!x.events.some((e) => e.kind === "rebuilt")); assert.ok(x.events.some((e) => e.kind === "pages"));
});
await test("competitors this device may not read keep their history; offline changes nothing", async () => {
  const real = globalThis.fetch, saved = { t: at(0), list: { [R(1).origin]: { name: "R1", seen: ["a"], events: [] }, [R(2).origin]: { name: "R2", seen: ["b"], events: [{ t: at(0), kind: "title" }] }, [R(3).origin]: { name: "gone", events: [] } } };
  try {
    globalThis.fetch = async () => { throw new Error("offline"); };
    assert.equal(await lookAtRivals([R(1)], saved, { watched: [R(1), R(2)] }), null);
    globalThis.fetch = async (u) => new Response("<title>R1</title>", { status: u.endsWith("/") ? 200 : 404 });
    const got = await lookAtRivals([R(1)], saved, { watched: [R(1), R(2)] });
    assert.deepEqual(Object.keys(got.list).sort(), [R(1).origin, R(2).origin]); assert.equal(got.list[R(2).origin].events.length, 1);
    assert.deepEqual(rivalsDue([R(1), R(2)], got, Date.now() + DAY).map((r) => r.name), ["R2"], "only the one not read lately");
    assert.deepEqual(rivalsDue([R(1), R(2)], got), [], "not twice a day");
  } finally { globalThis.fetch = real; }
});
await test("news is said once, also when it comes and goes; an old keyword reading isn't news", () => {
  const m = [{ id: "a" }], now = Date.now(); let r = freshMoves(m, null, now); assert.equal(r.fresh.length, 1);
  r = freshMoves([], r.told, now + DAY); assert.equal(freshMoves(m, r.told, now + 2 * DAY).fresh.length, 0);
  assert.equal(freshMoves(m, freshMoves([], r.told, now + 20 * DAY).told, now + 20 * DAY).fresh.length, 1);
  const kw = (now) => movesFor({ site: { origin: O, name: "A", keywords: ["q"], role: "mine" }, kwpos: [{ q: "q", t: at(-3), pos: 2 }, { q: "q", t: at(0), pos: 9 }], now }).filter((x) => x.kind === "alert").length;
  assert.equal(kw(T0 + DAY), 1); assert.equal(kw(T0 + 60 * DAY), 0);
});
await test("a month Google hasn't finished is compared with the same days, and says so", () => {
  const days = []; for (let t = Date.UTC(2026, 8, 1); t <= Date.UTC(2026, 10, 20); t += DAY) days.push([new Date(t).toISOString().slice(0, 10), 10, 100, 5]);
  assert.match(summaryOf(monthData({ site: { origin: O, name: "A" }, trend: [], gsc: { days, start: days[0][0], end: days.at(-1)[0], queries: [], pages: [] } }, "2026-11", "2026-12-02"))[0], /200 in the same days of October/);
});
console.log(n + " passed"); process.exit(0);
