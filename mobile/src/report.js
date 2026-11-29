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
  // A soft glow behind the scores, in the colour of the newest Overall.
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
      ring(g, x, y + 190, 140, p.overall, 104, F);
    }
    const d = last.overall - first.overall;
    g.fillStyle = C.ink; g.font = `800 56px ${F}`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("→", W / 2, y + 190);
    y += 400;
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
      y += 120;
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
