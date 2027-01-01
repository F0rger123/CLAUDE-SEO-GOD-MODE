// The sync server, for tests: the real Worker code (sync-server/src/index.js) over an in-memory SQLite database made by
// its own migrations, so the tests and the live server can't drift apart. The live server is never contacted.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import worker from "../../sync-server/src/index.js";
import { SYNC_URL } from "../lib/cloud.js";

/** Just enough of Cloudflare's D1 for the Worker. */
export function fakeD1() {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../../sync-server/migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const stmt = (sql, args = []) => {
    if (args.length > 100) throw new Error("too many SQL variables");
    const all = () => { const p = db.prepare(sql), reads = /^\s*SELECT|RETURNING/i.test(sql), before = db.prepare("SELECT total_changes() n").get().n;
      const results = reads ? p.all(...args) : [], r = reads ? null : p.run(...args); return { results, meta: { changes: r ? Number(r.changes) : db.prepare("SELECT total_changes() n").get().n - before } }; };
    return { bind: (...a) => stmt(sql, a), all: async () => all(), run: async () => all(), first: async () => all().results[0] ?? null, now: all };
  };
  return { db, prepare: (sql) => stmt(sql), batch: async (list) => { db.exec("BEGIN"); try { const out = list.map((s) => s.now()); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; } } };
}

const space = (code) => createHash("sha256").update(String(code).toUpperCase().replace(/[^0-9A-Z]/g, "")).digest("hex");
const open = (v) => (v == null ? null : JSON.parse(v.startsWith("gz:") ? gunzipSync(Buffer.from(v.slice(3), "base64")).toString() : v));

export function fakeSync() {
  const DB = fakeD1(), flags = { notReady: false }, log = [];
  const ask = (name, body, init = {}) => worker.fetch(new Request(`${SYNC_URL}/v1/${name}`, { method: "POST", body, headers: { "content-length": String(Buffer.byteLength(body)) }, ...init }), { DB });
  async function handle(route) {
    const req = route.request(), name = new URL(req.url()).pathname.replace("/v1/", "");
    log.push(`${req.method()} ${name}`);
    const r = req.method() !== "POST" ? await worker.fetch(new Request(req.url(), { method: req.method() }), { DB })
      : await ask(flags.notReady ? "missing" : name, req.postData() || "");
    return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
  }
  return {
    DB, flags, space, log, ask, route: (ctx) => ctx.route(SYNC_URL + "/**", handle),
    /** What is saved, read straight from the database. space is the hash of the code it is filed under. */
    tables: {
      get sites() { return DB.db.prepare("SELECT t.*, s.hash space FROM sites t JOIN spaces s ON s.id = t.space").all().map((r) => ({ ...r, keywords: JSON.parse(r.keywords) })); },
      get data() { return DB.db.prepare("SELECT t.*, s.hash space FROM data t JOIN spaces s ON s.id = t.space").all().map((r) => ({ ...r, value: open(r.value) })); },
    },
    /** username -> the hash of the code it remembers. */
    get accounts() { return new Map(DB.db.prepare("SELECT a.name, s.hash FROM accounts a JOIN spaces s ON s.id = a.space").all().map((r) => [r.name, r.hash])); },
  };
}
