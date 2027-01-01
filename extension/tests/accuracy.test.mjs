// Regression tests for the accuracy fixes in the shared libraries (no browser needed).
// Run: node extension/tests/accuracy.test.mjs      (exits non-zero if any check fails)
// Each test is a case that used to give a wrong answer: a fail where the truth was "unknown", or a wrong number.
import assert from "node:assert/strict";
import { botChallenge, isNoindex, isNosnippet, robotsDirectives } from "../lib/pyparse.js";
import { consistencyChecks, pageWasRead, phonesIn, sameAddress, sameBusiness, streetNumber, withTimeout } from "../lib/business.js";
import { judgePhone, linksTo, readMentions } from "../lib/mentions.js";
import { aiInputOptOut, localityOf, nameCore, nearDuplicates, pagePhrases, wafVerdict } from "../lib/siterate.js";
import { auditBusiness } from "../lib/compete.js";
import { searchUrl } from "../lib/google.js";
import { CHECKS } from "../lib/rubric.js";
import { detectTech } from "../lib/tech.js";

let failed = 0, passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${e.message.split("\n").join("\n  ")}`); }
};

// ---- robots directives (rubric.js, siterate.js, rate_site.py)
await test("max-image-preview:none is not noindex", () => {
  assert.equal(isNoindex("index, follow, max-image-preview:none"), false);
  assert.equal(isNoindex("noindex, nofollow"), true);
  assert.equal(isNoindex("none"), true);
  assert.equal(isNoindex("googlebot: noindex"), true);
});
await test("snippet blockers are whole directives", () => {
  assert.equal(isNosnippet("max-snippet:0"), true);
  assert.equal(isNosnippet("max-snippet : 0"), true);
  assert.equal(isNosnippet("max-snippet:50"), false);
  assert.equal(isNosnippet("nosnippet"), true);
  assert.equal(isNosnippet("index, follow"), false);
  assert.ok(robotsDirectives("NOINDEX , Max-Snippet:-1").has("max-snippet:-1"));
});
const rubric = (id) => CHECKS.find((c) => c.id === id);
await test("rubric: max-image-preview:none page stays indexable", () => {
  assert.equal(rubric("indexable").test({ robotsMeta: "max-image-preview:none" }, { xRobotsTag: "" }).ratio, 1);
  assert.equal(rubric("indexable").test({ robotsMeta: "" }, { xRobotsTag: "noindex" }).ratio, 0);
});
await test("rubric: data-nosnippet elements don't mark a page down", () => {
  assert.equal(rubric("snippet").test({ robotsMeta: "", nosnippetEls: 3 }, { xRobotsTag: "" }).ratio, 1);
  assert.equal(rubric("snippet").test({ robotsMeta: "", nosnippetEls: 0 }, { xRobotsTag: "nosnippet" }).ratio, 0);
});
await test("rubric: robots.txt that didn't answer is unknown, not blocked", () => {
  const s = { robotsStatus: null, bots: { Googlebot: null, Bingbot: null } };
  for (const id of ["robots", "aibots", "userbots", "bing"]) assert.equal(rubric(id).test({}, s).ratio, null, id);
});

// ---- bot check pages (siterate.js / rate_site.py stop instead of rating them)
await test("Cloudflare and Sucuri challenge pages are recognised", () => {
  assert.equal(botChallenge(403, {}, "<html><head><title>Just a moment...</title></head></html>"), "Cloudflare bot check");
  assert.equal(botChallenge(200, { "cf-mitigated": "challenge" }, ""), "Cloudflare bot check");
  assert.equal(botChallenge(403, {}, "<title>Sucuri WebSite Firewall - Access Denied</title>"), "Sucuri firewall");
  assert.equal(botChallenge(200, {}, "<title>Summit Ridge Roofing</title><p>Just a moment of your time</p>"), null);
});

// ---- CDN/WAF probe
await test("WAF: only AI crawler user-agents count, and only when a browser got the page", () => {
  assert.deepEqual(wafVerdict(200, { "OAI-SearchBot": 403, PerplexityBot: 200, "Claude-SearchBot": 200, GPTBot: 200, ClaudeBot: 200 }).blocked, ["OAI-SearchBot"]);
  assert.equal(wafVerdict(200, { "OAI-SearchBot": 200, PerplexityBot: 200, "Claude-SearchBot": 200, GPTBot: 200, ClaudeBot: 200 }).ratio, 1);
  assert.equal(wafVerdict(403, { "OAI-SearchBot": 403 }).ratio, null, "browser refused too: can't tell");
  assert.equal(wafVerdict(200, {}).ratio, null, "nothing probed: unknown");
});

// ---- business name and address matching
await test("schema name with LLC matches the page text", () => {
  assert.equal(nameCore("Summit Ridge Roofing, LLC"), "summit ridge roofing");
  assert.equal(nameCore("Joe's Pizza Co."), "joes pizza");
  assert.ok(` ${nameCore("Welcome to Summit Ridge Roofing!")} `.includes(` ${nameCore("Summit Ridge Roofing LLC")} `));
});
await test("an address as a string or a list declares the location", () => {
  assert.equal(localityOf("123 Main St, York, PA"), "123 Main St, York, PA");
  assert.equal(localityOf([{ addressLocality: "York" }]), "York");
  assert.equal(localityOf(undefined), "");
});
await test("street numbers: a ZIP or a service area has none", () => {
  assert.equal(streetNumber("123 Main St, York, PA 17401"), "123");
  assert.equal(streetNumber("York, PA 17401"), null);
  assert.equal(streetNumber("Serving York County, PA"), null);
  assert.equal(sameAddress("York, PA 17401", "123 Main St, York, PA 17401"), null, "service area vs street address: not compared");
  assert.equal(sameAddress("123 Main St, York, PA 17401", "123 Main Street, York, PA 17401"), true);
  assert.equal(sameAddress("123 Main St, York, PA 17401", "456 Oak Ave, York, PA 17401"), false);
});
await test("sameBusiness needs the whole name, not a shared start", () => {
  assert.equal(sameBusiness("York's Jolly Light Installers", "https://yorksjollylights.com"), true);
  assert.equal(sameBusiness("Summit Ridge Roofing", "https://www.summitridgeroofing.com/"), true);
  assert.equal(sameBusiness("Summit Ridge Electric", "https://summitridgeroofing.com"), false);
  assert.equal(sameBusiness("Hi Roofing LLC", "Hi Roofing"), true);
  assert.equal(sameBusiness("Keystone Roofers", "Keystone Ridge Roofing"), false);
});

// ---- consistency: no scan is unknown, not a fail
await test("site phone: no scan yet is unknown; a page phone is used for matching", () => {
  const none = consistencyChecks({ site: {}, profile: null, listings: [], scanned: false });
  assert.equal(none.find((c) => c.id === "site-phone").ok, null);
  assert.equal(none.find((c) => c.id === "site-hours").ok, null);
  const scanned = consistencyChecks({ site: { pagePhone: "(717) 555-0142" }, profile: { phone: "717-555-0142" }, listings: [], scanned: true });
  assert.equal(scanned.find((c) => c.id === "phone-match").ok, true);
  assert.equal(scanned.find((c) => c.id === "site-phone").ok, false, "scanned, no schema phone: a real finding");
});
await test("address-match is unknown for a service-area profile", () => {
  const c = consistencyChecks({ site: { address: "123 Main St, York, PA 17401" }, profile: { address: "York, PA 17401" }, listings: [] });
  assert.equal(c.find((x) => x.id === "address-match").ok, null);
});

// ---- phones
await test("a phone isn't read out of a longer number", () => {
  assert.deepEqual(phonesIn("Order 98717-555-0142 shipped"), []);
  assert.deepEqual(phonesIn("Call (717) 555-0142 today"), ["7175550142"]);
});
const hi = { name: "Hi Roofing", origin: "https://hiroofing.com" };
await test("mention phone: judged only next to the name, never on list pages", () => {
  assert.equal(judgePhone("Hi Roofing - York, PA - Yelp", "Roofing. Call (717) 555-0199.", hi, "7175550100"), false);
  assert.equal(judgePhone("Top 10 Roofers in York, PA", "Hi Roofing ... (717) 555-0199 ...", hi, "7175550100"), null, "list page");
  assert.equal(judgePhone("Best roofers in York PA", "Hi Roofing (717) 555-0199", hi, "7175550100"), null, "best ... in");
  assert.equal(judgePhone("Hi Roofing", "Hi Roofing fixed our roof. " + "x".repeat(200) + " Call Acme at (717) 555-0199", hi, "7175550100"), null, "far from the name");
  assert.equal(judgePhone("Hi Roofing", "Call (717) 555-0100", hi, "7175550100"), true);
  const list = readMentions([{ serp: { organic: [{ position: 1, url: "https://www.yelp.com/biz/hi", title: "Hi Roofing - Yelp", snippet: "Call (717) 555-0199." }] }, byPhone: false }], hi,
    { names: (t) => /hi roofing/i.test(t), phonesIn, myPhone: "7175550100" });
  assert.equal(list[0].phoneOk, false);
});
await test("backlinks: //host and subdomains count; a page that doesn't name the business is unknown", () => {
  assert.equal(linksTo('<p>Hi Roofing did great.</p><a href="//www.hiroofing.com/">site</a>', "https://news.example/x", hi), true);
  assert.equal(linksTo('<p>Hi Roofing</p><a href="https://shop.hiroofing.com/a">x</a>', "https://news.example/x", hi), true);
  assert.equal(linksTo('<p>Hi Roofing did great.</p><a href="/other">x</a>', "https://news.example/x", hi), false);
  assert.equal(linksTo('<div id="app"></div><script>render()</script>', "https://news.example/x", hi), null, "JavaScript page");
  assert.equal(linksTo('<p>Hi Roofing</p><a href="https://nothiroofing.com/">x</a>', "https://news.example/x", hi), false, "a different site that ends the same");
});

// ---- Google pages
await test("a Google page that wasn't read can't say 'no profile'", () => {
  assert.equal(pageWasRead(null), false);
  assert.equal(pageWasRead({ kind: "serp", blocked: true, organic: [] }), false);
  assert.equal(pageWasRead({ kind: "maps", places: null }), false, "Maps list that couldn't be parsed");
  assert.equal(pageWasRead({ kind: "serp", organic: [] }), true);
  assert.equal(pageWasRead({ kind: "maps", places: [{ name: "X" }] }), true);
});
await test("profile fields not seen are unknown, not missing", () => {
  const a = auditBusiness({ name: "Hi Roofing", rating: 4.8, reviews: 30 }, { keyword: "roofing" });
  for (const id of ["category", "website", "phone", "hours"]) assert.equal(a.checks.find((c) => c.id === id).ok, null, id);
});
await test("Google search address is English, US and not personalised", () => {
  const u = new URL(searchUrl("roof repair york pa"));
  assert.equal(u.searchParams.get("hl"), "en"); assert.equal(u.searchParams.get("gl"), "us"); assert.equal(u.searchParams.get("pws"), "0");
  assert.equal(u.searchParams.get("q"), "roof repair york pa");
  assert.equal(new URL(searchUrl("x", { start: 10 })).searchParams.get("start"), "10");
});

// ---- timeouts stop the work
await test("withTimeout aborts the work it gives up on", async () => {
  let aborted = false;
  const r = await withTimeout((signal) => new Promise((res) => { signal.addEventListener("abort", () => { aborted = true; res("late"); }); }), 30);
  assert.equal(r, null); assert.equal(aborted, true);
  assert.equal(await withTimeout(async () => 7, 1000), 7);
});

// ---- opting out of AI answers, and pages that repeat each other (the same cases are in tests/test_core.py)
await test("ai-input=no is an opt-out from AI answers; ai-train=no alone isn't", () => {
  assert.deepEqual(aiInputOptOut("User-agent: *\nContent-Signal: search=yes, ai-train=no, use=reference\nAllow: /"), []);
  assert.deepEqual(aiInputOptOut("User-Agent: *\nContent-Signal: ai-train=no, search=yes, ai-input=no\nAllow: /"), ["*"]);
  assert.deepEqual(aiInputOptOut("User-agent: Bingbot\nUser-agent: OAI-SearchBot\nContent-signal: / ai-input = no"), ["bingbot", "oai-searchbot"]);
  assert.deepEqual(aiInputOptOut("User-agent: *\nContent-Signal: /private/ ai-input=no\n# Content-Signal: ai-input=no"), []);
});
const page = (town, own = "") => [["p", `We install permanent outdoor lighting for homes in ${town} and the towns around it, with a written quote before any work starts.`],
  ["p", `Every job in ${town} is measured on site, cut to fit the roof line and wired to one controller that you run from your phone.`],
  ["li", "Warm white for every day, team colors on game day and a timer that turns everything off at night."], ["p", own], ["a", "Get a quote"]];
await test("a town page with only the name swapped is a near duplicate; one with its own facts isn't", () => {
  const own = "The stone farmhouses along the creek need clips that grip slate, so we bring a lift and two people, and we finish most of them in one long day before the school traffic starts on the main road. "
    + "Parking is tight near the square, so we start at seven and keep the sidewalk open while the ladders are up, and the borough asks for a permit when the truck blocks the lane for longer than an hour.";
  const P = (...a) => pagePhrases(page(...a));
  const twins = nearDuplicates([["/york", P("York")], ["/dover", P("Dover")], ["/hanover", P("Hanover", own)]]);
  assert.deepEqual(twins, [], "phrases on every page are left out");
  const two = nearDuplicates([["/york", P("York")], ["/dover", P("Dover")]]);
  assert.equal(two.length, 1); assert.ok(two[0].share >= 0.7 && two[0].share < 1);
  assert.deepEqual(nearDuplicates([["/york", P("York")], ["/about", pagePhrases([["p", own + " " + own.split(" ").reverse().join(" ")]])]]), []);
});

// ---- tech detection
await test("plain words don't count as tools", () => {
  const t = detectTech("<p>We compared Intercom, Zendesk, Tailwind and reCAPTCHA in this post.</p>", {});
  assert.deepEqual(t.tools.filter((x) => /Intercom|Zendesk|reCAPTCHA/.test(x)), []);
  assert.equal(t.built.includes("Tailwind CSS"), false);
  const u = detectTech('<script src="https://www.google.com/recaptcha/api.js"></script><script src="https://widget.intercom.io/widget/abc"></script>', {});
  assert.ok(u.tools.includes("Google reCAPTCHA")); assert.ok(u.tools.includes("Intercom"));
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
