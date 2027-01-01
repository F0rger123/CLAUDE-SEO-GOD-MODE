/**
 * SEO God Mode's sync server: a Cloudflare Worker over a D1 database. Used by the extension, the Android app and
 * Autopilot through extension/lib/cloud.js. Every call is POST /v1/<name> with JSON sent as text/plain (so browsers
 * skip the extra permission request), and the sync code is in the body, never in the address, so it isn't logged.
 *   pull     {code, table: "sites"|"data", since}          rows changed since then, oldest first
 *   push     {code, table, rows}                            save rows; the newest change wins
 *   account  {kind: "signup"|"signin", name, proof, ...}    the optional username and password
 *   rotate   {code, next, name?, proof?, box?}              change the sync code; the old one stops working
 * Errors: {hint, message}. The hints are read by serverError() in cloud.js.
 */
const DAY = 864e5, MAX = { body: 6e6, rows: 200, value: 1.5e6, sites: 500, sitesAll: 2000, data: 5000, dataAll: 20000, bytes: 25 * 1024 * 1024, spaces: 3000 };
const PAGE = 500, PAGE_BYTES = 3e6;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, OPTIONS", "access-control-max-age": "86400" };
const send = (text, status = 200) => new Response(text, { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });
class Refuse extends Error { constructor(status, hint, message, detail) { super(message); Object.assign(this, { status, hint, detail }); } }
const bad = (m) => new Refuse(400, "SGM_BAD_REQUEST", m);
const full = (what, m) => new Refuse(409, "SGM_SPACE_FULL", `Sync space full: one sync code can hold up to ${m}, then sync again.`, what);
const retired = () => new Refuse(410, "SGM_CODE_RETIRED", "This sync code was replaced by a new one. Enter the new code (or sign in) on this device.");

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (t) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
const iso = (ms) => new Date(ms).toISOString();
const text = (v, max) => typeof v === "string" && v.length <= max;
const date = (v) => (v == null ? null : text(v, 40) && Number.isFinite(Date.parse(v)) ? v : iso(Date.now()));
/** Compare two hashes without stopping at the first difference. */
const sameHash = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length); return d === 0; };

async function hashOf(code) {
  const v = String(code ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (!/^[0-9A-HJKMNP-TV-Z]{20}$/.test(v)) throw new Refuse(400, "SGM_BAD_CODE", "That sync code is not valid");
  return sha(v);
}
/** The space of a code, or of a linked computer's own key: null when nothing was ever saved under it. Refuses a code that was replaced. */
async function spaceOf(db, hash) {
  const [a, b] = await db.batch([db.prepare("SELECT * FROM spaces WHERE hash = ?1 OR id = (SELECT space FROM links WHERE hash = ?1)").bind(hash), db.prepare("SELECT 1 FROM retired WHERE hash = ?").bind(hash)]);
  if (b.results.length) throw retired();
  return a.results[0] || null;
}
/** A linked key (see link-owner.mjs) only reads and saves rows. */
const codeOnly = (s, hash) => { if (s && s.hash !== hash) throw bad("This computer is linked with its own key. Do this on a device that has the sync code."); return s; };
async function makeSpace(db, hash) {
  // A brake on someone filling the database with made-up codes.
  if ((await db.prepare("SELECT count(*) n FROM spaces").first()).n >= MAX.spaces) throw new Refuse(503, "SGM_BUSY", "The sync server isn't taking new sync codes right now. Codes already in use keep working.");
  await db.prepare("INSERT OR IGNORE INTO spaces (hash, seen) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM retired WHERE hash = ?1)").bind(hash, Date.now()).run();
  const s = await spaceOf(db, hash); if (!s) throw retired();
  return s;
}

async function pull(db, { code, table, since }) {
  if (table !== "sites" && table !== "data") throw bad("Unknown table");
  const s = await spaceOf(db, await hashOf(code));
  if (!s) return '{"rows":[],"more":false,"newest":{}}';
  const from = Date.parse(since) || 0;
  if (s.seen < Date.now() - DAY) await db.prepare("UPDATE spaces SET seen = ? WHERE id = ?").bind(Date.now(), s.id).run();
  // newest: when each table last changed, so a device that is up to date skips its second question.
  const [a, b] = await db.batch(["sites", "data"].map((t) => db.prepare(`SELECT max(clock) m FROM ${t} WHERE space = ?`).bind(s.id)));
  const head = { sites: a.results[0].m || 0, data: b.results[0].m || 0 }, heads = JSON.stringify({ sites: iso(head.sites), data: iso(head.data) });
  if (head[table] <= from) return `{"rows":[],"more":false,"newest":${heads}}`;
  if (table === "sites") {
    const { results: r } = await db.prepare("SELECT * FROM sites WHERE space = ? AND clock > ? ORDER BY clock LIMIT ?").bind(s.id, from, PAGE).all();
    return `{"rows":${JSON.stringify(r.map((x) => ({ origin: x.origin, name: x.name, role: x.role, competitor_of: x.competitor_of, keywords: JSON.parse(x.keywords), added_at: x.added_at, deleted_at: x.deleted_at, updated_at: iso(x.clock) })))},"more":${r.length === PAGE},"newest":${heads}}`;
  }
  // First which rows, by size, so one answer stays small; then those rows.
  const { results: list } = await db.prepare("SELECT clock, bytes FROM data WHERE space = ? AND clock > ? ORDER BY clock LIMIT ?").bind(s.id, from, PAGE).all();
  let n = 0, sum = 0;
  while (n < list.length && (n === 0 || sum + list[n].bytes <= PAGE_BYTES)) sum += list[n++].bytes;
  if (!n) return `{"rows":[],"more":false,"newest":${heads}}`;
  const { results: r } = await db.prepare("SELECT key, value, deleted_at, clock FROM data WHERE space = ? AND clock > ? AND clock <= ? ORDER BY clock").bind(s.id, from, list[n - 1].clock).all();
  return `{"rows":${JSON.stringify(r.map((x) => ({ key: x.key, value: x.value, deleted_at: x.deleted_at, updated_at: iso(x.clock) })))},"more":${n < list.length || list.length === PAGE},"newest":${heads}}`;
}

const ROLES = new Set(["mine", "client", "competitor", "general"]);
const siteIn = (r) => {
  if (!r || !text(r.origin, 300) || !/^https?:\/\/[^/]+$/.test(r.origin)) throw bad("A site has no valid address");
  if (!ROLES.has(r.role ?? "mine")) throw bad("Unknown site type");
  const keywords = JSON.stringify((Array.isArray(r.keywords) ? r.keywords : []).slice(0, 200).map((k) => String(k).slice(0, 200)));
  const x = { id: r.origin, name: String(r.name ?? "").slice(0, 200), role: r.role ?? "mine", of: text(r.competitor_of, 300) ? r.competitor_of : null, keywords, added: date(r.added_at) || iso(Date.now()), gone: date(r.deleted_at) };
  return { ...x, live: !x.gone, bytes: x.id.length + x.name.length + keywords.length + (x.of?.length || 0) };
};
const dataIn = (r) => {
  if (!r || !text(r.key, 400) || !r.key) throw bad("A saved item has no name");
  if (r.value != null && !text(r.value, MAX.value)) throw new Refuse(413, "SGM_TOO_BIG", "One saved item is too big to sync.");
  return { id: r.key, value: r.value ?? null, gone: date(r.deleted_at), live: r.value != null, bytes: r.key.length + (r.value?.length || 0) };
};

async function push(db, { code, table, rows }) {
  if (table !== "sites" && table !== "data") throw bad("Unknown table");
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX.rows) throw bad(`Send 1 to ${MAX.rows} rows`);
  const sites = table === "sites", list = [...new Map(rows.map(sites ? siteIn : dataIn).map((r) => [r.id, r])).values()], hash = await hashOf(code);
  const s = (await spaceOf(db, hash)) || (await makeSpace(db, hash));
  // What these rows replace, to see whether the save would go over a limit. One that makes the space smaller always works.
  const had = new Map();
  for (let i = 0; i < list.length; i += 90) {
    const ids = list.slice(i, i + 90).map((r) => r.id), col = sites ? "origin" : "key", live = sites ? "deleted_at IS NULL" : "value IS NOT NULL";
    const { results } = await db.prepare(`SELECT ${col} id, ${live} live, bytes FROM ${table} WHERE space = ? AND ${col} IN (${ids.map(() => "?").join(",")})`).bind(s.id, ...ids).all();
    for (const r of results) had.set(r.id, r);
  }
  let live = 0, all = 0, bytes = 0;
  for (const r of list) { const h = had.get(r.id); live += r.live - (h?.live || 0); all += h ? 0 : 1; bytes += r.bytes - (h?.bytes || 0); }
  if (sites && ((live > 0 && s.sites + live > MAX.sites) || (all > 0 && s.sites_all + all > MAX.sitesAll))) throw full("sites", "500 tracked sites. Remove some");
  if (!sites && ((live > 0 && s.data + live > MAX.data) || (all > 0 && s.data_all + all > MAX.dataAll))) throw full("data", "5,000 saved items. Remove some sites or old reports");
  if (bytes > 0 && s.bytes + bytes > MAX.bytes) throw full("bytes", "25 MB. Remove some sites or old scans");

  // One transaction: move the clock on, then give each row its own tick. Found by hash, so a code changed a moment ago saves nothing.
  const now = Date.now(), n = list.length, from = "FROM spaces s WHERE s.hash = ?";
  const out = await db.batch([
    db.prepare("UPDATE spaces SET clock = max(clock, ?) + ?, seen = ? WHERE hash = ?").bind(now, n, now, s.hash),
    ...list.map((r, i) => sites
      ? db.prepare(`INSERT INTO sites (space, origin, name, role, competitor_of, keywords, added_at, deleted_at, clock, bytes) SELECT s.id, ?, ?, ?, ?, ?, ?, ?, s.clock - ?, ? ${from}
          ON CONFLICT (space, origin) DO UPDATE SET name = excluded.name, role = excluded.role, competitor_of = excluded.competitor_of, keywords = excluded.keywords, added_at = excluded.added_at, deleted_at = excluded.deleted_at, clock = excluded.clock, bytes = excluded.bytes`)
        .bind(r.id, r.name, r.role, r.of, r.keywords, r.added, r.gone, n - 1 - i, r.bytes, s.hash)
      : db.prepare(`INSERT INTO data (space, key, value, deleted_at, clock, bytes) SELECT s.id, ?, ?, ?, s.clock - ?, ? ${from}
          ON CONFLICT (space, key) DO UPDATE SET value = excluded.value, deleted_at = excluded.deleted_at, clock = excluded.clock, bytes = excluded.bytes`)
        .bind(r.id, r.value, r.gone, n - 1 - i, r.bytes, s.hash)),
  ]);
  if (!out[0].meta.changes) throw retired();
  return "{}";
}

// ------------------------------------------------------------------ accounts
const WRONG = "Wrong username or password. After 10 wrong tries in a row, sign-in waits a while (15 minutes, longer each time).";
const nameIn = (v) => { const n = String(v ?? "").trim().toLowerCase(); if (!/^[a-z0-9._@-]{3,60}$/.test(n)) throw bad("Pick a username of 3 to 60 letters, numbers, dots, dashes or underscores."); return n; };
const proofIn = (v) => { if (!text(v, 64) || !/^[0-9a-f]{64}$/.test(v)) throw bad("Sign in failed"); return v; };
const boxIn = (v) => { if (!text(v, 400) || !v) throw bad("Sign in failed"); return v; };
const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));

/** The account, if name and proof are right. A wrong try counts toward the wait, and is counted before it is checked. */
async function check(db, name, proof) {
  const now = Date.now();
  const a = await db.prepare("UPDATE accounts SET failed = failed + 1 WHERE name = ? AND locked_until <= ? RETURNING *").bind(name, now).first();
  if (a && sameHash(await sha(a.salt + proof), a.proof)) { await db.prepare("UPDATE accounts SET failed = 0, lockouts = 0, locked_until = 0 WHERE name = ?").bind(name).run(); return a; }
  if (a && a.failed >= 10) await db.prepare("UPDATE accounts SET failed = 0, lockouts = lockouts + 1, locked_until = ? WHERE name = ?").bind(now + Math.min(15 * 60e3 * 2 ** Math.min(a.lockouts, 10), DAY), name).run();
  return null;
}
async function account(db, { kind, name, proof, code, box }) {
  name = nameIn(name); proof = proofIn(proof);
  if (kind === "signin") {
    const a = await check(db, name, proof);
    if (!a) throw new Refuse(401, "SGM_WRONG_LOGIN", WRONG);
    return JSON.stringify({ box: a.box });
  }
  if (kind !== "signup") throw bad("Unknown request");
  box = boxIn(box);
  const hash = await hashOf(code), taken = () => new Refuse(409, "SGM_NAME_TAKEN", "That username is taken. Pick another, or sign in.");
  if (await db.prepare("SELECT 1 FROM accounts WHERE name = ?").bind(name).first()) throw taken();
  const s = codeOnly(await spaceOf(db, hash), hash) || (await makeSpace(db, hash)), salt = newSalt();
  const r = await db.prepare("INSERT OR IGNORE INTO accounts (name, salt, proof, box, space, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(name, salt, await sha(salt + proof), box, s.id, Date.now()).run();
  if (!r.meta.changes) throw taken();
  return "{}";
}

/** Give a space a new code. Its rows stay where they are, so devices that get the new code don't download it all again. */
async function rotate(db, { code, next, name, proof, box }) {
  const old = await hashOf(code), to = await hashOf(next);
  if (old === to) throw bad("The new sync code must be different from the old one.");
  const s = codeOnly(await spaceOf(db, old), old) || (await makeSpace(db, old));
  if (await spaceOf(db, to)) throw new Refuse(409, "SGM_CODE_IN_USE", "That new sync code is already in use. Try again.");
  const needs = (m) => new Refuse(401, "SGM_ROTATE_SIGN_IN", m);
  let who = null;
  if (name) { who = nameIn(name); box = boxIn(box); const a = await check(db, who, proofIn(proof)); if (!a || a.space !== s.id) throw needs("Wrong username or password."); }
  // Every other account on this code would be left with a code that stopped working.
  if (await db.prepare("SELECT 1 FROM accounts WHERE space = ? AND name IS NOT ? LIMIT 1").bind(s.id, who).first()) throw needs("This sync code is saved in an account. Sign in and enter its password to change the code.");
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO retired (hash, at) VALUES (?, ?)").bind(old, Date.now()),
    db.prepare("UPDATE spaces SET hash = ?, seen = ? WHERE id = ? AND hash = ?").bind(to, Date.now(), s.id, old),
    ...(who ? [db.prepare("UPDATE accounts SET box = ? WHERE name = ?").bind(box, who)] : []),
  ]);
  return "{}";
}

/** Once a day: what nobody has used for 180 days is deleted. Accounts are kept, and so is the (empty) space they point to. */
export async function cleanup(db, now = Date.now()) {
  const { results } = await db.prepare("SELECT id, EXISTS (SELECT 1 FROM accounts a WHERE a.space = spaces.id) kept FROM spaces WHERE seen < ? AND (data_all > 0 OR sites_all > 0 OR NOT EXISTS (SELECT 1 FROM accounts a WHERE a.space = spaces.id)) LIMIT 50").bind(now - 180 * DAY).all();
  for (const s of results) await db.batch([db.prepare("DELETE FROM sites WHERE space = ?").bind(s.id), db.prepare("DELETE FROM data WHERE space = ?").bind(s.id), ...(s.kept ? [] : [db.prepare("DELETE FROM links WHERE space = ?").bind(s.id), db.prepare("DELETE FROM spaces WHERE id = ?").bind(s.id)])]);
  return results.length;
}

const CALLS = { pull, push, account, rotate };
export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const name = new URL(req.url).pathname.match(/^\/v1\/(\w+)$/)?.[1], call = Object.hasOwn(CALLS, name ?? "") ? CALLS[name] : null;
    try {
      if (!call || req.method !== "POST") throw new Refuse(404, "SGM_NOT_FOUND", "Nothing here");
      const ip = req.headers.get("cf-connecting-ip") || "?", gate = name === "account" || name === "rotate" ? env.SIGNINS : env.CALLS;
      if (gate && !(await gate.limit({ key: ip })).success) throw new Refuse(429, "SGM_BUSY", "Too many requests at once. Try again in a minute.");
      if (!(+req.headers.get("content-length") <= MAX.body)) throw new Refuse(413, "SGM_TOO_BIG", "Too much at once");
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") throw bad("The request couldn't be read");
      return send(await call(env.DB, body));
    } catch (e) {
      if (e instanceof Refuse) return send(JSON.stringify({ hint: e.hint, message: e.message, details: e.detail }), e.status);
      const m = String(e?.message || e);
      console.error(JSON.stringify({ message: "sync call failed", call: name, error: m }));
      if (/daily|exceeded|quota/i.test(m)) return send('{"hint":"SGM_PAUSED","message":"The free daily allowance is used up."}', 503);
      return send('{"hint":"SGM_ERROR","message":"The sync server had a problem. Nothing was lost; it tries again by itself."}', 500);
    }
  },
  async scheduled(_event, env) { console.log(JSON.stringify({ message: "cleanup", removed: await cleanup(env.DB) })); },
};
