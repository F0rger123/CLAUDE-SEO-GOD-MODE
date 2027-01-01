/**
 * Finding prospects: pick a trade and a town, and the app reads the businesses Google Maps shows there.
 *  - Google Maps' list is read once (sponsored ones left out).
 *  - A business whose list card shows no website is opened on its own page to make sure (the list doesn't always show
 *    the button). Only a page that was read and shows no website counts as "no website".
 *  - The websites are rated with the same checks as everywhere else (lib/siterate.js), the busiest businesses first, and
 *    their home and contact pages are read for an email, social pages, a form, booking, ad tracking and video.
 *  - Nothing is guessed: what wasn't shown or couldn't be read is left out.
 * What to offer them and what to say is in leads.js.
 */
import { fetchPage } from "./lib/compete.js";
import { detectTech } from "./lib/tech.js";

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const originOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.origin : null; } catch { return null; } };
// A "website" that is really a social page or a booking link isn't a website of its own.
const NOT_A_SITE = /(^|\.)(facebook|instagram|yelp|nextdoor|linktr|google|business\.site|wa\.me|tiktok|linkedin|x|twitter|squareup|booksy|vagaro|calendly)\.[a-z.]+$/i;
const key = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ what their website says
const SOCIAL = /https?:\/\/(?:[a-z-]+\.)?(facebook|instagram|tiktok|youtube|linkedin|nextdoor)\.com\/[^\s"'<>?#]+/gi;
// Share buttons, tracking pixels, embedded players and the builder's own pages aren't the business's page.
const NOT_THEIRS = /\/(sharer|share|tr|plugins|dialog|intent|embed|v\d|p|reel|watch|policies|legal|help)(\/|\.php|$)|\/(wix|squarespace|godaddy|wordpress|shopify|weebly)\/?$/i;
const BOOKING = /calendly\.com|housecallpro|getjobber|clienthub|servicetitan|squareup\.com\/appointments|book\.squareup|booksy\.com|vagaro\.com|acuityscheduling|setmore|schedulicity|opentable\.com|resy\.com|zocdoc|nexhealth|mindbody|>\s*(book (now|online|an? )|schedule (now|online|an? |service))/i;
const NOT_MAIL = /\.(png|jpe?g|gif|webp|svg|css|js)$|@(example|domain|email|sentry|wixpress|sentry-next|yourdomain|mysite|test)\.|^(your|name|user|email|example)@|^[0-9a-f]{20,}@/i;
/** Cloudflare hides addresses from robots as data-cfemail: the first byte is the key. */
const unhide = (hex) => { const k = parseInt(hex.slice(0, 2), 16); let s = ""; for (let i = 2; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ k); return s; };
/** Facts from one or more pages of a website ([{ url, html, headers }], the home page first). */
export function siteFacts(pages, now = new Date()) {
  const html = pages.map((p) => p.html).join("\n"), home = pages[0], host = hostOf(home.url);
  const code = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");
  const mails = [...[...html.matchAll(/mailto:([^"'?\s>]+)/gi)].map((m) => { try { return decodeURIComponent(m[1]); } catch { return m[1]; } }), ...[...html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)].map((m) => unhide(m[1])),
    ...(code.replace(/<[^>]+>/g, " ").match(/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi) || [])].map((m) => m.trim().toLowerCase()).filter((m) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(m) && !NOT_MAIL.test(m));
  // Their own address first, then the ones named most.
  const emails = [...new Set(mails)].sort((a, b) => b.endsWith("@" + host) - a.endsWith("@" + host)).slice(0, 3);
  const socials = []; for (const m of code.matchAll(SOCIAL)) { const u = m[0].replace(/[\\/]+$/, ""); if (!NOT_THEIRS.test(new URL(u).pathname + "/") && new URL(u).pathname.length > 1 && !socials.some((x) => hostOf(x) === hostOf(u))) socials.push(u); }
  const years = [...code.replace(/<[^>]+>/g, " ").matchAll(/(?:©|&copy;|&#169;|copyright)[^0-9]{0,30}((?:19|20)\d\d)(?:\s*(?:-|–|&ndash;|to)\s*((?:19|20)\d\d))?/gi)].map((m) => +(m[2] || m[1])).filter((y) => y > 1995 && y <= now.getFullYear());
  const tech = detectTech(home.html, home.headers || {});
  return { read: true, emails, socials, form: /<form\b[\s\S]{0,6000}?(<textarea|type=["']?(email|tel))/i.test(html) || /jotform|typeform|gravityforms|wpforms|wpcf7|hsforms|forms\.gle|docs\.google\.com\/forms/i.test(html), booking: BOOKING.test(html),
    ads: /fbevents|fbq\(|AW-\d{6,}/.test(html) || /GTM-[A-Z0-9]{4,}/.test(html), video: /<video\b|youtube(-nocookie)?\.com\/embed|player\.vimeo\.com|wistia/i.test(html),
    mobile: /<meta[^>]+name=["']?viewport/i.test(home.html), https: /^https:/i.test(home.finalUrl || home.url), year: years.length ? Math.max(...years) : null,
    built: tech.built.filter((b) => !/jquery|bootstrap|font|tailwind|yoast|rank math|react$|vue$/i.test(b)).slice(0, 2), t: now.getTime() };
}
/** Read a website's home and contact pages. null when the home page can't be read (nothing is then said about it). */
export async function readSite(origin, get = fetchPage) {
  const home = await get(origin + "/", 15000);
  // A page drawn by scripts has almost no words in its code: a missing form or email there means nothing.
  const words = (h) => h.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").split(/\s+/).filter((w) => w.length > 2).length;
  if (home?.status !== 200 || words(home.html || "") < 60) return null;
  let contact = null;
  for (const m of home.html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["']/gi)) { try { const u = new URL(m[1], home.finalUrl || home.url); if (hostOf(u.href) === hostOf(origin) && /contact|quote|estimate/i.test(u.pathname)) { contact = u.href; break; } } catch { /* not a link */ } }
  const more = contact ? await get(contact, 15000).catch(() => null) : null;
  return siteFacts([home, ...(more?.status === 200 ? [more] : [])]);
}

/**
 * Find prospects. searchMaps(q, { list }) reads Google Maps (a search or a place link); rate(origin) rates a website;
 * read(origin) reads its pages (readSite). known(p): the one already on your list, so it isn't opened or rated again
 * while its facts are fresh. skip(p): leave it out before any work. alive() is false once the job was stopped.
 * Returns { t, trade, town, list, read }.
 */
export async function findProspects({ trade, town, searchMaps, rate, read = null, known = () => null, skip = () => false, onProgress = () => {}, alive = () => true, maxRated = 8, maxOpened = 6, now = Date.now() }) {
  const q = `${trade} in ${town}`.replace(/\s+/g, " ").trim();
  onProgress(`Finding ${trade} in ${town} on Google Maps…`);
  const r = await searchMaps(q, { list: true });
  if (!r || r.blocked) throw Object.assign(new Error("Couldn't read Google Maps. Check your connection and try again."), { maps: true });
  const seen = new Set();
  const places = (r.places?.length ? r.places : r.business ? [r.business] : []).filter((p) => p?.name && !p.sponsored && !seen.has(key(p.name)) && seen.add(key(p.name)));
  // The most reviewed business in the list, to compare the others with.
  const best = [...places].filter((p) => p.reviews >= 20).sort((a, b) => b.reviews - a.reviews)[0], top = best ? { name: best.name, reviews: best.reviews } : null;
  const all = places.map((p) => {
    const site = p.website && originOf(p.website), social = site && NOT_A_SITE.test(hostOf(site)) ? hostOf(site).split(".")[0] : null;
    return { name: p.name, trade, town, category: p.category || null, rating: p.rating ?? null, reviews: p.reviews ?? null, address: p.address || null, phone: p.phone || null,
      lat: p.lat ?? null, lng: p.lng ?? null, position: p.position ?? null, origin: social ? null : site || null,
      socialOnly: social ? cap(social) : null, noSite: social ? true : null, scores: null, top };
  });
  const list = all.filter((p) => !skip(p)), fresh = (p) => { const k = known(p); return !!k && now - (k.ratedAt || k.seenAt || 0) < 30 * 864e5; };
  // No website on the list card: open the place to make sure.
  const unsure = list.filter((p) => !p.origin && p.noSite == null && !fresh(p)).slice(0, maxOpened);
  for (const [i, p] of unsure.entries()) {
    if (!alive()) break;
    onProgress(`Checking ${p.name} on Google Maps (${i + 1} of ${unsure.length})…`);
    const one = await searchMaps(`${p.name} ${p.address || town}`.trim(), { list: false }).catch(() => null);
    const b = one?.business;
    if (!b || key(b.name).slice(0, 8) !== key(p.name).slice(0, 8)) continue;
    const site = b.website && originOf(b.website);
    if (site && !NOT_A_SITE.test(hostOf(site))) { p.origin = site; p.noSite = false; }
    else { p.noSite = true; if (site) p.socialOnly = cap(hostOf(site).split(".")[0]); }
    p.phone = p.phone || b.phone || null; p.address = p.address || b.address || null;
    if (p.reviews == null && b.reviews != null) p.reviews = b.reviews;
    if (p.rating == null && b.rating != null) p.rating = b.rating;
  }
  // The busiest businesses' websites first: they're the ones that can pay for a better one. Three at a time.
  const todo = list.filter((p) => p.origin && !fresh(p)).sort((a, b) => (b.reviews ?? 0) - (a.reviews ?? 0)).slice(0, maxRated);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(3, todo.length) }, async () => {
    while (next < todo.length && alive()) {
      const p = todo[next++];
      onProgress(`Rating ${hostOf(p.origin)} (${done + 1} of ${todo.length})…`);
      const [s, site] = await Promise.all([rate(p.origin).catch(() => null), read ? read(p.origin).catch(() => null) : null]);
      if (s?.scores?.overall != null) {
        const bad = (s.checks || []).filter((c) => c.ratio != null && c.ratio < 0.999 && c.cat !== "info").sort((a, b) => (b.gain || 0) - (a.gain || 0));
        Object.assign(p, { scores: { overall: s.scores.overall, seo: s.scores.seo, aeo: s.scores.aeo, geo: s.scores.geo }, fixes: bad.slice(0, 4).map((c) => c.name), failing: bad.length, ratedAt: now });
      }
      if (site) p.site = site;
      done++;
    }
  }));
  return { t: new Date(now).toISOString(), trade, town, list, read: true };
}
