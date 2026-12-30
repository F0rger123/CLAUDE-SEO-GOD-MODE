/**
 * Google's ranking updates, from its own status page. While one rolls out, and for a week after, spots move for
 * everyone, so a drop then isn't proof that something on the site went wrong. Google's own advice: wait until the
 * update has finished, then a full week, then compare with a week before it started.
 */
export const STATUS_URL = "https://status.search.google.com/incidents.json";
const DAY = 864e5, MONTHS = "January February March April May June July August September October November December".split(" ");

/** The day an update began to roll out. `begin` is the announcement when Google announces one ahead. */
function released(i) {
  for (const u of [...(i.updates || [])].sort((a, b) => String(a.when).localeCompare(b.when))) {
    if (!/^\s*released\b/i.test(u.text || "")) continue;
    const m = u.text.match(new RegExp(`\\bon (${MONTHS.join("|")}) (\\d{1,2}), (\\d{4})`));
    return m ? `${m[3]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}` : u.when.slice(0, 10);
  }
  return null;
}
/** [{ name, kind: core|spam|discover|other, start, end|null }], newest first. Announced ones that haven't started are left out. */
export function parseUpdates(incidents) {
  return (Array.isArray(incidents) ? incidents : []).filter((i) => i.service_name === "Ranking").map((i) => ({ i, start: released(i) })).filter((x) => x.start)
    .map(({ i, start }) => ({ name: i.external_desc, kind: (/spam|discover|core/i.exec(i.external_desc.replace(/discover core/i, "discover")) || ["other"])[0].toLowerCase(), start, end: i.end ? i.end.slice(0, 10) : null }))
    .sort((a, b) => b.start.localeCompare(a.start)).slice(0, 12);
}
/** Read them (at most twice a day; was: what was read last). Keeps the old list when Google can't be reached. */
export async function readUpdates(was = null, { now = Date.now() } = {}) {
  if (was?.t && now - was.t < DAY / 2) return was;
  try {
    const r = await fetch(STATUS_URL, { credentials: "omit", signal: AbortSignal.timeout(15000) });
    if (!r.ok) return was;
    return { t: now, list: parseUpdates(await r.json()) };
  } catch { return was; }
}
/** The core update that is rolling out, or finished in the last week: { name, start, end, until (ms) }, or null. */
export function settling(updates, now = Date.now()) {
  const u = (updates?.list || []).find((x) => x.kind === "core" && Date.parse(x.start) <= now && (!x.end || now < Date.parse(x.end) + 8 * DAY));
  // A list that hasn't been read for 3 days can't say one is still running.
  if (!u || (!u.end && now - (updates.t || 0) > 3 * DAY)) return null;
  return { ...u, until: u.end ? Date.parse(u.end) + 8 * DAY : null };
}
