# @superseo/connectors

One adapter for each outside provider, and the host that all of them work in. `src/core/adapter.ts` documents what an
adapter is, and CLAUDE.md, "Implementing a provider adapter", how one is written and tested. The design is chapter 04
and the connection sections of chapters 09 to 16.

## How an adapter is called

- A job calls `ctx.ports.connectors.host`: `read` and `write`, where a write has a key. Whoever knows the port alone
  calls `connectors.call(call, { provider, connection_id, method, args })`.
- The host checks the arguments against the schema, holds the credential, keeps the pace and the budget, writes the raw
  files, and remembers each write by its key. An adapter holds no state, and reaches the provider only through
  `context.http`.
- Raw answers are kept for a caller that takes their key with `onRaw`, and writes it on the row that their removal goes
  by. Without `onRaw` none are kept.
- What the platform reads for itself is read for the organization `null`. It has no connection, no raw file and no share
  of a quota.
- What goes wrong is a `ConnectorError`. Its `kind` says what to do, `retry_at` when, and `happened` whether a write may
  have arrived all the same.

## Names and pages

- A name is in `snake_case`. A read is named after what it answers (`account_posts`), or after how it looks
  (`search_posts`, `find_reading`). A write begins with a verb (`send_reply`).
- The networks and communities use one set of names: `search_posts`, `post`, `thread`, `account`, `account_posts`,
  `mentions`, `send_post`, `send_reply`. Each has those that its provider allows.
- Two services that take an order and answer later have `start_...` among their reads. It is paid, and `find_...`
  looks for an order whose answer was lost, before anybody orders again.
- A read marked "pages" below takes `cursor` and answers `next_cursor`. Null, or left out, is the first page, and a
  `next_cursor` of null says that nothing is left. What is in a cursor is the adapter's own affair: it is given back as
  it came, and never made or changed.
- What adapters share is in `src/core`: `pages.ts` (many pages in one read), `fields.ts` (moments and cursors),
  `entities.ts` (the signs of HTML), `pace.ts` (limits), `oauth.ts` and `jwt.ts` (signing in). What only the services of
  one company share is in `src/providers/google` and `src/providers/dataforseo`, which are no adapters.

## The providers

Behind each write stands what happens when nobody knows whether it arrived. **Repeats**: it is sent again, which changes
nothing. **Looks first**: the provider is asked whether it is there. **Asks a person**: neither is possible.

<!-- The table is written by `pnpm --filter @superseo/connectors generate`. -->

36 providers, 182 reads and 50 writes.

| Provider | How it connects | Reads | Writes |
|---|---|---|---|
| App Store Connect<br>`app_store_connect` | The customer gives: Issuer ID; Key ID, for reading; Private key (.p8), for reading; Key ID with the role App Manager (may be left out); Private key (.p8) with the role App Manager (may be left out); Key ID with the role Admin: starts the analytics reports of your apps, and is not kept (may be left out); Private key (.p8) with the role Admin: used once, and not kept (may be left out) | `apps`, `listing`, `report_files`, `report`, `reviews` (pages), `review`, `ratings`, `asset`, `asset_specs`, `experiments`, `custom_pages`, `search_keywords`, `events`, `nominations`, `submissions` | `update_listing` (looks first), `update_promotional_text` (looks first), `reply_to_review` (looks first), `upload_asset` (looks first), `reserve_asset` (looks first), `upload_asset_part` (looks first), `finish_asset` (looks first), `place_assets` (looks first), `create_experiment` (looks first), `start_experiment` (looks first), `stop_experiment` (looks first), `create_custom_page` (looks first), `show_custom_page` (looks first), `create_event` (looks first), `nominate` (looks first), `submit_for_review` (looks first) |
| Bing Webmaster Tools<br>`bing_webmaster` | The customer gives: API key | `sites`, `daily_totals`, `queries`, `pages`, `page_queries`, `query_pages`, `query_page_history`, `query_daily`, `crawl_stats`, `crawl_issues`, `url_info`, `linked_pages` (pages), `links_to` (pages), `keyword_volumes`, `related_keywords` | None |
| Bluesky<br>`bluesky` | The customer gives: Handle; App password | `search_posts` (pages), `post`, `thread`, `account`, `account_posts` (pages), `mentions` (pages) | `send_post` (looks first), `send_reply` (looks first) |
| Site or CDN logs (Cloudflare analytics)<br>`cdn_logs` | The customer gives: API token with Zone: Analytics: Read and Zone: Zone: Read, for the site’s zone | `hits` | None |
| ChatGPT<br>`chatgpt` | The customer gives: OpenAI API key; Model (defaults to gpt-4.1) (may be left out) | `ask` | None |
| Chrome Web Store<br>`chrome_web_store` | A person consents on the provider's page (OAuth), with the platform's app `google` | `status`, `metrics`, `reviews` (pages), `rating_summary` | None |
| Claude<br>`claude` | The customer gives: Anthropic API key; Model (defaults to claude-sonnet-5-6) (may be left out) | `ask` | None |
| Chrome UX Report API<br>`crux` | With the platform's own credential (`google`), set in the admin app | `record`, `history` | None |
| dev.to<br>`dev_to` | The customer gives: API key | `search_posts` (pages), `post`, `thread`, `account`, `account_posts` (pages) | `send_article` (looks first), `update_article` (repeats) |
| Gemini<br>`gemini` | The customer gives: Gemini API key; Model (defaults to gemini-2.5-flash) (may be left out) | `ask` | None |
| GitHub App<br>`github` | The customer installs the platform's app `github`. A member also signs in, for what goes out in their name | `repositories` (pages), `repository`, `repository_tree`, `repository_file`, `repository_readme`, `repository_community_profile`, `repository_traffic`, `repository_star_history` (pages), `repository_releases` (pages), `repository_release`, `repository_issues` (pages), `repository_comments` (pages), `repository_discussions` (pages), `issue`, `discussion`, `pull_request`, `pull_requests_by_author`, `pull_requests_merged`, `search_issues` (pages), `search_discussions` (pages), `post`, `account_activity`, `workflow_runs` (pages), `workflow_jobs`, `workflow_log` | `open_list_entry` (looks first), `open_pull_request` (looks first), `close_pull_request` (looks first), `save_release_draft` (looks first), `set_issue_labels` (repeats), `reply_to_issue` (looks first), `open_issue` (looks first), `reply_to_discussion` (looks first), `open_discussion` (looks first), `set_repository_metadata` (looks first) |
| Gmail<br>`gmail` | A person consents on the provider's page (OAuth), with the platform's app `google` | `mailbox`, `changes`, `received` (pages), `headers`, `message`, `thread`, `signature`, `watch`, `sent`, `sign_in_code` | `send` (looks first), `label` (repeats) |
| Google Analytics<br>`google_analytics` | A person consents on the provider's page (OAuth), with the platform's app `google` | `properties`, `property`, `totals`, `sessions`, `key_events`, `report` | None |
| Google Play<br>`google_play` | The customer gives: Key file of the service account; Cloud Storage URI of the monthly reports (may be left out) | `apps`, `listing`, `reviews` (pages), `review`, `report_files`, `store_performance`, `ratings`, `review_file`, `vitals` | `reply_to_review` (repeats), `change_listing` (repeats) |
| Google Postmaster Tools<br>`google_postmaster` | A person consents on the provider's page (OAuth), with the platform's app `google` | `spam_rate` | None |
| Google Search Console<br>`google_search_console` | A person consents on the provider's page (OAuth), with the platform's app `google` | `sites`, `totals`, `branded_split`, `rows`, `inspect`, `sitemaps` | None |
| Google Search Status Dashboard<br>`google_search_status` | With nothing: it is public | `ranking_updates` | None |
| Hacker News<br>`hacker_news` | With nothing: it is public | `search_posts`, `post`, `thread`, `account`, `account_posts` | None |
| IndexNow<br>`indexnow` | With nothing: it is public | None | `submit` (asks a person) |
| Keyword data source (DataForSEO)<br>`keyword_data` | The customer gives: API login; API password | `locations`, `start_volumes`, `start_related`, `ready_tasks`, `find_task`, `result`, `serp` | None |
| LinkedIn<br>`linkedin` | A person consents on the provider's page (OAuth), with the platform's app `linkedin` | None | `send_post` (asks a person), `send_reply` (asks a person) |
| Lobsters<br>`lobsters` | With nothing: it is public | `search_posts` (pages), `post`, `thread` | None |
| Mastodon<br>`mastodon` | A person consents on the provider's page (OAuth), with the platform's app `mastodon` | `hashtag_posts` (pages), `search_posts` (pages), `post`, `thread`, `account`, `account_posts` (pages), `mentions` (pages), `warnings` (pages), `server` | `send_post` (looks first), `send_reply` (looks first) |
| NimerPay<br>`nimerpay` | With the platform's own credential (`nimerpay`), set in the admin app | `product`, `catalogue`, `customer`, `subscription`, `invoices` (pages), `checkout_session`, `portal_session` | `cancel_subscription` (repeats), `resume_subscription` (repeats), `update_customer` (repeats), `delete_customer` (repeats) |
| npm, PyPI, crates.io, Homebrew<br>`package_registries` | With nothing: it is public | `npm`, `pypi`, `crates`, `homebrew` | None |
| PageSpeed Insights API<br>`pagespeed_insights` | With the platform's own credential (`google`), set in the admin app | `lab_run` | None |
| Perplexity<br>`perplexity` | The customer gives: Perplexity API key; Model (defaults to sonar) (may be left out) | `ask` | None |
| Product Hunt<br>`product_hunt` | With the platform's own credential (`product_hunt`), set in the admin app | `topics`, `search_posts` (pages), `post`, `thread` (pages), `account`, `account_posts` | None |
| Reddit alert service (F5Bot)<br>`reddit_alert_service` | The customer gives: Address of your JSON feed (may be left out); API token (may be left out); Address its mails come from (may be left out) | `search_posts` (pages), `keywords` | None |
| Public security scorecard API<br>`security_scorecard` | With nothing: it is public | `scorecard` | None |
| Stack Overflow and its sister sites<br>`stack_exchange` | With the platform's own credential (`stack_exchange`), set in the admin app | `search_posts` (pages), `post`, `thread` | None |
| Rank-tracking vendor<br>`store_rank_vendor` | With the platform's own credential (`store_rank_vendor`), set in the admin app | `locations`, `languages`, `start_reading`, `find_reading`, `reading` | None |
| Threads<br>`threads` | A person consents on the provider's page (OAuth), with the platform's app `threads` | `search_posts`, `post`, `find_post`, `thread` (pages), `account_posts` (pages) | `send_post` (looks first), `send_reply` (looks first) |
| Web search<br>`web_search` | With nothing: the platform runs an instance of its own | `search` (pages) | None |
| X<br>`x` | The customer gives: Client ID (OAuth 2.0); Client Secret (OAuth 2.0); Refresh token (OAuth 2.0) (may be left out); Access token (OAuth 1.0a), when there is no refresh token (may be left out); Access token secret (OAuth 1.0a) (may be left out); Account that owns the app at X, such as @name. Its own posts cost less to read (may be left out) | `search_posts` (pages), `post`, `post_numbers`, `thread` (pages), `account`, `account_posts` (pages), `mentions` (pages) | `send_post` (looks first), `send_reply` (looks first) |
| YouTube<br>`youtube` | A person consents on the provider's page (OAuth), with the platform's app `google` | `search_posts` (pages), `post`, `thread` (pages), `mentions` (pages), `account`, `account_posts` (pages) | `send_video` (looks first), `send_comment` (looks first), `send_reply` (looks first) |

<!-- Here the table ends. -->
