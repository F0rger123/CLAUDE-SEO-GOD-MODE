/**
 * Prospecting: pick a trade and a town, and the app lists the businesses Google Maps shows there, with weak or no
 * websites first. Each one comes with a short message to send them, built only from what was found.
 *  - Google Maps' list is read once (up to 20 businesses, sponsored ones left out).
 *  - A business whose list card shows no website is opened on its own page to make sure (the list doesn't always show
 *    the button). Only a page that was read and shows no website counts as "no website".
 *  - The websites are rated with the same checks as everywhere else (lib/siterate.js), the first few only.
 *  - Nothing is guessed: a review count or rating that wasn't shown is left out, and so is a site that couldn't be rated.
 */
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const originOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.origin : null; } catch { return null; } };
// A "website" that is really a social page or a booking link isn't a website of its own.
const NOT_A_SITE = /(^|\.)(facebook|instagram|yelp|nextdoor|linktr|google|business\.site|wa\.me|tiktok|linkedin|x|twitter|squareup|booksy|vagaro|calendly)\.[a-z.]+$/i;
const key = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Why a business is worth a call, strongest first, and a number to sort by. */
export function reasons(p) {
  const out = [];
  let n = 0;
  if (p.noSite === true) { out.push(p.socialOnly ? `Only a ${p.socialOnly} page, no website` : "No website on Google"); n += 100; }
  else if (p.noSite == null && !p.origin) { out.push("No website shown on Google Maps (not opened)"); n += 40; }
  if (p.scores?.overall != null) {
    if (p.scores.overall < 65) { out.push(`Website scores ${p.scores.overall}/100`); n += 30 + (65 - p.scores.overall); }
    else if (p.scores.overall < 85) { out.push(`Website scores ${p.scores.overall}/100`); n += 10; }
  } else if (p.origin) out.push("Website not rated");
  if (p.reviews != null && p.reviews < 10) { out.push(`Only ${p.reviews} Google review${p.reviews === 1 ? "" : "s"}`); n += 25 - p.reviews; }
  if (p.rating != null && p.rating < 4) { out.push(`Rated ${p.rating}★`); n += 15; }
  return { list: out, n };
}

/**
 * Find prospects. searchMaps(q, { list }) reads Google Maps (a search or a place link); rate(origin) rates a website.
 * alive() is false once the job was stopped. Returns { t, trade, town, list, read }.
 */
export async function findProspects({ trade, town, searchMaps, rate, onProgress = () => {}, alive = () => true, maxRated = 8, maxOpened = 6 }) {
  const q = `${trade} in ${town}`.replace(/\s+/g, " ").trim();
  onProgress(`Finding ${trade} in ${town} on Google Maps…`);
  const r = await searchMaps(q, { list: true });
  if (!r || r.blocked) throw new Error("Couldn't read Google Maps. Check your connection and try again.");
  const seen = new Set();
  const places = (r.places?.length ? r.places : r.business ? [r.business] : []).filter((p) => p?.name && !p.sponsored && !seen.has(key(p.name)) && seen.add(key(p.name)));
  const list = places.map((p) => {
    const site = p.website && originOf(p.website), social = site && NOT_A_SITE.test(hostOf(site)) ? hostOf(site).split(".")[0] : null;
    return { name: p.name, category: p.category || null, rating: p.rating ?? null, reviews: p.reviews ?? null, address: p.address || null, phone: p.phone || null,
      lat: p.lat ?? null, lng: p.lng ?? null, position: p.position ?? null, origin: social ? null : site || null,
      socialOnly: social ? social[0].toUpperCase() + social.slice(1) : null, noSite: social ? true : null, scores: null };
  });
  // No website on the list card: open the place to make sure.
  const unsure = list.filter((p) => !p.origin && p.noSite == null).slice(0, maxOpened);
  for (const [i, p] of unsure.entries()) {
    if (!alive()) break;
    onProgress(`Checking ${p.name} on Google Maps (${i + 1} of ${unsure.length})…`);
    const one = await searchMaps(`${p.name} ${p.address || town}`.trim(), { list: false }).catch(() => null);
    const b = one?.business;
    if (!b || key(b.name).slice(0, 8) !== key(p.name).slice(0, 8)) continue;
    const site = b.website && originOf(b.website);
    if (site && !NOT_A_SITE.test(hostOf(site))) { p.origin = site; p.noSite = false; }
    else { p.noSite = true; if (site) p.socialOnly = hostOf(site).split(".")[0].replace(/^./, (c) => c.toUpperCase()); }
    p.phone = p.phone || b.phone || null;
    if (p.reviews == null && b.reviews != null) p.reviews = b.reviews;
    if (p.rating == null && b.rating != null) p.rating = b.rating;
  }
  const withSite = list.filter((p) => p.origin).slice(0, maxRated);
  for (const [i, p] of withSite.entries()) {
    if (!alive()) break;
    onProgress(`Rating ${hostOf(p.origin)} (${i + 1} of ${withSite.length})…`);
    const s = await rate(p.origin).catch(() => null);
    if (s?.scores) {
      p.scores = { overall: s.scores.overall, seo: s.scores.seo, aeo: s.scores.aeo, geo: s.scores.geo };
      const top = (s.checks || []).filter((c) => c.ratio != null && c.ratio < 0.999 && c.cat !== "info").sort((a, b) => (b.gain || 0) - (a.gain || 0))[0];
      p.topFix = top?.name || null;
    }
  }
  for (const p of list) { const w = reasons(p); p.why = w.list; p.opp = w.n; }
  list.sort((a, b) => b.opp - a.opp || (a.position ?? 99) - (b.position ?? 99));
  return { t: new Date().toISOString(), trade, town, list, read: true };
}

/** A short first message to the business, in plain words, using only what was found. */
export function pitchText(p, { trade, town }) {
  const facts = [];
  if (p.noSite === true) facts.push(p.socialOnly
    ? `Your Google listing links to your ${p.socialOnly} page rather than a website of your own, so people comparing ${trade} in ${town} have less to go on.`
    : `Your Google listing doesn't link to a website, so people who find you on the map can't click through to see your work or get a quote.`);
  if (p.scores?.overall != null && p.scores.overall < 85) facts.push(`I ran a free check on your website (${hostOf(p.origin)}) and it scored ${p.scores.overall} out of 100 for how easily Google and AI search tools can read it${p.topFix ? `. The biggest gap: ${p.topFix.charAt(0).toLowerCase() + p.topFix.slice(1)}` : ""}.`);
  if (p.reviews != null && p.reviews < 10) facts.push(`You have ${p.reviews} Google review${p.reviews === 1 ? "" : "s"}${p.rating != null ? ` (${p.rating}★)` : ""}. More reviews help a business show up higher on the map.`);
  else if (p.rating != null && p.rating < 4) facts.push(`Your Google rating is ${p.rating}★. Replying to reviews and asking happy customers for one can lift it.`);
  return `Hi ${p.name} team,

I was looking at ${trade} in ${town} on Google and came across your business. A few things I noticed:

${(facts.length ? facts : ["Your listing and website look solid. There may still be room to show up in more nearby towns."]).map((f) => `- ${f}`).join("\n")}

This is the kind of thing I help local businesses with, so more people nearby find you and call. Would you be open to a quick 10-minute call this week? I can send you the free report first.

Thanks,
[Your name]
[Your phone]`;
}
