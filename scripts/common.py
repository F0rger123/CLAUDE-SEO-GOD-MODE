"""Shared helpers for CLAUDE SEO GOD MODE scripts. Standard library only."""
from __future__ import annotations

import gzip
import re
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import date
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, urldefrag, urljoin, urlparse, urlunparse

USER_AGENT = "AgencyZeroSEO/1.0 (+site audit; contact site owner)"
SKILL_ROOT = Path(__file__).resolve().parents[1]

for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")


def clients_dir() -> Path:
    env = os.environ.get("SEO_CLIENTS_DIR") or os.environ.get("AZ_SEO_CLIENTS")  # AZ_SEO_CLIENTS: legacy name
    return Path(env or Path.home() / "seo-clients").expanduser()


def client_dir(slug: str) -> Path:
    return clients_dir() / slug


def today() -> str:
    return date.today().isoformat()


def write_json(path: Path, data) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return path


def read_json(path: Path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def normalize_url(url: str, base: str | None = None) -> str:
    """Absolute URL, no fragment, lowercase scheme/host, empty path becomes '/'."""
    try:
        if base:
            url = urljoin(base, url)
        url, _ = urldefrag(url.strip())
        p = urlparse(url)
    except ValueError:  # a broken link such as http://[your-site]/x: no address, not a crash
        return ""
    path = p.path or "/"
    return urlunparse((p.scheme.lower(), p.netloc.lower(), path, p.params, p.query, ""))


# Schema.org's LocalBusiness and every type under it (plus the non-standard but common CleaningService). Any of them is
# the business itself. extension/lib/pyparse.js has the same list.
LOCAL_TYPES = {
    "LocalBusiness", "AnimalShelter", "ArchiveOrganization", "AutomotiveBusiness", "AutoBodyShop",
    "AutoDealer", "AutoPartsStore", "AutoRental", "AutoRepair", "AutoWash", "GasStation", "MotorcycleDealer",
    "MotorcycleRepair", "ChildCare", "Dentist", "DryCleaningOrLaundry", "EmergencyService", "FireStation",
    "Hospital", "PoliceStation", "EmploymentAgency", "EntertainmentBusiness", "AdultEntertainment",
    "AmusementPark", "ArtGallery", "Casino", "ComedyClub", "MovieTheater", "NightClub", "FinancialService",
    "AccountingService", "AutomatedTeller", "BankOrCreditUnion", "InsuranceAgency", "FoodEstablishment",
    "Bakery", "BarOrPub", "Brewery", "CafeOrCoffeeShop", "Distillery", "FastFoodRestaurant", "IceCreamShop",
    "Restaurant", "Winery", "GovernmentOffice", "PostOffice", "HealthAndBeautyBusiness", "BeautySalon",
    "DaySpa", "HairSalon", "HealthClub", "NailSalon", "TattooParlor", "HomeAndConstructionBusiness",
    "Electrician", "GeneralContractor", "HVACBusiness", "HousePainter", "Locksmith", "MovingCompany",
    "Plumber", "RoofingContractor", "InternetCafe", "LegalService", "Attorney", "Notary", "Library",
    "LodgingBusiness", "BedAndBreakfast", "Campground", "Hostel", "Hotel", "Motel", "Resort", "SkiResort",
    "VacationRental", "MedicalBusiness", "CommunityHealth", "Dermatology", "DietNutrition", "Emergency",
    "Geriatric", "Gynecologic", "MedicalClinic", "CovidTestingFacility", "Midwifery", "Nursing", "Obstetric",
    "Oncologic", "Optician", "Optometric", "Otolaryngologic", "Pediatric", "Pharmacy", "Physician",
    "IndividualPhysician", "PhysiciansOffice", "Physiotherapy", "PlasticSurgery", "Podiatric", "PrimaryCare",
    "Psychiatric", "PublicHealth", "ProfessionalService", "RadioStation", "RealEstateAgent", "RecyclingCenter",
    "SelfStorage", "ShoppingCenter", "SportsActivityLocation", "BowlingAlley", "ExerciseGym", "GolfCourse",
    "PublicSwimmingPool", "SportsClub", "StadiumOrArena", "TennisComplex", "Store", "BikeStore", "BookStore",
    "ClothingStore", "ComputerStore", "ConvenienceStore", "DepartmentStore", "ElectronicsStore", "Florist",
    "FurnitureStore", "GardenStore", "GroceryStore", "HardwareStore", "HobbyShop", "HomeGoodsStore",
    "JewelryStore", "LiquorStore", "MensClothingStore", "MobilePhoneStore", "MovieRentalStore", "MusicStore",
    "OfficeEquipmentStore", "OutletStore", "PawnShop", "PetStore", "ShoeStore", "SportingGoodsStore",
    "TireShop", "ToyStore", "WholesaleStore", "TelevisionStation", "TouristInformationCenter", "TravelAgency",
    "VeterinaryCare", "CleaningService",
}


def site_arg(url: str) -> str:
    """A site typed by a person: "example.com" gets https://; an address that has http(s):// is left as it is."""
    url = url.strip()
    return normalize_url(url if re.match(r"https?://", url, re.I) else "https://" + url)


def ascii_url(url: str) -> str:
    """The address as it goes over the wire: /café becomes /caf%C3%A9; what is already encoded stays."""
    p = urlparse(url)
    try:
        host = p.netloc if p.netloc.isascii() else p.netloc.encode("idna").decode()
    except UnicodeError:
        host = p.netloc
    return quote(urlunparse(p._replace(netloc=host)), safe="%/:=&?~#+!$,;'@()*[]")


def same_site(url: str, root: str) -> bool:
    try:
        a, b = urlparse(url).netloc.lower(), urlparse(root).netloc.lower()
    except ValueError:
        return False
    strip = lambda h: h[4:] if h.startswith("www.") else h
    return strip(a) == strip(b)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def fetch(url: str, method: str = "GET", timeout: int = 20, max_redirects: int = 10, max_bytes: int = 5_000_000,
          user_agent: str | None = None):
    """Fetch a URL and follow redirects manually so the chain is recorded.

    Returns dict: url, final_url, status, chain [(url, status)], headers, body (str), elapsed_ms, error.
    """
    chain, current, start = [], url, time.time()
    for _ in range(max_redirects + 1):
        # Only web addresses, on every hop: a site can't redirect this to a file on the computer or network.
        if not re.match(r"https?://", current, re.I):
            return {"url": url, "final_url": current, "status": None, "chain": chain, "headers": {}, "body": "",
                    "elapsed_ms": int((time.time() - start) * 1000), "error": "not a web address (http or https)"}
        req = urllib.request.Request(ascii_url(current), method=method, headers={
            "User-Agent": user_agent or USER_AGENT, "Accept-Encoding": "gzip", "Accept": "text/html,application/xml;q=0.9,*/*;q=0.8"})
        try:
            resp = _opener.open(req, timeout=timeout)
            status, headers = resp.status, resp.headers
            ttfb = int((time.time() - start) * 1000)  # headers are in: time to first byte
            raw = resp.read(max_bytes) if method != "HEAD" else b""
        except urllib.error.HTTPError as e:
            status, headers = e.code, e.headers
            ttfb = int((time.time() - start) * 1000)
            raw = e.read(max_bytes) if method != "HEAD" and e.fp else b""
        except Exception as e:  # DNS, TLS, timeout
            return {"url": url, "final_url": current, "status": None, "chain": chain, "headers": {},
                    "body": "", "elapsed_ms": int((time.time() - start) * 1000), "error": f"{type(e).__name__}: {e}"}
        chain.append((current, status))
        if status in (301, 302, 303, 307, 308) and headers.get("Location"):
            try:
                current = urljoin(current, headers["Location"])
            except ValueError as e:
                return {"url": url, "final_url": current, "status": None, "chain": chain, "headers": {}, "body": "",
                        "elapsed_ms": int((time.time() - start) * 1000), "error": f"broken redirect: {e}"}
            continue
        if headers.get("Content-Encoding") == "gzip" or raw[:2] == b"\x1f\x8b":
            try:
                raw = gzip.decompress(raw)
            except OSError:
                pass
        charset = headers.get_content_charset() if hasattr(headers, "get_content_charset") else None
        try:
            "".encode(charset or "utf-8")
        except LookupError:  # a charset that doesn't exist, such as utf8mb4
            charset = "utf-8"
        return {"url": url, "final_url": current, "status": status, "chain": chain,
                "headers": {k.lower(): v for k, v in headers.items()},
                "body": raw.decode(charset or "utf-8", errors="replace"),
                "elapsed_ms": int((time.time() - start) * 1000), "ttfb_ms": ttfb, "error": None}
    return {"url": url, "final_url": current, "status": None, "chain": chain, "headers": {}, "body": "",
            "elapsed_ms": int((time.time() - start) * 1000), "error": "too many redirects"}


def median_ttfb(url: str, tries: int = 3, user_agent: str | None = None) -> int | None:
    """Server speed: time to the first byte of the response, one request at a time, the middle of 3 tries."""
    times = sorted(t for t in (fetch(url, timeout=15, user_agent=user_agent).get("ttfb_ms") for _ in range(tries)) if t is not None)
    return times[len(times) // 2] if times else None


_KEYED = re.compile(r"^(max-snippet|max-image-preview|max-video-preview|unavailable_after)\s*:")


def robots_directives(s: str | None) -> set[str]:
    """The directives in a robots meta tag or X-Robots-Tag header, lowercase, split on commas (so
    "max-image-preview:none" isn't read as "none"). A header's "googlebot: noindex" counts as "noindex"."""
    out = set()
    for d in (x.strip() for x in (s or "").lower().split(",")):
        if not d:
            continue
        if not _KEYED.match(d) and ":" in d:
            d = d.split(":", 1)[1].strip()
        for part in ([d] if _KEYED.match(d) else d.split()):
            out.add(re.sub(r"\s*:\s*", ":", part, count=1))
    return out


def is_noindex(s: str | None) -> bool:
    d = robots_directives(s)
    return "noindex" in d or "none" in d


def is_nosnippet(s: str | None) -> bool:
    """nosnippet or max-snippet:0 (data-nosnippet on an element only hides that element's text)."""
    d = robots_directives(s)
    return "nosnippet" in d or "max-snippet:0" in d


def bot_challenge(status, headers: dict | None = None, body: str = "") -> str | None:
    """A bot check or firewall page instead of the real site (Cloudflare "Just a moment...", Sucuri...). Mirrors pyparse.js."""
    h = {k.lower(): str(v).lower() for k, v in (headers or {}).items()}
    b = (body or "")[:20000]
    if h.get("cf-mitigated") == "challenge":
        return "Cloudflare bot check"
    if re.search(r"<title>\s*(just a moment|attention required!? \| cloudflare|access denied \| .*cloudflare)", b, re.I) or             (re.search(r"cdn-cgi/challenge-platform|cf-chl-", b, re.I) and status in (403, 429, 503)):
        return "Cloudflare bot check"
    if re.search(r"sucuri website firewall|sucuri\.net/privacy-policy|cloudproxy@sucuri", b, re.I) or (h.get("x-sucuri-block") and status != 200):
        return "Sucuri firewall"
    if re.search(r"<title>\s*(ddos-guard|checking your browser)", b, re.I) or             (re.search(r"_incapsula_resource|perimeterx|px-captcha|captcha-delivery\.com", b, re.I) and status != 200):
        return "a bot check"
    return None


class PageParser(HTMLParser):
    """Collects the SEO-relevant parts of an HTML document."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.meta, self.links, self.canonical = "", {}, [], None
        self.headings, self.images, self.jsonld, self.hreflang = [], [], [], []
        self.og, self.lang, self.text_parts, self.script_count = {}, None, [], 0
        self._stack, self._buf, self._in_title, self._in_jsonld, self._skip = [], [], False, False, 0
        self.robots_meta = ""
        # <title> inside inline SVG (icons, maps) is an accessible label, not the page title.
        self._svg, self._title_done = 0, False

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "html":
            self.lang = a.get("lang")
        elif tag == "svg":
            self._svg += 1
        elif tag == "title":
            self._in_title = self._svg == 0 and not self._title_done
        elif tag == "meta":
            name = (a.get("name") or "").lower()
            prop = (a.get("property") or "").lower()
            if name:
                self.meta[name] = a.get("content", "")
                if name in ("robots", "googlebot"):
                    self.robots_meta = (self.robots_meta + "," + a.get("content", "")).strip(",")
            if prop.startswith("og:") or prop.startswith("twitter:"):
                self.og[prop] = a.get("content", "")
        elif tag == "link":
            rel = (a.get("rel") or "").lower().split()
            if "canonical" in rel:
                self.canonical = a.get("href")
            if "alternate" in rel and a.get("hreflang"):
                self.hreflang.append({"hreflang": a["hreflang"], "href": a.get("href")})
        elif tag == "a" and a.get("href"):
            self.links.append({"href": a["href"], "rel": a.get("rel", ""), "text": ""})
            self._stack.append("a")
        elif tag == "img":
            self.images.append({"src": a.get("src") or a.get("data-src", ""), "alt": a.get("alt"),
                                "width": a.get("width"), "height": a.get("height"), "loading": a.get("loading")})
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.headings.append([int(tag[1]), ""])
            self._stack.append(tag)
        elif tag == "script":
            self.script_count += 1
            if "ld+json" in (a.get("type") or "").lower():
                self._in_jsonld, self._buf = True, []
            else:
                self._skip += 1
        elif tag in ("style", "noscript", "template"):
            self._skip += 1

    def handle_endtag(self, tag):
        if tag == "svg":
            self._svg = max(0, self._svg - 1)
        elif tag == "title":
            if self._in_title:
                self._title_done = True
            self._in_title = False
        elif tag == "script":
            if self._in_jsonld:
                self.jsonld.append("".join(self._buf))
                self._in_jsonld = False
            elif self._skip:
                self._skip -= 1
        elif tag in ("style", "noscript", "template") and self._skip:
            self._skip -= 1
        elif self._stack and self._stack[-1] == tag:
            self._stack.pop()

    def handle_data(self, data):
        if self._in_jsonld:
            self._buf.append(data)
            return
        if self._skip:
            return
        if self._in_title:
            self.title += data
        if "a" in self._stack and self.links:
            self.links[-1]["text"] += data
        if any(t.startswith("h") for t in self._stack) and self.headings:
            self.headings[-1][1] += data
        self.text_parts.append(data)

    @property
    def text(self) -> str:
        return " ".join(" ".join(self.text_parts).split())


def parse_html(html: str) -> PageParser:
    p = PageParser()
    try:
        p.feed(html)
    except Exception:
        pass
    p.title = " ".join(p.title.split())
    for h in p.headings:
        h[1] = " ".join(h[1].split())
    for link in p.links:
        link["text"] = " ".join(link["text"].split())
    return p


def parse_jsonld(blocks: list[str]) -> tuple[list[dict], list[str]]:
    """Return (flattened schema objects, parse errors)."""
    items, errors = [], []
    for raw in blocks:
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as e:
            errors.append(f"Invalid JSON-LD: {e.msg} at line {e.lineno}")
            continue
        stack = data if isinstance(data, list) else [data]
        while stack:
            obj = stack.pop(0)
            if isinstance(obj, dict):
                if "@graph" in obj:
                    stack.extend(obj["@graph"])
                else:
                    items.append(obj)
    return items, errors


def schema_types(obj: dict) -> list[str]:
    t = obj.get("@type", [])
    return t if isinstance(t, list) else [t]


class Robots:
    """robots.txt matcher following Google's rules (RFC 9309).

    Python's urllib.robotparser applies the first matching rule, so 'Allow: /' listed before
    'Disallow: /app' allows /app. Google uses the longest matching rule (Allow wins ties),
    supports '*' and '$', and picks the most specific matching user-agent group.
    """

    def __init__(self, text: str = ""):
        self.groups: list[tuple[list[str], list[tuple[bool, str]]]] = []
        agents, rules, last_was_agent = [], [], False
        for raw in text.splitlines():
            line = raw.split("#", 1)[0].strip()
            if ":" not in line:
                continue
            key, val = (x.strip() for x in line.split(":", 1))
            key = key.lower()
            if key == "user-agent":
                if not last_was_agent and (agents or rules):
                    self.groups.append((agents, rules))
                    agents, rules = [], []
                agents.append(val.lower())
                last_was_agent = True
            elif key in ("allow", "disallow"):
                last_was_agent = False
                if val or key == "allow":
                    rules.append((key == "allow", val))
            else:
                last_was_agent = False
        if agents:
            self.groups.append((agents, rules))

    unknown = False  # robots.txt couldn't be fetched at all, so what it says is unknown

    @classmethod
    def from_response(cls, r: dict) -> "Robots":
        # 4xx except 429: no restrictions. 429 and 5xx: Google stops crawling (after 12 hours it uses its last good copy).
        # No answer at all (network error, timeout): unknown. Crawl as if allowed, and don't score the bot rules.
        if r["status"] is None:
            rb = cls("")
            rb.unknown = True
            return rb
        if 400 <= r["status"] < 500 and r["status"] != 429:
            return cls("")
        if r["status"] != 200:
            return cls("User-agent: *\nDisallow: /")
        return cls(r["body"])

    @classmethod
    def fetch(cls, site: str) -> "Robots":
        return cls.from_response(fetch(normalize_url("/robots.txt", site)))

    def _rules_for(self, agent: str) -> list[tuple[bool, str]]:
        agent = agent.lower().split("/")[0]
        best, best_len, star = None, -1, None
        for agents, rules in self.groups:
            for a in agents:
                if a == "*":
                    star = (star or []) + rules
                elif agent.startswith(a) and len(a) > best_len:
                    best, best_len = rules, len(a)
        if best is not None:
            # Merge every group naming the same most specific agent.
            merged = []
            for agents, rules in self.groups:
                if any(a != "*" and agent.startswith(a) and len(a) == best_len for a in agents):
                    merged += rules
            return merged
        return star or []

    @staticmethod
    def _match(pattern: str, path: str) -> bool:
        regex = "".join(".*" if c == "*" else ("$" if c == "$" and i == len(pattern) - 1 else re.escape(c))
                        for i, c in enumerate(pattern))
        return re.match(regex, path) is not None

    def can_fetch(self, agent: str, url: str) -> bool:
        p = urlparse(url)
        path = (p.path or "/") + (("?" + p.query) if p.query else "")
        best_len, allowed = -1, True
        for allow, pattern in self._rules_for(agent):
            if self._match(pattern, path):
                n = len(pattern)
                if n > best_len or (n == best_len and allow):
                    best_len, allowed = n, allow
        return allowed


def ai_input_opt_out(text: str) -> list[str]:
    """The crawlers a robots.txt tells not to use the whole site for AI answers: "Content-Signal: ai-input=no"
    (contentsignals.org; Cloudflare can add the line). ai-train=no alone is a training choice and doesn't count."""
    out, agents, last_was_agent = [], [], False
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].strip()
        if ":" not in line:
            continue
        key, val = (x.strip().lower() for x in line.split(":", 1))
        if key == "user-agent":
            agents = agents + [val] if last_was_agent else [val]
            last_was_agent = True
            continue
        last_was_agent = False
        # An optional path comes first; only the whole site ("/" or none) counts.
        if key == "content-signal" and (not val.startswith("/") or re.match(r"/\*?\s", val)) and re.search(r"\bai-input\s*=\s*no\b", val):
            out += [a for a in agents or ["*"] if a not in out]
    return out


def md_table(rows: list[dict], cols: list[str], limit: int | None = None) -> str:
    rows = rows[:limit] if limit else rows
    if not rows:
        return "_None._\n"
    out = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for r in rows:
        out.append("| " + " | ".join(str(r.get(c, "")).replace("|", "\\|").replace("\n", " ") for c in cols) + " |")
    return "\n".join(out) + "\n"
