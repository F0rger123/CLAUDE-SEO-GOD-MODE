# What Google changed, and what changed here

Newest first. Added by `workflows/google-updates.md` from Google's own pages. Descriptions are in our words; open the link before quoting.

| Google, date | What it says | What changed in this skill |
|---|---|---|
| [January 2027 core update](https://status.search.google.com/incidents/fU879N8NogSGvAqh2dqp), announced 2026-12-16 | Coming in January 2027. Looks at how content is judged, including freshness, for longer and more complex questions. | Watcher, SEO loop and apps read the dates and warn against judging changes during it. |
| [Troubleshoot crawling errors](https://developers.google.com/search/docs/crawling-indexing/troubleshoot-crawling-errors), 2026-12-07 | Redirect only to a real replacement; otherwise 404/410 is right. | Advice for removed pages no longer says "301 any error". |
| [robots.txt specification](https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec#http-status-codes), 2026-12-04 | 429 is handled like a server error, not like other 4xx. | A robots.txt answering 429 counts as blocked. |
| [AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), 2026-12-02 | No special format, schema or chunking for AI features; unique, first-hand content matters. | Answer-format checks went from half of the AEO score to a quarter (rubric 2.2). |
| [Core updates](https://developers.google.com/search/docs/ranking/core-updates), 2026-12-01 | Wait a full week after an update ends, then compare with a week before it began. | Loop results overlapping a core update are not counted. |
| [Generative AI insights](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights), 2026-12-01 | Clicks and CTR in the generative AI report; AI query groups in Insights. | First step of the AI visibility check. |
| [SEO starter guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide), 2026-12-01 | No ideal page length; heading order doesn't matter for Search. | Word count and heading order are no longer scored. |
| [Google-Extended](https://developers.google.com/crawling/docs/google-extended), 2026-11-24 | Also controls grounding in the Gemini app. | Stated next to the training-bot choice. |
| [Generative AI controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls), 2026-11-24 | A Search Console setting can take a site out of AI Overviews and AI Mode. | Listed under what a rating can't see. |
| [Spam policies](https://developers.google.com/search/docs/essentials/spam-policies), 2026-11-23 | Cover AI features, back-button hijacking and paid links. Automated searches, rank checks included, need permission. | Back-button check, sponsored links rule, and a notice where the app searches Google by itself. |
| [Search Analytics API](https://developers.google.com/search/blog/2026/11/search-analytics-api-update), 2026-11-16 | `webMultimodal` type and branded classification. | Supported in `gsc.py`. |
| [Review snippets](https://developers.google.com/search/docs/appearance/structured-data/review-snippet), 2026-09-08 | No fake or secretly paid reviews; embedded widgets of your own reviews don't qualify. | Added to the schema rules. |
| [FAQ results](https://developers.google.com/search/updates), 2026-05-07 | FAQ rich results ended for every site. | FAQ markup is optional and earns no points by itself. |
