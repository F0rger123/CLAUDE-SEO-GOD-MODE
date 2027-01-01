# Workflow: AEO / GEO (AI search visibility)

Answer Engine Optimization and Generative Engine Optimization: making the business easy for AI systems (Google AI Overviews and AI Mode, ChatGPT search, Perplexity, Microsoft Copilot, Gemini, Claude) to understand, trust, and cite. Reference: `references/aeo-geo-reference.md`.

**For Google AI Overviews / AI Mode, start with `skills/ai-search-answer-workflow`** (grounded in Google's own guide: core ranking, indexed + snippet-eligible, no special schema or AI files). This workflow covers the wider entity, citability, and multi-engine picture. Deep audit: `skills/vendor/claude-seo/seo-geo`. Score: `skills/vendor/geo-optimizer`. All findings tagged per `RULES.md`.

Principle: the same things that help people help AI systems. Clear facts, consistent identity, real expertise, well-structured answers. **No hidden text, no AI-targeted keyword lists, no "prompt injection" content for bots.** Humans first.

## Audit

### 1. Access

```bash
python scripts/crawling/robots_check.py <url> --test / /services/
```

The script reports GPTBot, OAI-SearchBot, ChatGPT-User, PerplexityBot, ClaudeBot, Claude-SearchBot, Google-Extended, Applebot. Decide with the client:
- **Search/retrieval bots** (OAI-SearchBot, PerplexityBot, Claude-SearchBot): allow if the client wants to be cited in AI answers.
- **Training bots** (GPTBot, ClaudeBot): business choice; blocking does not remove the site from Google Search or AI Overviews.
- **Opt-outs switched on by accident**: `ai-input=no` in a robots.txt Content-Signal line, and Bing's `ai-grounding:disallow` meta tag, ask AI search not to use the pages. `rate_site.py` reports both (details: `references/aeo-geo-reference.md`).
- **Google-Extended** (a robots.txt name, not a crawler): blocking it doesn't affect Google Search or AI Overviews, but it also stops the Gemini app from using the site to ground its answers. Google plans to honour `User-agent: __usage_ai-training` in 2027; don't rely on it yet.
- **Search Console > Settings > Search generative AI**: must include the site (it does by default, and a child property inherits its parent's choice). If it is switched off, the site gets no links in AI Overviews or AI Mode. It isn't a ranking signal.
- **Google-Agent** acts on a site for a user. Verify it by Google's published IP ranges and don't challenge it at the CDN.
- Check WAF/CDN bot settings (Cloudflare "Block AI bots" etc.) as well as robots.txt.
- Content in raw HTML (see `technical-seo.md` § Rendering): most AI crawlers do not execute JavaScript.

### 2. Entity clarity

Can a stranger, from the homepage and about page alone, answer: who is this business, what exactly does it do, where, for whom, since when, and why trust it?

- Business name used consistently everywhere (site, GBP, socials, directories).
- One-sentence definition near the top of the homepage: `<Name> is a <type> in <City, ST> that <does what> for <whom>.`
- About page: founding year, owner/team, licenses, certifications, memberships, awards (only real ones).
- Organization/LocalBusiness schema with `sameAs` to real profiles (`schema.md`).
- Same facts (phone, address, hours, service area, years) everywhere. Inconsistent facts reduce confidence and get cited wrongly.

### 3. Answer-ready content

These are habits that help readers. Google says its AI features need no special format, no chunking and no page per phrasing; what counts is unique, first-hand content.

On money pages and FAQs:
- Each question as a heading, answered directly in the first 1–3 sentences, then detail.
- Service definitions: what it is, what's included, typical timeline, cost factors (ranges only if the client provides them).
- Specifics beat adjectives: numbers, materials, process steps, local conditions.
- Lists and tables for steps, options, comparisons.
- Author/reviewer and date on informational content; real credentials.

### 4. Citability and authority

- Original material others cite: project data, local cost guides with real numbers, photos, checklists.
- Mentions on trusted third-party sites: local news, associations, supplier pages, review platforms. AI systems lean on these.
- Reviews on major platforms with descriptive text.
- Bing indexing (Copilot and others use the Bing index): `bing-webmaster.md`.

### 5. Visibility check

- Google first: Search Console's **Generative AI performance report** (clicks, impressions and CTR in AI Overviews and AI Mode, by page, country and device), then the AI query groups in Insights if the property has them. It leaves out the Gemini app and never gives the questions. The extension and phone app show it under Search Console. From the command line: `gsc.py performance --scope generativeAi --dimensions page`.
- ChatGPT, Perplexity and Copilot, manually: ask 5–10 real customer questions in ChatGPT, Perplexity, Google AI Mode/Overviews, Copilot (logged out where possible, location set). Record whether the client is mentioned or cited, who is cited instead, and which sources appear. Save to `<client>/data/ai-visibility-<date>.md`.
- Paid trackers exist (see `references/tools.md`); results vary by run, so compare trends, not single answers.
- Checkpoint: `--source ai_manual --metric prompts_mentioned --value "3/10"`.

## Actions (typical)

1. Add/repair the one-sentence entity definition and About facts.
2. Organization + LocalBusiness + Service schema matching visible content (not required for Google's AI features).
3. Rewrite key FAQ answers to be direct and factual.
4. Fix inconsistent NAP/facts across profiles.
5. Earn 2–3 credible third-party mentions per quarter.
6. Unblock retrieval bots if blocked unintentionally.

`llms.txt` (`references/aeo-geo-reference.md`): optional, low effort, unproven benefit; Google states it does not use it. Do not prioritize over the items above.

Log issues (`--area aeo`) and recommendations.
