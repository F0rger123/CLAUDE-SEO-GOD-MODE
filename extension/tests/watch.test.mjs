// Site watch (lib/watch.js): what counts as a problem. Run: node extension/tests/watch.test.mjs
import assert from "node:assert/strict";
import { judge, watchNews, watchSite } from "../lib/watch.js";
const page = (head, body = "") => ({ status: 200, html: `<html><head>${head}</head><body>${body}</body></html>` });
const p = (x) => judge(x)?.problem || null;
assert.equal(p(page("<title>x</title>")), null);
assert.equal(p(page('<meta name="robots" content="noindex, follow">')), "noindex");
assert.equal(p(page('<meta content=noindex name=googlebot>')), "noindex");
assert.equal(p(page('<meta name="robots" content="none">')), "noindex");
assert.equal(p(page('<meta name="robots" content="index, max-image-preview:none">')), null, "a preview setting isn't noindex");
assert.equal(p(page('<meta name="googlebot-news" content="noindex">')), null, "Google News only");
assert.equal(p(page('<!-- <meta name="robots" content="noindex"> -->')), null, "commented out");
assert.equal(p(page("", '<meta name="robots" content="noindex"> in an article about SEO')), null, "in the text of the page");
assert.equal(p({ ...page(""), robots: "noindex" }), "noindex");
assert.equal(p({ ...page(""), robots: "googlebot: noindex" }), "noindex");
assert.equal(p({ ...page(""), robots: "otherbot: noindex" }), null);
for (const s of [500, 503, 404, 410]) assert.equal(p({ status: s }), "error");
for (const s of [401, 403, 429]) assert.equal(p({ status: s }), null, "a blocked robot isn't an outage");
for (const s of [401, 403, 429]) assert.equal(judge({ status: s }), undefined, "and not proof that it works either");
assert.equal(p({ failed: true }), "down");

// Announced once, kept while it lasts, and announced again when it's over.
const sites = [{ origin: "https://a.com", name: "A" }], bad = judge({ status: 500 });
let r = watchNews(sites, { "https://a.com": bad }, {}, 1);
assert.equal(r.news.length, 1);
r = watchNews(sites, { "https://a.com": bad }, r.state, 2);
assert.equal(r.news.length, 0); assert.equal(r.state["https://a.com"].since, 1);
r = watchNews(sites, { "https://a.com": undefined }, r.state, 3);
assert.equal(r.news.length, 0); assert.ok(r.state["https://a.com"], "phone offline: nothing changes");
r = watchNews(sites, { "https://a.com": null }, r.state, 4);
assert.match(r.news[0].title, /fine again/); assert.deepEqual(r.state, {});

// A hiccup (fails once, then works) isn't a problem; no internet isn't the site's fault.
let n = 0; const real = globalThis.fetch;
globalThis.fetch = async () => { if (!n++) throw new Error("x"); return new Response("<head></head>", { status: 200 }); };
assert.equal(await watchSite("https://a.com", { wait: 0 }), null);
globalThis.fetch = async () => { throw new Error("x"); };
assert.equal(await watchSite("https://a.com", { wait: 0, online: async () => false }), undefined);
assert.equal((await watchSite("https://a.com", { wait: 0, online: async () => true })).problem, "down");
globalThis.fetch = real;
console.log("site watch: all checks passed");
