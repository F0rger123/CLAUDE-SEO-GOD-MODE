/**
 * Site watch: is a homepage up, and may Google list it? Run by the extension's background worker every few hours. The
 * phone app does the same with the app closed (mobile/android-src/SgmWatch.java); keep the two rules the same.
 */
// "none" means noindex too, but not in "max-image-preview:none".
const NOINDEX = /\bnoindex\b|(?<!:\s{0,3})\bnone\b/i, ROBOTS = /name\s*=\s*["']?(robots|googlebot)(?=["'\s/>])/i;
// A header for another crawler ("otherbot: noindex") isn't about Google.
const forGoogle = (h) => (/^\s*(?!googlebot\s*:)[\w-]*bot[\w-]*\s*:/i.test(h || "") ? "" : h || "");

/** What a homepage's answer means: null (fine), { problem, title, text }, or undefined (can't tell). */
export function judge({ status = 0, robots = "", html = "", failed = false }) {
  if (failed) return { problem: "down", title: "the website is down", text: "The homepage didn't open twice in a row. Check the hosting and the domain." };
  if (status >= 500 || status === 404 || status === 410) return { problem: "error", title: "the website is showing an error", text: `The homepage answers with error ${status}, so visitors and Google can't open it. Check the hosting.` };
  if (status >= 400) return undefined; // 401, 403, 429: the site turns away automatic visits, which says nothing about people
  const head = html.slice(0, 300000).replace(/<!--[\s\S]*?-->/g, "").split(/<body\b/i)[0];
  const meta = (head.match(/<meta\b[^>]*>/gi) || []).some((m) => ROBOTS.test(m) && NOINDEX.test(m));
  return meta || NOINDEX.test(forGoogle(robots)) ? { problem: "noindex", title: "hidden from Google", text: "The homepage tells Google not to list it (noindex). Turn that off, or it drops out of search." } : null;
}

const look = async (origin) => {
  try {
    const r = await fetch(origin + "/", { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(8000) });
    return judge({ status: r.status, robots: r.headers.get("x-robots-tag"), html: r.ok ? await r.text() : "" });
  } catch { return judge({ failed: true }); }
};

/** Does the internet work at all? A router without internet, or a hotel's sign-in page, isn't a website being down. */
const works = async () => { try { await fetch("https://www.gstatic.com/generate_204", { mode: "no-cors", cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(6000) }); return true; } catch { return false; } };

/**
 * Check one homepage, twice if the first look finds a problem. online(): whether the internet works at all.
 * Everything together stays under 30 seconds: Chrome may stop a background worker after that.
 */
export async function watchSite(origin, { wait = 5000, online = works } = {}) {
  const first = await look(origin);
  if (!first) return first;
  await new Promise((r) => setTimeout(r, wait));
  const p = await look(origin);
  return p?.problem === "down" && !(await online()) ? undefined : p; // undefined: can't tell
}

/**
 * Compare with what was known. state: { origin: { problem, text, title, since } }. Returns { state, news }: news has a
 * line for each site that just got a problem or just came back.
 */
export function watchNews(sites, found, state = {}, now = Date.now()) {
  const next = {}, news = [];
  for (const s of sites) {
    const was = state[s.origin], p = found[s.origin];
    // Can't tell: what was known stands, for three days at most.
    if (p === undefined) { if (was && now - (was.at || was.since) < 3 * 864e5) next[s.origin] = was; continue; }
    if (p) {
      const same = was?.problem === p.problem;
      next[s.origin] = { ...p, since: same ? was.since : now, at: now };
      if (!same) news.push({ origin: s.origin, title: `${s.name}: ${p.title}`, text: p.text });
    } else if (was) news.push({ origin: s.origin, title: `${s.name} is fine again`, text: "The homepage opens and Google can list it." });
  }
  return { state: next, news };
}
