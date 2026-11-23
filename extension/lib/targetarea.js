/**
 * "Where do you want to rank?" for a new business (extension and Android app): draw a circle on the map (tap to place
 * its centre, slide to size it), see the towns inside it, and copy one prompt to set the business up to rank there.
 *  - Towns come from the list that ships with the app (US and Canada, GeoNames); elsewhere, from OpenStreetMap.
 *  - The plan follows the skill's local SEO workflow: Google Business Profile first, one strong page per service, town
 *    pages only with real local proof (the doorway-page test), reviews and local listings.
 */
import { drawPicker, geocode } from "./map.js";
import { townsAround } from "./localscan.js";
import { businessPrompt, metaFor } from "./prompts.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** The tool's block. p: id prefix. */
export function targetHtml(p, { town = "", km = 25, live = true } = {}) {
  return `<div class="target" id="${p}target">
    <p class="lede">Tap the map where the business is (or where you want to be known), then size the circle to the area you want to rank in. Drag the dot to move it.</p>
    <form id="${p}find" class="field"><label for="${p}town">Or start from a town</label><div class="row"><input id="${p}town" class="search" placeholder="York, PA" value="${esc(town)}"><button>Go</button></div></form>
    <div id="${p}map" class="map" role="region" aria-label="Map: the area you want to rank in"></div>
    <div class="range"><label for="${p}km">Circle</label><input id="${p}km" type="range" min="3" max="80" step="1" value="${km}"><b id="${p}kmv">${km} km</b></div>
    <p class="lede" id="${p}sum">Finding the towns inside…</p><div class="towns" id="${p}towns"></div>
    <div class="mapview" role="group" aria-label="The business is"><button type="button" data-stage="live" aria-pressed="${live}">Already running</button><button type="button" data-stage="new" aria-pressed="${!live}">New business</button></div>
    <p class="unknowns" id="${p}stagewhy">${live ? "For a business with a live website: rank higher in the towns closest to it, without losing where it already ranks." : "For a new business: set up the Google profile and website to start ranking here."}</p>
    <div class="btns stack"><button id="${p}copy" class="primary" disabled>Copy the prompt to rank here</button></div>
    <p class="unknowns">Paste it into your AI coding assistant with the website's code open. Towns: GeoNames (CC BY 4.0).</p></div>`;
}

/**
 * Make the block work. start: { lat, lng, km, label } or null (then the business's town, else the middle of the US).
 * onSave(target): remember the circle. copy(text): copy the prompt. biz, scan, audit and area feed the prompt.
 */
export async function bindTarget(root, p, { start, biz, scan = null, audit = null, area = null, live = true, onSave, copy }) {
  const $ = (id) => root.querySelector("#" + p + id);
  let at = start || null;
  if (!at && biz.locations?.[0]) { const g = await geocode(biz.locations[0]).catch(() => null); if (g) at = { lat: g.lat, lng: g.lng, km: 25, label: biz.locations[0] }; }
  at = at || { lat: 39.8, lng: -98.6, km: 25, label: "" };
  let towns = [], seq = 0;
  const show = async (pick) => {
    at = { ...at, ...pick, km: Math.round(pick.km) };
    const mine = ++seq;
    $("sum").textContent = "Finding the towns inside…";
    const found = await townsAround(at, at.km).catch(() => []);
    if (mine !== seq || !$("sum")) return;
    towns = found;
    const big = towns.slice(0, 24);
    $("sum").innerHTML = towns.length ? `<b>${towns.length} town${towns.length === 1 ? "" : "s"}</b> in a ${at.km} km circle${towns.length > big.length ? `; the ${big.length} biggest:` : ":"}` : "No towns found in the circle. Make it bigger, or move it.";
    $("towns").innerHTML = big.map((t) => `<span>${esc(t.name)}${t.state ? `, ${esc(t.state)}` : ""}</span>`).join("");
    $("copy").disabled = !towns.length;
    onSave?.({ lat: at.lat, lng: at.lng, km: at.km, label: at.label || "", t: new Date().toISOString() });
  };
  const picker = await drawPicker($("map"), { center: at, km: at.km, onPick: (x) => show({ ...x, label: "" }) });
  $("km").oninput = () => { $("kmv").textContent = $("km").value + " km"; };
  $("km").onchange = () => picker?.setKm(+$("km").value);
  $("find").onsubmit = async (e) => {
    e.preventDefault();
    const q = $("town").value.trim(); if (!q) return;
    const g = await geocode(q).catch(() => null);
    if (!g) { $("sum").textContent = `Couldn't find ${q}. Try “Town, ST”.`; return; }
    at.label = q; picker?.setCenter(g.lat, g.lng);
  };
  // Already running (the default for a site with a scan): the complete prompt aimed at the circle. New: the set-up plan.
  root.querySelectorAll(`#${p}target [data-stage]`).forEach((b) => (b.onclick = () => {
    live = b.dataset.stage === "live";
    root.querySelectorAll(`#${p}target [data-stage]`).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    $("stagewhy").textContent = live ? "For a business with a live website: rank higher in the towns closest to it, without losing where it already ranks." : "For a new business: set up the Google profile and website to start ranking here.";
  }));
  $("copy").onclick = () => copy(live ? businessPrompt({ biz, scan, audit, area, target: { ...at, towns } }) : targetPrompt({ biz, scan, target: at, towns }));
  show(at);
}

/** The prompt: set a business up to rank across the towns inside the circle. */
export function targetPrompt({ biz, scan = null, target, towns }) {
  const near = [...towns].sort((a, b) => a.km - b.km);
  const core = near.filter((t) => t.km <= Math.max(8, target.km / 3)).slice(0, 6);
  const biggest = [...towns].sort((a, b) => b.pop - a.pop).slice(0, 20);
  const name = (t) => `${t.name}${t.state ? `, ${t.state}` : ""}`;
  const centre = target.label || (near[0] ? `${name(near[0])} (${Math.round(near[0].km)} km from the centre)` : `${target.lat.toFixed(4)}, ${target.lng.toFixed(4)}`);
  const fixes = scan ? (() => {
    const failed = scan.results.filter((r) => r.ratio != null && r.ratio < 0.999);
    const order = scan.priority?.length ? scan.priority : [...failed].sort((a, b) => (b.gain || 0) - (a.gain || 0)).map((r) => r.id);
    return order.map((id) => failed.find((r) => r.id === id)).filter(Boolean).slice(0, 8);
  })() : [];
  return `Help ${biz.name || "[CONFIRM: business name]"} (${biz.origin || "[CONFIRM: website]"}${biz.category ? `, ${biz.category}` : ""}) start ranking on Google, Google Maps and in AI answers across the area below. It's a new business: set it up properly from the start.
Services: ${(biz.services || []).join(", ") || "[CONFIRM: the services it offers]"}. Based in: ${(biz.locations || [])[0] || "[CONFIRM: town, and whether customers come to it or it goes to them]"}.
${scan ? `Website now (SEO God Mode, ${scan.page.scannedAt.slice(0, 10)}): overall ${scan.scores.overall}, SEO ${scan.scores.seo}, AEO ${scan.scores.aeo}, GEO ${scan.scores.geo}.\n` : ""}
THE AREA (chosen on a map in SEO God Mode)
A ${target.km} km circle around ${centre}: ${towns.length} towns.
Closest to the centre (the easiest to win first): ${core.map(name).join(", ") || "none"}.
Biggest towns in it: ${biggest.map(name).join(", ")}.

THE PLAN, IN ORDER
1. Website basics.${fixes.length ? `\n${fixes.map((r, i) => { const m = metaFor(r, scan.page.platform); return `   ${String.fromCharCode(97 + i)}. ${m.name}${r.gain ? ` [+${r.gain}]` : ""}: ${m.goal}`; }).join("\n")}` : `\n   If the site isn't scanned yet: one clear page per service, the business name, phone and service area on every page, fast mobile pages, and a LocalBusiness JSON-LD block (name, url, telephone, address or areaServed, openingHours, sameAs) with [CONFIRM] for every fact.`}
2. Say where it works. Put the closest towns and the biggest ones the business really serves in areaServed in the LocalBusiness JSON-LD. On the homepage and each service page, say the area in plain words (one sentence and recent jobs), not a list of towns in the footer.
3. One strong page per core service${biz.services?.length ? ` (${biz.services.slice(0, 6).join(", ")})` : ""}: what's included, prices or how pricing works [CONFIRM], the area served, FAQs, photos, and a clear way to call or book.
4. Town pages, later and only for towns where the business has real jobs, customers or details to show (start with ${core.slice(0, 3).map(name).join(", ") || "the closest towns"}). Before writing one, ask me what's true there [CONFIRM each]. Never make pages that are the same text with the town name swapped (doorway pages break Google's rules and can hurt the whole site).
5. Link the pages together and list them in the sitemap. Submit the sitemap in Google Search Console and Bing Webmaster Tools.
6. Tell me what I need to do by hand (I'll do these; you can't):
   a. Create and verify the Google Business Profile. If customers don't come to the business, hide the address and set service areas: the towns above, up to 20, within about 2 hours' drive. Pick the most specific primary category.
   b. Same name, address and phone everywhere: Apple Business Connect, Bing Places, Yelp, Facebook, BBB, Nextdoor and the local chamber.
   c. Ask every happy customer for a Google review, naming the town and the job. Never buy reviews or offer anything for them.
   d. Local links: suppliers' dealer lists, local sponsorships, local news about jobs done.

GOOD TO KNOW
- Google Maps ranks a business mostly by how close it is to the person searching. Expect to rank near the business's own address first; towns at the edge of a ${target.km} km circle take reviews, a full profile and time. The website helps across the whole circle in the normal results under the map.
- A new profile and site usually take a few months to settle. Change one thing at a time so you can see what worked.

Rules:
- Use only facts that are already on the site or that I confirm. Write [CONFIRM: ...] for anything you'd have to guess (address, phone, prices, years, reviews, profile URLs).
- Keep the design and brand voice. Don't add an address in a town where the business has no real office.
- Verify before you finish: build/tests pass, then load the live page and confirm it returns HTTP 200 and shows the change.
- Tag what you report as OBSERVED, INFERRED or UNKNOWN. Don't promise rankings.

Finish with a list of what you changed and what I still need to do by hand. Once the Google profile is live, I'll run Scan the area in SEO God Mode to see which towns it shows up in.`;
}
