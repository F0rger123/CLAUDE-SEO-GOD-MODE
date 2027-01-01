// The phone's Prospect tab in the real app, with a stand-in for Google Maps and made-up businesses (.example).
// Run: node extension/tests/prospects.e2e.mjs (PLAYWRIGHT=<path> if elsewhere; SHOTS=<folder> keeps pictures).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(path.join(process.env.PLAYWRIGHT, "index.mjs")).href : "playwright");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sgm-p-")), shots = process.env.SHOTS || tmp;
execFileSync(process.execPath, [path.join(repo, "mobile", "build.mjs")]);
const www = path.join(repo, "mobile", "www"), types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const srv = http.createServer((req, res) => { const f = path.join(www, decodeURIComponent(req.url.split("?")[0]).replace(/\/$/, "/index.html"));
  if (!f.startsWith(www) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); res.end(fs.readFileSync(f)); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const errors = [], browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: process.env.DARK ? "dark" : "light", deviceScaleFactor: 2 }), page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(String(e.stack || e)));
// Their websites: an old one with an email and little else. Anything else on the internet is refused.
const words = "We repair and replace roofs for homes around York with care and a fair price every single time. ".repeat(6);
await ctx.route((u) => u.hostname !== "127.0.0.1", (r) => { const u = new URL(r.request().url());
  if (!/^(ridgeline|oldroof)\.example$/.test(u.hostname)) return r.abort();
  const ok = u.pathname === "/" || u.pathname === "/contact";
  return r.fulfill({ status: ok ? 200 : 404, headers: { "access-control-allow-origin": "*", "content-type": "text/html" }, body: ok ? `<html><head><title>Home</title></head><body><h1>Welcome</h1><p>${words}</p><a href="/contact">Contact</a><p>Write to office@${u.hostname}</p><footer>© 2017</footer></body></html>` : "" }); });
await page.addInitScript(() => { window.sgmTestNoAutoSetup = true; window.asked = [];
  const list = (q) => /^Painter/.test(q) ? [{ name: "Brush & Ladder", category: "Painter", rating: 4.9, reviews: 41, position: 1, phone: "(717) 555-0140" }]
    : [{ name: "Summit Roof Pros", category: "Roofing contractor", rating: 4.9, reviews: 212, website: "https://summit-roof.example/", position: 1 }, { name: "Ridgeline Roofing", category: "Roofing contractor", rating: 4.8, reviews: 46, website: "https://ridgeline.example/", phone: "(717) 555-0110", position: 5 },
      { name: "Hartley & Sons Roofing", category: "Roofing contractor", rating: 4.7, reviews: 28, phone: "(717) 555-0120", position: 11 }, { name: "Old Town Roofs", category: "Roofer", rating: 4.1, reviews: 6, website: "https://www.facebook.com/oldtown", phone: "(717) 555-0130", position: 14 }];
  window.sgmTestBrowse = async (kind, qs) => qs.map((q) => { window.asked.push(q); const all = [...list("Roofer"), ...list("Painter")], one = all.find((p) => q.startsWith(p.name)); return { q, value: one ? { kind: "maps", business: { ...one, website: one.website || null } } : { kind: "maps", query: q, places: list(q) } }; }); });
const shot = async (n) => { await page.waitForTimeout(700); await page.evaluate(() => document.getElementById("toast").classList.remove("on")); await page.waitForTimeout(250); await page.screenshot({ path: path.join(shots, n + ".png") }); };
const text = (s = "#view") => page.$eval(s, (e) => e.innerText), until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 90000 });
const wide = async (where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "fits the screen: " + where);

await page.goto(`http://127.0.0.1:${srv.address().port}/`); await page.waitForSelector("#pasteurl", { timeout: 20000 }); await page.waitForTimeout(2500);
assert.equal(await page.$("#leadcard"), null, "nothing on the home screen before there are prospects");
await page.click('#mode [data-tab="prospect"]'); await page.waitForSelector("#pform");

// You: name, services, trades and area, once.
await page.click('[data-ltab="you"]'); await page.fill("#lname", "Sam Rivers"); await page.fill("#lbusiness", "Rivers Studio"); await page.fill("#lphone", "(555) 010-0100");
await page.click('.lpick span:text-is("Roofer")'); await page.click('.lpick span:text-is("Painter")'); await page.fill("#lhome", "York PA"); await page.fill("#lskip", "Nobody Inc");
await wide("You"); await shot("prospect-you"); await page.click("#lme .primary"); await page.waitForSelector("#lauto");
assert.match(await text(), /2 trades in \d+ towns/); await shot("prospect-find");

// One search: the strong one is left out, the rest are kept with what to offer.
await page.fill("#ptrade", "Roofer"); await page.fill("#ptown", "York, PA"); await page.click("#pform .primary"); await page.waitForSelector(".prow.lead", { timeout: 90000 });
let v = await text(); assert.match(v, /to contact today/); assert.match(v, /Ridgeline Roofing/); assert.match(v, /Hartley & Sons/); assert.match(v, /No website on Google/); assert.match(v, /Only a Facebook page/);
await wide("Today"); await shot("prospect-today");
const saved = () => page.evaluate(() => new Promise((ok, no) => { const r = indexedDB.databases().then((ds) => { const q = indexedDB.open(ds[0].name); q.onsuccess = () => { const g = q.result.transaction("kv").objectStore("kv").get("d:leads:all"); g.onsuccess = () => ok(g.result.list); g.onerror = no; }; }); }));
let list = await saved(); const ridge = list.find((l) => l.name === "Ridgeline Roofing");
assert.ok(ridge.scores.overall < 80, "its website was rated"); assert.deepEqual(ridge.site.emails, ["office@ridgeline.example"]); assert.equal(ridge.site.year, 2017); assert.equal(ridge.site.form, false);

// A message: drafted from facts, changed by kind, and "I sent it" sets the follow-up.
const openRow = (name, sel) => page.click(`.prow.lead:has-text("${name}") ${sel}`);
await openRow("Hartley", ".primary"); await page.waitForSelector("#lbody"); let body = await page.inputValue("#lbody");
assert.match(body, /Sam Rivers with Rivers Studio/); assert.match(body, /doesn't link to a website/); await wide("Message"); await shot("prospect-message");
await page.click('[data-kind="email"]'); assert.match(await page.inputValue("#lsub"), /Hartley/); assert.match(await text("#sheet"), /No email was found/);
await page.click('[data-kind="text"]'); await page.click("#lsent"); await until(() => document.getElementById("sheet").hidden);
assert.match(await text(), /1 of 5 new today/); assert.ok(!/Hartley/.test(await text()), "contacted: gone from today");
await page.click('[data-ltab="people"]'); await openRow("Hartley", ".lopen"); await page.waitForSelector("#lstage"); assert.equal(await page.inputValue("#lstage"), "contacted"); assert.ok(await page.inputValue("#lnext"));
await page.fill("#lnote", "Call after five"); await page.selectOption("#lstage", "talking"); await until(() => /Talking/.test(document.querySelector("#view").innerText)); await shot("prospect-person"); await wide("Details");
list = await saved(); assert.equal(list.find((l) => /Hartley/.test(l.name)).note, "Call after five", "a note typed just before is kept"); await page.click("#lclose"); await until(() => document.getElementById("sheet").hidden);

// The same search again adds no one twice and keeps the stage.
await page.click('[data-ltab="find"]'); await page.fill("#ptrade", "Roofer"); await page.fill("#ptown", "York, PA"); await page.click("#pform .primary"); await until(() => /No new prospects/.test(document.getElementById("toast").textContent));
const again = await saved(); assert.equal(again.length, list.length); assert.equal(again.find((l) => /Hartley/.test(l.name)).stage, "talking");
// By itself: the next trades and towns, without repeating the one just done.
await page.evaluate(() => { window.asked = []; }); await page.click("#lmore"); await until(() => window.asked.filter((q) => / in /.test(q)).length === 3 && !document.getElementById("pprog") && !document.querySelector("#lmore")?.disabled);
const asked = (await page.evaluate(() => window.asked)).filter((q) => / in /.test(q)); assert.equal(asked.length, 3); assert.ok(!asked.includes("Roofer in York, PA"), asked.join()); assert.ok(asked.includes("Painter in York, PA"));
// Don't suggest again: gone, and stays gone.
await page.click('[data-ltab="people"]'); await openRow("Old Town", ".lopen"); await page.click("#lskip"); await until(() => !/Old Town/.test(document.getElementById("view").innerText)); assert.ok(!(await saved()).some((l) => /Old Town/.test(l.name)));
// Search box keeps its place while typing; export gives Outreach's columns.
await page.click("#lq"); await page.keyboard.type("ridge"); assert.equal(await page.inputValue("#lq"), "ridge"); assert.equal(await page.$$eval(".prow.lead", (e) => e.length), 1);
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#lcsv")]); assert.match(fs.readFileSync(await dl.path(), "utf8"), /^\ufeffname,business,email,phone,channel/); await shot("prospect-people");
// The report picture and the home screen card.
await openRow("Ridgeline", ".lopen"); await page.click("#lreport"); await page.click('[data-rk="before"]'); await page.waitForSelector("img.rprev"); await page.click("#rclose"); await until(() => document.getElementById("sheet").hidden);
await page.click('#mode [data-tab="sites"]'); await page.click("#leadcard"); await until(() => /to contact today/.test(document.getElementById("view").innerText));
assert.ok(!/claude/i.test(await page.evaluate(() => document.body.innerText)), "no chat named in the app");
// It all survives closing the app.
await page.reload(); await page.waitForSelector("#leadcard", { timeout: 20000 });
assert.deepEqual(errors, []); await browser.close(); srv.close(); console.log("PROSPECTS E2E OK");
