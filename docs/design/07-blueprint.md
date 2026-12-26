# 07 — The blueprint

The whole platform on one read: what it is and for whom, what it holds, how the work moves,
what a day looks like, what "found" means, what it never does, and where each part is designed
in detail. This file adds almost no mechanism of its own. It joins the first design
([00](00-overview.md) to [06](06-phases.md)) to the chapters that follow, and names the chapter
that owns each part.

Everything is **Proposed** unless a heading or a line says **Decided** or **Assumed**. Numbers
in brackets, such as (D33), point to the decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.
"The report" is the
[research report](../../reports/SuperSEO%20discovery%20and%20outreach%20research.md), and a
name such as `community_launch_playbooks.md` is a file in
`research_notes/SuperSEO discovery and outreach research/`.

The sample names and numbers (Codonic, Dana, MrFix, Pad, hopsesh, Tuesday 12 January 2027)
come from the mockups' sample world, `mockups/kit/WORLD.md`. They are examples for a design
review, not forecasts. Screen names such as `Main` or `ApprovalDetail` are the mockup screens
listed in `mockups/kit/BRIEF.md`.

## 1. What it is, and for whom  (Decided in outline, D4 to D16)

SuperSEO gets an organization's products discovered: in search, in the answers AI assistants
give, in app stores, on GitHub, in communities and through email outreach. AI agents do the
work. A person approves everything that goes out in their name. A coding agent can do
everything the page can, through an MCP connector (D16, D39).

It is built for an organization whose products are good and have no users, and where nobody's
job is discovery. That is the owner's own case: the owner is the first and, until the lawyer's
audit, the only user (D29, D53). It is still designed as a product for other organizations
(D47).

| Who | What they want | How they use it |
|---|---|---|
| A maker or a small team | To be found, without becoming a full-time marketer | The daily queue: about 35 minutes (§5) |
| The same person, working in a coding agent | To do it without leaving their editor | The MCP connector (§6) |
| A power user | To see and steer how the agents think | Power mode: the agent map, runs, instructions, knowledge (D18) |
| The platform team | To run it, and to set what each organization sees | The admin app (D19, D22) |

What the platform does, in three parts. This split is the release rule (D33, D34), stated for a
reader who has not met it yet.

| Part | Contents |
|---|---|
| The platform does it by itself | Learns the product, audits the product's own site, repository and listings, researches, plans, listens for conversations, drafts, collects numbers, proposes revisions. Opens pull requests on the customer's own repository. Writes in the browser outside any signed-in scope, within the guardrails (D26) |
| It waits for a person's approval | Anything that goes out in the person's name: an email or a sequence, a post or a comment, a store listing change, a browser write inside a signed-in scope. Also billing changes and deleting data (D33). Merging a pull request stays with the customer |
| Only a person can do it | Hand over a credential, approve an agent's login, enrol a runner, change members and roles, type in a hand-off, give an approval (D34). Write and post in a place that wants the maker's own words (D30) |

Three findings of the research explain this shape. They are restated here because every later
chapter leans on them.

| Finding | Where | What it means for the product |
|---|---|---|
| No product plans across web search, AI answers, app stores, open-source discovery and outreach, and none plans by product type | `competitive_landscape.md` §2 | The plan is built per product type ([08-playbooks.md](08-playbooks.md)), over all surfaces at once |
| The products that send by themselves are the ones with banned accounts. A founder who approved every reply still lost an account through frequency and promotional share | The report, finding 6; `competitive_landscape.md` §1 and §3 | Approval is necessary and not enough. Routes, text tiers and pacing are part of the product |
| Hacker News, Stack Overflow, Lobsters, some subreddits and the main curated lists reject machine-written text. X, LinkedIn, Reddit, Discord and Hacker News have written rules against automating a personal account | The report, findings 4 and 5; `community_launch_playbooks.md` §10 | In those places the platform prepares and the person writes or submits |

SuperSEO is therefore not a scheduler that posts for you, not a rank tracker and not a bulk
mailer. It is a planner and a preparer that keeps a person in the act of speaking, and a
recorder of what came of it.

## 2. The objects  (tables as in [02](02-data-model.md); the relations are Proposed)

Twenty objects carry the product. Each row names the table from
[02-data-model.md](02-data-model.md) §4, who writes it, the operation group from
[01-operations-and-mcp.md](01-operations-and-mcp.md) §2, and the screen where it is seen.

| Object | What it is | Tables | Who writes it | Group | Seen on |
|---|---|---|---|---|---|
| Organization | A customer. Every customer row belongs to one | `organizations`, `memberships`, `org_settings` | A person. Settings by an admin | `org`, `member`, `settings` | `Settings` |
| Product | One thing to be discovered, with its type and its sources | `products`, `product_sources` | A person registers it. The Learner records what it read from each source | `product`, `source` | `Products`, `ProductOverview` |
| Profile | What the platform understands about the product, versioned, with the questions it still has | `product_profile` | The Learner proposes, a person confirms, the supervisor records | `product` | `Onboard3Profile`, `ProductProfile` |
| Fact sheet and never-say list | The only claims a draft may make, and what is never said. Kept per organization and per product | `facts`, `never_say` | The Learner proposes. A person confirms each fact | `fact` | `ProductProfile` |
| Audience | A defined group of people the product is for | `audiences` | The supervisor proposes, a person confirms | `audience` | `ProductProfile`, `Campaign` |
| Plan | The current plan for one product | `plans` | The supervisor, from the Planner's proposal | `plan` | `ProductPlan` |
| Plan item | One thing worth doing, with its decision record (below) | `plan_items` | The Planner proposes. A person accepts or disputes | `plan` | `Onboard4Plan`, `ProductPlan` |
| Campaign | A plan of action for one product and one audience (D7) | `campaigns` | The supervisor | `campaign` | `Campaign` |
| Task | One piece of work in the queue: kind, venue, route, text tier, due date, owner, state | `tasks` | The supervisor: from a plan item, or from a conversation the Listener found | `task`, `queue` | `Main`, `Calendar` |
| Draft | Text for one venue, in versions. Each version names its author: an agent, the person, or the person's coding agent. For a Brief only place it is a brief and holds no prose | `drafts`, `draft_versions`, `guardrail_checks` | The Drafter, the person, a coding agent | `draft` | `Draft`, `Brief` |
| Approval | A person's yes to one exact payload, recorded under their own signed-in session | `approvals` | Any caller may ask. Only a person gives | `approval` | `Approvals`, `ApprovalDetail` |
| Placement | What went out: the address, the route, who posted it, when it was seen live, and its one tagged link | `placements`, `links` | The sender, or the person's own report | `placement`, `link` | `Placements` |
| Lead | A person or organization worth writing to (buyer, partner, editor, creator, reviewer, curator, maintainer, contributor), with a stage and a history | `leads`, `lead_events` | The Outreach agent proposes. A person reviews the list, and approves the names where the sequence is released | `lead` | `Leads`, `LeadDetail` |
| Thread | A mail conversation with a lead, each reply sorted by kind. A conversation with an agent is a different object, a chat thread (`chat_threads`) | `mail_threads`, `mail_messages` | The mailbox sync. The Sorter classifies | `thread` | `Inbox`, `LeadDetail` |
| Sequence | A short, capped series of emails to a small approved list, released once | `sequences`, `sequence_steps` | The Outreach agent drafts. A person releases | `outreach` | `Sequences`, `SequenceDetail` |
| Sample | One repeated observation: an AI answer or a search result, with the engine, the setting, the date and whether the product was named | `samples` | A collector | `sample` | `ProductAIAnswers`, `AnswerPrompt` |
| Metric | A collected value with its source, its fetch time and a pointer to the raw response | `metric_sources`, `metric_snapshots` | A collector | `metric` | `Numbers`, `NumberLineage` |
| Insight | Something the numbers show, with its evidence and how sure it is | `insights` | The Analyst | `insight` | `Insights` |
| Revision | A proposed change to a campaign, as a diff a person accepts or rejects | `revisions` | The Analyst proposes. The supervisor applies it after a person accepts | `revision` | `Revision` |
| Lesson | What this organization's results taught, private to it. A change to shared knowledge is a separate proposal in the ledger | `org_lessons`, `learning_proposals`, `knowledge_items` | The supervisor records. A separate grader judges | `lesson`, `knowledge` | `Lessons`, `Knowledge` |

**The decision record** is what makes a plan item more than a to-do. It holds: what is
proposed; why, with dated evidence; what else was considered and rejected; the confidence; the
gate that must be met first; the lead time; the mechanism the item relies on; how we will know
it worked; and the person's effort. A plan item is `proposed`, `accepted`, `running`, `done`,
`disputed` or `withdrawn` ([21-state-machines.md](21-state-machines.md) §3). A disputed item opens a chat thread anchored to it and is never dropped silently.
The fields are those of [02](02-data-model.md) §4, with "mechanism", "how we will know" and
"effort" added here as **new fields** of `plan_items`.

Six more objects stand around these and are owned by other chapters: the **venue** (`venues`,
one place with its rules, route, text tier and pacing), the **account** (`accounts`, a
connected account with its age and standing), the **connection** (`connections`), the **agent**
and its **runs** (`agents`, `runs`, `run_steps`), the **conversation the Listener found**
(shown on `Opportunities`; [02](02-data-model.md) has no table for it, and
[13-engine-communities.md](13-engine-communities.md) §3 adds `opportunities`), and the
**chat thread**.

```mermaid
flowchart LR
  ORG[organization] --> PROD[product]
  ORG --> LEAD[lead]
  PROD --> PROF[profile · fact sheet · never-say]
  PROD --> AUD[audience]
  PROD --> PLAN[plan]
  PLAN --> ITEM[plan item<br/>decision record]
  ITEM --> CAMP[campaign<br/>one audience]
  AUD --> CAMP
  CAMP --> TASK[task]
  TASK --> DRAFT[draft · versions · checks]
  DRAFT --> APPR[approval<br/>exact payload]
  APPR --> PLACE[placement<br/>one tagged link]
  CAMP --> SEQ[sequence · steps]
  LEAD --> SEQ
  SEQ --> APPR
  LEAD --> THR[mail thread]
  PLACE --> MET[metric]
  PROD --> SAM[sample]
  MET --> INS[insight]
  SAM --> INS
  THR --> INS
  INS --> REV[revision]
  REV --> CAMP
  REV --> LES[lesson]
  LES --> ITEM
```

Rules of the relations:

- A campaign is one product and one audience (D7). A product has as many campaigns as it has
  audiences worth a separate plan.
- Only the supervisor changes a product's profile, plan, campaigns and queue. A subagent
  returns a result and the supervisor records it ([03-agents.md](03-agents.md) §1).
- Every task points back to the plan item that caused it, or to the conversation it answers,
  and names the engine it belongs to (§4). `tasks.plan_item_id` and `tasks.engine` are **new
  fields**. No task exists without a reason a person can open.
- An approval is for one exact payload: recipient or venue, account, route and final text. Its
  hash is stored, and the sender refuses anything that differs
  ([01](01-operations-and-mcp.md) §3).
- A placement carries exactly one tagged link, which exists in that one place. A store link
  carries a campaign token per channel instead, so that it clears the stores' thresholds
  ([04-connections-and-browser.md](04-connections-and-browser.md) §5).
- A metric points to its source and raw response. An insight points to its metrics and samples.
  A revision points to its insight. A lesson points to the revision and to what happened after.

Together these make one chain: plan item, task, draft, approval, placement, link, metric,
insight, revision, lesson, and from there the next plan item. Any number on any screen can be
walked back along it to the decision that caused it (`NumberLineage`, and the "show work" link
on every card), and any decision can be walked forward to what it taught (`Lessons`).

## 3. The loop  (stages as in [03](03-agents.md) §3; the split of work is Proposed)

Seven stages. The supervisor of a product runs them. The first two happen when a product is
registered and again at each 28-day reading. The middle three run every day. The last two run
on 28-day windows.

| Stage | A person | The agents and the platform | Written | Seen on |
|---|---|---|---|---|
| 1. Understand | Pastes the links. Picks the type, or lets the Learner propose it. Installs the GitHub App on chosen repositories. Answers about four questions. Confirms the profile, the facts and the never-say list | The Learner reads the links and the code. The Researcher reads the market. The Auditor checks the product's own site, repository and listings. Every file read is written to the access log | `products`, `product_sources`, `product_profile`, `facts`, `never_say`, `audiences` | `Onboard1Register` to `Onboard3Profile`, `ProductProfile`, `Chats` |
| 2. Plan | Accepts or disputes each item. Sets the weekly effort they can give | The Planner proposes items from the product type's playbook ([08-playbooks.md](08-playbooks.md)), each with a decision record. It checks every gate and lead time | `plans`, `plan_items` | `Onboard4Plan`, `ProductPlan`, `Calendar` |
| 3. Campaigns | Confirms each audience and its venues. Connects what the plan needs | The supervisor groups accepted items into one campaign per audience and schedules tasks so that gates and lead times hold. The orchestrator shares the budget across products | `campaigns`, `tasks`, `links` | `Campaign`, `Onboard5Connect`, `ProductAssets` |
| 4. Daily queue | Works the queue in three groups: approve, post by hand, unblock an agent | The Listener finds conversations and scores them. The Drafter writes a draft, or a brief where the place wants the person's own words. Every version passes the eight checks, the Reviewer last. The Operator drives a browser session where a task needs one | `tasks`, `drafts`, `draft_versions`, `guardrail_checks`, `approvals` | `Main`, `Draft`, `Brief`, `Approvals`, `ApprovalDetail`, `Opportunities` |
| 5. Follow through | Posts what goes by hand and says so. Answers replies. Releases reply drafts | The sender sends by the venue's route after the approval. The Listener checks the post is live. Reminders go out. The Sorter classifies each reply. An unsubscribe is applied with nobody's help | `placements`, `lead_events`, `mail_threads`, `mail_messages`, `suppression` | `Placements`, `Inbox`, `Leads`, `LeadDetail`, `SequenceDetail` |
| 6. Measure | Reads. Connects a source that is missing | Collectors fetch on schedules, with no model. The Analyst turns numbers into insights for each 28-day block, in a reading made 7 days after the block closes so that the sources have settled ([15-measurement.md](15-measurement.md) §5). It counts mechanisms first when numbers are small | `metric_snapshots`, `samples`, `insights` | `Numbers`, `ProductNumbers`, `NumberLineage`, `Insights` |
| 7. Revise | Accepts or rejects each revision. Pins or vetoes a tactic | The Analyst proposes revisions. The supervisor applies an accepted one. What was learned is written as a lesson, and a proposal to change shared knowledge enters the ledger | `revisions`, `org_lessons`, `learning_proposals` | `Revision`, `Lessons`, `Knowledge` |

The whole loop is drawn on `FlowLoop`, registering a product on `FlowOnboarding`, and stages 4
and 5 on `FlowDraftToPlacement`.

What happens when a stage cannot finish:

| Stage | What goes wrong | What the platform does |
|---|---|---|
| Understand | A link cannot be fetched | It tries the browser. If that fails too, the source is marked unread with the reason, and the Learner asks for another link |
| Understand | The person does not answer a question | The profile stays proposed. Only drafts that need the missing fact are held, and the queue says which (`Main`: "the fact sheet has no price, so 2 drafts are waiting"). One reminder a day, in the queue only |
| Plan | A gate cannot be checked, such as an account's standing on a site with no API | The item is proposed as blocked, with "unknown" as the reason, and a task asks the person to look |
| Plan | A person disputes an item | A chat thread opens with the item loaded. The Planner revises it or the item stays disputed. It never becomes a task |
| Campaigns | A connection the plan needs is missing | The plan is still made. Tasks that need the connection wait, and numbers from it read "not connected" |
| Daily queue | A check flags a draft | The draft goes back to the Drafter with the flag. After two rounds it goes to the person with the flag shown (`Draft`) |
| Daily queue | The day's model budget is spent | Runs stop and say so ([03](03-agents.md) §4). The queue shows what was not prepared. Nothing already approved is held back |
| Follow through | A by-hand post is not reported | One reminder. Then the Listener looks for it. If the conversation has gone stale the task closes as "not posted" |
| Follow through | A provider refuses a send | The placement is not recorded, the approval stays valid for the same payload, and the task returns to the queue with the provider's reason |
| Measure | A collector fails or a number is missing | The last good value stays, with its date. The gap is shown as a gap, never filled in. A source that loses data if left, such as GitHub traffic after 14 days, raises an alert on the first missed day |
| Revise | The numbers are too few to judge | The insight says so and reports which mechanisms fired (`Insights`: "too few numbers to tell") |

## 4. The eight engines  (Proposed)

An engine is the part of the product that knows one surface: what moves it, what can be done
there, and how to read its numbers. An engine is not a service and not an agent. It is a set
of collectors, task kinds, checks, rulebook entries and screens over the shared objects of §2.
Each has a short key, used in `tasks.engine`, in front of every task kind
(`search.page_refresh`) and in the playbook catalogs. Five of the keys are
already the product tabs of the mockups (`search`, `answers`, `stores`, `oss`,
`communities`).

| Key | Engine | Chapter | Its surface | What it reads | What it asks for, as tasks | How it proves a result |
|---|---|---|---|---|---|---|
| `search` | Search | 09 | Google, Bing and the product's own site | Search Console, Analytics, Bing Webmaster Tools, the site itself, sampled result pages | A pull request with a page, a fix or a tool. A pitch that may earn a link | Indexed, shown, clicked |
| `answers` | AI answers | 10 | ChatGPT, Perplexity, Gemini, Claude, Google AI Overviews | Repeated samples from the consumer interface, the pages the answers cite, first-party AI reports | A page that answers the question people ask. A listing where the engines look. Fixes that let an agent read, install and use the product | A share of answers with its range |
| `stores` | Stores | 11 | App Store, Google Play, the Chrome Web Store and other stores | The consoles' APIs and report files, numbers that exist only on console screens, reviews | A listing change, a listing test, a review reply, a featuring nomination | Impressions, page views, installs, by source and campaign |
| `oss` | Open source | 12 | GitHub, package managers, curated lists, the directories coding agents use | Traffic, stars, issues and releases through the GitHub App, download counters | Repository fixes as pull requests, release notes, briefs for list submissions, answers to newcomers | Cloners, stars, downloads, time to first response |
| `communities` | Communities | 13 | Forums, social networks, launch venues, chat communities | Conversations found by API, feeds or the browser. The rulebook. Each account's standing | An answer or a launch post by hand, a brief, a post through an official API | The post is live, its link was clicked, people replied |
| `outreach` | Outreach | 14 | Email through Gmail, with LinkedIn steps by hand | Public information about leads, the CRM, the outreach mailbox | A lead list, a sequence, a reply draft | Replies by kind, conversations, stage changes |
| `measure` | Measurement | 15 | Every number the product shows | The collectors, the samples, the tagged links | Insights, revisions, and "connect this" tasks | The lineage of each value |
| `knowledge` | Knowledge and learning | 16 | What the platform knows and how it changes | Results, the continuous research runs | Playbook rows, lessons, proposals in the ledger | A comparison on saved cases |

What all eight share. Each of these exists once.

| Shared thing | The one implementation | What follows |
|---|---|---|
| The queue | `tasks`, read through `queue` and the tool `superseo_queue`. One list per person per day, in three groups: approve, post by hand, unblock | An engine never has a queue of its own. A store review reply and a forum answer sit in the same list with the same time estimate |
| The draft and its eight checks | `drafts`, `draft_versions`, `guardrail_checks`. The checks run in the order of [03](03-agents.md) §5: text tier, fact sheet, never say, mechanical rules, rulebook, pacing, near duplicate, Reviewer | A store listing, an email, a release note and a forum answer pass the same checks. An engine adds mechanical rules, never a second pipeline |
| The rulebook | `venues`. Every place text can go is a venue with a route, a text tier and pacing: a subreddit, a store listing, a review reply box, the customer's own repository, an inbox | Route and text tier are looked up, never decided by an agent in the moment |
| The approval | `approvals`, with the three strengths `none`, `confirm`, `person` (D33) | There is one approval screen and one phone notification for all engines |
| The placement and its link | `placements`, `links` | Every outward act is recorded the same way, so one screen (`Placements`) lists everything that went out |
| The numbers | `metric_snapshots` and `samples`, each value with source, date and raw response | Only the measurement engine collects and computes. The other engines say which numbers they need (`metric_sources`) and read them |
| The fact sheet | `facts`, `never_say` | One truth for the site, the stores, every post and every email |
| The budget and the trace | `budgets`, `runs`, `run_steps` | Cost and work are shown per engine without being kept per engine |

One task often serves several engines, and it is still one task. Example from the sample
world: MrFix is missing from the comparison pages that AI engines cite (`AnswerSources`). The
`answers` engine supplies the reason. The plan item becomes one `search` task, a pull request
with an honest comparison page. The `outreach` and `communities` engines may link to that page
with their own tagged links. The `measure` engine reads it in Search Console and in the next
AI answer sample. The `knowledge` engine records what happened. `tasks.engine` names the engine
whose kind of work the task is. The plan item's decision record names every engine whose
evidence it rests on.

## 5. A day for the person: about 35 minutes  (Proposed; the minutes are Assumed)

Tuesday 12 January 2027, as on `Main`: "Nine things need you today. About 35 minutes." The
agents prepared the rest overnight. The minutes are the estimates shown on each task. They
are a design target, to be replaced by measured times once the queue is used (phase 2 in
[06-phases.md](06-phases.md)).

| # | Min | What Dana does | What was prepared | What happens next | Seen on |
|---|---|---|---|---|---|
| | | **Approve: it goes out in her name once she approves the exact text** | | | |
| 1 | 6 | Reads the first email in full, skims steps 2 and 3, checks the first rows of the list. Presses Approve and start | A sequence to 38 Nordic architecture studios: 3 steps over 9 days for each, at most 12 new studios a day, in the recipients' working hours. Each studio carries the public reason it was chosen. The eight checks passed, and the mailbox is healthy | The approval is bound to this text and this list by its hash. Sending starts inside the caps. A reply, an unsubscribe or a bounce stops the sequence for that person. Any change to the text needs a new approval | `ApprovalDetail` |
| 2 | 2 | Reads a LinkedIn post for MrFix and approves it | A draft at text tier Draft ok, 8 of 8 checks passed, route API, with its tagged link | It is posted through LinkedIn's API. The placement is recorded. LinkedIn gives an app no way to read results back, so the proof is the clicks on the tagged link | `Draft`, `Approvals` |
| 3 | 4 | Compares Pad's new Google Play short description with the current one, and approves the listing experiment that tests it | The experiment: the short description only, for 50% of visitors, for 14 days from Monday 18 January. Its route is Browser, signed in, because Play Console has no API for an experiment | What is set up is exactly what she saw. The experiment already running, on the first screenshot, is read on Friday, at day 14 and not before | `Approvals`, `ProductStores` |
| | | **Post by hand: these places want a person** | | | |
| 4 | 5 | Writes an answer in her own words to a question in a tablet community (r/ipad in the mockups), posts it herself, presses "I posted it" | The thread, why it fits (fit 86), the points to make, the community's rule that she says she makes Pad, and the pacing: 1 of 2 posts allowed there this week. Text tier Assisted draft | The placement is recorded with the address. The Listener checks that it is live and reports any replies worth an answer, which the supervisor queues | `Main`, `PhonePostByHand` |
| 5 | 10 | Reads the brief for Thursday's Show HN for hopsesh 0.9 and starts her own text | A brief and no prose, because Hacker News is Brief only: the facts she may use, the structure that works there, the best window, what not to do, and the gates with their state | On Thursday she posts after the release is tagged. The Listener then watches the thread | `Brief` |
| 6 | 3 | Rewrites a suggested reply to a maker's comment on Pad's Product Hunt page and posts it | An assisted draft and the page to open | As row 4 | `Main` |
| | | **Unblock an agent** | | | |
| 7 | 1 | Opens the live view of a paused browser session, types the sign-in code Play Console asked for, hands the session back | The session was held when the code was asked for. The Operator never reads a code (D48) | The collector reads the numbers that exist only on the console screen | `BrowserSession`, `PhoneHandoff` |
| 8 | 1 | Answers the MrFix supervisor: the price per seat is not public, say "pricing on request" | The question, and the two drafts that wait on it | The supervisor saves the answer as a note on the product, which Dana can edit, and the two drafts go on | `Chats` |
| 9 | 3 | Reads a pull request on the Codonic site and merges it | One new comparison page for tablet-as-pen-display apps and two internal links | Merging is hers. After the merge the Auditor checks that the page is indexed | `Main` |

What she did not do: read 14 new threads, score them, draft, check every claim against the
fact sheet, collect yesterday's numbers from every connected source, or remember that Apple's
report files are deleted after 35 days. Those ran overnight for $1.84 of a $6.00 daily budget.

If she does nothing today, nothing goes out. An approval request expires after 7 days by
default. A by-hand task is reminded once and closes when its conversation goes stale. The
browser session stays held until its time limit, and the collector tries again at its next
run. The question stays open and its two drafts stay held.

The same queue on the phone is `PhoneToday`. An approval can be given from a push notification
after the phone's own unlock, and it shows the exact payload first
([05-apps.md](05-apps.md) §6).

## 6. The same day for a coding agent  (tools Decided, D32 to D44; the walk-through Proposed)

Dana works in her editor, in the Codonic site's repository. Her coding agent holds an agent
login at level Operate, bound to Codonic, approved once on `OAuthApprove` and renewed every 30
days (D40, D41). It calls the tools of [01-operations-and-mcp.md](01-operations-and-mcp.md) §6.
Every tool call ends in the same route the page calls, as Dana, at the lower of the login's
level and her role today.

| # | Dana says | The agent calls | The server answers | What stays with Dana |
|---|---|---|---|---|
| 0 | "What does SuperSEO need from me today?" | `superseo_overview`, then `superseo_queue` | Who it is and its level. Nine tasks, each with its draft or brief, the venue's rules and a link | Nothing yet |
| 1 | "Show me the sequence" | `superseo_read` with `approval.get` | The exact payload: three steps, 38 recipients, the caps | The approval. An agent cannot give one (D34). The answer carries the link to `ApprovalDetail`, and `superseo_gui_show` can bring her open tab there |
| 2 | "Tighten the LinkedIn post and send it for approval" | `superseo_guide` for LinkedIn and the fact sheet. `superseo_draft_save` as a dry run, then the save. `superseo_release_request`. `superseo_wait` | The dry run returns what the checks flag. The save is a new version whose author is "Dana's coding agent". The release answers `pending_approval` with an id and a link. `superseo_wait` holds up to 50 seconds and returns the state | The approval, in the app or from the phone notification. Then the platform posts it through LinkedIn's API |
| 3 | "What changes in the Play listing?" | `superseo_read` with `draft.get` | Both versions of the short description, and the screenshots through `superseo_file` | The approval |
| 4 | "Help me answer the tablet thread" | `superseo_queue` for the task, `superseo_guide` for the community | The thread as labelled outside text, the points to make, the rule sheet, the pacing left | The words and the posting. On an Assisted draft place a coding agent's version counts as a suggestion, like the Drafter's: the text tier check still asks for the person's own rewrite (**Proposed**, and chapter 23 holds the check). After she posts, the agent calls `superseo_placement_record` with the address |
| 5 | "Draft the Show HN" | `superseo_draft_save` | A refusal: this place is Brief only, the platform holds no prose for it, here is the brief | The whole text. The agent can read her the brief |
| 6 | As row 4 | | | |
| 7 | "Deal with the Play Console code" | `superseo_read` with `browser.session_get` | The session's state: held for a hand-off. Typing into it is refused, with the reason and the link to the live view | The code, typed in the live view |
| 8 | "Tell the MrFix supervisor pricing is on request" | `superseo_ask` | The supervisor's reply, the note it saved and the two drafts it unblocked | Nothing more |
| 9 | "Review the comparison page" | Nothing in SuperSEO. The agent has the repository: it checks out the branch, builds the site and reads the diff | | The merge, on GitHub |

More that the agent can do on the same day, none of which is on the queue:

| Dana says | The agent calls | Release |
|---|---|---|
| "Sample the AI answers for MrFix now" | `superseo_act` with `sample.run` and `confirm: true`, after telling her the cost (about $3.10 on `ProductAIAnswers`) | `confirm`: a paid collection that stays inside the platform |
| "Why was that draft flagged?" | `superseo_trace` for the run, at the organization's observability level | `none` |
| "Export this window's numbers" | `superseo_write` with the export operation, then `superseo_file` | `none`: exporting is an ordinary operation (D34) |
| "Tell me when a lead replies" | `superseo_watch` from its cursor | `none` |

What the agent's answers look like. This is an illustration, and the exact shapes are in
chapter 20.

```
superseo_release_request { draft, version }
→ status: pending_approval
  approval: <id>
  link: the approval page, opened under Dana's own session
  show: { result: the Approvals screen with this request selected, link: the same address }
```

How Dana sees the agent's work: every answer carries `show.while`, `show.result` and
`show.link`. With her tab open and the showing level at `checkpoints` (D44), the agent brings
the page to the draft it saved and marks what it changed. The agent bar names it and cannot be
closed (`AgentShowing`). Stop pauses the showing and the work goes on (D43). Showing never
blocks the work, and an approval is never given through the page by an agent.

What does not change when the agent does the work: the eight checks, the release rule, the
pacing, the audit row (it reads "Dana Reyes via MCP" with the client's name) and the access
log (`AccessLog`). What is left for Dana is three approvals of exact payloads, three texts in
her own words, one code and one merge.

**Assumed:** how each MCP client behaves on `pending_approval` and on a held `superseo_wait`
differs, and is the fourth test in [06-phases.md](06-phases.md) §1. An agent that runs with
nobody present simply leaves requests pending. They are on the queue the next morning.

The sign-in and the pairing with the open tab are drawn on `FlowAgentSignIn`, the release on
`FlowRelease`, and the same call from a button on `ShowTheCall`.

Operation names that [01](01-operations-and-mcp.md) does not give, such as `draft.get` and
`browser.session_get`, are proposed here. Chapter 20 is the catalog, and it wins where a name
differs.

## 7. What "found" means, and how the product proves it  (Proposed, from the research)

"Found" is a different event on each surface, so each has its own proof. The proof has two
layers, from the report's section on measuring with little traffic and
`analytics_measurement.md` §12. The early layer is a yes-or-no fact: did the mechanism fire?
The outcome layer compares one 28-day window with the one before.

| Surface | "Found" means | Did the mechanism fire? | The outcome, at 28 days | What is never concluded |
|---|---|---|---|---|
| Search | A person typed a need and reached the product's own page | The page was fetched by the crawler (server logs), then indexed (the URL inspection check), then shown for the target queries | Impressions and clicks from Search Console and Bing, by query and page. From outside samples: "in the top 10 or not", confirmed on two separate days | A single position as a fact. A verdict while a Google core update is rolling out, or in the week after. A percentage on single-digit counts |
| AI answers | An assistant names the product when asked a question that does not name it | The page that should carry the answer is indexed and open to the engines' search crawlers, and is among the pages the answers cite | The share of answers that name the product, per engine, with its range: 8 runs of each prompt on each engine in each window (the research asks for at least seven or eight), read from the consumer interface. Answers in which the engine did not search count too | A rank in an assistant. Anything from one answer. That mentions elsewhere cause the share: the research found correlation only (`geo_ai_answers.md`) |
| Stores | A person searching or browsing the store saw the listing and installed | The listing change is live. The tagged store link was used | Impressions, page views and first-time downloads by source and campaign from the store's own reports. Keyword readings from outside as samples | A rank for a search term from the console: neither store reports one. Any value under Apple's floor of five. A listing test before it ends |
| Open source | A developer found the repository, could run the project and came back | The release is tagged. The install line works. A list or package manager accepted the entry | Unique visitors and cloners, referrers, stars, release and package downloads, and the human time to first response on issues | That stars are users, or that downloads are people: counters include mirrors and build machines. Who starred: the list is closed to outsiders |
| Communities | A person in a conversation where the product fits read the maker's own words, and clicked or answered | The post is live: the Listener saw it, or the person said so | Clicks on the placement's one tagged link, replies, conversations started, and sign-ups whose own answer to "how did you hear of us" names the place | A post's score as success: the median Show HN scores 2 points. Reach on a network that gives no read side |
| Outreach | A chosen person replied | The message was delivered and did not bounce | Replies by kind, conversations, demos, and stage changes in the CRM | Opens: there is no tracking pixel. Reply rates compared with a vendor's benchmark |

Rules that hold on every surface ([00](00-overview.md) rule 7, and the report's findings 10 to
12):

- Every value carries its source, its date and a pointer to the raw response (`NumberLineage`).
- Small numbers are shown as counts and ranges. A move from 3 to 6 is not "+100%".
- A change is called real only when two independent sources move the same way.
- At most one change per page or listing is judged in one window. Overlapping changes are
  recorded as a bundle and judged together.
- Every source revises its recent days, so a window is read again later.
- What cannot be tagged, such as word of mouth or an assistant naming the product, shows up
  only as direct visits and as growth in searches for the product's name. The product says so
  and does not assign it to a campaign.

The surfaces come together on `ProductOverview`, whose exposure rose has one bearing for each
way the product is found, with this window's reading, the last window's, and the source on
each. The sampling method is drawn on `FlowSampling`.

## 8. What the product will never do  (Decided where a decision is named)

The owner's rules come from [06-first-customer.md](../brainstorm/06-first-customer.md) §3,
where the owner's existing playbooks already keep them, and from the decisions. The research
added the mechanical rules (finding 14). The fact sheet, the never-say list, the release rule
and the mechanical rules cannot be switched off, and the autonomy table can only tighten them
([03](03-agents.md) §5 and §6).

| The product never | From | Held by |
|---|---|---|
| Sends, posts or submits text in a person's name that the person has not approved | D8, D28, D33 | Release `person`, and the payload hash the sender checks |
| Takes an approval from an agent, from a prompt inside a coding agent, or from a script | D33, D34 | Approvals exist only under a person's own signed-in session |
| Automates the submit on a site whose rules forbid it. On X replies, Reddit, Hacker News, Product Hunt and chat communities the route is By hand. Only an organization's admin can override a site's route (D30) | D30 | The route in the rulebook |
| Writes prose for a place that wants the maker's own words | D46, finding 5 | Text tier Brief only: the Drafter produces facts, structure and timing |
| Posts the same or nearly the same text in two communities | The owner's rules | The near-duplicate check |
| Hides that the author is the maker | The owner's rules | The rulebook check |
| Sends mass mail. A sequence is a small, capped list, approved by hand and released once | The owner's rules, D15 | Caps on the sequence, the pacing check |
| Asks for votes or stars, or rewards a rating or a review | The owner's rules | Mechanical rules |
| Invents a testimonial, a rating, a download count, a customer or a quote. Every claim is on the fact sheet | The owner's rules | The fact sheet check |
| Shows anything but demo data in an image, a video or a page | The owner's rules | The asset rule on `ProductAssets` |
| Says what is on the never-say list, or breaks a trademark rule | The owner's rules | The never-say check |
| Publishes a self-ranked "best" list, rating markup without first-party reviews, or stuffed keywords | Finding 14 | Mechanical rules |
| Writes text addressed to AI models, in a page, a link, a file or a button | Finding 14 | Mechanical rules |
| Buys, swaps or manufactures links | The owner's rules | Mechanical rules |
| Lets the site, the stores and the directories state different facts | The owner's rules | One fact sheet behind every draft |
| Uses a mailbox warm-up tool, a tracking pixel or rewritten links | D46, finding 13 | The mail sender has none of them |
| Writes to anyone on the do-not-contact list, or to an address harvested from GitHub. Maintainers are reached through their project's own channels | Finding 13, [04](04-connections-and-browser.md) §6 | `suppression`, and a hard rule on lead sources |
| Reads a sign-in code, from the mailbox or from a page | D48 | The hand-off |
| Shows a rank in an AI assistant, or one position as a fact | D46, finding 12 | Samples with a range are the only stored form |
| Lets an agent connect a provider, enter a secret, enrol a runner, issue a token, change members or roles, or type in a hand-off | D34 | Registry lines marked `agents: never` |
| Lets anyone read back a key, a password or a cookie | [00](00-overview.md) rule 6 | Write-only secrets |
| Disguises its browser, or runs two live sessions on one account | D46, [04](04-connections-and-browser.md) §7 | The broker: undisguised Chromium, one lock per account |
| Shows the platform team a customer's mail, code, chats, browser sessions or secrets | [02](02-data-model.md) §3 | No route exists in the admin app |
| Opens a customer's workspace without telling the customer | D48 | The customer's own access log |
| Uses mailbox contents to improve shared knowledge, or shows one customer's results to another except in aggregate | [02](02-data-model.md) §5, [03](03-agents.md) §9 | The learning ledger |

Legal questions are outside this design (D29). Nothing in this table is a legal claim. Each
row is a product rule or a site's own published rule.

## 9. How the mockup screens map to this  (Proposed)

The mockups have 84 screens in 12 groups, 76 for a desktop window and 8 for a phone, and 10
workflow diagrams in a thirteenth group. Every one is named below at least once.
[05-apps.md](05-apps.md) §2 lists 23 screens for the main app. The mockups split several of
those and add `Calendar`, `Opportunities`, `Sequences`, `Mailboxes`, `NumberLineage`,
`Lessons`, `VenueDetail`, `Operations`, `AccessLog`, `CommandPalette` and `Notifications`.
Chapters [18a](18a-screens-product-work.md) and [18b](18b-screens-control-and-admin.md) are
the authority for screens.

By stage of the loop:

| Stage | Screens |
|---|---|
| Before the loop | `SignIn`, `Products` |
| Understand | `Onboard1Register`, `Onboard2Learning`, `Onboard3Profile`, `ProductProfile`, `Chats` |
| Plan | `Onboard4Plan`, `ProductPlan`, `Calendar` |
| Campaigns | `Onboard5Connect`, `Campaign`, `ProductOverview`, `ProductAssets`, `Diagrams` |
| Daily queue | `Main`, `Draft`, `Brief`, `Approvals`, `ApprovalDetail`, `CommandPalette` |
| Follow through | `Placements`, `Inbox`, `Opportunities`, `Notifications` |
| Measure | `Numbers`, `ProductNumbers`, `NumberLineage`, `Insights` |
| Revise | `Revision`, `Lessons`, `Knowledge` |

By engine:

| Engine | Screens |
|---|---|
| `search` | `ProductSearch` |
| `answers` | `ProductAIAnswers`, `AnswerPrompt`, `AnswerSources`, `AgentReadiness` |
| `stores` | `ProductStores`, `ProductAssets`, `ProductNumbers` |
| `oss` | `ProductOpenSource`, `AgentReadiness` |
| `communities` | `ProductCommunities`, `Opportunities`, `Rulebook`, `VenueDetail`, `Brief`, `Accounts` |
| `outreach` | `Leads`, `LeadDetail`, `Sequences`, `SequenceDetail`, `Mailboxes`, `Inbox` |
| `measure` | `Numbers`, `NumberLineage`, `Insights`, `Revision` |
| `knowledge` | `Knowledge`, `Lessons`, `AdminKnowledge`, `AdminInstructions`, `AdminEvaluations` |

Everything else:

| Part of the design | Screens |
|---|---|
| The agents, in power mode ([03](03-agents.md)) | `Agents`, `Runs`, `RunDetail`, `Instructions`, `Control`, `Diagrams` |
| Connections and the browser ([04](04-connections-and-browser.md)) | `Connections`, `Accounts`, `BrowserSession` |
| The organization | `Settings`, `Data`, `Notifications` |
| A coding agent works here too ([01](01-operations-and-mcp.md)) | `AgentLogins`, `OAuthApprove`, `Operations`, `AccessLog`, `CommandPalette`, `AgentShowing`, `ShowTheCall` |
| The admin app: running the platform ([05](05-apps.md) §3) | `AdminOperations`, `AdminCustomers`, `AdminAbuse`, `AdminSupport`, `AdminRecords`, `AdminRunners`, `AdminConnectors` |
| The admin app: models, instructions, knowledge | `AdminAI`, `AdminRoutes`, `AdminEvaluations`, `AdminInstructions`, `AdminKnowledge`, `AdminRulebook` |
| The phone: queue, approvals, hand-offs, replies, status (D36) | `PhoneToday`, `PhoneApproval`, `PhoneHandoff`, `PhonePostByHand`, `PhoneInbox`, `PhoneReply`, `PhoneStatus`, `PhoneNotifications` |
| Diagrams of how the work moves | `FlowLoop`, `FlowOnboarding`, `FlowDraftToPlacement`, `FlowRelease`, `FlowOutreach` |
| Diagrams of how the system does it | `FlowBrowser`, `FlowAgentSignIn`, `FlowSampling`, `FlowLearning`, `FlowArchitecture` |

## 10. Index of the design chapters

| # | Chapter | What it settles |
|---|---|---|
| 00 | [Overview](00-overview.md) | The seven rules, the stack, the services, hosting, where each requirement is met |
| 01 | [Operations and the MCP servers](01-operations-and-mcp.md) | The one pipeline, the registry, the three strengths of release, the two servers, tools, sign-in, showing the work |
| 02 | [Data model](02-data-model.md) | Tenancy, roles, walls and the tables |
| 03 | [Agents](03-agents.md) | The three levels, the subagent types, runs, the eight checks, the release rule, learning, models and routes |
| 04 | [Connections and the browser](04-connections-and-browser.md) | Each provider, the route of a post, collectors, email, the browser, the runner |
| 05 | [The apps](05-apps.md) | The screens of both apps, observability levels, chats, notifications, languages |
| 06 | [Phases](06-phases.md) | The order of building, the first tests, what the owner decided |
| 07 | The blueprint (this file) | The whole on one read |
| 08 | [Playbooks](08-playbooks.md) | The six product types as plans the Planner can execute, and the first plans for MrFix, Pad and hopsesh |
| 09 | [Search](09-engine-search.md) | The `search` engine |
| 10 | [AI answers](10-engine-ai-answers.md) | The `answers` engine: sampling, sources, agent readiness |
| 11 | [Stores](11-engine-stores.md) | The `stores` engine: listings, tests, reviews, console numbers |
| 12 | [Open source](12-engine-open-source.md) | The `oss` engine: the repository, releases, package managers, lists |
| 13 | [Communities](13-engine-communities.md) | The `communities` engine: listening, the rulebook, accounts, by-hand work |
| 14 | [Outreach](14-engine-outreach.md) | The `outreach` engine: leads, sequences, the inbox, mailbox health |
| 15 | [Measurement](15-measurement.md) | The `measure` engine: collectors, windows, lineage, insights |
| 16 | [Knowledge and learning](16-knowledge-and-learning.md) | The `knowledge` engine: the knowledge base, the ledger, the playbooks as data |
| 17 | [Design language](17-design-language.md) | How the product looks and speaks |
| 18 | Screens: [product and work](18a-screens-product-work.md), [control and admin](18b-screens-control-and-admin.md) | Every screen of both apps and the phone |
| 19 | [Workflows](19-workflows.md) | Each flow from start to end, across screens and agents |
| 20 | [Operation catalog](20-operation-catalog.md) | Every operation with its effect, release and sentence |
| 21 | [State machines](21-state-machines.md) | The states of a task, a draft, an approval, a sequence, a session, a run |
| 22 | [Agent specifications](22-agent-specs.md) | Each agent's inputs, outputs, tools and limits |
| 23 | [Guardrail catalog](23-guardrail-catalog.md) | Every check, with what it flags |
| 24 | [Security](24-security.md) | Secrets, sessions, the walls, untrusted text |
| 25 | [Running it](25-running-it.md) | Deployment, backups, limits, kill switches |
| 26 | [Testing](26-testing.md) | The parity test, isolation, evaluations, the fakes |
| 27 | [Data model, in full](27-data-model-full.md) | Every table and field, with the chapter that owns it |

The engine chapters 09 to
16 share one shape: what the engine is for, what moves its surface, its records, its
collectors, what each agent does, its catalog of tasks, its numbers, its screens, its
operations, its guardrails, its differences by product type, what goes wrong, and its build
order.

## 11. What goes wrong, on one page  (Proposed)

Each chapter states its own failures. These are the ones that cross chapters.

| What happens | What the platform does | Where the person sees it |
|---|---|---|
| A model provider is down or slow | The step uses the next pair on its route ([03](03-agents.md) §10). The trace records the fallback | `RunDetail` |
| A provider's API fails or refuses | The collector or sender retries with a pause, then stops and marks the connection's health. Nothing is sent twice: every write has an idempotency key | `Connections`, and a notification |
| A connection loses its credential, for example after a password change | Sending and collecting on it pause. A "reconnect" task is queued. Only a person can reconnect (D34) | `Main`, `Connections` |
| A number is missing or late | The last value stays with its date. The gap is shown. No insight is drawn across a gap | `Numbers`, `NumberLineage` |
| A person does not answer | Approvals expire, by-hand tasks close as "not posted", questions stay open. Nothing goes out and nothing is guessed | `Main`, `Approvals` |
| A pacing limit or a posting cap is reached | The task waits for the next free slot. The planner does not move it to another community with the same text | `Calendar`, `ProductCommunities` |
| An account's standing drops | Tasks for that account stop. The supervisor asks the person and proposes a pause for that place | `Accounts`, `Chats` |
| A mailbox passes its bounce or complaint level | It pauses itself. Its sequences stop where they are | `Mailboxes`, a notification |
| The daily budget is spent | Runs stop and say so. What was not prepared is listed | `Main`, `Control` |
| The runner is off | After 5 minutes, signed-in work for an account that has a cloud profile goes on in the cloud (D58). Accounts set to "Runner only", or with no cloud profile, wait in their queue. Open-web reading goes on in the cloud | `Accounts` |
| A site challenges the browser | The session is held and handed to the person. The challenge is counted per site | `BrowserSession`, `PhoneHandoff` |
| The payload changed after it was approved | The sender refuses it. A new approval is asked | `Approvals` |
| A rule of a place changed | The rulebook entry is re-verified on a schedule. A changed entry re-checks every waiting draft for that place | `Rulebook`, `VenueDetail` |
| A dated change arrives, such as Reddit's public API closing in March 2027 | The planner tracks the date, and plan items that depend on it carry it as a gate | `Calendar` |
| A Google core update is rolling out | Search verdicts are frozen until a week after it completes | `ProductSearch`, `Insights` |

## 12. How this maps to the phases  (Proposed; the phases are Decided, D49)

| Phase in [06](06-phases.md) | What becomes real |
|---|---|
| 0. Foundation | The objects `organizations` and `products`, the one pipeline, the registry, the connector's first tools |
| 1. Understand and plan | Stages 1 and 2. The `knowledge` engine as a seeded knowledge base and the six playbooks. The first rulebook entries |
| 2. Draft and follow through | Stages 3 to 5 for work that goes out by hand or as a pull request. The eight checks, approvals, placements, tagged links. The day of §5, from the app and from a coding agent |
| 3. Measure | Stage 6. The `measure` engine, and the numbers of `search`, `answers`, `stores` and `oss` |
| 4. Outreach | The `outreach` engine |
| 5. Browser | Numbers that exist only on console screens, signed-in writes after a release, the runner |
| 6. Show the work | The agent bar and marks of §6 |
| 7. Admin | The admin app, observability levels, the knowledge review queue |
| 8. Learning and power tools | Stage 7 in full: the ledger with comparisons, the remaining power screens |
| 9. Open to others | Billing, plans and limits, after the lawyer's audit |

Samples need the browser before phase 5. [10-engine-ai-answers.md](10-engine-ai-answers.md)
§13 settled how, and [06](06-phases.md) §2 now says the same: in phase 3 an early browser for
the open web only, with no sign-in and no
private data, reads the engines that answer without a sign-in. The engines that need one are
read through their API as a separate series until phase 5.

## 13. What changed since the first design

Chapters 00 to 06 were corrected in place. Each row names the chapter with the full answer.

| In | Before | Now | Where |
|---|---|---|---|
| 00 §2, §3, §6 | No mail service for sign-in links, no limit on cloud sessions. The worker calls the browser broker | One chosen in phase 0, at most 2 sessions. The broker dials the `api`, as a runner does | [25](25-running-it.md) §2 to §4 |
| 01 §2, §3 | No `store`, `asset` or admin `venue` group. No release for opening a pull request | All three. `confirm` | [11](11-engine-stores.md) §9, [16](16-knowledge-and-learning.md) §17, [23](23-guardrail-catalog.md) §12 |
| 02 §4 | No tables for secrets. Four kinds of lead | Three tables. Eight kinds | [24](24-security.md) §8, [27](27-data-model-full.md) |
| 03 §2 | The Listener queues a task | It reports, and the supervisor queues | [22](22-agent-specs.md) §8 |
| 03 §2 | No browser for the Auditor, no web search | Both | [22](22-agent-specs.md) §6, §17 |
| 03 §2 | Outreach drafts emails | And the answers to replies | [14](14-engine-outreach.md) §8 |
| 03 §2, 04 §5 | No collector uses a model | The Operator reads screen-only numbers | [22](22-agent-specs.md) §14 |
| 03 §6 | A post is approved on every route | By hand has no approval: posting is the release | [13](13-engine-communities.md) §5.8 |
| 03 §9 | A learning change wins a comparison | Four conditions define winning | [16](16-knowledge-and-learning.md) §11.2 |
| 04 §3 | Chrome Web Store lacks only replies | No API for listing text or replies. Store connections read only by default | [11](11-engine-stores.md) §4 |
| 04 §4 | GitHub replies by API, no word on whose. Chat communities listened to | The maintainer's own connection. No listening in other people's chat communities | [12](12-engine-open-source.md) §4.1, [13](13-engine-communities.md) §4.1 |
| 04 §5 | Samples "several times", by browser only | Twice a week per engine. API readings apart until phase 5 | [10](10-engine-ai-answers.md) §4.2, §13 |
| 04 §7 | No known gap | A read may follow a link that changes state | [24](24-security.md) §10 |
| 05 §2, §3 | Tables read as the list of screens. A model per agent type | Areas only: there are 84 screens, 76 for a desktop window and 8 for a phone, and 10 workflow diagrams. A route of pairs per task | [18a](18a-screens-product-work.md), [18b](18b-screens-control-and-admin.md), [22](22-agent-specs.md) §16 |
| 06 §1 | Seven tests, no plans | Plans, and three smaller checks | [26](26-testing.md) §12 |
| 06 §2 | Admin routes in phase 7 | The first in phase 0, behind `ops` | [25](25-running-it.md) §5 |
| 06 §2 | GitHub traffic in phase 3. No phase for the Orchestrator, Listener, Analyst | Traffic in phase 1. Orchestrator in 2, the others in 3 | [12](12-engine-open-source.md) §13, [22](22-agent-specs.md) §18 |
| 06 §2 | Every browser in phase 5 | Open-web browser and samples with no sign-in in phase 3 | [10](10-engine-ai-answers.md) §13 |
| 00 §6, 04 §7 and §8, 06 §3 | Signed-in sessions only on the owner's runner in the internal phase. One profile per account, pinned to one place. With the runner off, signed-in work waits | Signed-in sessions also in the cloud (D58). A profile in each place, each made by its own sign-in, one live session per account across both, and `accounts.runs_on` says where a session runs. With the runner off, work goes on in the cloud | [04](04-connections-and-browser.md) §7.1, [24](24-security.md) §10 and §11, [25](25-running-it.md) §2 |
