/**
 * Google Search Console, read only: clicks, impressions, average position, searches, pages, sitemaps and whether the
 * main pages are in Google. Shared by the extension and the phone app.
 *
 * Connected with a Google "service account" key: a file you make once (docs/CONNECT.md) for an address you add to Search
 * Console as a user. The key is kept on the device that connected (never synced, never exported) and is only used to
 * ask Google for a one-hour, read-only pass. The numbers it reads are saved per site under "gsc:<origin>" and do sync, so
 * a phone shows them without connecting anything.
 *
 * Saved: { t, property, start, end, days: [[date, clicks, impressions, position]], queries, pages, devices, countries:
 * [{ k, c, i, p, pc, pi, pp }] (last 28 days, and the 28 before as p*), ai: { c, i, pc, pi, days, pages, devices } (only
 * Google's AI answers, already counted in the numbers above), sitemaps, index, month }.
 */
const API = "https://www.googleapis.com/webmasters/v3", INSPECT = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", TOKEN = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const DAY = 864e5, SPAN = 28;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10), ms = (d) => Date.parse(d + "T00:00:00Z"), plus = (d, n) => iso(ms(d) + n * DAY);
const sum = (xs, f) => xs.reduce((a, x) => a + (f(x) || 0), 0);

// ---------------------------------------------------------------- the key and Google's one-hour pass

/** The parts of a downloaded key file that are needed, or an error that says what's wrong with the file. */
export function parseKey(text) {
  let j; try { j = JSON.parse(text); } catch { throw new Error("That isn't a key file. Pick the .json file Google downloaded when you made the key."); }
  if (j?.installed || j?.web) throw new Error("That's an app sign-in file, not a service account key. In Google Cloud open Service Accounts, pick the account, then Keys, Add key, JSON.");
  if (j?.type !== "service_account" || !j.client_email || !/BEGIN PRIVATE KEY/.test(j.private_key || "")) throw new Error("That file isn't a service account key. Pick the .json file from Service Accounts, Keys, Add key.");
  return { email: String(j.client_email), key: String(j.private_key) };
}
const b64u = (x) => btoa(typeof x === "string" ? x : String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function pass({ email, key }) {
  const der = Uint8Array.from(atob(key.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]).catch(() => { throw new Error("The key in that file is damaged. Make a new one in Google Cloud and pick that file."); });
  const now = Math.floor(Date.now() / 1000), head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64u(JSON.stringify({ iss: email, scope: SCOPE, aud: TOKEN, iat: now - 30, exp: now + 3500 }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", k, new TextEncoder().encode(head));
  const r = await fetch(TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${b64u(sig)}` }).toString(), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw Object.assign(new Error(/invalid_grant|disabled|not found/i.test(`${j.error} ${j.error_description}`) ? "Google didn't accept the key. It may have been deleted, or this device's clock is wrong." : `Google didn't answer the sign-in (${r.status}).`), { badKey: j.error === "invalid_grant" });
  return { token: j.access_token, until: Date.now() + 50 * 60e3 };
}

/** store: { load(): {email, key}|null, save({email, key}|null) }, kept on this device only. */
export function makeGsc(store) {
  let held = null;
  const token = async () => {
    const k = await store.load();
    if (!k) throw Object.assign(new Error("Search Console isn't connected on this device."), { notConnected: true });
    if (!held || held.email !== k.email || held.until < Date.now()) held = { ...(await pass(k)), email: k.email };
    return held.token;
  };
  async function call(url, body) {
    const r = await fetch(url, { method: body ? "POST" : "GET", headers: { authorization: "Bearer " + (await token()), ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), cache: "no-store", signal: AbortSignal.timeout(30000) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    const m = j.error?.message || "";
    if (/has not been used|is disabled|SERVICE_DISABLED/i.test(m)) throw new Error("Turn on the Google Search Console API in the same Google Cloud project as the key, wait a minute, then try again.");
    throw Object.assign(new Error(r.status === 403 ? "That address can't read this site. Add it in Search Console, Settings, Users and permissions." : r.status === 429 ? "Google's limit for now is used up. It works again in a few minutes." : `Search Console answered ${r.status}.`), { status: r.status });
  }
  const sites = async () => (await call(API + "/sites")).siteEntry?.filter((s) => s.permissionLevel !== "siteUnverifiedUser").map((s) => ({ url: s.siteUrl, level: s.permissionLevel })) || [];
  return {
    email: async () => (await store.load())?.email || null,
    /** Check a key file against Google, then keep it. Returns { email, sites }. */
    async connect(text) {
      const k = parseKey(text), was = await store.load();
      held = null; await store.save(k);
      try { return { email: k.email, sites: await sites() }; } catch (e) { held = null; await store.save(was); throw e; }
    },
    async disconnect() { held = null; await store.save(null); },
    sites,
    read: (origin, opts) => readSite(call, sites, origin, opts),
  };
}

/** The property that covers a website: the closest domain property, else the address one (with or without www). */
export function propertyFor(origin, list) {
  const u = new URL(origin), h = u.hostname, bare = h.replace(/^www\./, "");
  const dom = list.filter((s) => s.url.startsWith("sc-domain:")).map((s) => ({ s, d: s.url.slice(10) })).filter(({ d }) => h === d || h.endsWith("." + d)).sort((a, b) => b.d.length - a.d.length)[0];
  // A domain property covers every subdomain: for a site on its own subdomain, only that address counts.
  if (dom) return { url: dom.s.url, level: dom.s.level, only: dom.d === bare ? null : `//${h}/` };
  const pre = list.filter((s) => { try { const p = new URL(s.url); return p.hostname.replace(/^www\./, "") === bare && p.pathname === "/"; } catch { return false; } })
    .sort((a, b) => (new URL(b.url).origin === origin) - (new URL(a.url).origin === origin) || b.url.startsWith("https") - a.url.startsWith("https"))[0];
  return pre ? { url: pre.url, level: pre.level, only: null } : null;
}

const row = (r) => ({ c: r.clicks || 0, i: r.impressions || 0, p: r.position != null ? Math.round(r.position * 10) / 10 : null });
/** Two periods of one list, side by side: the biggest now, and the biggest of before (so what vanished isn't lost). */
export function pair(now, before, n = 60) {
  const m = new Map();
  for (const r of now || []) m.set(r.keys[0], { k: r.keys[0], ...row(r), pc: 0, pi: 0, pp: null });
  for (const r of before || []) { const x = row(r), o = m.get(r.keys[0]) || { k: r.keys[0], c: 0, i: 0, p: null }; m.set(r.keys[0], { ...o, pc: x.c, pi: x.i, pp: x.p }); }
  const all = [...m.values()], top = (c, i) => [...all].sort((a, b) => b[c] - a[c] || b[i] - a[i]).slice(0, n), by = (i) => [...all].sort((a, b) => b[i] - a[i]).slice(0, n);
  const keep = new Set([...top("c", "i"), ...top("pc", "pi"), ...by("i"), ...by("pi")]);
  return all.filter((x) => keep.has(x)).sort((a, b) => b.c - a.c || b.i - a.i || b.pc - a.pc);
}

/** Day by day without holes: Google leaves out days nobody saw the site. */
export function fillDays(rows, today) {
  const got = (rows || []).map((r) => [r.keys[0], r.clicks || 0, r.impressions || 0, r.position != null ? Math.round(r.position * 10) / 10 : null]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (!got.length) return [];
  const last = got.at(-1)[0], mid = [...got.slice(-28)].map((d) => d[2]).sort((a, b) => a - b)[Math.floor(Math.min(got.length, 28) / 2)];
  // Google is usually done 2 to 3 days back. A busy site with nothing for a few days more means Google is late, not that
  // it vanished; after a week it's real.
  const done = plus(today, -3), gap = Math.round((ms(done) - ms(last)) / DAY);
  const end = last >= done || (gap <= 7 && mid >= 5) ? last : done, by = new Map(got.map((d) => [d[0], d])), out = [];
  for (let d = got[0][0]; d <= end; d = plus(d, 1)) out.push(by.get(d) || [d, 0, 0, null]);
  return out;
}

/** Google's numbers for its AI answers start here; before that there is nothing to compare with. */
const AI_SINCE = "2026-05-18";
/** One page under one address: Google lists http, https, www and a last slash apart. */
function samePage(rows) {
  const m = new Map();
  for (const x of rows || []) {
    let key = x.k; try { const u = new URL(x.k); key = u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/+$/, "") + u.search; } catch { /* kept as it is */ }
    const o = m.get(key);
    if (!o) m.set(key, { ...x }); else { if (x.i > o.i || (x.i === o.i && x.k.startsWith("https:"))) o.k = x.k; for (const f of ["c", "i", "pc", "pi"]) o[f] += x[f]; }
  }
  return [...m.values()].sort((a, b) => b.c - a.c || b.i - a.i || b.pi - a.pi);
}

/** Everything about one website. was: what was saved before, so finished parts aren't asked for again. */
async function readSite(call, sites, origin, { was = null, list = null, now = Date.now() } = {}) {
  const prop = propertyFor(origin, list || (await sites()));
  if (!prop) throw Object.assign(new Error("This site isn't in your Search Console, or the address wasn't added there yet."), { noProperty: true });
  const base = `${API}/sites/${encodeURIComponent(prop.url)}`;
  const q = async (startDate, endDate, dimensions, more = {}) => (await call(base + "/searchAnalytics/query", { startDate, endDate, dimensions, rowLimit: 1000, dataState: "final",
    ...(prop.only ? { dimensionFilterGroups: [{ filters: [{ dimension: "page", operator: "contains", expression: prop.only }] }] } : {}), ...more })).rows || [];
  // Search Console's days are Pacific time.
  const today = new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const days = fillDays(await q(plus(today, -486), today, ["date"], { rowLimit: 25000 }), today);
  const end = days.at(-1)?.[0] || plus(today, -3), a = plus(end, 1 - SPAN), b1 = plus(a, -1), b0 = plus(b1, 1 - SPAN);
  const both = async (dim, n) => pair(...(await Promise.all([q(a, end, [dim]), q(b0, b1, [dim])])), n);
  // A domain property also lists the pages of its subdomains (a staging site, a shop): only this website's own count.
  const own = (rows) => rows.filter((x) => { try { return new URL(x.k).hostname.replace(/^www\./, "") === new URL(origin).hostname.replace(/^www\./, ""); } catch { return true; } });
  // The part of it that came from Google's AI answers (AI Overviews and AI Mode). Google doesn't say for which searches.
  const AI = { scope: "generativeAi" }, aiPair = async (dim, f, t, f0, t0, n) => { const r = await Promise.all([q(f, t, [dim], AI), q(f0, t0, [dim], AI)]).catch(() => null); return r && pair(...r, n).map(({ p, pp, ...x }) => x); };
  const [queries, allPages, devices, countries, qp, maps, aiRows, aiPages, aiDevices] = await Promise.all([both("query", 60), both("page", 40), both("device", 5), both("country", 8), q(a, end, ["query", "page"]),
    call(base + "/sitemaps").catch(() => null), q([plus(today, -486), AI_SINCE].sort()[1], end, ["date"], { ...AI, rowLimit: 25000 }).catch(() => null), aiPair("page", a, end, b0, b1, 40), aiPair("device", a, end, b0, b1, 5)]);
  const pages = own(allPages);
  // Which page Google shows for each search: the one seen most.
  const page = new Map(); for (const r of qp) { const [k, u] = r.keys; if (!page.has(k) || page.get(k)[1] < r.impressions) page.set(k, [u, r.impressions]); }
  for (const x of queries) if (page.has(x.k)) x.u = page.get(x.k)[0];
  const aiDays = [], got = new Map((aiRows || []).map((r) => [r.keys[0], r]));
  for (let d = [...got.keys()].sort()[0]; d && d <= end; d = plus(d, 1)) aiDays.push([d, got.get(d)?.clicks || 0, got.get(d)?.impressions || 0, null]);
  const A = totals(aiDays, a, end), B = totals(aiDays, b0, b1);
  // The last full month, for the client report: asked for once, when Google has finished it.
  const m = lastMonth(today), done = end >= monthEnd(m);
  let month = was?.month?.m === m && was.property === prop.url && "aiPages" in was.month ? was.month : null;
  if (!month && done) { const p = shiftMonth(m, -1), get = async (dim) => pair(...(await Promise.all([q(m + "-01", monthEnd(m), [dim]), q(p + "-01", monthEnd(p), [dim])])), 15); month = { m, queries: await get("query"), pages: own(await get("page")) }; const ap = await aiPair("page", m + "-01", monthEnd(m), p + "-01", monthEnd(p), 15); month.aiPages = ap && samePage(own(ap)); }
  // Is it in Google? The homepage and the pages that were seen the most (Google allows 2,000 of these a day).
  const home = origin + "/", seen = [...pages].sort((x, y) => Math.max(y.i, y.pi) - Math.max(x.i, x.pi)).map((x) => x.k).filter((u) => !u.includes("#") && (origin.startsWith("http:") || u.startsWith("https:")));
  const urls = [...new Set([seen.find((u) => { try { return new URL(u).pathname === "/"; } catch { return false; } }) || home, ...seen])].slice(0, 10), index = [];
  // Each answer takes Google a few seconds, so five at a time.
  const answers = []; for (let i = 0; i < urls.length; i += 5) answers.push(...(await Promise.all(urls.slice(i, i + 5).map((u) => call(INSPECT, { inspectionUrl: u, siteUrl: prop.url }).catch(() => null)))));
  for (const [i, u] of urls.entries()) {
    const x = answers[i]?.inspectionResult?.indexStatusResult, old = was?.index?.find((y) => y.u === u);
    if (x) index.push({ u, ok: x.verdict === "PASS", state: x.coverageState || "", crawled: x.lastCrawlTime || null, had: !!(old?.ok || old?.had) });
  }
  return { t: new Date(now).toISOString(), property: prop.url, level: prop.level, start: a, end, days, queries, pages, devices, countries,
    ai: aiRows ? { c: A.c, i: A.i, pc: B.c, pi: B.i, days: aiDays, pages: aiPages && samePage(own(aiPages)), devices: aiDevices } : null,
    sitemaps: maps ? (maps.sitemap || []).slice(0, 10).map((s) => ({ path: s.path, errors: +s.errors || 0, warnings: +s.warnings || 0, read: s.lastDownloaded || null })) : null,
    index: index.length ? index : was?.index || null, month };
}

// ---------------------------------------------------------------- months and periods
export const monthEnd = (m) => iso(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0));
export const shiftMonth = (m, n) => iso(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).slice(0, 7);
export const lastMonth = (today) => shiftMonth(today.slice(0, 7), -1);

/** Totals between two dates, both included. full: whether Google's numbers cover the whole period. */
export function totals(days, from, to) {
  const xs = (days || []).filter((d) => d[0] >= from && d[0] <= to), i = sum(xs, (d) => d[2]);
  return { c: sum(xs, (d) => d[1]), i, ctr: i ? sum(xs, (d) => d[1]) / i : null, p: i ? sum(xs, (d) => (d[3] || 0) * d[2]) / i : null, full: !!xs.length && days[0][0] <= from && days.at(-1)[0] >= to };
}
/** The last n days, the n before, and the same days a year earlier (52 weeks, so weekdays line up). */
export function periods(g, n = SPAN) {
  const end = g.days.at(-1)?.[0]; if (!end) return null;
  const a = plus(end, 1 - n);
  return { from: a, to: end, now: totals(g.days, a, end), before: totals(g.days, plus(a, -n), plus(a, -1)), year: totals(g.days, plus(a, -364), plus(end, -364)) };
}
/** More than chance: small counts jump around, so a change must stand out from the usual scatter of such counts. */
export const clear = (now, before, { min = 5, part = 0.25 } = {}) => { const d = Math.abs(now - before); return d >= min && d >= part * Math.max(now, before) && d >= 2 * Math.sqrt(now + before); };

// ---------------------------------------------------------------- alerts (as next moves, lib/moves.js)
const num = (n) => Math.round(n).toLocaleString("en-US"), pathOf = (u) => { try { const x = new URL(u); return (x.protocol === "http:" ? x.origin : "") + decodeURI(x.pathname) + x.search; } catch { return u; } };
const pageName = (u) => (pathOf(u) === "/" ? "the homepage" : pathOf(u));
const times = (n) => `${num(n)} ${n === 1 ? "time" : "times"}`, clicks = (n) => `${num(n)} click${n === 1 ? "" : "s"}`;
const listOf = (xs, n = 3) => (xs.length > n ? `${xs.slice(0, n).join(", ")} and ${xs.length - n} more` : xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1));
// A page Google left out on purpose (it moved, or it's a copy of one that is listed) isn't a problem.
const MOVED = /redirect|canonical|duplicate/i;

export function gscMoves(g) {
  const out = [], add = (kind, key, weight, title, why, how = "") => out.push({ kind, key: "gsc" + key, weight, title, why, how });
  const P = g?.days?.length ? periods(g) : null;
  if (!P) return out;
  // Once a month at most per kind: the 28 days move along daily, and the same drop isn't new every morning.
  const mo = P.to.slice(0, 7);
  const gone = (g.index || []).filter((x) => !x.ok && !MOVED.test(x.state) && (x.had || g.pages.some((p) => p.k === x.u && (p.i || p.pi))));
  if (gone.length) add("alert", `index:${gone.map((x) => pathOf(x.u)).sort().join("+")}`, 97, gone.length === 1 ? `Google dropped ${pathOf(gone[0].u) === "/" ? "the homepage" : pathOf(gone[0].u)}` : `Google dropped ${gone.length} pages`,
    `${listOf(gone.map((x) => `${pageName(x.u)}${x.state ? ` (“${x.state}”)` : ""}`))}. Google showed ${gone.length === 1 ? "it" : "them"} before.`, "Open the page and check it still works and isn't set to noindex. Then use Request indexing in Search Console's URL Inspection.");
  const badMap = (g.sitemaps || []).filter((s) => s.errors > 0);
  if (badMap.length) add("alert", `map:${badMap.map((s) => s.path).join("+")}`, 68, "Google can't read the sitemap properly", `${listOf(badMap.map((s) => `${pathOf(s.path)}: ${s.errors} error${s.errors === 1 ? "" : "s"}`))}.`, "Open Sitemaps in Search Console to see the error, fix it, then submit the sitemap again.");
  if (P.before.full) {
    const { now, before, year } = P, yr = year.full ? ` Same weeks last year: ${clicks(year.c)}.` : "", season = year.full ? "" : " There is no full year of numbers yet, so part of it can be the season.";
    const down = now.c < before.c && clear(now.c, before.c, { min: 8 }), up = now.c > before.c && clear(now.c, before.c, { min: 8 });
    const lost = g.pages.filter((x) => x.c < x.pc && clear(x.c, x.pc)).sort((a, b) => b.pc - b.c - (a.pc - a.c)), fell = g.queries.filter((x) => x.i >= 20 && x.pi >= 20 && x.p != null && x.pp != null && x.pp <= 10 && x.p - x.pp >= 3).sort((a, b) => b.pi - a.pi);
    if (down) add("alert", `clicks:${mo}`, 88, `Fewer clicks from Google: ${num(before.c)} to ${num(now.c)}`, `Last 28 days next to the 28 before. Shown ${times(now.i)}, ${times(before.i)} before.${yr}${season}`,
      now.i < before.i * 0.8 ? "Google showed the site less, so look at the searches that dropped below." : now.i > before.i * 1.2 ? "Google shows the site more, but on searches people click less. Look at which page lost the clicks." : "It was shown about as often but clicked less. Look at the titles and descriptions of the main pages.");
    if (lost.length) add("alert", `pages:${mo}`, down ? 79 : 84, lost.length === 1 ? `${pathOf(lost[0].k) === "/" ? "The homepage" : pathOf(lost[0].k)} is losing clicks` : `${lost.length} pages are losing clicks`,
      `Last 28 days next to the 28 before: ${listOf(lost.map((x) => `${pageName(x.k)} (${x.pc} to ${x.c} clicks)`))}.`, "Check what changed on the page this month, then search its main phrase and see who is above it now.");
    if (fell.length) add("alert", `fell:${mo}`, 78, fell.length === 1 ? `Dropped on Google for “${fell[0].k}”` : `Dropped on Google for ${fell.length} searches`,
      `${listOf(fell.map((x) => `“${x.k}” (average spot ${x.pp} to ${x.p})`))}.`, "Bring the page that shows for it up to date: answer that search better than the pages above it.");
    if (up) add("win", `up:${mo}`, 45, `More clicks from Google: ${num(before.c)} to ${num(now.c)}`, `Last 28 days next to the 28 before.${yr}`);
  }
  const ai = g.ai?.days?.length ? periods(g.ai) : null, ap = g.ai?.pages || [];
  if (ai) {
    const { now, before } = ai, rate = now.i ? now.c / now.i : 0;
    if (before.full) {
      const less = ap.filter((x) => x.pi >= 100 && x.i < x.pi / 2).sort((x, y) => y.pi - y.i - (x.pi - x.i));
      if (now.c !== before.c && clear(now.c, before.c, { min: 8 })) now.c > before.c ? add("win", `aiup:${mo}`, 44, `More clicks from Google's AI answers: ${num(before.c)} to ${num(now.c)}`, `Last 28 days next to the 28 before. They showed the site ${times(now.i)}, ${times(before.i)} before.`)
        : add("alert", `aidown:${mo}`, 72, `Fewer clicks from Google's AI answers: ${num(before.c)} to ${num(now.c)}`, `Last 28 days next to the 28 before. They showed the site ${times(now.i)}, ${times(before.i)} before.`, "Look at which page lost them below, then bring its answers and facts up to date.");
      if (less.length) add("alert", `aigone:${mo}`, 66, less.length === 1 ? `Google's AI answers use ${pageName(less[0].k)} less` : `Google's AI answers use ${less.length} pages less`,
        `Times shown, last 28 days next to the 28 before: ${listOf(less.map((x) => `${pageName(x.k)} (${num(x.pi)} to ${num(x.i)})`))}.`, "Check the page still loads and still answers its question near the top. Update anything out of date: prices, years, steps.");
    }
    // Much less than this site's own usual: people read the answer and had no reason to go on to the page.
    const idle = ap.filter((x) => x.i >= 100 && now.c >= 5 && x.c / x.i < rate / 3).sort((x, y) => y.i - x.i);
    if (idle.length) add("do", `aidull:${idle[0].k}`, 46, `In AI answers but hardly clicked: ${pageName(idle[0].k)}`, `Google's AI answers showed it ${times(idle[0].i)} in 28 days, for ${clicks(idle[0].c)}. Across this site it's about ${(rate * 100).toFixed(1)}%.`,
      "Give people something the answer can't: real job photos, a price for their own case, a checklist or a quick quote. Say so in the title and the first lines.");
  }
  const near = g.queries.filter((x) => x.i >= 30 && x.p >= 4 && x.p <= 15).sort((a, b) => b.i - a.i);
  if (near.length) add("do", `near:${near[0].k}`, 62, `Almost there: “${near[0].k}”`, `Google showed the site ${times(near[0].i)} in 28 days at an average spot of ${near[0].p}, for ${clicks(near[0].c)}.${near.length > 1 ? ` Also close: ${listOf(near.slice(1).map((x) => `“${x.k}” (${x.p})`), 2)}.` : ""}`,
    `Improve ${near[0].u ? pathOf(near[0].u) === "/" ? "the homepage" : pathOf(near[0].u) : "the page that shows for it"}: say it in the title and a heading, and add a section that answers it with real detail.`);
  const dull = g.queries.filter((x) => x.i >= 100 && x.p <= 3.5 && x.c / x.i < 0.01).sort((a, b) => b.i - a.i);
  if (dull.length) add("do", `dull:${dull[0].k}`, 48, `Seen but not clicked: “${dull[0].k}”`, `Shown ${times(dull[0].i)} at an average spot of ${dull[0].p}, clicked ${times(dull[0].c)}.`, "Rewrite that page's title and description so they say what the searcher gets: the service, the town, a price or a proof.");
  return out;
}

// ---------------------------------------------------------------- the view
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (d, y) => new Date(ms(d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC", ...(y ? { year: "numeric" } : {}) });
export const METRICS = { c: "Clicks", i: "Times shown", ctr: "Click rate", p: "Average spot" };
const RANGES = { 7: "7 days", 28: "28 days", 90: "3 months", 365: "12 months" };
const show = (m, v) => (v == null ? "–" : m === "ctr" ? (v * 100).toFixed(1) + "%" : m === "p" ? v.toFixed(1) : num(v));
const valueOf = (t, m) => (m === "c" || m === "i" ? t[m] : t[m] ?? null);

/** The points of a chart: one per day, or per week over long periods. */
export function points(days, from, to, m) {
  const xs = days.filter((d) => d[0] >= from && d[0] <= to), step = xs.length > 120 ? 7 : 1, out = [];
  // Weeks are counted from the end, so the newest one is a whole week; a part week at the start is left out.
  for (let e = xs.length; e - step >= 0; e -= step) { const w = xs.slice(e - step, e); out.unshift({ d: w[0][0], n: step, v: valueOf(totals(w, w[0][0], w.at(-1)[0]), m) }); }
  return out;
}
const nice = (v) => { if (v <= 4) return Math.max(1, Math.ceil(v)); const e = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 4, 5, 8, 10].map((k) => k * e).find((k) => k >= v && (k >= 10 || Number.isInteger(k))) || 10 * e; };

/** One measure over time, this period as a line and the one before as a dashed one. Read values by pointing (bindGsc). */
export function gscChart(now, before = [], m = "c", { w = 380, h = 160, live = true } = {}) {
  const vals = [...now, ...before].map((p) => p.v).filter((v) => v != null);
  if (!now.length || !vals.length) return `<p class="lede">Nothing to draw for this period yet.</p>`;
  const flip = m === "p", top = m === "ctr" ? nice(Math.max(...vals, 0.01) * 100) / 100 : nice(Math.max(...vals, 1)), low = flip ? 1 : 0, L = 34, R = 8, T = 10, B = 22;
  const x = (i, n) => (n < 2 ? L + (w - L - R) / 2 : L + (i / (n - 1)) * (w - L - R)), y = (v) => { const k = (v - low) / (Math.max(top, low + 1e-9) - low || 1); return T + (flip ? k : 1 - k) * (h - T - B); };
  const line = (ps, cls) => { let d = "", on = false; ps.forEach((p, i) => { if (p.v == null) return (on = false); d += `${on ? "L" : "M"}${x(i, ps.length).toFixed(1)},${y(p.v).toFixed(1)}`; on = true; }); return `<path d="${d}" class="ln ${cls}"/>`; };
  const ticks = flip || m === "ctr" || top % 2 === 0 ? [low, (low + top) / 2, top] : [low, top];
  return `<svg class="chart gchart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(METRICS[m])}, ${day(now[0].d)} to ${day(now.at(-1).d)}"${live ? ` data-gm="${m}" data-gl="${L}" data-gr="${R}" data-gp="${esc(JSON.stringify(now.map((p, i) => [p.d, p.n, p.v == null ? null : +p.v.toFixed(4), before.length === now.length ? before[i].v == null ? null : +before[i].v.toFixed(4) : undefined])))}"` : ""}>
    ${ticks.map((v) => `<line x1="${L}" x2="${w - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 5}" y="${y(v) + 3}" class="ax" text-anchor="end">${m === "ctr" ? +(v * 100).toFixed(1) + "%" : +v.toFixed(1)}</text>`).join("")}
    ${before.length === now.length ? line(before, "k3 dash") : ""}${line(now, "main")}<line class="cross" y1="${T}" y2="${h - B}" x1="0" x2="0" visibility="hidden"/>
    <text x="${L}" y="${h - 6}" class="ax">${day(now[0].d)}</text><text x="${w - R}" y="${h - 6}" class="ax" text-anchor="end">${day(plus(now.at(-1).d, now.at(-1).n - 1))}</text></svg>`;
}

/** How a number moved, as "▲ 12%". Only when the period before is fully covered. For the average spot, lower is better. */
export function delta(m, now, before) {
  const a = valueOf(before, m), b = valueOf(now, m);
  if (!before.full || a == null || b == null || (m !== "p" && !a)) return null;
  const d = m === "p" ? a - b : (b - a) / a, text = m === "p" ? Math.abs(d).toFixed(1) : Math.round(Math.abs(d) * 100) + "%";
  return /^0(\.0)?%?$/.test(text) ? { cls: "", text: "same" } : { cls: d > 0 ? "up" : "down", text: `${d > 0 ? "▲" : "▼"} ${text}` };
}

const LISTS = { queries: "Searches", pages: "Pages", devices: "Devices", countries: "Countries" };
const nameIn = (list, k) => (list === "pages" ? (pathOf(k) === "/" ? "Homepage" : pathOf(k)) : list === "devices" ? k[0] + k.slice(1).toLowerCase() : list === "countries" ? country(k) : k);
const country = (k) => ({ usa: "United States", can: "Canada", gbr: "United Kingdom", ind: "India", aus: "Australia", mex: "Mexico", deu: "Germany", fra: "France", phl: "Philippines", bra: "Brazil", irl: "Ireland", esp: "Spain", ita: "Italy", nld: "Netherlands" })[k] || k.toUpperCase();
const moved = (x) => (x.c === x.pc ? "" : `<i class="${x.c > x.pc ? "up" : "down"}">${x.c > x.pc ? "+" : "−"}${Math.abs(x.c - x.pc)}</i>`);

/** What came from Google's AI answers, over the same period as the rest. */
function aiHtml(g, ui, n) {
  const A = g.ai, head = `<h2 class="sec">Google's AI answers</h2>`; if (!A) return "";
  // Saved by an older version: totals only.
  if (!A.days) return `<p class="gline"><b>Google's AI answers</b> showed the site ${times(A.i)} in 28 days, with ${clicks(A.c)}.</p>`;
  if (!A.days.length) return `${head}<p class="lede">Google's AI answers haven't shown this site yet.</p>`;
  const P = periods(A, n), all = periods(g, n).now, m = ui.am === "i" || ui.am === "ctr" ? ui.am : "c", from = P.from < A.days[0][0] ? A.days[0][0] : P.from;
  const now = points(A.days, from, P.to, m), before = P.before.full ? points(A.days, plus(P.from, -n), plus(P.from, -1), m) : [], same = before.length === now.length;
  const rows = (A.pages || []).filter((x) => x.i || x.pi), max = ui.aall ? rows.length : 8, cmp = P28(g) && periods(A).before.full, dev = (A.devices || []).filter((x) => x.c), dc = sum(dev, (x) => x.c);
  return `${head}<p class="lede">People who saw this site in an AI Overview or AI Mode.${P.now.c && all.c >= P.now.c ? ` <b>${num(P.now.c)} of ${clicks(all.c)}</b> from Google came from there.` : ""}</p>
    <div class="gtiles g3" role="group" aria-label="Number in the AI answers chart">${["c", "i", "ctr"].map((k) => { const d = delta(k, P.now, P.before); return `<button data-gam="${k}" aria-pressed="${k === m}"><small>${METRICS[k]}</small><b>${show(k, valueOf(P.now, k))}</b><i class="${d?.cls || ""}">${d ? d.text : "&nbsp;"}</i></button>`; }).join("")}</div>
    <div class="gplot">${gscChart(now, same ? before : [], m, { h: 130 })}<div class="gtip" hidden></div></div>
    <div class="legend"><span class="main"><i></i>${day(from)} to ${day(P.to, true)}</span>${same ? `<span class="k4"><i></i>The ${RANGES[n]} before</span>` : ""}</div>
    ${rows.length ? `<table class="mini gtable"><tr><th>Page in AI answers</th><th>Clicks</th><th>Shown</th><th>Rate</th></tr>${rows.slice(0, max).map((x) => `<tr><td>${esc(nameIn("pages", x.k))}</td><td class="num">${num(x.c)} ${cmp ? moved(x) : ""}</td><td class="num">${num(x.i)}</td><td class="num">${x.i ? show("ctr", x.c / x.i) : "–"}</td></tr>`).join("")}</table>
      ${rows.length > max ? `<div class="btns"><button data-gaall>Show all ${rows.length}</button></div>` : ""}` : ""}
    <p class="unknowns">${rows.length ? `Pages: ${day(g.start)} to ${day(g.end)}${cmp ? ", next to the 28 days before" : ""}. One answer can show two pages, so these can add up to more than the total. ` : ""}${dc ? `Clicks by device: ${dev.map((x) => `${nameIn("devices", x.k).toLowerCase()} ${Math.round((100 * x.c) / dc)}%`).join(", ")}. ` : ""}Google doesn't say which questions people asked.</p>`;
}

/** ui: { m: metric, n: days, list, all, am: AI metric, aall }. Buttons carry data-gsm, data-gsn, data-gsl, data-gsall, data-gam and data-gaall. */
export function gscHtml(g, ui = {}) {
  const m = METRICS[ui.m] ? ui.m : "c", n = RANGES[ui.n] ? +ui.n : 28, list = LISTS[ui.list] ? ui.list : "queries";
  if (!g.days?.length) return `<p class="lede">Connected. Google hasn't shown this site in search results yet, or it was just added to Search Console. New numbers take 2 to 3 days.</p>`;
  const P = periods(g, n), now = points(g.days, P.from, P.to, m), before = P.before.full ? points(g.days, plus(P.from, -n), plus(P.from, -1), m) : [];
  const same = before.length === now.length, rows = g[list] || [], max = ui.all ? rows.length : 10;
  const bad = (g.index || []).filter((x) => !x.ok && !MOVED.test(x.state));
  return `<div class="gsn" role="group" aria-label="Period">${Object.entries(RANGES).map(([k, l]) => `<button data-gsn="${k}" aria-pressed="${+k === n}">${l}</button>`).join("")}</div>
    <div class="gtiles" role="group" aria-label="Number in the chart">${Object.entries(METRICS).map(([k, l]) => { const d = delta(k, P.now, P.before); return `<button data-gsm="${k}" aria-pressed="${k === m}"><small>${l}</small><b>${show(k, valueOf(P.now, k))}</b><i class="${d?.cls || ""}">${d ? d.text : "&nbsp;"}</i></button>`; }).join("")}</div>
    <div class="gplot">${gscChart(now, same ? before : [], m)}<div class="gtip" hidden></div></div>
    <div class="legend"><span class="main"><i></i>${day(P.from)} to ${day(P.to, true)}</span>${same ? `<span class="k4"><i></i>The ${RANGES[n]} before</span>` : ""}</div>
    ${P.before.full ? "" : `<p class="unknowns">Google has numbers for this site since ${day(g.days[0][0], true)}, so there is no full period before to compare with yet.</p>`}
    ${P.year.full && n < 365 ? `<p class="unknowns">Same days last year: ${clicks(P.year.c)}, shown ${times(P.year.i)}.</p>` : ""}
    <div class="gsn glist" role="group" aria-label="List">${Object.entries(LISTS).map(([k, l]) => `<button data-gsl="${k}" aria-pressed="${k === list}">${l}</button>`).join("")}</div>
    ${rows.length ? `<table class="mini gtable"><tr><th>${LISTS[list].replace(/ies$/, "y").replace(/(ch)es$/, "$1").replace(/s$/, "")}</th><th>Clicks</th><th>Shown</th><th>Spot</th></tr>${rows.slice(0, max).map((x) => `<tr><td>${esc(nameIn(list, x.k))}</td><td class="num">${num(x.c)} ${P28(g) ? moved(x) : ""}</td><td class="num">${num(x.i)}</td><td class="num">${x.p ?? "–"}</td></tr>`).join("")}</table>
      ${rows.length > max ? `<div class="btns"><button data-gsall>Show all ${rows.length}</button></div>` : ""}<p class="unknowns">${day(g.start)} to ${day(g.end)}${P28(g) ? ", next to the 28 days before" : ""}. Google leaves out rare searches to protect privacy, so these add up to less than the total.</p>` : `<p class="lede">Nothing here yet.</p>`}
    ${aiHtml(g, ui, n)}
    ${g.index?.length ? `<details class="fold"${bad.length ? " open" : ""}><summary>In Google <small>${g.index.filter((x) => x.ok).length} of ${g.index.length} main pages</small></summary><div class="list">${g.index.map((x) => `<div class="factor"><span class="dot ${x.ok ? "s-pass" : MOVED.test(x.state) ? "s-part" : "s-fail"}"></span><div><b>${esc(nameIn("pages", x.u))}</b><small>${esc(x.state || (x.ok ? "In Google" : "Not in Google"))}${x.crawled ? ` · Google visited ${day(x.crawled.slice(0, 10))}` : ""}</small></div></div>`).join("")}</div></details>` : ""}
    ${g.sitemaps ? `<p class="unknowns">${g.sitemaps.length ? g.sitemaps.map((s) => `Sitemap ${esc(pathOf(s.path))}: ${s.errors ? `${s.errors} errors` : "no errors"}${s.read ? `, read ${day(s.read.slice(0, 10))}` : ", not read yet"}`).join(". ") + "." : "No sitemap is submitted in Search Console yet."}</p>` : ""}`;
}
/** Whether the lists' 28 days before are covered, so their changes mean something. */
const P28 = (g) => !!periods(g)?.before.full;

/** Buttons and the pointer readout. set(patch) keeps the choice and redraws. */
export function bindGsc(el, set) {
  el.querySelectorAll("[data-gsm]").forEach((b) => (b.onclick = () => set({ m: b.dataset.gsm })));
  el.querySelectorAll("[data-gsn]").forEach((b) => (b.onclick = () => set({ n: +b.dataset.gsn })));
  el.querySelectorAll("[data-gsl]").forEach((b) => (b.onclick = () => set({ list: b.dataset.gsl, all: false })));
  el.querySelectorAll("[data-gam]").forEach((b) => (b.onclick = () => set({ am: b.dataset.gam })));
  el.querySelectorAll("[data-gaall]").forEach((b) => (b.onclick = () => set({ aall: true })));
  el.querySelectorAll("[data-gsall]").forEach((b) => (b.onclick = () => set({ all: true })));
  el.querySelectorAll(".gchart[data-gp]").forEach((svg) => {
    const ps = JSON.parse(svg.dataset.gp), m = svg.dataset.gm, L = +svg.dataset.gl, R = +svg.dataset.gr, W = svg.viewBox.baseVal.width, tip = svg.parentElement.querySelector(".gtip"), cross = svg.querySelector(".cross");
    const off = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); };
    svg.style.touchAction = "pan-y";
    svg.onpointermove = svg.onpointerdown = (e) => {
      const box = svg.getBoundingClientRect(), u = ((e.clientX - box.left) / box.width) * W, i = Math.max(0, Math.min(ps.length - 1, Math.round(((u - L) / (W - L - R)) * (ps.length - 1)))) || 0, [d, n, v, was] = ps[i];
      const cx = ps.length < 2 ? L + (W - L - R) / 2 : L + (i / (ps.length - 1)) * (W - L - R);
      cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.setAttribute("visibility", "visible");
      tip.innerHTML = `<b>${show(m, v)}</b> ${n > 1 ? `week of ${day(d)}` : day(d)}${was !== undefined ? `<br><span>${show(m, was)} before</span>` : ""}`;
      tip.hidden = false;
      const px = (cx / W) * box.width; tip.style.left = Math.max(0, Math.min(box.width - tip.offsetWidth, px - tip.offsetWidth / 2)) + "px";
    };
    // A finger lifts right after a tap: the readout stays until the next tap or scroll.
    svg.onpointerleave = (e) => e.pointerType !== "touch" && off(); svg.onpointercancel = off;
  });
}

/** The steps to connect, for Settings and Account. The file input has id "gscfile". */
export const connectHtml = (email) => (email ? `<div class="upd"><p><b>Connected.</b> Add this address to each site in Search Console (Settings, Users and permissions, Add user):</p><p class="gmail">${esc(email)}</p>
    <div class="btns"><button id="gsccopy">Copy the address</button><button id="gscnow">Read the numbers now</button><button id="gscoff">Disconnect</button></div></div>`
  : `<p class="lede">See real clicks, how often Google shows each site, and get told when a page drops. Free, about 10 minutes, once for all your sites.</p>
    <details class="fold"><summary>How to connect</summary><ol class="gsteps"><li>Open <a href="https://console.cloud.google.com/apis/library/searchconsole.googleapis.com" target="_blank" rel="noopener">Google Cloud</a>, pick or make a project, and press <b>Enable</b> on the Search Console API.</li>
      <li>Open <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noopener">Service Accounts</a>, press <b>Create service account</b>, name it seo-reader, then Done.</li>
      <li>Open it, then <b>Keys</b>, <b>Add key</b>, <b>Create new key</b>, <b>JSON</b>. A file downloads.</li><li>Pick that file below. Then add the address shown here to each site in Search Console.</li></ol></details>
    <div class="btns"><label class="btn primary">Pick the key file<input id="gscfile" type="file" accept=".json,application/json" hidden></label></div>
    <p class="unknowns">The key stays on this device and can only read. The numbers sync to your other devices. Already use the SEO God Mode skill with Search Console? Its key is the file .config/seo-god-mode/gsc-sa.json in your user folder.</p>`);
