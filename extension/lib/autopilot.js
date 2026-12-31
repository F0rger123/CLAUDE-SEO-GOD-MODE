/**
 * Autopilot: where a business stands (a grade and a stage), what it wants (goals), and whether an AI chat is working on
 * it (on, for how long, what it did). Shared by the phone app and scripts/autopilot/autopilot.mjs, so both say the same.
 *
 * Saved with the business and synced:
 *   "auto:<origin>"     { t, on, since, until: { kind, ends }, goals: [{ k, ... }], start }   written by the person
 *   "autolog:<origin>"  { t, chat: { title }, runs: [{ t, did, result, next, ask }] }         written by the AI chat
 * The grade uses only what was measured. A part that wasn't is null and leaves the total alone. The parts are OBSERVED;
 * turning them into points and one grade is this tool's own judgement (INFERRED), not Google's.
 *
 * d: { biz, scan, area, audit, ai, gsc, best, report, rivals, kwpos }. Anything may be missing.
 */
import { GOALS as BEST, MILE, spotOf } from "./bestareas.js";
import { reviewsIn } from "./rivals.js";

const DAY = 864e5;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const dayOf = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

// ------------------------------------------------------------------ the grade
/** Points for a spot: first 100, top three 85 and up, page one 34 to 70, below that next to nothing. */
export const spotPoints = (rank) => (!rank ? 0 : rank === 1 ? 100 : rank <= 3 ? 100 - 7.5 * (rank - 1) : rank <= 10 ? 70 - 6 * (rank - 4) : 10);
const readTowns = (area) => (area?.towns || []).filter((t) => t.read);
/** How far out it holds the top three: the widest circle in which at least 6 of 10 towns read are top three. Miles; null: not scanned. */
export function reachOf(area) {
  const xs = readTowns(area).filter((t) => t.km != null).sort((a, b) => a.km - b.km);
  if (!xs.length) return null;
  let won = 0, out = 0;
  xs.forEach((t, i) => { if (t.rank && t.rank <= 3) won++; if (won / (i + 1) >= 0.6 && t.rank && t.rank <= 3) out = t.km; });
  return won ? Math.max(1, Math.round(out / MILE)) : 0;
}
/** Google reviews: its own, and the middle one of the five competitors with the most. */
export function reviewsOf({ area, audit }) {
  const r = reviewsIn(area), top = Object.values(r.reviews).sort((a, b) => b - a).slice(0, 5);
  return { mine: r.mine ?? audit?.me?.reviews ?? null, rivals: top.length ? top[Math.floor(top.length / 2)] : null };
}
const checks = (scan, ids) => { const xs = (scan?.results || []).filter((r) => ids.includes(r.id) && r.ratio != null).map((r) => r.ratio * 100); return avg(xs); };

const PARTS = [
  ["found", "Found close to home", 25], ["reach", "Reach", 15], ["reviews", "Google reviews", 20], ["website", "Website", 15],
  ["ai", "AI answers", 10], ["trust", "Easy to trust and contact", 15],
];
/** { score, letter, parts: [{ id, label, score, why, how }], measured, total }. score null: too little measured. */
export function gradeOf(d) {
  const towns = readTowns(d.area), near = towns.filter((t) => t.home || (t.km != null && t.km <= 16)), miles = reachOf(d.area), rv = reviewsOf(d), rows = d.ai?.rows || [];
  const named = rows.filter((r) => (r.mentioned || []).some((m) => m.origin === d.biz?.origin)).length, top = towns.filter((t) => t.rank && t.rank <= 3).length;
  const get = {
    found: near.length ? [avg(near.map((t) => spotPoints(t.rank))), `Top three in ${near.filter((t) => t.rank && t.rank <= 3).length} of ${plural(near.length, "town")} within 10 miles.`] : [null, "Scan the area to measure this."],
    reach: towns.length ? [avg(towns.map((t) => spotPoints(t.rank))), miles ? `Top three in ${top} of ${plural(towns.length, "town")}. Strong out to about ${plural(miles, "mile")}.` : `Not in the top three in any of ${plural(towns.length, "town")} yet.`] : [null, "Scan the area to measure this."],
    reviews: rv.mine == null ? [null, "Its Google reviews weren't seen on a scan yet."] : rv.rivals ? [rv.mine >= rv.rivals ? Math.min(100, 80 + 20 * (rv.mine / rv.rivals - 1)) : 80 * Math.sqrt(rv.mine / rv.rivals), `${rv.mine}, against ${rv.rivals} for a typical strong competitor.`] : [Math.min(100, 10 * Math.sqrt(rv.mine)), `${rv.mine}. No competitor to compare with yet.`],
    website: d.scan?.scores?.overall != null ? [d.scan.scores.overall, `Scored ${d.scan.scores.overall} on ${dayOf(d.scan.page.scannedAt)}.`] : [null, "Scan the site to measure this."],
    ai: rows.length ? [(100 * named) / rows.length, `Named in ${named} of ${plural(rows.length, "question")} asked.`] : [null, "Ask AI (Compare tab) to measure this."],
    trust: d.scan ? [checks(d.scan, ["site-contact", "site-nap", "site-hours", "site-trust", "site-faq", "site-mobile"]), "Phone, hours, who's behind it and answers to common questions, on the website and on a phone."] : [null, "Scan the site to measure this."],
  };
  const parts = PARTS.map(([id, label, weight]) => ({ id, label, weight, score: get[id][0] == null ? null : Math.round(get[id][0]), why: get[id][1] }));
  const got = parts.filter((p) => p.score != null), w = got.reduce((a, p) => a + p.weight, 0);
  // A business is graded on being found: without an area scan, or with under a third measured, there is no grade.
  const score = w >= 35 && towns.length ? Math.round(got.reduce((a, p) => a + p.score * p.weight, 0) / w) : null;
  return { score, letter: score == null ? null : score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 60 ? "D" : "F", parts, measured: got.length, total: parts.length };
}

/** Where the business is on the way: decides what is worth doing first. */
export const STAGES = {
  unknown: { label: "Area not scanned yet", say: "Scan it once. Then this shows a grade, where the business stands and what to go for.", first: "Scan the area." },
  zero: { label: "Starting out", say: "Hardly found on Google yet. The basics come first.", first: "Complete Google Business Profile, a first set of reviews, one good page for each service, a few finished jobs shown." },
  growing: { label: "Growing", say: "Shows up, but others get picked first close to home.", first: "Win the home town and the towns next to it before going further out." },
  established: { label: "Established", say: "Strong close to home. Ready to reach further or go for better jobs.", first: "Add towns outward, a few at a time, or go for the areas with the customers wanted most." },
  leader: { label: "Leading", say: "Ahead across its area. Keep it, and go upmarket or further out.", first: "Protect the first places, keep reviews coming, then widen." },
};
export function stageOf(d) {
  if (!readTowns(d.area).length) return "unknown";
  const g = Object.fromEntries(gradeOf(d).parts.map((p) => [p.id, p.score])), rv = reviewsOf(d), found = g.found ?? g.reach;
  if (found >= 90 && g.reach >= 80 && (rv.rivals == null || (rv.mine ?? 0) >= rv.rivals)) return "leader";
  if (found >= 75) return "established";
  return found < 25 && (rv.mine ?? 0) < 10 ? "zero" : "growing";
}

// ------------------------------------------------------------------ goals
export const REACH = [10, 25, 40, 60, 100];
export const GOALS = {
  home: { label: "Get found in my home town", say: () => "In the top three in the home town" },
  reach: { label: "Reach further", say: (g) => `In the top three out to ${g.miles} miles` },
  clients: { label: "Win better-paying clients", say: (g) => `In the top three in half of the best areas (${(BEST[g.look] || BEST.value).label.toLowerCase()})` },
  reviews: { label: "Get more Google reviews", say: (g) => `${g.n} Google reviews` },
  clicks: { label: "More visitors from Google", say: () => "Half as many clicks again as at the start" },
  rival: { label: "Pass a competitor", say: (g) => `Ahead of ${g.name} in most towns` },
  service: { label: "Get known for a service", say: (g) => `In the top three for “${g.name}”` },
};
const clicks28 = (gsc) => (gsc?.days?.length ? gsc.days.slice(-28).reduce((a, x) => a + (+x[1] || 0), 0) : null);
const roundUp = (n, to = 5) => Math.ceil(n / to) * to;

/** Goals that fit where the business is now, best first, each with the reason. */
export function suggestGoals(d) {
  const st = stageOf(d), miles = reachOf(d.area), rv = reviewsOf(d), out = [], add = (g, why) => out.push({ ...g, why });
  if (st === "unknown" || st === "zero" || st === "growing") add({ k: "home" }, st === "unknown" ? "Where every business starts." : "It isn't in the top three close to home everywhere yet, and that's where most customers come from.");
  if (rv.mine != null && rv.rivals != null && rv.mine < rv.rivals) add({ k: "reviews", n: roundUp(Math.min(rv.rivals, rv.mine + 25)) }, `It has ${rv.mine}; strong competitors have about ${rv.rivals}.`);
  if (st === "established" || st === "leader") {
    const next = REACH.find((r) => r >= Math.max(10, 2 * (miles || 5))) || 100;
    add({ k: "reach", miles: next }, `Strong out to about ${plural(miles || 1, "mile")} now.`);
    add({ k: "clients", look: d.best?.goal || "value" }, "The home area is won, so choose who comes next.");
  }
  return out;
}

/** How a goal is going: { now, share (0 to 1 or null), done, text }. Only from measurements. */
export function goalProgress(g, d, start = null) {
  const towns = readTowns(d.area), top = (t) => !!t.rank && t.rank <= 3, unknown = (text) => ({ now: null, share: null, done: false, text });
  if (g.k === "home") {
    const t = towns.find((x) => x.home) || [...towns].sort((a, b) => (a.km ?? 99) - (b.km ?? 99))[0];
    return t ? { now: t.rank, share: spotPoints(t.rank) / 100, done: top(t), text: t.rank ? `#${t.rank} in ${t.label}` : `Not on page one in ${t.label}` } : unknown("Needs an area scan");
  }
  if (g.k === "reach") {
    const xs = towns.filter((t) => t.km != null && t.km <= g.miles * MILE), far = Math.max(0, ...towns.map((t) => t.km || 0)) / MILE;
    if (!xs.length) return unknown("Needs an area scan");
    const n = xs.filter(top).length, wide = far >= g.miles * 0.75;
    return { now: n, share: Math.min(1, n / xs.length / 0.6), done: wide && n / xs.length >= 0.6, text: `Top three in ${n} of ${plural(xs.length, "town")} scanned${wide ? "" : `. Towns past ${Math.round(far)} miles aren't scanned yet`}` };
  }
  if (g.k === "clients") {
    const xs = (d.best?.areas || []).slice(0, 10).map((a) => spotOf(a, d.area));
    if (!xs.length) return unknown("Find the best areas first (Areas tab)");
    const seen = xs.filter(Boolean), n = seen.filter((s) => s.rank && s.rank <= 3).length;
    return seen.length ? { now: n, share: Math.min(1, n / (xs.length / 2)), done: n >= xs.length / 2, text: `Top three in ${n} of ${xs.length} best areas${seen.length < xs.length ? `, ${xs.length - seen.length} not checked` : ""}` } : unknown("Best areas aren't checked on Google yet");
  }
  if (g.k === "reviews") { const { mine } = reviewsOf(d); return mine == null ? unknown("Reviews weren't seen on a scan yet") : { now: mine, share: Math.min(1, mine / g.n), done: mine >= g.n, text: `${mine} of ${g.n}` }; }
  if (g.k === "clicks") {
    const now = clicks28(d.gsc), was = start?.clicks;
    if (now == null) return unknown("Connect Search Console to measure this");
    if (was == null) return unknown(`${now} clicks in the last 28 days; no number from the start to compare with`);
    const want = Math.max(10, Math.ceil(was * 1.5));
    return { now, share: Math.min(1, now / want), done: now >= want, text: `${now} clicks in 28 days, aiming for ${want}` };
  }
  if (g.k === "rival") {
    const xs = towns.filter((t) => (t.above || []).length || t.rank), low = String(g.name).toLowerCase(), n = xs.filter((t) => (t.above || []).some((a) => a.toLowerCase() === low)).length;
    return xs.length ? { now: n, share: 1 - n / xs.length, done: n / xs.length < 0.3, text: `${g.name} is above in ${n} of ${plural(xs.length, "town")}` } : unknown("Needs an area scan");
  }
  if (g.k === "service") {
    const low = String(g.name).toLowerCase(), r = (d.report?.rows || []).filter((x) => x.q.toLowerCase().includes(low)).sort((a, b) => (a.pos || 99) - (b.pos || 99))[0];
    return r ? { now: r.pos, share: spotPoints(r.pos) / 100, done: !!r.pos && r.pos <= 3, text: r.pos ? `“${r.q}” is #${r.pos}` : `“${r.q}” isn't found yet` } : unknown("Add it as a keyword and check positions");
  }
  return unknown("");
}
export const goalText = (g) => GOALS[g.k]?.say(g) || "";

// ------------------------------------------------------------------ on, off and for how long
export const UNTIL = { week: "One week", month: "One month", goal: "Until a goal is reached", open: "Until I stop it" };
export const endsAt = (kind, from = Date.now()) => (kind === "week" ? new Date(from + 7 * DAY).toISOString() : kind === "month" ? new Date(from + 30 * DAY).toISOString() : null);
const startOf = (d, t) => { const g = gradeOf(d); return { t, score: g.score, parts: Object.fromEntries(g.parts.map((p) => [p.id, p.score])), reach: reachOf(d.area), reviews: reviewsOf(d).mine, clicks: clicks28(d.gsc) }; };
/** The start with what wasn't measured then filled in from now. null: nothing to add. */
export function fillStart(start, d, now = Date.now()) {
  const n = startOf(d, new Date(now).toISOString()); if (!start) return n;
  const out = { ...start, parts: { ...start.parts } }; let any = false;
  for (const k of ["score", "reach", "reviews", "clicks"]) if (out[k] == null && n[k] != null) { out[k] = n[k]; any = true; }
  for (const [k, v] of Object.entries(n.parts)) if (out.parts[k] == null && v != null) { out.parts[k] = v; any = true; }
  return any ? out : null;
}
/** Turn it on (or change it). The numbers of that day are kept once, to compare with at the end. */
export function turnOn(cfg, { goals, until }, d, now = Date.now()) {
  const fresh = !isOn(cfg, d, now), t = new Date(now).toISOString(), same = !fresh && cfg.until?.kind === until;
  return { t, on: true, since: fresh ? t : cfg.since, until: same ? cfg.until : { kind: UNTIL[until] ? until : "open", ends: endsAt(until, now) }, goals: goals.filter((x) => GOALS[x.k]),
    start: fresh || !cfg.start ? startOf(d, t) : cfg.start };
}
export const turnOff = (cfg, now = Date.now()) => ({ ...cfg, on: false, t: new Date(now).toISOString() });
/** { on, why }: "off", "ended" (its time is up), "reached" (every goal, when that was the end), "on". */
export function stateOf(cfg, d = {}, now = Date.now()) {
  if (!cfg?.on) return { on: false, why: "off" };
  if (cfg.until?.ends && Date.parse(cfg.until.ends) <= now) return { on: false, why: "ended" };
  if (cfg.until?.kind === "goal" && cfg.goals?.length && cfg.goals.every((g) => goalProgress(g, d, cfg.start).done)) return { on: false, why: "reached" };
  return { on: true, why: "on" };
}
export const isOn = (cfg, d, now) => stateOf(cfg, d, now).on;
export function untilText(cfg) {
  const k = cfg?.until?.kind;
  return cfg?.until?.ends ? `until ${dayOf(cfg.until.ends)}` : k === "goal" ? "until its goals are reached" : "until you stop it";
}
/** The report of the last run, and anything it is waiting for the person to answer. */
export const lastRun = (log) => log?.runs?.[0] || null;
export const addRun = (log, run, now = Date.now()) => ({ ...(log || {}), t: new Date(now).toISOString(), runs: [{ t: new Date(now).toISOString(), ...run }, ...(log?.runs || [])].slice(0, 40) });

// ------------------------------------------------------------------ what the AI chat gets
const RAW = "https://raw.githubusercontent.com/F0rger123/CLAUDE-SEO-GOD-MODE/main/workflows/autopilot.md";
/** The facts of a run, in words: grade, stage, goals with their progress. Used by the setup message and by each run. */
export function briefText(d, cfg) {
  const g = gradeOf(d), st = STAGES[stageOf(d)], weak = g.parts.filter((p) => p.score != null).sort((a, b) => (100 - b.score) * b.weight - (100 - a.score) * a.weight), miss = g.parts.filter((p) => p.score == null);
  const was = cfg?.start?.score;
  return `BUSINESS: ${d.biz.name} (${d.biz.origin})${d.biz.category ? `, ${d.biz.category}` : ""}
GRADE (INFERRED from what was measured): ${g.score == null ? "too little measured for a grade" : `${g.score}/100, ${g.letter}`}${was != null && g.score != null && cfg.start.t ? `; ${was} when Autopilot started on ${cfg.start.t.slice(0, 10)}` : ""} (${g.measured} of ${g.total} parts measured)
${g.parts.map((p) => `- ${p.label}: ${p.score == null ? "UNKNOWN" : p.score}. ${p.why}`).join("\n")}
STAGE: ${st.label}. ${st.say} First: ${st.first}
GOALS, most important first:
${(cfg?.goals || []).map((x, i) => `${i + 1}. ${goalText(x)}. Now: ${goalProgress(x, d, cfg.start).text}.`).join("\n") || "- none chosen: ask the owner"}
MOST TO GAIN: ${weak.slice(0, 3).map((p) => p.label).join(", ") || "unknown"}.${miss.length ? ` NOT MEASURED (UNKNOWN, don't guess): ${miss.map((p) => p.label).join(", ")}.` : ""}`;
}
/** The message that makes an AI chat this business's own Autopilot chat. */
export function setupPrompt(d, cfg) {
  return `You are the Autopilot chat for ${d.biz.name}. From now on this chat is where I hear about this business, and you keep improving it ${untilText(cfg).replace("you stop", "I stop")}.

Follow the Autopilot workflow of SEO God Mode, "Link a chat": workflows/autopilot.md in the skill, or ${RAW}
It registers this chat, finds the website's code, sets up the repeating run and does the first one. I turned Autopilot on for this business: that is my yes for the repeating run on this one website. It isn't a yes to anything the workflow says to ask me first.

${briefText(d, cfg)}

If you can't run a skill or a schedule here, work from the facts above: tell me the one change most likely to reach goal 1, write it, show it to me before it goes live, and tell me when to compare.`;
}

// ------------------------------------------------------------------ the app's card and settings
const bar = (n, plain) => `<span class="apbar" aria-hidden="true"><i class="${n == null || plain ? "" : n >= 80 ? "s-pass" : n >= 60 ? "s-part" : "s-fail"}" style="width:${n == null ? 0 : Math.max(3, n)}%"></i></span>`;
const goalsHtml = (cfg, d) => `<ul class="apgoals">${cfg.goals.map((g) => { const p = goalProgress(g, d, cfg.start); return `<li><b>${esc(goalText(g))}${p.done ? " <i class=\"s-pass\">reached</i>" : ""}</b><small>${esc(p.text)}</small>${bar(p.share == null ? null : Math.round(p.share * 100), !p.done)}</li>`; }).join("")}</ul>`;
/** A site's Autopilot card: the grade, what makes it up, and what Autopilot is doing. */
export function autopilotHtml(d, cfg, log) {
  const g = gradeOf(d), st = STAGES[stageOf(d)], s = stateOf(cfg, d), run = lastRun(log), was = cfg?.start?.score;
  const status = s.on ? `On ${untilText(cfg)}` : s.why === "ended" ? "Its time is up" : s.why === "reached" ? "Every goal reached" : "Off";
  return `<section class="apilot" aria-label="Autopilot"><div class="aphead"><div><h2>Business grade</h2><p>${esc(st.label)}. ${esc(st.say)}</p></div><div class="apgrade ${g.score == null ? "" : g.score >= 80 ? "s-pass" : g.score >= 60 ? "s-part" : "s-fail"}"><b>${g.letter || "–"}</b><small>${g.score == null ? "not yet" : `${g.score}/100`}</small></div></div>
    <details class="fold"><summary>What makes it up <small>${g.measured} of ${g.total} measured</small></summary><ul class="apparts">${g.parts.map((p) => `<li><b>${esc(p.label)}</b><span>${p.score ?? "–"}</span>${bar(p.score)}<small>${esc(p.why)}</small></li>`).join("")}</ul><p class="unknowns">Each part is measured. How much each one counts is this app's own judgement, not Google's.</p></details>
    <div class="apstate ${s.on ? "on" : ""}"><b>Autopilot</b><span>${esc(status)}</span></div>
    ${cfg?.goals?.length ? goalsHtml(cfg, d) : `<p class="aplede">Pick what this business should reach. An AI chat then works on it every week, tells you what it did, and checks whether it worked.</p>`}
    ${s.on && !log?.chat ? `<p class="apask"><b>One step left:</b> no AI chat is linked yet. Copy the setup message and paste it into the chat you want for this business.</p>` : ""}
    ${run ? `<div class="aprun"><small>${esc(log.chat?.title ? `${log.chat.title}, ` : "")}${esc(dayOf(run.t))}</small><p>${esc(run.did)}</p>${run.result ? `<p><b>Result:</b> ${esc(run.result)}</p>` : ""}${run.next ? `<p><b>Next:</b> ${esc(run.next)}</p>` : ""}${run.ask ? `<p class="apask"><b>Needs you:</b> ${esc(run.ask)}</p>` : ""}</div>` : ""}
    ${was != null && g.score != null && was !== g.score ? `<p class="unknowns">Grade was ${was} when Autopilot started.</p>` : ""}
    <div class="btns stack">${s.on ? `${log?.chat ? "" : `<button id="apcopy" class="primary">Copy the setup message</button>`}<button id="apset">Goals and how long</button>` : `<button id="apset" class="primary">${cfg ? "Turn Autopilot on again" : "Set goals and turn on Autopilot"}</button>`}</div></section>`;
}
/** The home screen's line for each business Autopilot works on. */
export function autopilotRows(list) {
  const xs = list.filter((x) => x.cfg?.on);
  return xs.length ? `<section class="aphome" aria-label="Autopilot"><h2 class="sec">Autopilot <small>${xs.length}</small></h2>${xs.map(({ site, cfg, log, d }) => { const s = stateOf(cfg, d), run = lastRun(log), g = gradeOf(d);
    const line = !s.on ? (s.why === "ended" ? "Time is up. Open it to see before and after." : "Every goal reached.") : !log?.chat ? "Needs an AI chat linked" : run?.ask ? `Needs you: ${run.ask}` : run ? `${dayOf(run.t)}: ${run.did}` : "Linked. First report still to come.";
    return `<button class="aprow${!s.on || !log?.chat || run?.ask ? " wants" : ""}" data-open="${esc(site.origin)}"><span class="aplet">${g.letter || "–"}</span><span><b>${esc(site.name)}</b><small>${esc(line)}</small></span></button>`; }).join("")}</section>` : "";
}
/** The settings form. rivals: names to pick from. */
export function goalsForm(d, cfg, rivals = []) {
  const sug = suggestGoals(d), have = new Map((cfg?.goals || sug.slice(0, 2)).map((g) => [g.k, g])), why = new Map(sug.map((g) => [g.k, g.why])), val = (k) => have.get(k) || sug.find((g) => g.k === k) || {};
  const opt = (v, l, on) => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(l)}</option>`, names = [...new Set([val("rival").name, ...rivals].filter(Boolean))];
  const more = {
    reach: `<label>How far <select id="apmiles" class="search">${REACH.map((r) => opt(r, `${r} miles`, r === (val("reach").miles || 25))).join("")}</select></label>`,
    clients: `<label>Look for <select id="aplook" class="search">${Object.entries(BEST).map(([k, g]) => opt(k, g.label, k === (val("clients").look || "value"))).join("")}</select></label>`,
    reviews: `<label>How many <input id="apn" class="search" type="number" inputmode="numeric" min="1" max="5000" value="${+val("reviews").n || 25}"></label>`,
    rival: `<label>Which one <select id="aprival" class="search">${names.map((n) => opt(n, n, n === val("rival").name)).join("")}</select></label>`,
    service: `<label>Which one <input id="apsvc" class="search" value="${esc(val("service").name || "")}" placeholder="${esc(d.biz.services?.[0] || "The service")}"></label>`,
  };
  const until = cfg?.until?.kind || "month";
  return `<form id="apform"><p class="lede">Tick what matters. The order below is the order it works in.</p>
    <ul class="appick">${Object.entries(GOALS).filter(([k]) => k !== "rival" || names.length).map(([k, g]) => `<li><label class="apcheck"><input type="checkbox" data-goal="${k}"${have.has(k) ? " checked" : ""}><span><b>${esc(g.label)}</b>${why.has(k) ? `<small>${esc(why.get(k))}</small>` : ""}</span></label>${more[k] ? `<div class="apmore">${more[k]}</div>` : ""}</li>`).join("")}</ul>
    <fieldset class="apuntil"><legend>Keep going for</legend>${Object.entries(UNTIL).map(([k, l]) => `<label><input type="radio" name="apuntil" value="${k}"${k === until ? " checked" : ""}><span>${l}</span></label>`).join("")}</fieldset>
    <div class="btns stack"><button class="primary">${cfg?.on ? "Save" : "Turn on Autopilot"}</button>${cfg?.on ? `<button type="button" id="apoff" class="danger">Turn it off</button>` : ""}</div>
    <p class="unknowns">The app keeps the goals and shows the reports. The work is done by an AI chat you link, on a computer that is on.</p></form>`;
}
/** Read the form: { goals, until } or { error }. */
export function readGoals(root) {
  const $ = (s) => root.querySelector(s), goals = [];
  for (const x of root.querySelectorAll("[data-goal]:checked")) {
    const k = x.dataset.goal, g = { k };
    if (k === "reach") g.miles = +$("#apmiles").value;
    if (k === "clients") g.look = $("#aplook").value;
    if (k === "reviews") { g.n = Math.round(+$("#apn").value); if (!(g.n > 0)) return { error: "Type how many reviews to aim for." }; }
    if (k === "rival") g.name = $("#aprival").value;
    if (k === "service") { g.name = $("#apsvc").value.trim().slice(0, 80); if (!g.name) return { error: "Type the service to get known for." }; }
    goals.push(g);
  }
  return goals.length ? { goals, until: $('[name="apuntil"]:checked')?.value || "open" } : { error: "Tick at least one goal." };
}
