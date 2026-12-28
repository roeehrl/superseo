# 09 — Engine: search

How SuperSEO gets a product's own pages found in classic web search, on Google first and Bing
second, and how it reads the result honestly. Everything is **Proposed** unless a line says
**Decided** or **Assumed**. Decisions are cited as (D33), from
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.
How the platform goes on when nobody is there, and how it reaches a person, is in
[28-running-alone.md](28-running-alone.md) (**Decided**, D59 to D62, with proposed detail).
This engine needs little of it: nearly all its outward work is a pull request, which the
platform opens by itself.

The evidence is in two research notes dated 2026-12-25, cited by a letter and a section
number. **W** is [web_seo.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/web_seo.md)
and **M** is [analytics_measurement.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/analytics_measurement.md).
"W3" means section 3 of the first. "Report finding 12" points to the table of seventeen
findings in the [research report](../../reports/SuperSEO%20discovery%20and%20outreach%20research.md).

## 1. What this engine is for

The search engine makes the product's own site the best place to land for the questions its
audience types into a search box. It does four kinds of work. It audits the site. It chooses
which pages to write, repair, merge or remove. It delivers every change to the site as a pull
request on the product's own repository. It earns links and mentions without buying or
swapping them. Then it reads clicks, impressions and position in 28-day windows and says what
can and what cannot be concluded.

The same pages feed AI answers, because Google's AI features retrieve from the ordinary
search index (W6). What is particular to AI answers is in
[10-engine-ai-answers.md](10-engine-ai-answers.md). The engine's key is `search`, as in
[07-blueprint.md](07-blueprint.md) §4. Its tasks carry `tasks.engine` = `search`.

| Stage of the loop ([03-agents.md](03-agents.md) §3) | What this engine adds |
|---|---|
| Understand | The first audit, and the inventory of the site's pages |
| Plan | Plan items for the surface `search`: fixes, new pages, refreshes and link work, each with its decision record |
| Campaigns | A search task belongs to the campaign whose audience the page serves |
| Daily queue | Pull requests to read, the person's own parts of a guide to fill in, pitches to write. Each holds back only its own page: the engine never waits as a whole |
| Follow through | Was the pull request merged, is the change live, was the page indexed |
| Measure | Clicks, impressions, click rate and position, per page and per group of queries |
| Revise | Refresh, merge or remove a page, or stop a kind of page that did not work |

## 2. What moves search

| # | Mechanism | What the research found | What the engine does about it |
|---|---|---|---|
| 1 | Being the destination | Google's helpful-content signals now sit inside core ranking and work across a whole site. In the March 2026 core update, visibility moved from intermediaries and reference sites to first-party brands. A weak section can pull product pages down (W1) | Pages about the product's own job. Weak sections are improved first and removed last |
| 2 | A small technical baseline | Indexable, server-rendered HTML under 2 MB, an honest sitemap, canonical addresses, and good Core Web Vitals at the 75th percentile. Under about 10,000 pages, crawl budget is not a limit (W2) | The audit of §5.1 |
| 3 | Pages that do a job a summary cannot finish | Working tools, hands-on guides with original data, and honest comparisons still earn clicks. Definitions are the most exposed kind (W3) | The content plan of §5.2 |
| 4 | Links and mentions given by others | Links still feed a named ranking system. The only safe ones are given editorially or marked `nofollow` or `sponsored`. Mentions of a brand went with presence in AI Overviews more than backlinks did, 0.664 against 0.218, as a correlation (W4) | §5.4 |
| 5 | Fewer clicks per search | 68% of US Google searches ended without a click in early 2026. The click rate of the first result under an AI Overview fell about 58%. Clicks hold for brand queries, tools and tasks, and buying intent (W6) | Being seen and being clicked are planned and reported apart. Work that makes people search for the product by name counts as search work |
| 6 | Bing as a second door | About 10% of US searches and 15% of desktop searches worldwide. It supplies most of DuckDuckGo's links and grounds Copilot (W6) | Bing Webmaster Tools and IndexNow are set up for every site |
| 7 | One site | Nothing in Google's documents rewards splitting a studio over several domains. Signals gather per site, and near-identical sites are a named doorway pattern (W5) | A new product site starts as a folder of the studio's domain. A site that already has its own domain stays |
| 8 | Time | In one large sample 1.74% of new pages reached the top 10 within a year, 6.11% in a cleaner sample. Of those that did, 40.82% got there within a month (W8) | Plans are made in quarters. No plan item promises a position |
| 9 | Ranking updates | Four core updates and five spam updates in 2026. Google says to wait a full week after an update completes before judging (W1, W8) | Verdicts are frozen during a rollout and for seven days after it |

What gets a site demoted is in §10.

## 3. The records

This engine reads `products`, `product_sources`, `product_profile`, `facts`, `never_say`,
`audiences`, `connections`, `knowledge_items` and `org_lessons`. It writes `plan_items`,
`tasks`, `drafts`, `draft_versions`, `guardrail_checks`, `placements`, `insights` and
`revisions`, all as in [02-data-model.md](02-data-model.md) §4. Its numbers are collected
under the rules of [15-measurement.md](15-measurement.md) into `metric_snapshots` and
`samples`, and `metric_sources` says which of them a product needs. It needs the tables
below, which are **new**. Every one carries `org_id` and `product_id`.

| Table (new) | Holds | Fields that matter |
|---|---|---|
| `site_pages` | One row per page of the product's own site | `url`, `canonical_url`, `kind` (`home`, `product`, `guide`, `comparison`, `tool`, `docs`, `glossary`, `set_member`, `other`), `language`, `title`, `repo_path`, `query_group_id`, `content_hash`, `content_changed_at`, `lastmod_declared`, `index_state`, `index_checked_at`, `state` (`new`, `ok`, `needs_refresh`, `competing`, `weak`, `retired`) |
| `audits`, `audit_findings` | One run of the Auditor on one source, and one row per check, per page or per template. [22-agent-specs.md](22-agent-specs.md) §6 names `audit_findings`, and its fields are given here | `engine` (`search` here, `answers` in chapter 10), `check`, which names the rule as a knowledge item, `result` (`pass`, `fail`, `warn`, `not_applicable`, `could_not_check`), `severity`, `evidence`, `fix` (`pull_request`, `person`), `first_failed_at`, `state` (`open`, `task_queued`, `fixed`, `dismissed`), `task_id` |
| `search_rows` | One day's row from Search Console or Bing. Partitioned by month | `source`, `date`, `search_type`, `scope` (`overall`, `generative_ai`), `query`, `page`, `country`, `device`, `clicks`, `impressions`, `position`, `data_state` (`fresh`, `final`) |
| `query_groups`, `search_queries` | Queries that want the same thing, and the group of each query | Group: `label`, `intent` (`task`, `how_to`, `problem`, `comparison`, `alternative`, `best_of`, `pricing`, `definition`, `brand`), `branded`, `page_id`, the one page meant to answer it. Query: `text`, `group_id`, `origin` (`search_console`, `bing`, `keyword_data`, `person`) |
| `tracked_queries` | The queries whose results page is sampled | `text`, `group_id`, `engine`, `setting` (country, language, device), `state` |
| `page_sets` | A set of pages built from one template and one dataset | `dataset_source`, `required_fields`, `completeness_min`, `intent`, `pilot_size`, `kill_rule`, `state` (`proposed`, `pilot`, `expanding`, `frozen`, `retired`) |
| `earned_links` | A link, or a mention with no link, on someone else's site | `from_url`, `to_url`, `rel`, `linked`, `first_seen`, `last_seen`, `found_by`, `task_id` when a task earned it |

Two things here belong to [15-measurement.md](15-measurement.md), and this engine uses them.

- **Totals.** `search_rows` exists because rows by query and page are too many for
  `metric_snapshots`. The totals of a day are `metric_snapshots` under the keys of chapter 15
  §7.1, such as `search.clicks`, and they are read without the query and page breakdown.
- **Dated marks.** Numbers are read against `annotations`, new in chapter 15 §3. This engine
  writes these kinds: `core_update` and `spam_update` with the day the rollout began and the
  day it ended, `page_live`, `page_refreshed`, `pages_merged` and `source_break`.

New fields on existing tables:

| Table | Field | Meaning |
|---|---|---|
| `product_sources` | `pr_paths`, `pr_base_branch` | The folders a pull request may touch, agreed when the repository is connected, and the branch it targets |
| `placements` | `pr_number`, `pr_state` (`open`, `merged`, `closed`), `live_verified_at` | A pull request is the placement of a change to the site. It is recorded when the pull request is opened, and becomes `live` when it is merged and the page was fetched ([21-state-machines.md](21-state-machines.md) §9) |
| `samples` | `kind` = `web_rank`, `tracked_query_id`, `in_top10`, `position`, `result_url`, `ai_overview_shown`, `confirmed` | One reading of one results page (§7). The position is reported only from 1 to 10. A place below that is kept as low confidence where a source gives it (chapter 15 §8.2) |
| `tasks` | `engine` = `search`, and the `kind` values of §6 | `tasks.engine` is new in [07-blueprint.md](07-blueprint.md) §4 |
| `draft_versions` | `facts_used`, `open_slots` | Which facts the text states, and which parts still wait for the person |

## 4. Connections and collectors

Connecting an account is done by a person in the app. It is one of the named exceptions to
parity (D34). Search Console and Analytics are connected with Google sign-in and consent, and
Bing with an API key that covers all of the person's verified sites
([04-connections-and-browser.md](04-connections-and-browser.md) §3). For the internal phase a
service account added as a viewer of the property also works, and it has no token that
expires (M2).

Collectors are scheduled jobs with no model in them. They follow the rules of
[15-measurement.md](15-measurement.md) §4.1, and each run is a row of `collector_runs`. Every
value keeps its source, its fetch time and its raw response.

| Source | What is fetched | How often | Limits, and what expires | Cost |
|---|---|---|---|---|
| Search Console API | Rows by date, query, page, country and device for each search type. Property totals with no grouping. The branded and non-branded split. Page rows under the generative AI scope | Daily, one day at a time. Each run reads the last 5 days again, because recent days are revised and are final after 2 to 3 days | 25,000 rows a request, 50,000 rows a day per search type, 1,200 queries a minute per site. The AI scope starts on 18 May 2026 and has no position and no query. The branded split starts on 21 February 2026 and needs enough volume (M1) | Free |
| Search Console URL Inspection | Index state, Google's chosen canonical and last crawl, for new and changed pages and for pages with an open finding | Daily | 2,000 a day per site. It reports the indexed copy only (M1) | Free |
| Search Console sitemaps | Each sitemap's errors, warnings and last download | Daily | | Free |
| Search Console screens | Query groups for AI features, manual actions, the links report | Weekly, through the browser as the signed-in user | **Assumed:** manual actions and links have no API method. The research did not cover them | Browser time |
| Bing Webmaster API | Query, page, rank, crawl and link methods, the index state of an address, keyword volumes | Daily | Quotas were not found in what the research read (M3). The collector slows down on errors | Free |
| IndexNow | A push of each changed address, once the change is seen live | On change | An answer of 200 means "received" and nothing more. No repeat within 10 minutes (M3) | Free |
| The site itself | Every page, fetched plainly, starting from the sitemap and the home page. One page of each template is also rendered in an open-web browser session | A full crawl weekly. New and changed pages daily | At most 2 requests a second, under the platform's own honest user agent, obeying `robots.txt` | Server time |
| PageSpeed Insights API | A Lighthouse lab run for one page of each template | Weekly | Google plans to remove field data from this API, so it is used for lab runs only (M10) | Free |
| Chrome UX Report API | Field Core Web Vitals per page and per site, and their history | Weekly | 150 queries a minute. A rolling 28 days. No record means too little traffic, which is not an error (M10) | Free |
| Google Search Status Dashboard | Ranking updates that are announced, running or finished. Each becomes an annotation | Daily, plain fetch | | Free |
| Results pages | Is the product's page in the top 10 for a tracked query, and did an AI Overview appear | Weekly. Daily for up to 10 queries, for 14 days around a change. A reading that differs from the last one is taken again the next day | First page only (§7). Read through the open-web browser. A results-data vendor can be plugged in behind the same collector | Browser time, or about $0.0012 a query at the research's example price (M8) |
| Keyword data | Volumes and related terms for candidate queries, in batches | On demand | Volumes are monthly, coarse, and often missing for niche software terms (M9) | Bing's methods are free. A paid source costs about $0.06 a request of up to 1,000 keywords (M9), and starting it is a `confirm` release |
| GitHub App | The files that render the site, the state of pull requests, merge events | On demand and by webhook | Every file read is written to the access log | Free |

On the day of connection the collector reads back whatever the API still holds, once.
**Assumed:** how far back that reaches, since the research found no stated period (M1). From
then on the platform keeps its own copy.

## 5. What each agent does

| Agent | Its part in this engine |
|---|---|
| Auditor | Builds the page inventory, maps pages to files, runs the checks of §5.1 |
| Researcher | Finds candidate queries and who answers them today. Collects the dated public sources behind every statement about another product |
| Planner | Scores candidates and proposes plan items (§5.2) |
| Drafter | Writes the change: the fix, the page, or for a pitch the brief |
| Reviewer | Reads the final text with a clean context |
| Listener | Reads journalists' requests and finds new mentions of the product (§5.4) |
| Outreach | Drafts the emails of §5.4. Each is a single note and an Assisted draft, so a person rewrites and releases each one, and no standing approval covers it |
| Analyst | Reads the windows, finds competing pages and pages that need a refresh, proposes revisions (§5.5, §7) |
| Supervisor | The only agent that changes the plan, the queue and the state of a page |

Two
checks below need the rendered page, so the Auditor also reads through the browser, in an
open-web session, on the product's own hosts only ([03-agents.md](03-agents.md) §2,
[22-agent-specs.md](22-agent-specs.md) §6). Checks that code can make are made by code, before any model is called.

### 5.1 The technical audit

1. **Inventory.** The Auditor reads the sitemaps, crawls from the home page and writes
   `site_pages`.
2. **Map.** Through the GitHub App it finds the file or template behind each page and writes
   `repo_path`. A page with no file found can still be changed, but by a written change brief
   (§5.3).
3. **Check.** It runs the checks below. Each result is `pass`, `fail`, `warn`,
   `not_applicable` or `could_not_check` with the reason.
4. **Group.** Failures are grouped by template, so that one fix is one pull request.
5. **Hand over.** The findings go to the supervisor, which queues tasks.
6. **Close.** A finding is `fixed` only when a later audit passes it. Nobody marks it fixed
   by hand.

An audit is started with `source.audit_start`, by the supervisor or with "Run the audit" on
`ProductSearch`. The line is `WRITE` with no release, and that is settled: an audit only
reads, and nothing leaves the platform. The cost that the button shows is an estimate, and it
is taken from the product's budget. A run that would pass its budget stops and says so
([03-agents.md](03-agents.md) §4). So no question is asked before the run, and no run can
spend more than the budget allows.

| Group | Check | Passes when | How it is checked |
|---|---|---|---|
| Crawl | `robots` | `robots.txt` is reachable, does not block Googlebot or Bingbot, and names the sitemap | Fetch and parse |
| Crawl | `sitemap` | Valid, under 50,000 addresses, canonical addresses only, and `lastmod` matches the day the content really changed | Fetch, compare with `content_changed_at`, and the Sitemaps API |
| Crawl | `indexable` | The page answers 200, and its first HTML has no `noindex` | Fetch |
| Crawl | `server_rendered` | Title, main text, canonical and structured data are in the first HTML, before any script runs | The plain fetch is compared with the rendered page |
| Crawl | `size` | The HTML is under 2 MB, with the key tags near the top | Fetch |
| Crawl | `redirects`, `internal_links` | No chain longer than one hop. Every page is linked from another page with a real `<a href>` and words that describe it | Crawl graph |
| Index | `canonical` | One absolute, self-referring canonical in the HTML, the same one Google chose, in the same language | Fetch, and URL Inspection |
| Index | `index_state` | Google has the page indexed. If not, the stated reason is kept | URL Inspection |
| Index | `bing_index`, `indexnow_key` | Bing has the page, and the IndexNow key file is in place | Bing API, fetch |
| Languages | `hreflang` | Every version names itself and all the others, they all point back, and the main text is really translated. No redirect by location | Fetch all versions |
| Speed | `vitals_field` | At the 75th percentile, largest paint within 2.5 seconds, interaction under 200 milliseconds, layout shift under 0.1, on phones and desktops | Chrome UX Report. With no record, the check is `not_applicable` and the lab run stands in |
| Speed | `vitals_lab` | The lab run of each template is inside the same limits | PageSpeed Insights |
| Structured data | `markup_valid` | The markup parses and uses types that still give a rich result: Software app, Organization, Article, Breadcrumb, Video (W2) | Parse |
| Structured data | `rating_honest` | No rating or review markup unless real reviews by users are visible on that page. A store rating is never copied in | Parse and compare with the page |
| Identity | `site_identity` | The home page names the organization and the site, an about page names real people, and guides carry a real author | Fetch |
| Hygiene | `titles` | One title and one main heading per page, unique on the site, saying what the page answers | Crawl |
| Hygiene | `dates_honest` | A page's shown date and its `lastmod` moved only when its content did | Compare with `content_hash` over time |
| Hygiene | `self_ranked`, `variant_pages` | No list that ranks the maker's own product first. No pages that differ only by a keyword | Parse, and text similarity across pages |
| Hygiene | `tool_works` | A tool page really does what it says | Manual check (automated browser sample-input run is not yet built; currently emits `could_not_check`) |
| Standing | `manual_action` | No manual action and no security issue is shown | Search Console screen |

FAQ and HowTo markup no longer give a rich result (FAQ ended on 7 May 2026, W2). The audit
reports them as a note, never as a failure. A question-and-answer section can stay as content.

### 5.2 The content plan

**One group, one page.** Queries are sorted into `query_groups` by what the asker wants. A
group has at most one page meant to answer it. A new page is never planned for a group that
already has one. That group gets a refresh.

**How a candidate is scored.** The Planner answers seven questions and records the answers in
the plan item's decision record.

1. Does the page do a job that a summary cannot finish?
2. Could a visitor who lands on it want the product?
3. What is the evidence of demand: impressions the site already gets, a keyword volume, real
   questions in communities? "None found" is a valid answer, and it is written down.
4. What can the organization add that nobody else has: its own data, a working tool,
   experience from use?
5. Who answers the query today? Small sites in the top 10 mean it is within reach. Head terms
   are assumed out of reach in the first year (W8).
6. Does a page for this group exist already?
7. How much of the person's time does it need?

**The kinds of page.**

| Kind | Chosen when | Rules | Evidence |
|---|---|---|---|
| Free tool | A task query (`calculator`, `converter`, `generator`, `checker`, `template`) has real demand and small sites already rank for it | The tool must work. It sits in the page's own HTML, needs no sign-in, shows how it reached its result, and has one line at the top saying what it does. The platform writes the specification and the page's words. The code is written by the person or by their coding agent, which takes the task from `superseo_queue` | Tools still earn clicks. They also decay, so they are watched (W3) |
| Hands-on guide | A how-to or problem query is tied to what the product really does | It carries something a summary cannot: a measurement, a screenshot, an opinion that comes from use. Those parts belong to the person, and the draft marks each one as an open slot | Inside Google's AI features, links to guides were clicked about 1.4 times as often as regular results, and software home pages 0.06 times (W3) |
| Comparison or alternatives page | Another product's name comes up in real conversations or in queries | At most 5 a product. It says at the top that the maker wrote it. It says who each product suits, including when the other one is the better choice. No ranking, no "best", no year in the title, no claim of independent testing. Each statement about the other product has a dated public source, kept with the draft | These queries convert, and nearly all of them now show an AI Overview. When a brand's own "best" list was cited there, the brand was left out 69% of the time (W3) |
| Product or use-case page | The site has no page that says what the product does for one audience | Facts from the fact sheet only. One page per audience, in that audience's words | Home pages get few clicks from AI features, so the product's value must be reachable from other pages (W6) |
| Page set | The organization owns a dataset that makes every page different | The rules below | W3 |
| Glossary | Rarely | A few pages, each tied to a concept of the product, kept for internal links and never planned for clicks | Question queries showed an AI Overview 57.9% of the time (W3) |

The order of preference, from the research: tools, then guides, then a few comparisons, and
page sets last (W3).

**Pages at scale.** A page set is many pages from one template. It is the kind of work an
agent platform can overdo most easily, so the limits are strict.

| A set is allowed when | A set is refused when |
|---|---|
| Each page is built from data the organization owns or measured, and the page says where each number came from and when | The pages differ only by a keyword, a city or a year |
| A share of `required_fields` is filled for every page, and the template refuses to render a page below `completeness_min` | The text is generated and no dataset stands behind it |
| A visitor who came to the site directly would expect the page to exist | The pages are the same content translated by machine in bulk |
| It starts as a pilot of 25 to 50 pages, a person reads ten of them, and the Analyst checks indexing and impressions | It spreads one set over several sites |
| It has a written `kill_rule`: pages with no impressions after three windows are improved or removed | It is a list that ranks the maker's own product |

A set leaves `pilot` only when the pilot's review is recorded and the person accepts the next
step. The review is a person's reading, and it is never taken by default: with no review the
set stays a pilot, however long the wait
([28-running-alone.md](28-running-alone.md) §4). The platform never opens a pull request that
adds more than 50 pages. The reason for the
strictness: pages made per query variation are a named spam pattern, and signals work across
a site, so a bad set can pull the product pages down with it (W1, W3).

**Other limits.** **Assumed**, as judgment: at most 4 new pages a product in one window. The
person has to read every page, and one change per page per window is all that can be judged
(§7). Another language is added one at a time, starting with pages that already get
impressions from that country, with every page read by someone who knows the language, under
the same pilot rule (W7).

### 5.3 On-page work as pull requests

**Decided** ([03-agents.md](03-agents.md) §6): the platform opens the pull request, and
merging stays with the customer. The rest is the proposed way to do it.

1. **The draft.** A task with the route Pull request has a draft whose content is a change
   set: the files, and for each the new text. The pull request's description is part of the
   draft.
2. **The text tier.** The product's own repository is a venue in the rulebook, and its text
   tier is Draft ok: the place is the organization's own, and it has no rule about who
   writes. What a guide needs from the person is a gate and not a tier. The draft marks each
   part that only the person can supply as an open slot, and it cannot become a pull request
   while a slot is open. Google's guidance is that generated content must be fact-checked and
   reviewed by a person (W1). The merge is where that review happens.
3. **The checks.** The eight checks of [03-agents.md](03-agents.md) §5 run on the text in the
   change set, then the checks of §10.
4. **Opening.** `source.pull_request_open` creates a branch named `superseo/<task>` and opens the pull
   request. It has the effect `DANGER` and the release `confirm`, as in
   [20-operation-catalog.md](20-operation-catalog.md) §3, because a pull request is seen outside
   the platform. Nothing on the site changes until the customer
   merges, so the merge is the release. The supervisor opens the pull request itself and
   gives the `confirm` as a system caller, with nobody there. No standing approval is
   involved: 28 §2.2 has no kind for a pull request, and none is needed. An
   admin can use the autonomy table to make it wait for a person
   ([03-agents.md](03-agents.md) §6). Opening records the placement, in the state
   `recorded`, with the pull request's number and its tagged link
   ([21-state-machines.md](21-state-machines.md) §9).
5. **One thing at a time.** One task per pull request, and where possible one page.
6. **The description** says what changes, why, with the dated evidence, which facts from the
   fact sheet the text states, what the person should check, how the result will be read, and
   how to undo it.
7. **Limits.** The platform never merges, never pushes to the base branch, never rewrites
   history, and never touches a file outside `pr_paths`. Build files, workflows and secrets
   are outside it by default.
8. **After the merge.** The platform fetches the live page until it shows the change, then
   marks the placement `live`, sends the address to IndexNow, and writes an annotation. A
   mechanism check is set, as in chapter 15 §11.2: the page is indexed, due in 14 days.
9. **No answer.** An open pull request is in the person's queue, in the group "Would move
   faster with you". It holds back its own page and nothing else: the supervisor goes on with
   every other task. Its notice has the urgency `needs_you` (28 §8.1): it is in the person's
   digest while it waits, with one nudge 24 hours before day 30 (per [28-running-alone.md](28-running-alone.md) §8.1). After 30 days the platform
   closes it with a note, closes the placement as `removed`, and marks the task `not_posted` (leaving `plan_items` untouched). A merge is never made by default.
10. **Closed without a merge.** The placement becomes `removed`. The person is asked why,
    in one tap. The answer becomes an organization lesson.

Where the app may only read the repository, or the page has no file found, or the site lives
in a site builder, the task carries a **change brief** in place of a pull request: the exact
text and where it goes. The person applies it, or their coding agent does, and reports it with
`superseo_placement_record`. A change brief waits for them, and nothing else waits on it.

### 5.4 Earning links

The rule is on the ProductSearch screen: no link is bought, swapped or made by a machine.

| Work | How | Route and text tier |
|---|---|---|
| Answer a journalist's request | The Listener reads the request services and scores each request against the fact sheet. Their operator says about 21% of pitches read as machine-written and about 35% of journalists filter those out (W4). So the person writes the pitch | By hand. Brief only. Optional work: a request that nobody answers closes, and nothing waited on it |
| Publish a small data study | Numbers the organization owns: use of its own tools, added up so that nobody can be identified, or a small benchmark. A page with the data, then a pitch to a short, hand-approved list | Pull request for the page. Email for the pitch, through the outreach engine: the journalists are leads of the kind `editor`, with one message and one follow-up, released by a person for each note ([14-engine-outreach.md](14-engine-outreach.md) §6). The pitch is an Assisted draft, so no standing approval releases it |
| Be listed where buyers look | A short list of real directories from the rulebook. One listing in each | Browser for a form with no sign-in: the listing text is approved once, then no yes for each form. A standing approval of kind `directory_form` adds directories of a named kind, also a form inside a signed-in scope (28 §2.2). Otherwise By hand where an account is needed |
| Ask for a link where the product is already named | The Listener finds mentions with no link. A short, polite note to the author | Email through the outreach engine, released by a person for each note. Assisted draft |
| Things worth linking to | The tools and guides of §5.2 | |

Most directory and repository links are `nofollow` (W4). Their value is visits and mentions,
and tasks are scored on those. Links are known from Bing's link methods, from new referring
sites in Analytics, from Search Console's links screen, and from a paid source only if the
organization turns one on.

### 5.5 Competing pages and refreshes

**Competing pages.** Two pages of one site can take turns for one query, and each does worse
than one page would. The Analyst marks both pages `competing` when, for one query group in
one window, each got at least 20% of the group's impressions and at least 20 impressions, and
the page shown for the group's main query changed on 5 days or more. Two pages that both sit
in the top 10 are left alone, since Google shows up to two results from one site (W1). The
thresholds are **Assumed**. The research has no measured rule for this.

The Planner proposes one of three repairs, in this order. Give each page its own question, by
changing titles and moving sections. Merge the weaker page into the stronger one, with a
redirect. Remove the weaker page, as a last resort (W1).

**Refreshes.** A page is marked `needs_refresh` by one of these triggers.

| Trigger | Rule |
|---|---|
| A fact changed | A fact in `facts_used` changed on the fact sheet. This one is immediate |
| Age | No real change for 12 months, or 6 months for comparison and product pages, where staleness costs most |
| Decline | Impressions fell in two windows running, position moved the same way, and no annotation explains it |
| Seen and not clicked | Many impressions in AI features with a low click rate (W8) |
| Another product moved | A public source behind a comparison changed. The sources are read again every window |

A refresh must change the content. The check `dates_only` stops a change set that moves a
date and leaves the main text as it was. Changing dates to look fresh is on Google's own list
of warning signs (W1).

## 6. The task catalog

Each row is a value of `tasks.kind`. A kind starts with its engine's key
([07-blueprint.md](07-blueprint.md) §4), which is also the task's `tasks.engine`: `search`
here. One row, `communities.directory_submission`, is a task of the communities engine that
this engine asks for. The playbook rows that
ask for these tasks are in [08-playbooks.md](08-playbooks.md) §3: `base.collect`, `base.site`,
`base.answers`, `base.compare`, `base.tool` and `base.directories`. "PR" below means that the
platform opens a pull request, with the release `confirm` that the supervisor gives itself (§5.3), and the person merges it. The
person's time is **Assumed**.

The column "With nobody there" says what becomes of a task when no person acts
([28-running-alone.md](28-running-alone.md)). No kind of this engine needs a standing
approval. A pull request is opened by the platform and changes nothing on the site until the
customer merges it. The two email kinds are Assisted drafts and keep a person's yes for each
note. The one kind a standing approval can cover is the borrowed one,
`communities.directory_submission`, with the kind `directory_form` (28 §2.2). A task that
waits for a merge, an open slot or a confirmation holds back only itself.

| Task kind | What is done, and by whom | Route · text tier · release | With nobody there | Lead time | Gate | Person's time | It worked when |
|---|---|---|---|---|---|---|---|
| `search.connect` | The person connects Search Console and Bing | In the app. A named exception | Waits: connecting is a person's act (D34). A connection that will lapse is counted in "Runs alone until" | Same day | The person owns the property | 15 min | Both collectors are healthy |
| `search.site_fix` | The platform fixes one failed check across one template | PR · Draft ok | The pull request is opened. The merge waits, and holds back only this fix | Days to index. 28 days for field speed | The page is mapped to a file | 5 to 10 min | A later audit passes the check |
| `search.page_new` | A product or use-case page from the fact sheet | PR · Draft ok | Opened, from confirmed facts only. The merge waits | 1 to 3 months | Facts confirmed | 20 to 30 min | Indexed, then impressions for its group |
| `search.guide_new` | A hands-on guide. The person fills the open slots | PR · Draft ok | Waits for the open slots, which only the person can fill. After 14 days the task goes back to the plan | 3 to 6 months before the kind is judged | Demand evidence. No open slot | 45 to 90 min | Indexed, impressions in the first window, later a position inside the top 20, then clicks |
| `search.comparison_page` | An honest comparison with one other product | PR · Draft ok | Opened with the confirmed statements only. With none confirmed it waits: no fact is confirmed by default | 3 to 6 months | A dated source for every statement, and the person has confirmed each. Fewer than 5 exist | 30 to 60 min | As a guide, and named for "alternative" prompts in chapter 10 |
| `search.free_tool` | A specification and page text. The person or their coding agent builds it | PR by the person · Draft ok for the text | The specification and the text are prepared. Building it is the person's, and nothing waits on it | 3 to 6 months | The tool passes `tool_works` | Hours | Indexed, clicks, uses of the tool |
| `search.page_set_pilot` | 25 to 50 pages from a dataset | PR · Draft ok for the template text | Opened. The merge waits | 3 windows | An owned dataset. `completeness_min` met | 60 min, ten pages read | The pilot's pages are indexed and get impressions |
| `search.page_set_expand` | The next batch of a set | PR | Waits for the recorded review of the pilot, which is never taken by default | 3 windows | The pilot's review is recorded | 30 min | The kill rule removes little |
| `search.page_refresh` | A real update of one page | PR · the page's own tier | Opened. The merge waits | One window | A trigger of §5.5 | 10 to 30 min | The trigger clears |
| `search.page_merge` | Two competing pages become one, with a redirect | PR · Draft ok | Opened. The merge waits | One to two windows | Both marked `competing` | 15 min | One page holds the group's impressions |
| `search.section_prune` | A weak section is improved, set to `noindex` or removed | PR · Draft ok | Opened. The merge waits | Months | No impressions for three windows, and improving was tried or refused | 15 min | The pages are gone from the index |
| `search.page_translate` | One page in one more language | PR · Draft ok | Waits for the named reader of the language | 3 windows | Impressions from that country. A named reader of the language has read it | 30 min | `hreflang` passes, impressions from the country |
| `search.journalist_request` | A brief for one request. The person writes and sends | By hand · Brief only · none | Optional work. With nobody there it ends as `not_posted` when the request closes | Hours. Requests close fast | The fact sheet covers the question | 15 min | A quote is published |
| `search.data_study` | A data page, and a pitch to each person on a short list, as a single note ([14-engine-outreach.md](14-engine-outreach.md) §6.6) | PR, then email · Draft ok for the page, Assisted draft for the pitch · `person`, for each pitch | The page's pull request is opened. Each pitch waits for the person's rewrite and yes: it is an Assisted draft, so no standing approval releases it | First coverage in days, results within 6 months (W4) | The person confirms the data may be published | 2 hours | Coverage, new referring sites |
| `communities.directory_submission` | One listing in a real directory. The kind is defined in [13-engine-communities.md](13-engine-communities.md) §6 | Browser or By hand · Draft ok · the text is approved once, then none for each form with no sign-in, or under `directory_form` | Goes out once the listing text is approved. A standing approval of kind `directory_form` adds directories of the named kind, with no yes for each | The directory's own review | The directory is in the rulebook | 5 min | The listing is live, visits arrive |
| `search.mention_reclaim` | A single note asking for a link ([14-engine-outreach.md](14-engine-outreach.md) §6.6) | Email · Assisted draft · `person`, for each note | Waits for the person's rewrite and yes: an Assisted draft, so no standing approval releases it | Weeks | Not on the do-not-contact list | 5 min | The mention became a link |

## 7. The numbers

Windows are 28 days, compared with the 28 days before (**Decided**, D46, report finding 17).
28 days is four whole weeks, so weekdays line up. The catalog of metrics with their keys is in
[15-measurement.md](15-measurement.md) §7.1 and §7.2, and the Analyst reads each fixed block
of 28 days 7 days after it closes (chapter 15 §5). This table says how this engine reads the
numbers it steers by.

| Measure | Source | How to read it | Never conclude from it |
|---|---|---|---|
| Clicks | Search Console, final days only | A count. Below 30 in a window, the screen shows the count and no percentage | That a move from 3 to 6 is growth |
| Impressions | Search Console | How often a page was shown. It includes being shown inside AI features | That people read the page |
| Click rate | Clicks over impressions | Shown from 100 impressions. Read beside `ai_overview_shown`. A falling rate at a steady position is usually the results page and not the page | That the title got worse |
| Average position | Search Console | An average over the impressions a page did get, for the product's own pages only. Shown with its impressions, and only from 100 impressions | That the product "ranks number 4". Anything about other products, or about queries with no impressions |
| Top 10 or not | `samples` of kind `web_rank` | A yes or no per tracked query, and the position only from 1 to 10. A change is reported after it was seen on two different days (**Decided**, D46, report finding 12) | Anything below the first page. Collected results were deliberately corrupted there in autumn 2026 (M8) |
| Branded and non-branded | Search Console's own split, or the platform's list of the product's names where volume is too low | Branded clicks (`search.clicks_branded` / `search.clicks_unbranded`) are the stored split reading of branded demand | That non-branded pages caused branded demand |
| Index state | URL Inspection | A fact per page: indexed or the reason why not | |
| Core Web Vitals | Chrome UX Report | A fix shows fully after 28 days | That a lab pass means a field pass |
| Links and mentions | `earned_links` | Counts of new referring sites and of visits through them | An "authority" score. None is stored |
| Changes live | `placements` | A count of merged changes seen live | |
| Search visits that did something | Analytics | Sessions from organic search and their key events. The last 12 days are provisional, because credit is still being reassigned (M2) | Cause, from the last two weeks |

Rules for reading:

- **Totals come from ungrouped queries.** Rows grouped by query or page leave out queries
  Google does not show. The screen shows the difference as "queries not shown" (M1).
- **Fresh and final.** The last days are shown dimmed until they are final. A window ends on
  the last final day, so a screen can say "to 9 Jan" on 12 January.
- **A break in the series.** Impressions fell and average position rose for many sites on 10
  September 2025, when Google stopped serving 100 results a page (M8). History read back
  across that date carries a `source_break` annotation.
- **Frozen verdicts.** While a `core_update` annotation is open, and for seven days after it
  ends, the Analyst writes no insight that judges a change.
- **One change per page per window.** Changes that overlap share a `bundle_id` and are judged
  together (M12, chapter 15 §5).
- **Two sources.** A change is called Likely, in the words of chapter 15 §12.2, when two
  independent sources move the same way: position and the results-page reading, or Search
  Console clicks and Analytics sessions. One source alone gives Possible at most.
- **Mechanisms first.** For a small site the early reading is a fact: merged, live, indexed.
  Outcomes are read at 28 days and read again later, because every source revises (M12).
- **The ladder.** Indexed, then impressions, then a position inside the top 20, then clicks,
  then people searching for the product by name, then links (W8). The screen shows which rung
  a page is on.

## 8. The screens

| Screen | What it shows for this engine | Built from |
|---|---|---|
| ProductSearch | Clicks, impressions and click rate for the window, with source and date. The queries people typed, grouped by what they want. The pages, each with its state. The audit, passed and failed. The next pages of the content plan and why. Links earned, with the rule that none are bought or swapped. Open pull requests | `metric.search_report`, `metric.query_group_list`, `source.page_list`, `source.audit_get`, plan items, `metric.earned_link_list`, `source.pull_request_list` |
| Numbers | The search column of the table of products against surfaces: clicks and impressions with source and date, or "not connected". The state of the Search Console and Bing collectors | `metric_snapshots`, `connections` |
| NumberLineage | One value back to its collector run, its raw rows, and whether they are fresh or final | `metric_snapshots`, `search_rows` |
| Insights, Revision | "Two pages compete for one group", "this guide needs a refresh", "too few clicks to tell" | `insights`, `revisions` |
| ProductPlan | Search plan items with their decision records, gates and lead times | `plan_items` |
| Draft | The change set of a pull request, with its open slots and its checks | `drafts`, `guardrail_checks` |
| Placements | Pull requests, open and merged, and whether each change is live | `placements` |
| Calendar | Lead times, and running and announced ranking updates | `annotations` |
| Connections | Search Console, Bing Webmaster and the GitHub App, with health and last sync | `connections` |

## 9. Operations

All are in groups that [01-operations-and-mcp.md](01-operations-and-mcp.md) §2 already lists.
The lines are new. `source.pull_request_open` is also listed in [22-agent-specs.md](22-agent-specs.md)
§17 and in [12-engine-open-source.md](12-engine-open-source.md) §9, with the same effect and release.

| Operation | Effect | Release | One sentence |
|---|---|---|---|
| `source.audit_start` | `WRITE` | `none` | Starts an audit of one source with one engine's checks, and answers with a run id |
| `source.audit_get` | `READ` | `none` | One audit with its counts and its findings |
| `source.finding_list` | `READ` | `none` | Findings by check, page and state |
| `source.finding_update` | `WRITE` | `none` | Dismisses or reopens a finding, with a reason |
| `source.page_list`, `source.page_get` | `READ` | `none` | The product's pages with kind, state, index state and the window's numbers |
| `source.page_update` | `WRITE` | `none` | Sets a page's kind, query group or file, or marks it to be left alone |
| `source.page_set_list` | `READ` | `none` | Page sets with their dataset, state and kill rule |
| `source.page_set_update` | `WRITE` | `none` | Changes a set, and refuses to leave `pilot` without a recorded review |
| `source.pull_request_open` | `DANGER` | `confirm` | Opens a pull request on a connected repository from a draft that passed its checks. Refused for a draft with a failed check or an open slot |
| `source.pull_request_list`, `source.pull_request_get` | `READ` | `none` | Pull requests by state, with the task of each, and one with its change set |
| `source.indexnow_submit` | `WRITE` | `none` | Tells the IndexNow engines that addresses changed |
| `metric.search_report` | `READ` | `none` | Clicks, impressions, click rate and position by date, query, group, page, country or device, from `search_rows`, with source, state and annotations |
| `metric.query_group_list` | `READ` | `none` | The groups of queries, each with its page and its numbers |
| `metric.query_group_update` | `WRITE` | `none` | Renames a group, moves a query, or sets the page meant to answer the group |
| `metric.earned_link_list` | `READ` | `none` | Links and mentions on other sites |
| `metric.earned_link_update` | `WRITE` | `none` | Marks a mention as about this product or not |
| `metric.annotation_list` | `READ` | `none` | The dated marks that numbers are read against, by subject and period |
| `sample.tracked_query_list` | `READ` | `none` | The tracked queries, each with its last confirmed reading |
| `sample.tracked_query_add`, `sample.tracked_query_remove` | `WRITE` | `none` | Starts or stops the readings of one query in one setting |

It also uses lines that belong to other chapters. From [15-measurement.md](15-measurement.md)
§15: `metric.query`, `metric.lineage`, `metric.collect`, `metric.annotation_add`, `sample.list`,
and `sample.run`, which is `DANGER` with `confirm` and says what a reading costs before it
runs. From the rest: `plan.item_propose`, `plan.item_accept`, `task.create`, `draft.save`,
`approval.request`, `placement.record`, `insight.list`, `revision.propose` and
`connection.check`. A plan item or a revision that was accepted after the organization's wait
is read with `decision.list` and taken back with `decision.undo`
([28-running-alone.md](28-running-alone.md) §4).

## 10. Guardrails of this engine

The mechanical rules of [03-agents.md](03-agents.md) §5 are **Decided** (D46, report finding
14). This engine applies them to a change set, and adds the ones marked new. A draft that
fails one cannot become a pull request, and no setting turns them off.

| Rule | How it is checked | Why |
|---|---|---|
| No list that ranks the maker's own product first | The Reviewer, and a pattern check on titles and headings | Sites with many such lists lost 29% to 49% of their visibility in early 2026, by one analyst's reading that Google has not confirmed (W1) |
| No rating or review markup without real reviews on the page | `rating_honest` on the change set | Google's review rules (W2) |
| No invented author, testimonial, customer or number | Fact sheet check | Fabricated profiles are treated as deception (W1) |
| No text addressed to AI models, visible or hidden | Chapter 10 §10 | |
| No page per keyword variant, and no set without a dataset (new) | `variant_pages`, and the rules of §5.2 | Scaled content and doorway policies (W1) |
| No date change without a content change (new) | `dates_only` | Google's warning signs (W1) |
| No bulk machine translation (new) | One language per task, a named reader | Scaled content policy (W7) |
| No bought, swapped or automated link, no product given for a link, no link in a widget or badge (new) | No task kind exists for them. Outreach text is checked for an offer in return for a link | Link spam policy (W4) |
| A paid or sponsored link on the product's own site is marked `sponsored` or `nofollow` (new) | Parse the change set | W4 |
| No more than 50 pages in one pull request, and none outside `pr_paths` (new) | In `source.pull_request_open` | §5.2, §5.3 |
| A tool page must work (new) | `tool_works` | Claiming a tool the site does not provide is a named policy (W3) |

## 11. Differences by product type

| Product type | What search is for | What differs |
|---|---|---|
| Business platform | The main door: use-case pages, guides, a few comparisons | Queries are few and belong to one profession, so keyword volumes are often missing and the site's own impressions are the demand signal. What counts is a request for a demo, read in Analytics |
| Store app | Catching task queries on the web and handing the visitor to the store | The page ends at the store button, whose link carries a campaign token per channel (report finding 10). Installs are read in the store consoles. A store rating never goes into the page's markup |
| Browser extension, desktop software | As a store app. The hand-over is the extension store or the download | |
| Open source and developer tools | The documentation is the content | The repository's page on GitHub is often the first result for the project's name, and it is not a site the organization can verify. Search visits to it show only as a referrer in GitHub's traffic, among the top 10, kept for 14 days. Links from READMEs and curated lists are `nofollow` |
| Appliances sold to businesses | A few deep pages: documentation, integration guides | Sales take long. Conversations started count for more than clicks |

| Product | What this means |
|---|---|
| MrFix | The site is the main surface. The first plan: the audit, a use-case page for each of its three audiences, a checklist guide to QA on a plan set, one honest comparison with each product that studios really name, and one free tool. Sample figures for the window: 940 clicks and 31,200 impressions |
| Pad | Guides for setting Pad up with each drawing app, with the person's own screenshots. A page set is possible and honest only from combinations of tablet, computer and app that were really tested. Software app markup with name, category, operating system and a price of 0, and no rating. Each store button carries its campaign token |
| hopsesh | The README and the documentation are the pages. An install guide and a guide to moving a session between machines come first. Comparison and migration pages are common practice with no measured evidence, and the plan item says so. Clicks are few, so the Analyst counts mechanisms and reads GitHub's referrers every day |

## 12. What goes wrong

| What happens | What the platform does |
|---|---|
| A connection loses health | Its collectors stop and the screens show the last value with its date. A `stop` notice goes to the owner of the connection, in the app, by push and by email (28 §8). A credential whose end is known is counted in "Runs alone until" and named as the first stop before it lapses (28 §6). After it is connected again the gap is read back, as far as the provider still holds it |
| A quota is hit | The collector waits and tries again: 15 minutes for Search Console's load quota (M1). URL Inspection beyond 2,000 a day continues the next day, new pages first |
| Numbers are revised | Recent days are read again every day. A value that changed after it was shown writes a correction, seen on NumberLineage |
| A ranking update runs during a window | Verdicts are frozen (§7). The window is marked, and the comparison is repeated a week after the update ends |
| The site blocks the crawl, or is down | The checks answer `could_not_check` with the reason. Nothing is marked failed or fixed |
| The app may only read the repository | Tasks carry a change brief (§5.3). The Connections screen says what granting pull requests would allow |
| A pull request waits unread | It holds back only its own page. It stays in the digest, with one nudge 24 hours before day 30, and is closed after 30 (§5.3, 28 §8.1) |
| The base branch moved and the pull request conflicts | The platform opens a new one from the current branch and closes the old one with a link. It never rewrites history |
| A change was merged and is not live | The placement stays "merged, not live". After 48 hours the person is asked whether the site was deployed |
| The person does not fill the open slots | The draft stays gated. Filler is never written in their place, and nothing is filled in by default. After 14 days the task goes back to the plan. Nothing else waited on it |
| A results page shows a challenge, or looks corrupted | The reading is stored as failed and is not reported. A challenge goes to the person as a hand-off only when three follow in a row. A hand-off that nobody takes in 60 minutes closes, the reading is tried again later, at most 3 times, and the other readings go on (28 §4) |
| A pilot of a page set gets no impressions | The kill rule applies: improve or remove. The set is frozen |
| Clicks fall after a change went live | The Analyst proposes a revision that reverts it, as a pull request, with the evidence and the annotations of that period |
| A manual action appears | All search tasks for the product pause, and the supervisor opens a thread with the person. It is a `stop` notice: work has stopped, and only a person can read the action and decide |
| A paid source fails, or its budget is spent | Paid lookups stop and say so. The free sources go on. A paid collection above the budget is never started by default: it keeps waiting for a person (28 §4) |
| Nobody answers a proposed plan item or revision | After the organization's wait it is accepted, if it is inside the budget, needs no new connection and can be undone. It is listed under "Decided without you", with Undo (28 §4). A revision that would discard a campaign keeps waiting |

## 13. Build order

Tied to [06-phases.md](06-phases.md) §2.

| Phase | What of this engine |
|---|---|
| 1. Understand and plan | The page inventory, the checks that need only fetching, `audits` and `audit_findings`, the first search plan items from public information |
| 2. Draft and follow through | Change sets, `source.pull_request_open`, the checks of §10, change briefs, placements for pull requests, journalist and directory tasks by hand. The notices for a pull request that waits, and plan items accepted by default |
| 3. Measure | Search Console, Bing and Analytics collectors, `search_rows`, query groups, URL Inspection, IndexNow, Core Web Vitals, annotations, competing pages, refresh triggers, readings of results pages for a small set of tracked queries |
| 4. Outreach | Data-study pitches and mention notes as released emails |
| 5. Browser | The screen-only numbers of Search Console, the checks that need a rendered page at full scale, directory forms through the browser, and the standing kind `directory_form` |
| 8. Learning and power tools | Lessons about which kinds of page worked for which product type, entering the ledger |

Two things from [06-phases.md](06-phases.md) §1 are settled before phase 3 relies on them:
test 6, whether the Search Console API returns clicks under its AI scope, and test 5, how
often the platform's browser is challenged on a results page.
