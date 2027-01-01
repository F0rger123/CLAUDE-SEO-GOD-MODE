#!/usr/bin/env node
/**
 * Autopilot on the computer: which AI chat works on which business, what it should do next, and what it did.
 * Workflow: workflows/autopilot.md. Node, not Python, because the grade and the goals are the phone app's own code
 * (extension/lib/autopilot.js), so both always give the same numbers. No packages needed; Python only for `brief --scan`.
 *
 * Usage:
 *   autopilot.mjs join <site> --name "Acme" --dir <website folder> --chat <session id> --chat-title "Acme" [--task <scheduled task id>]
 *   autopilot.mjs goals <site> --goal reach:50 --goal clients:value --goal reviews:40 --until week|month|goal|open
 *   autopilot.mjs brief <site> [--scan]     is it on, and the grade, stage and goals; first line AUTOPILOT: ON|OFF|ENDED|REACHED
 *   autopilot.mjs report <site> --did "..." [--result "..."] [--next "..."] [--ask "..."]
 *   autopilot.mjs off <site>   |   list   |   setup <site> (the message that links a chat)
 *   autopilot.mjs link [--forget]           connect to the phone app's sync; the person types the sync code, hidden
 *                                           (the database's owner can use sync-server/link-owner.mjs instead: nothing to type)
 *
 * Goals: home, reach:<miles>, clients:<value|income|owners|older|newer>, reviews:<number>, clicks, rival:<name>, service:<name>
 * Files: ~/.config/seo-god-mode/autopilot/ (clients.json, sync.json, sync-code). Never printed: the sync code.
 * Works without sync: goals and reports then stay on this computer, and the grade has only the website part.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanCode, EPOCH, HOME, makeCloud } from "../../extension/lib/cloud.js";
import { addRun, briefText, fillStart, goalText, GOALS, lastRun, REACH, setupPrompt, stateOf, turnOff, turnOn, UNTIL, untilText } from "../../extension/lib/autopilot.js";
import { GOALS as BEST } from "../../extension/lib/bestareas.js";
import { bigRivals } from "../../extension/lib/bigrivals.js";
import { movesFor, visibleMoves } from "../../extension/lib/moves.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIR = process.env.SGM_AUTOPILOT_DIR || join(homedir(), ".config", "seo-god-mode", "autopilot");
const file = (n) => join(DIR, n);
const read = (n, or) => { try { return JSON.parse(readFileSync(file(n), "utf8")); } catch { return or; } };
/** Written next to the old file, then swapped in, so a crash can't leave half a file. */
function write(n, v, secret = false) {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(file(n + ".new"), typeof v === "string" ? v : JSON.stringify(v, null, 1), { mode: secret ? 0o600 : 0o644 });
  renameSync(file(n + ".new"), file(n)); if (secret) try { chmodSync(file(n), 0o600); } catch { /* Windows */ }
}
const die = (t) => { console.error(t); process.exit(1); };

const [cmd, ...rest] = process.argv.slice(2), opt = {}, words = [];
for (let i = 0; i < rest.length; i++) {
  if (!rest[i].startsWith("--")) { words.push(rest[i]); continue; }
  const k = rest[i].slice(2), v = ["scan", "forget"].includes(k) ? true : rest[++i];
  if (v === undefined) die(`--${k} needs a value.`);
  k === "goal" ? (opt.goal ||= []).push(v) : (opt[k] = v);
}
function originOf(x) {
  if (!x) die("Say which website, for example: autopilot.mjs brief example.com");
  try { return new URL(/^https?:/i.test(x) ? x : "https://" + x).origin; } catch { return die(`"${x}" isn't a website address.`); }
}
const bare = (o) => o.replace(/^https?:\/\/(www\.)?/, "");

// ------------------------------------------------------------------ the phone app's data, when sync is linked
const code = () => { try { return readFileSync(file("sync-code"), "utf8").trim() || null; } catch { return null; } };
const cloud = makeCloud({ load: async () => (code() ? { code: code() } : null), save: async (s) => (s ? write("sync-code", s.code, true) : rmSync(file("sync-code"), { force: true })) });
/** Only what changed since last time is fetched; the rest is kept here. */
async function sync() {
  const empty = { home: HOME, cursor: { sites: EPOCH, data: EPOCH }, sites: {}, data: {} }, kept = read("sync.json", empty);
  // What was fetched from an earlier online database is fetched again from this one.
  const s = kept.home === HOME ? kept : empty;
  if (!code()) return { ...s, linked: false };
  try {
    const sites = await cloud.changes("sites", s.cursor.sites), data = await cloud.changes("site_data", s.cursor.data);
    for (const r of sites) r.deleted_at ? delete s.sites[r.origin] : (s.sites[r.origin] = { name: r.name, role: r.role, of: r.competitor_of, keywords: r.keywords || [] });
    for (const r of data) r.deleted_at || r.value == null ? delete s.data[r.key] : (s.data[r.key] = r.value);
    if (sites.length) s.cursor.sites = sites.at(-1).updated_at;
    if (data.length) s.cursor.data = data.at(-1).updated_at;
    write("sync.json", s, true); return { ...s, linked: true };
  } catch (e) { return { ...s, linked: true, offline: !!e.offline, error: String(e.message || e) }; }
}
const book = read("clients.json", {}), keep = () => write("clients.json", book);
/** The address both sides use: the app may track www. or http where the chat typed the short one. */
const known = (o, s) => [...Object.keys(book), ...Object.keys(s.sites)].find((x) => x === o) || [...Object.keys(book), ...Object.keys(s.sites)].find((x) => bare(x) === bare(o)) || o;
const newer = (a, b) => (!a ? b : !b ? a : String(b.t || "") > String(a.t || "") ? b : a);
/** One business from both sides, the newer goals and the longer report list; what the phone lacks is sent. */
async function load(site) {
  const s = await sync(), o = known(originOf(site), s), c = (book[o] ||= {});
  c.auto = newer(c.auto, s.data["auto:" + o]) || null; c.log = newer(c.log, s.data["autolog:" + o]) || null;
  return { s, o, c };
}
async function save({ s, o, c }) {
  keep();
  if (!s.linked) return "Saved on this computer. The phone app isn't linked (autopilot.mjs link).";
  const rows = [["auto:" + o, c.auto], ["autolog:" + o, c.log]].filter(([k, v]) => v && JSON.stringify(s.data[k]) !== JSON.stringify(v)).map(([key, value]) => ({ key, value, deleted_at: null }));
  try { if (rows.length) await cloud.putData(rows); return s.sites[o] ? "Saved, and sent to the phone app." : `Saved and sent, but the phone app doesn't track ${o} yet. Add it there with Quick add to see it.`; }
  catch (e) { return `Saved on this computer. Not sent to the phone app: ${e.message || e}`; }
}
function dataOf({ s, o, c }) {
  const g = (k) => s.data[k + o] || null, saved = g("binfo:") || g("baudit:")?.biz || {}, scan = newer2(g("scan:"), c.scan);
  const tracked = Object.entries(s.sites).filter(([, x]) => x.role === "competitor" && x.of === o).map(([origin, x]) => ({ origin, name: x.name })), base = { area: g("area:"), audit: g("baudit:") };
  return { biz: { services: [], areas: [], locations: [], ...saved, name: s.sites[o]?.name || c.name || saved.name || bare(o), origin: o }, scan, ...base, best: g("best:"), report: g("kwreport:"), gsc: g("gsc:"), ai: g("ai:"), kwpos: g("kwpos:") || [], trend: g("trend:") || [], keywords: s.sites[o]?.keywords || [],
    rivalsRow: g("rivals:"), rivals: bigRivals({ origin: o, ...base, tracked, not: g("rivals:")?.not || [] }) };
}
const newer2 = (a, b) => (!a ? b || null : !b ? a : (b.page.scannedAt > a.page.scannedAt ? b : a));
/** The Python rater names its checks, the app's gives them ids too: the app's own list says which is which. */
const ids = new Map([...readFileSync(join(ROOT, "extension", "lib", "siterate.js"), "utf8").matchAll(/add\("(site-[a-z0-9-]+)",\s*"[a-z]+",\s*"([^"]+)"/g)].map((m) => [m[2], m[1]]));
/** Rate the website now, with the skill's own rater, keeping only the scores and checks. */
function scanNow(o) {
  const out = mkdtempSync(join(tmpdir(), "sgm-autopilot-")), py = process.platform === "win32" ? "python" : "python3";
  const r = spawnSync(py, [join(ROOT, "scripts", "rate_site.py"), o, "--max-pages", "25", "--out", out], { encoding: "utf8", timeout: 300e3 });
  try { const j = JSON.parse(readFileSync(join(out, "rating.json"), "utf8")); return { page: { scannedAt: new Date().toISOString(), origin: o, platform: "Unknown" }, scores: j.scores, results: j.checks.map((c) => ({ ...c, id: ids.get(c.check) || c.check, name: c.check, cat: c.category === "info" ? "info" : c.category })), priority: j.priority, rubricVersion: j.rubric_version }; }
  catch { console.error(`The website couldn't be rated: ${(r.stderr || r.error?.message || "no answer").trim().split("\n").at(-1)}`); return null; }
  finally { rmSync(out, { recursive: true, force: true }); }
}
function goalFrom(text) {
  const [k, ...v] = String(text).split(":"), val = v.join(":").trim();
  if (!GOALS[k]) die(`Unknown goal "${k}". Use: ${Object.keys(GOALS).join(", ")}.`);
  if (k === "reach") { const n = +val; if (!(n > 0 && n <= 200)) die(`reach needs miles, for example reach:${REACH[1]}.`); return { k, miles: n }; }
  if (k === "clients") { if (val && !BEST[val]) die(`clients takes ${Object.keys(BEST).join(", ")}.`); return { k, look: val || "value" }; }
  if (k === "reviews") { const n = Math.round(+val); if (!(n > 0)) die("reviews needs a number, for example reviews:40."); return { k, n }; }
  if (k === "rival" || k === "service") { if (!val) die(`${k} needs a name, for example ${k}:Name.`); return { k, name: val }; }
  return { k };
}
/** A code typed without showing it. */
function hidden(ask) {
  return new Promise((res) => {
    const i = process.stdin; process.stdout.write(ask); let v = "";
    if (!i.isTTY) die("\nRun this in a terminal yourself: it asks for the sync code there.");
    i.setRawMode(true); i.resume(); i.setEncoding("utf8");
    i.on("data", function on(t) { for (const c of t) { if (c === "\r" || c === "\n") { i.setRawMode(false); i.pause(); i.off("data", on); process.stdout.write("\n"); return res(v); } if (c === "\u0003") process.exit(1); v = c === "\b" || c === "\u007f" ? v.slice(0, -1) : v + c; } });
  });
}

const run = {
  async link() {
    if (opt.forget) { rmSync(file("sync-code"), { force: true }); rmSync(file("sync.json"), { force: true }); return console.log("Forgotten: the sync code and the copy of the app's data on this computer."); }
    const c = cleanCode(await hidden("Sync code (phone app: Account, or the extension: Settings, Sync). It stays hidden: "));
    if (!c) die("That isn't a sync code. It looks like XXXX-XXXX-XXXX-XXXX-XXXX.");
    rmSync(file("sync.json"), { force: true }); await cloud.use(c);
    const s = await sync(), n = Object.keys(s.sites).length;
    // Nobody answered: that says nothing about the code, so it's kept and the next run links by itself.
    if (s.offline) return console.log(`Code saved on this computer, not checked yet. ${s.error}\nLinking finishes by itself the next time Autopilot runs and the database answers. To undo: autopilot.mjs link --forget`);
    if (s.error || !n) { await cloud.signOut(); die(s.error ? `Couldn't connect: ${s.error}` : "That code has no websites saved under it. Check it, and that sync is on in the app."); }
    for (const o of Object.keys(book)) await save(await load(o));
    console.log(`Linked. ${n} websites found.`);
  },
  async join() {
    const x = await load(words[0]), { c } = x;
    if (opt.name) c.name = opt.name; if (opt.dir) c.dir = opt.dir; if (opt.task) c.task = opt.task;
    if (opt.dir && !existsSync(opt.dir)) die(`There is no folder ${opt.dir}.`);
    if (opt.chat) { c.chat = opt.chat; c.log = { ...(c.log || { runs: [] }), t: new Date().toISOString(), chat: { title: opt["chat-title"] || c.name || bare(x.o) } }; }
    console.log(`${x.o}: chat ${c.log?.chat?.title || "not linked"}, folder ${c.dir || "not set"}, task ${c.task || "not set"}.`); console.log(await save(x));
  },
  async goals() {
    const x = await load(words[0]);
    if (!opt.goal?.length) die("Add at least one --goal.");
    if (opt.until && !UNTIL[opt.until]) die(`--until takes ${Object.keys(UNTIL).join(", ")}.`);
    x.c.auto = turnOn(x.c.auto, { goals: opt.goal.map(goalFrom), until: opt.until || x.c.auto?.until?.kind || "open" }, dataOf(x));
    console.log(`${x.o}: on ${untilText(x.c.auto)}. Goals: ${x.c.auto.goals.map(goalText).join("; ")}.`); console.log(await save(x));
  },
  async off() { const x = await load(words[0]); if (!x.c.auto) die("Autopilot was never on for this website."); x.c.auto = turnOff(x.c.auto); console.log(`${x.o}: off.`); console.log(await save(x)); },
  async brief() {
    const x = await load(words[0]), { c, o, s } = x;
    if (opt.scan) { const r = scanNow(o); if (r) c.scan = r; }
    const d = dataOf(x), st = stateOf(c.auto, d), log = c.log;
    // Turned on before everything was measured: the first number of each part becomes its start.
    if (st.on) { const start = fillStart(c.auto.start, d); if (start) c.auto = { ...c.auto, start, t: new Date().toISOString() }; }
    const saved = await save(x);
    console.log(`AUTOPILOT: ${st.on ? "ON" : st.why.toUpperCase()}${st.on ? ` (${untilText(c.auto)})` : ""}`);
    if (st.why === "off") return console.log("Off for this website: change nothing on it, and stop here.");
    if (!st.on) console.log("Finish: write the before and after report, turn it off, pause this website's scheduled task.");
    console.log(`Chat: ${c.chat ? `${log?.chat?.title || ""} (${c.chat})` : "not linked"}. Folder: ${c.dir || "not set"}. Task: ${c.task || "not set"}.\n`);
    console.log(briefText(d, c.auto));
    const moves = visibleMoves(movesFor({ site: { name: d.biz.name, origin: o, keywords: d.keywords, role: "client" }, scan: d.scan, trend: d.trend, area: d.area, kwpos: d.kwpos, ai: d.ai, biz: d.biz, gsc: d.gsc, rivals: d.rivalsRow, best: d.best })).filter((m) => m.kind !== "win" && !m.id.includes("|month:"));
    if (moves.length) console.log(`\nWHAT CHANGED OR IS WORTH DOING:\n${moves.slice(0, 6).map((m) => `- ${m.title}. ${m.why} ${m.how}`.trim()).join("\n")}`);
    if (d.rivals.length) console.log(`\nBIGGEST COMPETITORS: ${d.rivals.map((r) => r.name).join(", ")}.`);
    if (log?.runs?.length) console.log(`\nLAST RUNS:\n${log.runs.slice(0, 5).map((r) => `- ${r.t.slice(0, 10)}: ${r.did}${r.result ? ` Result: ${r.result}` : ""}${r.next ? ` Next: ${r.next}` : ""}${r.ask ? ` Asked the owner: ${r.ask}` : ""}`).join("\n")}`);
    console.log(`\nData: ${s.linked ? (s.error ? `phone app not reached (${s.error}), using the last copy` : "phone app, up to date") : "phone app not linked, so rankings and reviews are UNKNOWN here"}. ${s.linked && !saved.startsWith("Saved, and") ? saved : ""}`.trim());
  },
  async report() {
    const x = await load(words[0]); if (!opt.did) die('Say what was done: --did "..." (or "Nothing worth changing this week").');
    x.c.log = addRun(x.c.log, Object.fromEntries(["did", "result", "next", "ask"].filter((k) => opt[k]).map((k) => [k, String(opt[k]).slice(0, 600)]))); console.log(await save(x));
  },
  async setup() { const x = await load(words[0]); if (!x.c.auto) die("Set goals first (autopilot.mjs goals)."); console.log(setupPrompt(dataOf(x), x.c.auto)); },
  async list() {
    const s = await sync(), all = [...new Set([...Object.keys(book), ...Object.keys(s.data).filter((k) => k.startsWith("auto:")).map((k) => k.slice(5))])];
    for (const o of all) { const c = book[o] || {}, auto = newer(c.auto, s.data["auto:" + o]), log = newer(c.log, s.data["autolog:" + o]), st = stateOf(auto); console.log(`${o}: ${st.on ? `on ${untilText(auto)}` : st.why}; chat ${log?.chat?.title || "NOT LINKED"}; last run ${lastRun(log)?.t.slice(0, 10) || "never"}`); }
    if (!all.length) console.log("No website has Autopilot yet."); console.log(s.linked ? "Phone app: linked." : "Phone app: not linked.");
  },
};
if (!run[cmd]) { console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^ \* ?/gm, "").trim()); process.exit(cmd && cmd !== "--help" ? 1 : 0); }
await run[cmd]();
