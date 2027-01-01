/**
 * Phone sync: a tiny client for SEO God Mode's sync server (sync-server/, a Cloudflare Worker), shared by the
 * extension, the Android app and Autopilot.
 * No account needed: turning sync on makes a random sync code, and every device that has the code shares one copy of
 * your tracked sites. An account (username + password, no email, optional) just remembers the code for you.
 * The server files rows under a hash of the code and only answers requests that carry it.
 *
 * Rows: sites (one per tracked website) and data (score history, positions, keyword reports, latest scans, one JSON
 * value per key, same keys as the extension's storage). The server stamps updated_at; the newest change wins.
 */
export const SYNC_URL = "https://seo-god-mode-sync.drummerforger.workers.dev";
/** Which online database this is. A device that last synced with another one sends everything again, once. */
export const HOME = "cloudflare-1";
export const EPOCH = "1970-01-01T00:00:00Z";
// Crockford base32: no I, L, O or U, so the code is easy to read out and type.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A new random code: 20 characters (100 bits), shown as XXXX-XXXX-XXXX-XXXX-XXXX. */
export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return formatCode([...bytes].map((b) => ALPHABET[b & 31]).join(""));
}
/** Tidy a typed code (any case, spaces or dashes; O read as 0, I and L as 1). Returns null if it isn't one. */
export function cleanCode(text) {
  const v = String(text || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(v) ? formatCode(v) : null;
}
const formatCode = (v) => v.replace(/-/g, "").match(/.{4}/g).join("-");

/** A server error as plain words. */
export function serverError(res, j, what) {
  const e = (m, x) => Object.assign(new Error(m), x);
  switch (j.hint) {
    case "SGM_SPACE_FULL": return e(j.message, { spaceFull: true, limit: j.details || null });
    case "SGM_CODE_RETIRED": return e(j.message, { codeRetired: true });
    case "SGM_ROTATE_SIGN_IN": return e(j.message, { needsPassword: true });
    case "SGM_CODE_IN_USE": return e("Couldn't change the sync code this time. Try again.", { retry: true });
    case "SGM_NOT_FOUND": return e("The sync server isn't set up yet.", { notReady: true });
  }
  // The free daily allowance is used up. Nothing is lost; it starts again at midnight UTC.
  if (j.hint === "SGM_PAUSED" || (res.status === 429 && !j.hint))
    return e("Sync is paused for now: the online database used up its free daily allowance. Everything stays saved on this device.", { paused: true });
  return new Error(j.message || `${what} (${res.status})`);
}

/** One call to the sync server. offline: the address couldn't be reached at all. */
async function call(name, body, what = "Sync failed") {
  let res;
  // text/plain, so the browser doesn't send a permission request before every call.
  try { res = await fetch(`${SYNC_URL}/v1/${name}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "text/plain;charset=UTF-8" } }); } catch (e) {
    const online = globalThis.navigator?.onLine !== false;
    throw Object.assign(new Error(online ? "The online database didn't answer. It tries again by itself. Everything stays saved on this device."
      : "This device is offline. Everything stays saved on it."), { offline: true, cause: e });
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw serverError(res, j, what);
  return j;
}

const b64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
/** A value as it is stored: JSON, or "gz:" and the JSON gzipped when it is long (a scan gets about 8 times smaller). */
export async function pack(v) {
  if (v == null) return null;
  const t = JSON.stringify(v);
  return t.length < 2000 || !globalThis.CompressionStream ? t : "gz:" + b64(await through(new TextEncoder().encode(t), new CompressionStream("gzip")));
}
export const unpack = async (t) => (t == null ? null : JSON.parse(t.startsWith("gz:") ? new TextDecoder().decode(await through(unb64(t.slice(3)), new DecompressionStream("gzip"))) : t));

/**
 * The password never leaves the device. It is stretched here into two keys: proof shows the server it's you, and the
 * other one locks the sync code (box), so the server can't read the code it keeps for you.
 */
async function keysFrom(user, password) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-512", salt: new TextEncoder().encode("seo-god-mode-sync:" + user), iterations: 210000 }, base, 512));
  const key = await crypto.subtle.importKey("raw", bits.slice(32), "AES-GCM", false, ["encrypt", "decrypt"]);
  return {
    proof: [...bits.subarray(0, 32)].map((x) => x.toString(16).padStart(2, "0")).join(""),
    lock: async (code) => { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(code))); return b64(iv) + "." + b64(c); },
    open: async (box) => { const [iv, c] = box.split(".").map(unb64); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, c)); },
  };
}

/** store: { load(): {code, user?}|null, save({code, user?}|null) }. Read from the store on every call, never cached. */
export function makeCloud(store) {
  const signedOn = async () => { const s = await store.load(); if (!s?.code) throw Object.assign(new Error("Sync is off"), { signedOut: true }); return s; };
  // Sites are always asked first, and that answer says when data last changed: if nothing is new, data isn't asked. Used once.
  let seen = null;
  /** Every row changed after `since`, oldest first. table: "sites" or "site_data". */
  async function changes(table, since) {
    const { code } = await signedOn(), t = table === "sites" ? "sites" : "data", known = seen; seen = null;
    if (known?.code === code && t === "data" && Date.now() - known.at < 5000 && !(Date.parse(known.newest[t]) > Date.parse(since))) return [];
    const out = [];
    for (let cur = since; ;) {
      const r = await call("pull", { code, table: t, since: cur }), rows = r.rows || [];
      for (const x of rows) out.push(t === "data" ? { ...x, value: await unpack(x.value).catch(() => undefined) } : x);
      if (!r.more || !rows.length) { if (t === "sites") seen = { code, at: Date.now(), newest: r.newest || {} }; return out.filter((x) => t === "sites" || x.value !== undefined); }
      cur = rows[rows.length - 1].updated_at;
    }
  }
  /** Sends rows a batch at a time, at most `size` rows or about 500 KB each. */
  async function push(table, rows, size) {
    for (let i = 0; i < rows.length;) {
      const part = [];
      for (let bytes = 0; i < rows.length && part.length < size && bytes < 5e5; i++) {
        const r = table === "data" ? { ...rows[i], value: await pack(rows[i].value) } : rows[i];
        // Far bigger than any real scan. Left out, so it can't hold up everything behind it.
        if (r.value?.length > 1.5e6) { console.warn("Too big to sync:", r.key); continue; }
        part.push(r); bytes += r.value?.length || 200;
      }
      if (part.length) await call("push", { code: (await signedOn()).code, table, rows: part });
    }
  }

  /**
   * Optional account: a username and password, no email. The account only remembers a sync code. Creating one saves this
   * device's code (or a new one); signing in switches this device to the account's code. kind: "signin" or "signup".
   * Returns { code, switched } where switched means this device was on a different code before.
   */
  async function account(kind, user, password) {
    user = String(user || "").trim().toLowerCase();
    if (!/^[a-z0-9._@-]{3,60}$/.test(user)) throw new Error("Pick a username of 3 to 60 letters, numbers, dots, dashes or underscores.");
    if (String(password || "").length < 8) throw new Error("Use a password of at least 8 characters.");
    const before = (await store.load())?.code || null, keys = await keysFrom(user, password);
    let code = before || newCode();
    if (kind === "signup") await call("account", { kind, name: user, proof: keys.proof, code, box: await keys.lock(code) }, "Sign in failed");
    else code = cleanCode(await keys.open((await call("account", { kind, name: user, proof: keys.proof }, "Sign in failed")).box).catch(() => ""));
    if (!code) throw new Error("Sign in failed (no sync code on the account)");
    const switched = !!before && before !== code;
    if (switched) await store.save(null);
    await store.save({ code, user });
    return { code, switched };
  }

  /**
   * Change the sync code: makes a new code, moves this code's online copy to it and retires the old one (devices still
   * on the old code get a codeRetired error and need the new code). If this device is signed in to an account, pass its
   * password so the account keeps working; without it a server refuses with needsPassword. Returns the new code.
   */
  async function rotateCode(password) {
    const s = await signedOn(), code = newCode(), keys = s.user && password ? await keysFrom(s.user, password) : null;
    await call("rotate", { code: s.code, next: code, ...(keys ? { name: s.user, proof: keys.proof, box: await keys.lock(code) } : {}) });
    // Same online copy, just under the new code, so keep this device's sync state (no save(null)).
    await store.save({ ...s, code });
    return code;
  }

  return {
    current: () => store.load(),
    account,
    rotateCode,
    /** Turn sync on with a code (a new one, or one from another device). */
    async use(code) { const c = cleanCode(code); if (!c) throw new Error("That isn't a sync code. It looks like XXXX-XXXX-XXXX-XXXX-XXXX."); await store.save({ code: c }); return c; },
    signOut: () => store.save(null),
    changes,
    putSites: (rows) => push("sites", rows, 50),
    putData: (rows) => push("data", rows, 25),
    /** The online database was replaced: an account made on the old one isn't on the new one. The sync code stays. */
    async moved() { const s = await store.load(); if (s?.user) await store.save({ code: s.code }); },
  };
}

/**
 * Score history and positions recorded on two devices since they last synced: every reading of both, oldest first.
 * null for any other kind of data (the newest change wins there).
 */
export function mergeReadings(key, mine, theirs) {
  const id = /^trend:/.test(key) ? (x) => x.t : /^kwpos:/.test(key) ? (x) => x.t + "|" + x.q : /^log:/.test(key) ? (x) => x.id : null;
  if (!id || !Array.isArray(mine) || !Array.isArray(theirs)) return null;
  return [...new Map([...theirs, ...mine].map((x) => [id(x), x])).values()].sort((a, b) => String(a.t).localeCompare(String(b.t))).slice(/^log:/.test(key) ? -400 : /^trend:/.test(key) ? -1000 : -5000);
}

// Local site entry <-> sites row.
export const siteRow = (s, deleted = false) => ({ origin: s.origin, name: s.name || "", role: s.role || "mine",
  competitor_of: s.role === "competitor" || s.role === "general" ? s.competitorOf || null : null, keywords: (s.keywords || []).slice(0, 200),
  added_at: s.addedAt || new Date().toISOString(), deleted_at: deleted ? new Date().toISOString() : null });
export const siteFromRow = (r) => ({ origin: r.origin, name: r.name, addedAt: r.added_at, keywords: r.keywords || [], role: r.role, competitorOf: r.competitor_of || null });
