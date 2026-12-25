# Social and community network APIs: what an outside application can do (state as of late 2026)

All pages were checked on **2026-12-25**. "Source date" is the date the page itself carries; "undated" means the page shows none. Three groups of official pages could not be opened with the fetch tool and are covered only through secondary sources, which is marked wherever it applies: Reddit's own pages (support.reddithelp.com, redditinc.com, developers.reddit.com, reddit.com), Stack Exchange's API documentation (api.stackexchange.com), and X's developer forum (devcommunity.x.com). "Live check" means a plain HTTP request made on 2026-12-25 that returned the stated status.

## Summary capability matrix

### Takeaway
Only a few networks give a single developer a usable, self-service API for both listening and posting (Bluesky, Mastodon, GitHub, Telegram bots, YouTube within a small quota, dev.to for articles). X is paid per request and blocks unsolicited replies through the API, Reddit is closing its public API (new requests ended 2026-10-31, full closure March 2027), LinkedIn, Threads, Instagram and TikTok allow posting to the person's own account but little or no listening without review, and Hacker News, Quora, Indie Hackers, Lobsters, Medium, Substack and Facebook groups have no usable write API at all.

### Cited Findings

| Network | Works at once for one developer on their own account | Read own posts and metrics | Read others, search, listen | Post | Reply or comment | Direct messages | Webhook or stream | Price | Main sources |
|---|---|---|---|---|---|---|---|---|---|
| X | Yes, after buying credits at console.x.com | Yes: owned reads $0.001 each; private metrics for own posts of the last 30 days | Yes, paid: recent search, full-archive search, filtered stream, $0.005 per post read | Yes: $0.015 per post, $0.20 if it contains a URL | Only when the original author mentioned or quoted the account ("summoned") on self-serve | Yes by endpoint ($0.015); guidelines allow only after the user wrote first | Filtered stream; Activity API webhooks billed per event | Pay per use; cap 3M post reads a month; Enterprise above | [pricing](https://docs.x.com/x-api/getting-started/pricing), [changelog](https://docs.x.com/changelog), [guidelines](https://docs.x.com/developer-guidelines) |
| Reddit | No new access: new public API requests closed 2026-10-31 | Only for apps approved earlier, until March 2027 | Same; afterwards commercial agreement or Devvit inside Reddit | Same | Same | Same | RSS ended 2026-11-13 | Free tier 100 queries a minute for approved non-commercial apps; commercial by contract, price unpublished | [TechCrunch](https://techcrunch.com/2026/09/30/reddit-is-killing-rss-feeds-ending-public-api-access-because-of-ai-bots/), [Hyperresearch](https://hyperresearch.ai/guides/reddit-api) |
| Hacker News | Yes for reading, no key | Public items and profile only; no private metrics | Yes: Firebase API and Algolia search, free | No API | No API | None | Firebase change notifications; RSS | Free | [HN API](https://github.com/HackerNews/API), [HN Search API](https://hn.algolia.com/api) |
| Product Hunt | Yes: developer token from the API dashboard | Public data | Yes, GraphQL read | Only "partial write access" on request | On request | None documented | None documented | Free, non-commercial only without permission; 6,250 complexity points per 15 min | [docs](https://api.producthunt.com/v2/docs), [rate limits](https://www.producthunt.com/v2/docs/rate_limits/headers) |
| LinkedIn | Yes for posting: "Share on LinkedIn" is self-service | No without approval (`r_member_social` restricted; analytics need Community Management API) | No search or listening API documented | Yes (`w_member_social`) | Yes on a known post (`w_member_social`) | None documented | Only in Community Management Standard tier | Free; limits unpublished | [getting access](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access), [posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api) |
| YouTube | Yes: Google Cloud project, default quota | Yes (Data API statistics; Analytics API for the owner) | Yes but `search.list` is limited to 100 calls a day | Video upload 100 a day | Comments: 50 units each of 10,000 a day | None | PubSubHubbub push for channel uploads; RSS | Free; more quota needs an audit | [quota costs](https://developers.google.com/youtube/v3/determine_quota_cost) |
| Bluesky | Yes, no registration or approval | Yes (public counts) | Yes: public search endpoint and full-network stream | Yes | Yes | Yes with an app password that has DM access (secondary source) | Firehose and Jetstream | Free | [rate limits](https://raw.githubusercontent.com/bluesky-social/bsky-docs/main/docs/advanced-guides/rate-limits.md) |
| Mastodon | Yes: `POST /api/v1/apps`, no approval | Yes (public counts) | Hashtag and public streams with a user token; full-text search depends on the server | Yes | Yes | Yes as `direct` visibility posts | SSE and WebSocket streaming | Free; 300 requests per 5 min | [rate limits](https://docs.joinmastodon.org/api/rate-limits/), [streaming](https://docs.joinmastodon.org/methods/streaming/) |
| Threads | Yes as a tester of your own Meta app | Yes (insights) | Keyword search returns only own posts until App Review passes | Yes: 250 per 24 h | Yes: 1,000 per 24 h | Not documented | Webhooks after review and business verification | Free | [overview](https://developers.facebook.com/docs/threads/overview), [keyword search](https://developers.facebook.com/docs/threads/keyword-search) |
| Instagram | Yes with a professional account at Standard Access | Yes (insights) | Hashtag search only: 30 hashtags per 7 days, needs a reviewed feature | Yes, media required: 100 per 24 h | Comment moderation on own media | Via Messenger Platform | Webhooks (not checked in detail) | Free | [overview](https://developers.facebook.com/docs/instagram-platform/overview) |
| TikTok | Partly: unaudited apps can post only privately | Own public videos (Display API) | No commercial listening API (Research API excludes commercial users) | Yes after audit; private-only before | Not documented | Not documented | Status webhooks for posting | Free | [content sharing guidelines](https://developers.tiktok.com/doc/content-sharing-guidelines) |
| Discord | Yes: bot in servers where an admin installed it | n/a | Only inside servers the bot is in | Yes | Yes | Not checked | Gateway events | Free; 50 requests a second | [rate limits](https://docs.discord.com/developers/topics/rate-limits), [gateway](https://docs.discord.com/developers/events/gateway) |
| Slack | Yes: app installed in a workspace | n/a | Only inside workspaces where installed; history reads throttled for non-Marketplace apps | Yes | Yes | Inside the workspace | Events API | Free | [rate limits](https://docs.slack.dev/apis/web-api/rate-limits) |
| Telegram | Yes: bot through BotFather | n/a | Bot sees only chats it is in; public post search exists only in the user (MTProto) API and is paid | Yes | Yes | Only after the user starts the chat | Updates by webhook or polling | Free | [bots](https://core.telegram.org/bots), [bots FAQ](https://core.telegram.org/bots/faq) |
| Stack Exchange | Yes for reading (official docs not opened) | Yes | Yes: search and tag feeds | Write needs an OAuth token with `write_access` (secondary source) | Same | None | Atom feeds | Free; 10,000 requests a day with a key (secondary source) | [apis.io summary](https://apis.io/rate-limits/stackexchange/stackexchange-rate-limits/) |
| GitHub | Yes: personal access token | Yes | Issue search 30 requests a minute; Discussions through GraphQL | Yes | Yes | None | Atom feeds (webhooks not checked) | Free; 5,000 requests an hour | [rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) |
| dev.to | Yes: API key | Yes, with analytics endpoints | Yes: list by tag, search | Articles yes | No comment-creation endpoint found | None | RSS | Free | [Forem API](https://developers.forem.com/api/v1) |
| Medium | No: no new integrations | No | RSS only | Legacy only | No | No | RSS | n/a | [API repo](https://github.com/Medium/medium-api-docs) |
| Substack | No publishing API | No | RSS only | No | No | No | RSS | n/a | [API terms](https://substack.com/api-tos) |
| Quora | No public API found | No | No | No | No | No | No | n/a | [vendor summary](https://lessie.ai/data-api/quora-api) |
| Indie Hackers | No official API or feed found | No | No | No | No | No | Unofficial feeds only | n/a | [unofficial feed](https://github.com/ahonn/ihrss) |
| Lobsters | Reading yes: public RSS and JSON | Public only | Tag and site feeds | No API documented | No | No | RSS | Free | [about](https://lobste.rs/about) |
| Facebook groups | No: Groups API removed 2024-04-22 | No | No | No | No | No | No | n/a | [Graph API v19 changelog](https://developers.facebook.com/docs/graph-api/changelog/version19.0) |

### Inferences
- The browser fallback is needed for: all Hacker News, Quora, Indie Hackers, Lobsters, Medium, Substack and Facebook group writing; unsolicited replies on X; reading the person's own LinkedIn posts and any LinkedIn listening; Reddit for any app without access granted before 2026-10-31 and for everyone after March 2027; public TikTok posting before an audit; any TikTok, Instagram or Threads listening beyond the narrow search features.
- Several of those networks state penalties for browser automation in the same pages that define the API limits (X: permanent suspension; LinkedIn: account restriction; Discord: account termination for automating user accounts; Telegram: accounts on unofficial clients are placed under observation). See each section.

### Gaps
- The table compresses; exact numbers and their sources are in the per-network sections below.

## X (Twitter)

### Takeaway
X is self-service and paid per request: an app signs up at console.x.com, buys credits, and pays $0.005 per post read, $0.015 per post created, and $0.20 per post that contains a URL. Since 2026-02-23 self-serve apps may reply through the API only when the original author mentioned or quoted the replying account, and likes, follows and quote posts were removed from self-serve in April 2026.

### Cited Findings
- **Access.** Sign up at console.x.com and create an app to get credentials; the page describes no approval step — [About the X API](https://docs.x.com/x-api/getting-started/about-x-api) (undated).
- **Price model.** "No subscriptions—pay only for what you use." Credits are bought upfront in the Developer Console and deducted per request; requests are blocked when the balance is negative or a spending limit is reached — [X API pricing](https://docs.x.com/x-api/getting-started/pricing) (undated).
- **Read prices per resource returned.** Post $0.005; User $0.010; DM event $0.010; Following/Followers $0.010; List, Space, Community, Note $0.005; Like, Mute, Block $0.001 — [X API pricing](https://docs.x.com/x-api/getting-started/pricing).
- **Owned reads.** The app owner's own data costs $0.001 per resource on endpoints such as `/2/users/{id}/tweets`, `/mentions`, `/followers`, when `{id}` is the authenticated owner — [X API pricing](https://docs.x.com/x-api/getting-started/pricing).
- **Write prices per request.** Post: Create $0.015; Post: Create (with URL) $0.200; Post: Create (summoned) $0.010; DM Interaction: Create $0.015; Interaction: Delete $0.010 — [X API pricing](https://docs.x.com/x-api/getting-started/pricing).
- **Other per-request prices listed in the same table.** Counts: Recent $0.005; Counts: All $0.010; Trends $0.010 — [X API pricing](https://docs.x.com/x-api/getting-started/pricing).
- **Cap and deduplication.** Pay-per-usage is capped at 3 million post reads per monthly billing cycle; above that an Enterprise plan is required. The same resource is charged once per 24-hour UTC window ("soft guarantee") — [X API pricing](https://docs.x.com/x-api/getting-started/pricing).
- **Credits and promotions.** New paying users can earn $20 in credits after saving a card and making a first purchase; a first auto-recharge can be matched up to $50 — [X API pricing](https://docs.x.com/x-api/getting-started/pricing); the changelog dates this to 2026-10-02 — [X changelog](https://docs.x.com/changelog).
- **Timeline from the official changelog.** 2025-10-20 pay-per-use pilot; 2026-02-06 "Today, we officially launched X API Pay-Per-Use pricing", "Public Utility Apps continue to receive free scaled access", "Recently active Legacy Free tier users receive a one-time $10 voucher", "Basic and Pro plans remain available, and existing subscribers can opt in to Pay-Per-Use"; 2026-04-16 pricing update effective 2026-04-20 (owned reads $0.001, post $0.015, post with URL $0.20) — [X changelog](https://docs.x.com/changelog).
- **End of Basic and Pro (secondary source only).** A vendor article updated 2026-12-22 says X announced the deprecation of legacy Basic ($200 a month) on 2026-05-21 with migration to pay-per-use after 2026-06-01, and of legacy Pro ($5,000 a month) on 2026-08-14 with migration after 2026-09-01, citing X developer forum topics 266305 and 273255 — [Blotato](https://www.blotato.com/blog/twitter-api-pricing). The forum topics returned HTTP 403 to the fetch tool — [topic 266305](https://devcommunity.x.com/t/266305), [topic 273255](https://devcommunity.x.com/t/273255). The current official pricing page lists no Free, Basic or Pro tier — [X API pricing](https://docs.x.com/x-api/getting-started/pricing).
- **Enterprise price.** Not published; the pricing page links to an interest form — [X API pricing](https://docs.x.com/x-api/getting-started/pricing). A figure of about $42,000 a month is described as "reported" by a vendor article — [Blotato](https://www.blotato.com/blog/twitter-api-pricing).
- **Authentication.** Per-app limits apply with a Bearer token (app-only); per-user limits apply with OAuth 1.0a or OAuth 2.0 user tokens — [X rate limits](https://docs.x.com/x-api/fundamentals/rate-limits) (undated).
- **Metrics.** `public_metrics` (impressions, likes, reposts, replies, quotes, bookmarks) for any post with a Bearer token; `non_public_metrics` and `organic_metrics` (URL clicks, profile clicks, engagements) only for the user's own posts with user context, and only for posts created in the last 30 days — [X metrics](https://docs.x.com/x-api/fundamentals/metrics) (undated).
- **Search and stream limits.** Recent search 450 per 15 min per app, 300 per 15 min per user, 100 results maximum, 512-character query; full-archive search 1 per second and 300 per 15 min per app, 500 results maximum; filtered stream 1 connection, 1,000 rules, 250 posts per second; mentions 450 per 15 min per app; user timeline 10,000 per 15 min per app — [X rate limits](https://docs.x.com/x-api/fundamentals/rate-limits).
- **Search behaviour change.** 2026-05-04: search endpoints moved to a new index and "retweets are no longer returned in keyword-based search results" — [X changelog](https://docs.x.com/changelog).
- **Posting limits.** `POST /2/tweets`: 10,000 per 24 hours per app, 100 per 15 min per user — [X rate limits](https://docs.x.com/x-api/fundamentals/rate-limits); the manage-posts page instead states 200 requests per 15 min per user and 300 per 3 hours — [Manage posts](https://docs.x.com/x-api/posts/manage-tweets/integrate). The two official pages disagree.
- **Reply restriction.** 2026-02-23: "Programmatic replies via `POST /2/tweets` are now only permitted" "when the original Post's author has 'summoned' the replier"; "Additional restrictions apply to programmatically @mentioning or quoting users"; "These changes affect self-serve tiers only — Enterprise access is not impacted" — [X changelog](https://docs.x.com/changelog). Summoning means the original author mentioned the replying account or quoted one of its posts; otherwise "the reply request will be rejected" — [Manage posts](https://docs.x.com/x-api/posts/manage-tweets/integrate).
- **Removed writes.** "Following, Likes, and Quote-Posts via the API have been removed from all self-serve tiers" (2026-04-16) — [X changelog](https://docs.x.com/changelog).
- **Direct messages.** Sending: 15 per 15 min and 1,440 per 24 hours per user; DM lookups 15 per 15 min — [X rate limits](https://docs.x.com/x-api/fundamentals/rate-limits). Guidelines: "Only after user DMs you first. Easy opt-out required." — [Developer guidelines](https://docs.x.com/developer-guidelines) (undated).
- **Webhooks.** Activity API events are billed per event delivered: $0.005 for `post.create`, `profile.update.*`, `trends.new`; $0.010 for `follow.*`, `dm.received`, `chat.received`; not billed for `post.delete`, `dm.sent` — [X API pricing](https://docs.x.com/x-api/getting-started/pricing). Keyword filtering for Activity API subscriptions was added 2025-10-27 and wider reply and mention coverage 2026-11-19 — [X changelog](https://docs.x.com/changelog).
- **Enforcement.** "No unsolicited @mentions. No identical cross-posting."; replies "Only if user engaged first. Max 1 reply per interaction."; "Likes must be directly initiated by the authenticated user."; "Deploying AI-generated replies that break these rules is a violation, even if the content itself is helpful."; "Violations can result in app suspension, API access revocation, or permanent account bans."; "Non-API automation (scraping, browser automation) results in permanent suspension." — [Developer guidelines](https://docs.x.com/developer-guidelines).

### Inferences
- At list prices, listening to 10,000 matching posts a month costs about $50, and publishing 100 posts costs $1.50 without links or $20 with links. A link inside a post multiplies its cost by about 13.
- The reply restriction means the API cannot be used for outreach replies to strangers on self-serve access; only original posts, replies to people who mentioned or quoted the account, and DMs to people who wrote first fit the published rules.
- Whether a reply to one's own post (a thread) counts as "summoned" is not stated in the two official pages read.

### Gaps
- X's own announcements of the Basic and Pro deprecations could not be opened (HTTP 403), so those dates rest on one vendor article and consistent third-party blogs.
- The X automation rules page at help.x.com returned HTTP 403; the developer guidelines page was used instead.
- No official page read gives the Enterprise price or the criteria for "Public Utility Apps".

## Reddit

### Takeaway
Reddit's public Data API is being closed: new access requests stopped on 2026-10-31, RSS ended on 2026-11-13, unregistered apps lose access from 2027-01-12, and remaining public access ends in March 2027. After that, outside access is by commercial agreement or by building a Devvit app that runs inside Reddit; a developer who did not already hold approved access cannot get it now. Every Reddit finding below comes from secondary sources, because Reddit's own pages could not be opened.

### Cited Findings
- **Announcement.** On 2026-09-30 Reddit announced that RSS support ends on November 13, that public API access ends in March 2027, and that approved third-party apps and bots must register by 2027-01-12 or lose access; public API users such as social listening tools and AI assistants "will need commercial deals with Reddit" — [TechCrunch, 2026-09-30](https://techcrunch.com/2026/09/30/reddit-is-killing-rss-feeds-ending-public-api-access-because-of-ai-bots/). TechCrunch links the official posts: [r/redditdev post](https://www.reddit.com/r/redditdev/comments/1wubcvf/moving_data_api_apps_to_the_developer_platform/) and [app registration](https://developers.reddit.com/app-registration) (neither could be opened).
- **Full timeline.** June 2026 unauthenticated `.json` endpoints shut down; August 2026 plan to move Data API apps to Devvit; 2026-09-30 schedule published with more than 14,000 apps and bots registered; 2026-10-31 new public API access requests no longer accepted; 2026-11-13 RSS ends; 2026-11-30 registration closes for the migration bounty; 2027-01-12 access starts closing for apps and users that have not registered or responded; March 2027 public API access closes for all remaining apps (no day given) — [PPC Land, 2026-10-04](https://ppc.land/reddit-to-halt-public-data-api-access-in-march-2027-as-14-000-apps-register/).
- **Official wording as quoted by a guide.** Reddit's changelog of 2026-10-08: "New requests for public API access will no longer be accepted."; "Remaining public API access ends." (March 2027) — [Hyperresearch, 2026-12-08](https://hyperresearch.ai/guides/reddit-api), which cites [Reddit changelog, 2026-10-08](https://support.reddithelp.com/hc/en-us/articles/54353370049684-Changelog-October-8-2026) (HTTP 403 to the fetch tool).
- **Approval rule.** Responsible Builder Policy, updated 2026-10-05: "You must request access and get explicit approval before accessing any Reddit data through our API." — [Hyperresearch](https://hyperresearch.ai/guides/reddit-api). The policy was introduced on 2025-11-11 with a stated aim of a 7-day turnaround on most tickets, per a mirror of the r/redditdev post — [mirror of r/redditdev, 2025-11-11](https://r.datuan.dev/r/redditdev/comments/1oug31u/introducing_the_responsible_builder_policy_new/nrxva1s/?context=3).
- **Limits.** Free limit "100 queries per minute (QPM) per OAuth client id", averaged over a window "currently 10 minutes", reported in `X-Ratelimit-Used`, `X-Ratelimit-Remaining` and `X-Ratelimit-Reset` headers; requests without OAuth are blocked; default User-Agents are drastically limited — [Hyperresearch](https://hyperresearch.ai/guides/reddit-api), citing the [Reddit Data API Wiki](https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki) (HTTP 403 to the fetch tool).
- **Price.** Data API Terms (effective 2023-06-19, revised 2026-07-20) say Reddit may charge fees at "rates to be determined at Reddit's sole discretion"; commercial use and research above the rate limits need "a separate agreement with Reddit"; the often-quoted $0.24 per 1,000 calls comes from 2023 press reports and no current Reddit page states it — [Hyperresearch](https://hyperresearch.ai/guides/reddit-api).
- **Who keeps access.** Partners with written agreements are exempt from the public cut-off (accessibility apps and mobile clients were cited as examples); moderation tools must move to Devvit — [PPC Land](https://ppc.land/reddit-to-halt-public-data-api-access-in-march-2027-as-14-000-apps-register/).
- **Devvit.** A TypeScript environment hosted by Reddit; Python is not on the roadmap; ported apps get external endpoints "that let a developer's server call into a Devvit app", app accounts, and (beta) triggers when the app's username is mentioned — [PPC Land](https://ppc.land/reddit-to-halt-public-data-api-access-in-march-2027-as-14-000-apps-register/). An app receives events only from subreddits where a moderator installed it — [EveryInfra, 2026-12-25](https://everyinfra.com/en/blog/reddit-january-12-2027-api-cutoff-devvit-python-migration) (vendor blog).
- **Posting as a user through Devvit.** Devvit "user actions" let an approved app submit posts and comments with `runAs: 'USER'`; approval is "on a per app, per API method basis" — [runAs User request form](https://docs.google.com/forms/d/e/1FAIpQLSe2Fzi0fwWSUFjzq-QMk7KYPHOj4lgiE1xOUWAymcJHLyYstA/viewform) and [Devvit docs mirror](https://context7.com/reddit/devvit-docs) (search-result summaries, not opened).
- **RSS.** "we'll stop supporting RSS feeds on November 13, 2026"; "If you use RSS for feeds outside of a community you moderate, there is no replacement" — [PPC Land](https://ppc.land/reddit-to-halt-public-data-api-access-in-march-2027-as-14-000-apps-register/). A vendor page reported subreddit RSS URLs returning HTTP 404 as of 2026-11-22 — [Data365 news, 2026-11-20](https://data365.co/news/reddit-data-api-shutdown-bounty-deadline).
- **Unauthenticated access.** Blocked when a guide's author tested it on 2026-12-07 — [Hyperresearch](https://hyperresearch.ai/guides/reddit-api).

### Inferences
- For a platform starting now with one user and no previously approved Reddit app, the official API is not obtainable: new requests closed on 2026-10-31. The remaining official routes are a commercial agreement or a Devvit app, and a Devvit app only sees subreddits where a moderator installed it, so it cannot do site-wide listening.
- Third-party Reddit data providers and keyword-alert services depend on the same access and may change or stop around the January and March 2027 dates.

### Gaps
- No Reddit-hosted page could be opened (403 or refused), so wording, dates and limits are taken from TechCrunch, PPC Land and guides that quote the official pages. They agree with each other on every date.
- Not established: whether a personal "script" app that was approved earlier keeps working until March 2027 without registering; what a commercial agreement costs; what gets an app or account suspended under the current terms; whether an outside server can trigger `runAs: 'USER'` actions through a Devvit external endpoint.

## Hacker News

### Takeaway
Hacker News has two free, keyless read APIs (the official Firebase API and the Algolia search API) and no API for submitting, commenting or voting. Listening is easy and free; every write has to go through the website.

### Cited Findings
- **Official API.** Base `https://hacker-news.firebaseio.com/v0/`; endpoints for items, users, `maxitem`, top, new, best, ask, show and job stories, and `updates`; only retrieval is documented; no authentication; "There is currently no rate limit." — [HackerNews/API](https://github.com/HackerNews/API) (undated; live check of `maxitem.json` returned 200).
- **Read-only by design.** The 2014 launch post says "Currently, it's read only, but we hope to improve it over time and may later enable access to private per-user data using OAuth." — [Y Combinator blog](https://www.ycombinator.com/blog/hacker-news-api).
- **Streaming.** Firebase supports change notifications and `updates` exposes changed items and profiles — [HackerNews/API](https://github.com/HackerNews/API).
- **Search.** The Algolia HN Search API offers `search` and `search_by_date` with `query`, `tags` and `numericFilters` on `created_at_i` — [HN Search API](https://hn.algolia.com/api); live check of `https://hn.algolia.com/api/v1/search_by_date?query=rss&tags=comment` returned 200 without a key.
- **Search limits.** A limit of 10,000 requests an hour per IP appears only in third-party client READMEs, not in official documentation — [hacker-news-api README](https://app.unpkg.com/hacker-news-api@2.0.0/files/README.md).
- **Feeds.** `https://news.ycombinator.com/rss` returned 200 — [HN RSS](https://news.ycombinator.com/rss). hnrss.org offers keyword feeds (`q=`), comment feeds, replies to a user, points and comment thresholds, in RSS, Atom and JSON Feed, built on the Algolia API — [hnrss docs](https://hnrss.github.io/).
- **Enforcement.** Requesting many pages quickly can get an IP address banned; asking for upvotes or comments is prohibited and "We penalize or ban submissions, accounts, and sites that break this rule"; some votes are dropped by anti-abuse software — [HN FAQ](https://news.ycombinator.com/newsfaq.html) (undated).

### Inferences
- Reading the person's own submissions and their points and comment counts works through the public item and user endpoints, since all HN data is public; there are no private analytics to fetch.

### Gaps
- No official statement on automated posting through the website was found in the FAQ.
- The Algolia rate limit is not officially documented.

## Product Hunt

### Takeaway
Product Hunt has a GraphQL API (v2) that any developer can use at once with a personal developer token, but it "must not be used for commercial purposes" without contacting Product Hunt, and write access is granted only case by case.

### Cited Findings
- **Access and auth.** Apps are registered in the API dashboard; OAuth authorization-code flow (PKCE with S256 for public clients), client-only tokens for public endpoints, and "a developer_token (does not expire, linked to your account) in the API dashboard" for simple scripts — [Product Hunt API docs](https://api.producthunt.com/v2/docs) (undated).
- **Commercial use.** "The Product Hunt API must not be used for commercial purposes."; business use requires contacting hello@producthunt.com — [Product Hunt API docs](https://api.producthunt.com/v2/docs).
- **Writing.** The API gives "partial write access" depending on the use case, needs the `public private write` scope, and must be requested from hello@producthunt.com — [Product Hunt API docs](https://api.producthunt.com/v2/docs).
- **Limits.** GraphQL endpoint: 6,250 complexity points per 15 minutes per application; other `/v2/*` endpoints: 450 requests per 15 minutes; HTTP 429 when exceeded — [Product Hunt rate limits](https://www.producthunt.com/v2/docs/rate_limits/headers) (read through a search result summary).
- **Enforcement.** "We reserve the right to rate-limit any application if we feel you are not following fair-use" — [Product Hunt API docs](https://api.producthunt.com/v2/docs).
- **Feed.** `https://www.producthunt.com/feed` returned 200 as Atom — [Product Hunt feed](https://www.producthunt.com/feed).

### Inferences
- Commenting on launches and posting products through the API should be treated as unavailable until Product Hunt grants write access for the specific use.

### Gaps
- The documentation page read does not list which mutations exist, nor any webhooks.

## LinkedIn

### Takeaway
A single developer can enable "Share on LinkedIn" by self-service and then post, comment and like as the signed-in member. Reading the member's own posts, their analytics, and anything about other members' posts needs LinkedIn approval, and the approved program (Community Management API) is open only to registered legal organizations.

### Cited Findings
- **Self-service permissions.** "Open Permissions are the only permissions that are available to all developers without special approval": `profile`, `email` (Sign in with LinkedIn using OpenID Connect) and `w_member_social` (Share on LinkedIn): "Post, comment and like posts on behalf of an authenticated member." — [Getting access to LinkedIn APIs](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access) (updated 2026-06-03).
- **Auth.** OAuth 2.0, member (3-legged) or application (2-legged) flows — [Getting access to LinkedIn APIs](https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access).
- **Reading own posts.** `r_member_social`: "Retrieve posts, comments, and likes on behalf of an authenticated member. This permission is restricted and is available to approved users only."; finding posts by author needs `r_member_social` for a person or `r_organization_social` for an organization — [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api) (updated 2026-05-13).
- **Analytics.** `r_member_postAnalytics` ("Retrieve analytics for your posts, including impressions, reactions, comments, and shares") and `r_member_profileAnalytics` belong to the Community Management API product — [Increasing access](https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access) (updated 2026-10-19). Third-party coverage found by search dates LinkedIn's announcement of the member post analytics API to 2025-07-08 and says vendors apply for access at no cost; the articles themselves were not opened — [PPC Land](https://ppc.land/linkedin-enables-third-party-analytics-access-with-new-member-post-api/), [Social Media Today](https://www.socialmediatoday.com/news/linkedin-provides-analytics-data-members-third-party-platforms/752638/).
- **Approval for the Community Management API.** "At this time, our Community Management APIs are only available to registered legal organizations for commercial use cases only."; a verified business email, legal name, address, website and privacy policy are required; "Personal email addresses won't pass the vetting process."; a rejected app cannot re-apply, a new app is needed — [Community Management App Review](https://learn.microsoft.com/en-us/linkedin/marketing/community-management-app-review) (updated 2026-02-11).
- **Tiers.** Development tier: "500 API calls for an app for 24 hrs", "100 API calls per member of an App for 24 hrs", no BATCH_GET calls, webhook push notifications disabled, and the integration must be completed within twelve months; Standard tier: "No restrictions", requires a screen recording of the app — [Increasing access](https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access).
- **Limits.** Limits are per 24 hours, reset at midnight UTC, at application and member level; "Standard rate limits are not published in documentation"; they are shown in the Developer Portal Analytics tab; admins are emailed at 75% of quota — [Rate limits](https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits) (updated 2025-08-20).
- **Writing details.** `POST https://api.linkedin.com/rest/posts` creates text, image, video, document, article, multi-image and poll posts; the API "does not support URL scraping for article post creation", so title, description and thumbnail must be supplied — [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api).
- **Enforcement.** LinkedIn does not permit "unauthorized third party software", naming crawlers, bots, browser plug-ins/extensions and AI agents that automate activity; "using unauthorized tools may result in a degraded user experience, restricted functionality, or account restriction" — [LinkedIn Help: prohibited software](https://www.linkedin.com/help/linkedin/answer/a1341387) (page says updated "3 weeks ago").
- **Lead time.** Restricted APIs "are evaluated on a case-by-case basis with no fixed timeline" — [Increasing access](https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access).

### Inferences
- With only self-service access the API ends right after publishing: the platform can submit an approved post or comment but cannot read it back, read its performance, or search for conversations. Those need either Community Management API approval (organization only) or the browser.
- No documented endpoint searches other members' posts by keyword, so LinkedIn listening is not available through the official API at any tier described in the pages read.

### Gaps
- The pages read do not mention any messaging (DM) API open to ordinary apps; documentation is silent.
- No price is stated for any tier; the pages describe approval, not fees.

## YouTube

### Takeaway
The YouTube Data API is free and self-service through a Google Cloud project, with a default quota that since 2026-06-01 is split into 100 searches a day, 100 uploads a day, and 10,000 units a day for everything else. Comments cost 50 units each, so the default quota allows about 200 comments a day and very limited keyword search.

### Cited Findings
- **Default quota.** "10,000 units per day combined for all other endpoints", plus 100 `search.list` calls and 100 `videos.insert` calls — [Quota costs](https://developers.google.com/youtube/v3/determine_quota_cost) (undated).
- **Costs.** `videos.list`, `channels.list`, `commentThreads.list`, `comments.list`, `playlistItems.list`: 1 unit; `commentThreads.insert`: 50; `comments.insert`: 50; captions insert 400 — [Quota costs](https://developers.google.com/youtube/v3/determine_quota_cost).
- **When the split began.** 2026-06-01: "API calls to the `videos.insert` and `search.list` methods will be charged to their own respective quota buckets."; 2025-12-04: upload cost fell from about 1,600 units to about 100 — [Revision history](https://developers.google.com/youtube/v3/revision_history).
- **More quota.** Requires the "YouTube API Services - Audit and Quota Extension Form" and a completed compliance audit; lead time and fees are not stated; YouTube also conducts periodic audits — [Quota and compliance audits](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits) (undated).
- **Unverified projects.** Since 2026-11-02, videos uploaded via `videos.insert` from unverified projects are no longer forced to private — [Revision history](https://developers.google.com/youtube/v3/revision_history).
- **Analytics.** The YouTube Analytics API supports targeted queries and the Reporting API bulk reports for channel owners and content owners — [YouTube Analytics and Reporting APIs](https://developers.google.com/youtube/analytics) (undated).
- **Push.** PubSubHubbub: subscribe at `https://pubsubhubbub.appspot.com/subscribe` to topic `https://www.youtube.com/xml/feeds/videos.xml?channel_id=CHANNEL_ID`; notifications fire on upload and on title or description change — [Push notifications](https://developers.google.com/youtube/v3/guides/push_notifications).
- **Feed.** `https://www.youtube.com/feeds/videos.xml?channel_id=…` returned 200 — [YouTube channel feed](https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw).
- **Community posts.** A `posts` resource entered a pilot limited to approved launch partners on 2026-11-16, with general availability planned for 2027 — [Revision history](https://developers.google.com/youtube/v3/revision_history).

### Inferences
- Listening by keyword is capped at 100 searches a day per project, so comment monitoring has to work from known channels or videos (1 unit per list call) rather than broad search.
- There is no direct-message capability in the pages read.

### Gaps
- OAuth scopes and the exact metrics of the Analytics API were not on the overview page read.
- The page read does not state what triggers suspension of an API project beyond failing an audit.

## Bluesky

### Takeaway
Bluesky is the most open network: no app registration or approval, free reading, posting and replying, a public search endpoint, and a full-network stream. The only limits are generous rate limits on the hosting server.

### Cited Findings
- **Write limits.** 5,000 points an hour and 35,000 points a day per account; create = 3 points, update = 2, delete = 1 — [Bluesky rate limits](https://raw.githubusercontent.com/bluesky-social/bsky-docs/main/docs/advanced-guides/rate-limits.md) (undated).
- **Request limits on Bluesky-hosted servers.** 3,000 requests per 5 minutes per IP; `createSession` 30 per 5 minutes and 300 a day per account; HTTP 429 when exceeded — [Bluesky rate limits](https://raw.githubusercontent.com/bluesky-social/bsky-docs/main/docs/advanced-guides/rate-limits.md).
- **Public reading.** The AppView hosts `api.bsky.app` and `public.api.bsky.app` do not need authentication and have "generous" limits — [Bluesky rate limits](https://raw.githubusercontent.com/bluesky-social/bsky-docs/main/docs/advanced-guides/rate-limits.md).
- **Search, live check.** `https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=…` returned 200 without authentication on 2026-12-25 — [api.bsky.app search](https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=rss&limit=1); the same call on `public.api.bsky.app` returned 403 — [public.api.bsky.app search](https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=rss&limit=1). Developers have reported the 403 on the public host since 2025 — [bsky-docs issue 332](https://github.com/bluesky-social/bsky-docs/issues/332).
- **Posting and replying.** `com.atproto.repo.createRecord` with collection `app.bsky.feed.post`, authorized with a session access token; a reply carries `root` and `parent` references; links and mentions are `facets` with byte offsets — [Bluesky posts guide](https://raw.githubusercontent.com/bluesky-social/bsky-docs/main/docs/advanced-guides/posts.md) (undated).
- **Stream.** Jetstream is a "Full-network archive, replay, and streaming service for atproto" — [Jetstream](https://github.com/bluesky-social/jetstream).
- **Direct messages.** Chat endpoints (`chat.bsky.convo.*`) work with an app password only if DM access was granted when the password was created — [atproto Python SDK docs](https://atp.readthedocs.io/en/latest/dm.html) (third-party library documentation).
- **Feed.** `https://bsky.app/profile/<handle>/rss` returned 200 — [Bluesky profile RSS](https://bsky.app/profile/bsky.app/rss).

### Inferences
- Keyword listening can be done either by polling search or by filtering the full-network stream locally, at no charge.

### Gaps
- The official documentation site now redirects to bsky.network and rendered empty in the fetch tool, so the firehose and OAuth pages were not read; findings rely on the documentation source files on GitHub.
- No page read describes what gets an account or app suspended.

## Mastodon

### Takeaway
Each Mastodon server exposes the same free API with no approval: an app registers itself with one call and can read, post, reply and stream. Full-text search of posts depends on the server's configuration.

### Cited Findings
- **Access.** `POST /api/v1/apps` returns `client_id` and `client_secret`; no approval step is mentioned — [Obtaining client app access](https://docs.joinmastodon.org/client/token/).
- **Limits (defaults).** "All endpoints and methods can be called 300 times within 5 minutes" per account and per IP; media uploads 30 per 30 minutes; status deletion 30 per 30 minutes — [Mastodon rate limits](https://docs.joinmastodon.org/api/rate-limits/).
- **Search.** `GET /api/v2/search`; status search depends "on an ElasticSearch backend being present" and "full text search is not available to unauthenticated users"; accounts and hashtags are always searchable; maximum 40 results per category — [Mastodon search](https://docs.joinmastodon.org/methods/search/).
- **Streaming.** Streams for user, notifications, public, local, remote, hashtag, list and direct; since 4.2.0 public, hashtag and list streams "require a User token"; available as server-sent events and WebSocket — [Mastodon streaming](https://docs.joinmastodon.org/methods/streaming/).
- **Posting.** `POST /api/v1/statuses` with a user token and `write:statuses`; `in_reply_to_id` for replies; `visibility` of `public`, `unlisted`, `private` or `direct`; `Idempotency-Key` header; `scheduled_at` — [Mastodon statuses](https://docs.joinmastodon.org/methods/statuses/).
- **Feeds.** `https://mastodon.social/@Mastodon.rss` and `https://mastodon.social/tags/opensource.rss` returned 200 — [account RSS](https://mastodon.social/@Mastodon.rss), [tag RSS](https://mastodon.social/tags/opensource.rss).

### Inferences
- Network-wide keyword listening is not possible from one server's API; coverage is limited to what that server has seen, and hashtag streams are the dependable route.

### Gaps
- Enforcement is set by each server's own rules; the API documentation is silent on it.

## Threads

### Takeaway
The Threads API is free and usable at once for the developer's own profile when added as a tester of their own Meta app. It supports posting (250 per 24 hours), replying (1,000 per 24 hours) and insights; keyword search exists but returns only the user's own posts until the app passes App Review.

### Cited Findings
- **Access.** Create a Meta app with the Threads use case and add Threads testers; testers can grant permissions at any time; for other users each permission "must first be approved through the App Review process" — [Threads get started](https://developers.facebook.com/docs/threads/get-started).
- **Tokens.** Short-lived tokens last 1 hour, long-lived tokens 60 days and can be refreshed — [Threads get started](https://developers.facebook.com/docs/threads/get-started).
- **Limits.** "Threads profiles are limited to 250 API-published posts within a rolling 24-hour period."; 1,000 replies; 100 deletions — [Threads overview](https://developers.facebook.com/docs/threads/overview).
- **Upcoming restriction.** "Starting March 22, 2027, only public 18+ profiles will be able to use the Threads API." — [Threads overview](https://developers.facebook.com/docs/threads/overview).
- **Keyword search.** `GET https://graph.threads.com/v1.0/keyword_search` with `threads_keyword_search`; 2,200 queries per rolling 24 hours; `search_type` TOP or RECENT; without app review the search runs only on posts owned by the authenticated user, and after approval public posts are searchable — [Threads keyword search](https://developers.facebook.com/docs/threads/keyword-search).
- **Insights.** Per post: views, likes, replies, reposts, quotes, shares; per profile: views, likes, replies, reposts, quotes, clicks, followers_count, follower_demographics (needs 100 followers); own posts only — [Threads insights](https://developers.facebook.com/docs/threads/insights).
- **Webhooks.** Replies, mentions, publish and delete events; require Live mode or advanced access, granted permissions and a verified business — [Threads webhooks](https://developers.facebook.com/docs/threads/webhooks).

### Inferences
- For a single test user, publishing, replying and reading performance work without review; listening to other people's conversations does not, until App Review approves `threads_keyword_search`.

### Gaps
- No Threads API page for direct messages was found; documentation appears silent.
- App Review lead time is not stated in the pages read.

## Instagram

### Takeaway
The Instagram API works only for professional (business or creator) accounts. At Standard Access it serves accounts the developer owns without review and allows publishing media posts (100 per 24 hours), comment moderation and insights; listening is limited to hashtag search, 30 hashtags per 7 days, behind a reviewed feature.

### Cited Findings
- **Who and how.** App users need a professional account; three setups exist (Instagram Login, Facebook Login, and Unified Login recommended for new integrations) — [Instagram platform overview](https://developers.facebook.com/docs/instagram-platform/overview).
- **Access levels.** Standard Access is the default and is sufficient "if your app only serves accounts you own or manage"; Advanced Access requires App Review and Business Verification — [Instagram platform overview](https://developers.facebook.com/docs/instagram-platform/overview).
- **Capabilities.** Comment moderation (get, reply, delete, hide, enable or disable comments), content publishing (images, videos, reels, carousels), insights, mentions, messaging through the Messenger Platform, hashtag search (not with Instagram Login), business discovery — [Instagram platform overview](https://developers.facebook.com/docs/instagram-platform/overview). The publishing guide also lists a `STORIES` media type — [Content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing).
- **Publishing limit.** "Instagram accounts are limited to 100 API-published posts within a 24-hour moving period."; the carousel section of the same page says 50; every example needs an image or video, so text-only posts are not shown — [Content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing).
- **Hashtag search.** "You can query a maximum of 30 unique hashtags within a 7 day period."; requires the `Instagram Public Content Access` feature — [IG hashtag search](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-hashtag-search).
- **Rate limit.** "Calls within 24 hours = 4800 × Number of Impressions"; Conversations API 2 calls a second — [Instagram platform overview](https://developers.facebook.com/docs/instagram-platform/overview).

### Inferences
- There is no keyword search and no way to comment on other accounts' posts in the pages read; the API is built for managing one's own account.

### Gaps
- Insight metric names, webhook details and enforcement triggers were not read.

## TikTok

### Takeaway
TikTok's posting API is free but gated by an audit: until the app passes, every post is private, at most 5 users can post in 24 hours, and the guidelines say the app should not be limited to internal use. There is no commercial listening API; the Research API excludes commercial users.

### Cited Findings
- **Posting access.** Register an app, add the Content Posting API, enable Direct Post and request `video.publish`; "Until your app passes the Content Posting API audit, every direct post is restricted to private viewing." — [Content Posting API get started](https://developers.tiktok.com/doc/content-posting-api-get-started).
- **Unaudited limits.** "Unaudited API Clients can allow up to 5 users to post in a 24 hour window."; "Unaudited API Clients can only post contents in `SELF_ONLY` viewership."; accounts must be private at posting time — [Content sharing guidelines](https://developers.tiktok.com/doc/content-sharing-guidelines).
- **Per-creator cap.** "typically around 15 posts per day/ creator account", shared across all Direct Post clients — [Content sharing guidelines](https://developers.tiktok.com/doc/content-sharing-guidelines).
- **Rules.** No added brand names, logos, watermarks, promotional text or links on shared content; no copying of content from other platforms; the app should not be limited to test or internal use — [Content sharing guidelines](https://developers.tiktok.com/doc/content-sharing-guidelines).
- **Own videos.** `POST https://open.tiktokapis.com/v2/video/list/` with scope `video.list` returns the authorizing user's public videos, 20 per page — [Video list](https://developers.tiktok.com/doc/tiktok-api-v2-video-list).
- **Limits.** `/v2/user/info/`, `/v2/video/query/`, `/v2/video/list/`: 600 requests in a one-minute sliding window; HTTP 429 `rate_limit_exceeded` — [TikTok rate limits](https://developers.tiktok.com/doc/tiktok-api-v2-rate-limit).
- **Research API.** Creators, advertisers and commercial users are not eligible; 1,000 requests and up to 100,000 records a day — [Research API FAQ](https://developers.tiktok.com/doc/research-api-faq).

### Inferences
- For a single-user test platform, API posts stay private and the audit expects a broadly available product, so public posting needs either an audit or the browser.

### Gaps
- Audit lead time is not stated. No API for commenting or direct messages appears in the pages read. Metric field names for videos were not on the page read.

## Discord

### Takeaway
Discord's API is free and works through bot accounts that a server administrator must install; a bot can read, search and post only inside those servers. Automating a normal user account is prohibited and can end the account.

### Cited Findings
- **Limits.** "All bots can make up to 50 requests per second to our API."; invalid requests (401, 403, 429) are limited to "10,000 per 10 minutes", after which the IP is temporarily restricted — [Discord rate limits](https://docs.discord.com/developers/topics/rate-limits).
- **Message content.** `MESSAGE_CONTENT`, `GUILD_MEMBERS` and `GUILD_PRESENCES` are privileged intents; "Apps with fewer than 10,000 users can access privileged intents by enabling them in the Developer Portal."; larger apps need review; without the intent, message content is empty except in DMs with the app, messages that mention it, and its own messages — [Discord gateway](https://docs.discord.com/developers/events/gateway).
- **Sessions.** "Clients are limited to 1000 `IDENTIFY` calls to the websocket in a 24-hour period."; exceeding it resets the bot token — [Discord gateway](https://docs.discord.com/developers/events/gateway).
- **Posting.** `POST /channels/{channel.id}/messages` needs `SEND_MESSAGES`; replies use `message_reference`; content up to 2,000 characters — [Discord message resource](https://docs.discord.com/developers/resources/message).
- **Search.** `GET /guilds/{guild.id}/messages/search` needs `READ_MESSAGE_HISTORY`, is restricted by the `MESSAGE_CONTENT` intent, returns 202 while a server is not yet indexed, 25 results per call — [Discord message resource](https://docs.discord.com/developers/resources/message); documentation for bots was added on 2026-03-19 — [Discord change log](https://docs.discord.com/developers/change-log) (via search result).
- **Enforcement.** Using a user token in any application ("Selfbot") or any automation of the account "may result in account suspension or termination" — [Discord safety: tips against spam and hacking](https://discord.com/safety/360044104071-Tips-against-spam-and-hacking) (via search result).

### Inferences
- Listening in a community server the person merely belongs to is not possible through the API unless that server's administrators add the bot; the fallback would be automating the user account, which Discord says can end the account.

### Gaps
- The English self-bot help article returned HTTP 403; the policy wording comes from Discord's safety page and translated versions.

## Slack

### Takeaway
Slack's API is free and works only inside workspaces where the app is installed. Apps created after 2025-05-29 that are not in the Slack Marketplace and not internal are limited to one history request a minute returning 15 messages.

### Cited Findings
- **Tiers.** Tier 1: 1+ a minute; Tier 2: 20+; Tier 3: 50+; Tier 4: 100+; posting is about one message a second per channel — [Slack rate limits](https://docs.slack.dev/apis/web-api/rate-limits).
- **History limit.** For `conversations.history`, non-Marketplace apps installed outside their own organization get Tier 1 (1 request a minute) and a maximum `limit` of 15; "These limits apply to apps created after May 29, 2025, and to new installs of older apps after that date."; internal apps and Marketplace apps keep Tier 3 and 999 — [conversations.history](https://docs.slack.dev/reference/methods/conversations.history).
- **Terms change.** 2025-05-29: the Marketplace is the only appropriate channel for commercially distributing apps built on Slack APIs; effective immediately for new apps and 2025-06-30 for existing apps — [Slack changelog 2025-05-29](https://docs.slack.dev/changelog/2025/05/29/tos-updates).
- **Search.** `search.messages` needs a user token with `search:read`, Tier 2, and is labelled a legacy method in favour of the Real-time Search API — [search.messages](https://docs.slack.dev/reference/methods/search.messages).
- **Events.** Events are delivered to an HTTP URL or over Socket Mode for channels and DMs the app is party to; 30,000 deliveries per workspace per app per 60 minutes — [Slack Events API](https://docs.slack.dev/apis/events-api/).

### Inferences
- A platform that connects to community workspaces it does not own is an "unlisted" app unless each workspace builds it as an internal app, so listening runs at one request a minute per channel.

### Gaps
- Enforcement beyond rate limiting was not read.

## Telegram

### Takeaway
Telegram bots are free and immediate but cannot start conversations and see only the chats they were added to. The separate user-account API (MTProto) can search public posts, at a cost in Stars, and accounts using it through unofficial clients are watched and can be banned.

### Cited Findings
- **Bots.** Created through @BotFather; the bot platform "is free for both users and developers"; "Bots can't start conversations with users." — [Telegram bots](https://core.telegram.org/bots).
- **Group visibility.** Privacy mode is on by default: a bot receives commands addressed to it and replies to its messages; admin bots receive all messages; bots do not see other bots' messages — [Bot features](https://core.telegram.org/bots/features).
- **Limits.** No "more than one message per second" in a single chat; no "more than 20 messages per minute" in a group; no "more than about 30 messages per second" in bulk; paid broadcasts allow "up to 1000 messages per second" at 0.1 Stars per message above the free rate and need 100,000 Stars and 100,000 monthly active users — [Bots FAQ](https://core.telegram.org/bots/faq).
- **User API access.** `api_id` and `api_hash` from my.telegram.org; "each number can only have one api_id connected to it" — [Obtaining api_id](https://core.telegram.org/api/obtaining_api_id).
- **User API enforcement.** "all accounts that log in using unofficial Telegram API clients are automatically put under observation"; using the API "for flooding, spamming, faking subscriber and view counters of channels" means the account "will be banned forever" — [Obtaining api_id](https://core.telegram.org/api/obtaining_api_id).
- **Search.** `messages.searchGlobal` searches the user's chats; `channels.searchPosts` searches public channel posts globally; "Premium users get a free amount of searches, after which each search costs a certain amount of stars" — [Telegram search API](https://core.telegram.org/api/search).

### Inferences
- Keyword listening across public Telegram channels is available only through the user-account API and is metered; the Bot API cannot do it.

### Gaps
- The Stars price per search and the free quota are not stated on the page read.

## Stack Exchange

### Takeaway
Stack Exchange has a long-standing free API with search and, with an OAuth token, writing. Its documentation site could not be opened, so the limits below come from secondary summaries.

### Cited Findings
- **Limits (secondary).** 300 requests a day without a key; 10,000 a day with a registered key; a hard limit of 30 requests a second per IP; a `backoff` field that must be obeyed; throttle violations return an error — [apis.io Stack Exchange rate limits](https://apis.io/rate-limits/stackexchange/stackexchange-rate-limits/).
- **Writing (secondary).** The `write_access` scope lets an app vote, post, comment, flag and accept on the user's behalf; write calls need an OAuth access token, not only the key — [apis.io Stack Exchange access tokens](https://apis.io/apis/stackexchange/stackexchange-access-tokens-api/).
- **Official reference.** The v2.3 documentation is at [api.stackexchange.com/docs](https://api.stackexchange.com/docs) (not opened; the fetch tool refused the domain).
- **Feeds.** `https://stackoverflow.com/feeds/tag/python` returned 200 as Atom — [Stack Overflow tag feed](https://stackoverflow.com/feeds/tag/python).

### Inferences
- Tag feeds plus the search API cover listening; the person's own answers and their scores are public data.

### Gaps
- Official text on throttles, write limits, app registration and enforcement was not read. No 2025 or 2026 change announcement for the public API was found.

## GitHub (issues and Discussions)

### Takeaway
GitHub's API is free and immediate with a personal access token: issues and comments through REST, Discussions through GraphQL, and issue search at 30 requests a minute. Content creation is limited to about 80 requests a minute and 500 an hour, and the acceptable use policy bars bulk promotional content in issues.

### Cited Findings
- **Primary limits.** 60 requests an hour unauthenticated; 5,000 an hour for personal access tokens and apps acting for a user; 15,000 for apps owned by an Enterprise Cloud organization — [REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api).
- **Secondary limits.** 100 concurrent requests; 900 points a minute for REST and 2,000 for GraphQL; "no more than 80 content-generating requests per minute and 500 per hour"; "Continuing to make requests while you are rate limited may result in the banning of your integration." — [REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api).
- **Search.** 30 requests a minute authenticated, 10 unauthenticated; up to 1,000 results per search; issues and pull requests, code, commits, repositories, users are searchable; Discussions are not a REST search endpoint — [REST search](https://docs.github.com/en/rest/search/search).
- **Comments.** `POST /repos/{owner}/{repo}/issues/{issue_number}/comments`; "This endpoint triggers notifications."; "Creating content too quickly using this endpoint may result in secondary rate limiting." — [Issue comments](https://docs.github.com/en/rest/issues/comments).
- **Discussions.** GraphQL queries for discussions and comments, mutations `createDiscussion`, `addDiscussionComment`, `updateDiscussion`, `markDiscussionCommentAsAnswer`; tokens need `public_repo` for public repositories — [GraphQL for Discussions](https://docs.github.com/en/graphql/guides/using-the-graphql-api-for-discussions).
- **Enforcement.** The policy bars "automated excessive bulk activity and coordinated inauthentic activity"; users may not post "monetized or excessive bulk content in issues"; GitHub may take "account suspension, account termination, or removal of content" — [GitHub Acceptable Use Policies](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies).
- **Feeds.** `https://github.com/torvalds/linux/commits/master.atom` returned 200 — [GitHub Atom feed](https://github.com/torvalds/linux/commits/master.atom).

### Inferences
- GitHub is fully covered by the API; no browser fallback is needed for reading, searching or posting.

### Gaps
- Webhook documentation was not read; webhooks require repository or organization admin rights, which was not verified here.

## dev.to (Forem)

### Takeaway
The Forem API is free with a personal API key and covers creating and updating articles, listing and searching articles, and analytics for the author's own articles. No endpoint for creating comments was found.

### Cited Findings
- **Auth.** "All endpoints can be accessed with the 'api-key' header and a accept header, but some of them are accessible publicly without authentication." — [Forem API v1](https://developers.forem.com/api/v1).
- **Articles.** `POST /api/articles`, `PUT /api/articles/{id}`, `GET /api/articles` (filters `tag`, `tags`, `username`, `top`), `GET /api/articles/search`, `GET /api/articles/latest`, `GET /api/articles/me` with `/published`, `/unpublished`, `/all` — [Forem API v1](https://developers.forem.com/api/v1).
- **Analytics.** `/api/analytics/totals` ("aggregated lifetime stats (views, reactions, comments) for articles"), `/historical`, `/past_day`, `/referrers` — [Forem API v1](https://developers.forem.com/api/v1).
- **Comments.** Only `GET /api/comments` and `GET /api/comments/{id}`; no POST for comments — [Forem API v1](https://developers.forem.com/api/v1).
- **Live checks.** `https://dev.to/api/articles?tag=webdev` returned 200 without a key; `https://dev.to/feed` and `https://dev.to/feed/tag/webdev` returned 200 — [dev.to API](https://dev.to/api/articles?tag=webdev&per_page=1), [dev.to tag feed](https://dev.to/feed/tag/webdev).

### Inferences
- Publishing articles and reading their performance is fully covered; commenting on other people's articles needs the browser.

### Gaps
- Rate limits, webhooks and where to generate a key were not in the parts of the page read (the last third of the page was not read).

## Medium

### Takeaway
Medium's API is closed to new integrations and was only ever able to create posts. Reading is possible through RSS feeds only.

### Cited Findings
- **Status.** The repository was "archived by the owner on Mar 2, 2023"; "The Medium API is no longer supported. We do not recommend using it."; "We don't allow any new integrations with our API." — [Medium API docs](https://github.com/Medium/medium-api-docs).
- **Scope when it worked.** Get the user's profile, list publications, create a post under the user or a publication, upload an image; no endpoints for reading posts, comments or statistics — [Medium API docs](https://github.com/Medium/medium-api-docs).
- **Feed.** `https://medium.com/feed/tag/programming` returned 200 — [Medium tag feed](https://medium.com/feed/tag/programming).

### Inferences
- All Medium writing, responding and statistics need the browser.

### Gaps
- Whether integration tokens can still be created in account settings was not confirmed; Medium's help page returned HTTP 403.

## Substack

### Takeaway
Substack's only official API, covered by terms dated 2026-01-08, returns public profile and publication metadata. There is no official API for publishing posts or Notes, commenting, or reading statistics; publications expose an RSS feed.

### Cited Findings
- **Scope.** The API returns "certain information that is publicly available on creators' public profiles or publications" such as name, LinkedIn URL, subscriber count, bestseller status, profile and publication URLs — [Substack Developer API Terms](https://substack.com/api-tos) (last updated 2026-01-08).
- **Limits and termination.** Use is "subject to rate limits, quotas, and other technical restrictions as determined by Substack in its sole discretion"; "Substack may suspend or terminate your access to the API immediately, with or without notice." — [Substack Developer API Terms](https://substack.com/api-tos).
- **No write surface (secondary).** The official API is described as a lookup of public profiles by LinkedIn handle, with no publishing or Notes endpoints — [apis.io Substack](https://apis.io/providers/substack/).
- **Feed.** `https://on.substack.com/feed` returned 200 — [Substack publication feed](https://on.substack.com/feed).

### Inferences
- Publishing, Notes and comments need the browser; listening to named publications works through their feeds.

### Gaps
- The support article with the technical documentation was not opened; one analysis reported it returning 404 in September 2026.

## Quora

### Takeaway
No official public API for Quora questions and answers was found; the only developer API from the company is for its Poe AI product.

### Cited Findings
- **No Q&A API (secondary, vendor page).** "Quora does not offer a public developer REST API for searching questions, listing topics, or bulk-exporting answers." — [lessie.ai Quora API page](https://lessie.ai/data-api/quora-api).
- **Poe API.** Quora's Poe released a developer API in July 2025 for access to AI models, unrelated to Q&A content — [TechCrunch, 2025-07-31](https://techcrunch.com/2025/07/31/quoras-poe-is-releasing-an-api-for-developers-to-easily-access-a-boquet-of-models).
- **Third-party coverage.** Brand24 lists Quora among its monitored sources — [Brand24 pricing](https://brand24.com/prices/).

### Inferences
- All Quora reading and writing by the platform would go through the browser or a listening vendor.

### Gaps
- No Quora-hosted developer documentation exists to cite; the absence is reported by secondary sources only.

## Indie Hackers

### Takeaway
No official API or official RSS feed for Indie Hackers was found; community-built feeds exist.

### Cited Findings
- **Unofficial feeds.** A community project publishes an RSS feed for Indie Hackers — [ihrss](https://github.com/ahonn/ihrss); a feed service says the site has no feed of its own and builds one from the homepage — [Feeder](https://feeder.co/discover/5a957d40f0/indiehackers-com).
- **Live check.** `https://www.indiehackers.com/feed.xml` returned HTTP 403 — [Indie Hackers feed.xml](https://www.indiehackers.com/feed.xml).
- **Third-party coverage.** Syften lists Indie Hackers among monitored communities — [Syften](https://syften.com/).

### Inferences
- Reading and writing need the browser or a listening vendor.

### Gaps
- An API directory lists an "Indie Hackers API" with key authentication, but no official documentation was found to confirm it — [apis.io Indie Hackers](https://apis.io/providers/indie-hackers/).

## Lobsters

### Takeaway
Lobsters offers public RSS feeds and working, undocumented JSON endpoints for reading, and no write API. Membership is by invitation and self-promotion is expected to stay under a quarter of a member's activity.

### Cited Findings
- **Feeds.** "Per-tag, multi-tag and site-wide RSS feeds are available to the public." — [Lobsters about](https://lobste.rs/about). Live checks: `https://lobste.rs/rss`, `https://lobste.rs/t/programming.rss` and `https://lobste.rs/hottest.json` returned 200 — [Lobsters hottest.json](https://lobste.rs/hottest.json).
- **Rules.** Registration depends on invitations; "self-promo should be less than a quarter of one's stories and comments in the last year"; new users in their first 70 days "are not allowed to submit self-promo"; disruptive users "will be banned absolutely" — [Lobsters about](https://lobste.rs/about).

### Inferences
- Any posting would be manual or through the browser, and the account must first be invited.

### Gaps
- The JSON endpoints are not described on the about page; no official statement on bots or request limits was found.

## Facebook groups

### Takeaway
There is no API for Facebook groups: Meta deprecated the Groups API in Graph API v19.0 and removed it from all versions on 2024-04-22.

### Cited Findings
- **Deprecation.** v19.0 was released on 2024-01-23; the Groups change "Applies to v19.0. Will apply to all versions April 22, 2024."; removed items: `publish_to_groups`, `groups_access_member_info`, the Groups API feature, and group admins' ability to install apps on a group — [Graph API v19.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version19.0).
- **Announcement.** "The Facebook Groups API is deprecated in v19 and in 90 days will be removed from all versions." — [Meta developer blog, 2024-01-23](https://developers.facebook.com/blog/post/2024/01/23/introducing-facebook-graph-and-marketing-api-v19/).
- **Third-party coverage.** KWatch says it monitors public Facebook groups (not private ones) — [KWatch pricing](https://kwatch.io/pricing).

### Inferences
- Reading and posting in groups is possible only through the browser signed in as the person.

### Gaps
- Enforcement against browser automation on Facebook was not researched.

## Third-party listening services and data providers

### Takeaway
Keyword-alert services for Reddit and Hacker News start free (F5Bot) and at about $19 to $30 a month for multi-network coverage (KWatch, Syften); broader social listening runs from $49 a month (Awario) to $159 to $249 a month (Octolens, Brand24). Pay-per-request data providers cost roughly $1 to $2 per 1,000 requests. One X data reseller shut down on 2026-12-19, and Reddit coverage across all of them is exposed to Reddit's 2027 closure.

### Cited Findings
- **F5Bot.** Monitors Reddit, Hacker News and Lobsters "every few minutes". Free: $0, email alerts. Silver: $12.99 a month, 20 keywords. Gold: $49.99 a month, 200 keywords, RSS and JSON feeds, AI filtering, Slack and Discord. Enterprise on request — [F5Bot](https://f5bot.com/).
- **Syften.** Monitors Reddit, X, Indie Hackers, Hacker News, GitHub, Product Hunt, Stack Exchange, forums, Lobsters, dev.to, YouTube, Bluesky, Mastodon and more. Entry $29.95 a month (3 filters, 100 results a day, API access); Standard $49.95 (20 filters, Slack, AI filtering; X and YouTube as paid add-ons); PRO $119.95 (100 filters, webhooks, MCP). Reddit alerts arrive in about 2 minutes (median), X within 5 minutes. 14-day trial — [Syften](https://syften.com/).
- **KWatch.** Reddit, X, LinkedIn, Hacker News, YouTube and public Facebook groups. Free: 2 Reddit and 2 Hacker News keywords. Essential $19 a month: 20 Reddit, 20 HN, 2 X, 2 YouTube, 1 Facebook, 1 LinkedIn. Business $79: 100/100/10/10/5/5 with API, webhooks, Slack and MCP. Enterprise $199 — [KWatch pricing](https://kwatch.io/pricing).
- **Octolens.** X, Reddit, LinkedIn, Bluesky, DEV, TikTok, Instagram, Facebook, Hacker News, YouTube, GitHub, Stack Overflow, Discord and review sites. Pro $159 a month billed annually (15,000 mentions, 10 keywords, hourly); Scale $499 (50,000 mentions, 40 keywords, real-time); Max $1,599. API, webhooks and MCP on all plans; 7-day trial — [Octolens pricing](https://octolens.com/pricing).
- **Brand24.** Individual $249 a month ($199 billed annually), 3 keywords, 2,000 mentions; Team $349; Pro $499; Business $699; Enterprise from $1,499. Sources include Facebook, Instagram, X, Reddit, LinkedIn, Medium, Quora, YouTube, TikTok. API at an additional $149 — [Brand24 pricing](https://brand24.com/prices/).
- **Awario.** Starter $49 a month ($29 billed annually), 3 topics, 30,000 mentions; Pro $149; Enterprise $399; API access listed on every plan — [Awario pricing](https://awario.com/pricing/).
- **Mention.** One "Company" plan with the price not shown in the page text; covers Facebook, Instagram, X, Reddit, TikTok, YouTube and the web; API is a paid add-on — [Mention pricing](https://mention.com/en/pricing/).
- **ScrapeCreators.** Read APIs for 20+ platforms including TikTok, Instagram, YouTube, X, LinkedIn, Reddit, Threads, Bluesky, Facebook. 100 free credits; $47 for 25,000 credits (about $1.88 per 1,000 requests); $497 for 500,000 (about $0.99 per 1,000); credits do not expire — [ScrapeCreators](https://scrapecreators.com/).
- **Apify.** Free plan with $5 monthly usage; Starter $19; Scale $199; Business $999. Store scrapers charge per result, for example $2.30 per 1,000 Instagram results — [Apify pricing](https://apify.com/pricing).
- **Data365.** Basic €300 a month (1 network, 500,000 credits); Standard €850 (3 networks, 1,000,000 credits); 14-day trial on request — [Data365 pricing](https://data365.co/pricing).
- **twitterapi.io.** The service is "permanently discontinued effective December 19, 2026"; signups and top-ups are disabled — [twitterapi.io pricing page](https://twitterapi.io/pricing).
- **Reddit exposure.** A data-catalog vendor warns that third-party Reddit providers face the same March 2027 change and may stop earlier; its listed prices were $0.00188 per Reddit post-search call and $0.0010 per comments call — [looot](https://looot.ai/blog/reddit-api-shutdown).
- **hnrss.** Free keyword feeds for Hacker News — [hnrss docs](https://hnrss.github.io/).

### Inferences
- For a single-user test, Hacker News listening needs no vendor (Algolia API and hnrss are free); Reddit listening is the case where a vendor is most needed, because the official API cannot be obtained, and also the case where vendor continuity is least certain.
- X listening through a vendor add-on (Syften, KWatch, Octolens) can be compared with direct X API cost of $0.005 per post read.

### Gaps
- None of the vendor pages read says how they will source Reddit data after March 2027.
- Mention's price and Brand24's per-plan source coverage were not readable in the page text.

## RSS and public JSON feeds

### Takeaway
Feeds remain available and responded on 2026-12-25 for Hacker News, Lobsters, dev.to, Mastodon, Bluesky profiles, Medium, Substack, Product Hunt, YouTube channels, GitHub and Stack Overflow tags. Reddit ended RSS on 2026-11-13 and shut unauthenticated JSON in June 2026.

### Cited Findings
- **Hacker News.** Official feed returned 200 — [news.ycombinator.com/rss](https://news.ycombinator.com/rss); keyword feeds returned 200 — [hnrss newest](https://hnrss.org/newest?q=rss); JSON search returned 200 — [Algolia search_by_date](https://hn.algolia.com/api/v1/search_by_date?query=rss&tags=comment&hitsPerPage=1).
- **Reddit.** RSS support ended 2026-11-13 and unauthenticated `.json` endpoints were shut down in June 2026 — [PPC Land](https://ppc.land/reddit-to-halt-public-data-api-access-in-march-2027-as-14-000-apps-register/). Not tested live.
- **Lobsters.** Site, tag RSS and `hottest.json` returned 200 — [lobste.rs/rss](https://lobste.rs/rss).
- **dev.to.** Site feed, tag feed and keyless JSON API returned 200 — [dev.to/feed](https://dev.to/feed).
- **Mastodon.** Account and hashtag RSS on mastodon.social returned 200 — [tag RSS](https://mastodon.social/tags/opensource.rss).
- **Bluesky.** Profile RSS returned 200 — [profile RSS](https://bsky.app/profile/bsky.app/rss); keyless JSON search returned 200 on `api.bsky.app` and 403 on `public.api.bsky.app` — [api.bsky.app search](https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=rss&limit=1).
- **Medium.** Tag feed returned 200 — [medium.com/feed/tag/programming](https://medium.com/feed/tag/programming).
- **Substack.** Publication feed returned 200 — [on.substack.com/feed](https://on.substack.com/feed).
- **Product Hunt.** Atom feed returned 200 — [producthunt.com/feed](https://www.producthunt.com/feed).
- **YouTube.** Channel feed returned 200 — [channel feed](https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw); push delivery is documented — [Push notifications](https://developers.google.com/youtube/v3/guides/push_notifications).
- **GitHub.** Commit Atom feed returned 200 — [GitHub Atom](https://github.com/torvalds/linux/commits/master.atom).
- **Stack Overflow.** Tag Atom feed returned 200 — [tag feed](https://stackoverflow.com/feeds/tag/python).
- **Indie Hackers.** `feed.xml` returned 403; only unofficial feeds were found — [ihrss](https://github.com/ahonn/ihrss).

### Inferences
- A feed poller covers author and tag following on a dozen networks at no cost, but none of these feeds supports keyword search except hnrss and the Algolia and Bluesky JSON endpoints.
- Reliability is highest where the feed is documented by the network (Lobsters, YouTube, Mastodon) and lowest for undocumented endpoints (Lobsters JSON, Bluesky public search host, which already returns 403 on one of two hosts).

### Gaps
- The live checks were single requests; they show availability on one day, not uptime, delay or request limits.
- X, LinkedIn, Threads, Instagram, TikTok, Quora and Facebook groups have no public feeds in the sources read.

## Verification of the three claims

### Takeaway
Claim 1 is confirmed, claim 2 is confirmed with current prices, and claim 3 is confirmed for the restriction and only partly for the charge, since Reddit publishes no price and its own pages could not be opened.

### Cited Findings
- **Claim 1: Hacker News has no API for posting. Verdict: Confirmed.** The official API documents only retrieval endpoints — [HackerNews/API](https://github.com/HackerNews/API) (undated, checked 2026-12-25). Its launch announcement says "Currently, it's read only" — [Y Combinator blog](https://www.ycombinator.com/blog/hacker-news-api) (2014). The Algolia API is search only — [HN Search API](https://hn.algolia.com/api) (undated).
- **Claim 2: X restricts API access for outside apps and charges for it. Verdict: Confirmed.** Access is pay-per-use with no free tier listed: $0.005 per post read, $0.010 per user read, $0.015 per post created, $0.20 per post with a URL, $0.015 per DM sent, $0.001 per owned read, capped at 3 million post reads a month, Enterprise above that — [X API pricing](https://docs.x.com/x-api/getting-started/pricing) (undated, checked 2026-12-25). Restrictions: replies only when summoned (2026-02-23), likes, follows and quote posts removed from self-serve (2026-04-16) — [X changelog](https://docs.x.com/changelog) (entries dated as shown).
- **Claim 2, tiers. Verdict: Partly.** The official changelog confirms the pay-per-use launch on 2026-02-06 with Basic and Pro then still available — [X changelog](https://docs.x.com/changelog). That Basic ($200) and Pro ($5,000) were later retired (announced 2026-05-21 and 2026-08-14, migrations after 2026-06-01 and 2026-09-01) rests on a vendor article — [Blotato](https://www.blotato.com/blog/twitter-api-pricing) (updated 2026-12-22); X's forum posts could not be opened.
- **Claim 3: Reddit restricts API access for outside apps. Verdict: Confirmed (secondary sources).** New public API requests ended 2026-10-31, unregistered apps lose access from 2027-01-12, public access ends March 2027 — [TechCrunch](https://techcrunch.com/2026/09/30/reddit-is-killing-rss-feeds-ending-public-api-access-because-of-ai-bots/) (2026-09-30), [PPC Land](https://ppc.land/reddit-to-halt-public-data-api-access-in-march-2027-as-14-000-apps-register/) (2026-10-04). Approval has been required since the Responsible Builder Policy; the limit for approved free use is 100 queries a minute per OAuth client — [Hyperresearch](https://hyperresearch.ai/guides/reddit-api) (2026-12-08).
- **Claim 3, charging for commercial use. Verdict: Partly.** Commercial use needs "a separate agreement with Reddit" and the terms allow fees at "rates to be determined at Reddit's sole discretion"; no current price is published and the $0.24 per 1,000 calls figure dates from 2023 press reports — [Hyperresearch](https://hyperresearch.ai/guides/reddit-api) (2026-12-08).

### Inferences
- The Reddit claim understates the late-2026 position: the issue is no longer price or approval but that the public API is being withdrawn.

### Gaps
- Reddit's Data API Terms, Responsible Builder Policy, changelog and r/redditdev post were not read directly.
- X's forum announcements for the Basic and Pro retirements were not read directly.
