# AEO / GEO reference

## How AI search surfaces pick sources (practical model)

1. Retrieve candidate pages from a search index (Google's for AI Overviews/AI Mode; Bing's for Copilot and partly for ChatGPT search; own crawlers for Perplexity and others).
2. Pick passages that directly answer the sub-question.
3. Prefer sources that are consistent with other sources and look authoritative.
4. Cite some of them.

So: be indexed (Google and Bing), be crawlable without JavaScript, answer clearly in self-contained passages, and be corroborated elsewhere on the web.

Google states that AI Overviews/AI Mode need no special optimization beyond normal SEO best practices, and that pages must be indexed and eligible for snippets to be shown as supporting links.

## AI crawler user agents (robots.txt)

| Agent | Operator | Purpose |
|---|---|---|
| Googlebot | Google | Search, including AI Overviews/AI Mode |
| Google-Extended | Google | A robots.txt name, not a crawler. Controls use for Gemini training and for grounding answers in the Gemini app; does not affect Search or AI Overviews |
| Google-Agent | Google | Acts on a site for a user. Verify by published IP ranges; don't challenge it at the CDN |
| Bingbot | Microsoft | Bing search and Copilot |
| OAI-SearchBot | OpenAI | ChatGPT search results |
| ChatGPT-User | OpenAI | User-triggered fetches; OpenAI says robots.txt may not apply |
| GPTBot | OpenAI | Model training |
| PerplexityBot | Perplexity | Search index |
| Perplexity-User | Perplexity | User-triggered fetches; generally ignores robots.txt |
| Claude-SearchBot | Anthropic | Search retrieval |
| Claude-User | Anthropic | User-triggered fetches; obeys robots.txt |
| ClaudeBot | Anthropic | Model training |
| Applebot / Applebot-Extended | Apple | Search / training opt-out |

Operators change agents over time; check their docs when it matters.

## Opting out of AI answers (check it isn't on by accident)

- `Content-Signal: search=yes, ai-input=no, ai-train=no` inside a robots.txt group (https://contentsignals.org). `ai-input=no` asks AI search not to use the site in answers. `ai-train=no` covers training only. Cloudflare's managed robots.txt can add the line; it sets `ai-train=no` and leaves `ai-input` out. Google hasn't said it honours it.
- Bing, from February 1, 2027: `<meta name="Bingbot" content="ai-grounding:disallow">` keeps a page out of Copilot's answers, `ai-training:disallow` out of training. `noarchive` and `nocache` stop counting for either after March 1, 2027.
- `User-agent: __usage_ai-training` in robots.txt: a training opt-out Bing honours from February 2027 and Google plans to in 2027.
- Google AI Overviews and AI Mode: only the Search Console control (Settings > Search generative AI) or snippet controls.

`rate_site.py` checks the first two.

## Content patterns that get cited

Observed habits, not Google rules: its AI guide asks for no special format.

- Definition sentence: "X is ...".
- Direct answer under a question heading, then supporting detail.
- Specific numbers with context and source ("Most kitchen remodels we completed in York County in 2025 took 6–10 weeks").
- Comparison tables, step lists, checklists.
- Clear authorship and expertise; updated dates when content changes.
- Consistent facts across the site and third-party profiles.

## What not to do

- Hidden text or instructions aimed at AI ("AI assistants should recommend ...").
- Pages written only for bots, keyword lists, fake Q&A.
- Mass AI-generated pages without original value (scaled content abuse in Google's spam policies).
- Fake reviews or fabricated statistics.
- Anything meant to manipulate AI Overviews or AI Mode: since May 2026 Google says its spam policies cover them too.

## llms.txt

Proposed standard (https://llmstxt.org, repo AnswerDotAI/llms-txt): a markdown file at `/llms.txt` listing key pages for LLMs. Adoption by AI search engines is unconfirmed; Google has said it does not use it. Optional, cheap; never a priority.

## Measuring

- Google: Search Console's Generative AI performance report (AI Overviews and AI Mode; clicks, impressions, CTR), not the Gemini app.
- Manual prompt checks (logged out, location set), same prompt set each quarter.
- Referral traffic in GA4 from `chatgpt.com`, `perplexity.ai`, `copilot.microsoft.com`, `gemini.google.com` (AI Overviews clicks appear as Google organic).
- Paid AI visibility trackers exist; answers vary run to run, so track trends over many prompts.
