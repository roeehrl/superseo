# 10 — Engine: AI answers and agent readiness

How SuperSEO gets a product named and recommended in the answers that AI assistants give, and
makes it something an agent can find, install and use. This is the surface the owner cares
about most: "make AI recommend products". Everything is **Proposed** unless a line says
**Decided** or **Assumed**. Decisions are cited as (D33), from
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.
How the platform goes on when nobody is there, and how it reaches a person, is in
[28-running-alone.md](28-running-alone.md) (**Decided**, D59 to D62, with proposed detail).
For this engine it means three things: the rounds run alone once a set is released (§5.1),
a sampling account stays signed in without a person where it can (§4.1), and a gap that
needs the person holds back only itself (§6).

The evidence is in four research notes dated 2026-12-25, cited by a letter and a section
number. **G** is [geo_ai_answers.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/geo_ai_answers.md),
**M** is [analytics_measurement.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/analytics_measurement.md),
**P** is [mcp_agent_platform.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/mcp_agent_platform.md)
and **O** is [oss_devtools_growth.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/oss_devtools_growth.md).
"G7" means section 7 of the first. "Report finding 12" points to the table of seventeen
findings in the [research report](../../reports/SuperSEO%20discovery%20and%20outreach%20research.md).
Most of this evidence comes from vendors of measurement tools or from single studies. Where a
finding is only a correlation, the text says so.

## 1. What this engine is for

Someone asks an assistant "what should I use for this?". This engine works so that the
product is among the names in the answer, is described truthfully, and can be fetched and
used by the agent that is sent for it. There are three shelves (G5).

| Shelf | What it is | Where |
|---|---|---|
| The answer | The product is named or cited when a person asks | §2 to §7 |
| The assistant's directory | A connector the assistant can call, and may suggest | §5.6 |
| The coding agent's pick | An agent chooses the product, installs it and uses it | §5.6 |

Two rules stand over everything here.

- **Decided** (D46, report finding 12, and rule 7 of [00-overview.md](00-overview.md)): a
  figure about AI answers is a share of answers over repeated runs, for each engine, with a
  range, read from the consumer interface, dated and tagged with its setting. No "rank in an
  assistant" exists anywhere in the product.
- **Decided** (D46, report finding 14): the platform never writes text addressed to a model.
  A product comes to be named by being findable, by being described by others, and by being
  true (§10).

| Stage of the loop ([03-agents.md](03-agents.md) §3) | What this engine adds |
|---|---|
| Understand | The first draft of the prompt set, and the first check of agent readiness |
| Plan | Plan items for the surface `answers`, each tied to a gap that was observed. The engine's key is `answers` ([07-blueprint.md](07-blueprint.md) §4), and its tasks carry `tasks.engine` = `answers` |
| Campaigns | The prompt set follows the campaign's audience, language and country |
| Daily queue | A listing to ask for, a thread to answer, a pull request to read, the prompt set to release. None of them stops the rounds or the rest of the engine |
| Follow through | Is the listing live, does the cited page now name the product |
| Measure | The share of answers with its range, the sources the engines cite, the trials |
| Revise | Changes to the prompt set and to the plan, once a window |

## 2. What gets a product named

### 2.1 The two mechanisms

| | A. The engine retrieves a page that names the product | B. The model already knows the product |
|---|---|---|
| What happens | The engine rewrites the question into searches of its own, fetches pages, and writes the answer from them. A product on those pages can be named | The engine answers from what the model learned in training and reads nothing. It names the products it knows, and it also writes known names into its own searches |
| How often | Whenever the engine decides to search. Google's AI Overviews always retrieve | Often. In one study 57.8% of repeated runs of one assistant did not search at all (G1) |
| What feeds it | The product's own pages being found for those searches. Other people's pages that name the product. Open doors for the engines' search crawlers. Fresh pages | Being described the same way in many places over a long time: reviews, communities, articles, video, public code and documentation |
| How fast it moves | Days to weeks after a page is indexed or changed | Only when the engine ships a new model. Months |
| How it is seen | Answers that cite sources, the pages they cite, crawler and fetcher hits in logs | Answers given with no search, and whether the product is in them |
| Evidence | The pages retrieved explain about 32% of the variation in what is cited, and the properties of a page 2.8%. When a brand's own site was among the retrieved pages it was named in about 49% to 58% of answers, against about 3% when it was not (G3). Observed, from one panel | Assistants recognised 99.4% of 112 young companies by name and still named them in 3.32% of questions where no name was given (G1). Being known is not enough. Being chosen for a question without the name in it is the hard part |

The two add up. With the brand's own site retrieved and its name in one of the engine's own
searches, the rate was 91% to 100%. A brand named in the last run, and still present in what
is retrieved, was named again about 80% of the time (G3). Getting into a category's answers
early keeps paying.

### 2.2 What feeds each, by how good the evidence is

| Feed | Mechanism | What the research found | Standing |
|---|---|---|---|
| Pages of the product's own that answer the real questions, with titles and paragraphs in the askers' words | A | Inside one site, pages that match the questions people ask are cited more. Two academic studies and the engines' own documents (G3) | Best supported |
| Open doors: search crawlers allowed, pages in Google's and Bing's index, text in HTML | A | Blocking an engine's search crawler removes a site from its answers. Blocking its training crawler does not (G1) | Documented by the engines |
| Facts that can be lifted out: numbers, prices, dates, limits, kept current | A | Held up across studies, with stated prices and recent dates showing an effect. 75% of cited pages had been updated within a year (G3) | Supported, with conditions |
| Other people's pages that name the product: comparisons, lists, small specialist sites, threads, video | A, then B | For software, single pages supplied four of the recommended products in three categories. One study found about 98% of cited pages were third-party, another found 51.1% of an assistant's software citations were vendors' own comparison pages (G2). The studies are small and disagree | Observed |
| Mentions across the web | B, and A | Mentions on a large forum went with AI mentions at 0.75, on web pages at 0.70, and at 0.54 among very small brands. The authors say they cannot call it a cause (G3) | Correlation only |
| Listings where assistants and agents look | The other two shelves | Directories and registries exist, and one says it weighs real use (G5) | Early |

What does not move a product into answers is in §10.

### 2.3 What follows for the design

- The product's own pages come first. They are in the organization's hands, and they are the
  largest lever that was observed.
- For each question, a small number of pages decide who is named. So the engine finds those
  pages and asks whether the product is on them. This is the **source gap** (§5.3).
- Mechanism B cannot be pushed. The platform counts it, keeps the product's facts the same
  everywhere, and waits for the engines' next models.
- The engines' favourite sources change fast. One assistant cited one forum in 28.8% of
  answers in May 2026 and in 0.3% in November (G2). No plan item rests on one site being
  favoured by one engine, and the sources are read again every window.

## 3. The records

This engine reads `products`, `product_profile`, `facts`, `never_say`, `audiences`, `venues`,
`accounts`, `connections`, and from [chapter 09](09-engine-search.md) §3 `site_pages`,
`search_rows` and `query_groups`. It writes `plan_items`, `tasks`, `drafts`, `approvals`,
`placements`, `insights`, `revisions` and `org_lessons`. The tables below are **new**, and
each carries `org_id` and `product_id`.

| Table (new) | Holds | Fields that matter |
|---|---|---|
| `prompt_sets` | The versioned set of prompts for one product in one setting | `version`, `state` (`draft`, `waiting_release`, `released`, `retired`), `approval_id`, `setting` (country, language), `engines`, `runs_per_round`, `ends_on`. For a release that waits: `answer_by`, `default_action` and `defaulted_at` ([28-running-alone.md](28-running-alone.md) §4) |
| `prompts` | One question, as a person would type it | `text`, `need` (what is wanted, shared by its wordings), `kind`, `origin`, `origin_ref`, `state` (`pilot`, `active`, `retired`), `added_by` |
| `sample_rounds` | One round of sampling | `set_version`, `trigger` (`schedule`, `person`), `opens_at`, `closed_at`, `planned`, `read`, `failed`, `cost` |
| `answer_mentions` | Each product named in one answer | `sample_id`, `named_product_id`, `order`, `stance` (`recommended`, `listed`, `in_passing`, `advised_against`), `described` (`accurate`, `incomplete`, `outdated`, `wrong`, `mixed_up`), `quote` |
| `answer_citations` | Each source one answer cited | `sample_id`, `url`, `host`, `position`, `cited_source_id` |
| `cited_sources` | One page that the engines cite for this product's prompts | `url`, `host`, `kind` (`own_page`, `review_directory`, `community_thread`, `comparison_article`, `list_article`, `news`, `documentation`, `video`, `store_page`, `other_product`, `other`), `names_us` (`yes`, `no`, `unknown`), `checked_at`, `venue_id`, `way_in` (`form`, `author`, `thread`, `pull_request`, `ours`, `none`) |
| `named_products` | Every product name seen in answers | `name`, `aliases`, `is_ours`, `is_competitor`, which the person confirms |
| `venue_listings` | The product's presence in one place: a directory, a review site, a registry, a curated list, an assistant's directory. A store's own listing is `store_listings` in [chapter 11](11-engine-stores.md) | `venue_id`, `kind`, `state` (`absent`, `submitted`, `listed`, `rejected`, `out_of_date`), `url`, `facts_shown`, `checked_at` |
| `agent_trials` | One trial of one coding agent with the product | `kind` (`install`, `pick`), `agent`, `image`, `instruction`, `result` (`succeeded`, `stopped`, `picked`, `named_not_picked`, `built_own`, `picked_other`), `stopped_at`, `transcript`, `duration`, `cost` |

It also uses `audits` and `audit_findings` with `engine` = `answers`, from
[chapter 09](09-engine-search.md) §3, and `annotations`, `mechanism_checks` and
`collector_runs`, which are new in [15-measurement.md](15-measurement.md) §3.

One answer is one row of the existing table `samples`. Chapter 15 §3 lists what a sample
holds. These are the fields of an answer, as this engine needs them.

| Field | Meaning |
|---|---|
| `kind` | `ai_answer` |
| `prompt_id`, `round_id`, `run_no` | Which question, which round, which repeat |
| `engine`, `interface` | The engine, and `consumer` or `api` |
| `setting` | Country and language of the session, signed in or not, the plan, and the model's name as the interface showed it |
| `asked_at`, `state` | When, and `ok` or `failed` with the reason |
| `searched`, `fanout_queries` | Whether the engine searched (`yes`, `no`, `unknown`), and the searches it showed |
| `named`, `named_first`, `named_by` | §5.2. `named_by` says what decided: `match`, `reader` or `person` |
| `in_headline` | Whether the answer counts in the window's figure (§4.2) |
| `raw`, `reader_version` | A pointer to what was captured, and the version of the reader that read it |

## 4. Connections and collectors

### 4.1 The engines

| Engine | What is read | Sign-in | The index behind its answers (G1) |
|---|---|---|---|
| ChatGPT | The web app, a new conversation for each run | A sampling account (see below) | Its own retrieval, which overlaps little with Google's or Bing's results |
| Perplexity | The web app | None | Its own index |
| Gemini | The web app | A sampling account. Google sign-in is a person's hand-off by default ([04-connections-and-browser.md](04-connections-and-browser.md) §7). A code it asks for follows "Staying signed in" below | Google |
| Claude | The web app | A sampling account | Not named by its maker |
| Google AI Overviews | The results page for the prompt, typed as a search | None | Google's search index |

- **Why the consumer interface.** An API gives a different answer. In one test the API of one
  assistant returned sources for 26% of prompts and its consumer interface for 84%. Two
  academic studies found that the API and a web search together recover about a quarter of
  the pages the consumer product cites (G7). The consumer interface is the only place where
  the real answer exists.
- **Adapters.** Each engine is one adapter behind one interface in `packages/connectors`:
  open a new conversation, type, wait for the end, read the answer and its sources, report
  the model's name and whether it searched. A sixth engine is one more adapter and one more
  rulebook entry. Copilot is not sampled at first. Its citations come first-hand from Bing
  (§4.4).
- **Sampling accounts.** One account per engine per organization, kept for sampling only. It
  is on the engine's free plan where that plan gives the answer most people get, and on a
  paid plan otherwise. The plan is part of the setting stored with each answer. The engines
  say that memory, location and custom instructions can change the searches they write (G1),
  so the account has memory switched off and no custom instructions. The person's
  own history stays out of the answers, and the sampling stays out of the person's history.
  Each account is a row in `accounts` with its own browser profile in each place it is signed
  in, and one live session at a time across them.
- **Staying signed in.** A round with a hand-off in it is not a round that runs alone. So the
  sessions of a sampling account are kept alive: a short visit before a sign-in would lapse,
  so that an engine asks less often. When an engine does ask for a code, the browser broker
  enters it where the account has a code source: an authenticator secret kept in the vault,
  or the fixed rule that reads a sign-in code from the connected mailbox (**Decided**, D62,
  [28-running-alone.md](28-running-alone.md) §5). No agent and no screen sees a code. A code
  by SMS, a CAPTCHA, a device approval and a passkey prompt still go to a person as a
  hand-off. A sign-in that will lapse is counted in "Runs alone until" for the product (28
  §6), so the person is told before the sampling stops, not after.
- **Where the browser runs.** Signed-in engines run where the account's `runs_on` says: by
  default on the runner, and in the cloud when the runner is off (D58,
  [04-connections-and-browser.md](04-connections-and-browser.md) §7.1). The place of
  every answer is known from its session (`browser_sessions.place`), beside the country. A
  cloud answer leaves from another country
  than the runner's, so it is tagged with its own setting and never put in one share with the
  runner's answers. An organization that wants one unbroken series sets the sampling account
  to "Runner only" or "Cloud only" (**Proposed**). Engines read with no
  sign-in start on the cloud broker and move to the runner when their measured challenge rate
  there passes 10%. **Assumed**, until test 5 of [06-phases.md](06-phases.md) §1 is done. The
  country the browser leaves from is stored with every answer. An answer is the answer for
  that country.
- **The API as a stand-in.** Only when a consumer interface cannot be read, only by a
  person's choice for that engine, and with search switched on. Its answers are stored with
  `interface` = `api`, drawn as a separate series named "API reading", and never joined to a
  consumer series.

### 4.2 A round

The sampling collector is a scheduled job. It drives the browser through the adapter, with no
model. The schedule is the one in [15-measurement.md](15-measurement.md) §4.2: a weekly
sampling day, and each prompt twice on each engine. A round is the work of one sampling day.

1. **Rounds are weekly.** A round opens on Monday at 00:00 UTC. The day is a setting of the
   product, changed with `sample.schedule_set`.
2. **The plan.** Every active prompt, on every engine, `runs_per_round` times. The default is
   2. Four rounds are 28 days and 8 runs of each prompt on each engine. A prompt whose share
   sits near the middle can be given 3 or 4 runs a round, for 12 or 16 (§7.3).
3. **Windows and blocks.** The screens show the last four closed rounds, as "28 days to" the
   day the last one closed. The Analyst reads by the fixed blocks of chapter 15 §5. A block
   is 28 days, so it always holds four rounds.
4. **Before it starts.** The set's version is released (§5.1), the schedule's cost was
   confirmed when it was set, the budget covers the reading, and each sampling account is
   healthy. The two approvals are different things. The schedule is about money, so it is
   never set by default. The release of the set is about the words that are typed: a person
   gives it, or for a later version the platform does after the wait (§5.1).
5. **The canary.** Each adapter first asks one fixed, neutral question. If it cannot read the
   answer, that engine is skipped for the round with the reason `interface_changed`.
6. **One run.** A new conversation, in the engine's temporary mode where it has one. The
   default model of the account's plan. Search is neither forced nor switched off, because
   answers without a search are part of what is measured. The prompt is typed exactly. The
   collector waits for the end, for at most 180 seconds, opens the list of sources, and
   captures. It sends no second message.
7. **Pacing.** The order is shuffled. The two runs of one prompt are at least 6 hours apart.
   Each engine's rulebook entry holds its pacing. **Assumed** starting value: at most 20
   conversations an hour on one account.
8. **Failures.** A failed run is tried once more inside the round. The reasons are
   `challenged`, `signed_out`, `rate_limited`, `timeout`, `interface_changed` and
   `setting_mismatch`, the last when the interface shows another model than the round's. An
   engine that declines to answer has answered: the run is `ok`, and no product is named.
9. **Closing.** A round closes when all runs are done, and at the latest 48 hours after it
   opened. Then the answers are read (§5.2) and the shares are computed again.
10. **Extra rounds.** `sample.run` starts a round at once, for the whole set, one kind or one
    prompt. Its answers are stored and shown, with `in_headline` = `false`. They never enter
    the window's figure. Otherwise a person could sample again until the figure looked better.

### 4.3 What is stored for each answer

| Stored | Where |
|---|---|
| The prompt's exact text and the set's version | Row |
| Engine, interface, setting, time, round and run | Row |
| The full text of the answer | File in R2, with a pointer |
| The sources in their order, each with its address and title | `answer_citations` |
| Whether the engine searched, and the searches it showed | Row |
| A screenshot of the answer, and the page's accessibility tree | Files in R2 |
| The browser session and its recording | `browser_sessions`, `recordings` |
| How long it took, and the adapter's version | Row |
| What the reader found | `answer_mentions`, and the row |

The answer's text, its mentions and its citations are values. They stay for as long as the
product exists, because a trend needs them. Screenshots, accessibility trees and recordings
are raw files. They are kept for 13 months by default, as chapter 15 §3 sets, and the
organization can shorten that ([02-data-model.md](02-data-model.md) §5).

### 4.4 First-hand sources

The engines themselves report a little. It costs nothing, and it is the check on the samples.

| Source | Gives | How | Limits |
|---|---|---|---|
| Search Console, generative AI scope | Impressions of the site's pages inside AI Overviews and AI Mode, by page, country and date | API, daily | The two features are reported together. No query, no position. Whether the API returns clicks is test 6 (M1) |
| Search Console Insights | Groups of similar queries where the site appeared in AI features, with a share of impressions | Screen only, weekly through the browser | Shown in five bands of 20 points, and only for groups with more than 100 impressions (M1) |
| Bing Webmaster, AI Performance | Citations, cited pages, the phrases the AI searched with ("grounding queries"), intents, topics, and the site's share of citations for a phrase. Covers Copilot and Bing's AI summaries | Screen only, weekly through the browser | A sample. About three months are kept on screen. No clicks and no names of other sites (M3) |
| Analytics, AI Assistant channel | Visits that came from an assistant | API, daily | Exists from 13 May 2026. Leaves out Google's own AI features. Visits with no referrer fall into Direct, so it undercounts (M2) |
| Logs of the site or its CDN | Hits by the engines' search crawlers, and by the fetchers that act for a user: `ChatGPT-User`, `Claude-User`, `Perplexity-User` | A new connection kind, `cdn_logs`. First adapter: Cloudflare's analytics API, which keeps at least 31 days on every plan (M4) | A user agent can be faked, so hits are checked against the addresses each engine publishes. A site with no such CDN shows "not connected" |

### 4.5 What it costs

| Cost | Size | Note |
|---|---|---|
| The engines' own plans for the sampling accounts | A fixed monthly price for each account, paid by the organization to the engine | Outside the platform's budget |
| Reading the answers | **Assumed:** a planning figure of about 0.7 cents an answer, inside a range of half a cent to 2 cents by the engine and the model that reads it. For MrFix, 56 prompts, 2 runs and 4 engines are 448 answers a round, about $3.10, and about $12.40 a window | Charged to the product's budget. Prices are data ([03-agents.md](03-agents.md) §10.4) |
| Browser time | About a minute a conversation. At the pacing above, one pass of 56 prompts takes about 3 hours on one account, so the two passes of a round fit in one day | The runner has to be on, or the account needs a cloud profile (D58) |
| An API reading | The engine's own price for a call | `sample.estimate` shows it first |
| A trial of a coding agent | **Assumed:** stopped at $2.00 | §5.6 |

`sample.estimate` gives the cost and the time of a round before it runs. A round stops when
the product's budget for sampling is spent, and says so.

## 5. What each agent does

| Agent | Its part in this engine |
|---|---|
| Researcher | Finds candidate prompts in real queries and in public words (§5.1) |
| Auditor | Checks open doors for crawlers, the facts on the product's own pages, and agent readiness (§5.5, §5.6) |
| Analyst | Reads the rounds, computes the shares, finds the source gap, writes insights (§5.3, §7) |
| Planner | Turns gaps into plan items with gates and lead times |
| Drafter, Reviewer | Write and check the pages, the listing texts, the notes and the briefs |
| Listener | Watches the cited threads, and finds the questions people ask in public |
| Outreach | Drafts notes to authors and requests for reviews. Each is a single note and an Assisted draft, so a person rewrites and releases each one, and no standing approval covers it |
| Operator | Fills in a directory's form through the browser |
| Supervisor | The only agent that changes the prompt set, the plan and the queue |
| Collectors, the reader, the trial runner | Jobs. The reader makes one small model call for each answer, under a new model task name, `analyst.read_answer`, on the fast tier ([22-agent-specs.md](22-agent-specs.md) §16) |

### 5.1 The prompt set

**Where prompts come from.** Real queries and people's own words, never a brainstorm.

| Source | What it gives |
|---|---|
| Search Console queries | The words people already type to reach the site, above all the questions and the comparisons |
| Bing's grounding queries and topics | The phrases an AI system really searched with, and the ones where other sites are cited and this one is not (G7) |
| Search Console's query groups for AI features | The groups for which the site already appears in AI features |
| The engines' own searches | Stored in `fanout_queries` during every round |
| Customers' own words | Questions the Listener finds in communities, public reviews, answers to "how did you hear about us", the audiences in the profile, and phrases the person pastes in |
| Other products' names | From `named_products`: "alternatives to X", "X or Y for a small office" |
| The person | Any prompt, added by hand |

A prompt is typed into an outside service. So it holds nothing that identifies a person or a
customer, and no words from a mail thread go into a prompt as they are. The person may put a
customer's question in their own words. `sample.prompt_add` refuses a text that has a person's
name, an email address or a customer's name in it.

**Kinds.** The examples are MrFix's sample data.

| Kind | Example | In the share |
|---|---|---|
| `best_of` | best software to check architectural drawings before submission | Yes |
| `alternative` | Sheetwise alternatives for a five person office | Yes |
| `comparison` | Sheetwise or Draftline for a small studio | Yes |
| `how_to` | how do small studios do QA on a plan set | Yes |
| `problem` | our drawing sets keep going out with sheet numbers that do not match | Yes |
| `feature` | AI tool that finds clashes between structural and MEP sheets | Yes |
| `fit` | is there a plan review tool that works in Hebrew | Yes |
| `brand` | what is MrFix and who is it for | No. Read for how the product is described |

**Size.** People word one need in very different ways, and the research advises three to five
wordings for each need (G7). Its panel for a small product is 20 to 50 needs, which is 60 to
250 prompts. SuperSEO starts smaller. **Assumed:** 12 to 20 needs with 3 to 5 wordings each,
about 40 to 60 prompts a product, and up to 8 `brand` prompts beside them. MrFix has 14 needs
in 4 wordings each, 56 prompts. The first window is a pilot. It shows how wide the ranges
are, and whether the set must grow. The hard limit is 120 prompts a product.

**Release.** **Decided** (D26, D33): a browser write inside a signed-in scope waits for a
person. Typing a prompt into a signed-in consumer interface is such a write. **Proposed:** the
set is released once, as a sequence is ([01-operations-and-mcp.md](01-operations-and-mcp.md)
§3). The approval shows the exact prompts, the engines and their accounts, the runs a round,
the pacing and the end date, and it is bound to their hash. The collector types no text that
is not in the released version. A release lasts until `ends_on`, six windows by default, and a
new one is asked for one round earlier. The task is in the person's queue under "approve". A
changed set is a new version with a new release, which shows the difference, and the old
version runs until then. Engines read with no sign-in would need no release under D26. One
rule is simpler: nothing is sampled from a set that is not released. Who may approve follows
D45.

**When nobody answers.** **Decided** (D61, [28-running-alone.md](28-running-alone.md) §4): a
new version of a prompt set does not wait for ever. Its request carries an `answer_by` time,
the organization's wait after it was asked (`default_wait_hours`, 24 by default), and it
reaches the person as a `needs_you` notice (28 §8.1). If that time passes with no answer, and
the reading stays inside the sampling budget, the platform releases the version for the next
round. The step can be undone. The set records `defaulted_at`, the event
`decision.defaulted` is written, and the weekly review lists it under "Decided without you"
with Undo (`decision.undo`). After an undo the version before runs again from the next
round, and the answers already stored keep their version.

**Proposed**, as the reading of that rule here:

- The first set of a product is always released by a person. It is the first use of the
  sampling accounts, and nobody has yet read the prompts.
- The new release of an unchanged set at `ends_on` is taken like a new version: asked for
  one round earlier, and given by the platform after the wait when nobody answers.
- A version written by a person's coding agent is never released by default. It waits for
  a person, as a coding agent's text does everywhere (28 §2.2).
- A version that changes an engine, the runs a round or the pacing waits for a person too:
  the yes before it named those ([21-state-machines.md](21-state-machines.md) §18).
- A set whose reading would pass the sampling budget keeps waiting, because that costs money.
- No kind of standing approval covers a prompt set (28 §2.2), and none is needed: once a
  version is released, the rounds run with nobody there.

**Upkeep.**

- A figure can be compared across windows only on the same prompts. So changes are few, and
  they take effect when a round opens.
- Once a window the supervisor proposes changes with their reasons. Add: a new need seen in
  queries or communities, or a new product named in answers. Retire: no sign for three
  windows that anyone asks it, or a duplicate. The changed set is a new version, and its
  release follows the rule above: a person's yes, or the platform's own after the wait.
- A wording is never edited. It is retired, and a new prompt is added.
- A new prompt is `pilot` for its first four rounds. It is sampled and shown, and it is not
  in the headline figure.
- A retired prompt keeps its answers.
- **Assumed:** when more than a fifth of the set changes in one window, the series gets a
  `source_break` annotation and the next window is a new baseline.

### 5.2 Reading an answer

An answer is text from outside. It is marked as data, and the step that reads it has no tools
and no private data, so nothing written in an answer can make the platform act
([03-agents.md](03-agents.md) §7).

| Pass | Who | Does |
|---|---|---|
| 1 | The collector, with no model | Looks for the product's name and its known aliases, parses the sources, and notes whether the engine searched. Where the match is clear, this sets `named` |
| 2 | The reader, one small model call that must fill a fixed form | Lists every product named, in order. Sets `named_first`. Says how the product is described. Flags any statement about the product that is not on the fact sheet. Decides `named` only where the match is unclear |

| What is read | Field | Meaning |
|---|---|---|
| Named | `named` | The name or an alias is in the answer's text. A link to the product's page with no name in the text is counted as cited, and not as named |
| Named first | `named_first` | The product is the first one named |
| How described | `stance`, `described`, `quote` | Recommended, listed, named in passing, or advised against. Accurate, incomplete, outdated, wrong, or mixed up with another product. With the sentence itself |
| Sources cited | `answer_citations` | Each page, in order |
| Searched | `searched` | Tells mechanism A from mechanism B |
| No product at all | | It is an answer, and it is counted. On screen it is the row "a general answer, no product" |

A match is unclear when the name is also an ordinary word, or sits inside another name. Pad
is the plain case: the word is inside "iPad". The profile marks such a name, and for it the
reader decides. `named_by` says which of the two decided, as chapter 15 §8.1 asks. A person
can overrule either on AnswerPrompt, and then `named_by` is `person`.

If pass 2 fails, a clear match stands and the share is still computed. An unclear answer
waits for the reader and is counted as not yet read. A name the reader has not seen before
goes into `named_products` as unconfirmed. The person confirms it as a competitor, or merges
it with a name already there.

### 5.3 The source gap

After each round the Analyst does five things.

1. **Collects.** It folds `answer_citations` into `cited_sources`, and counts for each source
   the share of answers that cite it, for each engine and together, by page and by site.
   Agreement between runs is better by site than by exact address (G7).
2. **Looks.** It fetches each source that at least 3% of answers cite, and checks whether the
   page names the product. A page that cannot be read is `unknown`, never `no`.
3. **Sorts.** It sets the `kind` of each source and its `way_in`.
4. **Ranks.** A gap is a source that is cited often and does not name the product. Gaps are
   ordered by the share of answers that cite them.
5. **Diagnoses each prompt.** One of: `source_gap`, the pages cited for it do not name the
   product. `page_gap`, no page of the product's own answers it. `fact_gap`, the fact sheet
   has nothing to answer it with, which becomes a question to the person. The question holds
   back nothing: no fact is confirmed by default, and the other gaps are worked on (28 §4).
   `memory_only`, the
   engines answer it without searching and do not know the product. `none`.

| The gap | The task that closes it | Route |
|---|---|---|
| A review directory's category page does not list the product | Ask for a listing | Browser, for a form with no sign-in. The listing text is approved once. A standing approval of kind `directory_form` covers further directories of the named kind |
| A community thread where nobody names the product | Answer its open questions, as the maker | The place's own route and text tier, often By hand. By hand is optional work, and nothing waits on it |
| A comparison or list article written without the product | A note to the author, with the facts and an offer to try it | Email through the outreach engine, released by a person for each note. The author is a lead of the kind `editor` ([14-engine-outreach.md](14-engine-outreach.md) §3.2) |
| No honest comparison on the product's own site | A comparison page ([chapter 09](09-engine-search.md) §5.2) | Pull request |
| The product's own guide is cited | Keep it current | Pull request |
| Another product's documentation is cited | A page of the product's own that answers the same question | Pull request |
| Videos are cited | A demo video | The person records it. Upload by API after the person's approval of that video |
| `memory_only` | Nothing direct. The work of §5.4, and time | |

### 5.4 Being described by others

What others write is what the engines retrieve most, and what models are trained on. The
platform cannot write it, and must not. It can make it more likely, and it can keep it true.

| Where | What the platform does | What it never does |
|---|---|---|
| Reviews | Drafts a request to real customers, for the review site that buyers of this product type use | Reward a review, or ask only the happy customers (report finding 14) |
| Directories | Keeps one listing in each real directory, and compares what each shows with the fact sheet. A listing that differs becomes `out_of_date` | Submit to directories in bulk |
| Communities | Finds real questions and prepares an answer for the person to give as the maker, inside the place's rules and pacing | Post under a second identity, or post the same text in two places |
| Comparisons and lists by others | Asks to be considered, and offers the facts and a way to try the product | Pay for a place in a list, or swap mentions |
| Video | A brief for a demo on the product's own channel. In one dataset a video site was in 34.8% of the answers of Google's AI Overviews (G2) | Show anything but demo data |

**One description everywhere.** The same name, the same one line and the same category in
every listing, profile and repository. No study tests this directly (G3). It is cheap, and it
is what a model's memory is made from. **Assumed.**

Some places forbid a maker from writing about their own product, an encyclopedia for one. The
rulebook marks them "not ours to write", and no task is made for them.

### 5.5 The product's own pages

| What | Why | How |
|---|---|---|
| Open doors for search crawlers | `OAI-SearchBot`, `PerplexityBot`, `Claude-SearchBot`, Googlebot and Bingbot must be allowed in `robots.txt`, and not stopped by a firewall or a CDN rule (G1) | An audit check, and a pull request |
| The choice about training crawlers stays the owner's | `GPTBot`, `ClaudeBot` and `Google-Extended` are another question, and the platform never changes them. It shows one catch: disallowing `Google-Extended` also ends grounding in the Gemini app (G1) | Shown on AnswerSources |
| A page of plain facts | What the product is, who it is for, what it costs or "pricing on request", where it runs, what it does not do. Coding agents changed their pick on one detail read on a vendor's page (G3). So the facts are complete and current, limits included | A pull request, from the fact sheet only |
| Pages that answer the question | Titles and paragraphs in the askers' words (G3) | The guides of [chapter 09](09-engine-search.md) §5.2 |
| Honest comparisons | For "alternative" and "comparison" prompts | [Chapter 09](09-engine-search.md) §5.2, with its rules |
| Text in HTML | Headings, tables and short answers, each claim near what qualifies it, and nothing important only in an image or a PDF. One engine recommends this, and another says no special writing is needed (G3). Good practice, and not a proven lever | Audit checks |
| Structured data | For being clear about what the product is, and for rich results in search. A matched test found no lift in AI citations from adding it (G3) | [Chapter 09](09-engine-search.md) §5.1. Never planned as an AI tactic |
| Documentation | Public, readable without scripts, one question to a page | §5.6 |
| Real updates | Being fresh comes from updating a page, not from a new date (G3) | [Chapter 09](09-engine-search.md) §5.5 |

### 5.6 Agent readiness

Can an assistant or a coding agent find the product, read about it, install it and use it,
with no person helping? This applies in full to open-source projects, developer tools, and
anything with a command line, an API or an MCP server. For other products the screen shows
only the checks that apply.

**The checks.** They are `audit_findings` with `engine` = `answers`. The checks on the
repository itself, such as licence, releases and issue templates, belong to the open-source
engine.

| Check | Passes when | How it is checked |
|---|---|---|
| `docs_no_script` | The main text of each documentation page is in the first HTML | A plain fetch, compared with the rendered page |
| `docs_markdown` | Each documentation page has a Markdown copy, at an `.md` address or when `text/markdown` is asked for | A fetch with that header. Three coding agents asked for Markdown by default in February 2026 (G4) |
| `llms_txt` | For developer tools only: an `llms.txt` index of the documentation exists, and the README, the documentation's header and the package metadata link to it | Fetch. The file is read when something points an agent to it (O4) |
| `readme_first_screen` | The first 40 lines say what it is, why it exists, how to install it and how to run it | Parse, and the reader |
| `install_no_prompt` | One install line finishes in a clean image with no question asked, and the version command then answers | Run in the sandbox, for each system the platform has an image for |
| `cli_for_agents` | Help and version answer. There is a way to run with no prompt. An error says what to do next | Run in the sandbox |
| `package_metadata` | Description, keywords, home page, repository and licence are set in each package manifest and on the repository | Registry and GitHub APIs |
| `changelog` | A dated changelog by version, as a file or as release notes | Fetch |
| `facts_in_text` | Price or "free", licence, supported systems and limits are stated in text on a public page | Fetch |
| `listed_registries`, `listed_curated` | The product is in the package registries of its ecosystem, and in the curated lists that fit, or a submission is open | `venue_listings` |
| `mcp_listed` | Only where the product has an MCP server: it is in the official MCP Registry and submitted to the assistants' directories | `venue_listings` |
| `mcp_tools` | Only there: each tool has a title and a truthful read-only or destructive mark, no tool mixes safe and unsafe actions, and no description gives instructions or promotes anything (P4) | Read the server's tool list |

`llms.txt` has no standing with the answer engines (§10). It is here because coding agents
read documentation directly, and are faster and cheaper on clean Markdown (G4).

**The install trial.** The trial runner starts a coding agent in a clean container that is
thrown away afterwards. The container has no project files and no credentials. It can reach
the product's own sites, its repository host, the package registries, and the platform's
model proxy, and nothing else. The agent's model key stays in the proxy. The agent gets one
instruction: install the product and do its first task, using only the public documentation
at a given address. The product's own check command decides success. The transcript, each
command, each page fetched, the place it stopped, the time and the cost are stored in
`agent_trials`.

- **Which agents.** An adapter says how one coding agent is started with no person, and which
  key it uses. The adapters are data in the admin app. The starting three are the ones the
  research studied: Claude Code, Codex and Cursor (G5; Cursor starts disabled with `is_enabled: false` until its headless CLI exposes a verified gateway base-URL override).
- **When.** After each release, which the GitHub App sees as a tag. Once a month. On request,
  with `source.trial_start`, which is a `confirm` release because it spends money.
- **How it is read.** As counts: "two of three succeeded", which is the metric
  `agents.completed` of chapter 15 §7.3. The place where the third stopped is the finding,
  and the fix is a pull request to the documentation or the install script.

**The pick trial.** A later addition. In a scratch project the agent is given a task that the
product solves, and the product is not named. The result is one of: picked, named and not
picked, built its own, picked another. The research is clear about how unsteady this is.
Three agents chose the same tool in 42% of cases, building their own code was the most common
pick in one study, and a new model version can turn a default over (G5). So a pick trial is
stored for each agent with its date and the model's name, read as counts over at least 8
runs, and nothing is promised from it.

**The directories.** Only for a product that has an MCP server of its own.

| Place | Open to | What a listing needs | How the result is seen |
|---|---|---|---|
| The official MCP Registry | Any public server | A `server.json` under a name proven through GitHub, DNS or HTTP. It is in preview. It feeds other directories, and people do not install from it (P4) | The listing exists |
| Claude's connectors directory | Anyone on a paid plan | A remote server over HTTPS, a title and a mark on every tool, OAuth where there is a sign-in, public documentation, a privacy policy and a support contact. A name of up to 100 characters, one line of up to 200, a description of up to 2,000. A server that passes the automatic scan is approved as a Community connector (G5, P4) | Health and use, on the publisher's own screen |
| ChatGPT's plugin directory | A verified person or business | One remote server, explicit marks on every tool, five positive and three negative test cases, a demo recording, an account for the reviewer. Up to 25 keywords and three starter prompts (G5, P4) | The directory says its suggestions weigh real use and return visits (G5) |

The person submits, in the directory's own portal and under their own sign-in. The platform
prepares the entry and checks the server. Submitting is optional work of the person's own,
and nothing else waits on it. Where a product has no MCP server, the Planner may
propose building one, as a plan item that states the cost: a server to build and to keep
running (G5). It is never proposed as a trick to be seen.

### 5.7 From a reading to the plan

1. A round closes. The reader and the Analyst write `insights` of these kinds:
   `answer_gap`, `answer_moved`, `described_wrong`, `source_lost` and `engine_changed`.
2. The supervisor turns the largest gaps into proposed plan items, at most three open at a
   time for a product. It chooses by the share of answers that cite the source, whether there
   is a way in, the person's time, and the organization's lessons.
3. Each item's decision record names the evidence, which is the source and its share with its
   date. It names the mechanism, A or B, and how the result will be known.
4. The result is known in two layers. First, did the mechanism fire: the listing is live, the
   page is indexed, the source now names the product, the product's page is cited. These are
   facts, kept as `mechanism_checks` (chapter 15 §11.2). Then the outcome: the share on the
   prompts that cite that source, read after one window and again after two. A plan item never
   forecasts a share.
5. The person accepts, disputes in a chat, or presses "Plan it". Accepted items become tasks
   in the queue. An item that nobody answers is accepted after the organization's wait, if it
   is inside the budget and needs no new connection, and `decision.undo` takes it back
   (**Decided**, D61, 28 §4).
6. When a task's placement is live, an annotation is written. The trend chart shows it, for
   example "comparison page went live".
7. After two windows the Analyst writes what happened, as a lesson in `org_lessons`. A kind of
   task whose mechanism fired three times with no move in the share loses priority. Only
   aggregates leave the organization ([03-agents.md](03-agents.md) §9).

## 6. The task catalog

Each row is a value of `tasks.kind`. A kind starts with its engine's key
([07-blueprint.md](07-blueprint.md) §4), which is also the task's `tasks.engine`: `answers`
for most rows. Six rows are tasks of the communities and open-source engines that this
engine asks for. They carry those engines' kinds, defined in
[chapter 13](13-engine-communities.md) §6 and [chapter 12](12-engine-open-source.md) §6, and
one task is made, by the flow of that chapter. The playbook rows that
ask for these tasks are in [08-playbooks.md](08-playbooks.md) §3: `base.panel`,
`base.crawlers`, `base.answers`, `base.compare` and `base.directories`. "PR" means that the
platform opens a pull request, with the release `confirm` that the supervisor gives itself, and the person merges it
([chapter 09](09-engine-search.md) §5.3). The text tier of a pull request is Draft ok, as
that section explains. Pages of the product's own that this engine asks for are tasks of the
`search` engine, of the kinds `search.page_new`, `search.guide_new`,
`search.comparison_page` and `search.page_refresh`
([chapter 09](09-engine-search.md) §6). Their plan item names the gap as its evidence. The
person's time is **Assumed**.

The column "With nobody there" says what becomes of a task when no person acts
([28-running-alone.md](28-running-alone.md)). Most of this engine runs alone already: the
rounds, the reading, the trials and every pull request, which the platform opens and the
person merges. A standing approval can cover two of the borrowed kinds:
`communities.directory_submission` with the kind `directory_form`, and
`communities.community_reply` where the place allows it, as
[chapter 13](13-engine-communities.md) §6 says. The email kinds are Assisted drafts and keep
a person's yes for each note. A task that waits for the person holds back only itself.

| Task kind | What is done, and by whom | Route · text tier · release | With nobody there | Lead time | Gate | Person's time | It worked when |
|---|---|---|---|---|---|---|---|
| `answers.prompt_set_release` | The person reads the set and approves it | In the app · `person`, or by default for a later version (D61) | The first set waits for a person. A later version, and the new release of an unchanged set, is released for the next round after the organization's wait, inside the sampling budget. A version written by a person's coding agent always waits (§5.1). The rounds then run alone | Same day | Sampling accounts are connected | 10 min | The round runs |
| `answers.crawler_access` | The platform allows the engines' search crawlers in `robots.txt`, and writes a brief for a firewall or CDN rule | PR, By hand for the CDN · Draft ok | The pull request is opened. The merge and the CDN rule wait, and hold back only this fix | About 24 hours at one engine (G1) | The choice about training crawlers is not touched | 5 min | Search-crawler hits appear in the logs |
| `answers.facts_page` | A page of plain facts | PR · Draft ok | Opened, from confirmed facts only. The merge waits | One window | Facts confirmed | 10 min | Indexed. `brand` prompts are answered accurately |
| `communities.directory_submission` | A listing on a directory or review page that the engines cite | Browser for a form with no sign-in: the text is approved once, then no release for each directory. By hand where an account is needed and no standing approval of kind `directory_form` covers the form · Draft ok | Goes out once the listing text is approved. A standing approval of kind `directory_form` adds directories of the named kind, also a form inside a signed-in scope | The place's own review | The place is in the rulebook. No payment for a position | 5 min | `listed`, the source names the product, then the share over two windows |
| `answers.listing_fix` | A listing is brought back in line with the fact sheet | As above | As above | Days | | 5 min | `facts_shown` matches |
| `answers.author_ask` | A single note to the author of a cited comparison or list ([14-engine-outreach.md](14-engine-outreach.md) §6.6) | Email, through the outreach engine · Assisted draft · `person`, for each note | Waits for the person's rewrite and yes: an Assisted draft, so no standing approval releases it | Weeks | One email. A follow-up only when the person asks for one. Nothing is offered but the facts and a way to try it | 10 min | The page names the product at a later check |
| `communities.community_reply` | An answer to an open question in a cited thread | The place's route and tier, often By hand and Assisted draft | By hand it is optional work, and ends as `not_posted` when the thread goes stale. Where the place lets the platform send it, a standing approval can cover it: `reply_api`, or `browser_post` on a by-hand site with "posts as you" on ([chapter 13](13-engine-communities.md) §6) | Days | The account's age and standing, pacing, and the maker says they are the maker | 15 min | The answer is live and the thread is still cited |
| `answers.review_request` | A request to customers for a review: a single note to each one ([14-engine-outreach.md](14-engine-outreach.md) §6.6) | Email, through the outreach engine · Assisted draft · `person`, for each note | Waits for the person's rewrite and yes: an Assisted draft, so no standing approval releases it | Weeks | Everyone in a segment, one email each. No reward | 10 min | Reviews are posted, as a count |
| `answers.demo_video` | A brief for a demo video. The person records it | API upload · Brief only for the recording, Draft ok for title and description · `person`, for each video | Waits: the recording is the person's own. Each upload has its own yes | One to two windows | Demo data only | 1 to 2 hours | Live, and later cited |
| `answers.description_fix` | An engine describes the product wrongly. The Analyst finds the cited page that says so. The product's own page is fixed, or its author is asked. With no page behind it, the fact is stated plainly on the facts page | As the page or the note | As the page (opened, the merge waits) or the note (waits for the person) | One window, or the next model | | 10 min | `brand` prompts are answered accurately |
| `answers.agent_docs_fix` | Documentation readable with no scripts, Markdown copies, and for a developer tool an `llms.txt` with links to it | PR · Draft ok | Opened. The merge waits | Days | The documentation is in a connected repository | 10 min | The checks pass |
| `answers.agent_install_fix` | An install line that asks nothing, and a command line that an agent can drive | PR · Draft ok | Opened. The merge waits | Days | The line passed in the sandbox | 15 min | `install_no_prompt` passes, and a trial gets past the install |
| `oss.repo_fix` | The README's first screen, package metadata, a changelog | PR · Draft ok | Opened. The merge waits | Days | | 15 min | The checks pass |
| `oss.registry_listing` | A manifest or a `server.json` as a pull request. The person publishes it | PR, then By hand · Draft ok | The pull request is opened. Publishing is the person's | The registry's own | The registry's entry rules | 15 min | `listed` |
| `oss.list_submission` | A brief for a pull request to a curated list, which the person writes | By hand · Brief only | Optional work in the person's own words. Not done: `not_posted` | The list's review | The project's age, and the list's rule against machine-written requests (report findings 5 and 15) | 20 min | Merged |
| `answers.agent_directory_submission` | The entry's fields, the test cases and a check of the tools. The person submits | By hand · Draft ok | The entry is prepared. Submitting is the person's, under their own sign-in, and nothing waits on it | Not published (P4) | The product has a remote MCP server | 1 hour | `listed`, then use |
| `oss.repo_fix` (also used for trial-stop fixes) | A fix at the place where a trial stopped | PR · Draft ok | Opened. The merge waits | Days | A stored trial | 10 min | The next trial passes that step |

## 7. The numbers

### 7.1 The measures

The catalog of metrics is in [15-measurement.md](15-measurement.md) §7.3, with the keys
`answers.named`, `answers.named_first`, `answers.cited`, `answers.sources`,
`answers.no_search`, `answers.others` and `agents.completed`. The first-hand sources have the
keys `search.ai_impressions`, `search.ai_groups`, `bing.ai_citations`, `site.sessions_ai` and
`site.ai_fetches`. This table says how this engine reads them.

| Measure | Source | How to read it | Never conclude from it |
|---|---|---|---|
| Share of answers that name the product | `samples`, the last four rounds | For each engine, and across the four assistants, with its range. AI Overviews apart | A rank. A leader among products whose ranges overlap. A change that is inside the range |
| Named first | The same | Shown with more caution: the first name changes in about a third of repeats (G7) | That the product "is number one" |
| Named with a search, and without | `searched` | Tells mechanism A from mechanism B | |
| Other products' shares | `answer_mentions` | The shares overlap, because one answer can name several | A share of the market |
| How the product is described | `brand` prompts | Counts by `described`, with the sentences | |
| Sources, and whether the product is on them | `cited_sources` | The share of answers that cite each, by page and by site | That being added to a page will move the share by that much |
| The product's own pages cited | `answer_citations` | How many of its pages are cited, and the share of answers that cite its site | |
| Gaps closed | `cited_sources`, `venue_listings`, `placements` | A count of mechanisms that fired | |
| Impressions inside Google's AI features | Search Console | By page. AI Overviews and AI Mode together | Which question was asked |
| Bing citations and grounding queries | Bing's screen | A sample of what Copilot and Bing's summaries used | Clicks, or anything about other sites |
| Visits from assistants | Analytics | A late and partial sign. Visits from assistants were about 0.32% of all traffic in one study (G7) | That few visits mean few answers |
| Fetches made for a user | Logs | The nearest sign that an assistant read a page while it answered someone | A count of people |
| Agent readiness | `audit_findings`, `agent_trials` | Checks passed out of those that apply. Trials that succeeded out of trials run | A rate |
| Use of a directory listing | The directory's own screen | Installs and runs, as read on the date shown | |

### 7.2 The share and its range

The method is the one in [15-measurement.md](15-measurement.md) §8.1. It is set out here
step by step, because this engine's screens show every part of it.

1. **Which answers.** The scheduled answers of the window with the state `ok`, for prompts
   that were `active` when asked and not of the kind `brand`. A failed run is not an answer. It is left
   out of the count and shown beside it.
2. **A cell.** One prompt on one engine in one window, 8 answers. A cell with fewer than 6 is
   "thin". It is shown as a count and is left out of the steps below.
3. **An engine's share.** Answers that name the product, divided by answers. An engine with
   more than a fifth of its cells thin is "incomplete" for that window. Its share is shown
   with that word, and it is left out of step 4.
4. **The figure across engines.** Answers that name the product over all answers, across the
   four assistants. With the same number of runs on each, that is the mean of their shares.
   AI Overviews are shown apart, since they are a feature of a results page. A page with no
   Overview counts as an answer that names no product.
5. **The range.** A 90% interval, found by drawing again. The unit that is drawn is the need,
   with all its wordings and all their answers. Draw as many needs as the set has, with
   replacement. Compute the share. Do this 2,000 times, and take the 5th and the 95th
   percentile. The level and the seed of the draw are stored, so the same data always gives
   the same range.
6. **Why needs and not answers.** Answers to one prompt are alike, and so are the wordings of
   one need. To count 1,792 answers as 1,792 independent facts would give a range of about 2
   points each way, which is far too narrow. In the sample data MrFix is named in 3% of the
   answers to one prompt and in 59% of the answers to another. That spread between prompts
   is what the range has to show.
7. **A single prompt, or a single cell.** A Wilson score interval at 90%. It behaves at 0 of
   8 and at 8 of 8.
8. **Fewer than 10 needs.** No pooled range. Counts for each prompt only. (For display formatting of percentage vs `count of base` when `base < 100`, see [15-measurement.md](15-measurement.md) §11.1.)
9. **A change between two windows.** Only the prompts that were active in both are used. The
   same draw is made on the difference. The change is called a change only when its range
   leaves out zero. Otherwise the screen shows the difference and the words "within the
   range".
10. **Other products.** The same computation, on `answer_mentions`.

### 7.3 Rules for reading

- **Why 8 runs.** The same prompt gives the same list of names less than once in a hundred
  tries, and a different first name 32% of the time. A clear leader shows after 7 or 8 runs.
  A close one is found only half the time at that number, and 60% of the time at 25 (G7). So
  8 is the floor, and a prompt whose share is between 30% and 70% can be given 12 or 16.
- **One cell says little.** Named in 2 of 8 answers is 25%, with a range of 9 to 54. Named in
  none of 8 still allows up to 25%. The grid on AnswerPrompt shows the scatter, so that the
  person sees why.
- **Each engine first.** The engines disagree with each other more than one engine disagrees
  with itself (G7). The figure across engines never hides them.
- **Answers with no search count.** They are where a new product is invisible. Leaving them
  out would make the product look better than it is (G7).
- **Never mixed.** Consumer and API answers, two countries, or the two sides of an
  `engine_release` annotation are never joined in one figure. A new model at an engine starts a
  new baseline for that engine.
- **Two windows.** No verdict on a task before two windows have passed. A paired difference
  whose range leaves out zero is Measured, in the words of chapter 15 §12.2. A move in the
  same direction in a first-hand source, such as Bing's citations, supports it.
- **Counts for small things.** Sources, listings and trials are counts.

## 8. The screens

| Screen | What it shows for this engine | Built from |
|---|---|---|
| ProductAIAnswers | The share that names the product, with its range and the change on the last window. Each engine as a sounding. Six windows as a trend, with annotations. Who is named when people ask. The prompts with the most to gain. One typical answer. Why the others are named. What the supervisor proposes | `sample.share`, `sample.prompt_list`, `sample.get`, `sample.source_list`, plan items |
| AnswerPrompt | One prompt, large. Its grid of 4 engines by 8 runs: named, named first or absent. Its share and range for each engine. Two answers side by side with the products marked. The sources its answers cited, and whether the product is on each. Why the range is wide. Beside it, the prompt set: how the prompts were chosen, their kinds, add and retire | `sample.prompt_get`, `sample.list`, `sample.set_get` |
| AnswerSources | The cited sources: the share of answers that cite each, whether the product is there, the action with its route and effort. The two mechanisms and what each needs. The tasks that would close the gaps. The notes: no text addressed to models, and `llms.txt` helps developer tools only | `sample.source_list`, `venue.listing_list` |
| AgentReadiness | The checks with their states. The prompts that should lead to the product, as soundings for each engine. The trial: which agents succeeded, and where one stopped. The fixes, as pull requests | `source.audit_get`, `source.trial_list`, `sample.share` |
| Numbers, NumberLineage | The AI answers column for each product, with source and date. One share traced back to its rounds, runs and stored answers | `metric_snapshots`, `sample_rounds` |
| Insights, Revision | The insights of §5.7 with their evidence, and a "too few answers to tell" where that is true | `insights`, `revisions` |
| Approvals, ApprovalDetail | The release of a prompt set, as the exact prompts, engines, runs, pacing and end date, and when it will be decided without the person | `approvals` |
| WeeklyReview | A version that was released without a person, under "Decided without you", with Undo | `decision.list` |
| Accounts, BrowserSession | The sampling accounts with their standing and where a sign-in code comes from, and the recording of a round's session | `accounts`, `browser_sessions` |
| Runs | A round while it runs. This is where `sample.run` shows its work | `runs` |
| `Diagrams` (sampling flow) | The path as a diagram: prompt set, round, reading, share, gap, task (consolidated into `Diagrams`) | |
| AdminConnectors, AdminRulebook | The health of each engine's adapter with its canary, and each engine's pacing | Platform tables |

An answer's text is always drawn as an outside voice, in a box marked as data. A share is
always drawn as a sounding: a point with its range.

## 9. Operations

All are in groups that [01-operations-and-mcp.md](01-operations-and-mcp.md) §2 already lists.
The lines are new, except the four marked "15", which are in
[15-measurement.md](15-measurement.md) §15 and are repeated here with what this engine adds.

| Operation | Effect | Release | One sentence |
|---|---|---|---|
| `sample.set_get` | `READ` | `none` | The prompt set: its version, state, release, setting and engines |
| `sample.prompt_list`, `sample.prompt_get` | `READ` | `none` | The prompts with kind, need, origin, state and share, and one prompt with its grid of runs |
| `sample.prompt_add`, `sample.prompt_retire` | `WRITE` | `none` | Changes the draft of the next version. A wording is never edited |
| `sample.set_release` | `DANGER` | `person` | Asks a person to release a version of the prompt set, with its engines, runs, pacing and end date. A later version, or the renewal of a set that ends, that nobody answers within the organization's wait is released for the next round, inside the sampling budget. The first set of a product, and a version written by a person's coding agent, always wait (§5.1) |
| `sample.schedule_get` | `READ` | `none` | The round's day, the runs a round, which engines are on, and the interface for each |
| `sample.schedule_set` (15) | `DANGER` | `confirm` | Sets the sampling day, the runs a round and the engines, with the cost of a window shown first |
| `sample.estimate` | `READ` | `none` | What a round would cost, and how long it would take |
| `sample.run` (15) | `DANGER` | `confirm` | Starts an extra round now for the set, a kind or one prompt. Its answers stay out of the headline |
| `sample.round_list`, `sample.round_get` | `READ` | `none` | Rounds with their planned, read and failed runs, and their cost |
| `sample.list`, `sample.get` (15) | `READ` | `none` | Answers by prompt, engine and round, and one answer with its text as outside data, its mentions and its sources |
| `sample.share` (15) | `READ` | `none` | The share with its range, level and counts, by engine, prompt, kind or window, for the product or for another named product |
| `sample.source_list`, `sample.source_get` | `READ` | `none` | Cited sources with their share, their kind, whether the product is there, and the way in |
| `sample.source_check` | `WRITE` | `none` | Reads a cited page again |
| `sample.named_list`, `sample.named_update` | `READ`, `WRITE` | `none` | The products named in answers. Confirms a competitor or merges two names |
| `venue.listing_list` | `READ` | `none` | Listings with their state and the facts they show |
| `venue.listing_check` | `WRITE` | `none` | Reads a listing again and compares it with the fact sheet |
| `source.trial_start` | `DANGER` | `confirm` | Starts a trial of one coding agent with the product, and says first what it will cost |
| `source.trial_list`, `source.trial_get` | `READ` | `none` | Trials with their result and the place they stopped. The transcript comes through `superseo_file` |

It also uses lines that belong to other chapters: `source.audit_start`, `source.audit_get` and
`source.pull_request_open` from [chapter 09](09-engine-search.md) §9, `metric.query`, `metric.annotation_add`
and `metric.check_list` from chapter 15, and `plan.item_propose`, `plan.item_accept`,
`task.create`, `draft.save`, `approval.request`, `approval.get`, `placement.record`,
`insight.list`, `revision.propose` and `account.list`. Connecting a sampling account is a
named exception to parity (D34). A coding agent that calls `sample.set_release` gets
`pending_approval` with a link. What was released without a person is read with
`decision.list` and taken back with `decision.undo`, and `queue.runway_get` says when the
sampling would stop and why ([28-running-alone.md](28-running-alone.md) §4 and §6).

## 10. What is forbidden, and what does not work

**Forbidden.** These are checks, and no setting turns them off. The first three are
**Decided** (D46, report finding 14).

| Rule | Where it is checked | Why |
|---|---|---|
| No text addressed to an AI model: in a page, a link, a file, a share button, markup, alternative text or a comment, whether visible or hidden | The mechanical rules on every draft. On a change set, a scan for hidden text and for links that open an assistant with a prompt already written | Bing's guidelines name it as a reason to demote or remove a site. A security team at Microsoft tracks "Summarize with AI" links that write a brand into an assistant's memory as an attack. In the one public test no engine obeyed the hidden text, and one marked the site unsafe (G6) |
| No invented review, testimonial, rating, customer or number | The fact sheet check | |
| No list that ranks the maker's own product first | [Chapter 09](09-engine-search.md) §10 | Such lists were cited while the brand that wrote them was left out 69% of the time (G6) |
| No page for each wording of a question | [Chapter 09](09-engine-search.md) §10 | Google names pages made for the engines' rewritten searches as abuse (G6) |
| No review that is rewarded, and no request sent only to happy customers | The outreach checks | Report finding 14 |
| No mention placed under another identity, and no payment that is not disclosed | The rulebook: the maker says they are the maker, one account for one person in one place | Google's own note on inauthentic mentions (G3) |
| The sampler asks and reads. It presses no feedback button, sends no follow-up, and tells an engine nothing about the product | The adapter has no such action | It would be manipulation, and it would spoil the sample |
| A prompt holds no personal data and no instruction | `sample.prompt_add` | §5.1 |
| An `llms.txt` holds an index of the documentation and nothing else | The scan of the change set | A file of this kind, once fed to a model, steered it in 21 of 24 answers in a pilot (G4) |

**What does not work.** The platform does not plan these. When a person asks for one, the
supervisor gives the reason.

| Tactic | What the evidence says |
|---|---|
| Structured data added in order to be cited | No lift that could be measured, in a matched test of 1,885 pages (G3) |
| An `llms.txt` in order to be cited by answer engines | No engine says it uses the file, and Google says it ignores it. In a year of verified logs it drew 0.15% of crawler requests (G4). It helps coding agents read documentation, and nothing else |
| Cutting pages into small pieces, or a special style of writing for AI | Google says neither is needed (G3) |
| Adding quotations and statistics for a gain "of up to 40%" | The gain held only for text that was already in the model's context (G3) |
| Repeating keywords | No effect, or a negative one (G3) |
| A new date on an old page | [Chapter 09](09-engine-search.md) §5.5 |
| Building a plan on one site that one engine favours | §2.3 |
| Reading the API as if it were the product | §4.1 |

## 11. Differences by product type

| Product type | What differs |
|---|---|
| Business platform | Answers lean on comparison articles, small specialist sites and vendors' own pages. In one small study review sites were 1.1% of an assistant's software citations (G2), and yet buyers read reviews. So review profiles are kept for the buyers and for the facts, and their effect on answers is measured and not assumed |
| Store app | No study covers how assistants recommend consumer or mobile apps, or whether store pages are cited (G5). The first windows are a baseline, and the source table shows what is really cited. Agent readiness mostly does not apply |
| Browser extension, desktop software | As a store app. The facts page and the store listing say the same things |
| Open source and developer tools | The coding agent's pick counts as much as the answer. Agents choose from memory and from the project's existing stack, and often write their own (G5). Agent readiness applies in full, `llms.txt` included |
| Appliances sold to businesses | Few prompts and long documents. Documentation and integration guides are the pages that get retrieved |

| Product | What this means |
|---|---|
| MrFix | 56 prompts in 14 needs. Sample figures: named in 22% of answers, range 15 to 30. Other names in the sample data: Sheetwise 43%, Draftline 29%, Clashboard 17%. The gaps: a software review directory's category page cited in 38% of answers, a thread in an architecture community in 21%, an industry blog's comparison in 17%. The first tasks: the listing, an honest comparison with Sheetwise, two answers in the thread. Of agent readiness, the documentation checks and `facts_in_text` apply. If MrFix offers a remote MCP server, the two `mcp_` checks apply and a directory submission becomes a plan item |
| Pad | A baseline first. The prompts come from how artists ask, such as using a tablet as a drawing tablet for a computer. Likely sources are video and drawing communities, which the first windows will confirm or not. The facts page says it is free, which tablets and computers it supports, and what pressure sensitivity it gives, and both store listings say the same |
| hopsesh | AgentReadiness is built for it. Its Homebrew tap and its Scoop bucket give install lines to test with no prompt. `llms.txt` applies. Trials run on every release tag, starting with 0.9. The numbers are small, so mechanisms are counted: in the sample data two of three agents installed it, and the place where the third stopped becomes a pull request |

## 12. What goes wrong

| What happens | What the platform does |
|---|---|
| An engine's interface changed | The canary fails. The engine is skipped for the round with `interface_changed`, and the platform team sees it on AdminConnectors. No figure is made from an adapter that failed its canary |
| A challenge, or a forced sign-out | The run fails. After a sign-out the broker signs in again from the vault, where platform sign-in is on for the account ([04-connections-and-browser.md](04-connections-and-browser.md) §7), and enters a sign-in code itself where the account has a code source (D62, §4.1). What it cannot pass, such as a CAPTCHA, a code by SMS or a device approval, pauses the engine after three in a row, and one hand-off goes to the person as a `stop` notice. A hand-off that nobody takes in 60 minutes closes. The sign-in is tried again later, at most 3 times, and then waits for a person (28 §4). The other engines go on. The challenge rate of each engine is recorded |
| A sampling account's sign-in is about to lapse | A short visit keeps the session alive. If the engine will still end it on a known day, that day is counted in "Runs alone until" and named as the first stop (28 §6) |
| The plan's limit is reached, or the engine answers with a smaller model | `rate_limited` pauses that engine for an hour. `setting_mismatch` repeats the run later in the round. If it still differs, the answer is stored and kept out of the headline |
| The runner is off | After 5 minutes a sampling account with a cloud profile goes on in the cloud, and those answers carry the cloud's setting ([04-connections-and-browser.md](04-connections-and-browser.md) §7.1). An account set to "Runner only", or with no cloud profile, waits: the round closes after 48 hours with what it has, and the window is shown as incomplete |
| A cell is thin, with fewer than 6 answers | It is shown as a count, with no percentage, and stays out of pooled figures |
| The reader fails, or disagrees with the plain match | Pass 1 stands. The answer is flagged (§5.2) |
| An engine ships a new model | The platform writes an `engine_release` annotation, also when the model's name in the interface changes. A new baseline starts for that engine, and it is not compared across the break |
| The release of the prompt set runs out, or nobody approves | A new release is asked for one round earlier, as a `needs_you` notice. If nobody answers within the organization's wait, the platform gives it for the next round, inside the sampling budget (§5.1, D61). Sampling stops at `ends_on` only where that rule does not reach: the reading would pass the sampling budget, a person's coding agent wrote the version, or the product's first set was never released. Then the screens say "not sampled since", and no figure is carried forward |
| A cited page cannot be read | `names_us` is `unknown`, and no gap is claimed |
| The answers name a product that does not exist, or mix two names | The name waits in `named_products` as unconfirmed. In one study assistants recommended brands that had closed (G5) |
| A source stops being cited, or stops naming the product | A `source_lost` insight. The plan items that rest on it are flagged |
| A listing is refused | `rejected`, with the reason. It is not sent again without a change |
| A trial's agent leaves its task | It can reach only the allowed addresses and holds no credential. Time and cost limits end it, and the container is thrown away |
| The budget for sampling is spent | The round stops and says so. A part of a round is never shown as a whole one. A budget that is running out is counted in "Runs alone until" beforehand (28 §6). A reading above the budget is never started by default |
| The person does nothing with the proposals | A proposed plan item is accepted after the organization's wait, if it is inside the budget and needs no new connection. It is listed under "Decided without you", with Undo (28 §4). One that needs a new connection or more money keeps waiting, and at most three stay open. A refused proposal is not made again for two windows |

## 13. Build order

Tied to [06-phases.md](06-phases.md) §2.

| Phase | What of this engine |
|---|---|
| 1. Understand and plan | The agent-readiness checks that need only fetching, the check of open doors for crawlers, a first draft of the prompt set from public words, the first plan items |
| 2. Draft and follow through | Pages of the product's own and documentation fixes as pull requests. Listings, community answers and directory submissions by hand |
| 3. Measure | Prompt sets, rounds, the reader, the share with its range, sources and gaps, the first-hand sources that have an API, the install trial. The release of a later version by default |
| 4. Outreach | Notes to authors and requests for reviews as released emails |
| 5. Browser | Signed-in sampling, in the place the account's `runs_on` names, with the release of the prompt set. Sign-in codes entered by the broker, and sessions kept alive (D62). The screen-only sources. Listings through forms, and the standing kind `directory_form` |
| 7. Admin | The adapters and their canaries on AdminConnectors, pacing on AdminRulebook, the trial agents on AdminAI |
| 8. Learning and power tools | The pick trial. Lessons about which tasks moved a share |

Samples are read through the browser
([04-connections-and-browser.md](04-connections-and-browser.md) §5), and the browser with a
sign-in comes in phase 5. This chapter settles it in this way, and
[06-phases.md](06-phases.md) §2 follows. Phase 3 reads the engines that
answer with no sign-in through an early, open-web-only build of the browser, which is tests 5
and 7 of [06-phases.md](06-phases.md) §1 put to use. It reads the engines that need a sign-in
through their API, as "API reading" series. In phase 5 those engines move to the consumer
interface, with an annotation and a new baseline.
