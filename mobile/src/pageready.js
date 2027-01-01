/**
 * When a Google page read in a hidden window is complete enough to use, so the app neither waits for more than it needs
 * nor leaves too early. page: see browse() in native.js. Tests: extension/tests/pageready.test.mjs.
 */
/** Whether a Google results page is ready to use: what browse() does with each read of it (see accept there). */
export function serpReady(v, { ready, sinceLoad, ms, mem }, wait = true) {
  if (v.blocked) return wait ? "blocked" : "done";
  if (v.kind !== "serp") return "wait";
  // Google keeps the page "loading" for as long as it's writing its AI Overview, often many seconds after all that's
  // read is there. So on a loading page whose results are all in (ended), what counts is how long nothing has changed,
  // over two reads or more.
  const loading = ready === "loading", settled = sinceLoad >= 0 ? sinceLoad : ms - 5000;
  const now = [v.organic?.length, v.local ? v.local.length : v.local, v.ai?.places?.length, v.ai?.text?.length, !!v.aiPending].join("|");
  if (mem.now !== now) { mem.now = now; mem.at = ms; }
  if (loading && !v.ended) return "again";
  const still = ms - mem.at;
  // No results on it yet: up to 5 seconds more.
  if (!v.organic?.length) return !loading && settled > 5000 ? "done" : "again";
  // The AI Overview: wait until it's written, so the businesses it names count.
  if (v.ai && v.aiPending) return (loading ? ms > 15000 : settled > 7000) ? "done" : "again";
  if (v.ai) return !loading || still >= (v.ai.places?.length ? 2000 : 4000) ? "done" : "again";
  // None yet: Google can add it a second or two after the results.
  return still >= (loading ? 2500 : 2000) || (!loading && settled > 2500) ? "done" : "again";
}

/** Whether a Google Maps page is ready to use. Each page keeps its own count (mem), so two windows can work side by side. */
export function mapsReady(v, { ms, mem }, list = false) {
  if (v.blocked) return "blocked";
  if (v.kind !== "maps") return "wait";
  if (v.business || ms >= 34000) return "done";
  if (!v.places?.length) return "again";
  if (!list || v.places.length >= (list === true ? 40 : list) || v.end) return "done";
  if (v.places.length !== mem.n) { mem.n = v.places.length; mem.at = ms; mem.same = 0; } else mem.same++;
  // A short list says where it ends (above). One that doesn't has more on the way, which can take a slow phone seconds.
  return ms - mem.at >= 6000 && mem.same >= 3 ? "done" : "again";
}
