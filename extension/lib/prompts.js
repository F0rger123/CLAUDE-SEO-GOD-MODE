import { checkById } from "./rubric.js";
import { SITE_CHECKS } from "./siterate.js";
import { guideUrl, REPO, skillCmd } from "./skills.js";
import { potentials } from "./summary.js";

export const RULES = `Rules:
- Use only facts that are already on the site or that I confirm. Write [CONFIRM: ...] for anything you'd have to guess (phone, prices, years, reviews, profile URLs).
- Change only what this fix needs. Keep the design and brand voice.
- Verify before you finish: build/tests pass, then load the live page and confirm it returns HTTP 200 and shows the change.
- If the site is behind Cloudflare or another CDN, do redirects/HTTPS in the CDN settings, not in app code.
- Tag what you report as OBSERVED (measured), INFERRED or UNKNOWN. Don't promise rankings or AI placement.`;

/** Name, why, steps, goal and guide for any result, page-level or whole-site. */
export function metaFor(r, platform = "Unknown") {
  const s = SITE_CHECKS[r.id];
  if (s) return { name: r.name, why: s.why, goal: s.goal, guide: s.guide, steps: [r.tip || s.goal], cmd: "" };
  const c = checkById[r.id];
  return { name: c.name, why: c.why, goal: c.goal, guide: guideUrl(r.id), steps: [...c.steps, ...(c.platform[platform] || [])], cmd: "" };
}

const pagesLine = (r) => (r.pages?.length ? `\nAffected pages (${r.pages.length}): ${[...new Set(r.pages)].slice(0, 15).join(", ")}${r.pages.length > 15 ? ", …" : ""}` : "");
const kitsFor = (scan, id) => (scan.kits || []).filter((k) => k.check === id).map((k) => `\n${k.title}:\n\`\`\`${k.lang}\n${k.body}\n\`\`\``).join("");
const target = (scan) => (scan.mode === "site" ? `the whole site ${scan.page.origin} (${scan.pagesRated} pages checked)` : scan.page.url);

/** Prompt for one failed check. */
export function fixPrompt(result, scan) {
  const { page } = scan;
  const m = metaFor(result, page.platform);
  const cmd = scan.mode === "site" ? "" : skillCmd(result.id, page);
  return `Fix one SEO/AEO/GEO issue on ${target(scan)} (platform detected: ${page.platform}).

Issue: ${m.name}
Evidence (${result.tag}, scanned ${page.scannedAt.slice(0, 16).replace("T", " ")}): ${result.detail}${pagesLine(result)}
Why it matters: ${m.why}
Goal: ${m.goal}

Suggested steps:
${m.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}${kitsFor(scan, result.id)}

Guide for this fix: ${m.guide}${cmd ? `\nTo check it across the whole site with the SEO God Mode skill, run: ${cmd}` : ""}

${RULES}

When done, tell me exactly what changed (files or settings), and I'll scan again with SEO God Mode for before/after proof.`;
}

/** One prompt for every failed check, in priority order. */
export function fixAllPrompt(scan) {
  const failed = scan.results.filter((r) => r.ratio != null && r.ratio < 0.999);
  const order = scan.priority?.length ? scan.priority : [...failed].sort((a, b) => (b.gain || 0) - (a.gain || 0)).map((r) => r.id);
  const ranked = order.map((id) => failed.find((r) => r.id === id)).filter(Boolean);
  if (!ranked.length) return "Nothing to fix: every measured check passed.";
  const { page, scores } = scan;
  return `Improve SEO, AEO (answer engines) and GEO (AI search) for ${target(scan)} (platform: ${page.platform}).
Current scores: overall ${scores.overall}, SEO ${scores.seo}, AEO ${scores.aeo}, GEO ${scores.geo} (SEO God Mode, ${page.scannedAt.slice(0, 10)}).
Potential (estimate): about ${potentials(scan).top5} after the first 5 fixes, up to ${potentials(scan).all} after all of them.

Fix these in order (estimated points gained in brackets). Do the safe, factual ones; ask me before anything that needs facts or account access.
${ranked.map((r, i) => { const m = metaFor(r, page.platform);
  return `\n${i + 1}. ${m.name} [+${r.gain}] — ${r.tag}: ${r.detail}${pagesLine(r).replace("\n", "\n   ")}\n   Goal: ${m.goal}\n   Steps: ${m.steps.join(" ")}\n   Guide: ${m.guide}${kitsFor(scan, r.id)}`; }).join("\n")}

${RULES}

If the SEO God Mode skill is installed (${REPO}), run \`python scripts/rate_site.py ${page.origin}\` (or the seo_rate_site MCP tool) before and after for whole-site proof. Finish with a list of what changed and anything I still need to do by hand (accounts, settings, facts to confirm).`;
}

/**
 * The complete prompt for one business: its website fixes (newest scan), its business audit (Google profile, reviews,
 * listings) and where it ranks on Google Maps town by town (area scan), in one plan. Each part is left out when that
 * scan hasn't been run. The goal: the top spot in the towns where it already shows up, a place in the ones where it
 * doesn't, without losing the towns where it leads. Follows the skill's local SEO workflow (one strong page per
 * service, town pages only with real local proof, the doorway-page test).
 * biz: { name, origin, category, services, locations, areas }. target (optional): an area drawn on the map,
 * { km, label, lat, lng, towns: [{ name, state, km }] }: the plan then puts the towns closest to its centre first.
 */
export function businessPrompt({ biz, scan = null, audit = null, area = null, target = null }) {
  const read = area ? area.towns.filter((t) => t.read) : [];
  const home = area?.home.label || (biz.locations || [])[0] || "";
  const where = (t) => `${t.label}${t.home ? " (home town)" : t.otherState ? " (another state)" : t.otherCounty && t.county ? ` (${t.county})` : ""}, ${t.km} km away`;
  const first = read.filter((t) => t.rank === 1), strong = read.filter((t) => t.rank > 1 && t.rank <= 3), middle = read.filter((t) => t.rank > 3 && t.rank <= 10);
  const weak = read.filter((t) => !t.rank || t.rank > 10).sort((a, b) => a.km - b.km);
  const line = (t) => `- ${where(t)}: ${t.rank ? `#${t.rank}` : `not in the top ${t.count || 20}`}${t.above?.length ? `; ${t.rank ? "above it" : "top"}: ${t.above.join(", ")}` : ""}`;
  const list = (xs) => xs.map(line).join("\n") || "- none";
  const rivals = area ? area.competitors.filter((c) => c.hits?.some((h) => [...strong, ...middle, ...weak].some((t) => t.label === h.town))).slice(0, 8) : [];
  const cats = [...new Set(rivals.map((c) => c.category).filter(Boolean))].slice(0, 5);
  const fixes = scan ? (() => {
    const failed = scan.results.filter((r) => r.ratio != null && r.ratio < 0.999);
    const order = scan.priority?.length ? scan.priority : [...failed].sort((a, b) => (b.gain || 0) - (a.gain || 0)).map((r) => r.id);
    return order.map((id) => failed.find((r) => r.id === id)).filter(Boolean).slice(0, 10);
  })() : [];
  // The drawn area, closest towns first, with the rank the area scan found in each (matched by name).
  const tname = (t) => `${t.name}${t.state ? `, ${t.state}` : ""}`;
  const inCircle = target ? [...target.towns].sort((a, b) => a.km - b.km) : [];
  const rankIn = (t) => read.find((x) => x.name.split(",")[0].trim().toLowerCase() === t.name.toLowerCase());
  const notFirst = inCircle.filter((t) => rankIn(t)?.rank !== 1);
  // Town pages: only the nearer towns where it isn't first are worth one; far ones mostly need the Google profile and reviews.
  const pageTowns = target ? notFirst.slice(0, 5).map((t) => ({ label: tname(t) }))
    : [...strong, ...middle, ...weak].filter((t) => !t.home && t.km <= 40).slice(0, 5);
  const keep = [...first, ...strong];
  const letter = (i) => String.fromCharCode(97 + i);
  let n = 0;
  const step = (text) => `${++n}. ${text}`;
  const steps = [
    step(`Fix the website basics first; they help in every town at once.${fixes.length ? `\n${fixes.map((r, i) => { const m = metaFor(r, scan.page.platform); return `   ${letter(i)}. ${m.name}${r.gain ? ` [+${r.gain}]` : ""} (${r.tag}: ${r.detail}): ${m.goal}`; }).join("\n")}` : scan ? " The newest scan found nothing to fix." : "\n   Scan the site with SEO God Mode first; its fixes go here."}`),
    step(`Say where it works, in the schema and on the pages. Add the towns it really serves to areaServed in the LocalBusiness JSON-LD, keeping what's there. Mention the service area naturally on each service page (a sentence about the area, recent jobs, travel time), not a list of towns in the footer.`),
    step(`One strong page per core service${biz.services?.length ? ` (${biz.services.slice(0, 6).join(", ")})` : ""}, if one is missing. Each says what's included, prices or how pricing works [CONFIRM], the area served, FAQs, and a clear way to call or book.`),
    ...(area || target ? [step(`Town pages only where the business really works and can say something specific. Candidates: ${pageTowns.map((t) => t.label).join(", ") || "none nearby"}. Before writing one, ask me what's true for that town: jobs done there, customer quotes from there, local rules or permits, photos [CONFIRM each]. Skip any town I can't give real details for. A page that's another page with the town name swapped is a doorway page, against Google's rules, and can hurt the whole site.`),
      step(`Link it together: from the homepage and the service pages to each new town page, and from each town page back to the services. Add each new page to the sitemap.`)] : []),
    step(`Tell me what I need to do by hand (I'll do these; you can't):${audit?.levers?.length ? `\n${audit.levers.map((x, i) => `   ${letter(i)}. ${x.title}: ${x.detail} Steps: ${x.steps.join(" ")}`).join("\n")}` : ""}
   ${audit?.levers?.length ? letter(audit.levers.length) + ". " : ""}In the Google Business Profile, ${area ? "add the towns as service areas and " : ""}check the primary category${cats.length ? ` (businesses ranking around it use: ${cats.join(", ")})` : ""}. Ask happy customers for reviews that name the town and the job. Get listed in local directories, chambers and local news. Never buy reviews or offer anything for them.`),
  ];
  const auditOther = (audit?.issues || []).filter((i) => !(audit.levers || []).some((x) => x.title === i.title)).slice(0, 8);
  return `Help ${biz.name} (${biz.origin}${biz.category ? `, ${biz.category}` : ""}) rank higher on Google and in AI answers: ${target ? `the top spot in the towns closest to it inside the area below, nearest first, without losing any town where it already ranks. It's an established business with a live website: improve what's there, don't start over` : area ? "the top spot in the towns where it already shows up, and a place in the ones where it doesn't, without losing any town where it leads" : "more searches, more calls, without losing what already works"}.
Services: ${(biz.services || []).join(", ") || "[CONFIRM: the services it offers]"}. Based in: ${home || "[CONFIRM: town]"}.${biz.areas?.length ? ` Says it serves: ${biz.areas.join(", ")}.` : ""}
From SEO God Mode:${scan ? ` website scan ${scan.page.scannedAt.slice(0, 10)} (overall ${scan.scores.overall}, SEO ${scan.scores.seo}, AEO ${scan.scores.aeo}, GEO ${scan.scores.geo});` : ""}${audit ? ` business audit ${audit.t.slice(0, 10)} (Business Score ${audit.score ?? "?"}/100);` : ""}${area ? ` area scan ${area.t.slice(0, 10)} (Google Maps searched for "${area.keyword}" from ${read.length} towns).` : ""}
${target ? `
THE AREA TO WIN (drawn on a map in SEO God Mode)
A ${target.km} km circle around ${target.label || (inCircle[0] ? tname(inCircle[0]) : "the business")}: ${inCircle.length} towns. Closest first, with its Google Maps rank where the area scan checked it:
${inCircle.slice(0, 15).map((t) => { const r = rankIn(t); return `- ${tname(t)}, ${Math.round(t.km)} km from the centre${r ? `: ${r.rank ? `#${r.rank}` : `not in the top ${r.count || 20}`}` : ""}`; }).join("\n")}${inCircle.length > 15 ? `\n- and ${inCircle.length - 15} more further out` : ""}
` : ""}${area ? `
WHERE IT RANKS NOW ON GOOGLE MAPS (OBSERVED)
First place (keep it):
${list(first)}
Second or third (go for first):
${list(strong)}
Fourth to tenth (into the top 3):
${list(middle)}
Eleventh or lower, or not shown (get on the list):
${list(weak)}
${rivals.length ? `\nWho beats it: ${rivals.map((c) => `${c.name} (${[c.category, c.reviews != null ? `${c.reviews} reviews${c.rating ? ` ${c.rating}★` : ""}` : "", c.scores ? `website ${c.scores.overall}` : "", `in ${c.towns} towns`].filter(Boolean).join(", ")})`).join("; ")}.\n` : ""}` : ""}${auditOther.length ? `
OTHER BUSINESS AUDIT FINDINGS
${auditOther.map((i) => `- ${i.title}: ${i.why}`).join("\n")}
` : ""}
PROTECT WHAT ALREADY WORKS
- Don't delete, rename or move any page, and don't change the web address, title or main heading of the homepage or a main service page. Add to pages; don't rewrite what's there.
${keep.length ? `- Keep every mention of the towns where it's top 3 (${keep.map((t) => t.label).join(", ")}). New towns go next to them, never in place of them.\n` : ""}- Keep the business name, address and phone exactly as they are everywhere. Don't add an address in a town where the business has no real office.
- No redirects, no new domain, no removing schema that's there. Add to the LocalBusiness schema; don't replace it.

THE PLAN, IN ORDER
${steps.join("\n")}

GOOD TO KNOW
- Google Maps ranks a business mostly by how close it is to the person searching, then by how relevant and well known it is.${area ? ` Towns far from ${home} are the hardest; there the website helps mostly in the normal results under the map, and reviews and the Google profile help the map.` : ""}
- Work in steps: the first three, then ${area ? "town pages one or two at a time" : "the rest"}.

${RULES}

Finish with a list of what you changed (pages, schema, links) and what I still need to do by hand. Then I'll scan again in SEO God Mode${area ? " and run Scan the area in 4 to 6 weeks to check each town" : ""}, for before and after.`;
}

/** The ranking plan from an area scan: the complete prompt with the area scan (and the site scan when there is one). */
export const areaPrompt = ({ biz, area, scan = null, audit = null }) => businessPrompt({ biz, area, scan, audit });

// Where things are in the common website builders, so the plain-English prompt can point the way.
const BUILDERS = {
  Wix: "Wix (the Wix editor and its SEO settings: Dashboard › Marketing & SEO, and each page's SEO Basics in the Pages menu; custom code under Settings › Custom Code)",
  Squarespace: "Squarespace (Pages panel › the gear on each page › SEO; site-wide under Marketing › SEO; code under Settings › Advanced › Code Injection)",
  WordPress: "WordPress (the page editor, Settings, and an SEO plugin such as Yoast or Rank Math if one is installed)",
  Shopify: "Shopify (Online Store › Preferences for the home page, each page's 'Search engine listing' section, and Online Store › Themes › Edit code only if needed)",
  Webflow: "Webflow (the Designer, each page's settings for SEO, and Site settings › Custom code)",
};

/**
 * A prompt in plain English for someone who doesn't code: a site built with Wix, Squarespace, WordPress or another
 * builder, or by hand. It asks the AI to walk the person through each fix in their builder, one click at a time. It
 * starts with a line for the site owner, so it can be sent to them as is. Takes what's been scanned: the website
 * scan, the business audit and the area scan, each optional.
 */
export function plainPrompt({ biz, scan = null, audit = null, area = null }) {
  const platform = scan?.page.platform || "Unknown";
  const built = BUILDERS[platform] ? `My website is built with ${BUILDERS[platform]}.`
    : platform !== "Unknown" ? `My website is custom-built (it uses ${platform}). Ask me whether I edit it myself or someone made it for me, and tailor every step to that.`
    : `I'm not sure how my website was built. First, ask me: was it made with a website builder (Wix, Squarespace, GoDaddy, Weebly, WordPress), by someone for me, or by hand as HTML files? If I don't know, tell me how to find out. Then tailor every step to that.`;
  const failed = scan ? scan.results.filter((r) => r.ratio != null && r.ratio < 0.999 && r.cat !== "info") : [];
  const order = scan?.priority?.length ? scan.priority : [...failed].sort((a, b) => (b.gain || 0) - (a.gain || 0)).map((r) => r.id);
  const fixes = order.map((id) => failed.find((r) => r.id === id)).filter(Boolean).slice(0, 8);
  const towns = area ? area.towns.filter((t) => t.read && (!t.rank || t.rank > 3)).sort((a, b) => a.km - b.km).slice(0, 6) : [];
  const top = area ? area.towns.filter((t) => t.read && t.rank && t.rank <= 3) : [];
  const lv = audit?.levers || [];
  return `(For the owner of ${biz.name}: paste everything below into an AI chat assistant (whichever one you use). It'll walk you through each fix, one step at a time.)

Hi! I'd like help getting more people to find my business on Google and in AI answers like ChatGPT. I'm not a programmer, so please keep it simple. ${built}

How I'd like you to help:
- One fix at a time. For each: say in one or two sentences what it is and why it helps, then tell me exactly where to click and what to type. Wait for me to say "done" before the next one.
- If a step needs code, give me the exact text to copy and tell me exactly where to paste it. If my website builder can't do something, say so and give me the next best option.
- Ask me for any fact you'd need (phone number, prices, years in business, towns I serve). Never make one up.
- Don't change my design or delete anything, and don't change my page addresses.

About my business: ${biz.name}, ${biz.origin}${biz.category ? `, ${biz.category}` : ""}${(biz.locations || [])[0] ? `, based in ${biz.locations[0]}` : ""}.${biz.services?.length ? ` What I offer: ${biz.services.slice(0, 8).join(", ")}.` : ""}
${scan ? `A free checker (SEO God Mode) rated my website ${scan.scores.overall} out of 100 on ${scan.page.scannedAt.slice(0, 10)} (Google ${scan.scores.seo}, answer engines ${scan.scores.aeo}, AI search ${scan.scores.geo}).` : ""}
${fixes.length ? `
WEBSITE FIXES, MOST IMPORTANT FIRST
${fixes.map((r, i) => { const m = metaFor(r, platform); return `${i + 1}. ${m.name}
   What it found: ${r.detail}
   Why it matters: ${m.why}
   Done when: ${m.goal}${r.pages?.length ? `\n   Pages: ${[...new Set(r.pages)].slice(0, 6).join(", ")}${r.pages.length > 6 ? " and more" : ""}` : ""}`; }).join("\n")}
` : scan ? "\nThe website check found nothing big to fix. Help me with the steps below.\n" : ""}${lv.length ? `
OUTSIDE THE WEBSITE (from a check of my Google profile, reviews and listings)
${lv.map((x, i) => `${i + 1}. ${x.title}: ${x.detail}`).join("\n")}
` : ""}${towns.length ? `
NEARBY TOWNS WHERE I DON'T SHOW UP NEAR THE TOP OF GOOGLE MAPS
${towns.map((t) => `- ${t.label}: ${t.rank ? `#${t.rank}` : "not in the top 20"}`).join("\n")}
${top.length ? `I'm already in the top 3 in ${top.map((t) => t.label).join(", ")}: please don't change anything that could hurt that.\n` : ""}Help me show up in these towns: mention them naturally on my pages where I really work there, add them to my Google Business Profile's service area, and get reviews from customers there. Only write a page for a town if I can tell you real jobs or details from there.
` : ""}
When we're done, give me a short checklist of what we changed and anything left for me to do. Please don't promise rankings, and never suggest buying reviews or links.`;
}
