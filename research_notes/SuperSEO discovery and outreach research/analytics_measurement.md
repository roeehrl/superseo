# Analytics, attribution and rank measurement for discovery work (state as of late 2026)

Research date: 2026-12-25. Every finding carries its source and the source's date where the page shows one ("undated" = live documentation page with no visible date, fetched 2026-12-25). "Third-party" marks practitioner or vendor-blog claims that are not the product owner's own documentation. "Via search snippet" marks a primary page whose content was read through a search result summary and not fetched in full. Legal questions were out of scope and are not covered.

## 1. Google Search Console API: search analytics, limits, delay, URL Inspection, sitemaps, bulk export, and AI Overviews / AI Mode in 2026

### Takeaway
The Search Console API is free and returns clicks, impressions, CTR and average position for the owner's own property, capped at 25,000 rows per request and 50,000 rows per day per search type, with final data after 2–3 days and partial hourly data for the last 10 days. In 2026 Google added first-party generative-AI reporting (impressions from June, clicks and CTR from 1 December) and an API `scope: generativeAi` parameter, but AI Overviews and AI Mode are reported together, position is not returned for them, and individual queries are not exposed.

### Cited Findings
**Search analytics query (searchanalytics.query)**
- Request takes `startDate`/`endDate` (Pacific Time), `dimensions[]` (any of `date`, `hour`, `query`, `page`, `country`, `device`, `searchAppearance`), `type` (`web` default, `discover`, `googleNews`, `news`, `image`, `video`, `webMultimodal`), `dimensionFilterGroups` (operators `equals`, `contains`, `notEquals`, `notContains`, `includingRegex`, `excludingRegex`), `aggregationType` (`auto`, `byPage`, `byProperty`, `byNewsShowcasePanel`), `rowLimit` (default 1,000, range 1–25,000), `startRow`, and `dataState` (`final` default, `all` includes fresh data, `hourly_all` for the `hour` dimension). — [Search Console API reference: searchanalytics.query](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) (undated)
- Response rows carry `keys[]`, `clicks`, `impressions`, `ctr` (0–1) and `position` (average position); `metadata.first_incomplete_date` / `first_incomplete_hour` mark where data is still being processed. Rows are sorted by clicks descending; the API "doesn't guarantee all rows and returns top rows instead". — [Search Console API reference: searchanalytics.query](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) (undated)
- New in 2026: a `scope` parameter with values `overall` (default) and `generativeAi`. `generativeAi` works with `type` `web`, `webMultimodal` and `discover`, with data available from 18 May 2026. `position` is not returned for `discover`, `googleNews` or `scope: generativeAi`. The `overall` scope includes results from generative AI features. — [Search Console API reference: searchanalytics.query](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) (undated)
- New in 2026: a `brandedClassification` filter dimension (`BRANDED` / `NON_BRANDED`, `equals` only, cannot be combined with a `query` filter), with data from 21 February 2026 for top-level properties with sufficient volume. — [Search Console API reference: searchanalytics.query](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) (undated)
- `webMultimodal` covers Google Lens, Circle to Search and image uploads. — [Search Console API reference: searchanalytics.query](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) (undated)

**Row limits and delay**
- The method "exposes a maximum of 50K rows of data per day per search type (web, image, and so on--sorted by clicks)"; 25,000 is the "current max response size", paged with `startRow`. — [Getting all your data](https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data) (undated)
- Data is "typically available after 2-3 days"; Google suggests querying the last 10 days grouped by date to find the newest available day. Grouping by page and/or query may drop some data; queries without those dimensions give accurate totals. — [Getting all your data](https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data) (undated)
- Hourly data: the API added an `HOUR` dimension and `HOURLY_ALL` data state covering up to 10 days back; hourly data may be partial. — [Search Central blog, 9 April 2025](https://developers.google.com/search/blog/2025/04/san-hourly-data)

**Quotas**
- Search Analytics: 1,200 queries per minute (QPM) per site, 1,200 QPM per user, 40,000 QPM and 30,000,000 queries per day (QPD) per project. A separate "load quota" (10-minute and 1-day chunks, no numbers published) applies to expensive queries; if exceeded, wait 15 minutes. — [Search Console API usage limits](https://developers.google.com/webmaster-tools/limits) (undated)
- URL Inspection: 2,000 QPD and 600 QPM per site; 10,000,000 QPD and 15,000 QPM per project. — [Search Console API usage limits](https://developers.google.com/webmaster-tools/limits) (undated)
- All other resources (includes sitemaps and sites): 20 queries per second and 200 QPM per user; 100,000,000 QPD per project. — [Search Console API usage limits](https://developers.google.com/webmaster-tools/limits) (undated)

**URL Inspection method**
- `POST https://searchconsole.googleapis.com/v1/urlInspection/index:inspect` with `inspectionUrl`, `siteUrl` (`sc-domain:example.com` for Domain properties) and optional `languageCode`. "Presently only the status of the version in the Google index is available"; a live URL test is not possible through the API. Scopes: `webmasters` or `webmasters.readonly`. — [URL Inspection API: index.inspect](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect) (undated)

**Sitemaps methods**
- Methods: `list`, `get`, `submit`, `delete`. Resource fields: `path`, `lastSubmitted`, `isPending`, `isSitemapsIndex`, `type`, `lastDownloaded`, `warnings`, `errors`, and `contents[]` with `type` and `submitted`; the `indexed` count is "Deprecated; do not use." — [Search Console API: sitemaps](https://developers.google.com/webmaster-tools/v1/sitemaps) (undated)

**Bulk data export (BigQuery)**
- A "daily export of your Search Console performance data to BigQuery"; it includes all performance data available for the property with the exception of anonymized queries. — [Search Console Help: About bulk data export](https://support.google.com/webmasters/answer/12918484) (undated)
- Tables: `searchdata_site_impression` (by property), `searchdata_url_impression` (by URL, with boolean `is_[search_appearance_type]` fields) and `ExportLog`. Fields include `data_date`, `query`, `is_anonymized_query`, `country`, `search_type` (`web`, `image`, `video`, `news`, `discover`, `googleNews`), `device`, `impressions`, `clicks`, `sum_top_position` / `sum_position`. Exports run once per day; missed days are retried for about a week; corrections rewrite a whole day and increment `epoch_version`. The table reference lists no generative-AI-specific field. — [Search Console Help: bulk export table guidelines and reference](https://support.google.com/webmasters/answer/12917991) (undated)

**AI Overviews and AI Mode in Search Console data (2026)**
- 3 June 2026: Google launched "Search Generative AI performance reports" showing impressions for URLs appearing in AI Overviews, AI Mode and generative AI features in Discover, by page, country, device (Search only) and date (hourly to monthly). Reached all sites worldwide on 31 August 2026. The same data is also included in the overall performance report. — [Search Central blog, 3 June 2026](https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports)
- 1 December 2026: the generative AI reports for Search results (AI Overviews and AI Mode together) and Discover added total clicks and average CTR alongside impressions. — [Search Central blog, 1 December 2026](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights)
- Same post: Search Console Insights gained a "Generative AI features" card that groups semantically similar queries into query groups (top, trending up, trending down) with impressions and "impression share" (share of generative AI responses for the group that linked to the property), shown as five 20-point ranges and only for groups with more than 100 impressions. Individual queries are not shown: "Because so many of these queries are one-of-a-kind, we can't expose individual queries." Rolling out gradually to a subset of properties first. — [Search Central blog, 1 December 2026](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights)
- Same post: verified Instagram, TikTok, X and YouTube "platform properties" get generative AI reports; "property groups" automatically combine at least two related verified properties (at least one platform property) into a cross-property overview. — [Search Central blog, 1 December 2026](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights)
- Neither 2026 blog post states whether query groups, impression share or the AI click data are available through the API or bulk export, and neither offers a way to separate AI Overviews from AI Mode. — [Search Central blog, 3 June 2026](https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports); [Search Central blog, 1 December 2026](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights)
- Third-party: before December 2026, AI Overview and AI Mode clicks were counted in the standard Performance report under "Web" with no search-appearance type separating them. — [Search Engine Journal, 1 December 2026](https://www.searchenginejournal.com/google-search-console-ai-overviews-ai-mode-clicks/599500/)
- Third-party: early observers called the new AI click and CTR numbers inconsistent ("all over the place"); a `googsrc=ai-uk` URL parameter is appended to links clicked from generative AI features for UK users only. — [Search Engine Roundtable, 1 December 2026](https://seroundtable.com/google-search-console-generative-ai-data-42650.html)
- Google Analytics added (10 December 2026) a "Generative AI pages" report showing Search impressions, clicks and CTR for AI Overviews and AI Mode. — [Google Analytics Help: What's new](https://support.google.com/analytics/answer/9164320) (entry dated 10 December 2026)

### Inferences
- A platform should pull one day at a time per search type (web, image, video, discover, news) with paging, store the results itself, and re-pull the trailing ~3 days because `all` data changes until it becomes `final`.
- "Rank" from Search Console is an impression-weighted average position for the owner's own pages only; it says nothing about competitors and nothing about queries with zero impressions, which is where third-party rank tracking fills in.
- For AI surfaces, the first-party signal available by API is page-level impressions (and probably clicks) under `scope: generativeAi`, from 18 May 2026 onward, with no position and no query text; topic-level "query groups" and impression share appear to be interface-only for now.
- The 2,000 inspections per site per day make URL Inspection suitable for checking whether newly published or changed pages are indexed (a leading indicator), not for auditing a large site daily.

### Gaps
- The retention window of the Performance data (commonly cited as 16 months) was not stated on any page fetched.
- Whether `scope: generativeAi` returns clicks and CTR (added to the interface on 1 December 2026) is not confirmed in the API reference text read; the reference only says position is omitted.
- Whether the BigQuery bulk export carries generative-AI rows or fields: the table reference lists none, but no page states it explicitly either way.
- The `UrlInspectionResult` schema (coverage state, last crawl time, canonical, rich-result status) was not on the page fetched.

## 2. Google Analytics 4: Data API, Admin API, quotas, AI assistant referrals, and what works at once for a single developer

### Takeaway
The GA4 Data API is free with token-based quotas that are far above what a single small property needs (200,000 core tokens per property per day), and a developer can query their own property immediately with user credentials or a service account, with no Google review while the OAuth app is in Testing status or personal use. Since 13 May 2026 GA4 classifies referrals from recognised AI chat tools into a default "AI Assistant" channel (medium `ai-assistant`), while Google's own AI Overviews and AI Mode stay inside Organic Search.

### Cited Findings
**Data API quotas and request limits**
- Standard properties: 200,000 core tokens per property per day; 40,000 per property per hour; 14,000 per project per property per hour; 10 concurrent requests per property; 10 server errors per project per property per hour; 120 potentially thresholded requests per property per hour. Realtime and funnel requests have separate quotas with the same values. Analytics 360 gets 10x tokens and 50 concurrent requests. Daily quotas refresh at midnight Pacific. — [GA4 Data API quotas](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas) (undated)
- `runReport` returns at most 250,000 rows per request (default 10,000), paged by `offset`; `returnPropertyQuota: true` returns the remaining quota with each response; `keepEmptyRows` defaults to false. — [Data API: properties.runReport](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport) (undated)

**Data freshness**
- Standard properties: realtime within a few minutes, intraday data in 2–6 hours, daily data in about 12 hours (longer for very large properties). Processing can take 24–48 hours during which report data may change; attribution credit for key events can change for up to 12 days; some data can arrive up to 7 days late. — [Analytics Help: Data freshness](https://support.google.com/analytics/answer/11198161) (undated)

**AI assistant referrals**
- 13 May 2026: "Google Analytics now provides a dedicated way to measure and analyze traffic originating from popular AI assistants" (new AI Assistant channel). — [Analytics Help: What's new](https://support.google.com/analytics/answer/9164320) (entry dated 13 May 2026)
- The channel is assigned when medium exactly matches `ai-assistant`; GA sets medium `ai-assistant` and campaign `(ai-assistant)` when the referrer matches a list of AI assistants. Examples named: ChatGPT, Gemini, Deepseek, Copilot, Grok. Google's AI Overviews and AI Mode are excluded and counted under Organic Search. — [Analytics Help: Default channel group / traffic-source dimensions](https://support.google.com/analytics/answer/9756891?hl=en) (undated)
- Third-party: the native channel "only counts forward from the rollout date"; earlier visits "sat in Referral, or in Direct when the referrer was missing". "The biggest blind spot is AI traffic with no referrer at all, which lands in Direct", so relying on the channel alone undercounts; the recognised-referrer list "keeps moving". — [Search Engine Journal, 15 July 2026](https://www.searchenginejournal.com/ga4s-ai-assistant-channel-undercounts-your-ai-traffic-how-to-build-one-that-doesnt/)

**Other 2026 changes relevant to attribution (all from the What's new page)**
- 4 May: cross-channel conversion reporting in the Data API (alpha). 7 May: Data Manager API as an alternative to Measurement Protocol for server-side events. 11 June: Source Group field and updated Source Platform values. 11 August: custom lookback windows (1–90 days click-through). 21 September: hostname Include filters. 5 October: User Groups Admin API. 7 December: "unassigned imported" channel for offline key events. 11 December: multi-source event deduplication by transaction ID. — [Analytics Help: What's new](https://support.google.com/analytics/answer/9164320) (2026 entries)

**Admin API**
- Manages accounts, properties and subproperties, data streams, Measurement Protocol secrets, key events, custom dimensions and metrics, Firebase and Google Ads links, data retention settings, and data access reports; BigQuery links, access bindings, audiences, event create/edit rules and annotations are Alpha (breaking changes expected), everything else is v1beta. — [GA4 Admin API overview](https://developers.google.com/analytics/devguides/config/admin/v1) (undated)

**Single developer on own properties**
- Quickstart path: enable the Google Analytics Data API in a Cloud project, run `gcloud auth application-default login` with the `analytics.readonly` scope, make sure the Google account has access to the property, then call `runReport`. A service account is the documented alternative (`GOOGLE_APPLICATION_CREDENTIALS`). No Google approval step is mentioned. — [Data API quickstart](https://developers.google.com/analytics/devguides/reporting/data/v1/quickstart-client-libraries) (undated)
- OAuth apps in Testing status need no verification (access limited to listed test users, with a user cap and limited refresh-token lifetime); "Personal use" apps bound to the creating account need no brand or data-access verification; Internal (Workspace) apps and service accounts accessing their own data are also exempt. External published apps requesting sensitive or restricted scopes need data-access verification. — [Google Identity: OAuth production readiness / brand verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification) (undated)

### Inferences
- For the single-user test phase, the simplest robust setup is a service account added as a viewer to the GA4 property (and to the Search Console property), which avoids OAuth consent screens and refresh-token expiry entirely; OAuth verification only becomes a task when outside users connect their own accounts.
- Because the 14,000 tokens per hour limit is per project per property, a multi-tenant platform does not share one pool across customers; each connected property has its own budget.
- GA4's AI Assistant channel and Search Console's generative-AI reports are complementary and non-overlapping: GA4 covers third-party assistants by referrer; Google's own AI features are only visible in Search Console.
- GA4 attribution for recent days is provisional (up to 12 days of re-crediting), so a platform should not compute "what this action produced" from the last two weeks of GA4 key-event attribution without re-reading it later.

### Gaps
- The exact test-user cap and refresh-token lifetime for Testing-status OAuth apps were not stated on the page fetched.
- Admin API quota numbers and whether custom channel groups can be created by API were not on the pages read.
- Google's help page names five AI assistants as examples; whether a complete list of recognised referrers is published anywhere was not established (a search summary said it is not, but the article making that claim could not be identified).
- BigQuery export limits for GA4 were not researched.

## 3. Bing Webmaster Tools API, AI citation reporting, and IndexNow

### Takeaway
Bing offers a free Webmaster API (API key or OAuth) covering query, page, rank, crawl, link and keyword-research data plus URL submission, and since February 2026 an "AI Performance" report with citation counts, grounding queries and (from June 2026) citation share for Copilot and Bing AI answers; no source found shows this AI data in the API. IndexNow is a free push protocol accepted by Bing, Yandex, Naver, Seznam, Yep and Amazon but not listed for Google.

### Cited Findings
**API access and methods**
- Two access methods: OAuth 2.0 (recommended) or an API key generated in Settings > API Access. One key per user; the key works for all of that user's verified sites. — [Microsoft Learn: Getting access to the Bing Webmaster Tools API](https://learn.microsoft.com/en-us/bingwebmaster/getting-access) (updated 13 October 2022)
- Methods include `GetQueryStats`, `GetPageStats`, `GetRankAndTrafficStats`, `GetQueryPageStats`, `GetPageQueryStats`, `GetQueryPageDetailStats`, `GetCrawlStats`, `GetCrawlIssues`, `GetLinkCounts`, `GetUrlLinks`, `GetUrlInfo`, `GetUrlTrafficInfo`, `GetKeyword`, `GetRelatedKeywords`, `GetKeywordStats`, `SubmitUrl`, `SubmitUrlBatch`, `GetUrlSubmissionQuota`, `SubmitContent`, `GetContentSubmissionQuota`, `SubmitFeed`, `GetFeeds`, `FetchUrl`, `AddSite`, `VerifySite`, `GetUserSites`. No method refers to AI, Copilot or chat data. — [Microsoft Learn: IWebmasterApi interface](https://learn.microsoft.com/en-us/dotnet/api/microsoft.bing.webmaster.api.interfaces.iwebmasterapi) (updated 14 November 2023)

**AI citation reporting**
- 10 February 2026: "AI Performance" public preview in Bing Webmaster Tools, covering Microsoft Copilot, AI-generated summaries in Bing and select partner integrations. Metrics: Total Citations, Average Cited Pages (daily average of unique cited pages), Grounding Queries (key phrases the AI used when retrieving cited content; a sample, not complete), page-level citation activity, and visibility trends over time. — [Bing Webmaster Blog, 10 February 2026](https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview)
- 16 June 2026: added Intents (classification of grounding queries), Topics (clusters), Citation Share (percentage of citations for a grounding query that go to the site; "an observational metric – not a ranking system or a competitive scoreboard"; competitor domains are not exposed) and Compare (period over period). All in preview. — [Bing Search Blog, 16 June 2026](https://blogs.bing.com/search/June-2026/New-AI-Visibility-Insights-in-Bing-Webmaster-Tools-Intents-Topics-Citation-Share-Compare)
- Neither Microsoft post mentions an API, export, or data retention. — [Bing Webmaster Blog, 10 February 2026](https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview); [Bing Search Blog, 16 June 2026](https://blogs.bing.com/search/June-2026/New-AI-Visibility-Insights-in-Bing-Webmaster-Tools-Intents-Topics-Citation-Share-Compare)
- Third-party (written during the beta): "it does not show you clicks from those Bing AI experiences"; citations are shown "by day, currently up to about 3 months back". — [Search Engine Roundtable, 28 January 2026](https://www.seroundtable.com/bing-webmaster-tools-ai-performance-report-40829.html)
- Via search snippet, not opened: a Microsoft Q&A thread of 19 February 2026 asking whether the AI Performance data has an API was answered that none was mentioned in the announcement. — [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/a/12602810)

**IndexNow**
- Ownership is proved with a key file (8–128 hex characters) hosted on the site; a single URL is sent by GET, up to 10,000 URLs by JSON POST. Responses: 200 (received), 202 (received, key validation pending), 400, 403 (key invalid), 422 (URL not on host), 429 (too many requests). A 200 only means the URL was received. — [IndexNow documentation](https://www.indexnow.org/documentation) (undated)
- Participating endpoints: Amazon, Bing, Naver, Seznam.cz, Yandex, Yep, plus the shared `api.indexnow.org`; a submission to one "will be shared across all IndexNow-enabled search engines". Google is not listed. Each engine sets its own undisclosed daily thresholds per site; resubmit only after meaningful change, waiting at least 5 minutes (the 429 guidance says 10). "Submitting a URL does not guarantee immediate indexing." — [IndexNow FAQ](https://www.indexnow.org/faq) (undated)
- "Using IndexNow does not guarantee that web pages will be crawled or indexed", and "every crawl counts towards your crawl quota". — [Bing: IndexNow get started](https://www.bing.com/indexnow/getstarted) (undated)
- Microsoft recommends using IndexNow to signal content changes as part of improving AI citation freshness. — [Bing Webmaster Blog, 10 February 2026](https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview)

### Inferences
- Bing is the only major engine that reports the retrieval phrases ("grounding queries") behind AI citations to site owners, which makes it a rare first-party view of what AI systems look up; as far as the sources show, a platform can only read it through the web interface, not the API.
- IndexNow is cheap to implement (one key file, one POST) and is the only official "tell the engine now" channel across non-Google engines; its effect can be checked with `GetUrlInfo` on Bing.
- Bing's keyword methods (`GetKeyword`, `GetRelatedKeywords`, `GetKeywordStats`) are a free keyword-volume source for Bing's index.

### Gaps
- Bing Webmaster API quotas, the date range and granularity returned by the stats methods, and the numeric daily URL submission quota were not found on the pages read (the reference pages date from 2022–2023).
- Whether the AI Performance data gained an API or export between June and December 2026: no source found either way.

## 4. Reading AI crawler and AI referral activity from server or CDN logs, and CDN analytics APIs

### Takeaway
The main AI vendors publish distinct user agents (training crawler, search-index crawler, user-triggered fetcher) and IP lists, so server logs can show both "is my site being indexed for AI search" and "was a page fetched to answer a user's question". Cloudflare exposes the same view on all plans through AI Crawl Control and its GraphQL Analytics API, though referrer-host filtering needs a paid plan and verified bot IDs need Bot Management.

### Cited Findings
**Vendor-published crawlers**
- OpenAI: `OAI-SearchBot` (surfaces sites in ChatGPT search; IPs at openai.com/searchbot.json), `GPTBot` (model training; openai.com/gptbot.json), `ChatGPT-User` (user-initiated actions in ChatGPT and Custom GPTs; not automatic crawling; robots.txt may not apply; openai.com/chatgpt-user.json), `OAI-AdsBot` (checks ad landing pages; openai.com/adsbot.json). robots.txt changes take about 24 hours to affect search. — [OpenAI: Overview of OpenAI crawlers](https://developers.openai.com/api/docs/bots) (undated)
- Anthropic: `ClaudeBot` (training data), `Claude-User` (fetches when a user's question calls for it), `Claude-SearchBot` (search result quality); all honor robots.txt and Crawl-delay; IP ranges at claude.com/crawling/bots.json. — [Anthropic Help Center](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) (undated)
- Perplexity: `PerplexityBot` (search results index; honors robots.txt; IPs at perplexity.ai/perplexitybot.json) and `Perplexity-User` (user-requested fetches; generally ignores robots.txt; perplexity.ai/perplexity-user.json). — [Perplexity docs: crawlers](https://docs.perplexity.ai/guides/bots) (undated)

**Cloudflare**
- AI Crawl Control (formerly AI Audit) is "available on all plans": dashboard of AI crawler activity, per-crawler allow/block, robots.txt compliance tracking; pay per crawl is in private beta. — [Cloudflare docs: AI Crawl Control](https://developers.cloudflare.com/ai-crawl-control/) (undated)
- The same data is queryable through the GraphQL Analytics API dataset `httpRequestsAdaptiveGroups`, with at least 31 days retention on every plan (query-window limits vary by plan). Filters: `userAgent_like`, `clientRequestPath_like`, response status (all plans; user agent "can be spoofed"); `clientRefererHost_like` (paid plans only); `botDetectionIds_hasany` (requires Bot Management; verified). Documented example queries: crawler requests over time, top crawled paths, AI referral traffic from chatgpt.com and perplexity.ai, bytes transferred per crawler. — [Cloudflare docs: AI Crawl Control GraphQL API](https://developers.cloudflare.com/ai-crawl-control/reference/graphql-api/) (undated; reference added 9 February 2026 per changelog)
- 9 February 2026: the dashboard added a "Referrals over time" chart by operator or source and destination patterns showing which site areas receive AI-driven referral traffic. — [Cloudflare changelog, 9 February 2026](https://developers.cloudflare.com/changelog/2026-02-09-analytics-enhancements)

**AI referral tagging**
- Third-party, via search snippets (pages not opened): ChatGPT appends `utm_source=chatgpt.com` to cited links, but not reliably; reports say the tag was added in June, disappeared in October and was described as a bug; UTM-tagged visits with no medium can land as Unassigned in GA4 default grouping. — [Search Engine Roundtable, October 2026](https://seroundtable.com/utm-parameters-missing-chatgpt-42299.html); [Leadfeeder blog, 2026](https://www.leadfeeder.com/blog/marketing-analytics/utm-source-chatgpt/); [SearchPilot AI traffic source reference (PDF)](https://www.searchpilot.com/hubfs/pdfs/ai-traffic-source-reference.pdf)

### Inferences
- Log lines sort into three signals: training crawls (GPTBot, ClaudeBot), search-index crawls (OAI-SearchBot, Claude-SearchBot, PerplexityBot) and user-triggered fetches (ChatGPT-User, Claude-User, Perplexity-User). The third class is the closest log-level proxy for "an assistant used this page while answering someone", and it appears even when no human click follows.
- User-agent strings alone are spoofable, so a platform reading raw logs should confirm against the vendors' published IP JSON files; on Cloudflare the verified detection IDs do this but need a paid add-on.
- AI referral counting needs both the referrer host and the `utm_source` value, and will still undercount visits from native apps that send neither.
- For a site not behind Cloudflare, the same analysis requires access to origin or host access logs; nothing found suggests an equivalent free, cross-host API.

### Gaps
- Google's AI features do not use a separate fetcher that was documented in the pages read; how to tell Google AI retrieval from ordinary Googlebot crawling in logs was not researched.
- Cloudflare's per-plan query-window limits, sampling behaviour, and Radar's AI insights API were not read.
- Log access on other hosts and CDNs (Vercel, Netlify, Fastly, CloudFront) was not researched.
- No OpenAI primary page confirming `utm_source=chatgpt.com` could be opened.

## 5. Privacy-friendly analytics products with APIs

### Takeaway
Several cookieless analytics products expose stats APIs at low cost: Fathom includes its API on every plan from $15/month, Umami from $20/month (or free self-hosted under MIT), Plausible only on its Business plan ($19/month at 10k pageviews), and PostHog gives 1 million free events per month.

### Cited Findings
- Plausible: Stats API v2 is `POST https://plausible.io/api/v2/query` with a Bearer key; metrics include visitors, visits, pageviews, bounce rate, visit duration, events, conversion rate, revenue; dimensions include source, referrer, channel, UTM fields, entry/exit page, country, device and time buckets. The Stats API is a Business plan feature; 600 requests per hour shared across the team's keys and MCP tool calls, with extra capacity sold in 1,000-request steps. — [Plausible docs: Stats API](https://plausible.io/docs/stats-api) (undated)
- Plausible pricing at 10k monthly pageviews: Starter $9, Growth $14, Business $19 per month; Stats API, funnels and revenue attribution on Business; Sites API on Enterprise only; 30-day free trial without card. — [Plausible home/pricing](https://plausible.io/) (undated)
- Fathom: $15/month up to 100,000 pageviews, $25 up to 200,000, $45 up to 500,000, $60 up to 1,000,000; API access and unlimited data retention on every plan; at least 50 sites; 7-day trial. — [Fathom pricing](https://usefathom.com/pricing) (undated)
- Umami Cloud: Hobby $0 (100K events/month, 6 months retention, no API); Pro $20/month (1 million events, 2 years, API); Business $200/month (10 million events, 5 years, API). Self-hosted is "free and open source under the MIT license". — [Umami pricing](https://umami.is/pricing) (undated)
- PostHog: 1,000,000 events per month free, with web analytics included in the same allowance; $0.00005 per event after that, falling with volume; retention 1 year on Free; self-hosted Docker deployment is MIT-licensed, free and unsupported. — [PostHog pricing](https://posthog.com/pricing) (undated)

### Inferences
- These products report sources by referrer and UTM like GA4 does, so they share the same blind spot for referrer-stripped traffic; their value for a measurement platform is a simpler API, no consent-banner dependency and no sampling or thresholding, not better attribution.
- For a platform that wants one integration that works for most small studios, the per-plan API gating matters: Fathom and self-hosted Umami/PostHog are reachable on any tier, Plausible and Umami Cloud only on specific paid tiers.

### Gaps
- Simple Analytics, Pirsch, GoatCounter, Matomo, Cloudflare Web Analytics and TelemetryDeck (app analytics) were not verified against primary pages; third-party price figures for Simple Analytics conflicted.
- Whether Plausible's self-hosted Community Edition includes the Stats API was not stated on the pages read.
- API rate limits for Fathom, Umami and PostHog were not captured.

## 6. Attribution: campaign-tag conventions, short links, referrer-stripping sources, and asking users

### Takeaway
UTM tagging with strict lowercase conventions remains the base layer, but a controlled experiment showed that several social and messaging apps pass no referrer at all, so untagged traffic from them lands in "direct". The practical remedies are a unique tagged or short link per action and a self-reported "how did you hear about us" question, for which the evidence is vendor-published only.

### Cited Findings
**Campaign tags**
- GA4 parameters: `utm_source`, `utm_medium`, `utm_campaign` (always use these three), `utm_id`, `utm_source_platform` (recommended), `utm_term`, `utm_content`; `utm_creative_format` and `utm_marketing_tactic` exist but are "not currently reported" in GA4. Values are case sensitive (`google` and `Google` differ); Google advises a strict lowercase convention, one source per platform and one medium per channel; missing parameters show as "(not set)". — [Analytics Help: URL builders / campaign parameters](https://support.google.com/analytics/answer/10917952) (undated)
- GA4's AI Assistant channel requires medium `ai-assistant`. — [Analytics Help: Default channel group](https://support.google.com/analytics/answer/9756891?hl=en) (undated)

**Referrer stripping ("dark social")**
- Experiment with 16 unique URLs on a fresh subdomain, 1,113 visits over 10 days across 11 networks and 5 messaging systems: share of visits recorded as "direct" was 100% for TikTok, Slack, Discord, Mastodon and WhatsApp; 75% for Facebook Messenger; 30% for Instagram DMs; 14% for LinkedIn public posts; 12% for Pinterest. Unique tracking URLs help but people rarely share them consistently. — [SparkToro, 27 April 2023](https://sparktoro.com/blog/new-research-dark-social-falsely-attributes-significant-percentages-of-web-traffic-as-direct/) (third-party; older than the preferred window, no newer replication found)

**Short links**
- Dub: Free plan 25 new links and 1K tracked events per month with 30-day analytics retention and 3 custom domains; Pro $30/month (1,000 links, 50K events, 1-year retention, API 600 requests/minute, no conversion tracking); Business $90/month (10,000 links, 250K events, 3-year retention, 1,200 requests/minute, conversion tracking). — [Dub pricing](https://dub.co/pricing) (undated)

**Asking users**
- Third-party, vendor-published, via search snippets (pages not opened): Refine Labs matched self-reported answers against CRM attribution for 620 conversions and reported that sources invisible to software produced the most closed deals; HockeyStack analysed more than 8,000 self-reported responses and cautions the results mostly reflect each company's own go-to-market; Recast notes free-text answers must be categorised, which adds error; Usermaven notes wording matters ("first hear about us" measures awareness, "what prompted you" measures the trigger). — [Refine Labs](https://www.refinelabs.com/blog/attribution-mirage); [HockeyStack, 2024](https://www.hockeystack.com/lab-blog-posts/hockeystacks-sra-report-2024); [Recast](https://getrecast.com/hdyhau/); [Usermaven](https://usermaven.com/blog/self-reported-attribution)

### Inferences
- The SparkToro method itself is a design pattern: give each placement its own landing URL or short link so the source is encoded in the destination, not the referrer. A platform that performs each discovery action itself can mint one link per action and so attribute visits even from Discord, Slack, WhatsApp or TikTok.
- What cannot be tagged (word of mouth, someone re-sharing the bare domain, an assistant recommending the product by name) only shows up as a rise in direct and branded-search traffic; the `brandedClassification` filter added to Search Console in 2026 gives a first-party series for the latter.
- A single optional free-text question at signup or first run is cheap, and with a handful of signups per week reading every answer is feasible, so categorisation error is less of a problem at small scale than in the vendor studies.
- Short-link services add a redirect hop and their own click counts; clicks (short link) minus sessions (analytics) also gives a rough measure of bot and preview traffic.

### Gaps
- No independent (non-vendor) study of self-reported attribution accuracy was found.
- No replication of the referrer-stripping experiment newer than 2023 was found; platform behaviour may have changed.
- Bitly, Short.io and self-hosted link shorteners were not priced.

## 7. App attribution in 2026: campaign links, install referrer, deferred deep links, and replacements for discontinued services

### Takeaway
Both stores give free, aggregated source attribution to the developer: Apple through campaign links (`pt`, `ct`) and the Analytics Reports API with a five-user privacy threshold, Google through the Play Install Referrer API (per-install, on device) and Play Console acquisition reports with UTM source and campaign. Deferred deep linking (carrying context through an install) has no first-party replacement after Firebase Dynamic Links and requires a third-party provider.

### Cited Findings
**Apple App Store**
- Campaign links carry `pt` (provider token, identifies the developer account), `ct` (campaign token, up to 30 characters) and `mt` (media type). Example: `https://apps.apple.com/app/apple-store/id123456789?pt=123456&ct=test1234&mt=8`. Tokens also work in Smart App Banners and `SKStoreProductViewController`. — [App Store Connect Help: Manage campaigns](https://developer.apple.com/help/app-store-connect/view-app-analytics/manage-campaigns/) (undated)
- A campaign appears only after first-time downloads from at least five individual users, at least 24 hours after launch; each metric needs a minimum of 5 in the date range. A First-Time Download is credited when it happens within 24 hours of using the link; the most recent link gets credit. Analytics captures impressions, product page views, downloads, usage, sales and subscriptions per campaign token. Campaign-level data in bulk is available only in the detailed reports of the Analytics Reports API, where small groups may be withheld or combined. — [App Store Connect Help: Manage campaigns](https://developer.apple.com/help/app-store-connect/view-app-analytics/manage-campaigns/) (undated)
- Analytics Reports API: `ONGOING` requests generate daily, weekly and monthly reports (first report about 24–48 hours after the request); `ONE_TIME_SNAPSHOT` returns all available history. A day's data is considered complete two days after the reporting date. Data is aggregated and noised; rows with fewer than five users or five devices are omitted. Categories: App Store engagement (discovery and engagement by source type and page type, web preview), commerce (downloads, pre-orders, purchases, subscriptions) and app usage (opt-in users only). An Admin must request each report type once; afterwards Sales and Reports or Finance API keys can download. — [App Store Connect Analytics Help: Analytics Reports API](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-reports-api/) (undated)
- Source types (via search snippet of Apple's report documentation): App Store search (includes Search Ads results; excludes the Suggested section), App Store browse, web referrer (the website from which the product-page link was tapped; last URL in a Safari redirect chain) and app referrer; the download report's Source Info field holds the referring app or website. — [Apple docs: App Download report](https://developer.apple.com/documentation/analytics-reports/app-download); [App Store Connect Analytics Help: filters and dimensions](https://developer.apple.com/help/app-store-connect-analytics/reference/filters-and-dimensions/) (undated)

**Google Play**
- Play Install Referrer API (library `com.android.installreferrer:installreferrer:2.2`) returns the referrer URL string, referrer click timestamp, install begin timestamp and an instant-experience flag. "The install referrer information is available for 90 days and doesn't change unless the app is reinstalled"; call it once on first run. — [Android Developers: Play Install Referrer Library](https://developer.android.com/google/play/installreferrer/library) (undated)
- Store listing URL format is `https://play.google.com/store/apps/details?id=<package_name>`; a `referrer` query parameter is passed through to the app. — [Android Developers: Linking to Google Play](https://developer.android.com/distribute/marketing-tools/linking-to-google-play) (undated)
- Play Console store listing reports break visitors into Google Play search, Google Play explore, and Ads and referrals; `utm_source` and `utm_campaign` come from URL parameters in links to the store listing and are available when filtered to ads and referrals; a Search term dimension shows what the user searched before reaching the listing; low-volume terms, sources and campaigns are grouped under "Other". From June 2026 the primary metrics are unique clicks on Install, Open and Pre-register, and CTR replaces the legacy conversion rate. Statistics export to Cloud Storage as CSV. — [Play Console Help: acquisition reports](https://support.google.com/googleplay/android-developer/answer/6263332) (undated; describes June 2026 metric change)

**Deferred deep links and discontinued services**
- Google's FAQ, as read on 2026-12-25 (wording confirmed in two separate reads of the page), states "On January 11th, 2027, Firebase Dynamic Links will shut down" and "your new and existing links will continue to work until the Dynamic Links service is shut down on January 11th, 2027"; after that links return HTTP 404 and the Short Links and Link Stats APIs return 400/403. For post-install deep linking only, Google recommends App Links (Android) and Universal Links (iOS); for full feature parity it points to other providers "such as Adjust, Airbridge, AppsFlyer, Bitly, Branch, Kochava, and Singular" (not vetted by Google). — [Firebase Dynamic Links deprecation FAQ](https://firebase.google.com/support/dynamic-links-faq) (undated); contradicted on the date by [Branch blog](https://branch.io/resources/blog/firebase-dynamic-links-shutting-down), which says the service was discontinued on 25 August 2025
- Third-party, vendor pages via search snippets (not opened): AppsFlyer is revising its free "Zero" plan in 2026 and places deferred deep linking in a custom-priced Standard plan; Airbridge advertises a free DeepLink plan up to 10K monthly active users, then $3 per 1K. — [AppsFlyer: Zero plan update 2026](https://www.appsflyer.com/zero-update-2026/); [AppsFlyer deep linking pricing](https://www.appsflyer.com/pricing/deep-linking); [Airbridge pricing](https://www.airbridge.io/pricing)

### Inferences
- On Android, a platform can get deterministic per-install attribution for free: put `utm_source`/`utm_campaign` in the store link's `referrer`, read it in the app via the Install Referrer API, and cross-check against Play Console's aggregated UTM report.
- On iOS there is no per-install equivalent; attribution is aggregated per campaign token and invisible until five people download, so for a small studio a single discovery action may never clear the threshold. Larger buckets (one `ct` per channel, not per post) are more likely to produce visible data.
- Apple reports that a download came from "App Store search" but not which keyword; Google Play does show search terms for the developer's own listing. Keyword-level rank on iOS therefore has to come from outside data (section 11).
- For a web-to-app funnel, a web landing page tagged with UTMs plus a store link carrying the campaign token is the cheapest way to connect web analytics to store analytics without an attribution vendor.

### Gaps
- The Firebase Dynamic Links shutdown date conflicts between Google's FAQ (11 January 2027, confirmed verbatim) and a vendor blog (25 August 2025); Google's page does not mention a changed or extended timeline, so why the two differ is not resolved. Google's own page is the primary source.
- Branch pricing and free-tier terms could not be confirmed from a primary page.
- Apple's custom product page links, AdAttributionKit, and the exact Play store UTM link syntax were not on the pages read.
- Reporting delay for Play Console acquisition data was not stated.

## 8. Rank tracking for web search: methods, providers, costs, and the effect of recent changes to Google's results pages

### Takeaway
With Google's Custom Search JSON API closed to new customers and Bing's Search APIs retired, third-party rank data comes almost entirely from vendors that collect results pages, at roughly $0.001–$0.025 per query depending on vendor and speed. Google's changes since 2025 (JavaScript requirement, loss of 100-results pages, and from September 2026 deliberately wrong results served to suspected collectors) made deep-position data costlier and less reliable, while page-one positions were least affected.

### Cited Findings
**Official search APIs**
- Google's Custom Search JSON API is "closed to new customers"; existing customers have until 1 January 2027 to move. Google names Vertex AI Search for searching up to 50 domains and an interest form for a full-web solution. — [Google: Custom Search JSON API overview](https://developers.google.com/custom-search/v1/overview) (undated)
- Bing Search APIs were retired on 11 August 2025; Microsoft points to "Grounding with Bing Search" inside Azure AI Agents. — [Microsoft Lifecycle announcement](https://learn.microsoft.com/en-us/lifecycle/announcements/bing-search-api-retirement) (updated 16 May 2025)
- Brave Search API: $5 per 1,000 requests (Search plan, 50 queries per second) with $5 free credit each month; results come from Brave's own index, not Google or Bing. — [Brave Search API](https://brave.com/search/api/) (undated)

**Results-page data vendors (prices)**
- DataForSEO Google Organic: Standard queue $0.0012 for the first results page of 10 plus $0.0006 per further page; Priority $0.0024 + $0.0012; Live $0.004 + $0.002. Top 100 in Standard = $0.0066. `load_async_ai_overview` and `calculate_rectangles` each add one base price. `resolve_poisoned_results` is included by default and charged on the first page; turning it off halves the first-page price. Search operators cost 5x. — [DataForSEO: Google Organic SERP API pricing](https://dataforseo.com/pricing/serp/google-organic-serp-api) (undated)
- DataForSEO Google AI Mode results: $0.0012 Standard, $0.0024 Priority, $0.004 Live per request; returns the generated answer and its citations as structured data. — [DataForSEO: Google AI Mode SERP API pricing](https://dataforseo.com/pricing/serp/google-ai-mode-serp-api) (undated)
- DataForSEO LLM Mentions (database of ChatGPT and Google AI Overview prompts and answers, over 280M): $0.10 per request plus $0.001 per row. — [DataForSEO: LLM Mentions pricing](https://dataforseo.com/pricing/ai-optimization/llm-mentions) (undated)
- DataForSEO account terms: pay as you go, $50 minimum top-up, funds do not expire, $1 trial credit. — [DataForSEO pricing](https://dataforseo.com/pricing) (undated)
- SerpApi: Free 250 searches/month; Starter $25 for 1,000; Developer $75 for 5,000; Production $150 for 15,000; Big Data $275 for 30,000 (about $0.025 down to $0.009 per search). — [SerpApi pricing](https://serpapi.com/pricing) (undated)
- Serper: 2,500 free queries without a card (paid packs not captured). — [Serper](https://serper.dev/) (undated)
- Semrush SEO API ($499.92/month billed annually, 1M units) includes Position Tracking and results-page data. — [Semrush API pricing](https://www.semrush.com/pricing/semrush-api/) (undated)

**Changes to Google's results pages and their effect (all third-party unless noted)**
- January 2025 (via search snippet; the article refused a direct fetch, and the snippet did not make the year explicit): Google began requiring JavaScript to render results, pushing collectors toward browser-based fetching with more latency and cost. — [Search Engine Land](https://searchengineland.com/is-google-rank-tracking-dead-451606)
- September 2025: Google "appears to have disabled or is testing the removal of the `&num=100` URL parameter" (not confirmed by Google at the time). A keyword-tool vendor posted on 14 September 2025: "Instead of 1 request for 100 SERP results, it now takes 10 requests (10x the cost)." SEO practitioners reported sharp drops in desktop impressions in Search Console starting 10 September, with average position rising accordingly. — [Search Engine Journal, 15 September 2025](https://www.searchenginejournal.com/google-modifies-search-results-parameter-affecting-seo-tools/556080/)
- Via search snippets (pages not opened): an analysis of 319 properties found 87.7% lost impressions in Search Console after the change; Ahrefs said it returned to full top-100 tracking for all keywords on 14 November 2025. — [Search Engine Land, 2025](https://searchengineland.com/google-num100-impact-data-462231); [Ahrefs blog](https://ahrefs.com/blog/google-serp-changes-update)
- July 2026: Google tested `google.com/goto` redirect links in result URLs, hiding destination URLs from page HTML; described as the easier problem for tools. — [Search Engine Roundtable, October 2026](https://seroundtable.com/third-party-google-rank-tracking-broken-42272.html)
- September–October 2026: Google combined wide IP blocking of residential proxy networks, more captchas, and "poisoned" result pages that look normal but replace ranking sites with irrelevant ones (often social profiles and forum threads). Nozzle measured 8.0% of 27.5 million results pages across 49 countries affected, against a 0.17% baseline, peaking at 25–27% on 27–29 September. — [BrightLocal, 19 October 2026](https://www.brightlocal.com/blog/googles-anti-scraping-poison-serp/); [Search Engine Roundtable, 12–27 October 2026](https://seroundtable.com/third-party-google-rank-tracking-broken-42272.html)
- BrightLocal reports the effect does not touch page 1 and shows mostly below position 10; desktop and mobile web results are significantly affected, the map pack less, Google Maps not. — [BrightLocal, 19 October 2026](https://www.brightlocal.com/blog/googles-anti-scraping-poison-serp/)
- Vendor statements: SE Ranking (16 October) said about 2% of tracked results were still affected; Ahrefs (22 October) estimated 5–20% of results affected depending on data provider and said it filters abnormal results and re-requests; Semrush said it added filters and double-checks with remaining cases mostly beyond page one. Tools showed false drops or "not ranking" where nothing had changed. — [Search Engine Roundtable, October 2026](https://seroundtable.com/third-party-google-rank-tracking-broken-42272.html)
- Suggested checks from the same coverage: look at Search Console trends first, spot-check in a private window, and treat small daily swings as possible measurement noise because some tools now sample. — [Search Engine Roundtable, October 2026](https://seroundtable.com/third-party-google-rank-tracking-broken-42272.html)

### Inferences
- Illustrative cost at DataForSEO Standard prices: 100 keywords checked daily for page one only is 100 × $0.0012 × 30 ≈ $3.60/month; the same to depth 100 is 100 × $0.0066 × 30 ≈ $19.80/month. The same 3,000 monthly checks on SerpApi need the $75 Developer plan. Daily tracking for a small studio is affordable; the constraint is data quality, not price.
- Since poisoning concentrated beyond position 10, the trustworthy signal is "in the top 10 or not, and where"; positions 11–100 should be stored with lower confidence, checked on two different days before being reported as a change, and reconciled with Search Console average position where impressions exist.
- The presence of a default, separately priced `resolve_poisoned_results` option on the vendor's price list is primary evidence that handling bad result pages is now a standing cost of the method.
- Search Console is the only source unaffected by these countermeasures, but it only covers queries where the site already gets impressions; third-party tracking is still needed for target queries where the site does not yet appear, and for competitors.
- A weekly cadence for most keywords, with daily checks reserved for a few targets around an action, matches both the noise level and the time search changes take (section 12).

### Gaps
- Prices for Bright Data, Oxylabs, SearchApi, Scrapingdog and ValueSERP, and Serper's paid packs, were not captured from primary pages.
- No primary Google statement on any of the results-page changes was found; all descriptions are from vendors and trade press.
- Whether the poisoning continued at the same rate into December 2026 is not established; the latest vendor updates read are from late October 2026.
- Accuracy of vendors' AI Mode and AI Overview captures was not assessed.

## 9. Keyword and backlink data sources and their API prices

### Takeaway
Pay-as-you-go DataForSEO (from a $50 top-up) and the free first-party sources (Search Console queries, Bing Webmaster keyword methods) are the affordable base for a small platform; Semrush's API starts at about $500/month and Moz sells small row bundles (third-party figures). Ahrefs' own help pages say API units now come with paid plans from Lite ($129/month) with tight row caps, but a June 2026 third-party comparison still describes its API as Enterprise-only, so this needs checking before relying on it.

### Cited Findings
- DataForSEO Google Ads keyword data (search volume and related endpoints): $0.06 per request in Standard mode (1–3 hours) or $0.09 Live, each request holding up to 1,000 keywords, so $60–$90 per million keywords; data comes from the Google Ads API and updates around mid-month; Live limited to 12 requests per minute; no data for restricted categories. — [DataForSEO: Google Ads keywords data pricing](https://dataforseo.com/pricing/keywords-data/google-ads) (undated)
- DataForSEO Labs (keyword ideas, ranked keywords, competitor data from its own database): $0.012 per request plus $0.00012 per returned item. — [DataForSEO pricing](https://dataforseo.com/pricing) (undated)
- DataForSEO Backlinks: $0.024 per request plus $0.000036 per row (1,000 rows = $0.06); up to 1,000 rows per request; bulk endpoints accept 1,000 targets; history back to 2019; the page states no minimum monthly commitment. — [DataForSEO: Backlinks API pricing](https://dataforseo.com/pricing/backlinks/backlinks) (undated)
- Ahrefs (via search snippets of Ahrefs' help center and pricing page): API v3 is available on all paid plans starting from Lite; v2 is retired; units are shared across API v3, the Ahrefs MCP server and Ahrefs Connect; minimum cost of any request is 50 units; row caps per request are 100 (Lite), 250 (Standard), 500 (Advanced), unlimited (Enterprise); plan prices $129, $249, $449 per month. The monthly unit allowances shown in different Ahrefs help tables conflict (100,000 vs 1,000,000 for Lite), and buying extra units is described as Enterprise-only in one place and pay-as-you-go in another. — [Ahrefs Help: About API v3](https://help.ahrefs.com/en/articles/6559232-about-api-v3); [Ahrefs pricing](https://ahrefs.com/pricing) (undated)
- Third-party, conflicting with the Ahrefs help-center text above: a competitor's comparison says high-volume programmatic Ahrefs access is restricted to the Enterprise plan, which "begins at $1,499 per month", with standalone API access starting "at an additional $500 per month"; it agrees that the minimum request cost is 50 units and says standard rows cost 1 unit each, some fields 5–10. — [SE Ranking blog, 17 June 2026](https://seranking.com/blog/ahrefs-api-alternatives/)
- Semrush: SEO API $499.92/month billed annually ($599 monthly) with 1M units, "includes SEO Business plan", covering keyword, backlink and domain data, position tracking and site audit; Traffic & Market API $2,000/month billed annually; an AI Visibility API (AI Mode, AI Overviews, ChatGPT, Gemini, Perplexity) is listed as coming soon; unused units do not roll over. — [Semrush API pricing](https://www.semrush.com/pricing/semrush-api/) (undated)
- Third-party: Moz API has "a permanent free plan allowing up to 50 rows of link data per month"; Starter "from $20–$75/month" for 3,000 rows/month with no overages; Growth "from $125–$500/month" for 50,000 rows/month with overages at $25 per 10,000 rows. — [SE Ranking blog, 17 June 2026](https://seranking.com/blog/ahrefs-api-alternatives/) (Moz's own pricing page could not be fetched)
- Free first-party sources: Search Console returns actual queries with impressions and position for the owner's site (section 1); Bing's API has `GetKeyword`, `GetRelatedKeywords`, `GetKeywordStats` and inbound-link methods `GetLinkCounts`, `GetUrlLinks`. — [Microsoft Learn: IWebmasterApi interface](https://learn.microsoft.com/en-us/dotnet/api/microsoft.bing.webmaster.api.interfaces.iwebmasterapi) (updated 14 November 2023)

### Inferences
- A sensible cost ladder: free (Search Console + Bing) → DataForSEO pay-as-you-go for volumes, keyword ideas and backlinks at cents per lookup → Ahrefs Lite or Moz only if a specific metric (their authority scores, their link index) is wanted → Semrush only at a budget of several hundred dollars per month.
- Google Ads-derived volumes are monthly and bucketed at the source, and are unavailable for restricted categories, so for niche software terms volume will often be missing or coarse; Search Console impressions are a better demand signal once a page ranks at all.
- Per-request billing with 1,000 keywords per request rewards batching; a platform should queue keyword lookups rather than fetch them one at a time.

### Gaps
- Ahrefs unit allowances and overage price could not be pinned down; Ahrefs' own pages disagree with each other, and with a third-party comparison on whether non-Enterprise plans get API access at all. A search summary mentioned a 13 May 2026 date for API access moving down to Lite, but the page making that claim could not be identified, so it is unverified.
- Moz pricing is from a third party only; a search summary also mentioned a $75 tier for 15,000 rows that the page read does not contain.
- Direct use of the Google Ads API Keyword Planner (access requirements, limits), Majestic, Keywords Everywhere and SE Ranking's API were not researched.
- Coverage and freshness of each backlink index were not compared.

## 10. Site audit tooling a platform could run itself: crawlers, Lighthouse, Chrome UX Report and PageSpeed APIs

### Takeaway
Google provides free lab and field performance data: the PageSpeed Insights API runs Lighthouse remotely and the CrUX and CrUX History APIs return real-user Core Web Vitals at 150 queries per minute with no charge, though field data exists only for pages and origins with enough Chrome traffic. Index status comes from Search Console's URL Inspection API, and crawling can be self-run or bought per page.

### Cited Findings
- PageSpeed Insights API: `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=...`; returns Lighthouse lab data (`lighthouseResult`) and CrUX field data (`loadingExperience`, `originLoadingExperience`). Google states it plans to "discontinue including real-world data" in this API and recommends the CrUX API or CrUX History API. — [PageSpeed Insights API: Get started](https://developers.google.com/speed/docs/insights/v5/get-started) (undated)
- PSI lab categories: Performance, Accessibility, Best Practices, SEO. Mobile runs simulate a mid-tier device (Moto G4) on a mobile network from a Google datacenter. Field data covers the previous 28 days; if a page lacks data PSI falls back to the origin. Core Web Vitals pass when the 75th percentile is good for LCP (≤ 2500 ms), INP (≤ 200 ms) and CLS (≤ 0.1). — [About PageSpeed Insights](https://developers.google.com/speed/docs/insights/v5/about) (undated)
- Third-party, via search snippet (page not opened): PSI API default quotas are commonly given as 25,000 requests per day and 240 per minute per Cloud project; Google does not publish the numbers outside the Cloud console, and other figures circulate. — [Unlighthouse: PSI API rate limits](https://unlighthouse.dev/learn-lighthouse/pagespeed-insights-api/rate-limits)
- CrUX API: `POST https://chromeuxreport.googleapis.com/v1/records:queryRecord`; 150 queries per minute per Cloud project, free, quota cannot be raised by paying; 28-day rolling data updated daily around 04:00 UTC, about two days behind; by `origin` or `url`; form factors PHONE, TABLET, DESKTOP; metrics include LCP, INP, CLS, FCP, experimental TTFB, round-trip time, navigation types and LCP subparts. — [Chrome for Developers: CrUX API](https://developer.chrome.com/docs/crux/api) (undated)
- CrUX History API: `records:queryHistoryRecord`; 25 weekly collection periods by default, up to 40; updated Mondays around 04:00 UTC; shares the 150 queries per minute quota; free. — [Chrome for Developers: CrUX History API](https://developer.chrome.com/docs/crux/history-api) (undated)
- URL Inspection API gives index status of the indexed version, 2,000 per site per day. — [Search Console API usage limits](https://developers.google.com/webmaster-tools/limits) (undated)
- Bought crawling: DataForSEO OnPage API from $0.00015 per crawled page; Semrush's SEO API includes a Site Audit API. — [DataForSEO pricing](https://dataforseo.com/pricing); [Semrush API pricing](https://www.semrush.com/pricing/semrush-api/) (undated)
- Bing: `GetCrawlIssues`, `GetCrawlStats`, `GetUrlInfo` return Bing's own crawl view for verified sites. — [Microsoft Learn: IWebmasterApi interface](https://learn.microsoft.com/en-us/dotnet/api/microsoft.bing.webmaster.api.interfaces.iwebmasterapi) (updated 14 November 2023)

### Inferences
- Most small-studio sites will have no CrUX record at URL level and often none at origin level, so lab runs (Lighthouse) are the only performance measure available for them; a platform should treat a missing CrUX record as "not enough traffic", not as an error.
- Because Google intends to remove field data from the PSI API, a platform should read field data from the CrUX API directly and use PSI (or a locally run Lighthouse) only for lab audits.
- A self-run audit can combine three free first-party checks per URL: fetch and parse the page itself (titles, canonicals, structured data, robots rules), Lighthouse for performance/SEO/accessibility categories, and URL Inspection for whether Google has indexed it.

### Gaps
- Lighthouse's own documentation (running it from Node or the command line, current version, licence) and open-source crawlers were not fetched; no comparison of self-hosted crawlers was made.
- Screaming Frog's pricing page refused the fetch; licence price and command-line capabilities are unverified.
- PSI API quota numbers are third-party only.
- The CrUX eligibility threshold (how much traffic is needed for a record) was not stated on the pages read.

## 11. Sources for app store rank data

### Takeaway
Neither store offers an official keyword-rank API; the stores only report the developer's own acquisition sources (and, on Google Play, the search terms that led to the listing). Keyword and chart ranks come from specialist vendors (AppTweak, credit-based), per-request data vendors (DataForSEO, about $0.0012 per Play search result page) or by querying the stores' public search endpoints, whose ordering is only approximately the real in-app ranking.

### Cited Findings
- First-party, own app only: Play Console shows a Search term dimension for visitors to the store listing (low volumes grouped as "Other"). — [Play Console Help: acquisition reports](https://support.google.com/googleplay/android-developer/answer/6263332) (undated)
- First-party, own app only: Apple reports source type (App Store search, browse, web referrer, app referrer) but its report descriptions list no search-term field. — [App Store Connect Analytics Help: Analytics Reports API](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-reports-api/); [Apple docs: App Download report](https://developer.apple.com/documentation/analytics-reports/app-download) (undated)
- AppTweak API: keyword rankings, search volume, difficulty and suggestions (17M+ keywords), category top charts, download and revenue estimates, metadata history, reviews; Apple App Store and Google Play in 100+ countries; daily tracking since 2014; credit-based ("only charged for data that is actually returned"); 7-day trial with 100,000 credits; plan prices not on the page. — [AppTweak: App Store API](https://www.apptweak.com/en/lp/app-store-api?format=md) (undated)
- DataForSEO App Data API (via search snippet of its pricing pages): Google Play app searches $0.0012 per 30-result page, app list (charts) $0.0012 per 100 items, app info about $0.0006, reviews $0.00075 per 150, in the Standard queue (up to 45 minutes); Priority roughly double; App Store app info $0.0006; Live listings endpoints $0.10 per request plus $0.001 per item. — [DataForSEO: Google Play pricing](https://dataforseo.com/pricing/app-data/google-play); [DataForSEO: App Store pricing](https://dataforseo.com/pricing/app-data/app-store) (undated)
- DataForSEO Labs App Store / Google Play (keyword and competitor database): $0.012 per request plus $0.00012 per item. — [DataForSEO Labs App Store API pricing](https://dataforseo.com/pricing/dataforseo-labs/dataforseo-labs-app-store-api) (via search snippet; undated)
- Apple's iTunes Search API (via search snippet): limited to approximately 20 calls per minute; `limit` 1–200, default 50. — [Apple: iTunes Search API](https://performance-partners.apple.com/search-api) (undated)
- Third-party, via search snippets (listings not opened): results from Apple's public search API are only approximately the App Store's real order; one data seller reported it put the right app in the right position for 5 to 7 of the top 10 results in a September 2026 test. Pay-per-result rank scrapers on Apify list $0.49–$2.80 per 1,000 ranking rows. — [Apify actor listing](https://apify.com/steadydata/app-store-search); [Apify actor listing](https://apify.com/bovi/aso-keyword-tracker) (2026)
- Google Play chart pages are addressable as collections: `topselling_free`, `topselling_paid`, `topselling_new_free`, `topgrossing`, `movers_shakers`. — [Android Developers: Linking to Google Play](https://developer.android.com/distribute/marketing-tools/linking-to-google-play) (undated)

### Inferences
- For a small studio the realistic targets are keyword ranks for a few dozen terms per country and category-chart position; at DataForSEO prices, 50 keywords checked daily on Google Play cost about 50 × $0.0012 × 30 ≈ $1.80/month, so cost is negligible and accuracy and coverage are the selection criteria.
- App Store keyword ranks from Apple's public search API should be treated as approximate; a vendor that samples the real store (AppTweak or similar) is the more accurate, more expensive route.
- The first-party measure of whether rank matters is the store's own "search" source volume (impressions, product page views, first-time downloads from search), which both stores report without keyword detail on iOS and with it on Android.

### Gaps
- Apple's public top-chart RSS feeds (limits, availability in 2026) were not verified.
- AppTweak plan prices, Appfigures (only an archived page showing a $449.99/month bundle was found), Sensor Tower, AppFollow and 42matters were not confirmed from primary pricing pages.
- No independent accuracy comparison of app-rank vendors was found.
- Apple Search Ads keyword popularity data as a volume source was not researched.

## 12. Measuring effect with little traffic: indicators per product type, how long to wait, and avoiding noise

### Takeaway
Google's own guidance is that changes take from hours to months to show and that a few weeks is the minimum before assessing; practitioner guidance for small sites is a 28-day before/after comparison treated as directional, since statistical tests need on the order of 50 organic clicks per day or more. Reporting floors in every data source (2–3 day delay, 12-day attribution drift, five-user thresholds, noisy deep ranks) set hard lower bounds on how soon and how finely anything can be judged.

### Cited Findings
**How long to wait**
- "Some changes might take effect in a few hours, others could take several months"; in general "wait a few weeks to assess whether your work had beneficial effects in Google Search results"; and "not all changes you make to your website will result in noticeable impact in search results." — [Google Search Central: SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide) (undated)
- Third-party: for small sites, use a time-based (pre/post) test comparing 28 days before with 28 days after; run at least two to four weeks with weekly check-ins; very long tests raise the risk of outside interference; pages with only two to three clicks a day are too low-traffic to test; compare only pages of the same type; treat results as directional; CausalImpact (a time-series counterfactual model) can help separate a real effect from seasonality. — [Sitebulb, 28 July 2025](https://sitebulb.com/resources/guides/seo-testing-with-low-traffic-how-to-make-smart-calls-on-small-sites/)
- Third-party: a testing vendor recommends pages or groups with "50+ organic clicks per day combined" for a statistically meaningful result; below that, results are "directional rather than definitive", more reliable if the change is large or the test runs longer; for a low-traffic, high-value page, test a specific page and query and track ranking before and after instead of clicks. — [SEOTesting help center](https://support.seotesting.com/en/article/how-much-traffic-does-a-site-need-for-seotesting-1y6jlsq/) (undated)
- Third-party: controlled split tests need far more: statistical SEO split testing requires "at least 250,000 monthly organic sessions". — [Semrush blog, 8 July 2021](https://www.semrush.com/blog/the-state-of-statistical-seo-split-testing/) (older than the preferred window)
- Via search snippet (page not opened): another guide from the same vendor asks for 300 templated pages and 30,000 monthly organic clicks per test group. — [Semrush blog](https://semrush.com/blog/how-to-run-an-seo-split-test)

**Measurement floors and delays in the data sources**
- Search Console data is typically available after 2–3 days, and totals are complete only without page/query grouping. — [Getting all your data](https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data) (undated)
- GA4 data can change for 24–48 hours and key-event attribution for up to 12 days. — [Analytics Help: Data freshness](https://support.google.com/analytics/answer/11198161) (undated)
- Apple omits report rows with fewer than five users and shows a campaign only after five first-time downloads; a day's data is complete after two days. — [App Store Connect Analytics Help: Analytics Reports API](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-reports-api/); [App Store Connect Help: Manage campaigns](https://developer.apple.com/help/app-store-connect/view-app-analytics/manage-campaigns/) (undated)
- Google Play groups low-volume search terms, UTM sources and campaigns under "Other". — [Play Console Help: acquisition reports](https://support.google.com/googleplay/android-developer/answer/6263332) (undated)
- Search Console shows AI impression share only for query groups with more than 100 impressions, in 20-point bands. — [Search Central blog, 1 December 2026](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights)
- CrUX field data is a 28-day rolling window, so a performance fix takes up to 28 days to be fully reflected. — [Chrome for Developers: CrUX API](https://developer.chrome.com/docs/crux/api) (undated)
- Third-party rank data: 5–20% of collected results were wrong during autumn 2026 depending on provider, mostly beyond page one; small daily swings may be measurement noise. — [Search Engine Roundtable, October 2026](https://seroundtable.com/third-party-google-rank-tracking-broken-42272.html)
- Third-party: Search Console desktop impressions dropped sharply from 10 September 2025 when 100-result pages stopped being served, with average position rising; a later analysis (via search snippet, page not opened) found 87.7% of 319 sampled properties lost impressions. — [Search Engine Journal, 15 September 2025](https://www.searchenginejournal.com/google-modifies-search-results-parameter-affecting-seo-tools/556080/); [Search Engine Land, 2025](https://searchengineland.com/google-num100-impact-data-462231)

### Inferences
- Indicator ladders, ordered from earliest and most certain to latest and most valuable (assembled from the capabilities documented in sections 1–11):
  - Website or web app: page fetched by crawlers (logs, hours to days) → indexed (URL Inspection, days) → impressions and average position for target queries (Search Console, 1–4 weeks) → clicks and referral sessions (weeks) → signups or key events with source (weeks to months, plus self-reported source).
  - Mobile app: store listing visitors and impressions by source (2-day delay) → first-time downloads by source type and campaign token or UTM (subject to the five-user floor on iOS) → keyword and chart rank from outside data → retention and sales by source.
  - Developer tool or open-source project with a site: the web ladder plus AI-assistant signals (user-triggered fetches in logs, AI Assistant channel sessions, Bing citation counts), since technical audiences reach such products through assistants and community links that strip referrers.
- For each action the platform takes, the question that can be answered early is "did the mechanism fire?" (link placed and clicked, page indexed, listing updated), which is a yes/no fact, not a statistic. Outcome metrics should be judged at 28 days against the previous 28 days, and re-read later because Search Console, GA4 and store data all revise.
- With counts in single or double digits, report raw counts and ranges, not percentage changes; a move from 3 to 6 clicks is "+100%" and still indistinguishable from chance. Rules that reduce false signals: require the same direction in two independent sources (for example Search Console position and a rank check on two separate days), compare against the same weekday pattern, keep a few untouched pages or keywords as a rough control, and log known external events (core updates, launches, seasonality) alongside the series.
- Only one change per page or listing per 28-day window can be attributed at all at this scale; overlapping actions should be recorded as a bundle and judged together.
- Uniquely tagged links make low volume less of a problem for direct-response actions: ten visits through a link that exists in exactly one place are unambiguous evidence about that placement, whatever the site's total traffic.

### Gaps
- No primary or independent statistical guidance specific to very small sites (single-digit daily clicks) was found; the thresholds above come from vendors of testing tools.
- No source was found that defines success indicators per product type; the ladders above are inferences from documented capabilities.
- How long app store ranking or listing changes take to show an effect was not researched.
- Measurement sources for code-hosting or package-registry traffic (repository traffic statistics, package download counts) were not researched.
