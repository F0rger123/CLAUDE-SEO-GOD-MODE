/**
 * HTML facts extracted exactly the way the skill's Python parsers do it (scripts/common.py PageParser and
 * scripts/ai_answer/answer_check.py BlockParser), so the site rating matches `rate_site.py` number for number.
 * Raw HTML only (no JavaScript runs), like the Python crawler.
 */
const SKIP = new Set(["script", "style", "noscript", "template"]);
const BLOCK_SKIP = new Set(["script", "style", "noscript", "template", "svg"]);
const BLOCKS = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "dt", "dd", "summary"]);
const ws = (s) => (s || "").split(/\s+/).filter(Boolean).join(" ");

export function normalizeUrl(url, base) {
  try {
    const u = new URL(url.trim(), base);
    u.hash = "";
    if (!u.pathname) u.pathname = "/";
    return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${u.pathname || "/"}${u.search}`;
  } catch { return ""; }
}
export function sameSite(a, b) {
  const h = (x) => { try { return new URL(x).host.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };
  return h(a) === h(b);
}
// Schema.org's LocalBusiness and every type under it (plus the non-standard but common CleaningService). Any of them is
// the business itself. scripts/common.py has the same list.
export const LOCAL_TYPES = new Set([
  "LocalBusiness", "AnimalShelter", "ArchiveOrganization", "AutomotiveBusiness", "AutoBodyShop", "AutoDealer",
  "AutoPartsStore", "AutoRental", "AutoRepair", "AutoWash", "GasStation", "MotorcycleDealer",
  "MotorcycleRepair", "ChildCare", "Dentist", "DryCleaningOrLaundry", "EmergencyService", "FireStation",
  "Hospital", "PoliceStation", "EmploymentAgency", "EntertainmentBusiness", "AdultEntertainment",
  "AmusementPark", "ArtGallery", "Casino", "ComedyClub", "MovieTheater", "NightClub", "FinancialService",
  "AccountingService", "AutomatedTeller", "BankOrCreditUnion", "InsuranceAgency", "FoodEstablishment",
  "Bakery", "BarOrPub", "Brewery", "CafeOrCoffeeShop", "Distillery", "FastFoodRestaurant", "IceCreamShop",
  "Restaurant", "Winery", "GovernmentOffice", "PostOffice", "HealthAndBeautyBusiness", "BeautySalon", "DaySpa",
  "HairSalon", "HealthClub", "NailSalon", "TattooParlor", "HomeAndConstructionBusiness", "Electrician",
  "GeneralContractor", "HVACBusiness", "HousePainter", "Locksmith", "MovingCompany", "Plumber",
  "RoofingContractor", "InternetCafe", "LegalService", "Attorney", "Notary", "Library", "LodgingBusiness",
  "BedAndBreakfast", "Campground", "Hostel", "Hotel", "Motel", "Resort", "SkiResort", "VacationRental",
  "MedicalBusiness", "CommunityHealth", "Dermatology", "DietNutrition", "Emergency", "Geriatric",
  "Gynecologic", "MedicalClinic", "CovidTestingFacility", "Midwifery", "Nursing", "Obstetric", "Oncologic",
  "Optician", "Optometric", "Otolaryngologic", "Pediatric", "Pharmacy", "Physician", "IndividualPhysician",
  "PhysiciansOffice", "Physiotherapy", "PlasticSurgery", "Podiatric", "PrimaryCare", "Psychiatric",
  "PublicHealth", "ProfessionalService", "RadioStation", "RealEstateAgent", "RecyclingCenter", "SelfStorage",
  "ShoppingCenter", "SportsActivityLocation", "BowlingAlley", "ExerciseGym", "GolfCourse",
  "PublicSwimmingPool", "SportsClub", "StadiumOrArena", "TennisComplex", "Store", "BikeStore", "BookStore",
  "ClothingStore", "ComputerStore", "ConvenienceStore", "DepartmentStore", "ElectronicsStore", "Florist",
  "FurnitureStore", "GardenStore", "GroceryStore", "HardwareStore", "HobbyShop", "HomeGoodsStore",
  "JewelryStore", "LiquorStore", "MensClothingStore", "MobilePhoneStore", "MovieRentalStore", "MusicStore",
  "OfficeEquipmentStore", "OutletStore", "PawnShop", "PetStore", "ShoeStore", "SportingGoodsStore", "TireShop",
  "ToyStore", "WholesaleStore", "TelevisionStation", "TouristInformationCenter", "TravelAgency",
  "VeterinaryCare", "CleaningService",
]);
export const schemaTypes = (o) => [].concat(o?.["@type"] ?? []).map(String);

export function parseJsonld(blocks) {
  const items = [], errors = [];
  for (const raw of blocks) {
    let data;
    try { data = JSON.parse(raw); } catch (e) { errors.push(String(e.message || e)); continue; }
    const stack = Array.isArray(data) ? [...data] : [data];
    while (stack.length) {
      const o = stack.shift();
      if (o && typeof o === "object" && !Array.isArray(o)) { if ("@graph" in o) stack.push(...[].concat(o["@graph"])); else items.push(o); }
    }
  }
  return { items, errors };
}

/**
 * The directives in a robots meta tag or X-Robots-Tag header, one by one ("noindex", "max-snippet:0"), lowercase.
 * Split on commas so "max-image-preview:none" isn't read as "none". A header's "googlebot: noindex" counts as "noindex".
 */
export function robotsDirectives(s) {
  const KEYED = /^(max-snippet|max-image-preview|max-video-preview|unavailable_after)\s*:/;
  return new Set(String(s || "").toLowerCase().split(",").map((d) => d.trim()).filter(Boolean)
    .map((d) => (KEYED.test(d) || !d.includes(":") ? d : d.slice(d.indexOf(":") + 1).trim()))
    .flatMap((d) => (KEYED.test(d) ? [d] : d.split(/\s+/))).map((d) => d.replace(/\s*:\s*/, ":")));
}
/** noindex (or "none", which means noindex, nofollow) among the directives. */
export const isNoindex = (s) => { const d = robotsDirectives(s); return d.has("noindex") || d.has("none"); };
/** nosnippet or max-snippet:0 among the directives (data-nosnippet on an element only hides that element's text). */
export const isNosnippet = (s) => { const d = robotsDirectives(s); return d.has("nosnippet") || d.has("max-snippet:0"); };

/**
 * A bot check or firewall page instead of the real site (Cloudflare "Just a moment...", Sucuri, and the like).
 * Its words and links aren't the site's, so a rating of it would be made up.
 */
export function botChallenge(status, headers = {}, body = "") {
  const h = (k) => String(headers[k] || "").toLowerCase(), b = String(body || "").slice(0, 20000);
  if (h("cf-mitigated") === "challenge") return "Cloudflare bot check";
  if (/<title>\s*(just a moment|attention required!? \| cloudflare|access denied \| .*cloudflare)/i.test(b) || /cdn-cgi\/challenge-platform|cf-chl-/i.test(b) && [403, 429, 503].includes(status)) return "Cloudflare bot check";
  if (/sucuri website firewall|sucuri\.net\/privacy-policy|cloudproxy@sucuri/i.test(b) || (h("x-sucuri-block") && status !== 200)) return "Sucuri firewall";
  if (/<title>\s*(ddos-guard|checking your browser)/i.test(b) || /_incapsula_resource|perimeterx|px-captcha|captcha-delivery\.com/i.test(b) && status !== 200) return "a bot check";
  return null;
}

/** Text of a subtree, skipping script/style/noscript/template (PageParser's visible-text rule). */
export function textOf(root) {
  const out = [];
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) out.push(c.nodeValue);
      else if (c.nodeType === 1 && !SKIP.has(c.localName)) walk(c);
    }
  };
  walk(root);
  return out.join(" ");
}

/** Facts equal to PageParser + BlockParser output for one HTML document. */
export function parsePage(html) {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const all = Array.from(doc.getElementsByTagName("*"));
  const meta = {}, og = {};
  let robotsMeta = "", canonical = null;
  for (const m of doc.getElementsByTagName("meta")) {
    const name = (m.getAttribute("name") || "").toLowerCase(), prop = (m.getAttribute("property") || "").toLowerCase(), content = m.getAttribute("content") || "";
    if (name) {
      meta[name] = content;
      if (name === "robots" || name === "googlebot") robotsMeta = [robotsMeta, content].filter(Boolean).join(",").replace(/^,|,$/g, "");
    }
    if (prop.startsWith("og:") || prop.startsWith("twitter:")) og[prop] = content;
  }
  for (const l of doc.getElementsByTagName("link")) if ((l.getAttribute("rel") || "").toLowerCase().split(/\s+/).includes("canonical")) canonical = l.getAttribute("href");
  const titleEl = Array.from(doc.getElementsByTagName("title")).find((t) => !t.closest("svg"));
  const headings = all.filter((e) => /^h[1-6]$/.test(e.localName)).map((h) => [+h.localName[1], ws(textOf(h))]);
  const links = Array.from(doc.getElementsByTagName("a")).filter((a) => a.getAttribute("href")).map((a) => ({ href: a.getAttribute("href"), rel: a.getAttribute("rel") || "" }));
  const images = Array.from(doc.getElementsByTagName("img")).map((i) => ({
    src: i.getAttribute("src") || i.getAttribute("data-src") || "", alt: i.getAttribute("alt"), width: i.getAttribute("width"), height: i.getAttribute("height") }));
  const scripts = Array.from(doc.getElementsByTagName("script"));
  const jsonld = scripts.filter((s) => (s.getAttribute("type") || "").toLowerCase().includes("ld+json")).map((s) => s.textContent);
  const text = ws(textOf(doc.documentElement || doc));

  // BlockParser: innermost open block collects text; svg is skipped too.
  const blocks = [];
  let cur = null, skip = 0, nosnippet = 0;
  const visit = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { if (cur && !skip) cur[1].push(c.nodeValue); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.localName;
      if (c.hasAttribute("data-nosnippet")) nosnippet++;
      if (BLOCK_SKIP.has(tag)) skip++;
      else if (BLOCKS.has(tag)) cur = [tag, []];
      visit(c);
      if (BLOCK_SKIP.has(tag) && skip) skip--;
      else if (cur && tag === cur[0]) { const t = ws(cur[1].join(" ")); if (t) blocks.push([cur[0], t]); cur = null; }
    }
  };
  visit(doc);

  return {
    title: ws(titleEl ? titleEl.textContent : ""), meta, og, robotsMeta, canonical, lang: doc.documentElement?.getAttribute("lang") ?? null,
    viewport: meta.viewport || "", headings, links, images, jsonld, scriptCount: scripts.length, text, blocks, nosnippet,
  };
}
