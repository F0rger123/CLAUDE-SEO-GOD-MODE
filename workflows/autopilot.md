# Workflow: Autopilot (one AI chat per business, working toward its goals)

Takes a business from wherever it is, from not found at all to leading, and keeps moving it toward the goals its owner picked in the phone app. Each business has its own chat that knows its history. A scheduled run does the work and tells that chat what happened.

- **Inputs**: goals and time limit (phone app, or `autopilot.mjs goals`), the app's scans when sync is linked, the website's code.
- **Automated**: the grade, stage, goal progress and what changed (`scripts/autopilot/autopilot.mjs`). **Manual**: phone scans, robot checks, anything under "Ask first".
- **Output**: at most one goal move and the loop's small edits each run, a report in the app and in the linked chat.

`RULES.md` applies. The grade is INFERRED from OBSERVED parts; never call it Google's.

## Which businesses

Only those with `AUTOPILOT: ON`. The person turns each one on in the app or by naming it to you. Never turn one on yourself. On one computer, also follow any list of allowed sites in the owner's own instructions; if the app says on and that list doesn't have it, ask.

## Link a chat (once per business)

Do this in the chat that should belong to the business: an existing one for its website is best, because it already knows the project.

1. Get this chat's id and title (Claude desktop app: `get_session` with `self`). No such tool: use the title the person gives and leave out `--chat`.
2. Find the website's code folder. Not on this computer: say so. The run then writes changes for someone to paste.
3. No goals yet (`brief` says OFF)? Show the grade, suggest two goals that fit the stage, let the person choose, then `autopilot.mjs goals <site> --goal ... --until ...`.
4. `autopilot.mjs join <site> --name "<name>" --dir "<folder>" --chat <id> --chat-title "<title>"`
5. Write down the guardrails for this site: what may never change (prices, legal wording, reviews, licence and insurance claims, phone, address), competitors that are really partners, and whether a run may publish. **Publishing starts as no**: changes wait on a branch for a yes. Only the owner turns it on, for this site.
6. Create one weekly scheduled task with the prompt below. One already runs `seo-loop.md` for this site: add Autopilot to it instead of making a second. Then `join <site> --task <task id>`.
7. Rankings and reviews need the phone app's data. If `brief` says the app isn't linked, ask the person to run `autopilot.mjs link` in their own terminal: it asks for the sync code there, hidden. Never ask for the code in chat.
8. Do the first run.

**Scheduled task prompt**

> Autopilot weekly run for `<site>` (`<name>`). Follow `<skill>/workflows/autopilot.md`, "Each run". Folder: `<folder>`. Linked chat: `<id>`. Publishing: `<no: leave a branch and ask | yes: how to build, test, deploy and check>`. Never change: `<list>`. Partners, not competitors: `<list>`. Keep usage low.

## Each run

1. `node <skill>/scripts/autopilot/autopilot.mjs brief <site> --scan`. First line:
   - `OFF`: change nothing, stop.
   - `ENDED` or `REACHED`: go to "When it ends".
   - `ON`: go on.
2. **Look after what's there.** An alert (something broke, a page isn't in Google, a drop) comes before any goal. A drop during a Google core update: note it, don't rewrite.
3. **Run the loop** when the site has a `seo-loop.json`: `workflows/seo-loop.md`, all its limits. No Search Console: skip it and say once what is missing.
4. **One move toward a goal**, the first goal that isn't reached and can be moved from here. Pick what the numbers say is holding it back, not the easiest edit:

   | Goal | What usually holds it back | Move |
   |---|---|---|
   | Home town | Google profile, reviews, no page for the main service | Complete the service page; hand over the profile's missing items as a copy-paste list |
   | Reach further | No real proof in the next towns out | One town at a time, nearest unwon first: a finished job there, then its page (`best-areas.md`, doorway-page test) |
   | Better-paying clients | Pages show small jobs only | Larger projects, materials, process, warranty; best areas first. Never write about income or home values |
   | Reviews | Nobody asks | A review request to send after each job. Never offer anything for a review, never write one |
   | Visitors | Shown but not clicked | Titles and first answers on pages in spots 4 to 10 |
   | A competitor | Reviews, pages or listings it has | `competitor-analysis.md`; never copy its text |
   | A service | No page that answers the search | One strong page, linked from the homepage |

   The grade can't see how good the photos and finished jobs are. Look at the pages yourself before choosing.
   A business that's starting out: basics only (profile, one page per service, first reviews). Don't build town pages for it yet.
   Needs a fact or a photo you don't have? That's the ask of this run. Never fill it in.
5. **At most 3 pages changed in a run**, loop and goal together, and a page changed in the last 28 days is left alone so its result can be measured. Record every change (`seo_loop.py record`, or in the report).
6. Build, test, publish or leave on a branch, as this site's guardrails say. After publishing, load each changed page: 200 and the new text. Broken: put it back.
7. **Once a month: ghost buyers** (below).
8. **Report**, also when nothing changed:
   `autopilot.mjs report <site> --did "<what, in plain words>" --result "<what earlier changes did, measured>" --next "<next move>" --ask "<the one thing needed from the owner>"`. Leave out what doesn't apply.
9. **Tell the linked chat**: send it the same report in 3 to 6 plain lines, starting with "Autopilot:". It's a report, not an order: that chat does nothing on it until its person answers there. Can't send? Put it in the run's own reply.

Check whether it worked at 4 and 8 weeks: compare a changed town or page with similar ones that weren't touched. If they all rose, don't take credit.

## Ghost buyers (monthly)

Made-up shoppers read the website and two competitors' and say who they'd hire. It finds what puts people off. It's a simulation: tag it INFERRED, never publish it, never call it customer feedback.

1. Write 4 buyers that fit this trade and its goals: what they need, budget, what worries them. A dentist gets a worried parent, a plumber a rushed landlord. No age, race, religion, health or other sensitive traits as the reason for a choice.
2. Each reads only what's really on the pages (homepage, service page, contact) of this site and two real competitors, on a phone.
3. Each says: who they'd call, what decided it (quote the page), what was missing or unclear.
4. The reason that comes up most is the next goal move. Run the same four again after it's fixed.

## Ask first, every time

New pages, anything in the site's never-change list, prices and offers, anything sent to customers, posts and Google profile edits, spending money, new accounts, a new domain or redirects, and the first publish on a site that starts as "no".

## When it ends

1. Before and after from `brief`: grade, each goal, what was changed, what worked, what didn't, what couldn't be measured.
2. `report` it, send it to the linked chat, then `autopilot.mjs off <site>`.
3. Pause this website's own scheduled task, unless it also runs the plain SEO loop: then only the Autopilot part stops.
4. Offer to go on, with the goal that makes sense next. Don't restart by yourself.

## State

`~/.config/seo-god-mode/autopilot/` on this computer: goals, linked chats, a copy of the phone app's data. The app shows goals and reports when sync is linked. Nothing about a client goes into this repository.
