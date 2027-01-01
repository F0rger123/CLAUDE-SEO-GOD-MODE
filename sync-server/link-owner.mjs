#!/usr/bin/env node
/**
 * Link Autopilot on this computer to the phone app's saved sites without typing the sync code. For the owner of the
 * database only: it needs to be signed in to Cloudflare (wrangler login). It makes a new random key for this computer,
 * adds only its hash to the database, and keeps the key in Autopilot's folder. The key and the sync code are never shown.
 *
 *   node sync-server/link-owner.mjs <site> [<site> ...]     websites that are in your app, to find your saved copy
 *
 * WRANGLER: path to wrangler.js, when `npx wrangler` isn't the one to use. Undo on this computer: autopilot.mjs link --forget
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { newCode } from "../extension/lib/cloud.js";

const HERE = dirname(fileURLToPath(import.meta.url));
/** Every website as the plain name it is matched by. Throws on anything else, so nothing odd reaches the SQL. */
export const hostOf = (x) => {
  const h = new URL(/^https?:/i.test(x) ? x : "https://" + x).hostname.replace(/^www\./, "");
  if (!/^[a-z0-9.-]+$/.test(h)) throw new Error(`"${x}" isn't a website address.`);
  return h;
};
/** The spaces that hold all of these websites. */
export const findSql = (hosts) => `SELECT s.id FROM spaces s WHERE ${hosts.map((h) => `EXISTS (SELECT 1 FROM sites t WHERE t.space = s.id AND t.deleted_at IS NULL AND t.origin IN ('https://${h}', 'https://www.${h}', 'http://${h}', 'http://www.${h}'))`).join(" AND ")} LIMIT 2`;
export const keyHash = (code) => createHash("sha256").update(code.replace(/-/g, "")).digest("hex");
export const linkSql = (hash, space, now = Date.now()) => `INSERT INTO links (hash, space, at) VALUES ('${hash}', ${Number(space)}, ${now})`;

function d1(sql) {
  const args = ["d1", "execute", "seo-god-mode-sync", "--remote", "--json", "--command", sql], w = process.env.WRANGLER;
  if (!w) throw new Error("Set WRANGLER to the path of wrangler.js (node_modules/wrangler/bin/wrangler.js).");
  const r = spawnSync(process.execPath, [w, ...args], { cwd: HERE, encoding: "utf8", env: { ...process.env, CI: "1" }, timeout: 90e3 });
  if (r.status !== 0) throw new Error(`Cloudflare didn't accept it: ${(r.stderr || r.stdout || r.error?.message || "no answer").trim().slice(0, 300)}`);
  return JSON.parse(r.stdout.slice(r.stdout.indexOf("[")))[0].results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const dir = process.env.SGM_AUTOPILOT_DIR || join(homedir(), ".config", "seo-god-mode", "autopilot"), file = join(dir, "sync-code");
    if (process.argv.length < 3) throw new Error("Say which websites are in your app, for example: link-owner.mjs example.com");
    if (existsSync(file)) throw new Error("This computer is linked already. To start over: autopilot.mjs link --forget");
    const found = d1(findSql(process.argv.slice(2).map(hostOf)));
    if (found.length !== 1) throw new Error(found.length ? "More than one saved copy has those websites. Name more of yours." : "No saved copy has all of those websites. Open the phone app once while online, then try again.");
    const code = newCode();
    d1(linkSql(keyHash(code), found[0].id));
    mkdirSync(dir, { recursive: true }); rmSync(join(dir, "sync.json"), { force: true });
    writeFileSync(file, code, { mode: 0o600 }); try { chmodSync(file, 0o600); } catch { /* Windows */ }
    console.log("This computer is linked.");
  } catch (e) { console.error(e.message || e); process.exitCode = 1; }
}
