import { checkById } from "./rubric.js";
import { SITE_CHECKS } from "./siterate.js";
import { guideUrl, REPO, skillCmd } from "./skills.js";
import { potentials } from "./summary.js";

const RULES = `Rules:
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
 * One prompt to rank in more of the towns the area scan searched, without losing the towns where the business already
 * ranks. biz: { name, origin, category, services, locations, areas }; area: a saved area scan; scan: the site's newest
 * scan or null. Follows the skill's local SEO workflow (one strong page per service, town pages only with real local
 * proof, the doorway-page test).
 */
export function areaPrompt({ biz, area, scan = null }) {
  const read = area.towns.filter((t) => t.read);
  const where = (t) => `${t.label}${t.home ? " (home town)" : t.otherState ? " (another state)" : t.otherCounty && t.county ? ` (${t.county})` : ""}, ${t.km} km away`;
  const strong = read.filter((t) => t.rank && t.rank <= 3), middle = read.filter((t) => t.rank > 3 && t.rank <= 10);
  const weak = read.filter((t) => !t.rank || t.rank > 10).sort((a, b) => a.km - b.km);
  const line = (t) => `- ${where(t)}: ${t.rank ? `#${t.rank}` : `not in the top ${t.count || 20}`}${t.above?.length ? `; ranking above: ${t.above.join(", ")}` : ""}`;
  const rivals = area.competitors.filter((c) => c.hits?.some((h) => [...middle, ...weak].some((t) => t.label === h.town))).slice(0, 8);
  const cats = [...new Set(rivals.map((c) => c.category).filter(Boolean))].slice(0, 5);
  const fixes = scan ? (() => {
    const failed = scan.results.filter((r) => r.ratio != null && r.ratio < 0.999);
    const order = scan.priority?.length ? scan.priority : failed.sort((a, b) => (b.gain || 0) - (a.gain || 0)).map((r) => r.id);
    return order.map((id) => failed.find((r) => r.id === id)).filter(Boolean).slice(0, 8);
  })() : [];
  // Town pages: only the nearer weak and middle towns are worth one; far ones mostly need the Google profile and reviews.
  const pageTowns = [...middle, ...weak].filter((t) => !t.home && t.km <= 40).slice(0, 5);
  return `Help ${biz.name} (${biz.origin}${biz.category ? `, ${biz.category}` : ""}) show up in more of the towns it serves, without losing the towns where it already ranks.
Data: SEO God Mode area scan, ${area.t.slice(0, 10)}. Google Maps was searched for "${area.keyword}" from ${read.length} towns around ${area.home.label}.${scan ? ` Website scores: overall ${scan.scores.overall}, SEO ${scan.scores.seo}, AEO ${scan.scores.aeo}, GEO ${scan.scores.geo}.` : ""}
Services: ${(biz.services || []).join(", ") || "[CONFIRM: the services it offers]"}. Based in: ${(biz.locations || [])[0] || area.home.label}.${biz.areas?.length ? ` Says it serves: ${biz.areas.join(", ")}.` : ""}

WHERE IT RANKS NOW (OBSERVED)
Strong, top 3 (protect these):
${strong.map(line).join("\n") || "- none"}
Close, 4 to 10 (push these up first):
${middle.map(line).join("\n") || "- none"}
Weak, 11 or lower or not shown (grow these):
${weak.map(line).join("\n") || "- none"}
${rivals.length ? `\nWho beats it there: ${rivals.map((c) => `${c.name}${c.category ? ` (${c.category}` : " ("}${c.reviews != null ? `, ${c.reviews} reviews${c.rating ? ` ${c.rating}★` : ""}` : ""}${c.scores ? `, website ${c.scores.overall}` : ""}, in ${c.towns} towns)`).join("; ")}.` : ""}

PROTECT WHAT ALREADY WORKS
- Don't delete, rename or move any page, and don't change the web address, title or main heading of the homepage or a main service page. Add to pages; don't rewrite what's there.
- Keep every mention of the strong towns${strong.length ? ` (${strong.map((t) => t.label).join(", ")})` : ""} on the site. New towns go next to them, never in place of them.
- Keep the business name, address and phone exactly as they are everywhere. Don't add an address in a town where the business has no real office.
- No redirects, no new domain, no removing schema that's there. Add to the LocalBusiness schema; don't replace it.

THE PLAN, IN ORDER
1. Fix the website basics first; they help in every town at once.${fixes.length ? `\n${fixes.map((r, i) => { const m = metaFor(r, scan.page.platform); return `   ${String.fromCharCode(97 + i)}. ${m.name}${r.gain ? ` [+${r.gain}]` : ""}: ${m.goal}`; }).join("\n")}` : "\n   Scan the site with SEO God Mode first and paste its fix prompt here."}
2. Say where it works, in the schema and on the pages. Add the towns it really serves (strong, close and weak ones it works in) to areaServed in the LocalBusiness JSON-LD, keeping what's there. Mention the service area naturally on each service page (a sentence about the area, recent jobs, travel time), not a list of towns in the footer.
3. One strong page per core service${biz.services?.length ? ` (${biz.services.slice(0, 6).join(", ")})` : ""}, if one is missing. Each says what's included, prices or how pricing works [CONFIRM], the area served, FAQs, and a clear way to call or book.
4. Town pages only where the business really works and can say something specific. Candidates: ${pageTowns.map((t) => t.label).join(", ") || "none nearby"}. Before writing one, ask me what's true for that town: jobs done there, customer quotes from there, local rules or permits, photos [CONFIRM each]. Skip any town I can't give real details for. A page that's another page with the town name swapped is a doorway page, against Google's rules, and can hurt the whole site.
5. Link it together: from the homepage and the service pages to each new town page, and from each town page back to the services. Add each new page to the sitemap.
6. Tell me what I need to do by hand (I'll do these; you can't): in the Google Business Profile, add the towns as service areas and check the primary category${cats.length ? ` (businesses ranking there use: ${cats.join(", ")})` : ""}; ask happy customers in the weak towns for reviews that name the town and the job; get listed in local directories, chambers and local news for those towns. Never buy reviews or offer anything for them.

GOOD TO KNOW
- Google Maps ranks a business mostly by how close it is to the person searching, then by how relevant and well known it is. Towns far from ${area.home.label} are the hardest; the website helps there mostly in the normal results under the map, and reviews and the Google profile help the map.
- Do the work in steps: steps 1 to 3 first, then town pages one or two at a time.

${RULES}

Finish with a list of what you changed (pages, schema, links) and what I still need to do by hand. Then I'll run Scan the area again in SEO God Mode in 4 to 6 weeks to check each town, and scan the site for before and after scores.`;
}
