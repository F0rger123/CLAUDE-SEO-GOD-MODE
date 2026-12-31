/**
 * Best areas to win: which places around a business are worth ranking in, for the customers it wants (extension, Android
 * app; the skill's scripts/local/best_areas.py uses the same data and the same math).
 *  - Data: areas.txt, every US ZIP code area with its household income, home value, owner-occupied homes and the age of
 *    its homes, from the US Census Bureau's American Community Survey. It ships with the app, so nothing is looked up
 *    online and nobody learns where the business is.
 *  - Fit, 0 to 100: half is how the area compares with the others in reach on what you asked for (home value, income...),
 *    30% is how many such homes there are, 20% is how close it is. It compares areas; it doesn't promise customers.
 *  - Where the area scan has checked the town, its rank is shown next to it, so the list says where to start.
 */
import { distanceKm, locateTown } from "./places.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const MILE = 1.609344;
export const RADII = [10, 25, 40, 60];

/** What to look for. q: what makes an area a good match; n: how many of those homes it has. */
export const GOALS = {
  value: { label: "Expensive homes", why: "highest home values", q: (a) => a.value, n: (a) => a.h500, who: "owners of higher-value homes" },
  income: { label: "Higher incomes", why: "highest household incomes", q: (a) => a.income, n: (a) => a.i150, who: "higher-income households" },
  owners: { label: "Most homeowners", why: "most owner-occupied homes", q: (a) => a.owners, n: (a) => a.owners, who: "homeowners" },
  older: { label: "Older homes", why: "oldest homes, the likeliest to need work", q: (a) => (a.built ? -a.built : null), n: (a) => a.owners, who: "owners of older homes" },
  newer: { label: "Newer homes", why: "newest homes", q: (a) => a.built, n: (a) => a.owners, who: "owners of newer homes" },
};

const num = (x) => (x === "" || x === undefined ? null : +x);
/** One line of areas.txt. */
export function parseArea(line) {
  const [zip, name, state, lat, lng, pop, income, value, owners, h500, i150, built] = line.split("|");
  return { zip, name, state, lat: +lat, lng: +lng, pop: num(pop), income: num(income), value: num(value), owners: num(owners), h500: num(h500), i150: num(i150), built: num(built) };
}
let AREAS = null;
export async function areaList() {
  if (!AREAS) {
    const text = await (await fetch(new URL("./areas.txt", import.meta.url))).text();
    AREAS = { years: text.match(/areas, (\d{4}-\d{4})/)?.[1] || "", list: text.split("\n").filter((l) => l && l[0] !== "#").map((l) => parseArea(l.trim())) };
  }
  return AREAS;
}

/** Each value's place among the others, 0 to 1 (ties share the middle). */
function places(values) {
  const have = values.filter((v) => v != null).sort((a, b) => a - b), n = have.length;
  const first = new Map(), last = new Map();
  have.forEach((v, i) => { if (!first.has(v)) first.set(v, i); last.set(v, i); });
  return values.map((v) => (v == null ? null : n < 2 ? 1 : (first.get(v) + last.get(v)) / 2 / (n - 1)));
}

/**
 * Areas within km of home, best fit first: [{ zip, name, state, label, km, fit, ...figures }]. list: areas (areaList).
 * Areas the Census Bureau has no figure for on this goal are left out.
 */
export function rankAreas(list, home, { goal = "value", km = 25 * MILE } = {}) {
  const g = GOALS[goal] || GOALS.value;
  const near = list.map((a) => ({ ...a, km: distanceKm(home, a) })).filter((a) => a.km <= km && g.q(a) != null);
  const q = places(near.map(g.q)), n = places(near.map(g.n));
  return near.map((a, i) => ({ ...a, label: `${a.name}, ${a.state}`, fit: Math.round(100 * (0.5 * q[i] + 0.3 * (n[i] ?? 0) + 0.2 * (1 - a.km / km))) }))
    .sort((x, y) => y.fit - x.fit || x.km - y.km || (x.zip < y.zip ? -1 : 1))
    .map((a) => ({ ...a, km: Math.round(a.km * 10) / 10 }));
}

/** The area scan's town for an area: the same town, else the nearest one it searched within 5 km. null: not checked. */
export function spotOf(a, scan) {
  const towns = (scan?.towns || []).filter((t) => t.read);
  const same = towns.find((t) => t.label.toLowerCase() === a.label.toLowerCase());
  if (same) return { rank: same.rank || null, town: same.label, maps: !!same.viaMaps };
  const near = towns.filter((t) => t.lat != null).map((t) => ({ t, d: distanceKm(a, t) })).sort((x, y) => x.d - y.d)[0];
  return near && near.d <= 5 ? { rank: near.t.rank || null, town: near.t.label, maps: !!near.t.viaMaps, near: true } : null;
}

/**
 * The finder: home town, goal and radius in, the best areas out, saved with the business ("best:<origin>").
 * { t, goal, miles, home, years, total, areas: [the best max] }. Throws in words when the town can't be used.
 */
export async function findBest({ home, goal = "value", miles = 25, max = 15 }) {
  const at = home?.lat != null ? home : await locateTown(home || "");
  if (!at) throw new Error(home ? `Couldn't find ${home} on the map. Write it as "Town, ST".` : "Add the town the business is in first.");
  const { list, years } = await areaList(), all = rankAreas(list, at, { goal, km: miles * MILE });
  if (!all.length) throw new Error("No census figures around there. This works for businesses in the United States; try a bigger circle if you're in one.");
  return { t: new Date().toISOString(), goal, miles, years, home: { label: at.label || home?.label || "", lat: at.lat, lng: at.lng }, total: all.length, areas: all.slice(0, max) };
}

/** The towns to search on Google for a saved finder result: each town once, best first. */
export function townsToCheck(best, scan = null, max = 8) {
  const seen = new Set(), out = [];
  for (const a of best?.areas || []) {
    if (seen.has(a.label) || out.length >= max || spotOf(a, scan)) continue;
    seen.add(a.label); out.push({ name: a.name, state: a.state, lat: a.lat, lng: a.lng, pop: a.pop || 0 });
  }
  return out;
}

const usd = (n) => (n == null ? "–" : n >= 2000001 ? "over $2M" : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1000)}k`);
const int = (n) => (n == null ? "–" : n.toLocaleString("en-US"));
/** An area's figures in words, what was asked for first. */
export function factsOf(a, goal = "value") {
  const f = { value: `typical home ${usd(a.value)}`, h500: a.h500 != null ? `${int(a.h500)} homes over $500k` : "", income: a.income != null ? `income ${usd(a.income)}` : "", i150: a.i150 != null ? `${int(a.i150)} households over $150k` : "", owners: `${int(a.owners)} owner-occupied homes`, built: a.built ? `typical home built ${a.built}` : "" };
  const order = { value: ["value", "h500", "income"], income: ["income", "i150", "value"], owners: ["owners", "value", "income"], older: ["built", "owners", "value"], newer: ["built", "owners", "value"] }[goal] || ["value", "h500", "income"];
  return order.map((k) => f[k]).filter(Boolean).join(", ");
}
export const milesOf = (a) => `${Math.max(1, Math.round(a.km / MILE))} mi`;
/** Where the business stands there, in words. */
export const spotText = (s) => (!s ? "not checked yet" : s.rank ? `you're #${s.rank}${s.maps ? " on Maps" : ""}${s.near ? ` in ${s.town}` : ""}` : `not on page 1${s.near ? ` in ${s.town}` : ""}`);

/** The finder's block. best: its saved result or null. scan: the area scan or null. */
export function bestHtml(best, scan, { goal = best?.goal || "value", miles = best?.miles || 25, canCheck = false, busy = null, town = "" } = {}) {
  const rows = (best?.areas || []).map((a, i) => { const s = spotOf(a, scan);
    return `<li class="bestrow"><span class="bestfit" title="Fit, out of 100">${a.fit}</span><div><b>${esc(a.label)} <small>${esc(a.zip)}</small></b><small>${esc(factsOf(a, best.goal))}</small><small class="bestspot ${!s ? "" : s.rank && s.rank <= 3 ? "s-pass" : s.rank && s.rank <= 10 ? "s-part" : "s-fail"}">${esc(milesOf(a))} away, ${esc(spotText(s))}</small></div><button class="linkish" data-bestcopy="${i}" aria-label="Copy the prompt for ${esc(a.label)} ${esc(a.zip)}">Prompt</button></li>`; });
  const left = best ? townsToCheck(best, scan).length : 0;
  return `<section class="best" id="bestbox"><h2 class="sec">Best areas to win <small>${best ? `${best.areas.length} of ${best.total} ZIP codes` : "by home value or income"}</small></h2>
    <p class="lede">Finds the places around you with the customers you want, then shows where you stand in each.</p>
    <div class="bestgoals" role="group" aria-label="Look for">${Object.entries(GOALS).map(([k, g]) => `<button type="button" data-bestgoal="${k}" aria-pressed="${k === goal}">${g.label}</button>`).join("")}</div>
    <div class="bestpick"><label>Around <input id="besttown" class="search" value="${esc(best?.home.label || town)}" placeholder="York, PA"></label><label>Within <select id="bestmiles" class="search">${RADII.map((r) => `<option value="${r}"${r === miles ? " selected" : ""}>${r} miles</option>`).join("")}</select></label></div>
    <div class="btns stack"><button id="bestgo"${best ? "" : ` class="primary"`}>${best ? "Find again" : "Find my best areas"}</button></div>
    ${best ? `<ol class="bestlist">${rows.slice(0, 6).join("")}</ol>${rows.length > 6 ? `<details class="fold"><summary>${rows.length - 6} more areas</summary><ol class="bestlist">${rows.slice(6).join("")}</ol></details>` : ""}
      ${busy || ""}<div class="btns stack"><button id="bestprompt" class="primary">Copy the prompt to win these areas</button>${canCheck && !busy && left ? `<button id="bestcheck" class="needsweb">Check where I rank in ${left === 1 ? "the 1 unchecked town" : `${left} unchecked towns`}</button>` : ""}</div>
      <p class="unknowns">Fit compares ${best.total} ZIP codes: half is ${esc(GOALS[best.goal].why)}, the rest is how many such homes there are and how close they are. US Census Bureau estimates, ${esc(best.years)}. Small ZIP codes are less exact. You can use the same ZIP codes to target Google Ads or flyers.</p>` : ""}</section>`;
}

/** Make the block work. onFind({ goal, miles, home }), onCheck(), onCopy(index or null for all of them). */
export function bindBest(root, { onFind, onCheck, onCopy, goal = "value" }) {
  const $ = (s) => root.querySelector(s), box = $("#bestbox");
  if (!box) return;
  let want = box.querySelector('[data-bestgoal][aria-pressed="true"]')?.dataset.bestgoal || goal;
  const find = () => onFind({ goal: want, miles: +$("#bestmiles").value, home: $("#besttown").value.trim() });
  box.querySelectorAll("[data-bestgoal]").forEach((b) => (b.onclick = () => { want = b.dataset.bestgoal; box.querySelectorAll("[data-bestgoal]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); if (box.querySelector(".bestlist")) find(); }));
  $("#bestgo").onclick = find;
  if ($("#bestcheck")) $("#bestcheck").onclick = () => onCheck();
  if ($("#bestprompt")) $("#bestprompt").onclick = () => onCopy(null);
  box.querySelectorAll("[data-bestcopy]").forEach((b) => (b.onclick = () => onCopy(+b.dataset.bestcopy)));
}
