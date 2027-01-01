// The sync server's rules, through the real client and the real Worker code. Run: node extension/tests/syncserver.test.mjs
import assert from "node:assert/strict";
import { EPOCH, makeCloud, newCode, pack, unpack } from "../lib/cloud.js";
import worker, { cleanup } from "../../sync-server/src/index.js";
import { findSql, hostOf, keyHash, linkSql } from "../../sync-server/link-owner.mjs";
import { fakeSync } from "./fakesync.mjs";

let n = 0; const test = async (name, fn) => { await fn(); n++; console.log("ok - " + name); };
const sv = fakeSync(), calls = [];
globalThis.fetch = async (url, o) => { const name = new URL(url).pathname.slice(4); calls.push(name); return sv.ask(name, o.body); };
const device = (code) => { let s = code ? { code } : null; return makeCloud({ load: async () => s, save: async (x) => { s = x; } }); };
const site = (origin, x = {}) => ({ origin, name: "A", role: "mine", competitor_of: null, keywords: ["led lights"], added_at: "2026-01-01T00:00:00Z", deleted_at: null, ...x });
const item = (key, value) => ({ key, value, deleted_at: value == null ? new Date().toISOString() : null });
const last = (rows) => rows.at(-1)?.updated_at ?? EPOCH;
const code = newCode(), a = device(code), b = device(code);

await test("what one device saves, the other gets once, and deletions too", async () => {
  await a.putSites([site("https://a.com"), site("https://b.com", { role: "general", competitor_of: "https://a.com" })]);
  await a.putData([item("trend:https://a.com", [{ t: 1, all: 80 }]), item("scan:https://a.com", { big: "é✓".repeat(5000) })]);
  const s = await b.changes("sites", EPOCH), d = await b.changes("site_data", EPOCH);
  assert.deepEqual(s.map((r) => r.origin), ["https://a.com", "https://b.com"]); assert.deepEqual(s[0].keywords, ["led lights"]);
  assert.equal(s[1].competitor_of, "https://a.com"); assert.deepEqual(d[0].value, [{ t: 1, all: 80 }]); assert.equal(d[1].value.big.length, 10000);
  assert.deepEqual(await b.changes("sites", last(s)), []);
  await a.putData([item("trend:https://a.com", null)]);
  await b.changes("sites", last(s)); const [gone] = await b.changes("site_data", last(d)); assert.equal(gone.value, null); assert.ok(gone.deleted_at);
});
await test("nothing new costs one request, not two", async () => {
  const s = last(await b.changes("sites", EPOCH)), d = last(await b.changes("site_data", EPOCH)); calls.length = 0;
  await b.changes("sites", s); await b.changes("site_data", d); assert.deepEqual(calls, ["pull"]);
  await a.putData([item("log:x", [1])]); calls.length = 0;
  await b.changes("sites", s); assert.equal((await b.changes("site_data", d)).length, 1); assert.deepEqual(calls, ["pull", "pull"]);
});
await test("rows saved in the same millisecond, and by two devices at once, all arrive in order", async () => {
  const c = newCode(), x = device(c), y = device(c);
  await Promise.all([...Array(20)].map((_, i) => (i % 2 ? x : y).putData([item("k" + i, i), item("m" + i, i)])));
  let at = EPOCH, got = []; const rows = await x.changes("site_data", at); got.push(...rows);
  assert.equal(got.length, 40); assert.equal(new Set(got.map((r) => r.updated_at)).size, 40);
  assert.deepEqual(got.map((r) => r.updated_at), got.map((r) => r.updated_at).sort());
});
await test("a long list comes in pages, by count and by size", async () => {
  const c = newCode(), x = device(c), noise = () => Array.from(crypto.getRandomValues(new Uint8Array(60000)), (v) => v.toString(36)).join("");
  await x.putData([...Array(700)].map((_, i) => item("n" + i, i))); await x.putData([...Array(60)].map((_, i) => item("big" + i, noise())));
  calls.length = 0; const rows = await x.changes("site_data", EPOCH);
  assert.equal(rows.length, 760); assert.ok(calls.length >= 3, "pages: " + calls.length); assert.equal(rows.at(-1).key, "big59");
});
await test("codes: another code sees nothing, a wrong one is refused, and only a hash is kept", async () => {
  assert.deepEqual(await device(newCode()).changes("sites", EPOCH), []);
  assert.equal((await sv.ask("pull", '{"code":"nope","table":"sites","since":""}')).status, 400);
  assert.ok(!JSON.stringify(sv.DB.db.prepare("SELECT * FROM spaces").all()).includes(code.replace(/-/g, "")));
});
await test("accounts: sign in elsewhere, the password and code never reach the server readable", async () => {
  let sent = ""; const real = fetch; globalThis.fetch = (u, o) => { if (/account/.test(u)) sent += o.body; return real(u, o); };
  await a.account("signup", "Owner.A", "correct horse"); const p = device(); assert.equal((await p.account("signin", "owner.a", "correct horse")).code, code);
  globalThis.fetch = real; assert.ok(!sent.includes("correct horse"));
  assert.ok(!JSON.stringify(sv.DB.db.prepare("SELECT * FROM accounts").all()).includes(code));
  await assert.rejects(p.account("signup", "owner.a", "another password"), /taken/); await assert.rejects(p.account("signin", "nobody.here", "correct horse"), /Wrong username or password/);
});
await test("ten wrong passwords lock the account, even for the right one, and it opens again", async () => {
  const row = () => sv.DB.db.prepare("SELECT * FROM accounts WHERE name = 'owner.a'").get(), p = device();
  const wrong = JSON.stringify({ kind: "signin", name: "owner.a", proof: "0".repeat(64) });
  for (let i = 0; i < 10; i++) assert.equal((await sv.ask("account", wrong)).status, 401);
  assert.ok(row().locked_until > Date.now() + 14 * 60e3); await assert.rejects(p.account("signin", "owner.a", "correct horse"), /Wrong username/);
  sv.DB.db.exec("UPDATE accounts SET locked_until = 1"); await p.account("signin", "owner.a", "correct horse"); assert.equal(row().lockouts, 0);
});
await test("changing the code: needs the account's password, keeps the rows, and the old code stops", async () => {
  await assert.rejects(b.rotateCode(), (e) => e.needsPassword); await assert.rejects(a.rotateCode("wrong password"), (e) => e.needsPassword);
  const seen = last(await a.changes("sites", EPOCH)), next = await a.rotateCode("correct horse"); assert.notEqual(next, code);
  assert.deepEqual(await a.changes("sites", seen), [], "nothing is downloaded again"); assert.equal((await a.changes("sites", EPOCH)).length, 2);
  await assert.rejects(b.changes("sites", EPOCH), (e) => e.codeRetired); await assert.rejects(b.putSites([site("https://x.com")]), (e) => e.codeRetired);
  assert.equal((await device().account("signin", "owner.a", "correct horse")).code, next);
});
await test("limits: a full code is refused, making it smaller still works, and the totals stay right", async () => {
  const c = newCode(), x = device(c), total = () => sv.DB.db.prepare("SELECT * FROM spaces WHERE hash = ?").get(sv.space(c));
  await x.putSites([...Array(500)].map((_, i) => site(`https://s${i}.com`))); await assert.rejects(x.putSites([site("https://one-more.com")]), (e) => e.spaceFull && e.limit === "sites");
  await x.putSites([site("https://s0.com", { deleted_at: new Date().toISOString() })]); await x.putSites([site("https://one-more.com")]); assert.equal(total().sites, 500);
  sv.DB.db.prepare("UPDATE spaces SET bytes = 26214000 WHERE hash = ?").run(sv.space(c)); await assert.rejects(x.putData([item("z", "y".repeat(1000))]), (e) => e.spaceFull && e.limit === "bytes");
  const t = total(), real = sv.DB.db.prepare("SELECT count(*) n FROM sites WHERE space = ? AND deleted_at IS NULL").get(t.id).n; assert.equal(t.sites, real);
});
await test("bad requests are refused and never save half a batch", async () => {
  const before = sv.tables.sites.length, put = (rows) => sv.ask("push", JSON.stringify({ code: newCode(), table: "sites", rows }));
  assert.equal((await put([site("https://ok.com"), site("javascript:alert(1)")])).status, 400); assert.equal((await put([site("https://ok.com", { role: "boss" })])).status, 400); assert.equal((await put([])).status, 400);
  assert.equal(sv.tables.sites.length, before); assert.equal((await sv.ask("pull", "not json")).status, 400); assert.equal((await sv.ask("constructor", "{}")).status, 404);
  const g = await worker.fetch(new Request("https://x.test/v1/pull"), { DB: sv.DB }); assert.equal(g.status, 404);
  const busy = await worker.fetch(new Request("https://x.test/v1/pull", { method: "POST", body: "{}" }), { DB: sv.DB, CALLS: { limit: async () => ({ success: false }) } }); assert.equal(busy.status, 429);
});
await test("the daily allowance running out pauses sync, in plain words", async () => {
  const keep = globalThis.fetch; globalThis.fetch = () => worker.fetch(new Request("https://x.test/v1/pull", { method: "POST", headers: { "content-length": "90" }, body: JSON.stringify({ code: newCode(), table: "sites", since: EPOCH }) }), { DB: { prepare: () => ({ bind: () => ({}) }), batch: async () => { throw new Error("D1_ERROR: Exceeded daily read limit"); } } });
  await assert.rejects(a.changes("sites", EPOCH), (e) => e.paused && /daily allowance/.test(e.message)); globalThis.fetch = keep;
});
await test("unused for 180 days: deleted, but an account still finds its code", async () => {
  const c = newCode(), x = device(c), y = device(newCode()); await x.putData([item("q", 1)]); await y.putData([item("q", 1)]); await x.account("signup", "old.timer", "correct horse");
  sv.DB.db.prepare("UPDATE spaces SET seen = 1 WHERE hash IN (?, ?)").run(sv.space(c), sv.space((await y.current()).code));
  assert.equal(await cleanup(sv.DB), 2); assert.equal(await cleanup(sv.DB), 0); assert.deepEqual(await x.changes("site_data", EPOCH), []);
  assert.equal((await device().account("signin", "old.timer", "correct horse")).code, c); await x.putData([item("q", 2)]); assert.equal(sv.accounts.get("old.timer"), sv.space(c));
});
await test("the owner's computer gets its own key: reads and saves, nothing more, and it outlives a code change", async () => {
  const c = newCode(), phone = device(c), key = newCode(), pc = device(key), sql = (q) => sv.DB.db.prepare(q);
  await phone.putSites([site("https://www.mine.com"), site("https://client.com")]); await device(newCode()).putSites([site("https://client.com")]);
  assert.equal(sql(findSql(["client.com"])).all().length, 2); assert.equal(sql(findSql(["nobody.com"])).all().length, 0);
  const found = sql(findSql(["https://mine.com/", "client.com"].map(hostOf))).all(); assert.equal(found.length, 1);
  sql(linkSql(keyHash(key), found[0].id)).run();
  assert.equal((await pc.changes("sites", EPOCH)).length, 2); await pc.putSites([site("https://new.com")]); await pc.putData([item("auto:x", 1)]);
  assert.equal((await phone.changes("sites", EPOCH)).length, 3); assert.equal((await phone.changes("site_data", EPOCH))[0].value, 1);
  await assert.rejects(pc.rotateCode(), /its own key/); await assert.rejects(pc.account("signup", "sneaky.pc", "correct horse"), /its own key/);
  await phone.rotateCode(); await pc.putData([item("auto:x", 2)]); assert.equal((await phone.changes("site_data", EPOCH)).at(-1).value, 2);
  assert.throws(() => hostOf("a'b.com")); sql("UPDATE spaces SET seen = 1 WHERE id = ?").run(found[0].id); await cleanup(sv.DB); assert.equal(sql("SELECT count(*) n FROM links").get().n, 0);
});
await test("long values are packed small and come back the same", async () => {
  const v = { rows: [...Array(900)].map((_, i) => ({ url: "https://a.com/page-" + i, title: "LED lights · York" })) }, t = await pack(v);
  assert.ok(t.startsWith("gz:") && t.length < JSON.stringify(v).length / 4); assert.deepEqual(await unpack(t), v); assert.equal(await pack("x"), '"x"'); assert.equal(await unpack(null), null);
});
console.log(`${n} tests passed`);
