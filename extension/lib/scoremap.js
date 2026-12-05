/**
 * The score map (extension and Android app): a site and its competitors where they are, each pin coloured by the
 * chosen score (Overall, SEO, AEO or GEO). With an area scan saved, each town searched glows by where the business
 * ranks there, and every business that ranks is pinned.
 *  - Show: everyone, just your rank (your pin and the towns), or just the competitors.
 *  - The site's place comes from a location set for it, its own schema (coordinates or address), or its area scan.
 *  - Switching the score or the view redraws the map in place.
 */
import { drawMap, geocode } from "./map.js";
import { townFor, upgradeArea } from "./localscan.js";

export const METRICS = { overall: "Overall", seo: "SEO", aeo: "AEO", geo: "GEO" };
const VIEWS = { all: "Everyone", rank: "Just your rank", rivals: "Competitors" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** The map block: view and score buttons, the map, the legends and a line for what isn't placed. id: the map element's id. */
export function scoreMapHtml(id, name, { metric = "overall", view = "all", area = null, tall = false, search = -1 } = {}) {
  view = area && VIEWS[view] ? view : "all";
  upgradeArea(area);
  const qs = area?.searches?.length > 1 ? area.searches : [];
  if (!(search >= 0 && search < qs.length)) search = -1;
  const google = area?.towns?.some((t) => t.src);
  return `<div class="mapctl" data-mapfor="${id}">
      ${qs.length ? `<div class="mapsearch" role="group" aria-label="Which search the towns show"${view === "rivals" ? " hidden" : ""}><button data-ssearch="-1" aria-pressed="${search < 0}">Best of all</button>${qs.map((q, i) => `<button data-ssearch="${i}" aria-pressed="${i === search}">${esc(q)}</button>`).join("")}</div>` : ""}
      ${area ? `<div class="mapview" role="group" aria-label="Show on the map">${Object.entries(VIEWS).map(([k, l]) => `<button data-sview="${k}" aria-pressed="${k === view}">${l}</button>`).join("")}</div>` : ""}
      <div class="metrics" role="group" aria-label="Colour pins by"${view === "rank" ? " hidden" : ""}>${Object.entries(METRICS).map(([k, l]) => `<button data-smetric="${k}" aria-pressed="${k === metric}">${l}</button>`).join("")}</div></div>
    <div id="${id}" class="map${tall ? " tall" : ""}" role="region" aria-label="Map of ${esc(name)} and its competitors"></div>
    <div class="legend3 pins"${view === "rank" ? " hidden" : ""}><b>Website score:</b><span class="s-pass"><i></i>85+</span><span class="s-part"><i></i>65–84</span><span class="s-fail"><i></i>under 65</span><span class="s-none"><i class="sm"></i>not rated yet</span></div>
    ${area ? `<div class="legend3 heat"${view === "rivals" ? " hidden" : ""}><b>${google ? "Your best spot on Google" : "Your Google Maps rank"}, by town:</b><span class="s-pass"><i></i>top 3</span><span class="s-part"><i></i>4–10</span><span class="s-fail"><i></i>lower or not found</span><span class="s-none"><i></i>couldn't check</span></div>` : ""}
    <p class="unknowns" id="${id}note"></p>`;
}

/**
 * Where a site is, from what its schema says ({ lat, lng } or an address or town), or null. A town only gives its
 * centre, so that place is marked approx.
 */
export async function placeFromEntity(ent) {
  if (!ent) return null;
  if (ent.lat != null && ent.lng != null) return { lat: ent.lat, lng: ent.lng, label: ent.address || ent.name || "" };
  if (ent.address) { const g = await geocode(ent.address).catch(() => null); if (g) return { ...g, label: ent.address }; }
  if (ent.city) { const g = await geocode(ent.city).catch(() => null); if (g) return { ...g, label: ent.city, approx: true }; }
  return null;
}

/** Add an area scan's businesses (the ones not pinned yet) and, when the site has no pin, its home town. */
export function withArea(pins, area, me) {
  if (!area) return pins;
  const out = [...pins];
  for (const c of area.competitors || []) if (c.lat != null && !out.some((p) => p.origin && c.origin && p.origin === c.origin))
    out.push({ origin: c.origin, name: c.name, lat: c.lat, lng: c.lng, scores: c.scores || null, note: `${c.category || "Competitor"} · in ${c.towns} town${c.towns === 1 ? "" : "s"}, best #${c.best}`, size: 0 });
  if (me && !out.some((p) => p.me)) out.push({ ...me, lat: area.home.lat, lng: area.home.lng, me: true });
  return out;
}

/**
 * Draw the map into the block scoreMapHtml made. pins: [{ origin, name, lat, lng, scores, me, note }]. missing: names
 * not placed. onMetric(k) / onView(k): a button was pressed (to remember it). onOpen(origin): a pin's Open button.
 */
export function showScoreMap(root, id, { pins, area = null, metric = "overall", view = "all", missing = [], approx = false, missingNote = true, onMetric, onView, onOpen, onTown = null, search = -1, onSearch = null }) {
  upgradeArea(area);
  const el = root.querySelector("#" + id);
  if (!el) return;
  const any = pins.length || area;
  // Nothing to place: no map, just the note on how to get the site on it.
  el.hidden = !any;
  root.querySelectorAll(`[data-mapfor="${id}"], #${id} ~ .legend3`).forEach((x) => (x.hidden = x.hidden || !any));
  const note = root.querySelector(`#${id}note`);
  if (note) note.textContent = [
    !pins.some((p) => p.me) ? "This site isn't on the map: it doesn't state its address. Add LocalBusiness schema with the address, or set its location in Edit." : "",
    approx ? "Your pin is at your town's centre." : "",
    missingNote && missing.length ? `Not placed (no address found): ${missing.join(", ")}.` : "",
    !pins.some((p) => !p.me) ? "Add competitors to see them here." : "",
  ].filter(Boolean).join(" ");
  let k = METRICS[metric] ? metric : "overall", v = area && VIEWS[view] ? view : "all", q = search >= 0 && search < (area?.searches?.length || 0) ? search : -1;
  // The towns, coloured by the chosen search (or the best spot of all of them).
  const heat = () => (area?.towns || []).map((t) => ({ ...t, ...townFor(area, t, q), name: t.name }));
  const draw = () => drawMap(el, v === "rank" ? pins.filter((p) => p.me) : pins, k, (o) => o && onOpen?.(o),
    { focusKm: area ? 0 : 60, heat: v === "rivals" || !area ? null : heat(), onTown }).catch(() => {});
  const ctl = root.querySelector(`[data-mapfor="${id}"]`);
  const press = (sel, b) => ctl.querySelectorAll(sel).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  ctl?.querySelectorAll("[data-ssearch]").forEach((b) => (b.onclick = () => { press("[data-ssearch]", b); q = +b.dataset.ssearch; onSearch?.(q); draw(); }));
  ctl?.querySelectorAll("[data-smetric]").forEach((b) => (b.onclick = () => { press("[data-smetric]", b); k = b.dataset.smetric; onMetric?.(k); draw(); }));
  ctl?.querySelectorAll("[data-sview]").forEach((b) => (b.onclick = () => {
    press("[data-sview]", b); v = b.dataset.sview; onView?.(v);
    // Just your rank: the score buttons and pin legend don't apply; Competitors: the town colours don't.
    ctl.querySelector(".metrics").hidden = v === "rank";
    if (ctl.querySelector(".mapsearch")) ctl.querySelector(".mapsearch").hidden = v === "rivals";
    const pl = root.querySelector(`#${id} ~ .legend3.pins`), hl = root.querySelector(`#${id} ~ .legend3.heat`);
    if (pl) pl.hidden = v === "rank";
    if (hl) hl.hidden = v === "rivals";
    draw();
  }));
  draw();
}
