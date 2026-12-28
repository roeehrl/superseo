# 15 — Measurement: numbers, lineage, attribution and insights

What the platform counts, where each number comes from, how a number is traced to its rows,
what may be concluded from it, and how a conclusion becomes a proposed change. This chapter
extends [04-connections-and-browser.md](04-connections-and-browser.md) §3 and §5, the Numbers
tables in [02-data-model.md](02-data-model.md) §4, and the Measure and Revise stages of
[03-agents.md](03-agents.md) §3.

Everything is **Proposed** unless a line says **Decided**. Numbers in brackets, such as (D10),
point to the owner's decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.
Rule 7 of the design is the base of this chapter: numbers carry their source
([00-overview.md](00-overview.md) §1).

How the platform works when nobody is there is in [28-running-alone.md](28-running-alone.md)
(**Decided**, D59 to D62). This chapter counts that work (§7.9), and says what happens to a
reading and its revisions when nobody answers (§12.3).

| Short name | File |
|---|---|
| The measurement note | [analytics_measurement.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/analytics_measurement.md) |
| The AI answers note | [geo_ai_answers.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/geo_ai_answers.md) |
| The store notes | [aso_apple.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/aso_apple.md), [aso_google_play.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/aso_google_play.md) |
| The open-source note | [oss_devtools_growth.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/oss_devtools_growth.md) |
| The report | [SuperSEO discovery and outreach research.md](../../reports/SuperSEO%20discovery%20and%20outreach%20research.md) |

## 1. What measurement is for

The engines act. Measurement says what happened, how sure that is, and what to change (D10).
It serves every surface, so it is not an engine of its own: it is the Measure and Revise
stages of the loop, shared by all of them.

Its users have small numbers. A product with 23 stars or 12 replies cannot be steered by
percentages. So the design counts facts first (did the page get indexed, was the link used)
and compares outcomes only over 28 days, with the range said out loud.

Measurement also counts the platform's own work: how long it can go on alone, what went out
by itself, what was held for a person and what was decided without one (§7.9). Those numbers
say how the platform ran. They never say how a product is doing.

## 2. What makes a number worth trusting

Each rule in this chapter answers a finding.

| Finding | Source | Rule |
|---|---|---|
| Every source revises recent days: Search Console for 2 to 3 days, Analytics credit for up to 12, Apple by overwriting files | Measurement note §1, §2, §7 | Recent days are collected again, and a value says when it is provisional (§4, §5) |
| Sources forget: GitHub traffic after 14 days, Apple report files after 35, the Chrome Web Store after 2 months, package counters on rolling windows | Report, finding 8 | Collectors run daily and the platform keeps what it read (§4) |
| Stores hide small numbers: Apple under five, Google Play under an unpublished level | Report, finding 10 | "Withheld" is a state, never a zero. Store tokens are per channel (§9) |
| Many apps pass no referrer. In one experiment every visit from five networks arrived as "direct" | Measurement note §6 | One tagged link per placement (§9) |
| One AI answer is noise. The same prompt gave the same list under 1 time in 100, while the share of answers naming a brand was stable | AI answers note §7 | A share of repeated answers with a range, never a rank (§8) |
| Rank data from outside was deliberately corrupted below the first page in autumn 2026 | Measurement note §8 | "In the top 10 or not, and where", confirmed on two days (§8) |
| A split test needs about 50 organic clicks a day. A small site can only compare 28 days before with 28 after, as a direction | Measurement note §12 | 28-day blocks, one change per subject, two sources before "likely" (§5, §12) |
| "From 3 to 6 clicks" is +100% and is chance | Measurement note §12 | Counts before rates, and mechanisms before both (§11) |
| No source defines success indicators per product type. The ladders in the notes are inferences | Measurement note §12 | The funnels in §17 are **Assumed** and are tested on the first three products |

## 3. The records

| Table | New? | Holds |
|---|---|---|
| `metric_defs` | New, owned by the platform | The catalog of §7: `key`, surface, unit, how days are added up, which sources can supply it, its floor, how to read it, what never to conclude |
| `metric_sources` | Existing | What is collected for a product: the connection, the property, app or repository, the schedule, `state`, `last_ok_at`, `expires_after_days` |
| `collector_runs` | New | One run: source, start and end, state, the days it covered, rows read, the raw file in R2, the error if any |
| `metric_snapshots` | Existing | One value: metric key, product, the source's own day and time zone, dimensions, value, `withheld`, `fetched_at`, the run, the raw file and the row in it, `supersedes` |
| `samples` | Existing | One observation: kind (`ai_answer`, `web_rank`, `store_rank`), the prompt or query and its version, engine, setting, time, run number, state, whether the product was named, named first, whether the engine searched, the answer as a file, a capture. The addresses an answer cited and the other products it named are rows of `answer_citations` and `answer_mentions` ([10-engine-ai-answers.md](10-engine-ai-answers.md) §3) |
| `links` | Existing | One tagged link per placement: `tag`, form, destination, parameters. Store tokens per channel |
| `link_clicks` | New | For short links only: day, clicks, clicks judged automatic. Nothing about the visitor |
| `annotations` | New | A dated mark that numbers are read against: a placement went live, a change shipped, a test began or ended, an outside event, a source changed a definition, a gap in collection. `subject`, `kind`, `starts_on`, `ends_on`, `source`, `bundle_id`. Each engine names the kinds it writes, such as `core_update`, `engine_release`, `page_live` and `source_break`. This chapter writes `test_running`, `outside_event` and `gap`. A mark for an outside event belongs to the platform and carries no organization |
| `mechanism_checks` | New | For a task or placement: the check, `due_by`, result (fired, did not fire, unknown), the evidence it points to |
| `store_experiments` | New, in [11-engine-stores.md](11-engine-stores.md) §3 | A listing test, with `read_after`, the first day it may be read (§10) |
| `prompt_sets`, `sample_rounds` | New, in [10-engine-ai-answers.md](10-engine-ai-answers.md) §3 | The released prompts and the weekly rounds that AI answer samples belong to (§8) |
| `readings` | New | One per product and 28-day block: the block, `read_at`, state (due, read, read again), the Analyst's run |
| `insights` | Existing | `product_id`, `campaign_id`, `reading_id`, surface, kind, the sentence with its slots, evidence references, `confidence`, `confidence_reason`, mechanism, other explanations considered, `state`, `revision_id` |
| `revisions` | Existing | `campaign_id`, the insights behind it, the diff, reasoning, expected effect, risk, `state`, who decided and when. `answer_by` and `default_action` while it waits, and `defaulted_at` when it was decided without a person (§12.3) |

`metric_snapshots` and `samples` are only ever added to. A corrected value is a new row that
points at the one it replaces. Raw files are kept for 13 months by default, and an
organization can shorten that ([02-data-model.md](02-data-model.md) §5). The values stay.

## 4. Collectors

**Decided** in the first design: collecting numbers is not an agent's job
([03-agents.md](03-agents.md) §2). A collector is a scheduled job in the worker, with no
model in it, except that a number on a screen is read by the Operator
([22-agent-specs.md](22-agent-specs.md) §14). Nothing arrives by webhook for store reviews or analytics, so the platform
polls.

### 4.1 Rules for every collector

- It runs on the schedule in `metric_sources`, and on demand through `metric.collect`.
- It stores the raw response first, then reads values from it. If reading fails, the file is
  kept and the run is marked failed, so nothing is lost while the reader is fixed.
- It collects again the days its source may still revise. A value that changed becomes a new
  snapshot that supersedes the old one, and the change shows in the log of corrections (§6).
- It keeps the source's own day. Search Console counts days in Pacific Time, GitHub in UTC,
  Analytics in the property's zone. Days are never converted.
- On first connection it takes everything the source still has.
- A failed run is tried again with growing waits, five times in a day, then with the next
  day's run. `metric_sources.state` goes from ok to late to at risk.
- "At risk" means a quarter of the source's memory has passed with no good run: 9 days for Apple,
  and 1 day for GitHub traffic (override from [12-engine-open-source.md](12-engine-open-source.md) §4.2
  because each missed day loses a day of traffic permanently). It queues a task and sends a `stop` notice
  ([28-running-alone.md](28-running-alone.md) §8.1): collection from that source has stopped, and
  days will be lost.
- A connection for numbers whose credential or sign-in will lapse on a known day is counted
  in "Runs alone until" before it lapses ([28-running-alone.md](28-running-alone.md) §6). So the
  person is told while there is still time, and not on the first failed run.

### 4.2 Schedules, and what expires where

| Source | Schedule | Collected again | Expires at the source | Cost |
|---|---|---|---|---|
| Search Console | Daily, one day at a time for each search type | The last 5 days | Not stated on any page read | Free |
| Google Analytics | Daily | The last 14 days, since credit moves for up to 12 | By the property's own setting | Free, within the property's quota |
| Bing Webmaster Tools | Daily | The last 5 days | Not stated | Free |
| **GitHub traffic** | Daily, all 14 days each time | All 14 | **After 14 days**, and only the top 10 referrers and paths | Free |
| GitHub stars, forks, release downloads | Daily count. The weekly star history once a week | | The history is kept | Free |
| **Apple report files** | Daily. Every new file is fetched | The last 5 days, since a later file for a date replaces the earlier one | **Files are deleted after 35 days**, and Apple stops making reports if they are left unread | Free |
| Google Play report files | Daily look at the storage bucket | Any file that changed | Kept. Files appear 3 to 7 days late | Free |
| **Chrome Web Store** | Daily, one call for each dimension | The last 5 days | **After 2 months** | Free |
| Package counters: npm, PyPI, crates.io, Homebrew | Daily | | PyPI 180 days, crates.io 90 days per version, Homebrew rolling 30, 90 and 365 days | Free |
| Site logs through a CDN's analytics API | Daily | | 31 days at the CDN the research read | Free on its basic plan |
| Numbers that exist only on a screen | Weekly, and on reading days. Through the browser, as the signed-in user, on the runner or in the cloud by the account's `runs_on` (D58) | | Bing's AI report shows about 3 months | A browser session. A sign-in code is entered by the broker where the account has a code source (D62). A code by SMS, a CAPTCHA, a device approval or a passkey prompt is still a hand-off |
| Web rank readings | Weekly for each target query. Daily for up to 10 queries, for 14 days around a change | A changed reading is taken again the next day | | About $0.0012 for a first results page at one vendor's standard rate (measurement note §8) |
| Store rank readings | Twice weekly for each keyword and country (matching [11-engine-stores.md](11-engine-stores.md) §4.3) | The same | | About the same for a Google Play results page |
| AI answer samples | A weekly sampling day for each product: each prompt twice on each engine, at least 6 hours apart, through the consumer interface in the browser. The work of one sampling day is a round ([10-engine-ai-answers.md](10-engine-ai-answers.md) §4.2) | A failed run is tried once more inside the round | | Browser time and one model reading per answer |
| The outreach mailbox | Push, and a poll every 10 minutes ([14-engine-outreach.md](14-engine-outreach.md) §4.1) | | | Free |

The three sources in bold are why collection starts on the day a connection is made, before
any screen shows the number. What was not read in time cannot be bought back.

A paid collection is a `DANGER` operation with `confirm`
([01-operations-and-mcp.md](01-operations-and-mcp.md) §3). `metric.collect_paid` runs one-shot
per confirmation (while recurring paid sampling uses `sample.schedule_set`), and it runs inside
the product's budget. A paid collection
that would pass the budget is not run. It keeps waiting for a person, however long nobody
answers: what costs money beyond the budget is never decided by default (**Decided**, D61;
[28-running-alone.md](28-running-alone.md) §4).

Each engine chapter lists its own collectors in full, with the provider's limits. This table
is the whole set on one page, and the engine chapter wins where a detail differs.

## 5. Windows and readings

**Decided** in the first design: outcomes are judged on 28-day windows
([03-agents.md](03-agents.md) §3 and §9). Twenty-eight days is four whole weeks, so each
weekday is counted four times, and it is the comparison the research found for small sites.

| Term | Meaning |
|---|---|
| The window | The 28 days that ended yesterday, beside the 28 days before them. Every screen shows this unless another range is chosen |
| "To 9 Jan" | A source that runs behind says so on its value. Search Console is about 3 days behind, the stores 2 |
| Provisional | The value's last days can still be revised by its source. It is shown, and marked |
| A block | A fixed 28 days for one product, counted from the day the product was registered. Blocks do not move. Whatever weekday a block starts on, it holds four weekly sampling rounds |
| A reading | The Analyst's judgment of one block. It is made 7 days after the block closes, so the sources have settled. Between readings the Analysts read the rolling 28 days to yesterday every day, and an insight from that window says which of its sources are still preliminary. This rolling window is what `Insights` and `Numbers` show (**Proposed**) |
| Reading again | At the next reading, the block before is read once more. If a value behind an insight moved outside what the insight said, the old insight is marked `superseded` and replaced via `replaces_id` |
| One change per subject | A page, a listing in one language, or a repository's front page takes one attributed change per block |

The one-change rule, in practice:

- When a change to a subject goes live, an annotation is written. It ends with the block.
- A second change to the same subject within 28 days is refused by default (per [21-state-machines.md](21-state-machines.md) §19). The Planner defers the task to the next block.
- Known outside events are annotations too: a search ranking update, a store's change of a
  metric, a holiday week, a launch by the organization itself. The Researcher's scheduled
  runs add the public ones, and a person can add any.

## 6. Lineage

Any number on any screen can be opened. `metric.lineage` returns what NumberLineage shows:

| Part | Content |
|---|---|
| The value | With its unit, window, the last day it covers, and its state |
| The definition | From `metric_defs`: what is added up, over what |
| The parts | One per source. Store installs of 612 are 388 from App Store Connect and 224 from Google Play |
| The snapshots | For each part, the values per day that are current, and how many were superseded |
| The runs | The collector runs that brought them: when, how long, rows read |
| The raw rows | A sample of the rows in the stored file, and the file itself through `superseo_file` |
| What was done | Each step in words: filtered to this app, added up by day, the last 2 days provisional, 3 rows withheld by the store |
| Freshness | Data to which day, fetched when, next run when |
| Corrections | Every superseded snapshot in the window: the day, the old and new value, and why |

How it is kept true:

- A screen never holds a number of its own. It asks `metric.get` or `metric.query`, and each
  value comes back with a lineage reference built from the metric, product, dimensions and
  window.
- The path is always the same six steps: the source, the collector run, the raw file, the
  snapshot, the definition, the screen.
- An agent never types a number. A sentence written by the Analyst holds slots, and each slot
  is bound to a lineage reference. The route fills the slot when the sentence is read. So a
  number in an insight, a chat answer or a revision cannot differ from the Numbers screen.
- A value with no source is not shown. The cell says why: not connected, no data yet,
  withheld by the store, or the collector is late.

## 7. The metrics, by surface

This is the whole catalog in `metric_defs`. Unless a row says otherwise the window is the 28
days of §5. "Fresh" is how far behind the source runs. Each engine chapter says which of
these it steers by.

### 7.1 Search

| Metric | Source | Fresh | How to read it | Never conclude |
|---|---|---|---|---|
| `search.clicks`, `search.impressions` | Search Console | 3 days | Visits from Google's results, and times a page was shown. Totals are read without the query and page breakdown, which drops rows | Anything from a break in the series that an annotation explains, such as the fall in impressions when 100-result pages ended |
| `search.ctr` | Computed | 3 days | Clicks over impressions, shown from 100 impressions | A cause. It moves with the mix of queries |
| `search.position` | Search Console | 3 days | The average place of the organization's own pages, weighted by impressions | A rank. It says nothing where the site was not shown, and nothing about others |
| `search.clicks_branded`, `search.clicks_unbranded` | Search Console's branded filter | 3 days | Branded clicks are the trace of everything that cannot be tagged: word of mouth, an assistant naming the product | That a rise came from one action |
| `search.indexed` | The URL inspection method | Same day | Yes or no for one address. A mechanism, not a statistic | |
| `search.ai_impressions`, `search.ai_clicks` | Search Console, generative AI scope | 3 days | Pages shown inside Google's AI features. AI Overviews and AI Mode together, with no query and no position. Clicks through the API are unconfirmed (test 6 in [06-phases.md](06-phases.md)) | Which queries, or which of the two features |
| `search.ai_groups` | Search Console's screen, read through the browser | Weekly | Grouped queries with a share in 20-point bands, only for groups over 100 impressions | A precise share |
| `search.rank` | A sample (§8) | Weekly | In the top 10 or not, and where | A change seen on one day. A place below 10 as exact |
| `bing.clicks`, `bing.impressions` | Bing's API | 3 days | As for Google, on a smaller share of searches | |
| `bing.ai_citations` | Bing's AI screen, through the browser | Weekly | How often a page was cited in Copilot and Bing's answers, and the phrases the AI searched for. Good material for prompts | Clicks. Bing does not report them |

### 7.2 The product's own site

| Metric | Source | Fresh | How to read it | Never conclude |
|---|---|---|---|---|
| `site.sessions`, by channel, source and tag | Analytics | 1 day, settling for 2 | Visits, split by how they arrived | That "direct" means typed in. It holds every visit with no referrer |
| `site.sessions_ai` | Analytics, the AI assistant channel | 1 day | Visits sent by assistants that pass a referrer | The size of AI traffic. Apps that pass no referrer land in direct, so this is a floor |
| `site.key_events`, by tag | Analytics | Provisional for 12 days | Sign-ups, demo requests, download clicks, as the organization defined them | Credit for a recent event before it settles |
| `site.ai_fetches` | The CDN's log API, checked against the engines' published addresses | 1 day | Three kinds of visit: training crawls, search-index crawls, and fetches made while answering a person. The third is the nearest sign that an assistant used the page | That a person saw the answer |
| `site.speed_field` | Chrome's real-user report | 28 days, rolling | Loading, response and stability for real visitors | That a missing record is a fault. It means too little traffic |
| `site.speed_lab` | A lab run of the page | On demand | The same measures on a simulated phone | Real-user speed |

### 7.3 AI answers

All are samples (§8), stored per engine: ChatGPT, Perplexity, Gemini, Claude, and Google AI
Overviews as read from search results.

| Metric | How to read it | Never conclude |
|---|---|---|
| `answers.named` | The share of answers that name the product, with its range | A rank in an engine. One engine's figure from another's |
| `answers.named_first` | The share that name it first. Much less stable than being named | A leader, when two shares are close |
| `answers.cited` | The share that cite one of the organization's pages | |
| `answers.sources` | For each cited site, the share of answers that cite it, and whether the product is on it | That being listed there will change the answer |
| `answers.no_search` | The share where the engine did not search. These count, since a new product is invisible there | |
| `answers.others` | The share for each other product named | Anything about that product beyond these prompts |
| `agents.completed` | For a developer tool: of the coding agents asked to install and use it from its documents alone, how many did. "2 of 3" | A rate |

### 7.4 Stores

| Metric | Source | Fresh | How to read it | Never conclude |
|---|---|---|---|---|
| `appstore.impressions`, `.page_views`, `.first_downloads`, by source kind, territory and channel token | Apple's report files | 2 days | The funnel on the App Store. Source kinds are search, browse, web referrer and app referrer | A search term: Apple gives none. A zero where a value under 5 was withheld. Small values also carry noise |
| `appstore.sessions`, `.kept_7d` | Apple's usage reports | 2 days | First use and return, from people who agreed to share usage only | The whole user base |
| `play.installs`, `.listing_visitors`, by search term and channel | Google Play's report files | 3 to 7 days after the period | Acquisition by source. Small terms and campaigns are grouped as "Other" | A place in search results |
| `play.install_clicks`, `.listing_ctr`, `.benchmarks` | The Console's screens, through the browser | Weekly | The click measures Google moved to in June and July 2026, and anonymous peer bands | A comparison across that change: a `source_break` annotation marks the break. Anything about a named competitor |
| `cws.impressions`, `.page_views`, `.installs`, `.uninstalls`, `.users`, by source and channel | The Chrome Web Store's API | 1 day | The whole funnel of an extension | |
| `store.rating`, `store.reviews` | Each store | 1 day | As read, with its date | A trend from a handful of reviews |
| `store.rank` | A sample (§8) | Weekly | Where the app shows for a keyword in one country | A fact the store confirms. Results differ by person and by experiment |
| `store.page_to_install` | Computed | 2 days | Installs over page views, with its range, from 100 page views | A cause |

### 7.5 Open source

| Metric | Source | Fresh | How to read it | Never conclude |
|---|---|---|---|---|
| `github.views`, `.visitors`, `.clones`, `.cloners` | GitHub's traffic API | 1 day | People who looked and people who took the code. Unique cloners is the closest count of real interest | Users. Clones include machines |
| `github.referrers`, `.paths` | The same, top 10 only | 1 day | Where visitors came from | That an absent referrer sent nobody |
| `github.stars`, `.forks` | GitHub's API | Same day | Counts, and the difference in units. "17, now 23" | Why. A star cannot be tied to a placement. Who starred is not readable |
| `github.release_downloads` | GitHub's API | 1 day | Downloads per release, as daily differences | People |
| `pkg.downloads`, per registry | The registries | 1 day | A trend line | Users. Counts include mirrors, build machines and bots, and Homebrew counts installs, not people |
| `github.outside_issues`, `.outside_prs`, `.new_contributors` | GitHub's API | Same day | The contributor side of the goal | |

### 7.6 Communities and placements

| Metric | Source | Fresh | How to read it | Never conclude |
|---|---|---|---|---|
| `placement.live` | The Listener saw it, or the person said so | Same day | Yes or no, and how it was checked | That "said so" is as strong as "seen" |
| `placement.visits` | Analytics sessions with the placement's tag, or the short link's clicks | 1 day | Visits through a link that exists in one place. Ten of them are plain evidence about that placement | Reach. Most readers never click |
| `placement.reactions` | The network's API where it has one, the screen otherwise | 1 day | Points, likes, comments, as the place counts them | Value |
| `conversations.started` | Replies to placements and to mail | Same day | People who answered. One of the figures on the Today screen | |

### 7.7 Email and the CRM

Defined in [14-engine-outreach.md](14-engine-outreach.md) §12: sent, replies by kind,
conversations, outcomes, bounces, complaints, unsubscribes, stage counts.

### 7.8 What a person enters

| Metric | Source | How to read it |
|---|---|---|
| `outcome.*` | `lead.outcome_record`, or `metric.value_record` | Demos, customers, coverage. The end of a funnel that no provider reports. The source reads "entered by Dana Reyes, 11 Jan" |
| `selfreport.source` | `metric.answer_record`, called by the product's own sign-up form or by hand | The answer to "how did you hear about us", kept word for word. Read one by one at this scale, as a hint and not as a share |

### 7.9 Running alone

Five numbers about the platform's own work, from [28-running-alone.md](28-running-alone.md).
They say how the platform ran while nobody was there. Their source is the platform's own
records, so they have no collector, no connection and no raw file: `metric.lineage` opens the
rows that were counted. In `metric_defs` their surface is `measure`, since they belong to no
engine. They are never a step of a funnel, and never evidence for an insight about a surface.

| Metric | Source | Fresh | How to read it | Never conclude |
|---|---|---|---|---|
| `ops.runway_days`, for each product and for the organization | `queue.runway_get`. The worker's job `runway.compute` works it out again after every event that can move it, and once a day. The value at the end of each day is kept as a snapshot | Same day | Whole days until "Runs alone until", if no person does anything. For a product that is the earliest date among its running streams. A stream is one kind of planned outward work of one product in one place, and its date is the earliest of: the end of the standing approval it runs under, the day its planned items run out of approvals, the day its budget runs out, the day a connection or a sign-in it needs will lapse, and a decision that keeps waiting and blocks it. A stream that has already stopped has no date. For the organization it is the latest of its products' dates, and it is always read beside the organization's "First stop", the earliest of them, with what stops and what a person can do now to move it ([28-running-alone.md](28-running-alone.md) §6). Screens say "Runs alone until Mon 1 Feb" and "First stop: Thu 14 Jan", never "runway". A stream whose date is less than 2 days away raises the event `runway.low`, once, and a `stop` notice that names the stream goes out | That nothing can stop sooner: a standing approval that trips, a challenge at a sign-in or a provider's failure cannot be foreseen. That a long figure means the work is good |
| `ops.released_standing`, by product, kind of standing approval and place | The event `standing.released`: one for each item that left under a standing approval, with the item's own row in `approvals` (`kind = standing`) | Same day | "Went out by itself": a count. "20 since Mon 4 Jan: 4 on Bluesky, 3 on Mastodon, 11 review replies, 2 on X". Every item behind the count is listed in the weekly review and by `standing.release_list` | What the items brought: that is read from each placement's own numbers (§7.6, §9.4). That more is better: the caps set the most there can be |
| `ops.held_for_person`, by reason | Approval requests made for an item that was inside the scope of an active standing approval and still could not leave by itself ([28-running-alone.md](28-running-alone.md) §2.3) | Same day | "Held for you": a count, by reason: a check, the second reader, or the writer, which is text that a person's coding agent supplied. Read beside what went out: "20 went out, 5 were held: 3 by a check, 2 by the second reader". An item that waits for tomorrow because a cap is full is not held for a person, and is not counted | A fault: a held item is the checks doing their work. A rate, while fewer than 100 items were read (§11.1) |
| `ops.decided_by_default`, by kind of decision | The event `decision.defaulted`, and `decision.undone` for the ones taken back | Same day | "Decided without you": decisions the platform took after the organization's wait (`default_wait_hours`) because nobody answered, such as a plan item or a revision accepted, or a lesson applied ([28-running-alone.md](28-running-alone.md) §4). Always shown with how many were undone: "4, none undone" | That the person agreed. A decision taken by default is not a person's decision, and is never evidence of what the person wants. Many undone says that the wait is too short or that the recommendations are off, and not which of the two |
| `ops.request_wait_hours` | `approvals`: from the time a request was asked to the time a person approved it or sent it back | Same day | The median hours a request waited for a person in the window, always with the count: "median 6 hours, 14 requests". Requests that expired or were withdrawn are counted beside it, not inside it | A change from one window to the next with under 30 requests in either (§11.1). A fault of the person: a long wait for one kind of item is a reason to propose a standing approval for it |

The weekly review reads these five for its week, and Today reads the first
([28-running-alone.md](28-running-alone.md) §7). A week shows what left, whether it is live and
whether its link was used. What it changed is still judged at the 28-day reading (§5).

## 8. Samples and ranges

**Decided** (D46): AI visibility is a share of repeated answers, not a rank, and a rank
reading is a sample. The method below is proposed.

### 8.1 AI answers

The AI answers engine owns the prompts, the rounds and the reading of each answer, and sets
this method out step by step ([10-engine-ai-answers.md](10-engine-ai-answers.md) §4 and §7.2).
The two chapters state one method.

| Topic | Design |
|---|---|
| The unit | One answer to one prompt on one engine at one time, read from the consumer interface. Answers from an API differ from the product people use (AI answers note §7) |
| How many | 8 runs of each prompt on each engine in a block: two on each of four weekly sampling days. Seven or eight runs are where a clear leader shows in the research |
| The prompt set | Owned by the AI answers engine: needs, each in several wordings, released by a person and versioned. The first set of a product is always released by a person. A later version, or the renewal of a set that ends, that nobody answers within the organization's wait is released for the next round by default, if it is inside the sampling budget (D61, [28-running-alone.md](28-running-alone.md) §4). A prompt that changes starts a new series |
| What is stored | Everything in `samples` (§3), with the setting: the model label the interface showed, signed in or not, language, and the country of the address the browser used |
| "Named" | A plain match on the product's names from its profile. A model reads only the unclear cases, and the row says which method decided |
| A failed run | A wall, a challenge or an error is not an answer. It is left out of the count and shown beside it. A cell, which is one prompt on one engine in one block, with fewer than 6 good runs of 8 is "thin" and stays out of pooled figures. An engine with over a fifth of its cells thin is "incomplete" for that block |
| One prompt, one engine | Always "3 of 8". The range is a Wilson score interval, which behaves at 0 of 8 and at 8 of 8 |
| Many prompts | The share is named answers over all good answers. The range comes from drawing again: draw as many needs as the set has, with replacement, each with all its wordings and all their answers. Compute the share. Do this 2,000 times, and take the 5th and the 95th percentile |
| Why draw needs and not answers | Answers to one prompt are alike, and so are the wordings of one need. Counting 1,792 answers as 1,792 independent facts would give a range that is far too narrow |
| The level | 90%: if the whole sample were taken again, about nine times in ten the share would fall in the range. The level and the seed of the draw are stored, so the range can be recomputed |
| Under 10 needs | No pooled range. Counts per prompt only |
| A change between blocks | The difference is computed on the prompts present in both blocks, with its own range by the same draw. It is called a change only when that range leaves out zero. Otherwise the screen shows "+7 points" and the words "within the range" |
| A new model or interface | An annotation of the kind `engine_release`. The next block is a new baseline and is not compared across the break |
| Per engine | Always shown per engine first. The pooled figure is the plain share over the four assistants, with its own range. Google AI Overviews are shown apart, since they are part of a results page |

### 8.2 Rank readings

| Topic | Design |
|---|---|
| The unit | One results page for one query, country, language and device, with its time |
| What is kept | In the top 10 or not, the place if so, and which of the organization's pages. Below 10 the place is kept and marked low confidence |
| Confirming | A reading that differs from the last one is taken again the next day. Only a change seen on two separate days is reported |
| Cross-check | Where Search Console has impressions for the query, its average position must agree in direction. If it does not, Search Console wins and the reading is flagged |
| Store ranks | The same rules. A reading from Apple's public search is marked approximate: the measurement note §11 reports it places 5 to 7 of the top 10 correctly |
| No range | A reading has a confidence and a "confirmed" mark, not an interval |

## 9. Tagged links and attribution

**Decided** in the first design: one tagged link per placement, and store tokens per channel
([04-connections-and-browser.md](04-connections-and-browser.md) §5). The forms are proposed.

### 9.1 The tag

`link.mint` makes the link when a task is queued, so the draft already carries it.

| Part | Value |
|---|---|
| `tag` | The product's short name and five characters, such as `pad-7k2qf`. One per placement, never used twice |
| `utm_source` | The network: `reddit`, `hackernews`, `linkedin`, `email` |
| `utm_medium` | One of a closed list: `community`, `social`, `email`, `directory`, `creator`, `press`, `listing`, `docs` |
| `utm_campaign` | The campaign's short name |
| `utm_content` | The tag |
| Case | Always lower case. Analytics treats `Reddit` and `reddit` as two sources |

### 9.2 Two forms

| Form | Used | Counted by |
|---|---|---|
| Tag in the address | The default, and the only form in email. The link is the real address with the parameters. The reader sees where it goes | Analytics sessions that carry the tag |
| Short link | Where the destination is not the organization's own site, such as a repository or a store page, or where a long address will not do. It lives on a subdomain the organization points at the platform, such as `go.` on its own domain, and redirects once | The platform, in `link_clicks`. Clicks minus sessions gives a rough measure of previews and bots |

A place that bans shortened links gets the first form, and the rulebook entry says which. A
short link never hides a destination on another domain from a venue that forbids it.

### 9.3 Stores

| Store | Token | Why per channel |
|---|---|---|
| App Store | A campaign token of up to 30 characters in the link, one for each channel: `reddit`, `creators`, `email`, `site` | Apple shows a campaign only after five first-time downloads. A token per post would never appear |
| Google Play | The channel and campaign in the link's referrer | Small campaigns are grouped as "Other". Whether these values reach the Console is test 2 in [06-phases.md](06-phases.md) |
| Chrome Web Store | The same campaign parameters on the listing link | The API reports by each of them |

### 9.4 What can and cannot be attributed

| Result | Can it be tied to one placement? | How |
|---|---|---|
| A visit | Yes | The tag |
| A sign-up or key event in that visit | Yes, once it has settled | Analytics, after 12 days |
| A reply to an email | Yes | The thread |
| A reply in a community thread | Yes | The Listener reads the thread |
| A store install | Only to a channel, and only above the store's floor | The token |
| An install on one Android device | Only if the app reads the install referrer and reports it | Optional, built by the organization |
| A star, a clone, a package download | No | A mark on the chart at the time of the placement, and the repository's referrers. Shown beside each other, never as cause |
| Being named in an AI answer | No | The share before and after, for the prompts a change aimed at |
| Word of mouth, a shared bare address, an assistant naming the product | No | A rise in direct visits and in branded search, read as a whole |
| A customer | By the lead's record, or by what they said when asked | `selfreport.source` |

The Placements screen shows for each row only what the left column allows. Where the answer
is no, the cell is empty and says why.

## 10. Tests, and when they may be read

| Test | Where it runs | Who computes the result | May be read |
|---|---|---|---|
| A Google Play listing experiment | Play Console | Google. The result is on the Console's screen only | From `read_after`: the start plus 14 days, once the Console's own figures cover day 14 |
| An App Store product page test | App Store Connect | Apple, which marks a variant "Performing better" or "Performing worse" at its 90% level. Dashboard only | From `read_after`, the same rule. Apple shows nothing before five first-time downloads |
| Before and after, on a page or listing | The platform | The Analyst, as a direction | At the reading of the block after the change |
| Before and after, for AI answers | The platform | The difference of §8.1, with its range | At the next reading, and as a verdict on a task only after two windows |
| Two texts in one email sequence | Not offered under 100 people per text | | |

The stores engine owns listing tests: their settings, their states and their operations,
which are `store.experiment_*` ([11-engine-stores.md](11-engine-stores.md) §5.3 and §9, table
`store_experiments`). A before-and-after comparison is not a record and has no operations of
its own: it is two blocks of a metric with an annotation between them, read at a reading.
The rules below hold for every test, on any surface.

- **The start is a person's yes for that test.** The start of a store listing experiment is
  never under a standing approval, whatever its scope (D59,
  [28-running-alone.md](28-running-alone.md) §2.2). A test that waits for its yes holds up nothing
  else.
- **The date is fixed at the start.** `read_after` is set when the test begins. Until then no
  interim result is collected or shown, to a person, to an agent or in an export. The screens
  show progress only: "day 11 of 14, not read before day 14". The Analyst's table has no row
  for the variants.
- **Whole weeks.** A test runs a whole number of weeks, so every weekday is in each arm the
  same number of times.
- **The source's own verdict.** The stored result is what the store states, word for word,
  with a capture. The platform computes no second verdict from the same data.
- **No verdict.** The test is extended in steps of 7 days, to 42 days at most. Then it ends
  as "no difference shown", and the original stays.
- **The size that would matter** is written in the plan item before the start. For Pad on
  Google Play each arm gets about 56 installs in 14 days, so only a large difference can be
  told from chance, and the plan says so. A small app should test one large thing.
- **A winner is a change like any other.** It is applied as an ordinary listing change and
  judged again at the next reading, because a result on half the visitors and a result on all
  of them are not the same thing. As a listing change it meets the release rule like any
  other: a person's yes for it, or a standing approval of kind `listing_change` whose named
  fields it is inside.
- **A running test is an annotation** of the kind `test_running` on its subject. No other change to
  that subject is planned while it runs.

## 11. Small numbers: mechanisms before rates

### 11.1 How a number is shown

| Case | Shown as |
|---|---|
| A count under 30 in either window | The count and the difference in units: "23, 9 more" |
| A percentage change | Only when both windows hold 30 or more |
| A rate with under 100 in its base | "9 of 38" |
| A rate with 100 or more in its base | A percentage with its range |
| A value the source withheld | "under 5", or "withheld", never 0 |
| "A change" | Said only when the difference is more than twice the square root of the two counts added together. From 3 to 6 is not a change. From 1,640 to 1,840 is |

So a screen can show "+8%" and the Analyst can still be barred from calling it a change.

### 11.2 Mechanisms

A mechanism is the thing an action must do before any outcome can follow. Whether it fired
is a fact. Every task says, when it is queued, which check proves it and by when.

| Action | Check | Evidence | Due |
|---|---|---|---|
| A page published or changed | It is indexed | `search.indexed` | 14 days |
| A post or answer placed | It is live. Its link was used at least once | `placement.live`, `placement.visits` | 2 days, 14 days |
| A listing changed | The store shows the new text | The listing read back | 3 days |
| A submission to a directory or a list | It is listed, or the pull request is merged | The page read back | The venue's lead time |
| An email sequence | Delivered, and a person replied | No bounce. A reply | 14 days after the last step |
| A source that AI engines cite now names the product | The page names it. The engines name the product on a prompt where they did not | The page read back. 2 or more of 8 runs | The next block |
| A launch | The thread is live, and the repository's referrers show it | The network's API. `github.referrers` | 2 days |

When numbers are too few to tell, the Analyst reports the count: "two of three worked", and
which one did not, and what that points to. A mechanism that did not fire is the most useful
finding at this scale, because it says where to look.

## 12. Insights and proposed revisions

### 12.1 What the Analyst does at a reading

1. Checks the block is complete. A source that is late holds its metrics back, and the
   reading says which. Code then builds the Analyst's table: for each metric the two blocks,
   the counts, the range, the source, when it was fetched, and whether the source still
   revises those days. The Analyst reads this table and never computes a number
   ([22-agent-specs.md](22-agent-specs.md) §13).
2. Reads the mechanism checks that fell due.
3. Compares the block with the one before, metric by metric along the product's funnel
   (§17), under the rules of §11.1.
4. Reads the samples: shares, ranges and paired differences.
5. Reads the tests whose `read_after` has come.
6. Lines up the annotations, and notes every subject with more than one change, or with an
   outside event.
7. Writes insights. Each has a sentence with bound slots, its evidence, a confidence with
   the reason, the mechanism, and the other explanations it weighed.
8. Reads the previous block again and reopens what moved.
9. Proposes at most three revisions per campaign, each resting on an insight.
10. Returns all of it to the supervisor, which records it with `insight.save` and
    `revision.propose` and queues the reading for the person. The reading does not wait
    for the person: a revision that nobody answers is decided as §12.3 says. The Analyst
    writes nothing itself and reads no mail, code or chat. Its model tasks are
    `analyst.read` and `analyst.revise`.

A sample of each reading's insights is checked by a separate grader with a clean context,
against the evidence alone ([03-agents.md](03-agents.md) §9 and §10.3).

### 12.2 What may be concluded

| Confidence | Requires | Example | Shown as |
|---|---|---|---|
| Fact | A mechanism check and its evidence | "The comparison page was indexed on 4 Jan" | Not on the ladder. A check with its evidence, on a list of mechanisms |
| Measured | A test read on its date, as its source states it. Or a paired difference whose range leaves out zero | "MrFix is named in more answers than in the last block" | Holds, the third rung |
| Likely | Counts above the floor. The same direction in two independent sources. One change on the subject in the block. No outside event marked | Search Console clicks and Analytics sessions from search both rose after the guide went live | Direction, the second rung |
| Possible | One source only, or an overlapping change or event, or counts near the floor | | Counted, the first rung: the count is given, with the note "one source" |
| Too few to tell | Under the floor. Mechanisms are counted instead | "hopsesh: two of three worked" | Counted, the first rung: the count is given, with the note "too few to tell" |

The five levels are what is stored, in `insights.confidence`. The screens draw them as a
ladder of three rungs: Counted, Direction, Holds. The ladder is only a display. The stored
level decides what the Analyst may say.

Two sources are independent when they do not share a collection path: Search Console and
Analytics, a rank reading and Search Console's position, a store's installs and tagged visits
to the store link.

The Analyst may never conclude:

- a cause from timing alone, or anything stronger than Possible from one source;
- a rank in an AI engine, or a winner between two close shares;
- a change that sits inside the range;
- a per-placement effect on installs, stars or AI answers (§9.4);
- anything from a test before its date;
- success or failure against a vendor's benchmark;
- anything about a named competitor from a store console, which holds none;
- that a missing or withheld value is zero.

These are mechanical where they can be. An insight whose confidence is above what its
evidence allows is refused when the supervisor saves it.

### 12.3 Revisions

A revision is a proposed change to one campaign (D10).

| Topic | Design |
|---|---|
| Content | A diff of the campaign's settings and tasks: added, removed, changed. The reasoning, with its insights. The expected effect, as a mechanism and the outcome to read, with the reading that will judge it. The risk |
| Who proposes | The Analyst, through the supervisor. A person or their coding agent can propose one too |
| States | Proposed, accepted, rejected, in discussion, expired, applied |
| Accept | `revision.accept`. The supervisor applies the diff to the campaign and the queue. Nothing goes out by accepting: each new task meets the release rule on its own. A revision that discards a whole campaign is accepted through `campaign.discard`, with `confirm` |
| Reject | With a reason, which is kept. A rejection is evidence for the learning ledger ([16-knowledge-and-learning.md](16-knowledge-and-learning.md) §7) |
| Discuss | Opens a chat thread with the revision loaded ([05-apps.md](05-apps.md) §5) |
| No answer | **Decided** (D61): after the organization's wait (`default_wait_hours`, 24 by default) the platform accepts the revision, which is its own recommended option, and the supervisor applies the diff as it does for a person's accept. The revision has `answer_by` from the moment it is proposed. When it is accepted this way it gets `defaulted_at`, the event `decision.defaulted` is written, and the weekly review lists it under "Decided without you" with Undo ([28-running-alone.md](28-running-alone.md) §4). Accepting sends nothing out, which is why it can be undone |
| Never by default | A revision that discards a whole campaign, which cannot be undone. A revision in discussion, or one whose insight is disputed: a person has answered. A revision that a person or their coding agent proposed (**Proposed**): the default takes the platform's own recommended option (D61), and an agent outside the platform must not be able to change a campaign with nobody's yes. These keep waiting. A revision that still waits when the next 28-day reading is made expires, since its numbers are then a block old ([21-state-machines.md](21-state-machines.md) §19). The new reading may propose it again from fresh ones |
| Undo | `decision.undo`, for a Member, for as long as no task added by the revision has already gone out. The supervisor takes the diff out of the campaign and the queue again; if a task it added already went out, undo is refused (per [21-state-machines.md](21-state-machines.md) §19). The undo is kept as that person's decision against the revision, with their reason, and is evidence for the learning ledger as a rejection is. An acceptance by default is never such evidence: nobody decided it |
| One at a time | One open revision per subject. A new one replaces the old and says so |
| A dispute | `insight.dispute` sends an insight back with the person's objection. The Analyst must answer it, and the revision waits |

## 13. The catalog of tasks

None of these goes out in anyone's name, so none has a text tier. For the same reason no
standing approval covers any of them, and none needs one
([28-running-alone.md](28-running-alone.md) §2.2). "Release" is the strength from
[01-operations-and-mcp.md](01-operations-and-mcp.md) §3. Task kinds start with the engine's
key, `measure` ([07-blueprint.md](07-blueprint.md) §4). The last column says what the
platform does when no person comes. None of these tasks holds up the rest of the work.

| Task kind | What the person does | Route | Release | Lead time | Gate | Effort | It worked when | When nobody is there |
|---|---|---|---|---|---|---|---|---|
| `measure.connect` | Connects a source of numbers on Connections | By hand | Named exception: a person connects | Apple needs one step by an account admin. Play needs an account-level permission | The provider account exists | 5 to 20 min | The first run succeeds and history is filled | It waits: only a person connects (D34). The number reads "Not connected", and a plan item that needs the new connection is not accepted by default |
| `measure.repair` | Reconnects a source that is late or at risk | By hand | Named exception | Before the source's memory runs out | | 5 min | `state` is ok | It waits: only a person reconnects. The source is named in "Runs alone until" before it lapses where the day is known, and a `stop` notice goes out when it is lost. The other sources go on |
| `measure.handoff` | Completes a sign-in step the platform cannot, so that a screen-only number can be read: a code by SMS, a CAPTCHA, a device approval or a passkey prompt. A code from an authenticator app or from the connected mailbox is entered by the broker and makes no task (D62) | By hand, in the live view | Named exception | | A browser session is held | 1 min | The value is read | Nobody takes it in 60 minutes: the session closes and the reading is tried again later, at most 3 times. Then it waits for a person, and the value keeps its last day |
| `measure.enter` | Enters an outcome no provider reports | None | `none` | | A funnel step with no source | 1 min | The step has a value and a source line | The step stays an honest gap. Nothing is estimated |
| `measure.reading` | Reads the block's insights, and accepts, rejects or discusses each revision | None | `none`, or `confirm` when a revision drops a campaign | Every 28 days, 7 days after the block | The block is complete | 10 min | Every revision has a decision, the person's or the default of §12.3 | A revision that nobody answers is accepted after the organization's wait and can be undone. One that drops a campaign keeps waiting (§12.3) |

Reading a listing test is a task of the stores engine, `stores.experiment_read`, due from
`read_after` ([11-engine-stores.md](11-engine-stores.md) §6). Where an engine has a connect
task of its own (`search.connect`, `stores.connect`, `oss.connect`), that one task is made,
because the connection also lets the engine act. `measure.connect` is for a source that only
supplies numbers, such as Analytics.

## 14. The screens

| Screen | What it shows |
|---|---|
| Numbers | The organization's window. Products against surfaces as one table, each value with its source and last day, and "not connected" where nothing is collected. A trend chart with its annotations. The state of every collector, and which sources expire. The rule of §11 |
| NumberLineage | One value traced to its rows (§6): the parts, the runs, what was done, a sample of raw rows, freshness, the path as six steps, the log of corrections |
| ProductNumbers | One product's funnel for its type (§17), with honest gaps. Splits by store or source, by keyword, and by link tag. The collectors for this product. Annotations on the chart, such as the start of a listing experiment |
| Insights | Each insight as a card: the sentence, the numbers behind it with sources and a small chart, the confidence on the ladder of §12.2 and why, the mechanism, and the revision it leads to. A filter by product. "Too few to tell" is a card like any other |
| Revision | One revision: the diff of the campaign, the reasoning, the expected effect and the risk, what will change in the queue, and Accept, Reject, Discuss. While it waits, the time at which it will be decided without the person. Once it was accepted that way, "Decided without you" with the date, and Undo |
| WeeklyReview | The numbers of §7.9 for one week: what went out by itself, item by item, and how it did, each with its mechanism check and the visits on its tagged link, under the rules of §9.4 and §11. What was held for the person, by reason. "Decided without you", the revisions accepted by default among them, each with Undo. "Runs alone until" as it stands after the review. It gives no verdict on an outcome: that stays with the 28-day reading |
| Elsewhere | Today leads with "Runs alone until" and "First stop", from `queue.runway_get`. The product overview and each surface's workspace show the same values through the same routes. Calendar shows readings and test dates. Data holds exports and read-only queries. Each card's "show work" opens the Analyst's run |

## 15. Operations

In the groups `metric`, `sample`, `insight`, `revision` and `link`
([01-operations-and-mcp.md](01-operations-and-mcp.md) §2). `sample.run` is in the first
design. The others are new. Every answer of a `metric` or `sample` read carries the source,
the last day covered and a lineage reference.

Every line, with its lowest role and its screen, is in
[20-operation-catalog.md](20-operation-catalog.md) §3. The engines add operations of their
own in these groups, and those are listed in their chapters: prompts, rounds and `sample.estimate` under `sample` in chapter 10, search reports,
query groups and tracked queries in chapter 09, listing tests under `store` in chapter 11.

| Name | Effect | Release | Does |
|---|---|---|---|
| `metric.list` | `READ` | `none` | The catalog: every metric with how to read it and what never to conclude |
| `metric.get`, `metric.query` | `READ` | `none` | One value, or values by product, surface, dimension and window |
| `metric.lineage` | `READ` | `none` | The trace of one value to its snapshots, runs and raw rows |
| `metric.source_list`, `metric.runs` | `READ` | `none` | What is collected for a product and its state. The collector runs |
| `metric.source_set` | `WRITE` | `none` | Turns a free source on or off for a product, or changes its schedule |
| `metric.collect` | `WRITE` | `none` | Runs one free collector now |
| `metric.collect_paid` | `DANGER` | `confirm` | Runs one paid collector now, and says first what it will cost |
| `metric.annotation_list` | `READ` | `none` | The dated marks that numbers are read against, by subject and period |
| `metric.annotation_add` | `WRITE` | `none` | Adds a dated mark to a subject |
| `metric.value_record` | `WRITE` | `none` | A person or their agent enters an outcome, with a note |
| `metric.answer_record` | `WRITE` | `none` | Stores one answer to "how did you hear about us" |
| `metric.check_list` | `READ` | `none` | Mechanism checks, with results and evidence |
| `metric.export` | `READ` | `none` | Values and their sources as a file, through `superseo_file` |
| `sample.list`, `sample.get` | `READ` | `none` | Observations, and one answer with its text as data and its capture |
| `sample.share` | `READ` | `none` | A share with its range, level and counts, for a prompt set, engine and block |
| `sample.run` | `DANGER` | `confirm` | Takes a sample now, and says what it will cost first |
| `sample.schedule_get` | `READ` | `none` | The sampling day, the runs a round and the paid readings |
| `sample.schedule_set` | `DANGER` | `confirm` | Sets the sampling day and the paid readings, within the budget |
| `insight.list`, `insight.get` | `READ` | `none` | Insights with evidence references |
| `insight.save` | `WRITE` | `none` | The supervisor stores an insight. Refused when the confidence is above what the evidence allows (§12.2) |
| `insight.dispute` | `WRITE` | `none` | Sends an insight back with an objection |
| `insight.dismiss` | `WRITE` | `none` | Marks an insight as seen and not acted on |
| `revision.list`, `revision.get` | `READ` | `none` | Revisions with their diffs |
| `revision.propose` | `WRITE` | `none` | A person or their agent proposes a revision |
| `revision.accept` | `WRITE` | `none` | Applies the diff through the supervisor. A revision that discards a campaign is accepted through `campaign.discard`, which is `DANGER` with `confirm`. A revision that nobody answers is accepted by default after the organization's wait, and one that discards a campaign never is (§12.3) |
| `revision.reject`, `revision.discuss` | `WRITE` | `none` | Rejects with a reason, or opens a thread |
| `link.mint` | `WRITE` | `none` | Makes the one tagged link of a placement, a short link where asked, or a store token for one channel |
| `link.list`, `link.get`, `link.stats` | `READ` | `none` | Links, and visits and clicks per tag |
| `link.retire` | `DANGER` | `confirm` | Stops a short link from redirecting |

Short links are served by a public redirect route. It has no operation, and it is listed
with the routes a plain call cannot carry.

Four operations of [28-running-alone.md](28-running-alone.md) (§4, §6 and §7) carry this
chapter's numbers and decisions. They are in the groups `queue`, `weekly` and `decision`, and
that chapter holds their lines.

| Name | Effect | Release | Does |
|---|---|---|---|
| `queue.runway_get` | `READ` | `none` | The streams with their dates, each product's date, and the organization's two dates: its first stop, with what stops and what a person can do now to move it, and the date it runs alone until. The source of `ops.runway_days` |
| `weekly.get` | `READ` | `none` | The weekly review of one week, with the numbers of §7.9 for that week |
| `decision.list` | `READ` | `none` | What waits for a person, and what will be decided without one, and when. A proposed revision is in it with its `answer_by` |
| `decision.undo` | `WRITE` | `none` | Undoes a decision that was taken by default, such as a revision accepted that way, for as long as it can still be undone (§12.3) |

## 16. Guardrails specific to measurement

- A number that cannot name its source and its last day is not shown, in the page, over MCP,
  in an export or in chat.
- An agent never types a number (§6).
- The Analyst only reads. It changes no campaign and releases nothing.
- A revision is accepted by default only where that can be undone. The supervisor applies
  it, never the Analyst, and a revision that discards a campaign always waits for a person
  (D61).
- A decision taken by default is never counted as a person's decision, in a number or as
  evidence.
- The numbers of §7.9 describe the platform's own work. No insight about a surface rests on
  them, and no screen calls "Runs alone until" a runway.
- A combined value always shows its parts.
- No result of a test is readable before its date, by anyone.
- The start of a store listing experiment always needs a person's yes for that experiment.
  No standing approval covers it.
- No rank in an AI engine exists anywhere in the product.
- Sampling sessions hold no private data and no customer's sign-in. The text of an answer is
  outside text and reaches agents as data ([03-agents.md](03-agents.md) §7).
- No text is written for AI models to move a number, and no visit, click, install or star is
  ever made by the platform. The platform's own readings are excluded from every count it
  can exclude them from.
- Mail content never enters a metric, only counts.
- Other organizations' numbers are never shown. A store's peer bands are shown as the store
  gives them: anonymous.
- A paid collection needs `confirm` and stops at its budget, and says so. One that would
  pass the budget waits for a person and is never run by default (D61).

## 17. Differences by product type

The funnel is the row of steps ProductNumbers shows. The funnels are **Assumed**: the
research found no source that defines them (measurement note §12).

| Product type | Funnel | Notes |
|---|---|---|
| Store apps | Impressions, page views, installs, first use, kept after 7 days | The last two come from people who share usage, and may be withheld. Attribution stops at the channel |
| Browser extensions | Impressions, page views, installs, weekly users, uninstalls | The one store with a full API. Collected daily, since it forgets in 2 months |
| Desktop software and plugins | Site visits, download clicks, first runs if the product reports them | No store in the middle, so tags work to the download click |
| Open source | Repository visitors, unique cloners and package installs, stars, issues and pull requests from outside, new contributors | No step can be tied to a placement. Mechanisms carry most readings |
| Security and office appliances | Impressions, visits, image downloads or demo requests, pilots, customers | The last steps are entered from the CRM. Cycles are longer than a block, so a reading follows leads through stages |
| Business platforms | Impressions, visits, demo requests, customers | The same |

For the first three products:

| Product | What measurement looks like |
|---|---|
| MrFix | Enough search traffic for percentages: 940 clicks in the window. AI answers are its second surface: 56 prompts, 8 runs, 4 engines, so the pooled range comes from drawing prompts. Demo requests are a key event on the site. Customers are entered from the CRM |
| Pad | The store funnel. 612 installs is two sources, so lineage shows both parts. Apple's files are fetched daily and its tokens are per channel. The Google Play listing experiment is read on its date and not before. First use and kept after 7 days are honest gaps until usage data is connected |
| hopsesh | Small counts everywhere: 23 stars, 212 unique cloners in 14 days, 64 Homebrew installs in 30. No percentages. Daily collection matters most here, since GitHub forgets in 14 days. The 0.9 launch is read as mechanisms: the thread was live, the referrers showed it, the list pull requests merged or not |

## 18. What goes wrong

| What happens | What the platform does |
|---|---|
| A collector fails | Retries (§4.1). The value keeps its last day and is marked late. Nothing is filled in or estimated |
| A source is about to forget days that were not read | "At risk": a `stop` notice ([28-running-alone.md](28-running-alone.md) §8.1) and a `measure.repair` task, while the days can still be read. It nudges until someone acts or answers "Leave it until" |
| Days were lost | An annotation of the kind `gap`. A window that touches the gap says so, and the Analyst does not compare across it |
| A source revises a value | A new snapshot supersedes the old. The correction is logged. An insight whose basis moved is marked `superseded` and replaced via `replaces_id` at the next reading |
| A source changes what a metric means | An annotation of the kind `source_break`. The series is drawn with a break and is not compared across it |
| Access is lost | The connection's health turns, the collector stops asking, a task is queued, and a `stop` notice goes to the connection's owner. Where the day of the lapse was known, "Runs alone until" named it beforehand ([28-running-alone.md](28-running-alone.md) §6) |
| A screen changed its layout | The browser reading fails its checks and stores no value. A wrong number is worse than none. The capture is kept for the repair |
| A sign-in code is asked for during a screen reading | Where the account has a code source, the broker enters the code and the reading goes on. No agent and no screen sees a code (**Decided**, D62; [28-running-alone.md](28-running-alone.md) §5). A code by SMS, a CAPTCHA, a device approval or a passkey prompt is a hand-off, and the value waits. A hand-off that nobody takes in 60 minutes closes the session. The reading is tried again later, at most 3 times, and then waits for a person |
| An AI engine blocks or challenges the sampling | The run is failed, tried once more, and counted as failed. The engine may be "incomplete" for the block, and no pooled figure uses it |
| A rank reading is wrong | It does not survive the second day, or it loses to Search Console (§8.2) |
| Numbers are too few | "Too few to tell", with the mechanisms counted. This is a normal reading |
| The block is not complete on reading day | The reading waits up to 7 more days for the late source, then runs without it and says which metrics are missing |
| The person does not come to a reading | Each proposed revision was told in a `needs_you` notice, which says when it will be decided without the person ([28-running-alone.md](28-running-alone.md) §8.1). After the organization's wait each revision is accepted by default, marked, and listed under "Decided without you" with Undo. A revision that discards a campaign keeps waiting, and expires at the next 28-day reading (§12.3) |
| A revision accepted by default was wrong | Undo, in the weekly review or on Revision (`decision.undo`). The diff is taken out again unless a task it added has already gone out (in which case undo is refused). It is counted in `ops.decided_by_default` as undone |
| A stream is less than 2 days from its date | The event `runway.low`, once for that stream, and a `stop` notice that names the stream and the one thing to do. Everything that does not depend on that stop goes on |
| The sampling budget is spent | The round stops and says so. A part of a round is never shown as a whole one. The window then has fewer answers and a wider range, which is shown |
| A person enters a wrong outcome | It can be corrected. The old entry stays as superseded, with who changed it |

## 19. Build order

Tied to [06-phases.md](06-phases.md) §2.

| Phase | Contents |
|---|---|
| 1 | With the GitHub App: the GitHub traffic collector and the package counters, storing from the first day although no screen shows them yet. The phase plan puts these two ahead of the other collectors, because 14 days of memory cannot be bought back |
| 2 | `links`, `link.mint`, tags in drafts, `placement.visits` from tagged sessions, `mechanism_checks` for placements. With the first standing approvals: the five numbers of §7.9, `queue.runway_get` and the job `runway.compute`, read by Today and the weekly review. They become rows of `metric_defs` with lineage when that table arrives in phase 3 |
| 3 | `metric_defs`, the collectors for Search Console, Analytics, both stores and the Chrome Web Store, `metric.get` with lineage, Numbers, NumberLineage and ProductNumbers. Then samples with ranges, rank readings, tests, readings, the Analyst, Insights and Revision, with a revision that nobody answers accepted by default and its Undo (§12.3). Done when each product has its funnel and one revision was proposed from data |
| 5 | Numbers that exist only on a screen, through a signed-in browser session |
| 7 | The platform's view of collector health across organizations, in the admin app's Operations. The numbers of §7.9 across organizations, as counts and never as text ([25-running-it.md](25-running-it.md)) |
| 8 | Readings, rejected revisions and mechanism counts feed the learning ledger |

Before phase 3, tests 2 and 6 of [06-phases.md](06-phases.md) §1 settle two cells of this
chapter: whether Google Play carries campaign values through, and whether Search Console
returns clicks under its AI scope.
