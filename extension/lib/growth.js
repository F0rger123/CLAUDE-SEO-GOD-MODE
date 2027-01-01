/**
 * The complete prompts (extension and Android app): one for the website in general, one for the areas, both in one, one
 * for a single town, one for a single "next move", and one that turns a finished job into a page. Each is built only
 * from what was measured, says what wasn't, and still has a plan when every website check passes.
 * d: { biz: { name, origin, category, services, locations, areas }, scan, audit, area, best, report, gsc, ai, rivals }.
 * Everything but biz may be missing: that part then says what to run.
 */
import { factsOf, GOALS, milesOf, spotOf, spotText } from "./bestareas.js";
import { group } from "./kwcheck.js";
import { fixPrompt, metaFor, RULES } from "./prompts.js";

const day = (iso) => String(iso || "").slice(0, 10);
const list = (xs, max = 6) => xs.slice(0, max).join(", ") + (xs.length > max ? ` and ${xs.length - max} more` : "");
const pathOf = (u) => { try { return new URL(u).pathname; } catch { return u; } };
const townOf = (label) => String(label || "").split(",")[0];

/** Who it's about: the first lines of every prompt. */
function about({ biz }) {
  return `Business: ${biz.name} (${biz.origin})${biz.category ? `, ${biz.category}` : ""}.
Services: ${(biz.services || []).join(", ") || "[CONFIRM: the services it offers]"}. Based in: ${(biz.locations || [])[0] || "[CONFIRM: town]"}.${biz.areas?.length ? ` Says it serves: ${biz.areas.join(", ")}.` : ""}`;
}
/** Failed checks, the most points first. */
function fixesOf(scan) {
  const failed = (scan?.results || []).filter((r) => r.ratio != null && r.ratio < 0.999 && r.cat !== "info");
  const order = scan?.priority?.length ? scan.priority : [...failed].sort((a, b) => (b.gain || 0) - (a.gain || 0)).map((r) => r.id);
  return order.map((id) => failed.find((r) => r.id === id)).filter(Boolean);
}

// ------------------------------------------------------------------ the website
function websiteFacts(d) {
  const { scan, report, gsc, ai } = d, out = [], unknown = [];
  const fixes = fixesOf(scan);
  if (scan) out.push(`WEBSITE CHECKS (${day(scan.page.scannedAt)}: overall ${scan.scores.overall}, SEO ${scan.scores.seo}, answer engines ${scan.scores.aeo}, AI search ${scan.scores.geo})
${fixes.length ? fixes.slice(0, 15).map((r, i) => { const m = metaFor(r, scan.page.platform); return `${i + 1}. ${m.name}${r.gain ? ` [+${r.gain}]` : ""} (${r.tag}: ${r.detail})${r.pages?.length ? `\n   Pages: ${list([...new Set(r.pages)].map(pathOf), 8)}` : ""}\n   Goal: ${m.goal}\n   Guide: ${m.guide}`; }).join("\n") : "Every measured check passes. The technical side isn't what holds this site back, so spend the time on the plan below."}`);
  else unknown.push("the website's checks (press Scan the site)");
  if (report?.rows?.length) {
    const weak = report.rows.filter((r) => group(r.pos) !== "top").sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99)), top = report.rows.filter((r) => group(r.pos) === "top");
    out.push(`KEYWORDS ON GOOGLE (${day(report.t)}, OBSERVED)
${weak.slice(0, 12).map((r) => `- "${r.q}": ${r.pos ? `#${r.pos}` : `not in the top ${r.of || 10}`}, page ${pathOf(r.page)}.${r.top?.length ? ` Above: ${list(r.top.map((t) => t.host), 3)}.` : ""}${r.gaps?.length ? ` Behind on: ${r.gaps.map((g) => g.fix || g.label).join(" ")}` : ""}`).join("\n") || "- Every checked keyword is in the top 3."}${top.length ? `\n- Top 3 already, don't break: ${top.map((r) => `"${r.q}" #${r.pos}`).join(", ")}.` : ""}`);
  } else unknown.push("keyword positions (Keywords, Check positions on Google)");
  if (gsc?.queries?.length) {
    const near = gsc.queries.filter((x) => x.i >= 20 && x.p >= 4 && x.p <= 20).sort((a, b) => b.i - a.i).slice(0, 12), dull = gsc.queries.filter((x) => x.i >= 50 && x.p <= 3.5 && x.c / x.i < 0.02).sort((a, b) => b.i - a.i).slice(0, 6);
    const lost = (gsc.pages || []).filter((x) => x.pc - x.c >= 5).sort((a, b) => b.pc - b.c - (a.pc - a.c)).slice(0, 5);
    out.push(`SEARCH CONSOLE (${gsc.start} to ${gsc.end}, OBSERVED)
Close to the top, shown often (improve the page that already ranks):
${near.map((x) => `- "${x.k}": shown ${x.i} times, average spot ${x.p.toFixed(1)}, ${x.c} clicks${x.u ? `, page ${pathOf(x.u)}` : ""}`).join("\n") || "- none"}
Near the top but hardly clicked (title and description don't sell it):
${dull.map((x) => `- "${x.k}": shown ${x.i} times, ${x.c} clicks${x.u ? `, page ${pathOf(x.u)}` : ""}`).join("\n") || "- none"}${lost.length ? `\nPages losing clicks:\n${lost.map((x) => `- ${pathOf(x.k)}: ${x.pc} to ${x.c}`).join("\n")}` : ""}`);
    const ap = (gsc.ai?.pages || []).filter((x) => x.i).slice(0, 8);
    if (ap.length) out.push(`GOOGLE'S AI ANSWERS (Search Console, ${gsc.start} to ${gsc.end}, OBSERVED; Google doesn't give the questions)
${ap.map((x) => `- ${pathOf(x.k)}: shown ${x.i} times, ${x.c} clicks`).join("\n")}
Keep what these pages answer correct and near the top. Shown often but hardly clicked: add something the answer can't give (real photos, a price for their own case, a quick quote).`);
  } else unknown.push("real clicks and searches (connect Search Console)");
  if (ai?.rows?.length) {
    const miss = ai.rows.filter((r) => !(r.mentioned || []).some((m) => m.origin === d.biz.origin));
    out.push(`AI ANSWERS (ChatGPT, OBSERVED; answers vary between runs)
${miss.length ? miss.slice(0, 8).map((r) => `- "${r.q}": doesn't name ${d.biz.name}.${r.others?.length ? ` It used: ${list(r.others, 4)}.` : ""}`).join("\n") : `- Names ${d.biz.name} for all ${ai.rows.length} questions asked.`}`);
  } else unknown.push("what ChatGPT answers");
  if (d.rivals?.length) out.push(`WHO IT'S UP AGAINST\n${d.rivals.slice(0, 5).map((r) => `- ${r.name}${r.origin ? ` (${r.origin})` : ""}${r.reviews != null ? `, ${r.reviews} Google reviews` : ""}`).join("\n")}\nLook at how their pages are built and what they cover. Never copy their text, photos or claims.`);
  return { out, unknown, fixes };
}
function websitePlan(d, fixes) {
  const svc = (d.biz.services || []).slice(0, 8), rows = d.report?.rows || [];
  return [
    `Look before you change anything. List every page, what it's for and the one search it should answer. Tell me which services have no page of their own and which pages compete for the same search.`,
    ...(fixes.length ? [`Fix the website checks above, in order. Do the safe, factual ones now; ask me before the rest.`] : []),
    `One strong page for each core service${svc.length ? ` (${svc.join(", ")})` : ""}. Improve the page that exists; add one only where there is none. Each says what's included, how it works, how pricing works [CONFIRM], where it's done, what makes it different, real photos of jobs, questions customers ask with short answers, and one clear way to call or book near the top.`,
    ...(rows.some((r) => group(r.pos) !== "top") || d.gsc?.queries?.length ? [`Work through the searches listed above, closest to the top first. For each, pick the one page that should win it, answer the search in its first two sentences, cover what's missing, and link to it from related pages. Rewrite titles only on pages that aren't winning now.`] : []),
    `Show proof. Add a finished job (photos, what was done, the town, how long it took, the result) to a projects section and link it from its service page. Put real reviews, licences, insurance and guarantees where people decide [CONFIRM each].`,
    `Make it easy to quote for AI answers. Under each main question, give a plain answer of one to three sentences, then the detail. Say who the business is, what it does and where in the same words on the homepage, the about page and the LocalBusiness schema.`,
    `Link the pages together: homepage to each service, services to related jobs, jobs back to the service. Keep the sitemap and schema matching what's on the pages.`,
    `Check it as a customer on a phone: can I tell what it does, where, what it costs and how to call within five seconds? Fix what gets in the way.`,
  ];
}

// ------------------------------------------------------------------ the areas
/** The search that gave a town its best spot. */
const bestSearch = (t) => (t.results || []).find((r) => r.q === t.q) || (t.results || [])[0] || null;
/** Businesses above you in a town: the results' businesses, then the map box. */
function aboveIn(t) {
  const r = bestSearch(t), me = r?.list?.find((x) => x.me);
  const site = (r?.list || []).filter((x) => !x.me && !x.x && (!me || x.p < me.p)).slice(0, 5).map((x) => `${x.n || x.w}${x.w && x.n !== x.w ? ` (${x.w})` : ""}`);
  const at = (r?.box || []).findIndex((m) => m.me), box = (r?.box || []).slice(0, at < 0 ? 3 : at).map((m) => `${m.n}${m.r != null ? ` ${m.r}★` : ""}`);
  return { site, box };
}
/** What a town's result means and what to do about it, from where the website and the Google listing each stand. */
export function diagnose(t) {
  if (!t.read) return { state: "unknown", means: "Google couldn't be read there, so this is unknown, not a miss.", act: "Scan the area again before working on it." };
  if (t.rank === 1) return { state: "first", means: "First place.", act: "Leave what works alone. Keep adding finished jobs and reviews from there." };
  if (!t.src) return t.rank ? { state: t.rank <= 3 ? "top" : "low", means: `#${t.rank} on Google Maps; the ordinary Google results couldn't be read.`, act: "Reviews that name the town, a complete Google profile, and a page or finished job from there." }
    : { state: "missing", means: `Not in the ${t.count || 40} places Google Maps lists.`, act: "Make the website clearly relevant to the town first (a real job there), then reviews from customers there." };
  if (t.site && t.site <= 3 && !t.pack) return { state: "top", means: `The website does its job (#${t.site} among businesses). The Google listing isn't in the map box.`, act: "This is about the Google profile, not the website: the right main category, the town in the service area, and new reviews from customers there. Distance counts, so far towns may never show it." };
  if (t.pack && !t.site) return { state: t.rank <= 3 ? "top" : "low", means: `The Google listing shows (#${t.pack} in the map box). The website isn't on page one.`, act: "Give the website something real about this town: a finished job with photos, linked from the homepage and the service page." };
  if (t.site) return { state: t.rank <= 3 ? "top" : "low", means: `The website is #${t.site} among businesses${t.pack ? `, the listing #${t.pack} in the map box` : ", and the listing isn't in the map box"}.`, act: "Strengthen the page that already ranks instead of starting a new one: answer the search at the top, add jobs and photos from there, link to it from the homepage." };
  return { state: "missing", means: `Neither the website nor the Google listing is on page one.${t.maps?.rank ? ` On Google Maps it's #${t.maps.rank}.` : ""}`, act: "Google has no reason yet to connect the business with this town. Start with one real job there on the website, then the service area and reviews." };
}
function townLine(t) {
  const x = diagnose(t), a = aboveIn(t), above = t.rank === 1 ? [] : (a.site.length ? a.site : a.box);
  return `- ${t.label}${t.home ? " (home town)" : t.km != null ? `, ${t.km} km away` : ""}: ${t.rank ? `#${t.rank}` : "not on page one"}. ${x.means}${above.length ? `\n  Above it: ${list(above, 4)}.` : ""}\n  Do: ${x.act}`;
}
function bestLines(d) {
  const { best, area } = d; if (!best?.areas?.length) return "";
  const g = GOALS[best.goal] || GOALS.value;
  return `THE AREAS I WANT MOST (${g.who}, within ${best.miles} miles of ${best.home.label}; US Census Bureau estimates ${best.years})
${best.areas.slice(0, 10).map((a, i) => `${i + 1}. ${a.label} ${a.zip}: ${factsOf(a, best.goal)}. ${milesOf(a)} away. On Google: ${spotText(spotOf(a, area))}. Fit ${a.fit}/100.`).join("\n")}
How to use this: it decides where to work first and which jobs to show, not what the pages say about people. Show the size and quality of work these homes need: larger projects, materials, design help, warranty, tidy crews, financing if offered [CONFIRM each]. Never mention income, home values or what kind of people live there on the website, and don't turn anyone away because of where they live.
`;
}
function areaFacts(d) {
  const { area } = d, read = (area?.towns || []).filter((t) => t.read);
  if (!area) return { text: `${bestLines(d)}WHERE IT RANKS NOW\nNot scanned yet (UNKNOWN). Run Scan the area in SEO God Mode, then copy this prompt again: it will list every town with who is above.\n`, read };
  const of = (s) => read.filter((t) => diagnose(t).state === s).sort((a, b) => (a.rank || 99) - (b.rank || 99) || a.km - b.km);
  const part = (title, xs, max = 12) => (xs.length ? `\n${title}\n${xs.slice(0, max).map(townLine).join("\n")}${xs.length > max ? `\n- and ${xs.length - max} more, further away` : ""}\n` : "");
  const first = of("first");
  return { read, text: `${bestLines(d)}${best2(d)}WHERE IT RANKS NOW (OBSERVED ${day(area.t)}; searched: ${(area.searches || [area.keyword]).map((q) => `"${q} <town>"`).join(", ")}; places count businesses only)
${first.length ? `First place, keep it: ${first.map((t) => t.label).join(", ")}.\n` : ""}${part("CLOSE: second or third, or the website already does its job", of("top"))}${part("SHOWS UP, TOO LOW", of("low"))}${part("DOESN'T SHOW UP", of("missing").sort((a, b) => a.km - b.km))}` };
}
const best2 = (d) => (d.best?.areas?.length ? "\n" : "");
function areaPlan(d, read) {
  const { biz, area, best } = d, want = new Set((best?.areas || []).slice(0, 8).map((a) => a.label.toLowerCase()));
  const work = read.filter((t) => !["first", "unknown"].includes(diagnose(t).state)).map((t) => ({ t, w: (want.has(t.label.toLowerCase()) ? 50 : 0) + (t.rank && t.rank <= 10 ? 30 - t.rank : 0) - t.km / 4 })).sort((a, b) => b.w - a.w).map((x) => x.t);
  const unseen = (best?.areas || []).filter((a) => !spotOf(a, area)).map((a) => a.label);
  const order = [...new Set([...work.map((t) => t.label), ...unseen])].slice(0, 6);
  return [
    `Find what the website already says about each place. Search the pages, titles, schema and sitemap for every town above. List: has its own page, only mentioned, or not there.`,
    `Work in this order${order.length ? `: ${order.join(", ")}` : ", closest towns first"}. Do two towns at a time, then stop and show me.`,
    `For each one, ask me first: jobs done there (what, when, which neighbourhood), photos I can use, a customer who agreed to be quoted, anything local that changes the work (rules, permits, house styles), and whether I want more work there. If I can't give you anything real, don't make a page. Mention the town where it's true and move on.`,
    `If a page for the town exists, improve that one. If not, and I gave you real details, add one page. Put the service and the town in the title and the main heading in natural words. Then: a direct answer (what we do there, how to book), the real job with photos, prices or how pricing works [CONFIRM], local questions with short answers, and a way to call. It must be useful to someone in that town and impossible to reuse for another one. The same page with the town name swapped is a doorway page: against Google's rules, and it can hurt the whole site.`,
    `Connect it: link from the homepage or a "where we work" page and from the matching service page, link back to the service, add it to the sitemap, and add the town to areaServed in the LocalBusiness schema only if it's really served.`,
    `Give me my own list, ready to use: the towns to add as service areas in the Google Business Profile (up to 20), a short Google post for each town with a real job, a review request I can text to customers there that asks them to say what was done and where, and two or three local places that could truly link to us (suppliers' installer lists, a chamber, a club or event we support). Never buy reviews or links.`,
    `Tell me honestly which towns are too far for the map box. Google ranks the map mostly by distance, so for those aim for the ordinary results${(biz.locations || [])[0] ? `. The business is in ${biz.locations[0]}` : ""}.`,
  ];
}
function protect(read, both) {
  const keep = read.filter((t) => t.rank && t.rank <= 3).map((t) => t.label);
  return `PROTECT WHAT WORKS
- Don't delete, rename or move a page, or change the title or main heading of a page that's winning. Add to it.
${keep.length ? `- Top 3 now, so be careful with anything that mentions them: ${list(keep, 15)}.\n` : ""}- Keep the name, address and phone the same everywhere. Don't add an address where there is no real office.${both ? "\n- No redirects and no new domain." : ""}`;
}
const numbered = (xs) => xs.map((x, i) => `${i + 1}. ${x}`).join("\n");
const missing = (xs) => (xs.length ? `NOT MEASURED YET (UNKNOWN, don't guess): ${xs.join("; ")}.\n\n` : "");
const END = "Finish with: what you changed (page by page), what you checked on the live site, and what I still have to do by hand. I'll scan again in SEO God Mode for before and after; rankings usually take a few weeks to move.";
/** Things only the owner can do, from the business audit. */
const byHand = (d) => (d.audit?.levers?.length ? `FOR ME TO DO BY HAND (business audit ${day(d.audit.t)}, score ${d.audit.score ?? "?"}/100)\n${d.audit.levers.slice(0, 6).map((x) => `- ${x.title}: ${x.detail}`).join("\n")}\n\n` : "");

/** The website in general: everything measured about it, and a plan that still helps when every check passes. */
export function websitePrompt(d) {
  const { out, unknown, fixes } = websiteFacts(d);
  return `Make this website bring in more customers from Google and from AI answers (ChatGPT, Google AI Overviews, Perplexity). You have the website's code open.

${about(d)}

${out.length ? out.join("\n\n") + "\n\n" : ""}${missing(unknown)}THE PLAN, IN ORDER
${numbered(websitePlan(d, fixes))}

${protect((d.area?.towns || []).filter((t) => t.read), true)}

${RULES}

${END}`;
}
/** Every town and area: where it ranks, why, and what to do in each. */
export function areasPrompt(d) {
  const { text, read } = areaFacts(d);
  return `Get this business found in more of the towns it wants to work in, on Google and Google Maps, without losing the towns where it already leads. You have the website's code open.

${about(d)}

${text}
THE PLAN, IN ORDER
${numbered(areaPlan(d, read))}

${protect(read)}

${RULES}

${END}`;
}
/** Both in one: the website first, because it helps in every town at once, then the areas. */
export function bothPrompt(d) {
  const { out, unknown, fixes } = websiteFacts(d), { text, read } = areaFacts(d);
  return `Help this business get more customers from Google, Google Maps and AI answers. Two parts: the website first, because it helps everywhere at once, then the areas. You have the website's code open.

${about(d)}

PART 1: THE WEBSITE

${out.length ? out.join("\n\n") + "\n\n" : ""}${missing(unknown)}The plan for part 1:
${numbered(websitePlan(d, fixes))}

PART 2: THE AREAS

${text}
The plan for part 2:
${numbered(areaPlan(d, read))}

${byHand(d)}${protect(read, true)}

${RULES}

Do part 1, show me what changed, then start part 2 with two towns. ${END}`;
}
/** One town (or one best area): everything the scan saw there and exactly what to do. label: "Hanover, PA". */
export function townPrompt(d, label, spot = null) {
  const { biz, area, best } = d, t = area?.towns?.find((x) => x.label.toLowerCase() === String(label).toLowerCase()) || null, town = townOf(label);
  const zips = spot ? [spot] : (best?.areas || []).filter((a) => a.label.toLowerCase() === String(label).toLowerCase());
  const x = t ? diagnose(t) : null, near = !t && zips[0] ? spotOf(zips[0], area) : null;
  const one = (r) => { const kw = r.q.endsWith(` ${label}`) ? r.q.slice(0, -label.length - 1) : r.q;
    return !r.read ? `- "${kw}": not read (${r.why || "unknown"})` : `- "${kw}": website ${r.site ? `#${r.site} among businesses${r.gpos > r.site ? ` (Google result ${r.gpos})` : ""}` : r.list ? "not on page one" : ""}${r.list && r.box ? `, map box ${r.pack ? `#${r.pack}` : r.box.length ? "not in it" : "none shown"}` : r.rank ? `#${r.rank} on Google Maps` : !r.box ? "not listed on Google Maps" : ""}${r.aiNamed ? ", named in the AI answer" : ""}`; };
  const a = t ? aboveIn(t) : { site: [], box: [] }, x1 = x?.state === "first";
  return `${x1 ? `Keep ${biz.name} first on Google in ${label}, and get more out of it` : `Get ${biz.name} to rank ${t?.rank && t.rank <= 10 ? "higher" : ""} on Google and Google Maps in ${label}`.replace("rank  on", "rank on")}. This is about one town only. You have the website's code open.

${about(d)}

WHAT HAPPENS THERE NOW
${t ? `Searched ${day(area.t)} (OBSERVED). Best spot: ${t.rank ? `#${t.rank}` : "not on page one"}.
${(t.results || []).map(one).join("\n") || "- the lists weren't kept"}${t.maps?.read ? `\n- Google Maps: ${t.maps.rank ? `#${t.maps.rank}` : `not in the first ${t.maps.count}`}` : ""}
What it means: ${x.means}
${a.site.length ? `Businesses above it in the results: ${a.site.join(", ")}.\n` : ""}${a.box.length ? `In the map box${t.pack ? " above it" : ""}: ${a.box.join(", ")}.\n` : ""}` : near ? `${label} itself wasn't searched. In ${near.town}, close by: ${near.rank ? `#${near.rank}` : "not on page one"}.\n` : `Not checked yet (UNKNOWN). In SEO God Mode, Best areas to win can check it on Google.\n`}${zips.length ? `The homes there (US Census Bureau estimates${best?.years ? ` ${best.years}` : ""}): ${zips.map((z) => `${z.zip}: ${factsOf(z, best?.goal)}`).join("; ")}. Use this to choose which work to show. Never write about income or home values on the page.\n` : ""}
FIRST, FIND OUT
1. Search the website for "${town}": its own page, a mention, a finished job, the schema, or nothing. Tell me which.
2. Open the top two businesses above it. Note what their page answers that ours doesn't. Don't copy anything.
3. Ask me: jobs done in ${town} (what, when, where in town), photos I can use, a customer I may quote, anything local that changes the work, and how much I want more work there.

THEN
${x1 ? `1. Don't touch the title, heading or address of the page that wins. Add the newest job and answer one more question customers there ask.
2. Use it: link from this page to the services with the best jobs, and to nearby towns that have a page.` : `1. ${x ? x.act : "Give the website one real thing about this town: a finished job with photos, linked from the homepage and the service page."}
2. If a page about ${town} exists, improve it. If there is none and I gave you real details, make one page: the service and ${town} in the title and heading in natural words, what we do there and how to book in the first two sentences, the job with photos, how pricing works [CONFIRM], three to five local questions with short answers, and a way to call. If I have nothing real, don't make it: that would be a doorway page.
3. Link to it from the homepage or "where we work" page and the matching service page. Add it to the sitemap. Add ${town} to areaServed in the LocalBusiness schema if we really serve it.`}
${x1 ? 3 : 4}. Write these for me to use by hand: a Google post about the job in ${town}; a short text asking a customer there for a Google review that says what was done and that it was in ${town}; and whether ${town} should be a service area in the Google profile.

${protect((area?.towns || []).filter((y) => y.read))}

${RULES}

${END}`;
}
/** A finished job turned into a page, a Google post and a review request: the honest way to rank in its town. */
export function jobPrompt(d, { town = "", what = "" } = {}) {
  return `Turn one finished job into a page that helps ${d.biz.name} get found in ${town || "[CONFIRM: town]"}. You have the website's code open.

${about(d)}

The job: ${what || "[CONFIRM: what was done]"}, in ${town || "[CONFIRM: town]"}.

1. Ask me what you need, all at once: what the customer wanted, what was done and with which materials, how long it took, what it cost or a range if I'm happy to say, anything that was tricky, photos (before, during, after), and whether the customer agreed to be named or quoted. Leave out what I don't answer.
2. Look at how the website shows projects now and use the same design. Make one page: a title and heading that say the work and the town in natural words, the result first, then the problem, the work and the details, photos with honest descriptions, and a way to ask for the same. No street address and no customer name without a yes.
3. Link it from the matching service page, from the projects page and from the town's page if there is one. Link back to the service. Add it to the sitemap.
4. Make the photos small enough to load fast on a phone, with descriptions of what they show.
5. Give me, ready to paste: a Google Business Profile post about this job (under 100 words), a text message asking this customer for a review, in my voice, that suggests they mention what was done and the town, and a caption for social media.

${RULES}

${END}`;
}
/** The prompt for one "next move": the exact fix, town or keyword it's about. */
export function movePrompt(m, d) {
  const key = String(m.id || "").split("|").slice(1).join("|") || String(m.id || ""), [kind, ...rest] = key.split(":"), arg = rest.join(":");
  if ((kind === "close" || kind === "best") && arg) return townPrompt(d, arg);
  if (kind === "gone" || kind === "down") return areasPrompt(d);
  const r = kind === "fix" ? d.scan?.results?.find((x) => x.id === arg) : null;
  if (r) return fixPrompt(r, d.scan);
  return `Help me with one thing for this business's place on Google.

${about(d)}

What changed or needs doing (from SEO God Mode): ${m.title}
${m.why}
${m.how ? `Suggested: ${m.how}\n` : ""}
1. Check it first: look at the website's code and the live page, and tell me what you find and what most likely caused it. Say what you can't see from here.
2. Tell me the smallest change that would help, and make the safe, factual part of it.
3. List what I have to do by hand.

${protect((d.area?.towns || []).filter((t) => t.read))}

${RULES}

${END}`;
}
