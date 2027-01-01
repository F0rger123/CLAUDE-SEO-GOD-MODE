# Privacy policy: SEO God Mode browser extension

_Last updated: 2026-12-27 (extension 1.31)_

SEO God Mode ("the extension") checks web pages for SEO, AEO and AI-search readiness. It's published by Agency Zero (https://theagencyzero.com) as part of the open-source CLAUDE SEO GOD MODE project.

## What the extension accesses

When you press **Scan**, the extension reads the page you're viewing and requests files from that same website: `robots.txt`, the XML sitemap, `llms.txt`, one made-up URL (to check that missing pages return 404), and the site's `http://` and `www`/non-`www` addresses. A **whole-site** scan also loads up to 30 of the site's pages (following its links and sitemap, and respecting robots.txt), and requests the homepage once with each of five search-crawler user-agents to see whether a firewall blocks them. It only does this for sites you choose to scan, after you grant access to that site.

Page speed is measured from the site itself: the extension looks at the homepage it already loaded (how big it is, scripts and stylesheets that hold up the page, and whether lower images load only when needed). No outside speed service is contacted.

**See what they do (only when you press it, in both apps):** it reads the page lists (sitemaps) of that competitor and of your site, searches Google four times for their name and web address and yours, and opens up to ten of the pages found to check for a link. Nothing about you is sent to those pages.

**Compete view (only when you use it):** it reads the Google search results page or Google Maps page you have open (what's on screen), loads the web pages ranking there to compare them with yours, and sends the keyword you type to Google autocomplete (`suggestqueries.google.com`) for keyword ideas. It never runs Google searches by itself.

**Site watch (every 6 hours, for your own and clients' websites; off in Settings or Account):** the extension or the phone opens each homepage and robots.txt to see that the site is up and Google may read it. When a site doesn't answer, it also opens an empty Google page (gstatic.com) to see whether the internet works at all. Nothing is sent anywhere else.

**Google Search Console (only if you connect it):** the key file you pick is kept in this browser's or phone's local storage. It is never synced, exported or sent to us; it is only used to sign in to Google (`oauth2.googleapis.com`) for read-only access. The extension or app then reads your own sites' search numbers from Google once a day. The numbers are saved on your device and, if sync is on, sync like the rest of your sites' data. **Disconnect** deletes the key.

**Competitor news (every 3 days):** for your businesses and clients, it opens each known competitor's `robots.txt`, sitemap and homepage, like any visitor would, to see new pages or a new title. In Chrome only for websites you've allowed.

**Track → Check (only when you press it):** it searches each of that site's keywords on Google in a background tab of your own browser, one every few seconds, reads the results the same way, and saves the positions on your computer. For keywords not in the top 3 it loads your page and the top three results to compare them. If Google shows a robot check, it stops and shows you the tab; it never tries to get past one.

**On Google overlay (only if you turn it on):** it reads the Google results pages you open, and when you hover a result it loads that page and up to three pages ranking near it to compare them. If "record my positions" is on, it saves where your tracked sites rank for that search, on your computer. Notifications, if you allow them, are shown by Chrome on your computer.

**Hosting and tech (Site, Track and hover cards):** to show what a site is built with and where it's hosted, the extension reads that site's homepage headers and code, and looks up the site's public name-server and mail-server records with Google Public DNS (`dns.google`). Only the domain name is sent.

**Updates:** once a day it asks GitHub for the latest release number. If you turn on one-click updates, a small helper on your computer downloads the release zip from GitHub into the extension folder you chose. Nothing about you is sent.

**Sync with your phone (off unless you turn it on):** turning it on under Settings › Sync with your phone makes a random sync code on your computer. While it's on, your tracked sites (address, name, whether it's yours, a client or a competitor, and its keywords), their score history, recorded positions, keyword reports and the newest whole-site scan of each are stored in SEO God Mode's database (on Cloudflare, at `seo-god-mode-sync.drummerforger.workers.dev`), filed under a one-way hash of the code, so the Android app can show them and changes made in the app come back. No account is needed. If you choose to make an account (a username and password, no email), the database keeps the username, a one-way hash made from the password and your sync code, locked with a key made from your password, so signing in can find your sites. The password itself is never sent. Anyone who has the code can read and change that copy, so keep it private; if it gets out, change the sync code and the old one stops working. **Turn off sync** stops sending; a copy nobody has used for 180 days is deleted automatically, or ask us (below) to delete it sooner.

## What it stores

Scan results (scores, check results and the page facts behind them) are saved in your browser's local extension storage on your device, so you can compare before and after. It keeps up to 25 full scans per page and per site, plus a compact history for the sites you track (scores over time and the keyword positions you recorded). Export it from the Track view to back it up. You can remove them at any time by removing the extension or clearing its data.

## What it shares

Nothing about you. The extension has no analytics, no advertising, and accounts are optional (for phone sync only).

The Android app also has no analytics. When you open a Compare map, it sends the addresses that tracked sites publish (or one you type) to OpenStreetMap's address lookup, and loads OpenStreetMap map tiles. **Ask ChatGPT** opens chatgpt.com in a window on the phone and asks your keywords there, under ChatGPT's own terms. A business audit searches Google for the business name and town, its trade and town, and the business on each listing site (in a background tab, or a window on the phone), and reads the competitor websites it finds. **Scan the area** searches Google Maps on the phone for what the business does in about ten nearby towns (picked from a list of towns built into the app, from GeoNames), looks up each town's county and state on OpenStreetMap, and rates the websites of the competitors that show up. Updates are downloaded from this project's GitHub releases; the live-update plugin's usage reporting is turned off. **Best areas to win** uses US Census Bureau figures and ZIP code names (SimpleMaps US ZIP codes, CC BY 4.0) that ship with the app and extension, so finding areas sends nothing; checking them on Google searches your service and the town's name.

## Contact

Questions: agencyzeroteam@gmail.com or https://github.com/F0rger123/CLAUDE-SEO-GOD-MODE/issues
