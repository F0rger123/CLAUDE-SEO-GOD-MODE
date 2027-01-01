// Saved history and sync (lib/track.js, lib/proof.js, lib/sync.js): nothing recorded is lost, mixed up or left behind.
// Run: node extension/tests/keep.test.mjs
import assert from "node:assert/strict";
let store = {}, onChange = null;
const copy = (x) => (x === undefined ? undefined : structuredClone(x));
globalThis.chrome = {
  storage: { local: {
    get: async (k) => Object.fromEntries((k == null ? Object.keys(store) : [].concat(k)).filter((x) => x in store).map((x) => [x, copy(store[x])])),
    set: async (o) => { const ch = {}; for (const [k, v] of Object.entries(o)) { ch[k] = { oldValue: store[k], newValue: copy(v) }; store[k] = copy(v); } onChange?.(ch, "local"); },
    remove: async (ks) => { const ch = {}; for (const k of [].concat(ks)) if (k in store) { ch[k] = { oldValue: store[k] }; delete store[k]; } onChange?.(ch, "local"); },
  } },
  alarms: { create: async () => {}, clear: async () => {} }, runtime: { getManifest: () => ({ version: "test" }) },
};
const T = await import("../lib/track.js"), P = await import("../lib/proof.js"), Y = await import("../lib/sync.js");
const { namesBusiness } = await import("../lib/business.js");
const { CHECKS } = await import("../lib/rubric.js").then((m) => ({ CHECKS: m.CHECKS }));
let n = 0; const ok = (name) => { n++; console.log("ok -", name); };
const serp = (query, urls, start = 0, t = "2026-12-01T10:00:00Z") => ({ query, readAt: t, organic: urls.map((u, i) => ({ url: u, title: "", position: start + i + 1 })) });
const scan = (origin, i) => ({ mode: "site", page: { url: origin + "/", origin, scannedAt: `2026-01-01T00:00:${String(i).padStart(2, "0")}Z` }, scores: { overall: i }, results: [] });

store = { tracked: [{ origin: "https://a.com", name: "A", keywords: ["roof repair"], role: "mine" }] };
await T.recordPositions(serp("roof repair", ["https://x.com/", "https://y.com/", "https://a.com/"]));
await T.recordPositions(serp("roof repair", ["https://z.com/"], 10, "2026-12-01T10:05:00Z"));
assert.deepEqual((await T.positionHistory("https://a.com")).map((r) => r.pos), [3]);
await T.recordPositions(serp("roof repair", ["https://a.com/"], 10, "2026-12-02T10:05:00Z"));
assert.equal((await T.positionHistory("https://a.com")).at(-1).pos, 11);
ok("Google's page 2 never overwrites page 1, and starts at #11");

await T.recordPositions(serp("weather tomorrow", ["https://weather.com/"]));
assert.equal((await T.positionHistory("https://a.com")).length, 2);
ok("everyday searches aren't recorded as this site's history");

// a.com redirects to www.a.com: one site.
await P.saveScan(scan("https://www.a.com", 1));
assert.equal((await P.history("https://a.com/", "site")).list.length, 1);
await P.setBaseline("https://a.com/", "2026-01-01T00:00:01Z", "site");
for (let i = 2; i < 35; i++) await P.saveScan(scan("https://www.a.com", i));
const h = await P.history("https://a.com/", "site");
assert.equal(h.list[0].scores.overall, 34); assert.equal(h.baseline?.scores.overall, 1); assert.ok(h.list.length <= 26);
ok("scans of the www address are found, and the 'before' scan is never dropped");

const exp = await T.exportAll(), want = h.list.map((s) => s.id);
store["area:https://a.com"] = { t: 1 };
await T.importAll(exp);
assert.deepEqual((await P.history("https://a.com/", "site")).list.map((s) => s.id).slice(0, 25), want.slice(0, 25));
ok("importing a backup keeps the newest scan first");

for (const k of ["area", "binfo", "baudit", "geo", "ai", "target"]) store[k + ":https://a.com"] = { x: 1 };
await T.untrackSite("https://a.com");
assert.deepEqual(Object.keys(store).filter((k) => k.includes("a.com")), []);
ok("stop tracking removes everything kept for the site");

// ---- sync: a failed push keeps the change, and both devices' readings survive
const now = (i) => new Date(Date.parse("2026-12-10T00:00:00Z") + i * 1000).toISOString();
const server = { data: new Map(), clock: 0 }; let offline = false;
globalThis.fetch = async (url, o) => {
  if (offline) throw new Error("Failed to fetch");
  const b = JSON.parse(o.body), fn = url.split("/").pop();
  if (fn === "push" && b.table === "data") for (const r of b.rows) server.data.set(r.key, { ...r, value: JSON.parse(r.value), updated_at: now(++server.clock) });
  if (fn === "pull") return Response.json({ more: false, newest: { sites: now(0), data: now(server.clock) }, rows: b.table !== "data" ? []
    : [...server.data.values()].filter((r) => r.updated_at > b.since).sort((x, y) => x.updated_at.localeCompare(y.updated_at)).map((r) => ({ ...r, value: JSON.stringify(r.value) })) });
  return Response.json({});
};
const K = "trend:https://b.com", pts = (xs) => (xs || []).map((x) => x.t);
store = { cloud: { code: "AAAA-BBBB-CCCC-DDDD-EEEE" } }; onChange = Y.onStorageChange;
await chrome.storage.local.set({ [K]: [{ t: "1" }] });
await Y.syncNow({ force: true });
assert.deepEqual(pts(server.data.get(K).value), ["1"]);
offline = true;
await chrome.storage.local.set({ [K]: [{ t: "1" }, { t: "3-pc" }] });
assert.equal((await Y.syncNow({ force: true })).ok, false);
assert.ok(store.syncDirty.keys.includes(K), "remembered if Chrome closes");
server.data.set(K, { key: K, value: [{ t: "1" }, { t: "2-phone" }], deleted_at: null, updated_at: now(++server.clock) });
offline = false;
assert.equal((await Y.syncNow({ force: true })).ok, true);
assert.deepEqual(pts(store[K]), ["1", "2-phone", "3-pc"]); assert.deepEqual(pts(server.data.get(K).value), ["1", "2-phone", "3-pc"]);
assert.deepEqual(store.syncDirty.keys, []);
ok("a score saved offline is sent later, together with the phone's own");
onChange = null;

assert.equal(namesBusiness("Kauffman Roofing - Google", "Kauffman Roofing LLC"), true);
assert.equal(namesBusiness("Miller Roofing", "Kauffman Roofing LLC"), false);
ok("LLC in a name doesn't hide the business");
const entity = CHECKS.find((c) => c.id === "entity");
const page = (x) => ({ renderedText: "", title: "", og: {}, path: "/", jsonld: [], ...x });
for (const t of ["Plumber", "Dentist", "AutoRepair", "HVACBusiness", "LegalService"])
  assert.equal(entity.test(page({ jsonld: [{ "@type": t, name: "Acme LLC" }], renderedText: "Welcome to Acme" })).ratio, 1, t);
assert.equal(entity.test(page({ jsonld: [{ "@type": "Plumber", name: "Acme LLC" }] })).ratio, 0.6);
ok("trade schema counts as the business, and its name is matched without LLC");
console.log(`${n} passed`);
process.exit(0);
