/**
 * The monthly client report: one month of a business, in plain English, from what is already saved (Search Console,
 * scans, keyword positions, area map, AI answers, the log of what happened). Nothing is fetched and nothing is
 * estimated: a part without data for that month is left out. Shared by the extension and the phone app.
 *
 * monthData() picks the facts, reportHtml() lays them out (a web page to open or print), reportPdf() makes a PDF of it.
 */
import { delta, gscChart, monthEnd, points, shiftMonth, totals } from "./gsc.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n) => Math.round(n).toLocaleString("en-US"), on = (t) => String(t || "").slice(0, 10), plural = (n, w) => `${num(n)} ${w}${n === 1 ? "" : "s"}`;
const day = (t) => new Date(on(t) + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const monthName = (m, y = true) => new Date(m + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "long", ...(y ? { year: "numeric" } : {}), timeZone: "UTC" });
const pathOf = (u) => { try { return decodeURI(new URL(u).pathname); } catch { return u; } };

/** The months a report can be made for: the finished ones with any data (newest first), then this month so far. */
export function monthsWith({ trend = [], kwpos = [], log = [], gsc = null }, today = new Date().toISOString().slice(0, 10)) {
  const cur = today.slice(0, 7), have = new Set([...trend.map((p) => on(p.t).slice(0, 7)), ...kwpos.map((p) => on(p.t).slice(0, 7)), ...log.map((p) => on(p.t).slice(0, 7)), ...(gsc?.days || []).map((d) => d[0].slice(0, 7))]);
  const past = [...have].filter((m) => m && m < cur).sort().reverse().slice(0, 15);
  return have.has(cur) ? (past.length ? [past[0], cur, ...past.slice(1)] : [cur]) : past;
}

/** d: { site, trend, scan, area, kwpos, ai, gsc, log, moves, rivals: [{ name, trend }] }, m: "2026-11". */
export function monthData(d, m, today = new Date().toISOString().slice(0, 10)) {
  const from = m + "-01", end = monthEnd(m), to = end < today ? end : today, inside = (t) => on(t) >= from && on(t) <= to, prev = shiftMonth(m, -1);
  const last = (xs, f = () => true) => [...(xs || [])].filter(f).sort((a, b) => String(a.t).localeCompare(String(b.t))).at(-1) || null;
  const out = { site: d.site, m, from, to, part: to < end };

  if (d.gsc?.days?.length) {
    const g = d.gsc, lastDay = g.days.at(-1)[0], upTo = to < lastDay ? to : lastDay, now = totals(g.days, from, upTo), n = +upTo.slice(8);
    if (upTo >= from && (now.i || now.c)) {
      // A month that isn't finished is compared with the same number of days of the month before.
      const pEnd = upTo === end ? monthEnd(prev) : [`${prev}-${String(n).padStart(2, "0")}`, monthEnd(prev)].sort()[0], before = totals(g.days, prev + "-01", pEnd), y = shiftMonth(m, -12);
      const lists = g.month?.m === m ? { queries: g.month.queries, pages: g.month.pages, when: "month" } : g.end >= from && g.start <= upTo && m === g.end.slice(0, 7) ? { queries: g.queries, pages: g.pages, when: `${day(g.start)} to ${day(g.end)}` } : null;
      out.google = { now, before, part: upTo < end, year: totals(g.days, y + "-01", upTo === end ? monthEnd(y) : `${y}-${String(Math.min(n, 28)).padStart(2, "0")}`), upTo, since: g.days[0][0] > from ? g.days[0][0] : null,
        chart: points(g.days, from, upTo, "c"), shown: points(g.days, from, upTo, "i"), lists, compared: before.full };
      const A = g.ai?.days?.length ? totals(g.ai.days, from, upTo) : null, B = A && totals(g.ai.days, prev + "-01", pEnd);
      if (A?.i) out.google.ai = { now: A, before: B, pages: (lists?.when === "month" ? g.month.aiPages : lists && g.ai.pages) || [] };
    }
  }

  const endScore = last(d.trend, (p) => inside(p.t)), startScore = last(d.trend, (p) => on(p.t) < from) || (d.trend || []).filter((p) => inside(p.t))[0];
  if (endScore) out.score = { now: endScore, before: startScore && startScore.t !== endScore.t ? startScore : null };
  if (endScore) out.rivalScores = (d.rivals || []).map((r) => ({ name: r.name, p: last(r.trend, (p) => on(p.t) <= to) })).filter((r) => r.p).sort((a, b) => b.p.overall - a.p.overall).slice(0, 5);

  const qs = [...new Set((d.kwpos || []).map((r) => r.q))].filter((q) => !d.site.keywords?.length || d.site.keywords.includes(q));
  out.keywords = qs.map((q) => { const xs = d.kwpos.filter((r) => r.q === q), now = last(xs, (r) => inside(r.t)); return now && { q, now: now.pos, of: now.of, before: last(xs, (r) => on(r.t) < from) }; }).filter(Boolean).sort((a, b) => (a.now ?? 99) - (b.now ?? 99)).slice(0, 15);

  if (d.area?.towns && inside(d.area.t)) {
    const read = d.area.towns.filter((t) => t.read), google = read.some((t) => t.src);
    out.area = { t: d.area.t, google, n: read.length, first: read.filter((t) => t.rank === 1 && !(google && t.viaMaps)).length, top3: read.filter((t) => t.rank && t.rank <= 3 && !(google && t.viaMaps)).length,
      towns: read.filter((t) => t.rank).sort((a, b) => a.rank - b.rank).slice(0, 12).map((t) => ({ label: t.label, rank: t.rank, via: google && !!t.viaMaps })) };
  }
  const rows = d.ai?.rows || [];
  if (rows.length && inside(d.ai.t)) out.ai = { t: d.ai.t, n: rows.length, named: rows.filter((r) => (r.mentioned || []).some((x) => x.origin === d.site.origin)).length };

  // What happened that month; the same thing said twice (an alert that came back) counts once.
  const seen = new Set(), log = (d.log || []).filter((x) => inside(x.t) && !seen.has(x.title) && seen.add(x.title));
  out.wins = log.filter((x) => x.kind === "win").slice(-6); out.worse = log.filter((x) => x.kind === "alert").slice(-6); out.rivals = log.filter((x) => x.kind === "rival").slice(-8);
  out.next = (d.moves || []).filter((x) => x.kind === "do" && !/\|(scan|rescan|rearea|month)(:|$)/.test(x.id)).slice(0, 4);
  return out;
}

/** The month in two to four sentences: the first thing a client reads. */
export function summaryOf(x) {
  const out = [], g = x.google, moved = (a, b) => (a === b ? "the same as" : a > b ? "up from" : "down from");
  if (g) out.push(`Google showed the website ${num(g.now.i)} times and ${plural(g.now.c, "person")} clicked through`.replace("persons", "people") + (g.compared ? `, ${moved(g.now.c, g.before.c)} ${num(g.before.c)} ${g.part ? "in the same days of" : "in"} ${monthName(shiftMonth(x.m, -1), false)}.` : "."));
  if (g?.ai?.now.c && g.ai.now.c <= g.now.c) out.push(`${num(g.ai.now.c)} of those came from Google's AI answers.`);
  if (x.score) out.push(`The website scores ${x.score.now.overall} out of 100${x.score.before ? `, ${moved(x.score.now.overall, x.score.before.overall)} ${x.score.before.overall}` : ""}.`);
  if (x.area) out.push(`It's in the top 3 on ${x.area.google ? "Google" : "Google Maps"} in ${x.area.top3} of ${plural(x.area.n, "town")} checked${x.area.first ? `, and first in ${x.area.first}` : ""}.`);
  if (x.rivals.length) out.push(`We saw ${plural(x.rivals.length, "move")} by competitors.`);
  return out;
}

const CSS = `.cr{box-sizing:border-box;width:794px;max-width:100%;margin:0 auto;padding:48px 56px;background:#fff;color:#000;font:15px/1.5 "Segoe UI Variable Text","Segoe UI",Roboto,-apple-system,system-ui,sans-serif;font-variant-numeric:tabular-nums}
.cr *{box-sizing:border-box}.cr .hd{display:flex;justify-content:space-between;gap:20px;align-items:flex-end;background:#000;color:#fff;margin:-48px -56px 28px;padding:40px 56px 32px}
.cr h1{font-size:34px;line-height:1.1;margin:0;font-weight:800;overflow-wrap:anywhere}.cr .hd p{margin:8px 0 0;color:#c8c8c8}.cr .hd .mo{font-size:18px;font-weight:700;text-align:right;white-space:nowrap}.cr .hd .mo small{display:block;color:#c8c8c8;font-size:13px;font-weight:400}
.cr h2{font-size:20px;margin:0 0 10px;font-weight:800}.cr section{margin:0 0 30px}.cr .sum{font-size:18px;line-height:1.5}.cr .sum p{margin:0 0 6px}.cr .note{border-left:4px solid #000;padding:2px 0 2px 16px;white-space:pre-wrap}
.cr .tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:0 0 14px}.cr .tiles div{border:1px solid #ddd;border-radius:12px;padding:12px 14px}.cr .tiles small{display:block;color:#5c5c5c;font-size:13px}.cr .tiles b{display:block;font-size:26px;line-height:1.2}.cr .tiles i{font-style:normal;font-size:13px;font-weight:700;color:#5c5c5c}
.cr .up{color:#15803d!important}.cr .down{color:#c81e1e!important}.cr table{width:100%;border-collapse:collapse;font-size:14px;margin:4px 0 0}.cr th{text-align:left;color:#5c5c5c;font-weight:600;font-size:13px}.cr th,.cr td{padding:7px 8px 7px 0;border-bottom:1px solid #e4e4e4;vertical-align:top;overflow-wrap:anywhere}.cr th+th,.cr td+td{text-align:right;white-space:nowrap;width:84px}
.cr ul{list-style:none;margin:0;padding:0}.cr li{padding:9px 0;border-bottom:1px solid #e4e4e4}.cr li p{margin:2px 0 0;color:#444}.cr .fine{color:#5c5c5c;font-size:13px;margin:8px 0 0}.cr .cap{font-weight:700;margin:10px 0 2px;font-size:14px}
.cr svg{width:100%;height:auto;display:block}.cr .grid{stroke:#e4e4e4;stroke-width:1}.cr .ax{fill:#5c5c5c;font-size:9px;font-family:"Segoe UI",Roboto,sans-serif}.cr .ln{fill:none;stroke:#000;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.cr .foot{border-top:1px solid #000;padding-top:12px;color:#5c5c5c;font-size:13px;margin:0}`;

const tile = (label, value, d, extra = "") => `<div><small>${label}</small><b>${value}</b><i class="${d?.cls || ""}">${d ? esc(d.text) : extra || "&#160;"}</i></div>`;
const change = (now, before) => (before == null || now == null ? null : now === before ? { cls: "", text: "same" } : { cls: now > before ? "up" : "down", text: `${now > before ? "+" : "−"}${Math.abs(now - before)}` });
const items = (xs) => `<ul>${xs.map((x) => `<li><b>${esc(x.title)}</b><p>${esc(x.why)}</p></li>`).join("")}</ul>`;

/** The report's body. Each <section> stays in one piece in the PDF. opts: { by, note }. */
export function reportBody(x, { by = "", note = "" } = {}) {
  const g = x.google, s = x.score, secs = [], sec = (title, html) => secs.push(`<section>${title ? `<h2>${title}</h2>` : ""}${html}</section>`), before = monthName(shiftMonth(x.m, -1), false);
  sec("", `<div class="sum">${summaryOf(x).map((t) => `<p>${esc(t)}</p>`).join("") || "<p>There isn't much to report for this month yet.</p>"}</div>`);
  if (note.trim()) sec("A note from us", `<div class="note">${esc(note.trim())}</div>`);
  if (g) {
    const d = (k) => (g.compared ? delta(k, g.now, g.before) : null);
    sec("Google Search", `<div class="tiles">${tile("Clicks", num(g.now.c), d("c"))}${tile("Times shown", num(g.now.i), d("i"))}${tile("Click rate", g.now.ctr == null ? "–" : (g.now.ctr * 100).toFixed(1) + "%", d("ctr"))}${tile("Average spot", g.now.p == null ? "–" : g.now.p.toFixed(1), d("p"))}</div>
      ${g.chart.length > 1 ? `<p class="cap">Clicks each day</p>${gscChart(g.chart, [], "c", { w: 680, h: 150, live: false })}<p class="cap">Times shown each day</p>${gscChart(g.shown, [], "i", { w: 680, h: 150, live: false })}` : ""}
      <p class="fine">${g.compared ? `Changes are next to ${g.part ? `the same days of ${before}` : before}. ` : ""}${g.since ? `Google has numbers for this site since ${day(g.since)}. ` : ""}${g.year.full ? `${monthName(shiftMonth(x.m, -12))}: ${plural(g.year.c, "click")}. ` : ""}${g.upTo < x.to ? `Google's numbers go up to ${day(g.upTo)}. ` : ""}An average spot of 1 is the top result; lower is better.</p>`);
    const table = (rows, head, name) => `<table><tr><th>${head}</th><th>Clicks</th><th>Shown</th><th>Spot</th></tr>${rows.map((r) => `<tr><td>${esc(name(r.k))}</td><td>${num(r.c)}</td><td>${num(r.i)}</td><td>${r.p ?? "–"}</td></tr>`).join("")}</table>`;
    if (g.lists) {
      const fine = g.lists.when === "month" ? "" : `<p class="fine">${g.lists.when}.</p>`, q = g.lists.queries.filter((r) => r.i).slice(0, 10), p = g.lists.pages.filter((r) => r.i).slice(0, 8);
      if (q.length) sec("What people searched", table(q, "Search", (k) => k) + `<p class="fine">Google leaves out rare searches to protect privacy, so these add up to less than the total.</p>${fine}`);
      if (p.length) sec("Pages people found", table(p, "Page", (k) => (pathOf(k) === "/" ? "Homepage" : pathOf(k))) + fine);
    }
    if (g.ai) {
      const d2 = (k) => (g.ai.before.full ? delta(k, g.ai.now, g.ai.before) : null), ap = g.ai.pages.filter((r) => r.i).slice(0, 6);
      sec("Google's AI answers", `<p>How often the answers Google writes itself (AI Overviews and AI Mode) showed the website. These are part of the Google numbers above.</p>
      <div class="tiles">${tile("Clicks", num(g.ai.now.c), d2("c"))}${tile("Times shown", num(g.ai.now.i), d2("i"))}${tile("Click rate", (g.ai.now.ctr * 100).toFixed(1) + "%", d2("ctr"))}</div>
      ${ap.length ? `<table><tr><th>Page</th><th>Clicks</th><th>Shown</th></tr>${ap.map((r) => `<tr><td>${esc(pathOf(r.k) === "/" ? "Homepage" : pathOf(r.k))}</td><td>${num(r.c)}</td><td>${num(r.i)}</td></tr>`).join("")}</table>${g.lists.when === "month" ? "" : `<p class="fine">Pages: ${g.lists.when}.</p>`}` : ""}`);
    }
  }
  if (x.area || x.keywords.length) sec("Where you rank", `${x.keywords.length ? `<table><tr><th>Search</th><th>Before</th><th>Now</th></tr>${x.keywords.map((k) => `<tr><td>${esc(k.q)}</td><td>${k.before ? (k.before.pos ? "#" + k.before.pos : "–") : ""}</td><td>${k.now ? "#" + k.now : "–"}</td></tr>`).join("")}</table><p class="fine">“–” means not on the results we checked. Google shows different people different results.</p>` : ""}
      ${x.area ? `<p class="cap">Town by town, ${day(x.area.t)}</p>${x.area.towns.length ? `<table><tr><th>Town</th><th>Spot</th></tr>${x.area.towns.map((t) => `<tr><td>${esc(t.label)}</td><td>#${t.rank}${t.via ? " on Maps" : ""}</td></tr>`).join("")}</table>` : `<p>Not found yet in the ${plural(x.area.n, "town")} checked.</p>`}` : ""}`);
  if (s) sec("Website health", `<div class="tiles">${[["Overall", "overall"], ["Google search", "seo"], ["Answer boxes", "aeo"], ["AI search", "geo"]].map(([l, k]) => tile(l, s.now[k] ?? "–", change(s.now[k], s.before?.[k]))).join("")}</div><p class="fine">Scored out of 100 on ${day(s.now.t)}${s.before ? `, next to ${day(s.before.t)}` : ""}. It measures how well the site is built for search, not how many visitors it gets.</p>`);
  if (x.ai) sec("ChatGPT", `<p>ChatGPT named the business in ${x.ai.named} of ${plural(x.ai.n, "question")} we asked on ${day(x.ai.t)}.</p>`);
  if (x.wins.length) sec("What went well", items(x.wins));
  if (x.worse.length) sec("What we're watching", items(x.worse));
  if (x.rivals.length || x.rivalScores?.length) sec("What competitors did", `${x.rivals.length ? items(x.rivals) : `<p>No new pages, titles or review jumps seen this month.</p>`}${x.rivalScores?.length ? `<p class="cap">Website scores</p><table><tr><th>Business</th><th>Score</th></tr>${[{ name: x.site.name, p: s.now, me: 1 }, ...x.rivalScores].sort((a, b) => b.p.overall - a.p.overall).map((r) => `<tr><td>${r.me ? `<b>${esc(r.name)}</b>` : esc(r.name)}</td><td>${r.p.overall}</td></tr>`).join("")}</table>` : ""}`);
  if (x.next.length) sec("What we'd do next", items(x.next));
  return `<div class="hd"><div><h1>${esc(x.site.name)}</h1><p>${esc(new URL(x.site.origin).hostname.replace(/^www\./, ""))}</p></div><div class="mo">${monthName(x.m)}${x.part ? `<small>so far, to ${day(x.to)}</small>` : "<small>Monthly report</small>"}</div></div>
    ${secs.join("")}<p class="foot">${by ? `Prepared by ${esc(by)}. ` : ""}Numbers come from ${[g && "Google Search Console", (x.area || x.keywords.length) && "Google searches made for this report", s && "a scan of the whole website"].filter(Boolean).join(", ") || "saved scans"}.</p>`;
}
export const reportHtml = (x, opts) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(x.site.name)}, ${monthName(x.m)}</title><style>body{margin:0;background:#ececec}${CSS}@page{margin:12mm}@media print{body{background:#fff}.cr{width:auto;padding:0}.cr .hd{margin:0 0 24px;padding:24px;-webkit-print-color-adjust:exact;print-color-adjust:exact}.cr section,.cr tr,.cr li{break-inside:avoid}}@media(max-width:640px){.cr{padding:28px 20px}.cr .hd{margin:-28px -20px 22px;padding:28px 20px;display:block}.cr .hd .mo{text-align:left;margin-top:12px}.cr .tiles{grid-template-columns:1fr 1fr}}</style></head><body><main class="cr">${reportBody(x, opts)}</main></body></html>`;

// ---------------------------------------------------------------- PDF
const PW = 794, PH = 1123, PAD = 40;
/**
 * The report as a PDF (A4 pages), made on this device: each page is drawn as a picture and put in a PDF. Pages break
 * between sections, or between rows when one section is longer than a page. Returns a Blob.
 */
export async function reportPdf(x, opts) {
  const host = document.createElement("div");
  // In a shadow root, so the app's own styles don't reach it.
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${PW}px;`;
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${CSS}</style><div class="cr" style="max-width:none">${reportBody(x, opts)}</div>`;
  document.body.append(host);
  try {
    await document.fonts?.ready;
    const el = root.querySelector(".cr"), top = el.getBoundingClientRect().top, H = Math.ceil(el.getBoundingClientRect().height);
    // Where a page may end: after a section, else after a row, a list item or a chart.
    const ends = (sel) => [...el.querySelectorAll(sel)].map((n) => n.getBoundingClientRect().bottom - top), big = ends("section"), small = ends("section>*, tr, li").sort((a, b) => a - b);
    const cuts = [0];
    while (H - cuts.at(-1) > PH - (cuts.length > 1 ? PAD : 0)) {
      const a = cuts.at(-1), max = a + PH - PAD - (cuts.length > 1 ? PAD : 0), fit = (xs, min) => xs.filter((y) => y <= max && y > a + min).at(-1);
      cuts.push(Math.ceil(fit(big, PH * 0.6) ?? fit(small, PH * 0.3) ?? max));
    }
    const xml = new XMLSerializer().serializeToString(el), scale = 2;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PW * scale}" height="${H * scale}" viewBox="0 0 ${PW} ${H}"><foreignObject width="${PW}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${CSS.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</style>${xml}</div></foreignObject></svg>`;
    const im = new Image(); im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); await im.decode();
    const pages = [];
    for (const [i, a] of cuts.entries()) {
      const b = Math.min(cuts[i + 1] ?? H, H), cv = Object.assign(document.createElement("canvas"), { width: PW * scale, height: PH * scale }), c = cv.getContext("2d");
      c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height);
      c.drawImage(im, 0, a * scale, PW * scale, (b - a) * scale, 0, (i ? PAD : 0) * scale, PW * scale, (b - a) * scale);
      if (cuts.length > 1) { c.fillStyle = "#5c5c5c"; c.font = `${12 * scale}px "Segoe UI", Roboto, sans-serif`; c.textAlign = "right"; c.fillText(`${i + 1} of ${cuts.length}`, (PW - 56) * scale, (PH - 14) * scale); }
      pages.push({ w: cv.width, h: cv.height, jpg: Uint8Array.from(atob(cv.toDataURL("image/jpeg", 0.9).split(",")[1]), (ch) => ch.charCodeAt(0)) });
    }
    return pdfOf(pages, `${x.site.name}, ${monthName(x.m)}`);
  } finally { host.remove(); }
}
/** A PDF with one JPEG per A4 page. */
export function pdfOf(pages, title = "") {
  const enc = new TextEncoder(), parts = [], at = []; let len = 0;
  const put = (d) => { const b = typeof d === "string" ? enc.encode(d) : d; parts.push(b); len += b.length; };
  const obj = (n, head, body) => { at[n] = len; put(`${n} 0 obj\n${head}`); if (body) { put("\nstream\n"); put(body); put("\nendstream"); } put("\nendobj\n"); };
  const utf16 = "FEFF" + [...title].map((c) => [...Array(c.length).keys()].map((i) => c.charCodeAt(i).toString(16).padStart(4, "0")).join("")).join("");
  put("%PDF-1.4\n"); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, "<</Type/Catalog/Pages 2 0 R>>"); obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 3} 0 R`).join(" ")}]>>`); obj(3, `<</Title<${utf16}>/Producer(SEO God Mode)>>`);
  pages.forEach((p, i) => {
    const n = 4 + i * 3, draw = enc.encode("q 595 0 0 842 0 0 cm /I Do Q");
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${n + 1} 0 R/Resources<</XObject<</I ${n + 2} 0 R>>>>>>`);
    obj(n + 1, `<</Length ${draw.length}>>`, draw);
    obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpg.length}>>`, p.jpg);
  });
  const start = len, count = 4 + pages.length * 3;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${Array.from({ length: count - 1 }, (_, i) => String(at[i + 1]).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<</Size ${count}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}

// ---------------------------------------------------------------- the form, the same on both
/** saved: { by, note }. IDs: crm (month), crby, crnote. */
export const reportForm = (months, cur, saved = {}) => `<div class="field"><label for="crm">Month</label><select id="crm" class="search">${months.map((m) => `<option value="${m}" ${m === cur ? "selected" : ""}>${monthName(m)}${m === new Date().toISOString().slice(0, 7) ? " (so far)" : ""}</option>`).join("")}</select></div>
  <div class="field"><label for="crby">Your name or agency (optional)</label><input id="crby" class="search" value="${esc(saved.by || "")}" maxlength="80"></div>
  <div class="field"><label for="crnote">A note to the client (optional)</label><textarea id="crnote" class="search" rows="3" maxlength="1500">${esc(saved.note || "")}</textarea></div>`;
export const reportFile = (site, m, ext) => `${new URL(site.origin).hostname.replace(/^www\./, "").replace(/[^a-z0-9]+/gi, "-")}-report-${m}.${ext}`;
