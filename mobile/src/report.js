/**
 * Client report as a picture (1080 × 1350, the size that fits a phone screen and most chats), to send in one tap.
 *  - "Before": where the site stands now: Overall, SEO, AEO and GEO, the top fixes with the points each adds, and
 *    where it ranks on Google Maps when the area was scanned.
 *  - "Before & after": its first scan next to its newest, each score's change, and how many checks it fails now.
 * Only saved scans and scores are shown; nothing is estimated.
 */
const W = 1080, H = 1350;
const C = { bg: "#000000", ink: "#FFFFFF", muted: "rgba(255,255,255,.62)", faint: "rgba(255,255,255,.16)", pass: "#4ADE80", part: "#FACC15", fail: "#F87171" };
const tone = (n) => (n == null ? C.faint : n >= 85 ? C.pass : n >= 65 ? C.part : C.fail);
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

function font() {
  const f = getComputedStyle(document.documentElement).getPropertyValue("--display").trim();
  return f || "system-ui, sans-serif";
}

/** The mark from the app icon: a diamond ring around a diamond core. */
function mark(g, x, y, s) {
  g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.scale(s / 284, s / 284);
  const sq = (h, r) => { g.moveTo(r - h, -h); g.arcTo(h, -h, h, h, r); g.arcTo(h, h, -h, h, r); g.arcTo(-h, h, -h, -h, r); g.arcTo(-h, -h, h, -h, r); g.closePath(); };
  g.fillStyle = C.ink; g.beginPath(); sq(100, 18); sq(74, 5); g.fill("evenodd");
  g.beginPath(); sq(40, 8); g.fill(); g.restore();
}

function ring(g, x, y, r, n, size, F) {
  g.lineWidth = r * 0.13; g.lineCap = "round";
  g.strokeStyle = C.faint; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
  if (n != null) { g.strokeStyle = tone(n); g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * n) / 100); g.stroke(); }
  g.fillStyle = n == null ? C.muted : r > 90 ? tone(n) : C.ink; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `800 ${size}px ${F}`; g.fillText(n == null ? "–" : String(n), x, y + size * 0.04);
}

function wrap(g, text, x, y, max, lh, lines = 2) {
  const words = String(text).split(/\s+/); let line = "", n = 0;
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (g.measureText(t).width > max && line) { if (++n === lines) { g.fillText(line.replace(/\W*$/, "") + "…", x, y); return y + lh; } g.fillText(line, x, y); y += lh; line = w; }
    else line = t;
  }
  if (line) { g.fillText(line, x, y); y += lh; }
  return y;
}

function pill(g, x, y, text, color, F) {
  g.font = `800 30px ${F}`; const w = g.measureText(text).width + 32;
  g.fillStyle = color + "26"; g.beginPath(); g.roundRect(x - w / 2, y - 24, w, 48, 24); g.fill();
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, x, y + 1);
}

function frame(g, F, title, name, host) {
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  mark(g, 96, 104, 64);
  g.fillStyle = C.ink; g.textAlign = "left"; g.textBaseline = "alphabetic";
  g.font = `700 30px ${F}`; g.fillText("SEO God Mode", 150, 115);
  g.fillStyle = C.muted; g.font = `600 30px ${F}`; g.textAlign = "right"; g.fillText(title, W - 72, 115);
  g.textAlign = "left"; g.fillStyle = C.ink; g.font = `800 68px ${F}`;
  const y = wrap(g, name, 72, 250, W - 144, 76, 2);
  g.fillStyle = C.muted; g.font = `500 32px ${F}`; g.fillText(host, 72, y + 2);
  return y + 40;
}

function footer(g, F, text) {
  g.strokeStyle = C.faint; g.lineWidth = 2; g.beginPath(); g.moveTo(72, H - 120); g.lineTo(W - 72, H - 120); g.stroke();
  g.fillStyle = C.muted; g.font = `500 26px ${F}`; g.textAlign = "left"; g.textBaseline = "alphabetic";
  wrap(g, text, 72, H - 70, W - 144, 34, 2);
}

/**
 * Draw the report and return it as a PNG data URL.
 * kind: "before" or "compare". first/last: score points ({ t, overall, seo, aeo, geo, failing }). fixes: the top
 * failing checks ([{ name, gain }]). area: the latest Google Maps area scan, or null. headline: its one-line summary.
 */
export async function reportImage({ kind, name, host, first, last, fixes = [], areaLine = "" }) {
  const cv = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = cv.getContext("2d"), F = font();
  await document.fonts?.ready?.catch?.(() => {});
  if (kind === "compare") {
    let y = frame(g, F, "Before & after", name, host);
    const cols = [[W * 0.27, "Before", first], [W * 0.73, "Now", last]];
    y += 40;
    for (const [x, label, p] of cols) {
      g.fillStyle = C.muted; g.font = `700 30px ${F}`; g.textAlign = "center"; g.textBaseline = "alphabetic";
      g.fillText(`${label} · ${day(p.t)}`, x, y);
      ring(g, x, y + 170, 125, p.overall, 96, F);
    }
    const d = last.overall - first.overall;
    g.fillStyle = C.ink; g.font = `800 56px ${F}`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("→", W / 2, y + 170);
    y += 360;
    pill(g, W / 2, y, `${d > 0 ? "+" : ""}${d} points Overall`, d > 0 ? C.pass : d < 0 ? C.fail : C.muted, F);
    y += 90;
    for (const [k, label] of [["seo", "SEO: Google search"], ["aeo", "AEO: answer boxes"], ["geo", "GEO: AI search"]]) {
      const a = first[k], b = last[k], dd = a != null && b != null ? b - a : null;
      g.fillStyle = C.faint; g.beginPath(); g.roundRect(72, y - 50, W - 144, 100, 22); g.fill();
      g.fillStyle = C.ink; g.font = `700 34px ${F}`; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(label, 108, y);
      g.textAlign = "right"; g.font = `800 40px ${F}`;
      g.fillStyle = C.muted; g.fillText(`${a ?? "–"}`, W - 330, y);
      g.fillStyle = C.ink; g.fillText("→", W - 270, y);
      g.fillStyle = tone(b); g.fillText(`${b ?? "–"}`, W - 190, y);
      if (dd) { g.fillStyle = dd > 0 ? C.pass : C.fail; g.font = `800 30px ${F}`; g.fillText(`${dd > 0 ? "+" : ""}${dd}`, W - 108, y); }
      y += 108;
    }
    if (first.failing != null && last.failing != null) {
      g.fillStyle = C.muted; g.font = `500 32px ${F}`; g.textAlign = "left"; g.textBaseline = "alphabetic";
      const fixed = first.failing - last.failing;
      wrap(g, fixed > 0 ? `${fixed} problem${fixed === 1 ? "" : "s"} fixed: ${first.failing} checks failing before, ${last.failing} now.` : `${last.failing} checks still failing (${first.failing} before).`, 72, y + 10, W - 144, 42, 2);
    }
    footer(g, F, `Rated with SEO God Mode on ${day(first.t)} and ${day(last.t)}: the same checks of the whole website each time.${areaLine ? ` Google Maps: ${areaLine}.` : ""}`);
  } else {
    let y = frame(g, F, "Website report", name, host);
    y += 30;
    ring(g, 250, y + 170, 160, last.overall, 120, F);
    g.fillStyle = C.muted; g.font = `700 30px ${F}`; g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillText("Overall", 250, y + 390);
    [["seo", "SEO"], ["aeo", "AEO"], ["geo", "GEO"]].forEach(([k, label], i) => {
      const yy = y + 50 + i * 120;
      ring(g, 600, yy, 46, last[k], 36, F);
      g.fillStyle = C.ink; g.font = `700 34px ${F}`; g.textAlign = "left"; g.textBaseline = "middle";
      g.fillText(label, 670, yy - 14);
      g.fillStyle = C.muted; g.font = `500 24px ${F}`; g.fillText(["Google search", "Answer boxes", "AI search"][i], 670, yy + 20);
    });
    y += 460;
    if (fixes.length) {
      g.fillStyle = C.ink; g.font = `800 40px ${F}`; g.textAlign = "left"; g.textBaseline = "alphabetic"; g.fillText("Top fixes", 72, y);
      y += 30;
      for (const f of fixes.slice(0, 4)) {
        if (y + 96 > H - 140) break; // never runs into the footer
        g.fillStyle = C.faint; g.beginPath(); g.roundRect(72, y, W - 144, 96, 22); g.fill();
        g.fillStyle = C.ink; g.font = `600 30px ${F}`; g.textAlign = "left"; g.textBaseline = "middle";
        wrap(g, f.name, 108, y + 48, W - 360, 34, 1);
        if (f.gain) { g.textAlign = "right"; g.fillStyle = C.pass; g.font = `800 30px ${F}`; g.fillText(`+${Math.round(f.gain)} pts`, W - 108, y + 48); }
        y += 112;
      }
    } else { g.fillStyle = C.muted; g.font = `500 32px ${F}`; g.fillText("No failing checks in this scan.", 72, y); }
    footer(g, F, `Rated with SEO God Mode on ${day(last.t)}: the whole website, scored out of 100.${areaLine ? ` Google Maps: ${areaLine}.` : ""}`);
  }
  return cv.toDataURL("image/png");
}

/**
 * The area scan as a picture for a client: each town on the map, coloured and labelled by the business's rank there
 * (#1–3 green, #4–10 yellow, lower or not found red, not read grey), with the scan's one-line summary.
 * Map tiles from OpenStreetMap (credited on the picture); a tile that can't load stays blank, the towns still show.
 */
export async function areaImage({ name, host, area, headline = "" }) {
  const cv = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = cv.getContext("2d"), F = font();
  await document.fonts?.ready?.catch?.(() => {});
  const web = area.towns.some((t) => t.src);
  let y = frame(g, F, "Where you rank", name, host);
  const towns = area.towns.filter((t) => t.lat != null && t.lng != null);
  const mx = 72, my = y, mw = W - 144, mh = H - 120 - 150 - my;
  // Web Mercator, the projection of the map tiles.
  const proj = (lat, lng, z) => { const s = 256 * 2 ** z, r = (lat * Math.PI) / 180; return [((lng + 180) / 360) * s, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * s]; };
  let z = 12, ps;
  for (; z > 3; z--) {
    ps = towns.map((t) => proj(t.lat, t.lng, z));
    const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
    if (Math.max(...xs) - Math.min(...xs) <= mw - 200 && Math.max(...ys) - Math.min(...ys) <= mh - 160) break;
  }
  ps = towns.map((t) => proj(t.lat, t.lng, z));
  const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
  const ox = (Math.min(...xs) + Math.max(...xs)) / 2 - mw / 2, oy = (Math.min(...ys) + Math.max(...ys)) / 2 - mh / 2;
  g.save(); g.beginPath(); g.roundRect(mx, my, mw, mh, 28); g.clip();
  g.fillStyle = "#1f1f1f"; g.fillRect(mx, my, mw, mh);
  const tile = (x, y2) => new Promise((ok) => {
    const im = new Image(); im.crossOrigin = "anonymous";
    const t = setTimeout(() => ok(null), 10000);
    im.onload = () => { clearTimeout(t); ok(im); }; im.onerror = () => { clearTimeout(t); ok(null); };
    im.src = `https://tile.openstreetmap.org/${z}/${x}/${y2}.png`;
  });
  const jobs = [];
  for (let tx = Math.floor(ox / 256); tx <= Math.floor((ox + mw) / 256); tx++)
    for (let ty = Math.floor(oy / 256); ty <= Math.floor((oy + mh) / 256); ty++)
      jobs.push(tile(tx, ty).then((im) => im && g.drawImage(im, mx + tx * 256 - ox, my + ty * 256 - oy, 256, 256)));
  await Promise.all(jobs);
  g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(mx, my, mw, mh);
  const col = (t) => (!t.read ? "#8a8a8a" : !t.rank ? C.fail : t.rank <= 3 ? C.pass : t.rank <= 10 ? C.part : C.fail);
  // Lower ranks first, so the best towns sit on top where circles overlap.
  const order = towns.map((t, i) => [t, ps[i]]).sort((a, b) => (b[0].rank || 99) - (a[0].rank || 99));
  for (const [t, [px, py]] of order) {
    const x = mx + px - ox, yy = my + py - oy, c = col(t), label = !t.read ? "?" : t.rank ? `#${t.rank}` : "–";
    g.fillStyle = c + "55"; g.beginPath(); g.arc(x, yy, 58, 0, Math.PI * 2); g.fill();
    g.fillStyle = c; g.beginPath(); g.arc(x, yy, 32, 0, Math.PI * 2); g.fill();
    g.lineWidth = t.home ? 7 : 4; g.strokeStyle = "#fff"; g.stroke();
    g.fillStyle = "#000"; g.font = `800 ${label.length > 2 ? 24 : 28}px ${F}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(label, x, yy + 1);
    g.font = `700 24px ${F}`; const nm = t.name, w = g.measureText(nm).width + 20;
    g.fillStyle = "rgba(0,0,0,.72)"; g.beginPath(); g.roundRect(x - w / 2, yy + 38, w, 34, 17); g.fill();
    g.fillStyle = "#fff"; g.fillText(nm, x, yy + 56);
  }
  g.restore();
  // Legend and summary.
  y = my + mh + 50;
  let lx = 72;
  g.textBaseline = "middle"; g.textAlign = "left"; g.font = `700 26px ${F}`;
  for (const [c, text] of [[C.pass, "#1–3"], [C.part, "#4–10"], [C.fail, "Lower / not found"], ["#8a8a8a", "Not read"]]) {
    g.fillStyle = c; g.beginPath(); g.arc(lx + 14, y, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = C.ink; g.fillText(text, lx + 38, y); lx += 38 + g.measureText(text).width + 40;
  }
  g.fillStyle = C.ink; g.font = `700 32px ${F}`; wrap(g, headline, 72, y + 66, W - 144, 38, 1);
  footer(g, F, `${web ? "Google Search" : "Google Maps"} for “${area.keyword}”, ${day(area.t)}. Each town is a search made for that town. Map © OpenStreetMap contributors.`);
  return cv.toDataURL("image/png");
}
