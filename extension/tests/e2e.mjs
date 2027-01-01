// End-to-end test: loads the real extension in Chromium and scans a GOOD and a BAD local fixture site through the
// side panel UI, in both views (whole site and this page), then the Compete view on a stand-in Google results page and
// Maps-style business panel (served locally; the real Google is never contacted), the Track view and the update check. It also checks that the whole-site rating matches the
// skill's own `python scripts/rate_site.py` score for score and check for check, then fixes the bad site and checks
// the before/after proof.
//
//   npm i playwright && npx playwright install chromium
//   node extension/tests/e2e.mjs            (PLAYWRIGHT=<path to playwright>, PYTHON=<python> if they're elsewhere)
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fakeSync } from "./fakesync.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const extSrc = path.resolve(here, "..");
const repo = path.resolve(extSrc, "..");
const pwPath = process.env.PLAYWRIGHT;
const python = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const { chromium } = await import(pwPath ? pathToFileURL(path.join(pwPath, "index.mjs")).href : "playwright");

// ---- fixture sites
const words = "We repair and replace residential roofs across York County with licensed crews, written estimates and photo reports after every job. ".repeat(6);
const sub = (base, p, title, h1) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="Roof repair and replacement in York, PA. Free inspections, written estimates and a ten-year workmanship warranty.">
<link rel="canonical" href="${base}${p}"><meta property="og:title" content="${title}"><meta property="og:description" content="Roofing in York, PA">
<meta property="og:image" content="${base}/og.webp"><script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Service", name: h1 })}</script></head>
<body><nav><a href="/">Home</a> <a href="/services/">Services</a> <a href="/about/">About</a> <a href="/contact/">Contact</a></nav><main><h1>${h1}</h1>
<p>Summit Ridge Roofing is a roofing contractor in York, PA that repairs and replaces residential roofs for homeowners across York County, with free inspections and written estimates.</p>
<h2>What does a roof inspection include?</h2><p>${words}</p><h2>How long does a replacement take?</h2><p>${words}</p>
<img src="/roof.webp" alt="New roof" width="800" height="600"><a href="tel:+17175550142">Call</a> <a href="https://www.energystar.gov/">Source</a></main></body></html>`;
const good = (base) => ({
  "/robots.txt": `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`,
  "/sitemap.xml": `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${["/", "/services/", "/about/", "/contact/"].map((p) => `<url><loc>${base}${p}</loc></url>`).join("")}</urlset>`,
  "/": `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Summit Ridge Roofing: Roof Repair &amp; Replacement, York PA</title>
<meta name="description" content="Roof repair and replacement in York, PA. Free inspections, written estimates and a ten-year workmanship warranty from a licensed local crew.">
<link rel="canonical" href="${base}/"><meta property="og:title" content="Summit Ridge Roofing"><meta property="og:description" content="Roofing in York, PA">
<meta property="og:image" content="${base}/og.webp"><meta name="author" content="Sam Ridge">
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "RoofingContractor", name: "Summit Ridge Roofing",
  url: `${base}/`, logo: `${base}/logo.png`, description: "Roofing contractor in York, PA.", telephone: "+1-717-555-0142", areaServed: ["York, PA"], sameAs: ["https://www.facebook.com/x", "https://www.linkedin.com/company/x", "https://maps.apple.com/?q=x"] })}</script>
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "How much does a roof replacement cost?", acceptedAnswer: { "@type": "Answer", text: "It depends." } }] })}</script>
</head><body><main><h1>Summit Ridge Roofing</h1>
<p>Summit Ridge Roofing is a roofing contractor in York, PA that repairs and replaces residential roofs for homeowners across York County, with free inspections, written estimates and a ten-year workmanship warranty.</p>
<nav><a href="/about/">About us</a> <a href="/contact/">Contact</a> <a href="/services/">Roof services</a></nav>
<p>Updated <time datetime="${new Date().toISOString().slice(0, 10)}">recently</time>. Over 15 years in business and 1,200 roofs replaced; read our 300 reviews.</p>
<h2>How much does a roof replacement cost?</h2><p>${words}</p><ul><li>Inspection</li><li>Written estimate</li><li>Installation</li></ul><h2>What areas do you serve?</h2><p>${words}</p>
<img src="/roof.webp" alt="New roof" width="800" height="600"><a href="tel:+17175550142">Call</a> <a href="https://www.energystar.gov/">Source</a></main></body></html>`,
  "/services/": sub(base, "/services/", "Roof Replacement and Repair Services in York, PA", "Roof services"),
  "/about/": sub(base, "/about/", "About Summit Ridge Roofing, Licensed York Roofers", "About Summit Ridge Roofing"),
  "/contact/": sub(base, "/contact/", "Contact Summit Ridge Roofing for a Free Inspection", "Contact us"),
});
const bad = {
  "/robots.txt": "User-agent: *\nContent-Signal: search=yes, ai-input=no\nAllow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /\n",
  "/": `<html><head><script src="/a.js"></script><script src="/b.js"></script><script src="/c.js"></script><script src="/d.js"></script></head>
<body><h3>Welcome</h3><h1>Hi</h1><h1>Again</h1><img src="/x.png"><p>Small page.</p><a href="/missing/">old page</a></body></html>`,
};
// The bad site's firewall also refuses OAI-SearchBot, so the user-agent probe has something to find.
const panelErrors = [];
function serve(pagesFor, { blockUA = () => false } = {}) {
  const srv = http.createServer((req, res) => {
    const pages = pagesFor(`http://127.0.0.1:${srv.address().port}`);
    const p = req.url.split("?")[0];
    if (blockUA() && /OAI-SearchBot/.test(req.headers["user-agent"] || "")) { res.writeHead(403, { "content-type": "text/html" }); return res.end("Forbidden"); }
    if (pages[p] == null) { res.writeHead(404, { "content-type": "text/html" }); return res.end("<h1>Not found</h1>"); }
    res.writeHead(200, { "content-type": p.endsWith(".txt") ? "text/plain" : p.endsWith(".xml") ? "application/xml" : "text/html", server: "cloudflare", "cf-ray": "8a1-IAD", "x-powered-by": "PHP/8.2" });
    res.end(pages[p]);
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, base: `http://127.0.0.1:${srv.address().port}` })));
}

// ---- load the extension with host access pre-granted (test build only; the shipped manifest asks per site)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sgm-ext-"));
fs.cpSync(extSrc, path.join(tmp, "ext"), { recursive: true, filter: (s) => !s.includes(`${path.sep}tests`) });
const mf = JSON.parse(fs.readFileSync(path.join(tmp, "ext", "manifest.json"), "utf8"));
mf.host_permissions = ["https://*/*", "http://*/*"];
fs.writeFileSync(path.join(tmp, "ext", "manifest.json"), JSON.stringify(mf));
const ctx = await chromium.launchPersistentContext(path.join(tmp, "profile"), {
  channel: "chromium", headless: true,
  args: [`--disable-extensions-except=${path.join(tmp, "ext")}`, `--load-extension=${path.join(tmp, "ext")}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent("serviceworker");
const extId = new URL(sw.url()).host;

async function scanVia(url, mode) {
  const site = await ctx.newPage();
  await site.goto(url, { waitUntil: "load" });
  await site.waitForTimeout(300);
  const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u).id, url);
  const panel = await ctx.newPage();
  panel.on("pageerror", (e) => { console.log("panel error:", e.stack || e.message); panelErrors.push(e.message); });
  await panel.setViewportSize({ width: 420, height: 860 });
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tabId=${tabId}`);
  await panel.waitForTimeout(300);
  await panel.click(mode === "page" ? '#scope [data-scope="page"]' : '#mode [data-mode="site"]');
  await panel.waitForTimeout(200);
  await panel.click("#scan");
  // The Scan button fills with white as the scan goes.
  if (mode !== "page") await panel.waitForFunction(() => document.body.classList.contains("scanning") && parseFloat(document.getElementById("scan").style.getPropertyValue("--p")) > 0, null, { timeout: 10000 });
  await panel.waitForSelector(".dial .n", { timeout: 60000 }).catch(async (e) => { console.log("notice:", await panel.$eval("#notice", (n) => n.textContent)); throw e; });
  await panel.waitForFunction(() => !document.querySelector("#say.typing") && document.querySelector("#say")?.textContent, null, { timeout: 15000 });
  const nums = [await panel.$eval(".dial .n", (e) => +e.dataset.n), ...(await panel.$$eval(".bar .num", (els) => els.map((e) => +e.dataset.n)))];
  return { panel, site, scores: { overall: nums[0], seo: nums[1], aeo: nums[2], geo: nums[3] }, summary: await panel.$eval("#say", (e) => e.textContent) };
}
const noClaude = async (panel, where) => {
  const text = await panel.evaluate(() => document.body.innerText);
  assert.doesNotMatch(text.replace(/Claude-SearchBot/g, ""), /Claude/, `no "Claude" wording in the ${where}`);
};

let state = "bad";
const { srv: s1, base: goodBase } = await serve((b) => good(b));
const { srv: s2, base: badBase } = await serve((b) => (state === "bad" ? bad : good(b)), { blockUA: () => state === "bad" });

// ================================================================ parity with the skill (rate_site.py)
const helper = await ctx.newPage();
await helper.goto(`chrome-extension://${extId}/sidepanel.html`);
for (const [label, base] of [["good", goodBase], ["bad", badBase]]) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "sgm-rate-"));
  // Async on purpose: the fixture servers run in this process and must keep answering while Python crawls them.
  await promisify(execFile)(python, [path.join(repo, "scripts", "rate_site.py"), base + "/", "--delay", "0", "--out", out]);
  const py = JSON.parse(fs.readFileSync(path.join(out, "rating.json"), "utf8"));
  const js = await helper.evaluate(async (u) => (await import("./lib/siterate.js")).rateSite(u), base + "/");
  const diffs = [];
  for (const k of ["overall", "seo", "aeo", "geo", "potential_after_top5"]) if (py.scores[k] !== js.scores[k]) diffs.push(`score ${k}: python ${py.scores[k]} vs extension ${js.scores[k]}`);
  assert.equal(js.checks.length, py.checks.length, `${label}: same number of checks`);
  for (const pc of py.checks) {
    const jc = js.checks.find((c) => c.name === pc.check);
    if (!jc) { diffs.push(`missing check: ${pc.check}`); continue; }
    const same = pc.ratio == null ? jc.ratio == null : jc.ratio != null && Math.abs(jc.ratio - pc.ratio) < 1e-6;
    if (!same) diffs.push(`${pc.check}: python ${pc.ratio} (${pc.detail}) vs extension ${jc.ratio} (${jc.detail})`);
    if (pc.check.startsWith("No CDN/WAF") && js.checks.find((c) => c.id === "site-waf").ratio == null) diffs.push("WAF probe could not set the user-agent");
  }
  assert.deepEqual(js.priority.slice(0, 5), py.top_fixes.slice(0, 5).map((t) => js.checks.find((c) => c.name === t.check).id), `${label}: same top fixes`);
  console.log(`parity ${label}:`, js.scores, diffs.length ? diffs : "identical");
  assert.equal(diffs.length, 0, `${label}: extension matches rate_site.py`);
}
await helper.close();

// ================================================================ whole-site view (the default)
const gs = await scanVia(goodBase + "/", "site");
const bs = await scanVia(badBase + "/", "site");
console.log("site good", gs.scores, "bad", bs.scores);
console.log("summary (bad):", bs.summary);
for (const k of ["overall", "seo", "aeo", "geo"]) assert.ok(gs.scores[k] > bs.scores[k] + 15, `site: good beats bad on ${k}`);
assert.match(bs.summary, /^This site /); assert.match(bs.summary, /Biggest wins: /); assert.match(bs.summary, /You should set up: .*allow AI answers to use your pages/);
assert.match(bs.summary, /fix prompt/); assert.match(gs.summary, /This site (looks great|looks good)/);
// The score map shows with the scan; a site that states no address says how to get on it.
await bs.panel.waitForFunction(() => !/Placing it/.test(document.getElementById("smbox")?.textContent || "Placing it"), null, { timeout: 20000 });
assert.match(await bs.panel.$eval("#smbox", (e) => e.textContent), /isn't on the map: it doesn't state its address/);
assert.ok(await bs.panel.$("#bizprompt") && await bs.panel.$("#planarea"), "complete business prompt and area planner");
assert.ok(await bs.panel.$("#webprompt") && await bs.panel.$("#townsprompt"), "website and area prompts");
await bs.panel.fill("#besttown", "York, PA"); await bs.panel.click("#bestgo"); await bs.panel.waitForSelector(".bestrow");
assert.match(await bs.panel.$eval("#bestbox", (e) => e.textContent), /Parkton, MD 21120.*typical home \$581k/s);
// Speed is measured from the homepage itself: no outside service.
assert.ok(!(await bs.panel.$$eval("#tab-issues .issue .name", (els) => els.map((e) => e.textContent))).some((n) => /PageSpeed/.test(n)), "no PageSpeed check");
assert.equal(await bs.panel.$eval('#tabs [data-tab="prompt"]', (e) => e.textContent), "Fix prompt");
await noClaude(bs.panel, "site view");
await bs.panel.click('#tabs button[data-tab="issues"]');
const siteIssues = await bs.panel.$$eval("#tab-issues .issue .name", (els) => els.map((e) => e.textContent));
for (const want of ["Titles descriptive and unique", "AI search crawlers allowed in robots.txt", "No CDN/WAF blocking of AI crawler user-agents", "Pages return 200"]) assert.ok(siteIssues.includes(want), `site lists "${want}"`);
await bs.panel.click('#tab-issues .issue[data-id="site-200"] summary');
assert.match(await bs.panel.$eval('#tab-issues .issue[data-id="site-200"] .pages', (e) => e.textContent), /\/missing\//);
await bs.panel.click('#tab-issues .issue[data-id="site-200"] [data-copy]');
await bs.panel.click('#tabs button[data-tab="prompt"]');
const sitePrompt = await bs.panel.$eval("#tab-prompt pre", (e) => e.textContent);
assert.match(sitePrompt, /whole site/); assert.match(sitePrompt, /Affected pages/); assert.match(sitePrompt, /User-agent: OAI-SearchBot\nAllow: \//);
assert.doesNotMatch(sitePrompt.replace(/Claude-SearchBot/g, ""), /Claude/);
await bs.panel.click('#tabs button[data-tab="overview"]');
await bs.panel.evaluate(() => window.scrollTo(0, 0));
await bs.panel.waitForTimeout(1900);
await bs.panel.screenshot({ path: path.join(repo, "assets", "extension-overview.png") });

// ================================================================ this-page view
const g = await scanVia(goodBase + "/", "page");
const b = await scanVia(badBase + "/", "page");
console.log("page good", g.scores, "bad", b.scores);
const gFails = await g.panel.$$eval("#tab-issues .issue", (els) => els.map((e) => e.querySelector(".name").textContent + " | " + e.querySelector(".sub").textContent));
console.log("good page fails:", gFails);
for (const k of ["overall", "seo", "aeo", "geo"]) assert.ok(g.scores[k] > b.scores[k] + 15, `page: good beats bad on ${k}`);
assert.ok(g.scores.geo >= 85, "good GEO >= 85");
assert.match(b.summary, /^This page /);
await noClaude(b.panel, "page view");

await b.panel.click('#tabs button[data-tab="issues"]');
const fixNames = await b.panel.$$eval("#tab-issues .issue .name", (els) => els.map((e) => e.textContent));
for (const want of ["Descriptive title", "AI search crawlers allowed", "Business/organization schema", "Says what it is ('X is…')", "Canonical tag present", "Lists or tables", "Links to About and Contact"]) assert.ok(fixNames.includes(want), `bad lists "${want}"`);
const prompt = await b.panel.$eval("#tab-prompt pre", (e) => e.textContent);
for (const t of ["serp", "outline", "schema", "crawlers", "links", "images", "facts", "quick"]) {
  await b.panel.click('#tabs button[data-tab="tools"]'); await b.panel.click(`[data-tool="${t}"]`);
  assert.ok(await b.panel.$(".tool"), `tool ${t} renders`);
}
await g.panel.bringToFront(); await g.panel.click('#tabs button[data-tab="tools"]'); await g.panel.click('[data-tool="serp"]');
await g.panel.waitForTimeout(600);
await g.panel.evaluate(() => document.querySelector("#tab-tools").scrollIntoView());
await g.panel.screenshot({ path: path.join(repo, "assets", "extension-tools.png") });
await b.panel.bringToFront();
await b.panel.click('[data-tool="crawlers"]');
assert.match(await b.panel.$eval(".tool", (e) => e.textContent), /OAI-SearchBot\s*search\s*blocked/);
assert.match(prompt, /\[CONFIRM/); assert.match(prompt, /AI search crawlers allowed/); assert.match(prompt, /Cloudflare/);

await b.panel.click('#tabs button[data-tab="prompt"]');
await b.panel.evaluate(() => document.querySelector("#tabs").scrollIntoView());
await b.panel.waitForTimeout(500);
await b.panel.screenshot({ path: path.join(repo, "assets", "extension-prompt.png") });
await b.panel.click('#tabs button[data-tab="issues"]');
await b.panel.click("#tab-issues .issue summary");
await b.panel.waitForTimeout(600);
await b.panel.screenshot({ path: path.join(repo, "assets", "extension-fix.png") });

// ================================================================ Compete: stand-in Google pages (routed locally)
const rival = goodBase.replace("127.0.0.1", "localhost");
const serpHtml = `<!doctype html><html><head><title>roof repair york pa - Google Search</title></head><body>
<div id="tads"><div data-text-ad="1"><a href="https://ads.example.com/"><h3>Sponsored roofer</h3></a></div></div>
<div id="search"><div id="rso">
 <div class="g" data-hveid="1"><a href="https://www.yelp.com/search?find_desc=roofers"><h3>Top 10 Roofers in York, PA - Yelp</h3></a><div class="VwiC3b">Directory</div></div>
 <div class="g" data-hveid="2"><a href="${rival}/"><h3>Summit Ridge Roofing: Roof Repair &amp; Replacement, York PA</h3></a><div class="VwiC3b">Roof repair in York.</div></div>
 <div class="g" data-hveid="3"><a href="${rival}/services/"><h3>Roof Replacement and Repair Services in York, PA</h3></a></div>
 <div class="g" data-hveid="4"><a href="${badBase}/"><h3>Hi</h3></a></div>
 <div jsname="x"><div class="related-question-pair" data-q="How much does roof repair cost in York PA?"></div><div class="related-question-pair" data-q="How long does a roof repair take?"></div></div>
</div>
<div class="VkpGBb"><div role="heading">Summit Ridge Roofing</div><span role="img" aria-label="Rated 4.9 out of 5,"></span> (212) · Roofing contractor</div>
<div class="VkpGBb"><div role="heading">Keystone Roofers</div><span role="img" aria-label="Rated 4.6 out of 5,"></span> (87) · Roofing contractor</div>
</div>
<div id="rhs"><h1 style="display:none">Thanks for sharing!</h1><div id="lu_map" data-local-attribute="d3bn"></div><div data-attrid="title">Hi Roofing</div><div data-attrid="subtitle">Roofing contractor</div>
 <span role="img" aria-label="Rated 3.9 out of 5"></span><span>14 Google reviews</span>
 <div data-attrid="kc:/location/location:address">Address: 1 Main St, York, PA</div><div data-attrid="kc:/collection/knowledge_panels/has_phone:phone">Phone: (717) 555-0100</div>
 <a href="${badBase}/">Website</a><a href="#">Claim this business</a></div>
<div id="botstuff"><a href="/search?q=roof+repair+cost">roof repair cost</a><a href="/search?q=emergency+roof+repair">emergency roof repair</a></div>
</body></html>`;
await ctx.route("https://www.google.com/search*", (route) => route.fulfill({ status: 200, contentType: "text/html", body: route.request().url().includes("nobox") ? serpHtml.replace(/<div class="VkpGBb">.*\n/g, "") : serpHtml }));
// One business's panel beside the results has a map too: that's no map box (an empty list, not "couldn't be read"), and
// its name is its title, not one of its hidden messages.
{
  const g = await ctx.newPage(), src = fs.readFileSync(path.join(here, "..", "lib", "google.js"), "utf8").replace(/^export /gm, "");
  const readAt = async (u) => { await g.goto(u); return g.evaluate(`(() => { ${src}\nreturn readGoogle(); })()`); };
  const none = await readAt("https://www.google.com/search?q=nobox"), box = await readAt("https://www.google.com/search?q=roofers");
  assert.deepEqual(none.local, []); assert.equal(none.business.name, "Hi Roofing"); assert.equal(none.organic.length, 4);
  assert.equal(box.local.length, 2);
  await g.close();
}
// Address lookups and map tiles, as OpenStreetMap would answer (the business audit's map).
await ctx.route("https://nominatim.openstreetmap.org/**", (r) => r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
  body: JSON.stringify([{ lat: "39.96", lon: "-76.73", display_name: "York, Pennsylvania" }]) }));
await ctx.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") }));
await ctx.route("https://suggestqueries.google.com/**", (route) => { const q = new URL(route.request().url()).searchParams.get("q");
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([q, q.startsWith("how much") ? ["how much does roof repair york pa cost", "how much does roof repair cost per square"] : [q + " near me", "is " + q + " covered by insurance"]]) }); });
await ctx.route("https://api.github.com/repos/**", (route) => route.fulfill({ status: 200, contentType: "application/json",
  body: JSON.stringify([{ tag_name: "extension-v9.9.0", draft: false, prerelease: false, body: "Test release", html_url: "https://example.com" }]) }));

const cp = bs.panel;
await cp.bringToFront();
await cp.evaluate(() => chrome.storage.local.remove("updateCheck"));
// Track the bad site first, so Compete knows "your website" and records its position.
await cp.click('#mode [data-mode="track"]');
// "Track new site" walks through it one step at a time.
await cp.click("#tracknew");
await cp.fill("#wz-url", badBase);
await cp.click("#wz-next");
await cp.waitForFunction(() => /Step 2 of/.test(document.querySelector(".stepno")?.textContent || ""));
await cp.click('[data-role="mine"]');
await cp.screenshot({ path: path.join(repo, "assets", "extension-tracknew.png") });
await cp.click("#wz-next");
await cp.waitForSelector("#wz-kw");
assert.match(await cp.$eval(".stepno", (e) => e.textContent), /Step 3 of 3/);
await cp.fill("#wz-kw", "hi roofing york");
await cp.click("#wz-next");
await cp.waitForSelector(".tcard");
// Adding a site scans it straight away (no Rescan click needed).
await cp.waitForFunction(() => /\d/.test(document.querySelector(".tcard .tscore")?.textContent || ""), null, { timeout: 60000 });
// Quick add in the header: pick "A competitor", the site in the tab is filled in, then it asks whose competitor it is.
await cp.click("#quickadd");
await cp.waitForSelector("#qamenu:not([hidden])");
await cp.screenshot({ path: path.join(repo, "assets", "extension-quickadd.png") });
await cp.click('[data-qa="competitor"]');
await cp.waitForSelector("#wz-url");
assert.equal(await cp.$eval("#qamenu", (e) => e.hidden), true, "menu closes");
await cp.fill("#wz-url", "rival-roofing.example");
await cp.click("#wz-next");
assert.match(await cp.$eval("#view", (e) => e.textContent), /Whose competitor is it\?/);
assert.ok(await cp.$(`[data-of="${badBase}"]`), "your business offered as the one it competes with");
await cp.click("#wz-cancel");
await cp.waitForSelector(".tcard");
// When the page side is already ahead, the wording points to reviews, Maps and links.
// The plain-English prompt: walks a non-coder through their website builder.
const plain = await cp.evaluate(async () => (await import("./lib/prompts.js")).plainPrompt({ biz: { name: "Hi Roofing", origin: "https://hi.example" },
  scan: { page: { platform: "Wix", scannedAt: "2026-11-27T10:00:00Z" }, scores: { overall: 61, seo: 60, aeo: 55, geo: 50 }, results: [], priority: [] } }));
assert.match(plain, /^\(For the owner of Hi Roofing: paste everything below/); assert.match(plain, /built with Wix/); assert.match(plain, /I'm not a programmer/); assert.doesNotMatch(plain, /Claude/);
const offPage = await cp.evaluate(async () => (await import("./lib/breakdown.js")).verdict(1, 80, [60, 62], "next"));
assert.match(offPage, /Google reviews.*Google Maps listing.*links from other websites.*nothing else on the page/);
// Settings: updates. "Check again" runs in the panel (no message to the background worker) and shows the result.
await cp.click('#mode [data-mode="google"]');
await cp.waitForSelector("#updatecard .upd");
assert.match(await cp.$eval("#updatecard", (e) => e.textContent), /9\.9\.0 is out/);
await cp.click("#upcheck");
await cp.waitForFunction(() => /Checked just now · newest release on GitHub: 9\.9\.0/.test(document.querySelector("#updatecard").textContent) && /due a rescan/.test(document.querySelector("#updatecard").textContent));
assert.equal(await cp.evaluate(() => chrome.action.getBadgeText({})), "NEW");
await cp.evaluate(() => document.getElementById("toast").classList.remove("on")); await cp.waitForTimeout(300);
await cp.screenshot({ path: path.join(repo, "assets", "extension-settings.png") });
// What does a site try to rank for? Detected from its own pages.
const detected = await cp.evaluate(async (u) => (await import("./lib/compete.js")).detectTargets(u), goodBase + "/");
console.log("detected targets:", detected.keywords.map((k) => k.keyword), detected.places);
assert.ok(detected.keywords.some((k) => /roof/.test(k.keyword) && /york pa/.test(k.keyword)), "detects a roofing + York PA keyword");
// Open the stand-in results page in the site tab and analyze it.
await bs.site.goto("https://www.google.com/search?q=roof+repair+york+pa", { waitUntil: "load" });
await cp.click('#mode [data-mode="compete"]');
await cp.waitForSelector(".serphead", { timeout: 15000 });
const head = await cp.$eval(".serphead", (e) => e.textContent);
assert.match(head, /roof repair york pa/); assert.match(head, /#4/);
assert.equal(await cp.$$eval(".serplist li.dir", (e) => e.length), 1, "Yelp marked as a directory");
assert.doesNotMatch(await cp.$eval(".serplist", (e) => e.textContent), /Sponsored/, "ads skipped");
await cp.click("#cmp");
await cp.waitForSelector("#rankout .factor, #rankout .lede", { timeout: 60000 });
const behind = await cp.$$eval("#rankout .factor b", (els) => els.map((e) => e.textContent));
console.log("why they rank: behind on", behind);
for (const want of ["Search words in the title", "Question headings answered", "Business schema (LocalBusiness/Organization)"]) assert.ok(behind.includes(want), `behind on ${want}`);
assert.match(await cp.$eval("#rankout", (e) => e.textContent), /How much does roof repair cost in York PA\?/);
const noToast = () => cp.evaluate(() => document.getElementById("toast").classList.remove("on"));
await cp.evaluate(() => window.scrollTo(0, 0)); await noToast(); await cp.waitForTimeout(400);
await cp.screenshot({ path: path.join(repo, "assets", "extension-compete.png") });
// Keyword ideas
// Each Compete tool opens by itself with a way back.
await cp.click(".crumb .back");
await cp.waitForSelector(".tiles");
const home = await cp.$eval("#view", (e) => e.textContent);
assert.match(home, /Where 127\.0\.0\.1 ranks/); assert.match(home, /roof repair york pa/); assert.match(home, /#4/);
await cp.evaluate(() => { window.scrollTo(0, 0); document.getElementById("toast").classList.remove("on"); }); await cp.waitForTimeout(300);
await cp.screenshot({ path: path.join(repo, "assets", "extension-compete-home.png") });
await cp.click('.tile[data-sub="ideas"]');
await cp.waitForSelector("#kwf");
assert.equal(await cp.$eval("#kw", (e) => e.value), "roof repair york pa");
await cp.click("#kwf button");
await cp.waitForSelector("#ideasout .ideas", { timeout: 30000 });
const ideasText = await cp.$eval("#ideasout", (e) => e.textContent);
assert.match(ideasText, /Questions people ask/); assert.match(ideasText, /how much does roof repair york pa cost/); assert.match(ideasText, /Title/);
assert.match(ideasText, /emergency roof repair/, "related searches from the results page are included");
// Business profile from the panel beside the results
await cp.click(".crumb .back");
await cp.click('.tile[data-sub="biz"]');
await cp.waitForSelector(".bizhead");
const biz = await cp.$eval("#sub", (e) => e.textContent);
assert.match(biz, /Hi Roofing/); assert.match(biz, /Claim this business/); assert.match(biz, /14 reviews vs map pack median/);
await noToast(); await cp.waitForTimeout(300);
await cp.screenshot({ path: path.join(repo, "assets", "extension-business.png") });
// Complete business audit: profile, listings, consistent details, reviews and competitors, with a Business Score.
await cp.click(".crumb .back");
await cp.click('.tile[data-sub="audit"]');
await cp.waitForSelector("#barun");
// First visit fills the details in from the website by itself; then they can be changed and added to.
await cp.waitForFunction(() => /Filled in|Nothing new|Couldn't/.test(document.getElementById("badstat")?.textContent || ""), null, { timeout: 30000 });
assert.match(await cp.$eval("#badstat", (e) => e.textContent), /Filled in from your website/);
await cp.fill("#baname", "Hi Roofing"); await cp.fill("#bacat", "roofing contractor");
await cp.fill("#ba-locations", "York PA"); await cp.click('[data-addbtn="locations"]');
await cp.fill("#ba-services", "gutter cleaning, skylights"); await cp.press("#ba-services", "Enter");
assert.match(await cp.$eval('[data-list="services"]', (e) => e.textContent), /gutter cleaning.*skylights/s);
await cp.click('[data-list="services"] [data-rm="skylights"]');
assert.doesNotMatch(await cp.$eval('[data-list="services"]', (e) => e.textContent), /skylights/);
await cp.click("#barun");
await cp.waitForSelector(".ba-head", { timeout: 420000 }).catch(async (e) => { console.log("audit run label:", await cp.evaluate(() => [document.querySelector("#view .run")?.textContent, document.body.className, document.getElementById("baname")?.value]).catch(() => "?"));
    console.log("audit notice:", await cp.$eval("#notice", (n) => n.textContent).catch(() => "?"), "| sub:", (await cp.$eval("#sub", (n) => n.textContent).catch(() => "?")).slice(0, 300)); throw e; });
// A busy computer can time out one of the stand-in Google pages, which the audit reports honestly: run it once more then.
// AUDIT_TWICE=1 always runs it again, to test that path.
if (process.env.AUDIT_TWICE || /searches couldn't be read/.test(await cp.$eval("#sub", (e) => e.textContent))) {
  // The first result stays on screen, and can be drawn again, while it runs (its button sits in the folded details):
  // wait until a newer result is saved and the page has drawn it.
  const auditTime = () => cp.evaluate(async () => Math.max(0, ...Object.values(await chrome.storage.local.get(null)).filter((v) => v?.competitors && v?.searched !== undefined).map((v) => +new Date(v.t))));
  const before = await auditTime(), until = Date.now() + 420000;
  await cp.$eval("#barun", (b) => b.click());
  while ((await auditTime()) <= before) { assert.ok(Date.now() < until, "the audit's second run finishes"); await cp.waitForTimeout(500); }
  await cp.waitForFunction(() => !document.body.classList.contains("busy"), null, { timeout: 20000 }); await cp.waitForTimeout(1000);
  await cp.waitForSelector(".ba-head", { timeout: 20000 });
}
const auditText = await cp.$eval("#sub", (e) => e.textContent);
assert.match(auditText, /Business Score/); assert.match(auditText, /Not listed on Yelp/); assert.match(auditText, /Summit Ridge Roofing/);
assert.match(auditText, /Profile is claimed by the owner/); assert.match(auditText, /Check Bing Places/);
assert.match(auditText, /Get more Google reviews/, "the plan leads with the biggest lever"); assert.match(auditText, /You have 14 reviews/);
// The audit's map shows straight away, without opening a tab.
await cp.waitForSelector("#bamap .pin.me", { timeout: 20000 });
await cp.click('[data-batab="services"]');
assert.match(await cp.$eval('[data-pane="services"]', (e) => e.textContent), /They offer, you don't/);
await cp.click('[data-batab="compare"]');
if ((await cp.$$(".cmp-card")).length < 2) console.log("audit result:", JSON.stringify(await cp.evaluate(async () => Object.values(await chrome.storage.local.get(null)).filter((v) => v?.competitors && v?.searched !== undefined)
  .map((v) => ({ searched: v.searched, unread: v.unread, competitors: v.competitors.map((c) => [c.name, c.origin]), dropped: v.dropped })))));
assert.ok((await cp.$$(".cmp-card")).length >= 2, "you and a competitor side by side");
await cp.click('[data-batab="plan"]');
await noToast(); await cp.evaluate(() => window.scrollTo(0, 0)); await cp.waitForTimeout(300);
await cp.screenshot({ path: path.join(repo, "assets", "extension-audit.png") });
// Track a ranking site as a competitor straight from the results list.
await cp.click(".crumb .back");
await cp.click('.tile[data-sub="rank"]');
await cp.waitForSelector(".addcomp");
await cp.click(`.addcomp[data-comp="${rival}"]`);
// Any result opens its own breakdown, with a way back to the list.
await cp.click(`.rowbtn[data-focus="${rival}/"]`);
await cp.waitForFunction(() => /Why it ranks here/.test(document.querySelector("#view").textContent) && /Every factor side by side/.test(document.querySelector("#view").textContent), null, { timeout: 30000 });
assert.match(await cp.$eval(".crumb", (e) => e.textContent), /Why they rank/);
await cp.evaluate(() => { window.scrollTo(0, 0); document.getElementById("toast").classList.remove("on"); }); await cp.waitForTimeout(300);
await cp.screenshot({ path: path.join(repo, "assets", "extension-breakdown.png") });
await cp.click(".crumb .back");
await cp.waitForSelector(".serplist");
// Track detail: roles, score chart, recorded keyword position, and the competitor comparison
await cp.click('#mode [data-mode="track"]');
await cp.waitForSelector(".tcard");
const sectionsText = await cp.$eval("#view", (e) => e.textContent);
assert.match(sectionsText, /Your businesses/); assert.match(sectionsText, /Competitors/); assert.match(sectionsText, /vs 127\.0\.0\.1/);
await cp.click(`[data-open="${badBase}"]`);
await cp.waitForSelector("svg.chart");
assert.match(await cp.$eval("#view", (e) => e.textContent), /You vs competitors/);
await cp.click("#rescangroup");
await cp.waitForSelector("#cmpcopy", { timeout: 90000 });
const cmpText = await cp.$eval("#view", (e) => e.textContent);
assert.match(cmpText, /Where they're ahead/); assert.match(cmpText, /localhost beats you here/);
// Mark the site as a client instead of "my business"; it stays an owned site with its competitors.
await cp.waitForFunction(() => /Cloudflare \(CDN\)/.test(document.querySelector("#techout")?.textContent || "") && /PHP\/8\.2/.test(document.querySelector("#techout").textContent), null, { timeout: 30000 })
  .catch(async (e) => { console.log("techout:", await cp.$eval("#techout", (x) => x.outerHTML).catch(() => "missing")); throw e; });
await cp.click("#editbtn");
await cp.selectOption("#editrole", "client");
await cp.click("#saverole");
// The save must reach storage (the role options are always on the page, so their text proves nothing).
const roleOf = () => cp.evaluate(async (o) => (await chrome.storage.local.get("tracked")).tracked.find((t) => t.origin === o)?.role, badBase);
for (let i = 0; i < 50 && (await roleOf()) !== "client"; i++) await cp.waitForTimeout(200);
assert.equal(await roleOf(), "client", "role saved as client");
const detail = await cp.$eval("#view", (e) => e.textContent);
assert.match(detail, /roof repair york pa/); assert.match(detail, /#4/);
const perfect = await cp.evaluate(async () => { const m = await import("./lib/summary.js");
  const base = { mode: "site", scores: { overall: 100, seo: 100, aeo: 100, geo: 100 }, priority: [] };
  return [m.summaryText({ ...base, results: [{ id: "x", ratio: 1, weight: 5, cat: "seo", name: "X" }] }),
    m.summaryText({ ...base, results: [{ id: "y", ratio: 0.98, weight: 1, cat: "seo", name: "Y", gain: 0.1 }] })]; });
for (const t of perfect) { assert.match(t, /nothing you need to do/); assert.doesNotMatch(t, /polish|Biggest wins/); }
const exported = JSON.parse(await cp.evaluate(async () => (await import("./lib/track.js")).exportAll()));
assert.ok(exported.data.tracked.length === 2 && exported.data.tracked.some((t) => t.role === "competitor" && t.competitorOf === badBase) && Object.keys(exported.data).some((k) => k.startsWith("kwpos:")), "export has sites and positions");
await noToast(); await cp.waitForTimeout(300);
await cp.screenshot({ path: path.join(repo, "assets", "extension-track.png") });
// Delete one tracked keyword: it goes from the list and its positions go too.
await cp.click('[data-delkw="hi roofing york"]');
await cp.waitForFunction(() => !document.querySelector('[data-delkw="hi roofing york"]'));
assert.ok(!(await cp.evaluate(async (o) => (await chrome.storage.local.get("tracked")).tracked.find((t) => t.origin === o).keywords.includes("hi roofing york"), badBase)), "keyword deleted");
// Check a keyword from Track: it searches Google in a background tab and updates the position, even within the hour.
await cp.evaluate(async (o) => { const k = "kwpos:" + o; const rows = (await chrome.storage.local.get(k))[k]; rows.filter((r) => r.q === "roof repair york pa").forEach((r) => (r.pos = 9)); await chrome.storage.local.set({ [k]: rows }); }, badBase);
await cp.click(`[data-open="${badBase}"]`).catch(() => {});
await cp.click('[data-checkkw="roof repair york pa"]');
await cp.waitForSelector(".kwsum", { timeout: 60000 });
const kwText = await cp.$eval("#view", (e) => e.textContent);
assert.match(await cp.$eval('[data-checkkw="roof repair york pa"]', (b) => b.closest("tr").textContent), /#4/, "position updated from #9 to #4");
assert.match(kwText, /Keyword report/); assert.match(kwText, /roof repair york pa · #4/); assert.match(kwText, /on-page \d+ vs/);
assert.match(kwText, /New keywords to try/); assert.match(kwText, /How much does roof repair cost in York PA\?/);
const kwPrompt = await cp.evaluate(async (o) => { const K = await import("./lib/kwcheck.js"); return K.keywordPrompt(o, await K.getReport(o)); }, badBase);
assert.match(kwPrompt, /roof repair york pa": #4/); assert.match(kwPrompt, /\[CONFIRM/);
assert.equal((await cp.context().pages()).filter((p) => /google\.com\/search/.test(p.url())).length <= 1, true, "background search tab closed");
await noToast(); await cp.waitForTimeout(300);
await cp.evaluate(() => window.scrollTo(0, [...document.querySelectorAll("h2.sec")].find((h) => /Keyword report/.test(h.textContent)).getBoundingClientRect().top + scrollY - 150)); await cp.waitForTimeout(200);
await cp.screenshot({ path: path.join(repo, "assets", "extension-keywords.png") });
await noClaude(cp, "compete and track views");
await bs.site.goto(badBase + "/", { waitUntil: "load" });
await cp.click('#mode [data-mode="site"]');
await cp.waitForSelector(".dial .n");

// ================================================================ On Google: overlay on the results page
await cp.click('#mode [data-mode="google"]');
await cp.waitForSelector("#s-overlay");
await cp.check("#s-overlay");
await cp.waitForFunction(() => document.querySelector("#s-overlay")?.checked && !document.querySelector("#s-hover").disabled, null, { timeout: 10000 });
await bs.site.goto("https://www.google.com/search?q=roof+repair+york+pa", { waitUntil: "load" });
await bs.site.waitForSelector('[data-sgm="launcher"]', { state: "attached", timeout: 15000 });
const launcherText = await bs.site.$eval('[data-sgm="launcher"]', (h) => h.shadowRoot.textContent);
assert.match(launcherText, /127\.0\.0\.1: #4/);
const chips = await bs.site.$$eval('[data-sgm="chip"]', (hs) => hs.map((h) => h.shadowRoot.querySelector(".chip").textContent));
assert.ok(chips.some((c) => /Your client · #4/.test(c)) && chips.some((c) => /Competitor · #2/.test(c)), "labels the client and its competitor: " + chips);
await bs.site.bringToFront();
await bs.site.hover('#rso .g:nth-of-type(2) h3');
await bs.site.waitForFunction(() => /\d/.test(document.querySelector('[data-sgm="card"]')?.shadowRoot.querySelector(".ring")?.textContent || ""), null, { timeout: 20000 });
const cardText = await bs.site.$eval('[data-sgm="card"]', (h) => h.shadowRoot.textContent);
console.log("hover card:", cardText.slice(0, 200));
assert.equal(await bs.site.$eval('[data-sgm="card"]', (h) => h.shadowRoot.querySelector(".ring small").textContent), "on-page");
assert.match(cardText, /Others: \d+ for #\d+/); assert.match(cardText, /which helps it hold #2|level with|links, reviews/);
// "See full breakdown" sits in the card's footer, always inside the window.
const btnBox = await bs.site.evaluate(() => { const r = document.querySelector('[data-sgm="card"]').shadowRoot.querySelector("button.primary").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight }; });
assert.ok(btnBox.top >= 0 && btnBox.bottom <= btnBox.h, "full breakdown button on screen: " + JSON.stringify(btnBox));
// Hovering the same result again gives the same score.
const firstScore = await bs.site.$eval('[data-sgm="card"]', (h) => h.shadowRoot.querySelector(".ring").firstChild.textContent);
await bs.site.mouse.move(5, 5); await bs.site.waitForTimeout(700);
await bs.site.hover('#rso .g:nth-of-type(2) h3');
await bs.site.waitForFunction(() => /\d/.test(document.querySelector('[data-sgm="card"]')?.shadowRoot.querySelector(".ring")?.textContent || ""), null, { timeout: 20000 });
assert.equal(await bs.site.$eval('[data-sgm="card"]', (h) => h.shadowRoot.querySelector(".ring").firstChild.textContent), firstScore, "same score on a second hover");
assert.match(cardText, /Why it ranks here/); assert.match(cardText, /See full breakdown/); assert.match(cardText, /Copy fix prompt/); assert.doesNotMatch(cardText, /Compare all results/);
await bs.site.screenshot({ path: path.join(repo, "assets", "extension-ongoogle.png") });
// The hover card's "See full breakdown" opens the same result in the panel.
await bs.site.evaluate(() => document.querySelector('[data-sgm="card"]').shadowRoot.querySelector("button.primary").click());
await cp.waitForFunction(() => /Why it ranks here/.test(document.querySelector("#view")?.textContent || "") && /localhost/.test(document.querySelector(".crumb")?.textContent || ""), null, { timeout: 30000 });
await cp.bringToFront();
await bs.site.goto(badBase + "/", { waitUntil: "load" });
await cp.click('#mode [data-mode="site"]');
await cp.waitForSelector(".dial .n");

// ================================================================ before/after proof (whole site)
await bs.panel.bringToFront();
await bs.panel.click('#tabs button[data-tab="proof"]');
await bs.panel.click("#setbase");
state = "good";
await bs.site.reload({ waitUntil: "load" });
await bs.panel.click("#scan");
await bs.panel.waitForSelector("#download", { timeout: 60000 });
const proofText = await bs.panel.$eval("#tab-proof", (e) => e.textContent);
assert.match(proofText, /fixed/);
const [download] = await Promise.all([bs.panel.waitForEvent("download"), bs.panel.click("#download")]);
const html = fs.readFileSync(await download.path(), "utf8");
assert.match(html, /proof/i); assert.match(html, /fixed/); assert.match(html, /whole site/);
console.log("proof report:", download.suggestedFilename(), html.length, "bytes");
await bs.panel.evaluate(() => window.scrollTo(0, 0));
await bs.panel.screenshot({ path: path.join(repo, "assets", "extension-proof.png") });

// Stop tracking the competitor from the list: two steps, and its history goes with it.
await bs.panel.click('#mode [data-mode="track"]');
await bs.panel.click("#back").catch(() => {});
await bs.panel.click(`[data-del="${rival}"]`);
await bs.panel.click(".tcard .confirm [data-yes]");
await bs.panel.waitForFunction((o) => !document.querySelector(`[data-open="${o}"]`), rival);
const left = await bs.panel.evaluate(async (o) => { const all = await chrome.storage.local.get(null); return { sites: all.tracked.map((t) => t.origin), trend: !!all["trend:" + o], linked: all.tracked.filter((t) => t.competitorOf === o).length }; }, rival);
assert.deepEqual(left.sites, [badBase]); assert.equal(left.trend, false, "competitor's history deleted");

// ---- Phone sync (stand-in database): turn on sync in Settings, the phone app connects with the code and sees the same sites, and a competitor added
// on the phone shows up in the extension, ready to scan.
const sb = fakeSync(); await sb.route(ctx);
const xp = bs.panel;
await xp.click('#mode [data-mode="google"]');
await xp.waitForSelector("#syncnew");
await xp.click("#syncnew");
await xp.waitForFunction(() => /Last synced/.test(document.getElementById("syncbox").textContent), null, { timeout: 20000 });
const code = await xp.$eval("#code", (e) => e.textContent.trim());
assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$/, "sync code shown");
assert.ok(await xp.$("#syncqr svg.qr path"), "pairing QR code shown");
assert.ok(sb.tables.sites.some((r) => r.origin === badBase && !r.deleted_at), "tracked site sent");
assert.ok(sb.tables.data.some((r) => r.key === "trend:" + badBase), "score history sent");
assert.ok(sb.tables.data.some((r) => r.key === "scan:" + badBase && r.value?.scores), "newest whole-site scan sent");
assert.ok(sb.tables.sites.every((r) => r.space === sb.space(code)), "filed under the code's hash");
await noToast(); await xp.evaluate(() => document.getElementById("syncbox").scrollIntoView({ block: "center" })); await xp.waitForTimeout(200);
await xp.screenshot({ path: path.join(repo, "assets", "extension-sync.png") });

await promisify(execFile)(process.execPath, [path.join(repo, "mobile", "build.mjs")]);
const www = path.join(repo, "mobile", "www");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const app = http.createServer((req, res) => { const f = path.join(www, decodeURIComponent(req.url.split("?")[0]).replace(/\/$/, "/index.html"));
  if (!f.startsWith(www) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); res.end(fs.readFileSync(f)); });
await new Promise((r) => app.listen(0, "127.0.0.1", r));
const phone = await ctx.newPage();
const phoneErrors = []; phone.on("pageerror", (e) => phoneErrors.push(String(e.stack || e))); phone.on("console", (m) => m.type() === "error" && phoneErrors.push(m.text()));
phone.on("pageerror", (e) => { console.log("phone error:", e.message); panelErrors.push("phone: " + e.message); });
await phone.setViewportSize({ width: 390, height: 844 });
// A newer published build shows the update pop-up (this test build is build 0).
await phone.route("https://github.com/F0rger123/CLAUDE-SEO-GOD-MODE/releases/download/android-app/latest.json**", (r) =>
  r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
    body: JSON.stringify({ build: 999, version: "9.9.9", notes: "Rate sites on the phone.", apk: "https://github.com/F0rger123/CLAUDE-SEO-GOD-MODE/releases/download/android-app/SEO-God-Mode.apk" }) }));
// The phone app reads websites directly (natively in the real app); here the test servers allow it.
const lookSrv = await serve((b) => good(b)), lookBase = lookSrv.base;
for (const b of [badBase, goodBase, lookBase, rival]) await phone.route(b + "/**", async (r) => {
  const res = await r.fetch({ maxRedirects: 0 }).catch(() => null);
  if (!res) return r.abort();
  await r.fulfill({ response: res, headers: { ...res.headers(), "access-control-allow-origin": "*" } });
});
// Stands in for the browser window the Android app searches Google in.
// Stands in for the browser window the Android app opens Google and ChatGPT in.
// New businesses set themselves up (scan + business audit); most steps here test other things, so that waits until the end.
await phone.addInitScript(() => { window.sgmTestNoAutoSetup = true; });
await phone.addInitScript(({ mine, rival }) => { const serp = (q, rest) => ({ kind: "serp", query: q, readAt: new Date().toISOString(), paa: [], related: [], local: [], ...rest });
  const google = (q) => (/^"Keystone/.test(q) || q.startsWith(`"${new URL(rival).hostname}`)) && /-site:/.test(q) ? serp(q, { organic: [{ position: 1, url: "https://chamber.example/members/keystone", title: "Keystone Ridge Roofing - York Chamber member", snippet: "" }] })
    : /site:/.test(q) ? serp(q, { organic: [{ position: 1, url: "https://www.yelp.com/biz/hi-roofing-york", title: "Hi Roofing - York, PA - Yelp", snippet: "Roofing. Call (717) 555-0199." }] })
    : /^Hi Roofing/.test(q) ? serp(q, { organic: [], business: { name: "Hi Roofing", category: "Roofing contractor", rating: 3.9, reviews: 14, phone: "(717) 555-0100", hasHours: false, claimed: false, photos: 0 },
        local: [{ name: "Keystone Ridge Roofing", rating: 4.9, reviews: 212 }, { name: "Keystone Roofers", rating: 4.6, reviews: 87 }] })
    : /^roofing contractor/.test(q) ? serp(q, { organic: [{ position: 1, url: rival + "/", title: "Keystone Ridge Roofing: Roof Repair & Replacement, York PA", snippet: "" }], local: [{ name: "Keystone Ridge Roofing", rating: 4.9, reviews: 212 }] })
    : serp(q, { organic: [{ position: 1, url: "https://top-rival.example/", title: "Top", snippet: "" }, { position: 2, url: mine + "/", title: "Mine", snippet: "" }], paa: ["roof repair cost"] });
  // Google Maps: a place (a business's own name) or a list of results, each with its category and coordinates.
  const maps = (q) => { const g = google(q); if (g.business || !/^roofing contractor/.test(q)) return { ...g, kind: "maps" };
    return { kind: "maps", query: q, places: [{ name: "Keystone Ridge Roofing", category: "Roofing contractor", rating: 4.9, reviews: 212, website: rival + "/", lat: 39.97, lng: -76.72 },
      { name: "Hi Roofing", category: "Roofing contractor", rating: 3.9, reviews: 14, lat: 39.95, lng: -76.74 }, { name: "Valley Electric", category: "Electrician", lat: 39.9, lng: -76.7 },
      { name: "Summit Roofers", category: "Roofing contractor", lat: 39.99, lng: -76.75 }, { name: "Penn Roof Pros", category: "Roofing contractor", lat: 40.0, lng: -76.8 }].map((p, i) => ({ ...p, position: i + 1 })) }; };
  window.sgmTestBrowse = async (kind, qs) => qs.map((q) => ({ q, value: kind === "maps" ? maps(q) : kind === "google" ? google(q)
  : { kind: "chat", text: "For " + q + ", homeowners often recommend Rival Roofing (rival-roofing.example) and Acme Roofs.", links: ["https://rival-roofing.example/", "https://acme-roofs.example/"] } })); }, { mine: lookBase, rival });
// Address lookups and map tiles, as OpenStreetMap would answer.
await phone.route("https://nominatim.openstreetmap.org/**", (r) => r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
  body: JSON.stringify([{ lat: "39.96", lon: "-76.73", display_name: "York, Pennsylvania" }]) }));
await phone.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") }));
await phone.goto(`http://127.0.0.1:${app.address().port}/`);
await phone.waitForSelector("#updnow", { timeout: 15000 });
assert.match(await phone.$eval("#sheet", (e) => e.textContent), /Update available.*build 999/s);
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-update.png") });
await phone.click("#updlater");
assert.equal(await phone.evaluate(() => localStorage.getItem("sgm.skipBuild")), "999", "Later remembers the build");
// A wrong code is refused with a plain message; the extension's code connects (any case, spaces instead of dashes).
// The app opens ready to use with no computer, account or code: a General site stays on the phone and sends nothing.
assert.equal(await phone.$eval("#view", (e) => e.firstElementChild.className), "findwrap", "the search is the first thing on the home screen");
assert.match(await phone.$eval("#status", (e) => e.textContent), /Saved on this phone/);
const rowsBefore = sb.tables.sites.length;
await phone.click("#quickadd"); await phone.click('[data-qa="general"]');
await phone.fill("#qurl", "just-looking.example"); await phone.click("#qsave");
await phone.waitForSelector('[data-stab="settings"]');
assert.match(await phone.$eval("#view", (e) => e.textContent), /General/);
await phone.click('[data-stab="settings"]');
assert.equal(sb.tables.sites.length, rowsBefore, "nothing sent while sync is off");
await phone.click("#untrack"); await phone.click("#unyes");
await phone.waitForSelector("#pasteurl");
await phone.click('#mode [data-tab="account"]');
await phone.click("#pairpc");
assert.match(await phone.$eval("#view", (e) => e.textContent), /Connect your computer.*Pair your phone/s);
await phone.waitForTimeout(700); await phone.screenshot({ path: path.join(repo, "assets", "mobile-pair.png") });
await phone.fill("#jcode", "1234"); await phone.click("#jgo");
await phone.waitForFunction(() => /isn't a sync code/.test(document.getElementById("notice").textContent));
await phone.fill("#jcode", code.toLowerCase().replace(/-/g, " ")); await phone.click("#jgo");
await phone.waitForSelector("#pairdone", { timeout: 15000 });
assert.match(await phone.$eval("#view", (e) => e.textContent), /Connected/);
await phone.click("#pairdone");
// The extension's pairing steps notice the phone.
await xp.waitForFunction(() => /phone is connected/.test(document.getElementById("pairwait")?.textContent || ""), null, { timeout: 20000 });
await phone.waitForSelector(`[data-open="${badBase}"]`, { timeout: 15000 });
await phone.waitForFunction(() => /Synced/.test(document.getElementById("status").textContent), null, { timeout: 15000 });
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-sites.png") });
await phone.click(`[data-open="${badBase}"]`);
await phone.waitForSelector(".scorebox");
assert.ok(await phone.$eval("#view", (e) => e.classList.contains("enter")), "a new screen animates in");
const siteText = await phone.$eval("#view", (e) => e.textContent);
assert.match(siteText, /Summary/); assert.match(siteText, /Where it ranks/); assert.match(siteText, /Top fixes/); assert.match(siteText, /Keywords/);
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-site.png") });
// Autopilot: pick goals and a time, turn it on, copy the setup message; a report written by the AI side shows on the card and the home screen; off again.
assert.match(await phone.$eval(".apilot", (e) => e.textContent), /Business grade.*Autopilot.*Off/s);
await phone.click("#apset"); await phone.waitForSelector("#apform");
await phone.evaluate(() => document.querySelectorAll("[data-goal]:checked").forEach((x) => x.click()));
await phone.click("#apform .primary"); assert.ok(await phone.$("#apform"), "no goal ticked: stays open");
await phone.check('[data-goal="reach"]'); await phone.selectOption("#apmiles", "40"); await phone.check('[data-goal="reviews"]'); await phone.fill("#apn", "50"); await phone.check('[name="apuntil"][value="month"]');
await phone.waitForTimeout(3200); await phone.screenshot({ path: path.join(repo, "assets", "mobile-autopilot-goals.png") });
await phone.click("#apform .primary"); await phone.waitForSelector("#apcopy");
assert.match(await phone.$eval(".apilot", (e) => e.textContent), /On until .*out to 40 miles.*50 Google reviews.*no AI chat is linked/s);
await phone.waitForFunction(() => /Synced/.test(document.getElementById("status").textContent), null, { timeout: 15000 });
{ const saved = sb.tables.data.find((r) => r.key === "auto:" + badBase); assert.deepEqual(saved?.value.goals, [{ k: "reach", miles: 40 }, { k: "reviews", n: 50 }], "goals synced");
  const r = await sb.ask("push", JSON.stringify({ code, table: "data", rows: [{ key: "autolog:" + badBase, value: JSON.stringify({ t: new Date().toISOString(), chat: { title: "Roofing chat" }, runs: [{ t: new Date().toISOString(), did: "Added the finished roof on Oak Street to the York page.", next: "Red Lion, once there is a job to show.", ask: "Is there a photo of the Oak Street roof?" }] }) }] })); assert.equal(r.status, 200); }
await phone.click("#sync").catch(() => phone.click("#status"));
await phone.waitForFunction(() => /Needs you:/.test(document.querySelector(".apilot")?.textContent || ""), null, { timeout: 15000 });
assert.equal(await phone.$("#apcopy"), null, "linked: nothing to copy");
await phone.click("#quickadd");
await phone.click('[data-qa="competitor"]');
await phone.fill("#qurl", "rival-roofing.example");
await phone.click(`[data-of="${badBase}"]`);
assert.equal(await phone.$eval("#qurl", (e) => e.value), "rival-roofing.example", "address kept when picking the business");
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-quickadd.png") });
await phone.click("#qsave");
await phone.waitForFunction(() => document.getElementById("sheet").hidden);
assert.ok(sb.tables.sites.some((r) => r.origin === "https://rival-roofing.example" && r.role === "competitor" && r.competitor_of === badBase), "competitor saved online");
await xp.evaluate(() => chrome.runtime.sendMessage({ type: "syncNow" }));
const pulled = await xp.evaluate(async () => chrome.storage.local.get(["tracked", "phoneAdded"]));
assert.ok(pulled.tracked.some((s) => s.origin === "https://rival-roofing.example" && s.competitorOf === badBase), "extension got the phone's competitor");
assert.deepEqual(pulled.phoneAdded, ["https://rival-roofing.example"]);
await xp.click('#mode [data-mode="track"]');
await xp.click("#back").catch(() => {});
await xp.waitForSelector("#scanphone");
assert.match(await xp.$eval("#view", (e) => e.textContent), /Added on your phone: rival-roofing\.example/);
await phone.click('#mode [data-tab="compare"]');
await phone.waitForSelector("table.mini"); await phone.waitForTimeout(400);
assert.match(await phone.$eval("#view", (e) => e.textContent), /rival-roofing\.example/);
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-compare.png") });
await noClaude(phone, "phone app");
// Optional account (username + password, no email): the extension saves its code to a new account; the phone signs out, then signs in with the account
// (no code typed) and gets the same sites. A wrong password is refused.
await xp.click('#mode [data-mode="google"]');
await xp.waitForSelector("#acctsave"); await xp.click("#acctsave");
await xp.fill("#acctuser", "Owner.Roofing"); await xp.fill("#acctpw", "correct horse");
await xp.click("#acctup");
await xp.waitForSelector("#acctname", { timeout: 15000 });
assert.equal(await xp.$eval("#code", (e) => e.textContent.trim()), code, "extension kept its code");
assert.deepEqual([...sb.accounts], [["owner.roofing", sb.space(code)]], "account remembers the code");
await phone.click('#mode [data-tab="account"]');
await phone.click("#signout");
// Asked first: nothing is turned off until it's confirmed.
await phone.waitForSelector("#soyes");
assert.match(await phone.$eval("#signoutbox", (e) => e.textContent), /Turn off sync\?/);
await phone.click("#soyes");
await phone.waitForSelector("#sacct");
assert.ok(await phone.$('#mode [data-tab="sites"]'), "turning off sync keeps the app open");
await phone.click("#sacct");
await phone.fill("#auser", "owner.roofing"); await phone.fill("#apw", "wrong password");
await phone.click("#ain");
await phone.waitForFunction(() => /Wrong username or password/.test(document.getElementById("notice").textContent));
await phone.fill("#apw", "correct horse"); await phone.click("#ain");
await phone.waitForSelector(`[data-open="${badBase}"]`, { timeout: 15000 });
await phone.click('#mode [data-tab="account"]');
assert.match(await phone.$eval("#view", (e) => e.textContent), /Signed in as owner\.roofing/);
// Phone only, no computer: sign out, start without an account (empty list), then save it to a new account later.
await phone.click("#signout");
await phone.waitForSelector("#soyes");
assert.match(await phone.$eval("#signoutbox", (e) => e.textContent), /Sign out\?.*stay in the account/s);
// A sync that finishes now must not take the question away.
await phone.click("#syncbtn"); await phone.waitForFunction(() => !document.getElementById("syncbtn").disabled, null, { timeout: 15000 }); await phone.waitForTimeout(300);
assert.ok(await phone.$("#soyes"), "the question stays while sync redraws");
await phone.click("#soyes");
await phone.waitForSelector("#syncnew"); await phone.click("#syncnew");
await phone.waitForFunction(() => /Synced/.test(document.getElementById("status").textContent), null, { timeout: 15000 });
assert.equal(await phone.$$eval("[data-open]", (x) => x.length), 0, "starts empty");
await phone.click('#mode [data-tab="account"]');
const fresh = await phone.$eval(".synccode", (e) => e.textContent.trim());
assert.notEqual(fresh, code, "new code for a phone-only start");
await phone.click("#acctsave");
await phone.fill("#auser", "owner.roofing"); await phone.fill("#apw", "another password"); await phone.click("#aup");
await phone.waitForFunction(() => /username is taken/.test(document.getElementById("notice").textContent));
await phone.fill("#auser", "phone.only"); await phone.click("#aup");
await phone.waitForFunction(() => /Signed in as phone\.only/.test(document.getElementById("view").textContent), null, { timeout: 15000 });
assert.equal(sb.accounts.get("phone.only"), sb.space(fresh), "phone-only account keeps its code");
// Rate any website on the phone, no extension needed, then track it: the scan and score history sync.
await phone.click('#mode [data-tab="sites"]');
await phone.fill("#pasteurl", lookBase); await phone.click("#paste button");
await phone.waitForSelector("#track", { timeout: 90000 }).catch(async (e) => { console.log("phone view:", await phone.$eval("#view", (x) => x.textContent), "notice:", await phone.$eval("#notice", (x) => x.textContent)); throw e; });
const looked = await phone.$eval("#view", (e) => e.textContent);
assert.match(looked, /SEO snapshot/); assert.match(looked, /Overall/);
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-rate.png") });
await phone.click("#track"); await phone.click('[data-qa="mine"]'); await phone.click("#qsave");
await phone.waitForSelector("#scannow");
await phone.waitForFunction(() => /Synced/.test(document.getElementById("status").textContent), null, { timeout: 20000 });
await phone.waitForFunction(() => /Synced/.test(document.getElementById("status").textContent) && !/to send/.test(document.getElementById("status").textContent));
for (let i = 0; i < 50 && !sb.tables.data.some((r) => r.key === "scan:" + lookBase); i++) await phone.waitForTimeout(200);
assert.ok(sb.tables.data.some((r) => r.key === "scan:" + lookBase && r.value?.scores), "phone scan synced");
assert.ok(sb.tables.data.some((r) => r.key === "trend:" + lookBase && r.value?.length === 1), "phone score history synced");
// Before the sync server is set up (SQL not run): adding a site still works and waits on the phone, then sends.
sb.flags.notReady = true;
await phone.click('#mode [data-tab="sites"]');
await phone.click("#quickadd"); await phone.click('[data-qa="client"]');
await phone.fill("#qurl", "waiting-client.example"); await phone.click("#qsave");
await phone.waitForFunction(() => /Sync isn't available yet/.test(document.getElementById("status").textContent), null, { timeout: 15000 });
assert.doesNotMatch(await phone.$eval("#notice", (e) => (e.hidden ? "" : e.textContent)), /schema cache/);
await phone.click('#mode [data-tab="sites"]');
assert.match(await phone.$eval("#view", (e) => e.textContent), /waiting-client\.example/);
sb.flags.notReady = false;
await phone.click("#syncbtn");
await phone.waitForFunction(() => /Synced/.test(document.getElementById("status").textContent), null, { timeout: 15000 });
assert.ok(sb.tables.sites.some((r) => r.origin === "https://waiting-client.example" && r.role === "client"), "waiting site sent once the server is ready");
// A phone-only user connects their computer later: pairing with the extension's code keeps the phone's sites and sends them there.
await phone.click('#mode [data-tab="account"]');
assert.match(await phone.$eval("#view", (e) => e.textContent), /Connect your computer/);
await phone.click("#pairpc");
await phone.fill("#jcode", "not a code"); await phone.click("#jgo");
await phone.waitForFunction(() => /isn't a sync code/.test(document.getElementById("notice").textContent));
await phone.fill("#jcode", code.toLowerCase()); await phone.click("#jgo");
await phone.waitForFunction(() => /Brought 2 new sites from this phone; history from both is kept/.test(document.getElementById("toast").textContent), null, { timeout: 15000 });
await phone.waitForSelector("#pairdone"); await phone.click("#pairdone");
await phone.waitForFunction(() => /Synced/.test(document.getElementById("status").textContent) && !/to send/.test(document.getElementById("status").textContent), null, { timeout: 15000 });
await phone.click('#mode [data-tab="sites"]');
const paired = await phone.$eval("#view", (e) => e.textContent);
assert.match(paired, /waiting-client\.example/); assert.ok(await phone.$(`[data-open="${badBase}"]`), "the extension's sites are on the phone");
const extSpace = sb.space(code);
for (const o of [lookBase, "https://waiting-client.example"]) assert.ok(sb.tables.sites.some((r) => r.space === extSpace && r.origin === o), "phone site sent to the extension's code: " + o);
assert.ok(sb.tables.data.some((r) => r.space === extSpace && r.key === "scan:" + lookBase), "phone scan sent to the extension's code");
await xp.evaluate(() => chrome.runtime.sendMessage({ type: "syncNow" }));
const extSites = await xp.evaluate(async () => (await chrome.storage.local.get("tracked")).tracked.map((s) => s.origin));
assert.ok(extSites.includes("https://waiting-client.example") && extSites.includes(lookBase), "the phone's sites reach the extension");
// Check Google positions on the phone: readings and the keyword report are saved and synced.
await phone.click(`[data-open="${lookBase}"]`);
await phone.click('[data-stab="keywords"]');
await phone.fill("#kwin", "roof repair york pa"); await phone.click("#addkw button");
await phone.waitForSelector("#checkkw");
await phone.click("#checkkw");
await phone.waitForFunction(() => /Keyword ideas/.test(document.getElementById("view").textContent), null, { timeout: 60000 });
const checked = await phone.$eval("#view", (e) => e.textContent);
assert.match(checked, /#2/); assert.match(checked, /Keyword report/); assert.match(checked, /roof repair cost/);
await phone.waitForFunction(() => /Synced/.test(document.getElementById("status").textContent) && !/to send/.test(document.getElementById("status").textContent), null, { timeout: 15000 });
for (let i = 0; i < 50 && !sb.tables.data.some((r) => r.key === "kwreport:" + lookBase); i++) await phone.waitForTimeout(200);
assert.ok(sb.tables.data.some((r) => r.key === "kwpos:" + lookBase && r.value?.at(-1)?.pos === 2), "phone position reading synced");
assert.ok(sb.tables.data.some((r) => r.key === "kwreport:" + lookBase), "phone keyword report synced");
// Compare: rankings first, then the map (locations set by hand or from the site's address) and AI answers.
await phone.click('#mode [data-tab="sites"]'); await phone.click(`[data-open="${badBase}"]`);
await phone.click('[data-stab="settings"]');
await phone.fill("#locin", "York, PA"); await phone.click("#locsave");
await phone.waitForFunction(() => /set by you/.test(document.getElementById("view").textContent), null, { timeout: 15000 });
// The scan's overview shows the score map straight away, and the score buttons recolour it in place.
await phone.click('[data-stab="overview"]');
await phone.waitForSelector('#sitemap .pin.me', { timeout: 15000 });
await phone.click('[data-smetric="seo"]');
await phone.waitForSelector('#sitemap .pin.me');
assert.equal(await phone.$eval('[data-smetric="seo"]', (b) => b.getAttribute("aria-pressed")), "true");
await phone.waitForTimeout(1000); await phone.screenshot({ path: path.join(os.tmpdir(), "sgm-sitemap.png"), fullPage: true });
// The complete business prompt, and drawing the area to rank in.
assert.ok(await phone.$("#bizprompt") && await phone.$("#plainprompt"), "complete and plain-English business prompts");
await phone.click("#planarea");
await phone.fill("#ttown", "York, PA"); await phone.click("#tfind button");
await phone.waitForFunction(() => /\d+ towns? in a \d+ km circle/.test(document.getElementById("tsum")?.textContent || "") && !document.getElementById("tcopy").disabled, null, { timeout: 20000 });
await phone.fill("#tkm", "40"); await phone.dispatchEvent("#tkm", "change");
await phone.waitForFunction(() => /in a 40 km circle/.test(document.getElementById("tsum")?.textContent || ""), null, { timeout: 20000 });
await phone.waitForTimeout(800); await phone.screenshot({ path: path.join(os.tmpdir(), "sgm-target.png") });
assert.match(await phone.evaluate(async () => { const { targetPrompt } = await import("./lib/targetarea.js"); return targetPrompt({ biz: { name: "Test" }, target: { lat: 39.96, lng: -76.73, km: 40, label: "York, PA" }, towns: [{ name: "Hanover", state: "PA", km: 28, pop: 15000 }] }); }), /40 km circle around York, PA[\s\S]*doorway/);
assert.equal(await phone.$eval('#ttarget [data-stage="live"]', (b) => b.getAttribute("aria-pressed")), "true", "an existing business by default");
assert.ok(await phone.evaluate(async () => (await import("./lib/compete.js")).notABusiness("https://www.city-data.com/forum/york/x.html", "Best roofer - City-Data Forum")), "forums aren't businesses");
await phone.click("#tclose");
await phone.click('#mode [data-tab="compare"]');
if (await phone.$('[data-biz="' + badBase + '"]')) await phone.click('[data-biz="' + badBase + '"]');
await phone.waitForSelector(".board .brow");
assert.match(await phone.$eval("#view", (e) => e.textContent), /Leaderboard.*of/s);
await phone.click('[data-ctab="map"]');
await phone.waitForSelector('.pin[data-pin="' + badBase + '"]', { timeout: 15000 }).catch(async (e) => { console.log("phone errors:", phoneErrors.slice(-5)); console.log("map debug:", await phone.evaluate(() => ({ notice: document.getElementById("notice").textContent, map: document.getElementById("map")?.innerHTML.slice(0, 300), pins: document.querySelectorAll(".pin").length, view: document.getElementById("view").textContent.slice(0, 300) }))); throw e; });
assert.ok(await phone.$('.pin.s-pass, .pin.s-part, .pin.s-fail'), "pins are coloured by score");
await phone.click('[data-smetric="geo"]');
await phone.waitForSelector(".pin");
// Just your rank: only your pin (and the towns, when the area was scanned).
if (await phone.$('[data-sview="rank"]')) {
  await phone.click('[data-sview="rank"]');
  await phone.waitForFunction(() => document.querySelectorAll("#map .pin").length === 1 && document.querySelector("#map .pin.me"));
  await phone.click('[data-sview="all"]');
}
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-map.png") });
await phone.click('[data-ctab="ai"]');
await phone.click("#askai");
await phone.waitForFunction(() => /Recommended most/.test(document.getElementById("view").textContent), null, { timeout: 30000 });
const ai = await phone.$eval("#view", (e) => e.textContent);
assert.match(ai, /not mentioned/); assert.match(ai, /also: rival-roofing\.example|also: Rival/i); assert.match(ai, /acme-roofs\.example/);
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-ai.png") });
await phone.click('[data-ctab="rankings"]');
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-compare.png") });
// Complete business audit on the phone, no computer.
await phone.click('#mode [data-tab="sites"]'); await phone.click(`[data-open="${badBase}"]`);
await phone.click('[data-stab="audit"]');
// The extension's audit of this site has synced here, so its result shows first and the form is folded below it.
await phone.waitForSelector(".ba-head");
await phone.$eval("details.bafold", (d) => (d.open = true));
await phone.fill("#baname", "Hi Roofing"); await phone.fill("#bacat", "roofing contractor");
assert.match(await phone.$eval('[data-list="locations"]', (e) => e.textContent), /York PA/, "details typed in the extension synced to the phone");
await phone.click("#barun");
// Wait for the phone's own run to finish.
await phone.waitForFunction(() => /Business Score \d+/.test(document.getElementById("toast").textContent), null, { timeout: 180000 });
await phone.waitForSelector(".ba-head");
const pAudit = await phone.$eval("#view", (e) => e.textContent);
assert.match(pAudit, /Business Score/); assert.match(pAudit, /Not listed on BBB/); assert.match(pAudit, /Same phone number everywhere/);
assert.match(pAudit, /\(717\) 555-0199/, "a listing's different phone is shown"); assert.match(pAudit, /Keystone Ridge Roofing/);
assert.match(pAudit, /Get more Google reviews/); assert.match(pAudit, /Use one phone number everywhere/);
await phone.click('[data-batab="listings"]');
assert.match(await phone.$eval('[data-pane="listings"]', (e) => e.textContent), /Found on Google · view · important/); assert.match(await phone.$eval('[data-pane="listings"]', (e) => e.textContent), /Linked from your website/);
await phone.click('[data-batab="details"]');
assert.match(await phone.$eval('[data-pane="details"]', (e) => e.textContent), /Opening hours set/);
// Mentions: other websites that name the business, with a different phone flagged.
await phone.click('[data-batab="mentions"]');
assert.match(await phone.$eval('[data-pane="mentions"]', (e) => e.textContent), /yelp\.com.*different phone number/s);
assert.match(pAudit, /Different phone number on yelp\.com/);
await phone.waitForSelector("#bamap .pin.me", { timeout: 20000 });
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-audit-map.png") });
await phone.click('[data-batab="services"]');
await phone.waitForTimeout(900); await phone.screenshot({ path: path.join(repo, "assets", "mobile-audit-services.png") });
await phone.click('[data-batab="compare"]');
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-audit-compare.png") });
await phone.click('[data-batab="plan"]');
await phone.waitForTimeout(1300); await phone.screenshot({ path: path.join(repo, "assets", "mobile-audit.png") });
await phone.click('[data-batab="compare"]');
await phone.click(`[data-track="${rival}"]`);
await phone.waitForFunction(() => /Tracking Keystone Ridge Roofing/.test(document.getElementById("toast").textContent));
assert.ok(sb.tables.data.some((r) => r.key === "baudit:" + badBase && r.value?.score != null), "audit synced");
// Adding a business sets it up by itself: website rating, details, then the full business audit, with its progress screen.
await phone.evaluate(() => { window.sgmTestNoAutoSetup = false; });
await phone.click('#mode [data-tab="sites"]');
await phone.click("#quickadd"); await phone.click('[data-qa="client"]');
await phone.fill("#qurl", goodBase); await phone.click("#qsave");
await phone.waitForFunction(() => /Rating your website.*Double-checking/s.test(document.querySelector(".auditrun")?.textContent || ""), null, { timeout: 20000 });
await phone.waitForTimeout(700); await phone.screenshot({ path: path.join(repo, "assets", "mobile-audit-running.png") });
await phone.waitForFunction(() => /Business Score \d+/.test(document.getElementById("toast").textContent), null, { timeout: 240000 });
for (let i = 0; i < 50 && !sb.tables.data.some((r) => r.key === "baudit:" + goodBase); i++) await phone.waitForTimeout(200);
assert.ok(sb.tables.data.some((r) => r.key === "baudit:" + goodBase), "new business audited by itself");
assert.match(await phone.$eval("#view", (e) => e.textContent), /Double-checked/);
await phone.click(`[data-open="${badBase}"]`).catch(() => {});
await phone.click('#mode [data-tab="sites"]'); await phone.click(`[data-open="${badBase}"]`);
// A website above you is opened once: a shop without a local address isn't a rival business; an unreadable one still counts.
assert.deepEqual(await phone.evaluate(async () => {
  const { checkBusiness } = await import("./lib/realbiz.js"), real = window.fetch, text = "Permanent outdoor lights for every home. ".repeat(20);
  const pages = { "https://shop.example/": `<script src="https://cdn.shopify.com/x.js"></script><p>${text} Free shipping. Add to cart.</p>`, "https://local.example/": `<p>${text} Call (717) 555-0100</p>`, "https://blog.example/": `<p>${text}</p>` };
  window.fetch = async (u) => { u = String(u); if (!pages[u]) throw new Error("no such page"); const r = new Response(`<html><body>${pages[u]}</body></html>`, { headers: { "content-type": "text/html" } }); Object.defineProperty(r, "url", { value: u }); return r; };
  try { return await Promise.all(["shop.example", "local.example", "blog.example", "gone.example"].map((h) => checkBusiness(h, { state: "PA" }))); } finally { window.fetch = real; }
}), ["an online store", null, "a website with no phone or address", null]);
// Find competitors automatically: the area scan searches Google Maps town by town, ranks you in each, and rates the
// competitors in your line of work (an electrician in the results is left out).
await phone.click('[data-stab="competitors"]');
await phone.click("#findcomp");
await phone.waitForSelector("#fgo");
// Everything is worked out: the form is folded away, and the town and searches are shown to confirm.
assert.ok(await phone.$(".fsum"), "what the scan will use is shown: " + (await phone.$eval("#sheet", (e) => e.textContent)).slice(0, 400));
assert.equal(await phone.$eval("#fedit", (e) => e.open), false, "nothing to fill in");
await phone.screenshot({ path: path.join(os.tmpdir(), "sgm-area-form.png") });
await phone.evaluate(() => (document.getElementById("fedit").open = true));
await phone.fill("#fkw", "roofing contractor"); await phone.click("#fgo");
await phone.waitForFunction(() => /around you|No competitors found|Couldn.t scan/.test(document.getElementById("sheettitle")?.textContent || ""), null, { timeout: 240000 });
const areaText = await phone.$eval("#sheet", (e) => e.textContent);
assert.match(areaText, /2 competitors around you.*Summit Roofers.*Penn Roof Pros/s, areaText.slice(0, 300));
assert.match(areaText, /You show up in \d+ of \d+ towns/);
// Keystone Ridge is tracked already, so it isn't offered again; its website was still rated, and the scan was saved.
// (The map is saved once without the ratings, as soon as the towns are in, then again with them.)
const areaSaved = () => { const v = sb.tables.data.find((r) => r.key === "area:" + badBase)?.value; return typeof v === "string" ? JSON.parse(v) : v; };
for (let i = 0; i < 50 && !areaSaved()?.competitors?.some((c) => c.scores); i++) await phone.waitForTimeout(200);
const areaVal = areaSaved();
assert.equal(typeof areaVal?.competitors?.find((c) => c.name === "Keystone Ridge Roofing")?.scores?.overall, "number", "competitor rated and saved");
assert.match(areaText, /Valley Electric: an electrician, not the same line of work/);
await phone.click("#fmap");
await phone.waitForSelector(".heatlbl");
assert.match(await phone.$eval("#view", (e) => e.textContent), /Where you show up/);
assert.match(await phone.$eval("#view", (e) => e.textContent), /Your area/);
// Biggest competitors: picked by themselves, with why, what they do that you don't, and where their links come from.
await phone.route("https://chamber.example/**", (r) => r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "text/html" }, body: `<html><body><h1>Members</h1><p>Keystone Ridge Roofing <a href="${rival}/">Website</a></p></body></html>` }));
await phone.click('#mode [data-tab="sites"]'); await phone.click(`[data-open="${badBase}"]`); await phone.click('[data-stab="competitors"]');
await phone.waitForSelector(`[data-br="${rival}"]`);
assert.match(await phone.$eval("#view", (e) => e.textContent), /Your biggest competitors.*(Above you|Shows up) in \d+/s);
await phone.click(`[data-br="${rival}"] summary`); await phone.click(`[data-br="${rival}"] [data-br-study]`);
await phone.waitForFunction(() => /Links and listings they have/.test(document.getElementById("view").textContent), null, { timeout: 60000 }).catch(async (e) => { throw new Error((await phone.evaluate(() => [...document.querySelectorAll("#notice, #toast, #view")].map((x) => x.id + ": " + x.textContent.slice(0, 700)).join("\n"))) + e); });
const brText = await phone.$eval(`[data-br="${rival}"]`, (e) => (e.querySelectorAll("details").forEach((d) => (d.open = true)), e.textContent));
assert.match(brText, /chamber\.example\s*Links to them.*Join or sponsor/s, brText); assert.match(brText, /Google reviews: 212/);
await phone.waitForTimeout(600); await phone.screenshot({ path: path.join(repo, "assets", "mobile-competitors.png") });
await phone.click(`[data-br="Penn Roof Pros"] summary`); await phone.click(`[data-br="Penn Roof Pros"] [data-br-not]`);
await phone.waitForFunction(() => !document.querySelector('[data-br="Penn Roof Pros"]'));
await phone.click('#mode [data-tab="compare"]');
await phone.waitForSelector(".heatlbl").catch(() => {});
// Areas tab: every town, the finder, and a prompt for all of them or one.
const copied = async (sel) => { await phone.evaluate(() => { window.__clip = null; navigator.clipboard.writeText = async (t) => { window.__clip = t; }; }); await phone.click(sel); await phone.waitForFunction(() => window.__clip); return phone.evaluate(() => window.__clip); };
await phone.click('#mode [data-tab="sites"]'); await phone.click(`[data-open="${badBase}"]`); await phone.click('[data-stab="areas"]');
assert.match(await copied("#townsprompt"), /WHERE IT RANKS NOW \(OBSERVED[\s\S]*PROTECT WHAT WORKS/);
await phone.fill("#besttown", "York, PA"); await phone.click("#bestgo");
await phone.waitForSelector(".bestrow");
assert.match(await phone.$eval("#bestbox", (e) => e.textContent), /Parkton, MD 21120/);
assert.match(await copied('[data-bestcopy="0"]'), /in Parkton, MD\. This is about one town only/);
await phone.click('[data-bestgoal="income"]'); await phone.waitForFunction(() => /households over \$150k/.test(document.getElementById("bestbox").textContent) && document.querySelector('[data-bestgoal="income"]').getAttribute("aria-pressed") === "true");
await phone.click('[data-bestgoal="value"]'); await phone.waitForFunction(() => /homes over \$500k/.test(document.getElementById("bestbox").textContent));
await phone.waitForTimeout(3500); await phone.evaluate(() => { document.activeElement?.blur(); scrollTo(0, document.getElementById("bestbox").getBoundingClientRect().top + scrollY - document.querySelector("header").offsetHeight - 6); }); await phone.waitForTimeout(400); await phone.screenshot({ path: path.join(repo, "assets", "mobile-areas.png") });
await phone.click('[data-stab="overview"]');
// The area is scanned now, so there is a grade and the goals have numbers.
assert.match(await phone.$eval(".apgrade", (e) => e.textContent), /^[A-F]\d+\/100$/); assert.match(await phone.$eval(".apgoals", (e) => e.textContent), /Top three in \d+ of \d+ towns? scanned/);
await phone.evaluate(() => scrollTo(0, document.querySelector(".apilot").getBoundingClientRect().top + scrollY - document.querySelector("header").offsetHeight - 10)); await phone.waitForTimeout(1500); await phone.screenshot({ path: path.join(repo, "assets", "mobile-autopilot.png") });
assert.match(await copied("#webprompt"), /^Make this website bring in more customers/);
assert.match(await copied("#bizprompt"), /PART 1: THE WEBSITE[\s\S]*PART 2: THE AREAS/);
// Home: the search finds a tracked site by name and stays at the top while scrolling; the tools ask which business.
await phone.click('#mode [data-tab="sites"]'); await phone.waitForSelector("#pasteurl");
assert.match(await phone.$eval(".aphome", (e) => e.textContent), /Needs you: Is there a photo/);
await phone.fill("#pasteurl", (await phone.$eval(`[data-open="${badBase}"] b`, (e) => e.textContent)).slice(0, 5)); await phone.waitForSelector(`[data-find="${badBase}"]`); await phone.fill("#pasteurl", "");
await phone.evaluate(() => scrollTo(0, 900)); await phone.waitForTimeout(250);
assert.ok(await phone.evaluate(() => { const h = document.querySelector("header").getBoundingClientRect(), f = document.querySelector(".findwrap").getBoundingClientRect(); return Math.abs(f.top - h.bottom) <= 1; }), "search is pinned under the header");
await phone.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); }); await phone.waitForTimeout(3500); await phone.screenshot({ path: path.join(repo, "assets", "mobile-sites.png") });
await phone.click('[data-tool="prompt"]');
if (await phone.$("[data-pk]")) await phone.click(`[data-pk="${badBase}"]`);
await phone.waitForSelector("#sheet #webprompt"); await phone.click("#prjob");
await phone.fill("#jbtown", "Hanover, PA"); await phone.fill("#jbwhat", "New roof");
assert.match(await copied("#jbform button.primary"), /The job: New roof, in Hanover, PA/);
await phone.click("#jbclose");
await phone.click('#mode [data-tab="compare"]'); await phone.waitForSelector(".heatlbl").catch(() => {});
assert.ok(await phone.$("#areaprompt"), "ranking plan prompt button");
await phone.click('[data-sview="rank"]');
await phone.waitForFunction(() => document.querySelectorAll("#map .pin").length === 1 && document.querySelector("#map .heatlbl"));
await phone.waitForTimeout(900); await phone.screenshot({ path: path.join(os.tmpdir(), "sgm-area-rank.png"), fullPage: true });
await phone.click('[data-sview="all"]');
await phone.click('#mode [data-tab="sites"]'); await phone.click(`[data-open="${badBase}"]`);
// A General site, linked to a business.
await phone.click('#mode [data-tab="sites"]');
await phone.click("#quickadd"); await phone.click('[data-qa="general"]');
await phone.fill("#qurl", "random-site.example");
await phone.click(`[data-of="${lookBase}"]`); await phone.click("#qsave");
for (let i = 0; i < 75 && !sb.tables.sites.some((r) => r.origin === "https://random-site.example"); i++) await phone.waitForTimeout(200);
assert.ok(sb.tables.sites.some((r) => r.origin === "https://random-site.example" && r.role === "general" && r.competitor_of === lookBase), "General site saved with its link");
await xp.evaluate(() => chrome.runtime.sendMessage({ type: "syncNow" }));
assert.equal(await xp.evaluate(async () => (await chrome.storage.local.get("tracked")).tracked.find((s) => s.origin === "https://random-site.example")?.role), "general", "General site reaches the extension");
// No call needed the browser's extra permission request, which would double what the free plan counts.
assert.ok(!sb.log.some((x) => x.startsWith("OPTIONS")), "no extra requests");
// The online database was replaced (this phone last synced with another one): everything is sent again under the same code.
{ const before = sb.tables.sites.length; assert.ok(before > 0);
  for (const t of ["sites", "data", "accounts", "spaces"]) sb.DB.db.exec("DELETE FROM " + t);
  await phone.evaluate(() => localStorage.setItem("sgm.home", "older")); await phone.reload();
  const mine = await phone.evaluate(() => new Promise((res) => { const r = indexedDB.open("sgm"); r.onsuccess = () => { const g = r.result.transaction("kv").objectStore("kv").get("sites"); g.onsuccess = () => res(g.result.map((x) => x.origin)); }; }));
  const there = () => mine.length && mine.every((o) => sb.tables.sites.some((r) => r.origin === o));
  for (let i = 0; i < 100 && !there(); i++) await phone.waitForTimeout(200);
  assert.ok(there(), `the phone's ${mine.length} sites are in the new database (${sb.tables.sites.length}), status: ${await phone.$eval("#status", (e) => e.textContent)}`);
  await xp.evaluate(async () => { await chrome.storage.local.set({ syncHome: "older" }); return chrome.runtime.sendMessage({ type: "syncNow", force: true }); });
  const tracked = await xp.evaluate(async () => (await chrome.storage.local.get("tracked")).tracked.map((s) => s.origin));
  assert.ok(tracked.length && tracked.every((o) => sb.tables.sites.some((r) => r.origin === o && r.space === extSpace)), "the computer's sites too"); }
app.close();

await ctx.close(); s1.close(); s2.close(); lookSrv.srv.close();
assert.deepEqual(panelErrors, [], "no script errors in the panel");
console.log("E2E OK");
