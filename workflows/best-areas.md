# Workflow: best areas to win, and the two prompts

Use for "where should I try to rank", "I want bigger jobs", "nicer neighborhoods", "higher-income areas", "why don't I show up in <town>", or whenever a local business gets an audit. Every audit of a local business ends with both prompts from step 4.

## 1. Which customers

One question, only if it isn't clear: what kind of job do they want more of? Map it to a goal: expensive homes (`value`, the default for remodeling, lighting, landscaping, pools), higher incomes (`income`), most homeowners (`owners`, for repair and maintenance), older homes (`older`, for roofing, windows, rewiring), newer homes (`newer`).

## 2. Find the areas

```bash
python scripts/areas/best_areas.py "York, PA" --goal value --miles 25 --json best-areas.json
```

MCP: `seo_best_areas`. United States only. Figures are census estimates (OBSERVED); the fit score is INFERRED and says so. Ask how far they really travel and set `--miles` to that.

## 3. Where do they rank there now

- Phone app: site, Areas, "Check where I rank". It searches Google in each of those towns and adds them to the map.
- Without it: search "<service> <town>" for the top towns, count businesses only (not directories, forums or stores), and write `ranks.csv` with `town,rank,above`. Leave the rank empty when they weren't on page one. A town you couldn't read is left out: unknown is not a miss.

Read each town by case. Website ranks, listing doesn't: work on the Google profile and reviews from that town. Listing ranks, website doesn't: the website needs something real about the town. Neither: start with one real job there. First place: protect it.

## 4. Write both prompts

```bash
python scripts/areas/growth_prompts.py --name "<business>" --site <url> --home "York, PA" --service "<service>" \
    --rating <rating.json> --areas best-areas.json --ranks ranks.csv --out <folder>
```

MCP: `seo_growth_prompts`. Gives `website-prompt.md` (the website in general, useful even at a 99 score) and `area-prompt.md` (town by town). Do the website first: it helps in every town at once. If you have the site's code open, follow the prompts yourself instead of handing them over, with the same approval steps.

## Rules

- A town page needs a real job, photo or customer there. The same page with another town name is a doorway page.
- The figures choose where to work. They never appear on the site, and nothing on the site says who the business does or doesn't want as a customer. For housing, credit or jobs ads in the United States, ZIP code targeting is restricted: don't use this list for those.
- Google ranks the map mostly by distance. Say which towns are too far for the map box and aim for the ordinary results there.
- No ranking promises. Check again after 4 to 6 weeks and compare.
