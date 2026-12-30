/**
 * Your biggest competitors: who they are, what they do that you don't, and what to do to pass them.
 * Shared by the extension and the Android app.
 *  - bigRivals: picks them from the area map, the business audit and the ones you track, with the reason for each.
 *  - beatPlan: everything already measured, side by side: towns, reviews, website checks, services.
 *  - studyRival: reads both sitemaps (the pages they have and you don't) and searches Google for other websites that
 *    link to them or list them, opens those pages to check the link is really there, and leaves out the ones you have.
 * Google has no full list of anyone's links and neither does this: it's what Google shows for a few searches, so it says
 * "found", never "all". Self-made pages on free site builders are marked, not recommended: Google counts them as spam.
 */
import { fetchPage, notABusiness, sameDomain, terms } from "./compete.js";
import { KINDS, kindOf, linksTo } from "./mentions.js";
import { sitemapPaths } from "./rivals.js";

const DAY = 864e5;
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const flat = (s) => String(s || "").toLowerCase().replace(/&amp;/g, "&").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const bare = (s) => flat(s).replace(/\b(llc|inc|co|corp|company|ltd)\b/g, " ").replace(/\s+/g, " ").trim();
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const some = (xs, n = 3) => (xs.length > n ? `${xs.slice(0, n).join(", ")} and ${xs.length - n} more` : xs.join(", "));

// ---------------------------------------------------------------- who they are
/** Is it above you in this town: in the map box or list, or its website before yours in the results the town's spot comes from. */
function aboveIn(t, c) {
  if ((t.above || []).includes(c.name)) return true;
  const h = hostOf(c.origin), r = t.src && t.rank !== 1 && h ? (t.results || []).find((x) => x.read && x.q === t.q) : null, me = r?.list?.find((x) => x.me);
  return !!r?.list?.some((x) => !x.me && !x.x && x.w === h && (!me || x.p < me.p));
}
/**
 * The biggest competitors, biggest first: [{ name, origin, tracked, size, why: [..], above: [towns], reviews, rating, scores, services }].
 * tracked: [{ origin, name }] linked as competitors. not: website origins or names you said aren't competitors.
 */
export function bigRivals({ origin, area = null, audit = null, tracked = [], not = [], own = [] }, max = 5) {
  const out = new Map(), skip = new Set([...not, ...own].map((x) => hostOf(x) || bare(x)));
  const get = (c) => {
    const h = hostOf(c.origin), n = bare(c.name);
    if ((!h && !n) || (h && (sameDomain(c.origin, origin) || skip.has(h))) || skip.has(n)) return null;
    const had = [...out.values()].find((x) => (h && hostOf(x.origin) === h) || (n && bare(x.name) === n && (!h || !x.origin)));
    if (had) { had.origin ||= c.origin || null; return had; }
    const x = { name: c.name || h, origin: c.origin || null, tracked: false, size: 0, why: [], above: [], reviews: null, rating: null, scores: null, services: [], pages: null };
    out.set(h || n, x); return x;
  };
  const towns = (area?.towns || []).filter((t) => t.read);
  for (const c of area?.competitors || []) {
    const x = get(c); if (!x) continue;
    x.above = towns.filter((t) => aboveIn(t, c)).map((t) => t.label);
    x.towns = c.towns; x.best = c.best; x.km = c.km;
    x.reviews = c.reviews ?? x.reviews; x.rating = c.rating ?? x.rating; x.scores = c.scores || x.scores;
    // Above you is what costs you customers; showing up a lot comes next.
    x.size += 6 * x.above.length + 2 * (c.towns || 0) + Math.max(0, 11 - (c.best || 99)) / 2;
    if (x.above.length) x.why.push(`Above you in ${x.above.length} of ${plural(towns.length, "town")}`);
    else if (c.towns) x.why.push(`Shows up in ${plural(c.towns, "town")}, best #${c.best}`);
  }
  for (const c of audit?.competitors || []) {
    const x = get(c); if (!x) continue;
    x.scores ||= c.scores; x.services = c.services || []; x.pages = c.pages ?? null; x.km ??= c.km;
    x.reviews ??= c.pack?.reviews ?? c.reviews ?? null; x.rating ??= c.pack?.rating ?? c.rating ?? null;
    x.size += c.position ? Math.max(1, 11 - c.position) : 3; if (c.pack) x.size += 5;
    if (!x.why.length) x.why.push(c.position ? `#${c.position} on Google for what you do` : "In Google's map box for what you do");
  }
  for (const c of tracked) { const x = get(c); if (!x) continue; x.tracked = true; x.name = c.name || x.name; x.size += 4; if (!x.why.length) x.why.push("You track it"); }
  const list = [...out.values()].filter((x) => x.size > 0);
  for (const x of list) { x.size += Math.log10((x.reviews || 0) + 1) * 2; if (x.reviews != null) x.why.push(`${x.reviews.toLocaleString("en-US")} Google reviews`); }
  return list.sort((a, b) => b.size - a.size).slice(0, max);
}

/** The ones to ask about: big, with a website, and none tracked yet. */
export const askAbout = (list, tracked) => (tracked.length ? [] : list.filter((x) => x.origin).slice(0, 3));

// ---------------------------------------------------------------- how to pass them
const mineOf = (area, audit) => {
  const v = Math.max(-1, ...(area?.towns || []).flatMap((t) => [...(t.results || []), ...(t.maps?.results || [])]).flatMap((r) => r.list || []).filter((p) => p.me && p.v != null).map((p) => p.v));
  return { reviews: v >= 0 ? v : audit?.me?.reviews ?? null, rating: audit?.me?.rating ?? null };
};
/**
 * What this competitor does better, worst first: [{ what, them, you, how }], and where you are already ahead: [text].
 * scan / theirs: the last full website scans (theirs only when it's tracked or was rated here).
 */
export function beatPlan(x, { area = null, audit = null, scan = null, theirs = null, study = null } = {}) {
  const ahead = [], you = [], me = mineOf(area, audit);
  const add = (weight, what, them, mine, how) => ahead.push({ weight, what, them, you: mine, how });
  if (x.above?.length) add(90, "Google spots", `Above you in ${some(x.above, 4)}`, "Below them there", "Start with the town nearest you: ask customers there for a review that says the town and the job, and add a finished job there to your site with your own photos.");
  if (x.reviews != null && me.reviews != null) {
    if (x.reviews > me.reviews) add(x.reviews >= me.reviews * 2 ? 85 : 60, "Google reviews", String(x.reviews), String(me.reviews), `${x.reviews - me.reviews} more to catch up. Text your review link to every customer the day the job is done. Never pay for reviews.`);
    else you.push(`More Google reviews (${me.reviews} to ${x.reviews})`);
  }
  if (x.rating != null && me.rating != null && x.rating - me.rating >= 0.2) add(55, "Star rating", `${x.rating}★`, `${me.rating}★`, "Answer every review, the bad ones first, and fix what they complain about.");
  if (scan?.results && theirs?.results && scan.rubricVersion === theirs.rubricVersion) {
    const mine = Object.fromEntries(scan.results.map((r) => [r.id, r]));
    const gaps = theirs.results.filter((r) => { const m = mine[r.id]; return m && r.ratio != null && m.ratio != null && r.ratio - m.ratio >= 0.2; }).sort((a, b) => (mine[b.id].gain || 0) - (mine[a.id].gain || 0));
    for (const r of gaps.slice(0, 4)) add(40 + Math.min(15, (mine[r.id].gain || 0) * 5), r.name, "Has it", mine[r.id].ratio ? "Partly" : "Missing", mine[r.id].tip || "");
  }
  const my = scan?.scores?.overall ?? audit?.me?.scores?.overall ?? null, his = theirs?.scores?.overall ?? x.scores?.overall ?? null;
  if (my != null && his != null) { if (his > my) add(50, "Website score", String(his), String(my), "Open Top fixes on your site: each one shows how many points it gives back."); else you.push(`Better website score (${my} to ${his})`); }
  const have = new Set((audit?.me?.services || []).flatMap((s) => terms(typeof s === "string" ? s : s.phrase || s.name || "")));
  const offers = have.size ? (x.services || []).filter((s) => terms(s).some((w) => !have.has(w))) : [];
  if (offers.length) add(45, "Services on their site", some(offers, 4), "Not on yours", "If you do any of these, give it its own page. Skip the ones you don't do.");
  if (study?.pages?.gap?.length) add(58, "Pages you don't have", some(study.pages.gap.map((g) => g.label), 4), `${study.pages.mine} pages to their ${study.pages.theirs}`, "Pick the towns and services you really cover and write a better page for each, with your own jobs, photos and prices. Don't make near-copies of one page for every town.");
  const links = (study?.links?.gap || []).filter((l) => l.links === true && !l.junk);
  if (links.length) add(65, "Links from other websites", some(links.map((l) => l.host), 4), "Not found for you", "Open each one below: join, ask, or offer the same thing.");
  else if (study?.links?.read) you.push("No links found for them that you don't have");
  return { ahead: ahead.sort((a, b) => b.weight - a.weight), you };
}

// ---------------------------------------------------------------- what they're doing: pages and links
const PLAIN = /(^|\/)(about|contact|privacy|terms|blog|news|careers?|jobs|gallery|galleries|portfolio|reviews?|testimonials|faqs?|quote|estimate|free-estimate|thank-you|sitemap|author|category|tag|team|login|cart|account|home|index|services?|service-areas?|areas|locations?|projects?|work|our-work|financing|warranty)\/?$/i;
const POST = /\/(blog|news|posts?|articles?|author|category|tag|20\d\d)\//i;
const labelOf = (p) => { const s = decodeURIComponent(p.replace(/\/+$/, "").split("/").pop() || "").replace(/\.[a-z]{2,5}$/i, "").replace(/[-_]+/g, " ").trim(); return s ? s[0].toUpperCase() + s.slice(1) : ""; };
/** Their service and town pages with a subject none of your pages has. paths: from sitemapPaths (null: couldn't be read). */
export function pageGap(theirs, mine, { name = "", max = 12 } = {}) {
  if (!theirs || !mine) return null;
  const own = mine.map((p) => new Set(terms(p.replace(/[-_/]+/g, " ")))), skip = new Set(terms(name)), seen = new Set(), gap = [];
  for (const p of theirs) {
    if (p === "/" || PLAIN.test(p) || POST.test(p + "/")) continue;
    const t = terms(labelOf(p)).filter((w) => !skip.has(w)), key = [...t].sort().join(" ");
    if (!t.length || t.length > 8 || seen.has(key)) continue; seen.add(key);
    if (own.some((o) => t.filter((w) => o.has(w)).length >= Math.max(1, Math.ceil(t.length * 0.75)))) continue;
    gap.push({ path: p, label: labelOf(p) });
  }
  return { theirs: theirs.length, mine: mine.length, gap: gap.slice(0, max), more: Math.max(0, gap.length - max) };
}

// Free page builders and copy-anything sites: a link there is one they made themselves.
const SELF_MADE = /(^|\.)(simdif|weebly|wixsite|wordpress|blogspot|tumblr|medium|ranker|jimdo\w*|strikingly|webnode|godaddysites|square|squarespace|site123|ucraft|telegra|contractorplus|pages|netlify|vercel|github|s3\.amazonaws|amazonaws)\.[a-z.]+$|^sites\.google\.com$/i;
const SKIP = /(^|\.)(google|gstatic|bing|duckduckgo|yahoo|baidu|wikipedia|amazon|ebay|indeed|glassdoor|ziprecruiter|similarweb|semrush|ahrefs|whois|builtwith)\.[a-z.]+$/i;
const CHAMBER = /chamber|mainstreet|main-street|downtown|bni|rotary|association|builders/i;
const MAKER = /dealer|contractor-?(profile|locator|directory)|installer|find-a|locator|locations?\/|partner|certified/i;

/** The searches: pages naming the business in its town, and pages showing its web address. Not its own site. */
export function linkSearches(b) {
  const h = hostOf(b.origin), town = String(b.town || "").split(",")[0].trim(), n = String(b.name || "").replace(/"/g, "");
  return [n && `"${n}"${town ? ` ${town}` : ""} -site:${h}`, `"${h}" -site:${h}`].filter(Boolean);
}
/** One entry per website that names this business in the results: [{ url, host, title, kind, junk }]. */
export function readLinks(serps, b) {
  const seen = new Map(), n = ` ${bare(b.name)} `, h0 = hostOf(b.origin);
  for (const s of serps) for (const o of s?.organic || []) {
    const h = hostOf(o.url), text = `${o.title} ${o.snippet || ""}`;
    if (!h || seen.has(h) || SKIP.test(h) || sameDomain(o.url, b.origin)) continue;
    if (!(n.trim() && ` ${bare(text)} `.includes(n)) && !text.toLowerCase().includes(h0)) continue;
    seen.set(h, { url: o.url, host: h, title: o.title || h, kind: kindOf(o.url), junk: SELF_MADE.test(h), links: null });
  }
  return [...seen.values()];
}
/** How to get the same link. */
export function howToGet(l) {
  if (l.junk) return "A page they made themselves on a free site. Google counts these as spam: don't copy it.";
  if (CHAMBER.test(l.host)) return "A local group or chamber. Join or sponsor it and ask for a link in its member list.";
  if (MAKER.test(l.url)) return "A supplier's dealer or contractor list. If you use its products, ask to be listed.";
  if (l.kind === "news") return "Local news. Offer them a story: a big job, a charity job or a seasonal tip.";
  if (["reviews", "directory", "social"].includes(l.kind)) return "A listing site. Add yours, with the same name, address and phone as on Google.";
  if (/\.org$/i.test(l.host)) return "A nonprofit or group. Join, sponsor or help out, and ask for a link on its supporters page.";
  return "Open it to see why it links to them, then offer the same: a guest tip, a finished job, a partnership.";
}

/**
 * Read what a competitor does. me / x: { name, origin, town }. search(qs): [{ q, serp }] in the same order.
 * Returns { t, pages, links: { theirs, mine, gap, read, blocked } }; a part that couldn't be read is null.
 */
export async function studyRival(x, me, { search, onProgress = () => {}, fetcher = fetchPage, sitemap = sitemapPaths, maxOpen = 10, now = Date.now() } = {}) {
  onProgress(`Reading ${hostOf(x.origin)}'s pages…`);
  const [a, b] = await Promise.all([sitemap(x.origin).catch(() => null), sitemap(me.origin).catch(() => null)]);
  const pages = pageGap(a, b, { name: x.name });
  let links = null;
  if (search) {
    const q1 = linkSearches(x), q2 = linkSearches(me);
    onProgress(`Looking for websites that link to ${x.name}…`);
    const got = await search([...q1, ...q2]), ok = (s) => s && !s.blocked && Array.isArray(s.organic);
    const serps = [...q1, ...q2].map((_, i) => got[i]?.serp || null), s1 = serps.slice(0, q1.length).filter(ok), s2 = serps.slice(q1.length).filter(ok);
    // Yours couldn't be read: nothing can be called missing for you.
    if (s1.length && s2.length) {
      const theirs = readLinks(s1, x), mine = readLinks(s2, me), have = new Set(mine.map((m) => m.host));
      let gap = theirs.filter((l) => !have.has(l.host));
      const rank = (l) => (l.junk ? 9 : { news: 1, other: 0, directory: 2, reviews: 3, social: 4 }[l.kind] ?? 5);
      gap.sort((p, q) => rank(p) - rank(q));
      onProgress(`Checking ${Math.min(maxOpen, gap.length)} of those pages…`);
      const open = gap.filter((l) => !l.junk && l.kind !== "social").slice(0, maxOpen), todo = [...open];
      await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length) {
        const l = todo.shift(), res = await fetcher(l.url, 12000).catch(() => null);
        if (!res?.html || res.status !== 200) continue;
        l.links = linksTo(res.html, res.finalUrl || l.url, x);
        // The same page links to you too (a list of members, say): not a gap.
        if (linksTo(res.html, res.finalUrl || l.url, me) === true) l.both = true;
      } }));
      gap = gap.filter((l) => !l.both).slice(0, 20).map(({ both, ...l }) => ({ ...l, how: howToGet(l) }));
      links = { theirs: theirs.length, mine: mine.length, gap, read: true };
    }
  }
  return { t: new Date(now).toISOString(), pages, links };
}

// ---------------------------------------------------------------- on screen
const KIND = (l) => (l.junk ? "Self-made page" : l.links === true ? `Links to them · ${KINDS[l.kind] || "Website"}` : l.links === false ? `Names them, no link · ${KINDS[l.kind] || "Website"}` : `${KINDS[l.kind] || "Website"}, link not checked`);
const link = (u) => (/^https?:\/\//i.test(String(u || "")) ? esc(u) : "#");
/**
 * The biggest-competitors block. ctx(x) gives { scan, theirs, study } for a competitor. Buttons carry data-br-track,
 * data-br-not, data-br-study and data-br-copy with the competitor's index.
 */
export function bigRivalsHtml(list, base, ctx, { canStudy = true, busy = null, open = null, now = Date.now() } = {}) {
  if (!list.length) return "";
  return `<h2 class="sec">Your biggest competitors <small>${list.length}</small></h2>
    <div class="ba-issues">${list.map((x, i) => {
      const c = ctx(x), p = beatPlan(x, { ...base, ...c }), st = c.study, old = st && now - Date.parse(st.t) > 30 * DAY, gap = st?.links?.gap || [];
      return `<details class="ba-issue br" data-br="${esc(x.origin || x.name)}" ${open === (x.origin || x.name) ? "open" : ""}><summary><span class="dot ${p.ahead.length > 2 ? "s-fail" : p.ahead.length ? "s-part" : "s-pass"}"></span><b>${esc(x.name)}</b><small>${esc(x.why.join(" · "))}</small></summary><div class="pad">
        ${p.ahead.length ? `<b>Where they're ahead, and what to do</b><ol>${p.ahead.map((a) => `<li><b>${esc(a.what)}:</b> ${esc(a.them)}${a.you ? ` <span class="muted">(you: ${esc(a.you)})</span>` : ""}${a.how ? `<br>${esc(a.how)}` : ""}</li>`).join("")}</ol>` : `<p>Nothing measured so far where they're ahead.${st || !x.origin ? "" : " See what they do to check their pages and links."}</p>`}
        ${p.you.length ? `<p><b>You're ahead on:</b> ${esc(p.you.join("; "))}.</p>` : ""}
        ${st ? `${st.pages ? (st.pages.gap.length ? `<details class="fold"><summary>Pages they have and you don't <small>${st.pages.gap.length + st.pages.more}</small></summary><div class="pad"><ul>${st.pages.gap.map((g) => `<li><a href="${link(x.origin + g.path)}" target="_blank" rel="noopener">${esc(g.label)}</a></li>`).join("")}</ul></div></details>` : "") : `<p class="unknowns">Their page list or yours couldn't be read, so pages weren't compared.</p>`}
          ${!st.links ? `<p class="unknowns">Google couldn't be read, so links weren't compared.</p>` : gap.length ? `<details class="fold"><summary>Links and listings they have <small>${gap.length}</small></summary><div class="pad"><ul>${gap.map((l) => `<li><a href="${link(l.url)}" target="_blank" rel="noopener">${esc(l.host)}</a> <span class="muted">${esc(KIND(l))}</span><br>${esc(l.how)}</li>`).join("")}</ul></div></details>` : ""}
          <p class="unknowns">Read ${esc(new Date(st.t).toLocaleDateString("en-US", { month: "short", day: "numeric" }))}${old ? ", over a month ago" : ""}. Links are the ones Google showed for a few searches, not every link they have.</p>` : ""}
        <div class="btns">${x.origin && canStudy ? `<button class="needsweb${st && !old ? "" : " primary"}" data-br-study="${i}" ${busy ? "disabled" : ""}>${st ? "Read again" : "See what they do"}</button>` : ""}${p.ahead.length ? `<button data-br-copy="${i}">Copy plan</button>` : ""}${x.tracked ? "" : `${x.origin ? `<button data-br-track="${i}">Track</button>` : ""}<button data-br-not="${i}">Not a competitor</button>`}</div>
        ${x.origin ? "" : `<p class="unknowns">Google shows no website for them, so only their Google spot and reviews can be compared.</p>`}</div></details>`;
    }).join("")}</div>${busy ? `<p class="qd-note" id="brprog"><span class="sweep mini"></span>${esc(busy)}</p>` : ""}`;
}

/** The plan as a prompt to paste into an assistant. */
export function beatPrompt(me, x, base, c) {
  const p = beatPlan(x, { ...base, ...c }), gap = (c.study?.links?.gap || []).filter((l) => !l.junk);
  return `Help ${me.name} (${me.origin}) pass its competitor ${x.name}${x.origin ? ` (${x.origin})` : ""} on Google.
Why it counts as a big competitor (OBSERVED): ${x.why.join("; ")}.

Where they're ahead (OBSERVED), most important first:
${p.ahead.map((a, i) => `${i + 1}. ${a.what}: ${a.them} (us: ${a.you || "–"}). ${a.how}`).join("\n")}
${p.you.length ? `\nAlready ahead, keep it: ${p.you.join("; ")}.\n` : ""}${c.study?.pages?.gap?.length ? `\nPages they have and we don't:\n${c.study.pages.gap.map((g) => `- ${g.label}: ${x.origin}${g.path}`).join("\n")}\n` : ""}${gap.length ? `\nWebsites that link to or list them and weren't found for us:\n${gap.map((l) => `- ${l.host} (${KIND(l)}): ${l.url}. ${l.how}`).join("\n")}\n` : ""}
Do the website work now, and give me a short list of what only I can do (reviews, memberships, asking for links).
Rules: only services and towns we really cover; use facts on our site or that I confirm, and write [CONFIRM: ...] for the rest. Never copy their text, photos, reviews or claims. Never buy links or make pages on free sites just for a link. Verify the live site after each change. Don't promise rankings.`;
}
