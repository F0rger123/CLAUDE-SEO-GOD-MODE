# Changelog

## 2.23.0 (2027-01-01): clicks from Google's AI answers

- **New under Search Console: Google's AI answers.** Clicks, times shown and click rate from AI Overviews and AI Mode, with a chart, the pages they used, and how many of all Google clicks came from there. Works with the Search Console connection you already have; press Read again once. Google doesn't say which questions people asked.
- **New alerts and next moves**: clicks from AI answers really dropped or grew, AI answers use a page much less, and a page that is shown there a lot but hardly clicked.
- The monthly report and the prompts use these numbers too.

## 2.22.0 (2027-01-01): faster scans, new AI search checks

- **Area scans are faster**: Google Maps towns are searched two at a time (on phones with the memory for it), and the app moves on as soon as a results page stops changing instead of waiting for its last pictures. No extra Google searches, so no extra robot checks.
- **Fixed**: a town's Google Maps list could stop at 10 places instead of 20.
- **Website scans are faster**: pages load in a rolling line of 8 instead of in batches that wait for the slowest one, and nothing is read twice. Same pages, same scores.
- **New check: "No opt-out from AI answers"**. A plugin or CDN can quietly tell AI search not to use a site (`ai-input=no` in robots.txt, or Bing's new `ai-grounding:disallow`). Worth 10 points of GEO.
- **New list: pages that nearly repeat each other**, such as town pages with only the name swapped. Not scored.
- **Fixed**: a page was marked down for blocking ChatGPT-User or Perplexity-User in robots.txt, which their makers say may not apply. The firewall test now uses OpenAI's current crawler names.
- Rubric 2.3: scores move by a point at most.

## Sync server (2026-12-31)

- The owner of the sync database can link Autopilot on their computer without typing the sync code: `sync-server/link-owner.mjs`. Nothing changes in the app or the extension.

## 2.21.0 (2026-12-31)

- **Sync moved to a new online database** on Cloudflare; the old one had gone offline. Sync codes stay the same. Each phone and computer sends its sites again once after it updates.
- **Accounts need making again once**: Account, then Save to an account. The password now never leaves your device.
- Less data and fewer requests: long results are packed about 8 times smaller, and a check with nothing new is one small request.
- The sync server's code and setup are in `sync-server/`, and the tests run against that same code.

## 2.20.1 (2026-12-31)

- **Fixed**: a sync finishing in the background could take away the "Sign out?" or "Stop tracking?" question before you answered it.

## 2.20.0 (2026-12-31): Prospect mode is a whole sales pipeline

- **Today**: who to follow up with, then the best new businesses, up to a daily number you pick. It's on the home screen too.
- **People**: everyone a search finds is kept (up to 400), with a stage (to contact, contacted, talking, meeting set, won, not now), notes, history and the next follow-up. A new search adds people and never overwrites anyone.
- **A fit score** from 0 to 100, with how it was worked out: what they need, whether they look busy, and how easy they are to reach.
- **What to offer each one**: website, Google and AI search, reviews, booking or CRM, ads, social media or video. Each comes from something measured: no website, a low score, no form or booking, their place on Google Maps, reviews next to the most reviewed business there. It also finds the email and social pages on their website.
- **Messages**: text, email, DM, call script and voicemail, with your name and number on them. They change with each follow-up. Open one in Messages or email, send it yourself, tap "I sent it", and the next follow-up is set (3, 7, then 30 days, never on a weekend). Nothing is ever sent for you.
- **It searches by itself**: pick your trades, a town and how far. It works through every trade in every town, once a day or week when you open the app, and a month passes before one is searched again.
- **Left out by itself**: your own businesses and clients, and anyone on your "never suggest" list. Competitors of your clients are marked and kept out of Today.
- **To win them over**: their report picture, and prompts for an AI chat that build a demo website, write a pitch page or get you ready for the call.
- **Reminders** at 9 in the morning on days someone is due (off until you turn it on), and a spreadsheet export with the columns of Agency Zero's Outreach page.
- **Sync errors in plain words**: when the online database can't be reached, the app, the extension and Autopilot's link say so instead of "fetch failed". A sync code typed on the computer is kept, and the link finishes by itself.

## 2.19.0 (2026-12-31): Autopilot for any business

- **Business grade** (app: a site's Overview): one grade from six measured parts: found close to home, reach, Google reviews, website, AI answers, easy to trust and contact. A part that wasn't measured is left out, never guessed. No area scan yet means no grade yet.
- **Where it stands**: starting out, growing, established or leading, and what comes first at that stage.
- **Goals**: get found in the home town, reach further (10 to 100 miles), win better-paying clients, more reviews, more visitors, pass a competitor, get known for a service. It suggests the ones that fit, shows progress from real scans, and says when one is reached.
- **For how long**: a week, a month, until the goals are reached, or until you stop it.
- **An AI chat for each business**: copy the setup message into the chat you want. That chat links itself, sets up a weekly run and reports back. The app shows what it did, what's next and what it needs from you, on the business and on the home screen.
- **Skill**: `workflows/autopilot.md` and `scripts/autopilot/autopilot.mjs` (link a chat, set goals, brief, report, list). Includes a monthly "ghost buyers" check: made-up shoppers for that trade read your site and two competitors' and say what put them off. It's a simulation and is labelled as one.

## 2.18.0 (2026-12-31): area and website scans in minutes, and they finish with the app closed

- **Area scans are faster**. A first scan of 14 towns shows its map in about 2 minutes and finishes in 3 to 4 (it took 10 or more). Google and Google Maps are read side by side, and searches start after about 5 seconds instead of 20.
- **Why it was slow**: on many pages Google shows one business's panel beside the results. The app took its map for a map box it couldn't read, gave up on Google after three of those, and searched Maps up to four times a town instead. It now reads those pages, so towns that said "Google couldn't be read" get their real spot.
- **Scanning again only checks what may have changed**. Each town starts with the search it did best in; if you're still as high, its other results are kept with their date (8 days at most). Maps lists, website checks and competitor ratings are reused for two weeks to a month.
- **Watch it fill in**: each town shows up with your spot as it's read, and the map opens before the competitors' websites are rated.
- **Works in the background**: the app's alerts never showed while it was closed (they first opened an Android settings page). Now you're told when a scan is done, and when Google wants a robot check only you can solve; the scan waits for you and carries on. If Android closes the app mid-scan, the scan picks up where it was the next time you open it.
- **Website scans** take about half the time, with the same checks and the same scores.
- **Fixed**: the time left no longer counts time spent waiting, and the name of a business in Google's side panel is read correctly.

## 2.17.0 (2026-12-31): the best areas to win, and complete prompts for the website and every town

- **Best areas to win** (app: a site's new Areas tab; extension: a scanned site). Pick expensive homes, higher incomes, most homeowners, older or newer homes and how far you travel. It ranks every ZIP code in reach, shows the figures and where you stand on Google, and the app can check the towns you haven't scanned and add them to your map. US Census Bureau figures that ship with the app, so nothing about your business is sent anywhere.
- **Complete prompts**: the website in general, the areas, or both in one. The website prompt still has a full plan when every check passes. The area prompt goes town by town: where you rank, who is above, whether the website or the Google listing is what's missing, and what to do about it.
- **A prompt for one thing**: any town, any best area, and each next move has its own Copy prompt.
- **Finished job**: type the town and what you did, and get a prompt that makes the page, the Google post and the review request.
- **Home screen**: the search is always at the top and stays there while you scroll. It finds your own sites by name or rates any website. Six tools sit right under it, then what to do next, then your businesses. Long competitor lists fold away.
- **Sync** is a round button next to Quick add that turns while it works.
- **Next moves** points out a best area you haven't won yet.
- **Skill**: `scripts/areas/best_areas.py` and `growth_prompts.py`, `workflows/best-areas.md`, and two MCP tools, `seo_best_areas` and `seo_growth_prompts` (34 tools). A rating of a local business now ends with both prompts.

## 2.16.0 (2026-12-30): your biggest competitors, what they do, and how to pass them

- **Biggest competitors, found for you** (app: a site's Competitors tab; extension: Track). Picked from the area map, the business audit and the ones you track, with the reason for each: above you in 7 of 12 towns, 212 Google reviews. Track the right ones; "Not a competitor" keeps the rest out. While none is tracked, Next moves asks.
- **How to pass each one**: where it's ahead (towns, reviews, stars, website checks, services, pages, links) and what to do about it, where you already win, and a plan to copy.
- **See what they do**: compares both websites' page lists for towns and services you have no page for, then searches Google for websites that link to them or list them, opens each page to check the link is really there, and says how to get the same one. Pages they made themselves on free sites are marked as spam, not recommended. It's what Google shows for four searches, never a full backlink list, and it says so.
- **Fixed**: after a background refresh the phone could open every card in a list at once; only the ones you had open stay open.
- **Skill**: `scripts/links/link_gap.py` checks a list of pages for links to a competitor and to you; the competitor workflow uses it.
- **Rating**: a host that only blocks scripts posing as a browser is asked again under the tool's own name, so Hostinger sites can be rated.

## 2.15.1 (2026-12-30): one slow page load no longer counts as a sitemap problem

- **Phone app**: a sync in the background no longer redraws the screen for the phone's own changes, so an open confirmation stays open, and a redraw keeps the audit tab you were reading. The newer of two versions wins here too.
- A page in the sitemap that doesn't answer is asked once more before the rating calls the sitemap unclean.

## 2.15.0 (2026-12-30): rankings against real businesses, area scans that set themselves up, and a Google update watcher

- **Rankings count businesses only**: forums, articles, videos, directories and national stores no longer take a place in the list. Each result that was skipped is shown with the reason, and Google's own position stays visible next to it. Old area maps are recounted; old and new counts are never compared as a rise or a drop.
- **Area scans find the area by themselves**: the home town comes from the website, the business details or the places people already find you from. The app makes the first area map on its own, includes the towns around you and the towns Search Console shows you for, and keeps a town's last reading (with its date) when Google can't be read.
- **Robot checks**: with the app open you get 90 seconds to solve one and the scan carries on. In the background it stops at once and keeps what it had.
- **Google update watcher**: `scripts/google_watch.py` reads Google's Search status page, documentation changelogs and blog, and `workflows/google-updates.md` says what to do with each kind of news. The extension and app say when a core update is rolling out and put that next to any drop it may explain.
- **SEO loop**: a change measured during a core update is marked "confounded" and teaches nothing.
- **Rating rubric v2.2**, after checking every rule against Google's documentation: title and description length, exactly one H1, heading order, word count and FAQ markup no longer cost points, and answer-format habits count for less. A robots.txt that answers 429 counts as blocked. Rescan once: v2.1 and v2.2 scores can't be compared.
- **Advice corrected**: redirect a removed page only to a close replacement, keep review replies personal, change dates only when content changed, sponsored links, back-button scripts, what Google-Extended really controls.
- **Alerts you can trust**: a website that hangs is reported as down and no longer blocks the others; a broken internet connection isn't "every site is down"; the same drop is announced once; month-old keyword readings aren't news; a competitor that swaps a few listings isn't "a new website".
- **Sync**: turning it on keeps the newer of two versions and the keywords of both devices, no longer sends received changes back, and never drops the "before" scan used as proof.
- **Client report**: an unfinished month says it is compared with the same days of the month before. **Search Console**: pages of a staging site or other subdomain are no longer taken for the website's own.
- **`gsc.py`**: image-and-camera searches (`webMultimodal`), branded classification, and a clear message when AI-feature numbers are asked for by query.

## 2.14.0 (2026-12-27): Search Console, competitor news and a monthly client report

- **Search Console in the extension and phone app**: connect once with the read-only key file from docs/CONNECT.md (Settings on the computer, Account on the phone). Each business and client then shows clicks, times shown, click rate and average spot over 7 days to 12 months, next to the period before, plus its searches, pages, devices, countries, Google's AI answers, sitemaps and whether the main pages are in Google. The key stays on the device that connected; the numbers sync.
- **Search Console alerts** in Next moves and notifications: clearly fewer clicks, a page losing clicks, a page 1 search that fell, a page Google dropped, a sitemap Google can't read. Also searches that are nearly on top, and ones that are seen but not clicked. Small numbers bouncing around stay quiet, and a site without a full earlier period isn't compared.
- **Competitor alerts**: every 3 days it looks at each competitor's sitemap and homepage and says when one adds pages, changes its homepage title or launches a new website. After an area scan it also says who passed you in a town and who is getting reviews faster.
- **Monthly report**: a PDF (or web page) per business for any month: a plain summary, Search Console, rankings, website health, what went well, what competitors did and what comes next, with your name and a note. A reminder shows between the 4th and 18th for clients. Parts without data for that month are left out.
- **Skill**: `gsc.py alerts` lists the same drops and near misses.

## 2.13.0 (2026-12-27): it tells you what to do next, and a full audit of the skill, extension and app

**More proactive**

- **Next moves**: on the app's Sites page, each site, and the extension's Track view. For every business it lists what got worse (a town lost, a check that broke, a score that fell), what to do first and what was won, each with the reason and the first step. "Done" and "Remind me in a week" hide one.
- **Site watch**: every 6 hours the phone (even with the app closed) and Chrome check that each of your websites is up, isn't telling Google to stay away, and has a working security certificate. One notification per problem, and one when it's fixed. It checks twice before it says a site is down, and stays quiet when your own connection is the problem.
- The weekly check also redoes area maps that are a week old, and its notification says what changed, not only the scores.
- The skill asks its onboarding questions once, already filled in from the website; finds the competitors itself; writes the top 3 titles and descriptions without being asked; and its free monthly checks are on from the start.
- Search Console: `--scope generativeAi` (and `scope` in the MCP tool) shows clicks and impressions from Google's AI features.

**Fixed: extension**

- Sync could lose a change made while offline, and one device's score history could replace the other's. Changes now wait until they're sent, and both histories are kept. Sync also starts again by itself after Chrome updates.
- Page 2 of Google was recorded as positions 1 to 10. Everyday searches were recorded as "not found" for your site.
- Scans of a site that redirects to its www address were filed under another name, so Track didn't see them.
- The "before" scan was dropped after 25 scans. Importing a backup put the oldest scan first. Stop tracking left some data behind.
- A business name with LLC or Inc wasn't recognised on the page or on Google. Trade types such as Plumber, Dentist or House Painter count as the business everywhere.

**Fixed: phone app**

- A blocked area scan no longer replaces your last good map, and Stop no longer opens ChatGPT.
- Tapping the weekly reminder with the app closed did nothing and skipped the week.
- A late ChatGPT answer could be saved under the next question. Answers to keywords you removed no longer count.
- Failed rescans say so instead of "2 of 2 updated". A failed pairing keeps unsent changes.
- "Next time I open the app" installs an update then, not in the middle of a scan. The update message no longer covers a form you're filling in.
- A running job always has a Stop button in sight. Towns can be tapped on Compare too.

**Fixed: rating, scripts and SEO loop**

- Picture addresses in a sitemap were crawled as pages (on one real site, a 30-page run rated 2 pages).
- A site that blocks the crawler gets "cannot rate" instead of a made-up score. Links aren't judged when pages were left uncrawled.
- One broken link, an unknown charset or a bare domain such as `example.com` no longer crashes a run. Redirects to files are refused.
- FAQ questions with curly quotes match. Phone numbers outside the US are compared properly.
- The loop ignores one-click changes, needs 2 or more competitors before it calls something a gap, and doesn't propose again what it just did. `auto_deploy` starts off; only the owner turns it on.
- Period comparison adds up repeated rows and accepts an empty first period. The claude.ai zip has the files the business audit needs.
- Facts updated: Google no longer shows FAQ rich results (May 2026); Apple Business replaced Apple Business Connect (April 2026).

## 2.12.1 (2026-12-14): the SEO loop finds question clusters and AI follow-ups, and stops flagging brand sitelinks

Found while auditing masondixonled.com (self-improvement loop):

- **False positive fixed:** `ctr_gap` flagged pages such as /govee-permanent-lighting and /privacy for "mason dixon led" at 0% CTR. On a brand search the homepage takes the click and the other pages show as extra links under it, so their low CTR is expected. New config `brand_terms`: those searches are left out of the page's CTR before it is judged, and out of the suggested queries.
- **False negative fixed:** the install guide had 145 impressions from dozens of different question searches ("how do govee lights attach to house", "how to install on slanted soffit", "what ladder for a second story"), each below `min_impressions`, with almost no clicks. The loop never saw them. New opportunity type `question_cluster`: 5+ small question searches on one page, combined impressions over the minimum and CTR under 3%. It is learned and weighted like the other types.
- **New report (never actioned):** AI answer follow-ups. Queries like "can you show me a picture", "how much would this cost?" or "for the garage door" read like follow-ups typed into Google AI Mode, not searches. They are grouped by page in `latest.md` so you can check those pages show captioned real photos and a plain answer. New config `service_terms` keeps real service searches out of this list. INFERRED from wording only.
- Tests: `tests/test_loop.py` (8 tests) locks in all three.
- `geo_citability` failed with "Required packages not installed" when the MCP server's Python lacked `requests` and `beautifulsoup4`; install them with `pip install requests beautifulsoup4`.

## 2.12.0 (2026-12-06): the area scan fills itself in

- Scan the area reads the website first when details are missing: the town, the towns it serves, what it does and its services. It suggests the searches (a tracked keyword or the main service, then what it does, then the next service) and shows them in the form to check or change. The last scan's searches are one tap away.
- The towns you serve are all searched (up to 8, not 3), and the scan prefers big towns near you over bigger ones an hour away. Before, York, PA was never searched for a business 12 km from it, while Lancaster and Harrisburg were.
- A town already #1 isn't searched again with the other searches: fewer Google pages, so fewer robot checks.
- The map shows one ranking: your best spot in each town over all the searches. The per-search switch and summary are gone; tap a town to see each search.
- Opening hours are read from the website's schema (and Google's business panel when it lists them) and can be edited with the business details.
- ChatGPT is asked on its own: after each area scan, after Rescan all, and when its answers are a week old. ChatGPT only answers in a window that's on screen, so the window opens by itself for about a minute a question and closes itself: nothing to tap. An answer that doesn't come is skipped. "Ask again now" still asks by hand.
- ChatGPT's signed-out page changed how it marks answers, so none were being read. Both layouts are read now, and a question the page dropped is typed in and sent.
- A town where you're not on Google's first page but are on Google Maps shows the Maps spot ("#5 on Maps") instead of "not on page 1".
- Once Google stops answering in a scan, it doesn't search further-out towns (they'd be Maps only).
- Rescan all fills missing details from the website and uses the suggested searches for maps made before this version.

## 2.11.1 (2026-12-06): area map: each town gets its own Google results

- The phone app searches Google town after town in one window. A read of the page before could arrive late and be taken as the next town's page, so towns showed the results of the town scanned just before them. On a scan for Mason-Dixon LED Co., "lighting contractor Hanover, PA" held Hershey's results (where the business isn't listed) and Gettysburg held Hanover's. Each read is now checked against the search it's for; a late one is skipped and the page read again.
- Correction to 2.11.0: the Gettysburg #1 quoted there came from Hanover's page. Rescan to get Gettysburg's own result.
- The home screen offers "Rescan all" again, so saved maps are redone with the fix.

## 2.11.0 (2026-12-05): area map audit: more searches, stricter matching, clearer labels

- Each town is now searched up to 3 ways on Google (the main search, then tracked keywords, category or services, or the ones you type in "Also search"). Each search gets its own map: pick it above the map, or "Best of all". The town list shows every search's spot in every town, and how many towns each search finds you in.
- Other businesses with a similar name no longer count as yours: "Mason Dixon Electric" was counted as "Mason-Dixon LED Co.". A name now has to match apart from "Co.", "LLC" and one word like "Lighting". The AI answer counts as naming you only when it says your whole name.
- Keywords lose a town and state only at the end ("led lighting hanover pa" becomes "led lighting"), never in the middle ("roof repair or replacement" keeps its "or").
- A Google page that shows a map box but no ordinary results under it now counts: before, those pages were thrown away. On a live scan this moved Gettysburg, PA from Maps #4 to Google #1 (top of the map box for "lighting contractor"). A page read before its results appeared is read again.
- A Google page whose map box couldn't be read no longer counts as a miss. One page that won't load no longer switches Google off for the rest of the scan: only a robot check, or two failed pages in a row, does. The town says why.
- Labels say what they measure: "not on page 1" instead of "not in top 8"; "not in Maps' first 12" instead of "not on Maps"; the map key says "Your best spot on Google" when the ranks come from Google Search.
- The Maps check in each town reads the first 20 places, not just the first screen. The map frames the towns searched, not a competitor pinned far away; a town where you weren't found shows "–".
- Your home town listed again as an area served is searched once, not twice. Competitors far down the Maps list no longer get a negative score. The progress bar no longer jumps back after a slow page.
- Scans saved by app 2.6 that marked towns "not read" now show their Google Maps rank.
- The home screen offers "Rescan all" once, so saved maps get the new searches.

## 2.10.0 (2026-12-03): six new home-screen widgets

- The old widget was a few lines of plain text. It's replaced by six widgets in the app's own look (black, white type, green / yellow / red only for how good a score or rank is):
  - **Score** (2 × 2): your score traced around the app's diamond, the change since the last scan, and when.
  - **Score and trend** (4 × 2): the diamond, SEO / AEO / GEO as bars, and a line of your last scans.
  - **Area map** (4 × 3): you in the middle, each town where it is, coloured by your rank there, with how many towns you're #1 in.
  - **Towns at #1** (2 × 2): the count, big, and a strip of every town's rank.
  - **Businesses and clients** (4 × 3): every one with its score, change and a small trend line.
  - **Quick actions** (4 × 1): Rate a site, Rescan all, Area map, Prospect.
- Tapping a widget opens the right page (the business, its area map, Prospect, or Rescan all).
- Account: tap a widget's name to add it to the home screen (Android asks first). The widget picker shows a real picture of each.
- Widgets resize cleanly and redraw when scores or the area map change, and every few hours so "2 h ago" stays right.

## 2.9.0 (2026-12-03): "Rescan all" after an update that changes scores

- When an update changes how ranks or scores are worked out, the Sites page shows a card at the top: what changed, and "Rescan all N" to rescan every business and client in one go (the site audit, then the area map with its saved keyword). "Not now" hides it until the next such update.
- The rescan runs in the background with one progress bar and a notification when it's done.
- This update's card: town ranks now count Google's AI Overview, and the area scan is faster.

## 2.8.1 (2026-12-03): faster area scan in the background

- Google Maps: the towns Google read get their one Maps search all in one window (it opened and closed a window per town).
- Shorter pause between searches in the area scan (about 1.2 to 2 seconds, was 2.5 to 4).
- Competitors' websites are rated three at a time instead of one after another (still up to 30 pages each, same scores).

## 2.8.0 (2026-12-03): Google's AI Overview counts in town ranks; send or save the map picture

- Cause of "you don't rank" where you do: Google now puts an AI Overview at the top that lists local businesses as cards. For "govee light installer Taneytown, MD" it listed Mason-Dixon LED Co. first, above everything, while the app only read the website results (#3 there) and the map box. Checked live on Google.
- The Google reader (app and extension 1.29.0) now reads the AI Overview: the businesses it lists, in order, its text and the sites it links. A town's rank is your best spot on the page: the AI answer, the map box, or your website in the results. An AI Overview still loading is read again for a few seconds.
- Results whose address Google hides (a Facebook post) still count as a position, so the results under them keep their real place (Mason-Dixon LED was read as #2 instead of #3).
- Town page shows the AI answer's list with your row highlighted, next to the map box and the results.
- New: "Send or save the map picture" under the area map. A 1080 × 1350 picture of the map with each town's rank, the summary, and the date, to send a client or save to Documents/SEO God Mode.

## 2.7.0 (2026-12-02): area scan: Google Search first, in one window, much faster

- Google Search runs first, for all towns in one hidden window (it used to open and close a window for every search). Every town's main search, then your own keyword in the towns where you aren't #1 yet.
- Google Maps then gets one quick search per town (no scrolling for more), for the second number and the competitors. Where Google couldn't read a town, Maps tries up to 4 searches there and its rank is used.
- A robot check stops Google at once (no waiting with the app closed); the towns left use their Maps rank, marked so.
- The progress bar counts every search ahead from the start, so the total no longer jumps partway through.

## 2.6.1 (2026-12-02): faster area scan; Google robot checks no longer stall it

- Cause of the slow scan and the "?" towns: Google Search asked the phone for a robot check. Each blocked search waited up to 2 minutes for it to be solved (impossible with the app closed), then the town showed "?" even though Maps had read it.
- In the area scan a robot check now ends that search at once (30 seconds at most for a page that won't load). The town keeps its Google Maps rank, marked "Maps rank (Google couldn't be read)". After two towns in a row Google won't show, the rest of the scan uses Maps only.
- Fewer searches: up to 4 on Maps and 2 on Google per town (was 8 and 4), still stopping at #1.
- The progress estimate expects the Google search in each town from the start.

## 2.6.0 (2026-12-02): area map ranks by Google Search, Maps second

- Each town is now searched on Google Search too (the same searches: the main keyword, then your own tracked keywords, up to 4, stopping at #1). The town's rank is your best spot on that Google page: your website's place in the results or your place in the map box of 3, whichever is higher. Most customers search Google, not the Maps app.
- The Google Maps rank is kept as a second number in each town's row and on its page.
- Tap a town to see the proof: for each Google search, the map box and the top 10 results with yours highlighted, and a link to run the same search on Google. The Maps lists follow underneath.
- A town Google won't show (a robot check) is unknown, not a miss. Older scans keep showing Maps ranks until the area scan is run again.

## 2.5.0 (2026-12-01): tap a town to see the proof behind its rank

- Area scan keeps what Google Maps listed for every search in every town (up to 20 places, plus yours wherever it was).
- Tap a town on the score map, or in the town list, to open it full page: each search made there, your spot in each, the places listed above you, and a link to run the same search in Google Maps.
- The business is matched by any of its names (its other names too), not only the main one.
- Older scans don't have the lists: run the area scan again to see them.

## 2.4.1 (2026-12-01): own page speed check, no PageSpeed key; area scan tries your own keywords

- Page speed no longer uses Google PageSpeed Insights or an API key. The rating measures it from the homepage itself: HTML size, render-blocking scripts in <head>, stylesheets, and lazy-loaded images below the first few. It counts for 10 points like before (app, extension and `rate_site.py` give identical scores).
- Removed: `scripts/integrations/pagespeed.py`, the `pagespeed` MCP tool, `connect.py pagespeed`, `GOOGLE_API_KEY`, and `rate_site.py --no-psi` (still accepted, ignored).
- Area scan: each town is also searched for the site's own tracked keywords (their place words removed, so "govee light installer york pa" is searched as "govee light installer <town>"), up to 8 searches a town. It keeps searching unless you're already #1, and the best spot counts. Each town shows the search that found you and where the main search had you.
- Extension 1.28.0: same speed check; no PageSpeed request.

## 2.4.0 (2026-11-30): long scans keep going with the screen off, with a progress bar and time left

- Cause of the stall: with the screen off or the app in the background, Android throttles the page's timers to about one a minute. Every wait in a scan (between searches, while Google Maps loads more results, between map lookups) crawled.
- Waits are now timed by Android itself (the app's own `nap` plugin method), and the Maps list is polled from the app instead of from a timer inside the Maps page. The app keeps its page's timers running while it's in the background.
- The running notification now shows what the scan is doing, a progress bar and the time left (area scan, site rating, business audit). Positions, prospecting and ChatGPT checks show what they're doing.
- The area scan sheet has a progress bar and the time left.
- Needs the new app download (native change); the app offers it.

## 2.3.1 (2026-11-30): area scan finds every town you rank in

- A town the main Maps search misses is searched again the other ways customers search (the business's Google category, its main service, "<keyword> near <town>"). The best spot counts, and the town shows which search found it.
- When the business shows up in the outer towns, the scan keeps going outward in rings (up to about 130 km, across state lines) until a ring no longer shows it. Those towns are marked "further out".
- Maps lists are read to 40 results, and a list counts as finished only after two scrolls add nothing or at its end line, so a slow list no longer cuts a rank off.
- New test: `extension/tests/areascan.test.mjs`, run in CI with the accuracy tests.

## Unreleased (2026-11-29): phone app audit fixes, prospecting, weekly check, widget, report pictures

- **Prospect tab (phone):** pick a trade and a town; the app lists the businesses Google Maps shows there, weakest first: no website (confirmed by opening each one's Google page), a weak website score, few reviews or a low rating. Each comes with a short message to send them, built only from what was found, plus Call, Maps and Add as client.
- **Share into the app:** share a link from Chrome and it's rated; share a place from Google Maps and its website is rated, or, with no website, it's offered as a prospect with a message to send.
- **Weekly check:** a reminder every Monday morning (or the app opening a week later) rescans your businesses and clients, then a notification and a card on Sites say what went up or down.
- **Home-screen widget:** your main business's Overall score in its rating colour, the change, SEO/AEO/GEO and its best Google Maps town. Pick which business in Account.
- **Report picture:** "Send report picture" makes a client-ready image: Before (scores and top fixes) or Before & after (first scan next to the newest, each score's change, problems fixed), sent through the phone's share menu.
- **Rating a site looks new:** a page being read by a moving beam, a tile for each page read, steps ticking off and a filling bar.
- **Audit fixes, phone:** one Google or ChatGPT job at a time with Stop on every job; sync never drops a change made mid-send; redraws keep typing, open sections and scroll; quick taps and double taps are safe; sign out asks first and sends waiting changes; area scan results survive closing the sheet; updates wait until jobs end; data is saved one record per key and removed with a site; recent ratings are kept; 44px tap targets; closable notices; focus stays in sheets; reduced motion stops everything.
- **Security:** a Content-Security-Policy, links only to web pages, updates only from this repo's release, no requests to the phone's local network, no eval, rollback-safe live updates, no cloud backup of the sync code, a "Change code" button, and a sync server with row and size limits, longer lockouts, encrypted stored codes and code rotation (needs `supabase/migrations/20261129000000_sync_hardening.sql` applied). CI actions are pinned to commits and publishing runs in its own job.
- **Accuracy:** unknown is reported as unknown, not a fail (Google profile in Maps lists, phone and address checks, robots.txt that doesn't answer, unseen profile fields); the firewall test only counts real AI crawlers; positions count one per result and skip sitelinks, carousels, forums and sponsored places; `data-nosnippet` and `max-image-preview:none` no longer cost points; speed is time to first byte (median of 3); and more (see the commit).

## Unreleased (2026-11-27): mentions across the web, plain-English prompt, more motion

- **Mentions (cross-site):** every business audit now searches Google for the business's name (and its phone number) on every other website: Yelp, Facebook, the BBB, local news, suppliers, partners, chambers, blogs. A new Mentions tab lists each by kind, flags a different phone number, and opens news and other pages to see whether they link back. "Names you but doesn't link" becomes the easiest link to ask for, and fewer than 3 news or other mentions adds "Get mentioned on more local websites" to the plan. Not part of the Business Score. The skill's business audit workflow and `business_score` take the same `mentions` findings.
- **Plain-English prompt:** "Copy plain-English prompt" (phone: a site's Overview and a quick scan; extension: the scan map and the Fix prompt tab) walks someone who doesn't code through each fix in their website builder, one click at a time: Wix, Squarespace, WordPress, Shopify, Webflow, or a hand-made site (it asks how the site was made when it can't tell). It starts with a line for the site owner, so you can send it to them as is.
- **More motion on the phone:** a copy button turns green with a tick, a new score glows once and shows the change since last time, the site's buttons come in one after another, map pins land one by one while the town glows spread out, folds slide open, and audit rows arrive in turn. All of it is off when the phone asks for reduced motion.

## Unreleased (2026-11-23): businesses rank first, plans for existing businesses

- **Only businesses count as competitors:** forums (Reddit, City-Data, contractor forums, any forum.… or …/threads/ page), Q&A sites, how-to publishers, news and government pages are left out of who ranks above you, the keyword report's top results and the pages compared, as directories already were. In the Compete list they're marked "not a business".
- **Plan where to rank, for an existing business:** the area planner asks "Already running" (the default) or "New business". Already running gives the complete business prompt aimed at the circle: towns closest to the centre first, each with its Google Maps rank when the area was scanned, improving the live website without starting over. The new-business set-up plan is only used when you pick New business.

## Unreleased (2026-11-22): complete business prompt, plan where to rank, no speed guesses

- **Keeps running in the background, for real:** the website scan, and a new business's whole setup (website scan, details, business audit), now keep the app running with its notification from the first second. Before, only the audit part did, so leaving the app during the website scan froze everything until you came back. Opening the app mid-job no longer switches the keep-running service off for area scans and competitor ratings, and keyword checks and ChatGPT questions keep running too. Tested on an Android 14 emulator: a scan finished with the app on the home screen.
- **Every site's map:** general sites (and competitors) show where they are and can scan their area too, not only your businesses and clients.
- **Tidier site page:** actions first (complete prompt, scan the site, scan the area, plan where to rank), then where it ranks (map, town by town folded), then top fixes, the summary (folded) and the score history.
- **Complete business prompt:** every site's Overview (phone) and scan map (extension) has "Copy complete business prompt": the website's fixes, the business audit and the Google Maps rank town by town in one plan. It aims for first place where the business is second to tenth, a place in the towns where it doesn't show up, and protects the towns where it leads.
- **Plan where to rank:** draw a circle on the map (tap to place it, drag the dot, slide to size it), see the towns inside, and copy a prompt that sets a new business up to rank there: Google Business Profile and service areas, website basics, one page per service, town pages only with real local details, listings and reviews.
- **Page speed:** when Google's free PageSpeed service doesn't answer, speed is left out of the score and the fixes instead of guessed, so "Performance (estimated; PageSpeed unavailable)" no longer shows up as a top fix. No API key is asked for any more. Same in the skill's rate_site.py.
- **Google results:** the overlay says "not in top 10" only when the search is about one of your sites (its keywords, what it does or its services), not for every search.

## Unreleased (2026-11-10): clearer maps, editing sites, sync paused gracefully

- **Smoother opening on the phone:** the mark keeps pulsing while your saved sites load, then flies to the header. Before, it sat still on black while a big saved list loaded, which looked like a black flash.
- **Sync paused, not broken:** when the online database's free monthly allowance is used up, the app says "Sync paused" instead of the server's error, keeps everything on the device, and checks again every 30 minutes instead of every 20 seconds. The extension does the same.
- **Map views:** Everyone, Just your rank (your pin and each town's rank) or Competitors. Businesses not rated yet are small plain dots, not grey dashes; towns where you aren't in the top 20 say "20+".
- **Your area and beyond:** the town list is split into your county and the other counties and states.
- **Business audit:** the map shows straight away, above the sections.
- **Compare:** a business with no address gets a box to type its address or town, and "Find them on Google Maps" looks up the rest. "Rate the other N competitor websites" rates every competitor without a score; the area scan now rates up to 10 by itself.
- **Ranking plan prompt:** after an area scan, "Copy ranking plan prompt" (Compare > Map, the scan results, and the extension's map) gives one prompt for an AI coding assistant. It lists the towns where the business ranks top 3 (protect), 4 to 10 (push first) and lower (grow), who beats it there, the site's top fixes, and a plan from the skill's local SEO workflow: service-area schema, one strong page per service, town pages only with real local details (the doorway-page test), internal links, and the Google profile and review work to do by hand. It forbids deleting, renaming or rewriting what already ranks.
- **Edit a site:** an Edit button on every site changes its name and what it is (my business, client, competitor, just in general).

## Unreleased (2026-11-06): business details filled in accurately

- **Score map with every scan:** a whole-site scan, in the Chrome extension or the Android app, now opens with a map of the site and its competitors, each pin coloured by Overall, SEO, AEO or GEO (switch with the buttons above it). The site is placed from a location set for it or the address in its own schema; an area scan made on the phone adds every business that ranks and colours each town by your rank. Locations and area scans now sync to the extension.
- **What the business does, from the whole website:** the fill-in no longer guesses from one heading. It matches the site's title, description, headings, menu, schema and text against about 190 Google business categories, so it picks "plumber", "hvac contractor", "dentist", "pizza restaurant" and so on. Checked on 12 real sites of different kinds; 11 came out right and the twelfth (a site that loads its text with JavaScript) is left blank instead of guessed.
- **Services from the site's own menu:** each one is a menu link whose web address names it, or a heading on the Services page. Taglines, buttons, guides, "near me" phrases and the business's own program names are left out.
- **Look it up on Google:**
  - Now reads a Google Maps list of results as well as a single place.
  - Only takes a business with this name whose website is this site, so a same-named business in another town isn't used.
  - When nothing matches, it says why.
- **Find competitors now scans your area (app):** it searches Google Maps for what you do in about 10 towns around you, across county and state lines, the way customers there search. It shows where you rank in each town, and who ranks above you.
  - **Competitors:** the businesses in your line of work (matched by Google category; electricians, shops and makers are left out with the reason). The top 6 websites are rated automatically (Overall, SEO, AEO, GEO). Tracking one keeps that rating, so there's no need to scan it again.
  - **Heat map:** the Compare map colours each town by your rank (top 3, 4 to 10, lower or not shown) and pins every competitor that ranks, including ones without a website. A town in another state or county is marked.
  - **Towns** come from a list built into the app (GeoNames, US and Canada), so no extra server is needed to pick them.
- **Google's robot check is noticed:** when Google sends a search to its robot-check page, the app now shows the window so you can solve it. Before, it waited two minutes per search and came back empty.
- **Smoother app opening:** every part of the logo animation now only moves or fades, so the phone's graphics chip draws it even while the app is still starting up. The black background fades instead of changing colour, and the centre's pulse is its own layer. Refreshing your sites now waits until the opening is over, so a redraw can't interrupt it.
- **Google's category replaces a guess:** pressing Fill in from my website again also refreshes what it does and the services.

## 2.32.0 (2026-11-04): extension 1.27, app 2.2: careful competitor finding, details filled in when adding a site

- **Competitors, found carefully:** one finder now does it for both the business audit and **Find competitors automatically**.
  - **Searches:** what you do in your base town and the towns you serve (up to 4), plus your main services in your main market.
  - **Map pack first:** each map pack business is looked up on Google Maps for its website, address and reviews.
  - **Website check:** every website must mention your trade and give a phone or address.
  - **Left out, with the reason shown:**
    - your own businesses
    - brand sites (govee.com for a Govee installer)
    - tips and guide pages, product pages and directories
    - anything over 80 km away (using the address, or the town or county a result's title names)
  - **Ranked** by map pack position, how often and how high each shows up, and reviews, with the reasons listed for each. It takes a few minutes and keeps going in the background.
  - Checked live against masondixonled.com on an Android emulator.
- **Name matching ignores trade words:** "Keystone Ridge Roofing" no longer matches "Summit Ridge Roofing". Only the distinctive words in a name count.
- **Adding your business or a client on the phone:** as soon as the web address is in, the app reads the site and fills in the name, what it does (from its schema or the service its homepage title leads with), locations, services and the areas it serves, all editable. It also suggests searches to track in your main market.
- **The extension's Google searches** each get a 45-second limit, so a page that never settles can't stall an audit.
- **New test:** fails if a stray control character (a regex `` written as a backspace) gets into the code.

## 2.31.0 (2026-11-04): extension 1.26, app 2.1: accurate business audits, back gesture, phone wins when pairing

- **Accurate listings and profile:**
  - The audit reads the profiles your own website links to (schema `sameAs` and `hasMap`, and homepage links), opens each one to confirm it's there and names the business, and searches Google only for the rest.
  - Your Google profile is read from your own Google Maps link, so your rating and reviews come from your real profile.
  - Every name the business goes by counts (`alternateName`).
  - Checked against masondixonled.com on an Android emulator: the Google profile, Yelp, BBB and Facebook were all found, and it ranks #2 in the map pack and #1 for "govee installation".
- **Rankings count the map pack:** "Where you compete" shows your map pack position as well as your result position.
- **New fact cards** under the Business Score: rating and reviews, best map pack position, and listings found.
- **Your own businesses aren't competitors:** your other businesses and clients are left out, and the same business listed twice counts once.
- **Listings:** found ones come first, each saying how it was found ("Your Google Maps link · profile read", "Linked from your website · page checked", "Found on Google").
- **Layout:** the Business Score always fits its ring. The map centres on you, with a "You" label and the competitors near you. Phone-width layouts stack.
- **Business names:** a new business takes its real name from its website instead of the web address.
- **Back gesture (phone):** swiping back closes a sheet, goes from a section to Overview, from a site to the list, and from another tab to Sites. Only then does the app go to the background. Uses Capacitor's App plugin.
- **Pairing:** when the phone scans the computer's QR code, the phone's sites, details and audits replace the computer's for the same sites.

## 2.30.0 (2026-11-04): extension 1.25, app 2.0: audits run in the background, set themselves up, double-check themselves

- **The Google window works out of sight:** audits, position checks and ChatGPT questions run in a hidden window behind the app's own progress screen. It shows the steps ticking off and what's being searched right now. The window only appears, with a black bar, when Google wants a robot check or ChatGPT wants you to sign in, and it hides again once that's done.
- **Runs in the background:** leave the app and an audit keeps going (Android foreground service, "data sync" type), with a notification while it works. The notification goes away when it's done; the results are there when you're back. Tested on an Android emulator: a full audit finished in the background with no crash.
- **Double-checks itself:**
  - Important listings Google didn't show are searched again a second way.
  - Competitors must look like local businesses (in the map pack, or with an address, phone or services on their site).
  - Ones over 120 km away are left out.
  - The report says what was double-checked and what was left out, and why.
- **Adding your business or a client sets it up by itself:** it rates the website, fills in the details, then runs the full business audit.
- **Compare uses the competitors the audit found**, rated and on the map, instead of "#1 of 1", until you track your own. With no audit yet, it offers to run one.
- **New app icon and launch screen:** a centred mark on black, the same on the launch screen, the home screen and the header, which animates in once.
- This build changes the app's native parts, so it installs from the APK; updates after it install inside the app again.
- **Dropped:** the plugin's notification update. It restarted the service without the call Android requires, and Android then closed the app.

## 2.29.0 (2026-11-03): extension 1.24, app 1.3: details filled in for you, many locations and services; phone searches fixed

- **Fixed on the phone:** "cap.registerPlugin is not a function". The Google and ChatGPT window now works. The app has no bundler, so it calls the plugin through Capacitor's native bridge. It broke the business audit, Google position checks and Ask ChatGPT, and it's now tested on an Android emulator against live Google.
- **Google result links:** Google now hides result links behind an encrypted redirect (`/goto?url=…`). The reader takes each site's address from the line Google shows under the title instead, so competitors and positions keep working (extension too). On the phone, the Google window presents as desktop Chrome, the same page the extension reads. Star ratings inside ordinary results are no longer mistaken for the map pack.
- **Business details filled in automatically:**
  - The audit reads your website (schema and pages) for your name, trade, every address, the areas you serve, your services and phone. **Look it up on Google** fills in from your Google business panel. Nothing you've typed is replaced.
  - **Many locations, services and areas:** add or remove each as a chip. They sync between the extension and the app.
  - The audit searches your trade in each location (up to 3) and your top services, and shows **Where you compete**: your position and who ranks, search by search.
- **The business audit tab no longer shows the website's SEO score**: the Business Score is the audit's score.
- **Better results from real searches** (run on an Android emulator against live Google):
  - Your profile is read from Google Maps on the phone, where the full profile shows, and it fills in your trade when it's missing.
  - Map pack businesses come first as competitors. Their website and address come from the map pack, or from looking each one up.
  - Shopping cards and product pages are no longer counted as businesses, and schema types like "Place" are no longer taken for a trade.
  - Each competitor's rating has a time limit, so one slow site can't stall the audit.

## 2.28.0 (2026-11-03): extension 1.23, app 1.2: business audit map, services and plan; in-app update fix

- **In-app updates fixed:** the update plugin refuses a download without a SHA-256 checksum, so "Couldn't download the update" appeared. Each build now publishes the checksum in `latest.json` and the app passes it. If an in-app update ever fails, the app offers the normal download instead of an error. Install this build once from the APK; updates after it install in the app.
- **Business audit, now in sections:**
  - **Plan:** the biggest levers first, from the audit's own numbers. For example: get more Google reviews (you 14, typical competitor 212), claim the profile, one phone number everywhere, services to add, and what only you offer.
  - **Map:** you and competitors placed from their sites' addresses, pins coloured by score and sized by Google reviews.
  - **Services:** what they offer that you don't, what only you offer, and what you both offer.
  - **Compare:** a card each with scores and bars for reviews, pages and services, plus the map pack sized by reviews.
  - **Listings** and **Details**, as before.
- **Animations:** the Business Score ring fills and counts up, part bars grow, levers and cards arrive in turn, service chips pop in, bars grow, and sections slide in and scroll into view.
- Name matching is stricter, so a competitor called "Summit Ridge Roofing" is no longer mistaken for "Hi Roofing".
- The map and Leaflet are shared by the extension and the app (`extension/lib/map.js`).

## 2.27.0 (2026-11-03): extension 1.22, app 1.1: complete business audit and Business Score

- **Complete business audit:** in the extension (Compete › Complete business audit), the app (a business › Business audit) and the skill (`workflows/business-audit.md`).
  - **Business Score:** 0–100, from Website, Google Business Profile, Listings, Consistent details and Reviews. Parts that couldn't be checked are left out.
  - **What it checks:** whether the Google profile exists and how complete it is; listings on Bing, Apple Maps, Yelp, Facebook, BBB, Nextdoor and 12 more free sites, including trade directories for the trades they serve; the same phone everywhere; hours.
  - **Competitors:** found from "what you do + town" and rated, with the services they list that you don't.
  - **Fixes:** each problem comes with step-by-step instructions and the free sign-up link.
- **Find competitors automatically:** adding your business or a client on the phone offers to search for its competitors, and each business's Competitors section has **Find competitors automatically**.
- **Skill:** new MCP tools `business_directories` and `business_score`, and `scripts/business/business_audit.py`.
  - The directory list in `extension/lib/directories.json` was checked on 2026-11-03.
  - Only free listings are included. Paid-only sites (MapQuest via Yext, Waze, Networx) and lighting brands' paid dealer programs are left out.
- **Rating rubric v2.1:** two new GEO checks: the phone in the business schema matches the homepage, and opening hours are declared.

## 2.26.0 (2026-11-03): extension 1.21 and app 1.0: Compare rebuilt, map, ChatGPT answers, in-app updates

- **Compare, in three sections:** **Rankings** opens by itself: where the business stands (#1 of 4), who leads SEO, AEO and GEO and by how much, a leaderboard with each site's colour-coded scores, Google positions side by side and scores over time. **Map** places the business and its competitors and colours each pin green, amber or red by the score you pick (Overall, SEO, AEO, GEO). **AI answers** asks ChatGPT the business's searches in a window on the phone and shows who it recommends, how often, and which other sites it cites.
- **Locations** come from each site's own schema (coordinates or address, looked up on OpenStreetMap the first time a map opens), or from an address typed in the site's Settings. Site ratings now record the business's stated name, address and coordinates.
- **Site screens are calmer:** scores on top, then **Overview / Keywords / Competitors / Settings** instead of one long page.
- **Updates install inside the app:** each build also publishes the app's screens (`web.zip`). When the native parts are unchanged, the app downloads the update itself and offers **Restart now** or installs it next time it opens. Only updates that change the native parts still need the APK. This build adds that ability, so it is the last one to install by APK for most updates.

## 2.25.0 (2026-11-02): extension 1.20 and app: pairing step by step

- **Extension:** **Pair your phone** shows 3 numbered steps: get the app (with a QR code to download it), open Account › Connect your computer, scan this QR code. It then watches for the phone and shows **Your phone is connected** once it pairs.
- **App:** **Account › Connect your computer** walks through the same 3 steps, with a link to install the extension, a **Scan QR code** button and **Type the code instead**, then a **Connected** screen with how many sites are now shared.

## 2.24.1 (2026-10-31): app: new look and animations

- **Bottom tab bar** with a sliding pill, in thumb reach, and a bold **Rate any website** card.
- **Animations:** screens slide in by direction and their parts arrive in turn; score rings fill and count up; charts draw themselves; a sweeping ring and moving bar show long scans; the sheet and toast spring; errors shake; a dot pulses while syncing. A background sync never re-animates the screen, and the phone's reduced-motion setting turns motion off.

## 2.24.0 (2026-10-31): extension 1.19 and app: fully usable on the phone alone, General sites

- **No computer, account or code needed:** the app opens straight to rating and keeping sites. Sync is optional, in **Account**. With sync off, nothing leaves the phone except requests to the sites and searches you ask for.
- **Check Google positions on the phone:** **Check positions on Google** searches each keyword in a browser window on the phone, records positions and builds the same keyword report as the extension, with new keyword ideas to add. It never tries to get past a robot check; you solve it in that window.
- **General site type:** keep any site that isn't yours, a client's or a competitor's, optionally linked to one of your businesses, with its dated **SEO snapshot**. Also available in the extension. Syncing General sites needs `supabase/migrations/20261031000000_general_sites.sql` run once; until then they wait and everything else still syncs.
- Turning off sync without an account now keeps the sites on the phone.

## 2.23.0 (2026-10-29): extension 1.18 and app: pair with a QR code

- **Pair with a QR code:** the extension's **Settings › Sync with your phone** now shows a QR code next to the sync code. In the Android app, **Scan QR code** (on the first screen, or **Account › Connect your computer**) reads it with Google's code scanner; no camera permission needed. Typing the code still works.
- **Connect a computer later, keeping your phone's sites:** a phone-only user can pair with the extension at any time. Sites and scans on the phone that the computer doesn't have yet are sent there, and nothing on the computer is overwritten. Signing in to an account with a different code keeps the phone's sites the same way. If the sync server can't be reached, the phone stays as it was.
- **Show this phone's QR code** (Account) to put the same sites on a second phone.

## 2.22.0 (2026-10-29): extension 1.17 and app: rate sites on the phone, update pop-up, haptics

- **Rate any website on the phone:** paste a link and the app rates the whole site itself, with the same crawl, checks and scores as the extension (summary, top fixes, fix prompt). Tracked sites get **Scan now**; their scans and score history sync to the extension. No account, sync server or computer needed. The app reads sites through Android's own network client, so it isn't blocked the way a web page would be, and it can check how crawlers see the homepage.
- **Works before the sync server is set up, and offline:** everything is saved on the phone first and sent when it can be. Instead of a database error, the status line says it's saved on the phone and syncs once the server is set up.
- **Update pop-up:** each new app build publishes `latest.json` next to the APK. When a newer build is out, the app shows **Update available**, and **Update now** downloads it in one tap (Android then asks you to tap Install). **Account › Check for updates** checks on demand.
- **Haptic feedback** on taps, a success buzz on saves and a warning buzz on problems.
- The extension's site rating can set a crawler User-Agent where the platform allows it (the phone), and its sync errors say plainly when the server's database script hasn't been run.

## 2.21.1 (2026-10-29): extension 1.16.1 and app: optional account, no email

- **Sign in or create account (optional):** sync still works with just the code, but you can now make an account with a **username and password** (no email, nothing is sent), in the extension (**Settings › Sync with your phone**) or the app's connect screen. The account remembers your sync code: sign in on a new phone or computer and your sites appear, without typing the code. You can also use the app on its own, with no computer, and keep your sites in the account. **Save to an account** adds an account to a code you already use.
- The app's first screen is clearer: **Start without an account**, **Sign in or create account**, or type the code from the extension.
- Passwords are stored as bcrypt hashes; ten wrong passwords lock an account for 15 minutes. There's no password reset, so keep the password or the sync code.
- Run `supabase/migrations/20261029000000_sync_codes.sql` once in Supabase (it now also adds accounts, and is safe to run again). No Supabase Auth settings needed.
- The app goes back to the Sites tab after signing out and in.

## 2.20.0 (2026-10-29): extension 1.15 and app: sync with a code, no email

- **No more email sign-in:** Supabase's built-in email sender is limited to a couple of emails an hour and its links went to a localhost page, so sync now uses a **sync code** instead. In the extension, **Settings › Sync with your phone › Turn on sync** shows a code like `2NSW-NZCE-T02C-01V8-8B5B`; type it into the Android app (or another computer's extension, under **I have a code**) and they share the same tracked sites. **Copy code** and **Email it to myself** make it easy to move. The app can also start fresh with its own code.
- The database stores everything under a one-way hash of the code and only answers requests that carry it; its tables can't be read directly. Run `supabase/migrations/20261029000000_sync_codes.sql` once (it replaces the email-based tables, which never held data).
- Removed the email sign-in page and the app's link handling.

## 2.19.2 (2026-10-29): extension 1.14.2 and app: tap the email's Log In link

- **Tapping Log In works now:** the link used to land on a broken localhost:3000 page. It now lands on SEO God Mode's sign-in page (on GitHub Pages). On Android that page opens the app and signs you in; on a computer it has **Copy sign-in** to paste into the extension. The sign-in stays in your browser; the page never sends it anywhere.

## 2.19.1 (2026-10-29): extension 1.14.1 and app: sign in with the emailed link

- **Sign-in works with Supabase's standard email:** its built-in sender only allows a "Log In" link, not a code, unless you set up your own mail server. Sign-in now takes that link: copy it from the email (press and hold or right-click Log In) and paste it in. If you already opened the link, pasting the address of the page it opened also works. A code still works if the email has one.

## 2.19.0 (2026-10-28): extension 1.14 and the Android app: phone sync

- **Android app** (`mobile/`): your businesses, clients and competitors with their scores, score history, summary and fix prompt from the newest scan, keyword positions and keyword report, and each business next to its competitors. Paste a link to look a site up or add it, and **+ Quick add** a client, a website of yours or a competitor (then whose). Same look, scores and wording as the extension, because it uses the extension's own code. Download the APK from the `android-app` release; GitHub builds a new one whenever the app changes.
- **Sync with your phone** (Settings, off until you sign in with an emailed link): tracked sites, keywords, score history, positions, keyword reports and the newest whole-site scan of each site are kept in SEO God Mode's online database, where only your sign-in can read them. Changes go both ways about once a minute. Sites added on the phone are listed at the top of Track with **Scan now**.
- Scanning websites and checking Google positions still run only in the extension.

## 2.18.0 (2026-10-28): extension 1.13: Quick add, and what to do once the page side is done

- **Quick add:** a **+ Quick add** button in the header adds the site in the current tab as a client, a website of yours, or a competitor. For a competitor it then asks whose competitor it is. It opens the usual Track steps with the address filled in.
- **Once a site is ahead on the page, it says what's next:** when a page scores at or above the pages it competes with (hover cards, breakdowns, the keyword report and You vs competitors in Track), or a site scores 85 or more, the summary now says the next biggest wins are off the website: more Google reviews, a stronger Google Maps listing (Business Profile) and links from other websites, and that there's nothing else on the page that would move it much. The fix prompts say the same.

## 2.17.0 (2026-10-27): extension 1.12: Check updates positions, keyword report, new keywords to try

- **Check updates your position:** Check next to a tracked keyword used to open Google in a new tab, and the position only changed if the overlay was on, and never twice within an hour. Now Check searches the keyword on Google in a background tab, reads the results and updates the position on the spot. **Check all keywords on Google** does every keyword (up to 15), one every few seconds. A newer reading within the hour replaces the old one instead of being ignored.
- **Keyword report after every check:** counts of keywords in the top 3, on page 1, and further down. For each keyword not in the top 3, it compares your page with the top three results automatically: who's on top, your on-page score next to theirs, a sentence on why, and what to change. **Copy fix prompt** covers all of them, closest to the top first, and lists the top-3 keywords to protect.
- **New keywords to try:** from the People also ask questions and related searches on the results pages it read, minus keywords you already track, each with **Check** and **+ Track**.
- If Google shows a robot check, checking stops and the tab comes forward for you to solve. It never tries to get past one.
- Hover cards and breakdowns now say "this page 52, theirs 60 on average" instead of "60 vs 52".

## 2.16.0 (2026-10-26): extension 1.11: scan button shows progress, hover scores make sense

- **Scan button fills up:** while a scan runs, the button turns dark and fills with white from left to right as each step finishes (crawling, sitemap, PageSpeed, scoring).
- **Hover scores are now "on-page" scores, shown next to the others':** the card shows the compared pages' scores on the same yardstick ("Others: #2 70 · #3 58") and one sentence that explains the position. A #1 result with a lower score than the pages below it now says its lead comes from links, reviews, brand or site age, which this can't measure.
- **Same result, same score:** page load time is still shown but no longer counts toward the score (one timed fetch swung by seconds and moved the number), and a result's breakdown is kept for an hour, so hovering it again gives the same numbers.
- **Fixed:** "See full breakdown" and "Copy fix prompt" could be cut off below the bottom of the window on a long card. They now sit in a footer that's always visible, and the card always fits on screen.

## 2.15.1 (2026-10-26): extension 1.10.2: updates find the real newest version

- **Fixed:** in Track new site, keywords you were typing were erased if the suggestions finished loading at that moment.

- **Fixed:** the one-click updater and the extension's "Check again" took the first release in GitHub's list as the newest. GitHub listed 1.8.0 above 1.10.0, so both reported 1.8.0 and never offered 1.10. They now compare version numbers.

## 2.15.0 (2026-10-26): extension 1.10: rating colours, delete what you track, finishes its own updates

- **Rating colours on the black and white base:** green for good (85+, passing, top 3), amber for fair (65 to 84, partial, 4 to 10), red for poor (under 65, failing, below 10). Scores, bars, dials, check marks, search positions, the hover card's score and the labels and launcher on Google use them. Everything else stays black and white.
- **Delete what you track:** a × on each tracked site (with a confirm step) stops tracking it and deletes its score history, positions and saved scans; competitors linked to it are kept, unlinked. A × on each keyword deletes it and its positions. Settings → Your data → **Delete all tracked sites and history**.
- **Finishes its own updates:** when new files are on disk but Chrome is still running the old code (the cause of old colours showing after an update), the panel says so with a **Reload now** button, and the background reloads itself after the next Google search or daily check.
- **Fixed:** a scan finishing in the background redrew the site page while you were editing its name or role, closing the form or resetting your choice.

## 2.14.0 (2026-10-26): extension 1.9: full breakdown of any Google result, compared with the pages above it

- **Hover cards are a real breakdown now**, not a rough estimate. The page and up to three results ranking above it (or, for #1, right below it) are read and compared on the same 21 on-page factors as Compete. The card shows a search match score, the site's full rating if it was scanned, why it ranks there, a side-by-side table with those pages, what they do differently, **Copy fix prompt** and **See full breakdown** (was "Compare all results in SEO God Mode").
- **See full breakdown** opens that result in the side panel with the same numbers: why it ranks, what the pages above it do differently with the fix for each, every factor side by side, a fix prompt, **Rate the whole site** (opens it and runs the 39-check rating) and **Track as competitor**.
- **Why they rank** lists every result as a link to its own breakdown, with "‹ Why they rank" to go back. The last search stays available after you leave Google (for example after clicking through to #1), so the panel no longer gets stuck.
- **Labels on Google** follow Google's own light or dark theme (a solid black label looked inverted on dark Google) and sit on their own line above the result. "You" is now "Your site" or "Your client".
- The breakdown runs in an offscreen document (new `offscreen` permission: a hidden extension page that can parse HTML; no new access to sites or data).

## 2.13.0 (2026-10-26): extension 1.8: black and white redesign, hosting and tech, step-by-step Track new, clearer Compete

- **Fixed:** "Check for updates and due rescans" and the "Show on Google results" switch failed with "Could not establish connection. Receiving end does not exist." They sent a message to the background worker, which wasn't listening (for example after the files were replaced without a reload). Both now run in the panel itself (`lib/daily.js`, shared with the worker's daily alarm), so they work whatever state the worker is in. Hover cards on a Google page opened before an update now say to reload the page instead of showing the raw error.
- **Black and white redesign:** inverted black header, black pill buttons, switches, and no status colours. How complete a check is shows as how filled its mark is (solid passing, half partial, hollow failing); chart lines are told apart by dash pattern. The Google hover cards and labels match. Dark mode swaps black and white.
- **Hosting and tech:** Site, Track and the Google hover cards show what a site is built with (WordPress, Shopify, Wix, Webflow, Next.js and 30+ more), its hosting and CDN (Cloudflare, Vercel, Netlify, WP Engine, Kinsta, AWS...), web server, DNS and email providers (from public DNS records via dns.google), and tracking tools (GA4, Tag Manager, Meta Pixel, CallRail...).
- **Compete** opens on a home screen: where your site ranks for every search you've made (position, change, when checked), suggested keywords, and three tools. Each tool opens by itself with "‹ Compete" to go back, and long results fold away. Suggestions and keyword ideas leave out keywords you already track or have searched, and say how many were left out.
- **Track new site** walks through adding a site one step at a time: address, what it is to you (my business, a client, a competitor), whose competitor, and which searches it should rank for (suggested from its pages). "Add a competitor" on a business uses the same steps.
- **Settings** replaces the On Google tab: Google overlay, reminders, updates ("Check again" also recounts sites due a rescan and sets the badge) and export/import.

## 2.12.0 (2026-10-26): extension 1.7: SEO God Mode on Google, detected keywords, auto-rescan, notifications, verified updates

- **On Google** view (replaces the Page button; single-page scans moved to Site → "Just this page"). Once turned on, Google results get role labels with positions, hover cards (quick 0–100 rating, keywords the page targets, why it shows for the search, gaps), a launcher that opens Compete, and automatic position recording for tracked sites. Built in a Shadow DOM with text only; nothing fetched is injected as HTML.
- **Compete detects what your site targets** from its own titles, headings and schema ("roof repair york pa") with one-click Search, Ideas and Track.
- **Track:** adding a site (or "+ Track" in Compete) scans it straight away.
- **Notifications and badge:** a daily check for a new version and for tracked sites due a rescan (3/7/14/30 days), shown as an icon badge and, if allowed, a Chrome notification.
- **Updates:** "Check again" visibly asks GitHub and shows when it last checked and the newest version; errors are shown instead of silence. The one-click updater now picks the release through the GitHub API, follows redirects only to GitHub hosts, and verifies GitHub's SHA-256 checksum before writing anything.

## 2.11.0 (2026-10-26): extension 1.6: business / client / competitor roles and competitor comparison

- Track: every site is **My business**, **Client (I manage its SEO)** or **Competitor** (linked to a business). The list is grouped by role; the role and name can be edited.
- **You vs competitors** on each business or client: latest scores side by side, a shared overall-score chart, checks where a competitor is clearly ahead (from the latest full scans) with a fix prompt, search positions for your keywords across all of them, and one button to rescan the group.
- Compete: "+ Track" on a results row adds that site as a competitor of the chosen business; "Your website" lists only your businesses and clients.
- Summary: a 100/100 site (or one with nothing failing) now says there's nothing you need to do, instead of "only small polish left"; the potential card says nothing is left to fix.

## 2.10.1 (2026-10-26): extension 1.5.1: Compete checked against real Google pages

Ran the reader on a live Google results page, a business panel and a Google Maps place page (in a normal Chrome session) and fixed what didn't match:
- Review count on the search panel read 9522 instead of 522 (Google prints "4.9522 Google reviews" with the rating glued on); it now reads the element that holds only the count.
- Category on the panel included the rating text; now just the category ("Roofing contractor").
- "Own this business?" was treated as unclaimed, but Google shows it on claimed profiles too. Only "Claim this business" now counts as unclaimed.
- The description came from the service-area field; it now reads the owner's description. Posts, booking links and social profiles are read from the panel's own fields.
- Map pack entries hidden under "more places" had names and categories run together; review counts like "3K" now read as 3000.
- Icon glyphs before addresses are stripped.
Confirmed correct on the live pages: organic results (ads skipped), People also ask, related searches, map pack ratings and counts, and every Maps field (rating, reviews, category, address, phone, website, hours, photos, posts, booking).

## 2.10.0 (2026-10-26): extension 1.5: Compete, Business Profile audit, Track with history charts, one-click updates

- **Compete view:** reads the Google results page you open (it never searches by itself): your position, the top results with directories and ads skipped, the map pack. **Compare** fetches the top pages and compares 21 on-page factors with yours, then lists where they're ahead with fixes, topic gaps, questions to answer (People also ask and their headings), a content brief, and a fix prompt. Backlinks and domain age are listed as not measured.
- **Keyword ideas:** Google autocomplete expansion (plus People also ask and related searches), grouped into questions, buyer searches, comparisons and related, with title/heading/body coverage for your page and the changes to make.
- **Business Profile audit:** from a Google Maps place page or the panel beside search results: claimed, category, rating and reviews vs the map pack, website, phone, address, hours, photos, description, posts, Q&A, name stuffing. Fields not on screen stay grey.
- **Track view:** follow any number of sites; every whole-site scan adds a score point and every analyzed search records each site's position. Charts for score and keyword history, per-site keyword lists, rescan all, export/import. `unlimitedStorage` so history keeps growing.
- **Updates:** the extension checks GitHub Releases daily and shows a banner. Unpacked installs can turn on one-click updates (`scripts/updater/install_updater.py`, a native messaging helper that installs the release into the same folder and reloads). History is kept across updates.
- Tests: the e2e test drives Compete on a locally served stand-in for a Google results page, the profile audit, Track and the update check; `tests/test_updater.py` covers the helper (protocol, version check, refusing foreign or path-escaping zips).

## 2.9.0 (2026-10-26): competitor and search-demand checks in the loop; extension 1.4 (potential score, free, built by Agency Zero)

- **`scripts/loop/compete.py`:** `find` (the service × area searches to run, plus Google autocomplete phrasing), `add` (save a competitor), `scan` (rate you and up to 5 competitors with the `rate_site.py` rubric; list checks they beat you on, topic and page gaps, customer-question gaps and schema gaps), `trends` (autocomplete phrasing, Bing search volumes and trend if connected, rising Search Console queries, and which searches no page answers).
- **The loop uses it:** `seo_loop.py scan` adds `competitor_gap` and `trend` opportunities from the last month's scan, weighted by what has worked on the site. `workflows/seo-loop.md` covers finding competitors on the first run and the monthly refresh.
- **MCP:** `seo_competitor_scan` and `seo_search_demand` (31 tools).
- **Agent guide:** pasting the repo link with "use this for my website" now walks the agent through the interview (including services, towns and competitors), a plain-English "how it works" breakdown, what to set up, install and the first rating (`AGENTS.md`, `docs/SETUP_WIZARD.md`, README, `llms.txt`).
- **Extension 1.4:** a Now → Potential score card (potential after the top 5 fixes, and after every fix) with a ghost arc on the dial; the summary and fix prompt state the potential too. "Built by theagencyzero.com" in the panel and proof report. Store name "SEO God Mode - Free Agentic SEO, AEO & GEO Audit".
- Tests: `tests/test_compete.py` (offline fixtures), MCP smoke test covers the new tools.

## 2.8.0 (2026-10-26): extension 1.3: whole-site rating identical to the skill, typed summary, fix prompts

- **Whole-site view (new default):** `extension/lib/siterate.js` ports `scripts/rate_site.py` to the browser: the same polite crawl (robots rules, sitemap seeding, up to 30 pages), sitemap and link checks, the answer check, 39 checks with rubric v2.0 weights, point gains, priority order and fix kits. `lib/pyparse.js` reads HTML the way the Python parsers do.
- **Parity test:** the e2e test runs `rate_site.py --no-psi` and the extension on the same good and bad sites and fails on any difference in scores, check ratios or top fixes. Both currently match exactly.
- **AI crawler firewall probe in the browser:** a short-lived declarativeNetRequest session rule sets each AI crawler's user-agent for one homepage request, so the extension catches CDN/WAF blocks like the skill does.
- **Typed summary:** after a scan the panel types out the verdict, weakest area, biggest wins (with page counts), one-time setup items and what already works. Click to skip; reduced motion shows it instantly.
- **Fix prompt wording:** the "Claude" tab and buttons are now "Fix prompt" / "Copy fix prompt". Prompts adapt to the failed checks and include affected pages and ready-made snippets (robots.txt groups, starter schema, title and description lists).
- Proof works per view (site or page), and the report says which. PageSpeed Insights is called for the homepage on whole-site scans (skipped for local addresses); the privacy policy and store listing say so.

## 2.7.0 (2026-10-26): extension 1.2: 78 checks, Tools tab, animated UI; marketingskills

- **78 checks** (was 33). SEO 50: crawl/index, on-page, links and images, speed, structured data. AEO 12. GEO 16. Ideas drawn from claude-seo, geo-optimizer (citability), marketingskills `ai-seo`, and Google's AI features guide.
- **Tools tab:** Google result preview with pixel-measured title width, share preview, heading outline, schema inspector (Rich Results and schema.org links), a 17-crawler access table, links, images, page facts, quick links.
- **UI:** Overview tab (biggest wins, a per-area segment map, page facts), filterable and searchable Issues, sliding tab indicator, count-up scores, dial and bar animations, staggered rows, smooth expand, toast confirmations, staged scan progress, an empty state. Reduced motion respected.
- **Exports:** scan JSON, checks CSV, issue list.
- **A live run caught false positives, now fixed:** brand-in-title ignores "Co./LLC/Inc"; knowledge-graph profiles accept maps.google/g.page/Yelp/BBB; text-to-code ratio excludes scripts; quotable paragraphs needs 3 (not 30%); the definition check reads the first paragraphs and the description; compression is UNKNOWN when the browser hides it.
- **Skill:** vendored 9 skills from coreyhaines31/marketingskills (MIT): site-architecture, programmatic-seo, link-building, directory-submissions, copywriting, copy-editing, cro, competitor-profiling, ai-seo. Ryze and geo-optimizer were re-checked with no content changes. Illyism still has no license and stays uncopied.

## 2.6.0 (2026-10-26): extension 1.1: new look, download button, skill links, Web Store kit

- New design: fog, navy and ultramarine palette (no orange). One overall dial plus SEO/AEO/GEO bars, a segmented tab control, quiet issue rows, and evidence labels in plain words (Measured, Estimate, Not measured). Light and dark modes. The proof report, rating report and README banner share the palette.
- Uses the skill: each issue links to its workflow guide, prompts include that guide and the skill command that checks the whole site, and the Claude tab lists whole-site skill commands.
- Download: `scripts/build_extension_zip.py` plus a release workflow that tests the extension, then publishes `seo-god-mode-extension.zip`. README download buttons.
- Chrome Web Store kit: `store/LISTING.md` (copy, category, permission justifications, data-use answers), `docs/PRIVACY.md`, and `store/make_images.py` for the 1280×800 screenshots and 440×280 tile. The store name drops "Claude" to avoid a trademark rejection.

## 2.5.0 (2026-10-26): Chrome extension

- `extension/`: Manifest V3 side panel with 33 SEO, AEO and GEO checks on the live page. It also fetches robots.txt (Google matching rules), the sitemap, a random URL to test for 404s, and the http:// variant.
- Fix steps per platform (WordPress, Shopify, Wix, Squarespace, Webflow, Next.js, Astro). Every issue gets a Claude prompt, plus a "fix everything" prompt with built-in rules ([CONFIRM] for unknown facts, verify live after deploy, CDN-level HTTPS).
- Before/after: mark a baseline and rescan to get score deltas and fixed/improved/regressed checks, plus a downloadable HTML proof report. History stays on the device.
- First live-site run caught a false positive: the FAQ check only searched the first 2,000 characters of text, so FAQs lower on the page looked missing. It now checks the whole page and normalizes curly quotes.
- Playwright end-to-end test loads the real extension, scans good and bad fixture sites, fixes one and verifies the proof report. Runs in CI.

## 2.5.0 (2026-10-25): self-learning SEO loop

- `scripts/loop/seo_loop.py`: `scan` (CTR gap on page 1, striking distance 8-20, searched-but-unanswered, cannibalization, declines; prints `ACTIONABLE: n`), `record` (stores each change with its 28-day before-numbers), `evaluate` (after 28 days marks win, loss or flat and updates `learnings.json` weights per change type), `status`.
- `workflows/seo-loop.md`: per-site `seo-loop.json` guardrails (allowed change types, never-change list, max 3 changes per run, cooldown, auto-deploy commands) and a weekly low-usage run that stops early when nothing is actionable.
- Handles Git Bash path mangling (`C:/Program Files/Git/path`) in page arguments.
- First live use: a local service business, with 8 changes recorded and evaluation due in 28 days.

## 2.4.0 (2026-10-25): Claude GEO SEO, claude-ads companion, Apple Maps

| Added | Why / notes |
|---|---|
| Vendored 6 skills and 3 scripts from **geo-seo-claude** (MIT) | Passage citability scoring, off-site brand presence, per-AI-platform tips, and agency prospect/proposal/compare. The overlapping audit, schema, crawler, llms.txt and report parts were not copied (primary skills already exist). ATTRIBUTION.md flags its unverified market stats and placeholder brand checks. |
| **claude-ads** as a companion plugin (`docs/ADS.md`) | 12 ad platforms, approval-gated changes. Installed alongside rather than copied (~430 files), with SEO↔ads overlap guidance. |
| **Apple Maps**: `scripts/integrations/apple_maps.py`, MCP `apple_maps_check`, `connect.py apple`, `workflows/apple-business-connect.md` | Official Apple Maps Server API presence check (signed ES256 token, scope `server_api`, offline-tested). Editing stays in Apple Business Connect (browser-assisted). The Apple Business API is partner-only. |
| MCP `geo_citability` | Wraps the vendored scorer; results are INFERRED. |

## 2.3.0 (2026-10-23): lessons from a live local-business engagement

From a real engagement with a local service-area business (permanent lighting installer, York, PA):

| Problem hit | Fix |
|---|---|
| MCP server failed with "Connection closed" because the `mcp` package wasn't installed | `scripts/setup/connect.py status` detects it; `connect.py deps` installs it |
| Owner downloaded the service-account key and couldn't find "the email" to add in Search Console | `connect.py gsc --find` moves the key out of Downloads, saves the setting, and prints the exact email and clicks |
| Bing key, GSC key and PageSpeed key each needed manual env-var setup | `connect.py bing --key` (validated against Bing first) and `connect.py pagespeed --key` save them per user |
| Owner-facing setup steps were scattered | `docs/CONNECT.md`: word-for-word steps for agents to relay |
| A new agent had no single "what do I do" file | `START_HERE.md`: setup check, owner communication, proven order of work, false positives, environment gotchas |
| Titles flagged at 100+ characters on pages with an inline SVG map | `PageParser` ignores `<title>` inside `<svg>` and keeps only the first document title |
| "About and Contact pages" failed when contact lived at `/quote` | Also accepts ContactPage/AboutPage schema |

## 2.2.0 (2026-10-23): smarter rater, visual report, self-improvement loop

Findings from a self-audit of theagencyzero.com, python.org, and example.com, and what changed:

| Miss found in self-audit | Fix |
|---|---|
| Performance was blank whenever PageSpeed's free quota ran out | Estimated performance proxy (render-blocking scripts, stylesheets, HTML weight, image sizing, modern formats), labeled INFERRED, used only when PageSpeed is unavailable |
| Didn't notice http:// serving the site without redirecting (duplicate host) | New check: http and www/non-www variants must redirect to one canonical https host |
| Soft 404s went undetected | New check: a random URL must return 404/410 |
| No canonical-tag check in the rating | New check |
| Social check ignored og:description; tips had no copy-paste help | Social cards check covers og:title, og:description, and og:image, plus a filled-in tag kit |
| Contact details not checked for GEO | New check: tel:/mailto: link or schema telephone/email |
| Heading check missed pages starting at H3 | Now flags "start→H3" |
| Tips were generic | Fix kits: current titles and descriptions with lengths, starter Organization JSON-LD, sameAs block, robots groups, sitemap command (all facts as [CONFIRM]) |
| Plain-text report only; leaked temp file paths in chat | Visual `report.html` (score rings, category bars, ranked fix cards, page-by-page table, collapsible checks); the skill no longer prints temp paths |
| No regression protection | Offline fixture tests (good vs bad site), `scripts/dev/benchmark.py`, and a CONTRIBUTING self-improvement loop |

Also: the MCP server folder moved from `mcp/` to `mcp-server/`, so it no longer shadows the `mcp` Python package during test discovery. If you registered the server by path, update it.

Rubric version 2.0. Scores aren't comparable with 1.x: new checks were added, and GEO weights were rebalanced (Bing access 10→5, new contact-details check worth 5).
