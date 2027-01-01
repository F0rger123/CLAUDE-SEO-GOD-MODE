// Search Console, competitor news and the monthly report in the real extension and phone app, with a stand-in for
// Google (nothing is sent to the real one). Run: node extension/tests/google.e2e.mjs (PLAYWRIGHT=<path> if elsewhere;
// SHOTS=<folder> keeps pictures).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), repo = path.resolve(ext, "..");
const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(path.join(process.env.PLAYWRIGHT, "index.mjs")).href : "playwright");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sgm-g-")), shots = process.env.SHOTS || tmp, shot = (p, n, o = {}) => p.screenshot({ path: path.join(shots, n + ".png"), ...o });
const O = "https://acme-roofing.example", C = "https://bright-roofs.example", DAY = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 10), ago = (d) => new Date(Date.now() - d * DAY).toISOString();
const errors = [];

// ---- a stand-in for Google: a year and a half of days with a drop in the last 28, and one page out of the index
const END = iso(Date.now() - 3 * DAY), daily = (d) => { const k = Math.round((Date.parse(END) - Date.parse(d)) / DAY), wave = 1 + 0.25 * Math.sin(k / 1.1); return k < 28 ? [Math.round(5 * wave), Math.round(260 * wave), 8.2] : [Math.round(11 * wave), Math.round(300 * wave), 6.1]; };
const LISTS = { query: [["roof repair york pa", 60, 900, 3.1], ["metal roof cost", 9, 1400, 8.7], ["roofers near me", 30, 700, 5.4]], page: [[O + "/", 90, 2500, 4.2], [O + "/metal-roofs", 12, 1500, 8.9], [O + "/york", 40, 800, 5]], device: [["MOBILE", 100, 4000, 7], ["DESKTOP", 50, 2000, 6]], country: [["usa", 150, 6000, 7]] };
const dropped = { on: false };
async function google(route) {
  const r = route.request(), u = r.url(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type" }, json = (j, status = 200) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(j) });
  if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
  if (/\/token$/.test(u)) return json({ access_token: "TEST" });
  if (r.headers().authorization !== "Bearer TEST") return json({ error: { message: "no" } }, 401);
  if (/\/sites$/.test(u)) return json({ siteEntry: [{ siteUrl: "sc-domain:acme-roofing.example", permissionLevel: "siteFullUser" }] });
  if (/\/sitemaps$/.test(u)) return json({ sitemap: [{ path: O + "/sitemap.xml", errors: "0", warnings: "0", lastDownloaded: ago(2) }] });
  const b = JSON.parse(r.postData());
  if (/inspect$/.test(u)) { const bad = dropped.on && b.inspectionUrl.endsWith("/york"); return json({ inspectionResult: { indexStatusResult: { verdict: bad ? "NEUTRAL" : "PASS", coverageState: bad ? "Crawled - currently not indexed" : "Submitted and indexed", lastCrawlTime: ago(4) } } }); }
  // Like Google: no searches and no spot for the AI answers.
  if (b.scope) {
    const o2 = b.endDate < iso(Date.parse(END) - 27 * DAY), d = b.dimensions[0], k = d === "page" ? [O + "/metal-roofs", O + "/"] : d === "device" ? ["MOBILE", "DESKTOP"] : Array.from({ length: 90 }, (_, i) => iso(Date.parse(END) - i * DAY));
    return d === "query" ? json({}, 400) : json({ rows: k.map((x, i) => ({ keys: [x], clicks: d === "date" ? i % 3 ? 0 : 1 : o2 ? 2 : 5 - i, impressions: d === "date" ? 12 + (i % 5) : 160 - i * 40 })) });
  }
  const dim = b.dimensions[0], old = b.endDate < iso(Date.parse(END) - 27 * DAY);
  if (dim === "date") { const rows = []; for (let t = Math.max(Date.parse(b.startDate), Date.parse(END) - 480 * DAY); iso(t) <= END && iso(t) <= b.endDate; t += DAY) { const [c, i, p] = daily(iso(t)); rows.push({ keys: [iso(t)], clicks: c, impressions: i, position: p }); } return json({ rows }); }
  return json({ rows: LISTS[dim].map(([k, c, i, p]) => ({ keys: b.dimensions.length > 1 ? [k, O + "/metal-roofs"] : [k], clicks: old ? c * 2 : c, impressions: i, position: p })) });
}
const keyFile = path.join(tmp, "key.json");
fs.writeFileSync(keyFile, JSON.stringify({ type: "service_account", client_email: "seo-reader@demo.example", private_key: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }) }));
const wrong = path.join(tmp, "wrong.json"); fs.writeFileSync(wrong, JSON.stringify({ installed: {} }));

const pt = (d, n) => ({ t: ago(d), overall: n, seo: n + 2, aeo: n - 6, geo: n - 3, failing: 7 });
const lastM = iso(new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 12)));
const seed = { sites: [{ origin: O, name: "Acme Roofing", role: "client", keywords: ["roof repair york pa"], addedAt: ago(90) }, { origin: C, name: "Bright Roofs", role: "competitor", competitorOf: O, keywords: [], addedAt: ago(90) }],
  ["trend:" + O]: [pt(75, 62), { ...pt(0, 84), t: lastM + "T12:00:00Z" }], ["trend:" + C]: [pt(50, 71)],
  ["rivals:" + O]: { t: ago(1), list: { [C]: { name: "Bright Roofs", title: "x", seen: [], events: [{ t: ago(2), kind: "pages", n: 2, paths: ["/roofers-hanover-pa", "/metal-roofs"] }, { t: lastM + "T12:00:00Z", kind: "title", from: "Bright Roofs", to: "Roof repair in York, PA" }] } } },
  ["log:" + O]: [{ t: lastM + "T12:00:00Z", id: "w", kind: "win", title: "Now first in Red Lion, PA", why: "Up from #3." }, { t: lastM + "T13:00:00Z", id: "r", kind: "rival", title: "Bright Roofs changed its homepage title", why: "Was “Bright Roofs”, now “Roof repair in York, PA”." }] };
const checkPdf = (buf, name) => { assert.equal(buf.subarray(0, 5).toString(), "%PDF-"); const pages = +buf.toString("latin1").match(/\/Count (\d+)/)[1]; assert.ok(pages >= 1 && pages <= 8, name + " pages " + pages); assert.ok(buf.length > 40000, name + " is blank"); fs.writeFileSync(path.join(shots, name + ".pdf"), buf); return pages; };

// ---- the extension
fs.cpSync(ext, path.join(tmp, "ext"), { recursive: true, filter: (s) => !s.includes(`${path.sep}tests`) });
const mf = JSON.parse(fs.readFileSync(path.join(tmp, "ext", "manifest.json"), "utf8")); mf.host_permissions = ["https://*/*", "http://*/*"]; fs.writeFileSync(path.join(tmp, "ext", "manifest.json"), JSON.stringify(mf));
const ctx = await chromium.launchPersistentContext(path.join(tmp, "profile"), { channel: "chromium", headless: true, acceptDownloads: true, args: [`--disable-extensions-except=${path.join(tmp, "ext")}`, `--load-extension=${path.join(tmp, "ext")}`] });
try {
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker")), id = new URL(sw.url()).host;
  await ctx.route(/googleapis\.com/, google);
  await sw.evaluate((s) => chrome.storage.local.set({ tracked: s.sites, ...Object.fromEntries(Object.entries(s).filter(([k]) => k !== "sites")) }), seed);
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push("extension: " + e.message)); await p.setViewportSize({ width: 420, height: 900 });
  await p.goto(`chrome-extension://${id}/sidepanel.html`);
  await p.click('#mode [data-mode="google"]'); await p.waitForSelector("#gscfile", { state: "attached" });
  await p.setInputFiles("#gscfile", wrong); await p.waitForFunction(() => /app sign-in file/.test(document.getElementById("notice").textContent));
  assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get("gscKey")).gscKey), undefined, "a wrong file isn't kept");
  await p.setInputFiles("#gscfile", keyFile); await p.waitForSelector("#gsccopy"); await p.waitForFunction(() => document.querySelector(".gsites .s-pass"), null, { timeout: 20000 });
  const saved = await sw.evaluate(async (o) => (await chrome.storage.local.get("gsc:" + o))["gsc:" + o], O);
  assert.equal(saved.end, END); assert.ok(saved.days.length > 400); assert.doesNotMatch(JSON.stringify(saved), /PRIVATE|seo-reader/);
  const out = await p.evaluate(async () => { const T = await import("./lib/track.js"); return JSON.stringify(await T.exportAll()); });
  assert.doesNotMatch(out, /PRIVATE KEY|gscKey/, "the backup file has no key"); assert.match(out, /gsc:https/);
  assert.ok(await p.evaluate(async () => { const m = await import("./lib/sync.js"); return !Object.values(m).some((x) => x instanceof RegExp && x.test("gscKey")); }));
  await p.$eval("#gscsetup", (e) => e.scrollIntoView()); await shot(p, "ext-connect");
  await p.click('#mode [data-mode="track"]'); await p.waitForSelector(".mv"); assert.match(await p.textContent("#view, main, body"), /Fewer clicks from Google/);
  await p.evaluate((o) => document.querySelector(`[data-open="${o}"], [data-site="${o}"], [data-detail="${o}"]`).click(), O);
  await p.waitForSelector("#gscbox .gchart"); assert.match(await p.textContent("#gscbox"), /The 28 days before/);
  // The biggest competitors, from the area map: why, the plan, and a study saved by the phone.
  await p.waitForSelector("[data-br]");
  const br = await p.$$eval("[data-br]", (xs) => xs.map((x) => x.textContent)); assert.ok(br.length >= 1 && /You track it/.test(br[0]) && /See what they do/.test(br[0]), br[0]);
  await p.click("[data-br] summary"); await p.waitForSelector("[data-br][open] [data-br-study]"); await p.locator("#gscbox .gchart").first().scrollIntoViewIfNeeded();
  const box = await p.locator("#gscbox .gchart").first().boundingBox(); await p.mouse.move(box.x + box.width / 2, box.y + 60); await p.waitForSelector(".gtip:not([hidden])"); assert.match(await p.textContent(".gtip"), /before/);
  await p.$eval("#gscbox", (e) => e.scrollIntoView()); await shot(p, "ext-gsc", { fullPage: true });
  assert.match(await p.textContent("#gscbox"), /Google's AI answers/); await p.click('[data-gam="i"]'); await p.waitForSelector('[data-gam="i"][aria-pressed="true"]');
  for (const n of ["7", "90", "365"]) { await p.click(`[data-gsn="${n}"]`); await p.waitForSelector(`[data-gsn="${n}"][aria-pressed="true"]`); }
  await p.click('[data-gsm="p"]'); await p.waitForSelector('[data-gsm="p"][aria-pressed="true"]'); await p.click('[data-gsl="pages"]'); await p.waitForFunction(() => /metal-roofs/.test(document.querySelector(".gtable")?.textContent));
  // A page that falls out of Google is an alert the next time it's read.
  dropped.on = true; await p.click("#gscread"); await p.waitForFunction(() => /Google dropped \/york/.test(document.body.textContent), null, { timeout: 20000 });
  assert.match(await p.textContent("body"), /Bright Roofs added 2 pages/);
  await p.click("#monthly"); await p.waitForSelector("#crpdf"); await p.fill("#crby", "Agency Zero"); await p.fill("#crnote", "Thanks for a good month."); await shot(p, "ext-month");
  let [dl] = await Promise.all([p.waitForEvent("download"), p.click("#crpdf")]); assert.match(dl.suggestedFilename(), /^acme-roofing-example-report-\d{4}-\d\d\.pdf$/);
  console.log("extension report:", checkPdf(fs.readFileSync(await dl.path()), "ext-report"), "pages");
  [dl] = await Promise.all([p.waitForEvent("download"), p.click("#crhtml")]); const html = fs.readFileSync(await dl.path(), "utf8"); fs.writeFileSync(path.join(shots, "report.html"), html);
  assert.match(html, /Prepared by Agency Zero/); assert.match(html, /changed its homepage title/); assert.match(html, /Now first in Red Lion/); assert.doesNotMatch(html, /NaN|undefined|>null|Claude/);
  const w = await ctx.newPage(); await w.setViewportSize({ width: 900, height: 1200 }); await w.setContent(html); await shot(w, "report", { fullPage: true }); await w.close();
  const dark = await ctx.newPage(); await dark.emulateMedia({ colorScheme: "dark" }); await dark.setViewportSize({ width: 420, height: 900 }); await dark.goto(p.url()); await dark.click('#mode [data-mode="track"]'); await dark.waitForSelector(".mv");
  await dark.evaluate((o) => document.querySelector(`[data-open="${o}"], [data-site="${o}"], [data-detail="${o}"]`).click(), O); await dark.waitForSelector("#gscbox .gchart"); await dark.$eval("#gscbox", (e) => e.scrollIntoView()); await shot(dark, "ext-dark"); await dark.close();
  assert.doesNotMatch(await p.evaluate(() => document.body.innerText), /Claude/);
} finally { await ctx.close(); }

// ---- the phone app
execFileSync(process.execPath, [path.join(repo, "mobile", "build.mjs")]);
const www = path.join(repo, "mobile", "www"), types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const srv = http.createServer((q, r) => { const f = path.join(www, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html")); if (!f.startsWith(www) || !fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }).end(fs.readFileSync(f)); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const br = await chromium.launch({ channel: "chromium" });
try {
  const base = `http://127.0.0.1:${srv.address().port}/`, pc = await br.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true });
  await pc.route((u) => !u.href.startsWith(base), (r) => (/googleapis\.com/.test(r.request().url()) ? google(r) : r.abort()));
  const p = await pc.newPage(); p.on("pageerror", (e) => errors.push("phone: " + e.message));
  await p.goto(base); await p.waitForTimeout(2500);
  await p.evaluate(async (s) => {
    const q = indexedDB.open("sgm", 1); await new Promise((r) => (q.onsuccess = r)); const t = q.result.transaction("kv", "readwrite"), st = t.objectStore("kv");
    st.put(s.sites, "sites"); for (const [k, v] of Object.entries(s)) if (k !== "sites") st.put(v, "d:" + k); await new Promise((r) => (t.oncomplete = r)); localStorage.setItem("sgm.weekly", "off");
  }, seed);
  await p.reload(); await p.waitForTimeout(2500);
  const tab = (t) => p.evaluate((x) => document.querySelector(`#mode [data-tab="${x}"]`).click(), t);
  await tab("account"); await p.waitForSelector("#gscfile", { state: "attached" }); await p.setInputFiles("#gscfile", keyFile);
  await p.waitForFunction(() => document.querySelector(".gsites .s-fail, .gsites .s-pass") && !document.querySelector("#gscnow[disabled]"), null, { timeout: 20000 }); await p.$eval("#gscsetup", (e) => e.scrollIntoView()); await shot(p, "app-connect");
  await tab("sites"); await p.waitForSelector(".mv"); await shot(p, "app-home");
  await p.evaluate((o) => document.querySelector(`[data-open="${o}"]`).click(), O); await p.click('[data-stab="google"]'); await p.waitForSelector(".gchart");
  await p.click('[data-gsm="i"]'); await p.waitForSelector('[data-gsm="i"][aria-pressed="true"]'); await p.locator(".gchart").first().tap(); await p.waitForTimeout(3500); await p.evaluate(() => scrollTo(0, document.querySelector(".segs").getBoundingClientRect().top + scrollY - 110)); await p.locator(".gchart").first().tap(); await p.waitForSelector(".gtip:not([hidden])"); await shot(p, "app-google");
  await p.click('[data-gam="ctr"]'); await p.waitForSelector('[data-gam="ctr"][aria-pressed="true"]'); await p.evaluate(() => { const h = [...document.querySelectorAll("h2")].find((x) => /AI answers/.test(x.textContent)); scrollTo(0, h.getBoundingClientRect().top + scrollY - 110); }); await p.waitForTimeout(300);
  await p.locator(".gchart").nth(1).tap(); await p.waitForFunction(() => /%/.test(document.querySelectorAll(".gtip")[1]?.textContent)); await shot(p, "app-google-ai");
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "nothing sticks out sideways");
  await p.click('[data-stab="overview"]'); await p.click("#monthly"); await p.waitForSelector("#crpdf"); await p.waitForTimeout(500); await shot(p, "app-month");
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#crpdf")]); console.log("phone report:", checkPdf(fs.readFileSync(await dl.path()), "app-report"), "pages");
  await p.evaluate(() => document.getElementById("crno").click()); assert.doesNotMatch(await p.evaluate(() => document.body.innerText), /Claude/);
  await tab("account"); await p.waitForSelector("#gscoff"); await p.click("#gscoff"); await p.waitForSelector("#gscfile", { state: "attached" });
  assert.equal(await p.evaluate(async () => { const q = indexedDB.open("sgm", 1); await new Promise((r) => (q.onsuccess = r)); const g = q.result.transaction("kv").objectStore("kv").get("gscKey"); await new Promise((r) => (g.onsuccess = r)); return g.result ?? null; }), null, "the key is gone after Disconnect");
} finally { await br.close(); srv.close(); }
assert.deepEqual(errors, []);
if (!process.env.SHOTS) fs.rmSync(tmp, { recursive: true, force: true });
console.log("Search Console E2E OK");
