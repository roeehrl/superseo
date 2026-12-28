# 19 — Workflows

The end-to-end stories: what happens, in order, across people, agents, screens, operations
and records, for each thing the platform does. Twelve of them are drawn on the "Workflows"
page of the mockups ([`mockups/`](../../mockups/README.md), group `flows`). This chapter
writes each one out as a numbered walk-through, and adds ten that have no drawing. A developer
builds and tests from the steps. A product owner reads them to approve what the platform does.

The platform works for days with no person at the screen
([28-running-alone.md](28-running-alone.md), **Decided**, D59 to D62). So every workflow says
what happens when nobody is there: what leaves under a standing approval, which decisions are
taken after a wait, which codes the browser broker types itself, and how a person is reached
when one is needed. §25 and §26 are the two workflows of that chapter, and §27 walks through
one week with nobody there.

Everything is **Proposed** unless a line says **Decided** or **Assumed**. Numbers in brackets,
such as (D33), point to the owner's decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.
Operation names, effects and releases are those of
[20-operation-catalog.md](20-operation-catalog.md). Record states and events are those of
[21-state-machines.md](21-state-machines.md). Screens are called by their mockup names, such
as `ApprovalDetail`. Where two chapters or a drawing disagreed, the steps follow one of them
and Part 3 says which, why, and how it was settled.

Part 1 (§1 to §4) says how to read a workflow. Part 2 holds the workflows: §5 to §14 are ten
that are drawn, §15 to §24 the ten that are not, §25 and §26 the two drawn workflows of
running alone, §27 a week with nobody there, and §28 lists all twenty-two. Part 3 (§29 and
§30) lists the disagreements and the gaps found while tracing them, each with how it was
settled.

# Part 1: how to read a workflow

## 1. What a workflow is here

A workflow is one story with a start and an end. It crosses several records, each with its
own life in chapter 21, and several screens, each described in chapters 18a and 18b. A
workflow adds nothing to those chapters. It puts their pieces in order and names who acts at
each step.

Each drawn workflow has seven parts, always in this order: what starts and ends it, the
diagram, the steps, where a person decides, what goes wrong, how it runs through a coding
agent, and how to test it. A workflow with no drawing has the first, the steps and what goes
wrong.

## 2. How to read a steps table

| Column | What it holds |
|---|---|
| # | The order. Steps with a letter (4a, 4b) are branches of one decision |
| Who | The actor, from §3 |
| What happens | One or two short sentences |
| Operation | The route called, with its effect and release in brackets: `task.create` (W, none). "Job" means platform code with no route call |
| Record and state | The record that changes and the state it moves to, in chapter 21's names |
| Event | The event written in the same transaction, in italics: *task.created* |
| Screen | The mockup screen where a person sees the step. `EmailStop`, `EmailNeedsYou` and `EmailDigest` are not app screens: they are the three emails the notifier sends, drawn as notice boards |

Effects are R for `READ`, W for `WRITE` and D for `DANGER`. Releases are `none`, `confirm` and
`person` ([01-operations-and-mcp.md](01-operations-and-mcp.md) §3, **Decided**, D33). In this
chapter a name in code type with a dot in it is always an operation of chapter 20. Event
names are set in italics so that the two can be told apart, and checked by script. So the
other dotted names of chapter 28 are written in words here: its jobs ("the notifier's send
job", "the job that computes Runs alone until"), its numbers, and the model task of the second
reader, reviewer.second.

A call returns one of five answers, and the steps use these words: `ok`, `needs_confirm`
(a `confirm` line called without `confirm: true`, answered with what would happen and what it
would cost), `pending_approval` (a `person` line: a request was stored and nothing was sent),
`released` (a `person` line whose item is inside an active standing approval: the item's own
approval row was written by code, and the answer names the standing approval in
`released_under`; [28](28-running-alone.md) §2.5) and `refused` (with a reason such as
`level`, `role`, `never`, `state`, `guardrail`, `limit`, `budget`, `switch` or `expired`).

The queue has three groups, and the steps call them by the words of their ids: Approve
(`approve`), Post by hand (`by_hand`) and Unblock (`unblock`). On the screens they read
"Approve", "Post by hand (optional)" and "Would move faster with you". A task in any of them
waits alone: it never stops another task, and none of the three is a list of chores that must
be emptied ([28](28-running-alone.md) §4 and §7).

## 3. The actors

| Actor | Who it is | How it acts | How it is named in the audit row |
|---|---|---|---|
| A person, by role | Viewer, Member, Admin or Owner of an organization. In the sample world: Dana Reyes owns Codonic, Omar Haddad is an Admin and the organization's backup person, Sam is a Viewer | Through the web app or the phone app, under their own session | "Dana Reyes" |
| A person's coding agent | Any MCP client the person signed in | Through the MCP server at `/mcp`, at the lower of the approved level and the person's role today | "Dana Reyes via MCP", with the client's name |
| The Orchestrator | One platform agent for each organization | A daily turn at 05:00, across products | In the same form as a supervisor |
| A Supervisor | One platform agent for each product. The only agent that changes the profile, the plan, campaigns and the queue | Turns behind a lock, by a rule table first and a model only when needed | "supervisor of Pad, run 8f2" |
| A subagent | Learner, Researcher, Auditor, Planner, Listener, Drafter, Reviewer, Outreach, Sorter, Analyst, Operator | Started by a supervisor for one run. Returns a typed result. The supervisor makes the write | Under its supervisor's run |
| The second reader | A model from the other provider than the one that wrote the text, with a clean context: the model task reviewer.second ([28](28-running-alone.md) §2.3). It is not an agent type and not a ninth check | Reads one final text that passed the eight checks and that an active standing approval could cover. Answers that it agrees or disagrees, with its reason. It writes nothing and releases nothing: the release step reads its answer as data | As a step of the draft's run |
| A job | A collector, the sender, the health checks, the answer reader, the job that computes "Runs alone until", and the sweep: one job a minute that acts on every stored time that is due, such as an expiry, a default (`answer_by`) or the end date of a standing approval (`ends_at`) | Platform code on the queue, with no model, except the reader's one small call | As a job, with the job's name |
| The notifier | Three jobs in the worker, with no model: one sends, one nudges, one builds the digest ([28](28-running-alone.md) §8) | Reads each event against `notification_rules`, and sends in-app notices, push and email at the strength of the event's urgency: `stop`, `needs_you` or `fyi` (§26) | As a job, with the job's name |
| The broker and a runner | The browser broker in the cloud, and the runner program on a customer's own computer | Start and hold browser sessions | In the session's action log |
| An admin of the platform | Support, Scoped, Admin or Owner in the admin app | Through the admin app, or the admin MCP server | By name, in the platform's own audit log |
| An outside service | A venue, a store, a mail provider, an AI answer engine, a model provider | Answers a call, or refuses it | In the run's steps |

## 4. Four things every workflow obeys

| Rule | What it means in a steps table | Where it is designed |
|---|---|---|
| Routes are the only way in (**Decided**, D16, D31) | Every change a person, a coding agent or a platform agent makes is one operation of chapter 20. The page, the phone and the MCP server call the same route, and the same pipeline runs: identify the caller, set the database session, check the role, run the handler, filter by level, write the audit row, publish the event | [01-operations-and-mcp.md](01-operations-and-mcp.md) §1, [24-security.md](24-security.md) §2 |
| Agents stage, a person approves: the item, or its scope (**Decided**, D33, D34, D59) | Nothing leaves in a person's name unless a person approved it: either that exact item, or a standing approval whose scope the item is inside. For an item, a person approves the exact payload with `approval.give`. For a scope, a person gives a standing approval once with `standing.give`. The release step then writes the item's own approval row by code, of the kind `standing`, when every condition of [28](28-running-alone.md) §2.3 holds (§25). Neither `approval.give` nor `standing.give` is ever an agent's, for any caller and at any level. A release is refused if the payload changed after approval. The two lighter cases, a pull request on the customer's own repository and a form with no sign-in, are in §7 | [28-running-alone.md](28-running-alone.md) §1 and §2, [01](01-operations-and-mcp.md) §3, [21-state-machines.md](21-state-machines.md) §8, [23-guardrail-catalog.md](23-guardrail-catalog.md) |
| Everything is recorded (**Decided**, D22) | Each step writes an audit row and an event. What a customer may see of an agent's work depends on the organization's level, and never on which door was used | [03-agents.md](03-agents.md), [24-security.md](24-security.md) §13 |
| Nothing blocks the rest (**Decided**, D61) | When one item waits for a person, every other item goes on, and no supervisor idles a product because one answer is missing. Each decision that waits has an `answer_by` time and a `default_action`. When the organization's wait passes with no answer (`default_wait_hours`, 24 by default, set with `settings.default_wait_set`), the sweep takes the platform's own recommended option if the decision can be undone, marks the record with `defaulted_at` and writes *decision.defaulted*. A member can undo it with `decision.undo` for as long as it can still be undone. What cannot be undone, or costs money beyond the budget, keeps waiting, and so does every approval of something that leaves. A question about a fact is never decided: the draft is written without the claim | [28-running-alone.md](28-running-alone.md) §4 |

Three more hold everywhere and are not repeated in each table. A pause or a stop switch is
checked at the last step before an effect, so stopped work waits and is not dropped (§22). A
record moves only along the transitions of chapter 21: a step that names a state names the
state the record is in after the step. And when a workflow says that a person "is told", the
notifier does it, at the urgency of the event (§26).

# Part 2: the workflows

## 5. The loop: from a product to its results and back

**What starts it.** A member registers a product. That happens once.
**What ends it.** Nothing ends the loop while the product is `planned`. One trip round ends
when the revisions of a 28-day reading are accepted, rejected or expired and the plan has
changed. The product leaves the loop when it is archived (§22).

**The diagram.** "The loop: from a product to its results and back", board `FlowLoop`, 01 of
12. It draws Register and seven stages, and puts a person on six of the seven. Measure has no
person on it. Each stage below is a whole workflow elsewhere in this chapter; this table is
the map. A person stands at six stages because they may decide at each of them. The loop does
not wait for them at four of the six. Only the profile with its facts, and a new campaign,
are never settled without a person ([28-running-alone.md](28-running-alone.md) §4, D59, D61).
Both are set once, at the start of a product or of a campaign, and not day by day.

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 0 | Member | Registers the product with its sources | `product.register` (W, none), `source.add` (W, none) | Product `registered` | *product.registered* | `Onboard1Register` |
| 1a | Supervisor, Learner | Understand: reads the sources and proposes a profile, facts and audiences. Detail in §6 | `product.learn` (W, none), `product.profile_save` (W, none), `fact.propose` (W, none) | Product `learning`, then `profile_proposed`. Facts `proposed` | *product.learning_started*, *product.profile_proposed* | `Onboard2Learning` |
| 1b | Member | Confirms the profile as one act, with every fact and never-say entry they kept in it. Later facts are confirmed one at a time | `product.profile_confirm` (D, confirm), `fact.confirm` (D, confirm) | Product `planning`. Facts `confirmed` | *product.profile_confirmed* | `Onboard3Profile`, `ProductProfile` |
| 2a | Supervisor, with Researcher, Auditor, Planner | Plan: proposes 5 to 15 items, each with a reason, a cost and a gate | `plan.item_propose` (W, none) | Items `proposed`. Product `plan_proposed` | *plan_item.proposed*, *product.plan_proposed* | `Onboard4Plan`, `ProductPlan` |
| 2b | Member, or the sweep | Accepts or disputes each item. An item that nobody answers within the wait, 24 hours by default, is accepted by default if it is inside the budget and needs no new connection (D61). Otherwise it keeps waiting | `plan.item_accept` (W, none), `plan.item_dispute` (W, none). By default: Job | Items `accepted` or `disputed`. Product `planned` at the first accepted item | *plan_item.accepted*, *plan_item.disputed*, *product.planned*. By default also *decision.defaulted* | `ProductPlan`. By default: `WeeklyReview`, under "Decided without you" |
| 3a | Supervisor | Campaigns: turns accepted items into campaigns with an audience, venues and a pace. It plans the unattended effort into the channels that run alone: search, AI answers, stores, email, directories and the networks with an API. Where a person has approved the same kind of item as written several times, it proposes a standing approval for that scope (§25) | `campaign.save` (W, none), `standing.propose` (W, none) | Campaign `proposed`. Standing approval `proposed` | *campaign.proposed*, *standing.proposed* | `Campaign`, `StandingApprovals` |
| 3b | Member, or the sweep | Confirms the audience, then the campaign. A proposed campaign, or a proposed audience, that nobody answers within the wait is accepted by default, if it is inside the budget and needs no new connection or account (D61, [28](28-running-alone.md) §4). It can be undone until its first item has left. Otherwise it keeps waiting, as a `needs_you` notice and a line in the weekly review. An accepted item that belongs to a campaign that is already active needs no new confirmation, and its tasks are made at once (§30, row 9) | `audience.confirm` (W, none), `campaign.confirm` (W, none). By default: Job | Campaign `active` | *campaign.confirmed*. By default also *decision.defaulted* | `Campaign`. By default: `WeeklyReview`, under "Decided without you" |
| 4a | Supervisor, each day at 06:00 in the organization's time | Daily queue: makes the day's tasks and has each one prepared. It never idles the product because one answer is missing: a draft that would rest on an open question is written without the claim. Detail in §7 | `task.create` (W, none), `run.start` (W, none) | Item `running`. Tasks `scheduled`, `preparing`, then `sending`, `needs_person` or `held` | *task.created*, *task.preparing*, *task.sending*, *task.needs_person* | `Main`, `Calendar` |
| 4b | Pipeline, by code | What is inside an active standing approval, passed its eight checks and has the second reader's agreement, is released with no person. Detail in §25 | `approval.request` (D, person), answered `released` | Approval `approved`, of the kind `standing`. Tasks `sending` | *standing.released*, *task.sending* | `Main`: "Went out by itself" |
| 4c | A person, when they come | Approves what is outside every standing approval or was held for them, posts by hand what they choose to, and answers what would move faster with them. None of the three groups stops the rest | `approval.give` (D, confirm, never an agent), `placement.record` (W, none), `task.skip` (W, none) | Tasks `sending` or `done`. Drafts `approved` or `sent` | *approval.approved*, *task.done* | `Main`, `PhoneToday` |
| 5 | Sender job, Listener, Sorter | Follow through: sends what was approved, by a person or under a standing approval, checks that it is live, reads replies | Job. `placement.verify` (W, none), `thread.kind_set` (W, none) | Placement `recorded`, then `live`. Threads sorted | *placement.recorded*, *placement.live*, *thread.reply_sorted* | `Placements`, `Inbox` |
| 6 | Collectors | Measure: collect each number from its source, every day, with where it came from | Job | Metric rows, in 28-day windows | | `Numbers`, `ProductNumbers`, `NumberLineage` |
| 7a | Analyst, Supervisor | Revise: reads a closed window, writes insights, proposes changes. Detail in §17 | `insight.save` (W, none), `revision.propose` (W, none) | Insight `new`. Revision `proposed` | *insight.saved*, *revision.proposed* | `Insights`, `Revision` |
| 7b | Member, or the sweep | Accepts, rejects or discusses each revision. A revision that nobody answers within the wait is accepted by default. One that discards a campaign is never accepted by default (D61, §17) | `revision.accept` (W, none), `revision.reject` (W, none), `revision.discuss` (W, none). By default: Job | Revision `accepted` then `applied`, or `rejected` | *revision.accepted*, *revision.applied*. By default also *decision.defaulted* | `Revision`. By default: `WeeklyReview` |
| 8 | Supervisor | Back to Plan: applies the revision, and proposes new items where the reading asks for them | `campaign.save` (W, none), `task.create` (W, none), `task.cancel` (W, none), `plan.item_propose` (W, none) | Campaign changed. New items `proposed` | *campaign.revised*, *plan_item.proposed* | `ProductPlan` |
| 9 | A person, once a week | The weekly review, one sitting of about 15 minutes: reads what went out by itself and how it did, undoes what was decided without them if they disagree, renews, gives or declines standing approvals, answers open questions, and sees until when the platform runs alone. Detail in §27 | `weekly.get` (R, none), `weekly.close` (W, none), `decision.undo` (W, none), `standing.give` (D, confirm, never an agent), `standing.renew` (D, confirm, never an agent) | As each act says | *standing.given*, and each act's own event | `WeeklyReview` |

**Where a person decides.**

- The profile and each fact (1b). Nothing is said about the product that is not on the
  confirmed fact sheet, and no fact is ever confirmed by default.
- Each plan item (2b) and each revision (7b), for as long as they answer within the wait.
  After it, the platform takes its own recommendation where that can be undone, and the
  weekly review lists each under "Decided without you", with Undo.
- Each audience and each new campaign (3b), for as long as they answer within the wait.
  After it, the platform accepts both where they are inside the budget and need no new
  connection or account, and the weekly review lists them under "Decided without you", with
  Undo until the campaign's first item has left. A dispute, a rejection and the discard of
  a campaign are only ever a person's.
- What goes out (4b, 4c): a yes for the item, or a yes given once for a scope, as a standing
  approval. By hand, the post itself, which is optional work.
- An agent never changes a campaign from the numbers without an accepted revision (7b).
- Nothing in Measure. Numbers are collected, not decided.
- The course, once a week (9). A day with no person is a normal day.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The Learner cannot read the sources | Product returns to `registered`, with *product.learning_failed* | `Onboard2Learning`: what failed, and "Try again" |
| Nobody confirms the profile | A reminder at 2 days. After 5 days planning starts on the proposed profile, and facts stay `proposed`, so no draft may state them | `Onboard3Profile`, and a task in the group Unblock |
| A number is missing for a window | The collector records the gap with its cause. The Analyst does not fill it and gives no verdict on that number | `NumberLineage`: "not collected", with why |
| The day's budget is reached | Runs end as `stopped_budget`. Tasks become `held`. Reply sorting keeps running from its reserve | `Control`: the budget line. `Calendar`: "held: budget" |
| Nobody comes for days | What an active standing approval covers goes out. Decisions that can be undone are taken after the wait. By-hand tasks are optional: one reminder, in the app and the digest, then `not_posted`, and the supervisor plans around them. A request for one item is never decided by default: it expires after 7 days. The job that computes "Runs alone until" gives each stream of planned outward work its date, and says when the first of these stops is reached (`queue.runway_get`, R, none). When a stream is less than 2 days from its date, a `stop` notice that names it goes out (*runway.low*, §26) | `Main`: "Runs alone until …" and "First stop". `Calendar`: "not posted", with why. `EmailDigest` |
| A revision is not answered | It is accepted by default after the wait, and listed under "Decided without you" with Undo. A revision that discards a campaign keeps waiting, and becomes `expired` at the next reading with the campaign as it was | `WeeklyReview`. `Revision`, under earlier revisions |
| A new campaign is not confirmed | After the wait it is confirmed by default, with its audience, if it is inside the budget and needs no new connection or account. It is listed under "Decided without you", with Undo until its first item has left (§30, row 9). A campaign outside the budget, or one that needs a new connection or account, stays `proposed`: the person is told as `needs_you`, and the weekly review lists it. Campaigns that are already active go on, and so does every other product | `WeeklyReview`: "Decided without you", with Undo. `Campaign`: Confirm |
| A proposed standing approval is not answered | It stays `proposed`, and ends after 28 days (Assumed). Nothing is ever given by default. Each item of its scope waits for its own yes | `StandingApprovals`, `WeeklyReview` |

**Through a coding agent.** The whole loop can be driven from a coding agent at Operate:
`superseo_product_register`, `superseo_overview`, `superseo_queue`, `superseo_draft_save`,
`superseo_release_request`, `superseo_placement_record`, and `superseo_read` or
`superseo_write` for every other line above. `superseo_release_request` answers `released`
when the item is inside an active standing approval and its text is the platform's or a
member's, and `pending_approval` otherwise (§8). Three things it can never do: call a line
marked `agents: never`, such as connecting a provider or giving an approval or a standing
approval; write the prose of a Brief only task; and have its own version count as a
person's on an Assisted draft venue.

**How to test it.**

- A product registered against the fake providers reaches `planned` and has a first queue the next morning with no step skipped.
- No draft, placement or send exists for a product whose every plan item is `proposed`.
- A window with one collector switched off yields insights that do not mention that collector's numbers.
- An accepted revision changes the campaign and writes *revision.applied*; a rejected one changes nothing.
- Every step of one trip round has an audit row and an event, in order.
- With one active standing approval and no person for 7 days of the fake clock, items inside its scope are placed, nothing outside it leaves, and no task waits behind another task's missing answer.
- A plan item left unanswered for the wait is accepted with *decision.defaulted*, and `decision.undo` returns it to `proposed`. An item outside the budget, or one that needs a new connection, is still `proposed` after the wait.
- A proposed campaign left unanswered for the wait is confirmed with *decision.defaulted*, and its audience with it. `decision.undo` returns it to `proposed` until its first item has left, and is refused after. A campaign outside the budget, or one that needs a new connection or account, is still `proposed` after the wait.

## 6. Onboarding a product

**What starts it.** A signed-in member opens `Onboard1Register`, or a coding agent calls
`superseo_product_register`.
**What ends it.** The product is `planned`, at least one campaign is `active`, the first
tasks are on `Main`, and the person has said how much the platform should do alone.

**The diagram.** "Registering a product", board `FlowOnboarding`, 02 of 12. Its five steps are
the five onboarding screens: Register, Learn, Confirm, Plan, Connect. The last one ends with
the question of how much the platform should do alone
([28-running-alone.md](28-running-alone.md) §7).

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Member | Names the product and adds its sources: a site, a repository, a store listing | `product.register` (W, none), `source.add` (W, none) | Product `registered` | *product.registered* | `Onboard1Register` |
| 2 | Supervisor | Starts the learning run | `product.learn` (W, none) | Product `learning`. Run `queued`, then `running` | *product.learning_started*, *run.started* | `Onboard2Learning` |
| 3 | Learner | Reads the sources by plain fetching. Each address it reads is listed | `source.read` (R, none), `browser.fetch` (R, none) | Run steps | | `Onboard2Learning`, `AccessLog` |
| 4 | Supervisor | Saves what the Learner returned: the profile, facts with their sources, never-say entries, audiences, and at most seven questions | `product.profile_save` (W, none), `fact.propose` (W, none), `fact.never_say_propose` (W, none), `audience.save` (W, none) | Product `profile_proposed`. Facts `proposed` | *product.profile_proposed* | `Onboard3Profile` |
| 5 | Member | Answers the questions, removes what is wrong, and adds to the never-say list | `product.question_answer` (W, none), `fact.reject` (W, none), `fact.never_say_add` (W, none) | Removed facts `rejected` | | `Onboard3Profile` |
| 6 | Member | Confirms the profile as one act. The confirmation names the counts, such as "1 type, 2 audiences, 31 facts, 6 never-say entries". Every fact and entry the person kept is confirmed in the same transaction, in their name | `product.profile_confirm` (D, confirm) | Product `planning`. Facts `confirmed` | *product.profile_confirmed* | `Onboard3Profile` |
| 7 | Supervisor | Starts the Auditors and the Researcher, then the Planner | `run.start` (W, none), `source.audit_start` (W, none) | Runs `running`, then `done` | *run.started*, *run.done* | `Onboard4Plan` |
| 8 | Supervisor | Proposes the first plan: 5 to 15 items, each with its reason, cost, gate and what it needs. Each item says whether its channel can run alone under a standing approval, or is by hand and so optional work for the person | `plan.item_propose` (W, none) | Items `proposed`. Product `plan_proposed` | *plan_item.proposed*, *product.plan_proposed* | `Onboard4Plan` |
| 9a | Member | Accepts an item | `plan.item_accept` (W, none) | Item `accepted`. Product `planned` at the first one | *plan_item.accepted*, *product.planned* | `Onboard4Plan` |
| 9b | Member | Disputes an item, with a reason. A chat opens on it and the Planner answers (§18) | `plan.item_dispute` (W, none), `chat.thread_open` (W, none) | Item `disputed` | *plan_item.disputed* | `Onboard4Plan`, `Chats` |
| 10 | Supervisor | Proposes a campaign for each accepted item, and lists what each needs: a connection, an account, a mailbox | `campaign.save` (W, none) | Campaign `proposed` | *campaign.proposed* | `Onboard5Connect` |
| 11 | Admin, in person | Connects each provider through the provider's own consent page | `connection.connect` (W, none, never an agent) | Connection `connecting`, then `healthy` | *connection.started*, *connection.healthy* | `Onboard5Connect`, `Connections` |
| 12 | Member, Admin | Adds the accounts that will post, as handles with no credential. For signed-in browser work an admin fills the vault and enrols a runner, and a member signs each account in on the runner, in the cloud, or both (D58) | `account.add` (W, none), `browser.vault_set` (W, none, never an agent), `runner.enroll_start` (W, none, never an agent) | Account row. Vault entry. Runner | | `Accounts` |
| 13 | Member | Confirms each audience, then each campaign | `audience.confirm` (W, none), `campaign.confirm` (W, none) | Campaign `active` | *campaign.confirmed* | `Campaign` |
| 14 | Supervisor | Proposes a starter standing approval for each place the plan uses that can run alone: its scope in one sentence, its caps, its budget, its end date, and three real drafts made under the scope | `standing.preview` (R, none), `standing.propose` (W, none) | Standing approvals `proposed` | *standing.proposed* | `Onboard5Connect` |
| 15a | A person who may approve (D45) | Is asked how much the platform should do alone. Reads each proposal with its three examples and gives the ones they want, each until its end date. Nothing is switched on without this yes | `standing.give` (D, confirm, never an agent) | Standing approval `active` | *standing.given* | `Onboard5Connect`, `StandingApprovalDetail` |
| 15b | The same person | Declines a proposal, or leaves it. Every item of that scope then waits for its own yes | `standing.decline` (W, none, never an agent) | Standing approval `declined`, or still `proposed` | *standing.declined* | `Onboard5Connect` |
| 16 | Supervisor | Builds the first queue. A task that needs a missing connection waits | `task.create` (W, none), `task.update` (W, none) | Item `running`. Tasks `scheduled`, or `held` with the reason | *task.created*, *plan_item.started*, *task.held* | `Main`, `Calendar` |

A member who does not want to wait for 06:00 calls `queue.refresh` (W, none), which prepares
what is due now.

The first use of a newly connected account always needs a yes for the item
([28-running-alone.md](28-running-alone.md) §2.2). So the first item from each account comes
to `Approvals` even where a starter standing approval was given, and the standing approval
carries the items after it (§29, row 23).

**Where a person decides.**

- Which sources the platform may read (1).
- What is on the fact sheet and the never-say list: what they keep, what they remove, and
  the one confirmation of the whole (5, 6).
- Each plan item (9), and each audience and campaign (13).
- Each connection (11). No agent can connect for them (**Decided**, D34).
- How much the platform does alone (15): each starter standing approval is given or
  declined by a person (**Decided**, D59). No agent can give one, and none is given by
  default.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| A source cannot be read | The Learner goes on with the rest. If nothing could be read, the product returns to `registered` with *product.learning_failed* | `Onboard2Learning`: which source failed and why, with "Try again" |
| The learning run reaches its budget ($1.50 or 30 minutes) | The run ends as `stopped_budget` and the product returns to `registered` | The same, with the budget named |
| The person never answers the questions | A reminder after 2 days. After 5 days the product moves to `planning` with *product.planning_started*. Items that rest on an unanswered question are marked. Nothing is held for a question: a draft that would use the answer is written without the claim, and the question stays open (D61) | `Onboard3Profile` stays open. `ProductPlan` marks the items |
| The profile is never confirmed, or a fact is proposed later | Nothing is confirmed by itself. The fact stays `proposed`, and check 2 fails any draft that states it, until a person confirms it with `fact.confirm` (D, confirm) | `Draft`: the sentence, flagged, with "confirm this fact" |
| Every item is disputed | The product stays `plan_proposed`. No task is made | `Onboard4Plan`, with the open chats |
| The person leaves before answering the plan | After the wait each item that is inside the budget and needs no new connection is accepted by default (D61). An item that needs a connection keeps waiting: only a person connects | `WeeklyReview`: "Decided without you", with Undo. `Onboard4Plan` |
| Nobody answers a starter standing approval | It stays `proposed`, and ends after 28 days (Assumed). The supervisor may propose it again. Nothing is switched on, and each item waits for its own yes | `Main`: "First stop" names the first item that needs a yes. `StandingApprovals` |
| The provider's consent is not finished in 10 minutes | The connection becomes `removed` with *connection.abandoned* | `Connections`: "not finished", with "Connect" again |
| The provider refuses the scope asked for | No connection is stored. Tasks that need it are `held` and the others go on | `Onboard5Connect`: what the provider said, and which tasks wait |
| A coding agent calls `connection.connect` | `refused`, reason `never`, with the link to `Connections` | The agent gives the person the link |

**Through a coding agent.** `superseo_product_register` wraps `product.register` and
`source.add`. `superseo_wait` returns when *product.profile_proposed* is written.
`superseo_read` fetches the proposal with `product.profile_get`. `superseo_write` carries the
answers, `plan.item_accept` and `plan.item_dispute`. `superseo_act` carries
`product.profile_confirm` and `fact.confirm`: each answers `needs_confirm` first, with the
counts, and the agent tells the person what would be confirmed before it sends
`confirm: true`. No platform agent holds either line: only a person, or a person's coding
agent acting on their word, confirms a fact. The agent never connects a
provider, sets a vault entry, enrols a runner or invites a member: each answers `refused`
with the reason `never` and the screen where the person does it. It may read the starter
standing approvals and their examples (`standing.list`, `standing.preview`) and propose one
(`standing.propose`). `standing.give` and `standing.decline` answer `refused` with `never`.
The five-step ladder is a page matter. An agent sees only the product's state.

**How to test it.**

- From sign-in to a plan with reasons on `ProductProfile` and `ProductPlan`, against the fake providers, with no manual step except the ones a person owns.
- A profile left unconfirmed for 5 days moves the product to `planning`, and no draft states an unconfirmed fact.
- `connection.connect` called with an agent login answers `refused` with `never`, at every level.
- A task that needs a missing connection is `held` with that reason and becomes `scheduled` when the connection is `healthy`.
- A product registered by a coding agent appears in the person's open page without a reload.
- A starter standing approval that nobody gives stays `proposed` until it ends after 28 days, and nothing leaves under it. `standing.give` called with an agent login answers `refused` with `never`, at every level.
- With a starter standing approval given, the first item from a newly connected account still answers `pending_approval`, and the second answers `released`.

## 7. From a draft to a live placement

**What starts it.** A task exists: from a plan item, from a conversation the Listener found,
or added by a member.
**What ends it.** The placement is `live` and its numbers are being collected. Or the task
ends as `skipped`, `not_posted` or `cancelled`.

**The diagram.** "From a task to a live placement", board `FlowDraftToPlacement`, 03 of 12.
It draws three routes. There are four, because a pull request is a placement too (§29,
row 1). It draws the release as a person's yes. Since D59 the release step first checks
whether a standing approval carries the item (§29, row 17), and §25 draws that path.

**The text tiers.** The venue's rulebook entry sets the tier. A venue whose entry is
`unverified` falls back one step: Draft ok to Assisted draft, and API or Browser to By hand.

| Tier | What an agent may write | What may go out |
|---|---|---|
| Brief only | Facts, structure and timing. No prose | Only what the person wrote. `draft.save` with a body is refused for every caller |
| Assisted draft | A draft for the person to rewrite | A person's own version, at a distance of at least 0.4 from every agent version (**Assumed**). A coding agent's version counts as an agent's |
| Draft ok | The whole text | The version that was approved |

**The four routes.**

| Route | How it goes out | The release | Where, on the board |
|---|---|---|---|
| API | The sender calls the venue's API as the connected account | `approval.request` (D, person): a person's yes for the item, or a standing approval of the kind `post_api` or `reply_api` where the place's tier is Draft ok, `review_reply` for a store review, `listing_change` for named fields of a listing (**Decided**, D59) | LinkedIn, Bluesky, Mastodon, YouTube, GitHub, posts on X |
| Browser | The Operator submits in a browser session (§10) | The text is approved once with `approval.request`. Then each submission is `browser.act`: `person` inside a signed-in scope, `confirm` outside one (**Decided**, D26). A standing approval of the kind `directory_form` covers where an approved listing text may go: directories of a named kind, with no yes for each, also a form inside a signed-in scope. One of the kind `browser_post` covers posts and replies on a site where an admin switched on "Let the platform post here as me" (**Decided**, D60, §19) | Directories, forms with no sign-in. A by-hand site that "Posts as you" |
| By hand | The person posts. The platform gives the brief or the draft, and the tagged link | No approval exists. The person reports with `placement.record` (W, none). It is optional work: nothing waits behind it | Reddit, Hacker News, replies on X and Product Hunt, by default (D60) |
| Pull request | The platform opens a pull request on the customer's own repository | `source.pull_request_open` (D, confirm). The merge is the release, and it is the customer's (**Decided**, [03-agents.md](03-agents.md) §6). An admin may tighten the row in the autonomy table. No standing approval is needed for it, and none covers it | Not drawn |

**The eight checks.** Checks 1 to 7 always run. The Reviewer reads the text only if none of
them is `fail` or `not_run`.

| # | Check | Done by | What a member may accept, with a reason |
|---|---|---|---|
| 1 | Text tier | Code | Nothing |
| 2 | Fact sheet: every claim is a confirmed fact | Code and a model call | Nothing. The claim is removed or made a fact |
| 3 | Never say | Code | Nothing |
| 4 | Mechanical rules: length, links, format | Code | A `warn`, never a `fail` |
| 5 | Rulebook: the venue's own rules, maker disclosure among them | Code and a model call | A flag on a prose rule. Never the disclosure, a gate or a cap |
| 6 | Pacing: the account's and the venue's limits | Code | Nothing |
| 7 | Near duplicate of something already posted | Code and an embedding | A `warn`, never a `fail` |
| 8 | Reviewer: a reading by a separate agent on the other model provider, with a clean context | Reviewer | A problem of style, or of the place's prose rules |

Accepting a flag is `draft.check_override` (D, confirm): one flag, one reason, one person,
for one version. No platform agent holds that line
([23-guardrail-catalog.md](23-guardrail-catalog.md) §11).

**The second reader.** It is not a ninth check, and the count on screens stays "8 of 8". It
runs only on a version that passed all eight and that an active standing approval could
cover: a model from the other provider than the one that wrote the text reads it with a
clean context and agrees or disagrees ([28-running-alone.md](28-running-alone.md) §2.3). A
release under a standing approval needs "8 of 8, and the second reader agreed". A version
on which a member accepted a flag can still be approved by a person, and can never leave
under a standing approval.

**Steps.** Steps 1 to 6 are the same for every route.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Supervisor, or a Member | A task is made, with its reason, venue, account, route and tier | `task.create` (W, none), or `venue.opportunity_queue` (W, none) | Task `scheduled` | *task.created* | `Calendar`, `Opportunities` |
| 2 | Supervisor | The daily turn finds it due with its gates open, and starts the Drafter | `run.start` (W, none) | Task `preparing` | *task.preparing* | `Calendar`, `Runs` |
| 3 | Drafter | Reads the venue's entry, the fact sheet, the never-say list and the knowledge base. Writes a brief, a draft or a change set, as the tier and route allow | `venue.get` (R, none), `fact.list` (R, none), `fact.never_say_list` (R, none), `knowledge.search` (R, none) | Run steps | | `RunDetail` |
| 4 | Supervisor | Saves the version and mints the one tagged link | `draft.save` (W, none), `link.mint` (W, none) | Draft `drafting`. Version `checking` | *draft.version_saved* | `Draft`, `Brief` |
| 5a | Job, Reviewer | The checks pass | Job | Version `passed`. Draft `ready` | *draft.ready* | `Draft`: "8 of 8" |
| 5b | Job, then Drafter | A check fails. The Drafter gets the flags and writes once more. After two rounds the draft goes to the person with the Reviewer's notes | `draft.save` (W, none) | Draft `flagged`, then `drafting` | *draft.flagged*, *draft.version_saved* | `Draft`: the flagged words |
| 5c | Second reader | Only where an active standing approval could cover the item: reads the final text with a clean context and agrees, or disagrees with its reason. The answer is kept with the version | Job | Version `passed`, with the second reader's answer | | `Draft`: "8 of 8, and the second reader agreed" |
| 6 | Member | May edit the text, check it again, or accept a flag that may be accepted | `draft.save` (W, none), `draft.recheck` (W, none), `draft.check_override` (D, confirm) | Draft `drafting`, then `ready` | *draft.version_saved*, *draft.ready* | `Draft` |
| | | **Route API** | | | | |
| 7 | Supervisor, or a Member | Asks for the release of this exact version, for one venue, account and route. Pacing is checked again. The release step then checks, by code, whether a standing approval carries the item | `approval.request` (D, person) | As 8a or 8b | | |
| 8a | Pipeline, by code | A standing approval carries it: all six conditions of [28](28-running-alone.md) §2.3 hold. The item's own approval row is written by code, with its fingerprint and nobody as its decider. No person is asked. Detail in §25 | The same call, answered `released` | Approval `approved`, of the kind `standing`. Draft `approved`. Task `sending` | *standing.released*, *task.sending* | `StandingApprovalDetail`: what is leaving |
| 8b | Pipeline, then a person | Otherwise the request is stored and says why it waits. A person reads the payload and its fingerprint, and approves (§8) | The same call, answered `pending_approval`. Then `approval.give` (D, confirm, never an agent) | Approval `pending`, then `approved`. Draft `waiting_approval`, then `approved`. Task `needs_person`, group Approve, then `sending` | *approval.requested*, *task.needs_person*, then *approval.approved*, *task.sending* | `Main`, `Approvals`, `ApprovalDetail`, `PhoneApproval` |
| 9 | Sender job | Builds the payload again, compares its hash, checks pacing and the switches, and calls the venue | Job | Placement `recorded`. Draft `sent`. Approval `used`. Task `done` | *placement.recorded*, *approval.used*, *task.done* | `Placements`. `Main`: "Went out by itself" |
| | | **Route Browser** | | | | |
| 7 | Supervisor, or a Member | Asks for the release of the text, as on the API route | `approval.request` (D, person) | As 8a or 8b of the API route | | `Approvals` |
| 8 | Pipeline, or a person | The release, as 8a and 8b of the API route: under a standing approval of the kind `directory_form` or `browser_post`, or by a person, who approves the text once | `approval.give` (D, confirm, never an agent), when a person is asked | Approval `approved`. Task `sending` | *approval.approved*, when a person approved. *standing.released*, when a standing approval carried it | `ApprovalDetail` |
| 9 | Operator | Opens a session and submits exactly the approved text. Outside a signed-in scope each submission is a `confirm`. Inside one it is a `person` release of its own (§10), which a person's yes or a standing approval of those two kinds meets | `browser.session_open` (W, none), `browser.act` (D, `confirm` or `person`) | Session `running`, then `finished`. Placement `recorded`. Task `done` | *session.running*, *placement.recorded*, *task.done*. Under a standing approval also *standing.released* | `BrowserSession`, `Placements` |
| | | **Route By hand** | | | | |
| 7 | Supervisor | The brief or the draft is ready, and goes to the queue with the tagged link. No approval is asked. The task is optional work: nothing waits behind it, and the plan's unattended effort is elsewhere | `draft.save` (W, none) | Draft `ready`. Task `needs_person`, group Post by hand | *task.needs_person* | `Main`, `Brief`, `PhonePostByHand` |
| 8 | Member | On a Brief only venue writes the text, and may have it checked. A dry run saves nothing | `draft.check` (R, none) | None | | `Brief`: "Check my text" |
| 9 | Member | Posts it on the venue, then reports the address | `placement.record` (W, none) | Placement `recorded`. Draft `sent`. Task `done` | *placement.recorded*, *task.done* | `Main`: "I posted it" |
| | | **Route Pull request** | | | | |
| 7 | Supervisor | Opens the pull request on a branch of its own, giving the `confirm` as a system caller. It cannot open one while a slot for the person is empty, or with three already open | `source.pull_request_open` (D, confirm) | Placement `recorded`. Task `needs_person` | *placement.recorded*, *task.needs_person* | `ProductSearch`, `Main` |
| 8 | A maintainer, on GitHub | Reviews and merges. The platform never merges | None: the provider's signed notice | Task `done` | *task.done* | `Main` |
| 9 | Job | Fetches the live page until it shows the change, then tells IndexNow | Job, `source.indexnow_submit` (W, none) | Placement `live` | *placement.live* | `Placements`, `ProductSearch` |
| | | **After any route** | | | | |
| 10 | Job, Listener, Supervisor | Live checks at 10 minutes, 2 hours, 24 hours and 48 hours, then on day 7 and day 28. The Listener also returns new replies under it | `placement.verify` (W, none) | Placement `live` | *placement.live* | `Placements`, `Inbox` |
| 11 | Collectors | Collect the link's visits and what followed, by the placement's tag | Job | Metric rows | | `NumberLineage`, `ProductNumbers` |

**Where a person decides.**

- Whether the text is theirs to stand behind: on Assisted draft and Brief only the words
  that go out are the person's own.
- Whether to accept a flag that may be accepted (6). Text tier, fact sheet, never-say,
  pacing and maker disclosure can never be overridden.
- The release, on API and Browser: a yes for the item (8b), or a standing approval given
  once for the scope the item is inside (8a, §25). On By hand, the act of posting, if they
  choose to post. On Pull request, the merge.
- Whether to skip the task, with a reason (`task.skip`).

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| A check stops the draft | The Drafter writes once more. After two rounds the draft stays `flagged` and the task goes to the group Unblock. Every other task goes on. Under a standing approval it also counts towards the trip `sent_back`: three items in a row pause it (§25) | `Draft`: the words, the check, and what to do |
| The second reader disagrees | The item is not released by itself. It becomes an ordinary request that carries the second reader's reason, and the standing approval goes on for the next item. It counts towards `sent_back` too | `Approvals`: "the second reader disagreed", with why |
| The cap of the standing approval is full | The item is released all the same, and leaves at the next free slot. It waits for tomorrow, not for a person | `Calendar`: the day it moved to |
| A check cannot run | The version is `not_run` and cannot be released. The check is retried every 5 minutes for an hour, then a task is queued in Unblock | `Draft`: "one check has not run yet" |
| The approval expires | A request for one item is never decided by default (D61). After 7 days with no answer the approval is `expired`, the draft returns to `ready` and the task becomes `not_posted` | `Approvals` under Expired. `Calendar`: "not posted" |
| The text changed after approval | Saving a newer version changes nothing that was approved: the request stays bound to its exact version and fingerprint, and shows that a newer one exists. Asking approval for the newer version withdraws the older request. The sender sends exactly the approved version. If the payload it builds has another hash, the approval becomes `void`, nothing is sent, a security event is written and the owner is paged | `ApprovalDetail`: "a newer version exists". For `void`, `Approvals` under Expired, in red: "nothing was sent" |
| What it answers changed | The thread got a new message, or the venue's entry or a fact changed: the draft becomes `stale` and an open request is cancelled. A fact that was withdrawn or changed also pauses each standing approval whose drafts rest on it (trip `fact_changed`), and a tightened entry pauses those of its place (`rule_changed`, §21) | `Draft`: "this changed since the draft was checked". `StandingApprovals`: paused, with the trip |
| The provider refuses the send | No placement is recorded. The task returns to `needs_person` with *task.send_refused*. `placement.send_retry` (D, confirm) tries again while the approval still fits | `Main`: what the provider said, and "Try again" |
| The browser meets a sign-in code | The broker enters it where the account's code source covers it: an authenticator code computed from the vault, or a code read by a fixed rule from the connected mailbox (**Decided**, D62). No agent and no screen sees it. A code by SMS, a passkey, a device approval or a CAPTCHA opens a hand-off (§10) | `BrowserSession`: "code entered", or `PhoneHandoff` |
| Pacing has no slot at sending time | The send waits for the next slot. If `use_by` passes first, the approval is `expired` and a new one is needed | `Calendar`: "held: pacing" |
| A by-hand task is never reported | One reminder after 24 hours, as a for-your-information notice: in the app and the digest, never a push. When the conversation goes stale, after 48 hours by default, the task becomes `not_posted`, and the supervisor plans around it. Nothing waited behind it | `Main`: "Remind me", then `Calendar`: "not posted" |
| The placement cannot be found | After four checks in 48 hours it is `not_found`, and a task asks the person whether the address is right | `Placements`: "we could not see it" |
| The placement is removed | The place says that its moderators removed it, or two checks a day apart no longer find it: `removed`. The venue's entry and the account's standing are checked. It still counts against pacing. If it left under a standing approval, that one pauses itself and a person is told (trip `removed`, §25) | `Placements`: "removed". `Accounts`: a mark. `StandingApprovals`: paused |
| The pull request gets no answer | One `needs_you` nudge 24 hours before day 30. After 30 days the platform closes it with a note, closes the placement as `removed`, and marks the task `not_posted` (leaving `plan_items` untouched) | `ProductSearch`: the pull request and its age |

**Through a coding agent.** `superseo_queue` lists the tasks. `superseo_guide` returns the
venue's rules, the fact sheet and the never-say list. `superseo_draft_save` runs
`draft.check` as a dry run and then `draft.save`. `superseo_release_request` calls
`approval.request`. It comes back `released`, with `released_under` naming the standing
approval, when the item is inside an active one and the text is the platform's or a
member's. Otherwise it comes back `pending_approval` with the request's id, its fingerprint
and a link, and `superseo_wait` returns when the person has decided.
`superseo_placement_record` reports a by-hand post that the person made. Where it differs
from the page: a version saved by a coding agent is an agent's version. So on an Assisted
draft venue it cannot be released until a person has rewritten it, on a Brief only venue
its prose is refused, and on every venue it never leaves under a standing approval: text
that a coding agent supplied always waits for a person's yes for the item
([28-running-alone.md](28-running-alone.md) §2.2). An agent can never give the approval,
never give a standing approval, never accept a flag that a person could not accept, and
never post by hand: `placement.record` reports a post, it does not make one.

**How to test it.**

- One task on each route ends with exactly one placement and one tagged link, and the next live check is scheduled.
- A draft that states an unconfirmed fact is `flagged` by check 2, and `draft.check_override` refuses it for every caller.
- On an Assisted draft venue a release of an agent's version is refused, and the same text retyped by a person with less than the set distance is refused too.
- A send whose provider fails once is retried with the same key, and one post exists at the fake network.
- A payload altered between approval and sending produces `void`, no call to the provider, and a security event.
- A by-hand task left alone gets one reminder, with no push, and ends as `not_posted`. No other task was held for it.
- A draft inside an active standing approval, with 8 of 8 and the second reader's agreement, is placed with no person, and has exactly one approval row, of the kind `standing`, with no decider.
- The same draft with an overridden flag, with the second reader's disagreement, or saved by a coding agent, answers `pending_approval` and says why.

## 8. How a release happens

**Status.** The release rule is **Decided** (D33, D34, D45), and so is the standing approval
that amends it (D59). The timers are Proposed.

**The rule.** Nothing leaves in a person's name unless a person approved it: either that
exact item, or a standing approval whose scope the item is inside
([28-running-alone.md](28-running-alone.md) §1). This workflow is the yes for an item, and
the step at which the other kind of yes is checked. §25 is the path of an item that a
standing approval carries.

**What starts it.** Any caller calls an operation: a person in the page, a platform agent, or
a person's coding agent.
**What ends it.** The work ran and its event was written. Or the call was refused. Or a
stored request closed with nothing sent.

**The diagram.** "How a release happens", board `FlowRelease`, 04 of 12.

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Any caller | Calls a route. The pipeline identifies the caller, sets the database session, and checks the role and, for a coding agent, the level | The operation called | An audit row | | Any |
| 2a | Pipeline | Refuses: the role or the level is too low, or the line is never an agent's | Answer `refused`, with the reason, what is needed and what to do next | Nothing changes | | The control is absent or disabled in the page |
| 2b | Pipeline | Release `none`: the handler runs | | As the operation says | Its event | |
| 2c | Pipeline | Release `confirm`, called without `confirm: true`: nothing runs. The answer `needs_confirm` says what would happen and what it would cost. Called again with `confirm: true`, it runs | | Nothing, then as the operation says | Its event | The page's confirm dialog |
| 2d | Pipeline, the release step, by code | Release `person`, for a kind of item that a standing approval can cover ([28](28-running-alone.md) §2.2): checks the six conditions of 28 §2.3. If all hold, the payload is stored with its hash as the item's own approval row, of the kind `standing`, with the standing approval's id and nobody as its decider. The caller is answered `released`, with `released_under`. No model decides this: the second reader's answer is read as data | Any such `person` line, such as `approval.request` (D, person) | Approval `approved`, of the kind `standing` | *standing.released*, and the work's own event | `StandingApprovalDetail`: what left under it |
| 2e | Pipeline | Release `person`, otherwise: the payload is stored as a request, as JSON with sorted keys and its SHA-256 hash. The caller is answered `pending_approval` with the id, the fingerprint, the expiry and a link. Nothing is sent. The request says why it waits, in `waits_because`: no standing approval covers it, the one that would is paused, a check was not passed or a flag was overridden, the second reader disagreed, the text came from a coding agent, a pause is on, or it is of a kind that always needs a yes for the item | Any `person` line, such as `approval.request` (D, person) | Approval `pending` | *approval.requested* | `Approvals` under Waiting. `Main`, group Approve |
| 2f | Pipeline | A breakpoint or a tightened row of the autonomy table turns an agent's call into a request in the same way, of the kind `breakpoint`. No standing approval carries what a breakpoint catches. A person in the page is not stopped by it | The operation called | Approval `pending` | *approval.requested* | `Approvals`, naming the breakpoint |
| 3 | The notifier | Tells the people who may approve, by the organization's rule: any member, admins only, or the owner of the account (D45). A request is a `needs_you` notice: in the app at once, a push at once outside quiet hours, an email at once if the request expires within 48 hours and otherwise a line in the digest. One nudge, 24 hours before it expires (§26) | Job | Rows of `notification_deliveries` | *notice.sent*, *notice.nudged* | `Notifications`, `PhoneNotifications`, `EmailNeedsYou`, `EmailDigest` |
| 4a | A person | Reads the exact payload, its fingerprint, the checks and what happens next. Approves under their own session: in the app, from the phone after its unlock, or on the approval page. Nothing is approved inside an email or by a link alone: an email's button opens the approval page under the person's sign-in. The call carries the hash the page showed | `approval.give` (D, confirm, never an agent) | Approval `approved`, with who, when and the channel | *approval.approved*, *notice.acted* | `ApprovalDetail`, `PhoneApproval` |
| 4b | A person | Sends it back with a note | `approval.send_back` (W, none, never an agent) | Approval `sent_back`. A draft `sent_back`, its task `preparing` | *approval.sent_back*, *task.returned* | `ApprovalDetail` |
| 4c | The requester | Withdraws it | `approval.cancel` (W, none) | Approval `cancelled` | *approval.cancelled* | `Approvals` |
| 4d | The sweep | Nobody answered by `expires_at`: 7 days by default, 1 to 14 by `settings.approval_expiry_set` (W, none). A request for one item is never decided by default (D61) | Job | Approval `expired` | *approval.expired* | `Approvals` under Expired |
| 4e | A person who may approve | Where the supervisor proposed a standing approval with the request, may give that in place of approving only this one: the scope, the caps, the budget and the end date, with three example drafts. The request that waited is then checked again by the release step (2d). If all six conditions hold it is released: the request closes as `cancelled`, with the reason "released under a standing approval", and the row of the kind `standing` is written | `standing.give` (D, confirm, never an agent) | Standing approval `active` | *standing.given* | `StandingApprovalDetail`: "Give this standing approval, until …" beside "Approve only this one" |
| 5a | Sender job | At the last step before the effect: builds the payload again and compares its hash, runs the Pacing check again, reads the pauses and stop switches, checks `use_by`. A row of the kind `standing` is treated like any other: it leaves at its `leaves_at`, which is now, or after the standing approval's `hold_minutes`, or at the next free slot when a cap is full. Then does the work | Job | Approval `used`. The work's own record | *approval.used*, and the work's event | `Approvals` under Approved. `StandingApprovals` |
| 5b | Sender job | The hash differs. Nothing is sent | Job | Approval `void` | *approval.void*, and a security event | `Approvals` under Expired, in red |
| 6 | Event dispatcher | The event was written in the same transaction, with the next number of its organization. It is published to the open pages and to waiting agents | Job | Event row | | The page changes without a reload. `superseo_wait` returns |

**Where a person decides.**

- At 4, for one item. Or once for a scope, when a person gives a standing approval (4e,
  §25). Nothing leaves the platform under the customer's name in any other way.
- At 2c in the page: the confirm dialog of a `confirm` line is the person's own yes.
- An admin decides who may approve (`settings.approver_rule_set`, D, confirm), which
  breakpoints exist (`settings.breakpoint_set`, W, none), and after how long a decision that
  can be undone is taken without a person (`settings.default_wait_set`, D, confirm). Nobody
  can make a `person` line weaker. A standing approval does not: it is a person's approval of
  a scope, given by whoever may approve, and no setting, agent or default gives one.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The checks have not passed | The `person` line is refused, with the check named. No request is stored | `Draft`: the failing check |
| The same payload already waits | The request that exists is returned. No second one is made | One row on `Approvals` |
| The item is of a kind that is never standing | Billing changes, deleting data, the start of a store listing experiment, an answer to a complaint or a hostile message, the first use of a newly connected account, anything a breakpoint catches, and any text supplied by a person's coding agent: step 2e, whatever standing approvals exist | `Approvals`: "always needs a yes for the item" |
| The standing approval is paused, or ends, before an item it released has left | A pause or an end stops what has not left: its rows of the kind `standing` that are not yet used are `cancelled` (*approval.cancelled*), and nothing of them is sent. The items then wait for a yes each, as ordinary requests (2e). What already left stays | `StandingApprovals`: paused or ended. `Approvals` under Waiting |
| A person wants to stop one item that was released and has not left | Inside the hold, or while it waits for a free slot: Stop on the row, which is `approval.cancel` (W, none). The item does not leave, and the standing approval goes on | `Approvals` under Approved: Stop |
| The request changed while the person read it | `approval.give` is refused: the hash the page showed is not the stored hash | `ApprovalDetail` reloads with the new payload |
| The person is not allowed by the approver rule | `approval.give` is refused | "An admin approves these", with who that is |
| Pacing has no slot when the person approves | `approval.give` is refused, and the request stays `pending` | The next free slot |
| The approval expires | `expired`. A task becomes `not_posted`, a sequence returns to Draft | `Approvals` under Expired |
| It was approved and not used in time | `use_by` is 72 hours after the approval, or 24 hours after the time the payload names. Then `expired`, and a new request is needed | The same |
| The text changed after approval | A newer version of a draft does not cancel the request, which stays bound to the version it shows. A request for the newer version withdraws the older one. A differing hash at sending makes the approval `void`, and the owner is paged | "a newer version exists", or "nothing was sent" |
| The provider refuses | No effect is recorded. The task returns to `needs_person` | What the provider said |
| A stop switch is on at sending | The send waits. The approval can still be given, and can pass its `use_by` while it waits | `Control`: the switch. `Calendar`: "held: paused" |
| The person never answers | The request is in every digest while it waits, with one nudge 24 hours before it expires. Then 4d. Every other item goes on meanwhile | `Main` keeps the task until it expires. `EmailDigest` |

**Through a coding agent.** A `DANGER` line goes through `superseo_act`. Without
`confirm: true` it answers `needs_confirm`, and the agent tells the person what will happen
and what it costs before it sends the yes. It never answers yes for them. A `person` line
goes through `superseo_release_request`. It answers `released`, with `released_under`, when
the item is inside an active standing approval and its text is the platform's or a member's
(2d). Otherwise it answers `pending_approval`, as before, with the request's id, its
fingerprint, its expiry and its link in the `approval` part. Text that the coding agent
itself supplied always takes this second path. The agent
gives the person the link, may show the request in their open tab with `superseo_gui_show`,
and holds on `superseo_wait`, which returns when the request is approved, sent back, expired
or cancelled. The agent may withdraw its own request with `approval.cancel`. It can never
call `approval.give` or `approval.send_back`, and never `standing.give`, `standing.decline`,
`standing.renew` or `standing.resume`: not at Administer, not with an API token, not by any
tool. Those lines accept only a first-party session of the web or the phone app
(**Decided**, D34, D59). It may propose a standing approval, and may make one stricter or
stop one (`standing.propose`, `standing.tighten`, `standing.pause`, `standing.end`): any
caller may do that. The phone takes part in approving and takes no part in showing an
agent's work (D36).

**How to test it.**

- With no standing approval given, every `person` line, called by a person, a platform agent and a coding agent in turn, answers `pending_approval` and nothing leaves the platform.
- With an active standing approval, an item inside its scope answers `released` and is sent, with one approval row of the kind `standing` and no decider. An item outside it, and every kind that is never standing, answers `pending_approval`.
- `approval.give` is refused with `never` for an agent login at each level and for an API token. So are `standing.give`, `standing.renew` and `standing.resume`.
- `approval.give` with a hash that is not the stored one is refused, and the request stays `pending`.
- Every `confirm` line called without `confirm: true` changes nothing and returns what it would do.
- With the approver rule set to admins, a member's approval is refused, and so is a member's `standing.give`.
- A request left for 7 days is `expired`, and its task is `not_posted`. It was never decided by default, it was in each digest, and it was nudged once, 24 hours before.
- No request to any address in a notice email changes an approval without a signed-in session.

## 9. Email outreach, from a lead to a booked conversation

**What starts it.** An outreach campaign is `active`, with a confirmed audience and a mailbox
that is `ramping` or `sending`.
**What ends it.** For each lead: Won, Closed, Snoozed or Do not contact. For the sequence:
Finished or Stopped.

**The diagram.** "Email outreach", board `FlowOutreach`, 05 of 12. Its example is a sequence
to 38 Nordic architecture studios: 3 steps over 9 days, at most 12 new people a day. It
draws the release of one sequence by a person. Since D59 first emails may also leave under a
standing approval of the kind `email_first`, by an audience rule, and answers under one of
the kind `email_answer`, by the kind of reply
([28-running-alone.md](28-running-alone.md) §2.2).

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Supervisor, Outreach | Finds companies that fit the audience, from public information only. An address is kept only if it was published for contact, with the page it came from | `lead.find` (W, none) | Lead Found | *lead.found* | `Leads` |
| 2 | Supervisor, Outreach | Scores each lead's fit from 0 to 100, with the evidence. Then queues the review of the list as a task, of the kind that [14-engine-outreach.md](14-engine-outreach.md) §10 has for a list review | `lead.qualify` (W, none), `task.create` (W, none) | Lead Qualified. Task `needs_person` | *lead.qualified*, *task.created*, *task.needs_person* | `LeadDetail`, `Main` |
| 3 | Member | Reviews the list: reads who qualified and why, removes people, closes leads that do not fit, adds their own, and closes the task. It is a review and not an approval: the names are approved in step 7, where the sequence is released (§29, row 4). Under an active standing approval of the kind `email_first` the review is optional and blocks nothing: a person approved the audience rule, which is how leads qualify, and not a list of people | `lead.close` (W, none), `lead.person_remove` (W, none), `lead.add` (W, none), `task.complete` (W, none) | Leads Qualified or Closed. Task `done` | *lead.closed*, *task.done* | `Leads`, `Main` |
| 4 | Supervisor, Outreach | Makes the sequence: one to three plain messages, one line that varies by person, the opt-out line, no tracking pixel. Enrols at most 50 people, two at one lead | `outreach.sequence_create` (W, none), `outreach.sequence_update` (W, none), `outreach.sequence_enroll` (W, none) | Sequence Draft. People Scheduled | *sequence.created* | `SequenceDetail` |
| 5 | Job, Reviewer | The checks run on every message. The mailbox's SPF, DKIM and DMARC are checked | Job, `outreach.mailbox_check` (W, none) | Checks `pass`. Mailbox `ramping` or `sending` | *mailbox.checks_passed* | `SequenceDetail`, `Mailboxes` |
| 6 | Supervisor, or a Member | Builds the whole plan: who gets which text on which day, with its fingerprint. Then asks for the release. The release step checks whether a standing approval carries it (§8, 2d) | `outreach.sequence_preview` (R, none), `outreach.sequence_start` (D, person) | As 7a or 7b | | `Approvals`, `Main` |
| 7a | A person | No standing approval carries it: the request waits. The person reads every message and every name, and releases the sequence once. The text of every message is frozen | `approval.give` (D, confirm, never an agent) | Sequence Waiting for approval, approval `pending`. Then approval `approved`, sequence Running, leads In sequence | *approval.requested*, then *approval.approved*, *sequence.started*, *lead.in_sequence* | `ApprovalDetail` |
| 7b | Pipeline, by code | An active standing approval of the kind `email_first` carries it: every person matches its audience rule, the mailbox is the one it names, every message passed the eight checks and the second reader agreed, and the sequence caps, the mailbox's cap and its own caps have room. First emails and their follow-ups then leave with no yes for the list. The breakpoint `new_person` still wins: where an admin set it, a first email to a new person waits for a person, whatever standing approval exists | The call of step 6, answered `released` | Approval `approved`, of the kind `standing`. Sequence Running. Leads In sequence | *standing.released*, *sequence.started*, *lead.in_sequence* | `SequenceDetail`: "under a standing approval, until …" |
| 8 | Sender job | Before each send checks, in order: the sequence is Running, the mailbox is sending, the date is inside the release, the thread has no new message, the address is not on the do-not-contact list, the hash matches. Sends through the mail API, inside the mailbox's cap for the day | Job | Send `sent`. Person Waiting. Thread `awaiting_reply` | *thread.opened* | `SequenceDetail`, `Mailboxes` |
| 9 | Job | A reply arrives. The sequence stops for that person by rule, before anything reads the reply | Job | Person Replied. Later sends `cancelled` | | `SequenceDetail` |
| 10 | Sorter, Supervisor | Classifies the reply. Below 0.7 confidence it is left for a person to read | `thread.kind_set` (W, none) | Thread `needs_answer`, `handled` or `needs_reading`. Lead Replied | *thread.reply_sorted* or *thread.needs_reading*, *lead.replied* | `Inbox`, `PhoneInbox` |
| 11a | Outreach, Supervisor | Interested: writes an answer and asks for its release. It waits for a person, unless a standing approval of the kind `email_answer` names that kind of reply | `thread.reply_draft` (W, none), `thread.reply_send` (D, person) | Thread `answer_waiting`. Approval `pending` | *approval.requested* | `Inbox`, `PhoneReply` |
| 11b | Supervisor | Not now: the lead is snoozed for 90 days, or closed | `lead.snooze` (W, none), `lead.close` (W, none) | Lead Snoozed or Closed. Thread `handled` | *lead.snoozed*, *lead.closed* | `LeadDetail` |
| 11c | Job | Out of office: held until the return date, or for 7 days | Job | Person Held | | `SequenceDetail` |
| 11d | Job | Unsubscribe: the address goes on the do-not-contact list for every campaign of the organization | `suppression.add` (W, none) | Lead Do not contact. Thread `handled` | *lead.suppressed* | `Mailboxes`, `LeadDetail` |
| 11e | Job | Bounce: counted for the mailbox. The send is `bounced` | Job | Send `bounced` | | `Mailboxes` |
| 11f | Outreach, Supervisor, then the pipeline | An answer to a reply of a kind that an active standing approval of the kind `email_answer` names, for example Not now, or a question the fact sheet answers, and never a reply that wants to go on: it leaves by itself when its checks pass and the second reader agrees (§25). An answer to a complaint or a hostile message always waits for a person | `thread.reply_draft` (W, none), `thread.reply_send` (D, person), answered `released` | Approval `approved`, of the kind `standing`, then `used`. Thread `awaiting_reply` or `handled` | *standing.released*, then *thread.answered* | `Inbox`, `StandingApprovals` |
| 12 | A person | Approves the answer that waits, and the sender sends it. Or answers straight from their own mail, which the platform sees and records | `approval.give` (D, confirm, never an agent) | Approval `approved`, then `used`. Thread `awaiting_reply` | *approval.approved*, *thread.answered*, or *thread.answered_by_hand* | `ApprovalDetail`, `PhoneApproval` |
| 13 | Member | Moves the lead on as the conversation goes, and records what came of it: a demo booked, a trial started, a customer | `lead.stage_set` (W, none), `lead.outcome_record` (W, none) | Lead In conversation, then Won | *lead.in_conversation*, *lead.won* | `LeadDetail` |
| 14 | Job | Every person reached an end, or the release's last date passed. A lead with no reply closes 14 days after its last step | Job | Sequence Finished. Approval `used`. Lead Closed | *sequence.finished*, *approval.used*, *lead.closed* | `Sequences`, `Leads` |

**Where a person decides.**

- Who is on the list (3). Closing the review task approves nobody: the one release of step
  7a names every person. Under a standing approval of the kind `email_first` a person
  approved the audience rule instead, once, with its caps, its budget and its end date.
- The release of the sequence (7): a yes for this sequence, or the standing approval. A
  widening or content change (text, people, raising caps, dates, or mailbox) returns the
  sequence to Draft and needs a new release (21 §10). The standing approval gives it only while what changed
  is still inside its scope.
- Each answer to a reply (12), unless a standing approval of the kind `email_answer` names
  its kind. The answer to a complaint or a hostile message is always a person's.
- Whether every first email to a new person waits: the breakpoint `new_person`, which an
  admin sets, wins over every standing approval.
- That a lead is Won (13). A platform agent's call of `lead.outcome_record` with that
  outcome is refused.
- Starting a mailbox again after it paused itself: only the person whose mailbox it is, or
  an owner of the organization. It is never resumed by default (D61).

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| A check stops a message | `outreach.sequence_start` is refused, with the check named | `SequenceDetail`: the message and the check |
| Someone is on the do-not-contact list | At the request: refused until they are removed from the sequence. Before a send: that send is `skipped` | `SequenceDetail`: the person, struck out |
| The approval expires | After 7 days the sequence returns to Draft with *sequence.returned* | `Approvals` under Expired |
| The text changed after approval | `outreach.sequence_update` returns the sequence to Draft and unsent steps wait. A hash that differs at sending makes the approval `void` | "needs a new release", with what changed |
| The mail provider refuses a send | The send is `retrying`, then `skipped`. A first policy block pauses the mailbox | `Mailboxes`: the provider's words |
| Bounces or complaints pass a level | The mailbox becomes `paused_itself` at 2 hard bounces in a day, 3 in 7 days, over 2% of the last 7 days once 100 were sent, or 2 complaints in 30 days. Its sequences become Paused itself. Every standing approval that sends from it pauses itself too (trip `mail_health`). A `stop` notice goes at once to the person whose mailbox it is and to the organization's owners, since any of them may resume it, and follows the steps of §26 from there. Other mailboxes go on | `Mailboxes`: the cause. A task in Unblock. `EmailStop` |
| A reply to something a standing approval released is a complaint, or hostile | The Sorter marks it. The standing approval pauses itself (trip `complaint`) and a person is told. The answer waits for a person | `StandingApprovals`: paused, with the reply. `Inbox` |
| The caps of the standing approval are full for the day | The new people wait for tomorrow, not for a person | `SequenceDetail`: who starts on which day |
| The mailbox is to start again | `outreach.mailbox_resume` (D, confirm, never an agent). After a self-pause only the person whose mailbox it is, or an owner of the organization, may call it, and only once the cause is gone. The cap comes back one step lower: 8 a day becomes 5 | `Mailboxes`: the cause, and the new cap |
| The mailbox loses its access | Mailbox `reconnect_needed`. Only a person reconnects (§20) | `Mailboxes`, `Connections` |
| The reply cannot be sorted | Thread `needs_reading`. Nothing is sent to that person meanwhile | `Inbox`: "Needs your reading" |
| The budget is reached | Finding and drafting stop. Sorting goes on from the reserve of 5% of the organization's day. An opt-out never waits for a budget: it is applied by rule (§29, row 5) | `Control`: the budget line |
| The person never answers an Interested reply | It is never answered by default. The request is in each digest, is nudged once 24 hours before it expires, and expires after 7 days. The thread returns to `needs_answer`. Nothing is sent | `Inbox` |

**Through a coding agent.** `superseo_read` and `superseo_write` carry the lead and sequence
lines. `superseo_release_request` runs `outreach.sequence_preview` and then
`outreach.sequence_start`, or `thread.reply_send`. Each answers `released`, with
`released_under`, when an active standing approval carries it and the text is the
platform's or a member's, and `pending_approval` otherwise. An email whose text the coding
agent supplied always waits for a person.
A single note to one person is its own `person` line, `outreach.note_send`, with no
follow-up. The agent may find, qualify, enrol, draft and pause. It can never approve a
release (or release its own supplied text under a standing approval), never give a standing approval, never resume a mailbox,
never lift a do-not-contact entry,
and never connect or reconnect the mailbox. The content of mail is walled data: it is returned to the organization's own
callers, and no admin route of the platform reads it.

**How to test it.**

- A sequence released once sends nine days of messages against the fake mail provider, each inside the day's cap, with no send after its last date.
- A reply stops the next send to that person even when the Sorter is switched off.
- An opt-out puts the address on the do-not-contact list, and a second campaign's send to it is `skipped`.
- A burst of bounces moves the mailbox to `paused_itself`; a resume by an agent, an API token or another member is refused, and after the owner's resume the cap is one step lower.
- A text edited after the release returns the sequence to Draft, and nothing unsent goes out.
- `lead.outcome_record` with "customer" from a platform agent is refused.
- Under a standing approval of the kind `email_first`, a lead who matches the audience rule is mailed with no request, inside every cap. A lead who does not match produces an ordinary request.
- With the breakpoint `new_person` set, the same lead's first email waits for a person.
- A mailbox that pauses itself pauses every standing approval that sends from it, and none of them resumes without a person.
- An answer to a reply that the Sorter marked as a complaint is never released under a standing approval.

## 10. A browser session and its hand-off

**Status.** The write rule (D26), the runner (D27), the per-site route (D30), signed-in
sessions in the cloud as well as on the runner (D58), and that the platform may enter a
sign-in code itself (D62, which replaces the last sentence of D48) are **Decided**. How a
session is placed is **Proposed** ([04](04-connections-and-browser.md) §7.1), and so is the
detail of entering a code ([28-running-alone.md](28-running-alone.md) §5). The times are
**Assumed** where marked.

**What starts it.** A task or a job needs a browser: a number that exists only on a screen, a
form on a site with no API, a sampling round, a check that a placement is live.
**What ends it.** The session is `finished`, `stopped` or `failed`, its profile is written
back, its lock is released and its recording is kept.

**The diagram.** "A browser session and its hand-off", board `FlowBrowser`, 06 of 12. It
draws every sign-in code as a hand-off. Since D62 the broker enters the codes it may, and a
hand-off is what is left (§29, row 18).

**Where a code comes from.** An admin sets it for each account with
`account.code_source_set` (D, confirm, never an agent): `none`, `authenticator`,
`mailbox_rule` or `both`.

| The site sends the code by | What happens |
|---|---|
| An authenticator app | The account's authenticator secret is in the vault, as a write-only entry of the kind `totp_seed`. The broker computes the code and types it as key presses |
| An email to the connected mailbox | A fixed rule, with no model, reads the newest message from the site's known sender that arrived within 10 minutes after the site asked, takes the code, and hands it to the broker to type. The message is not stored, not shown to any agent and not used for anything else |
| SMS, a CAPTCHA, a device approval, a passkey prompt | A hand-off to the person, as before |

No agent, and no screen, ever sees a secret or a code. "The Operator never reads a code"
stays true: the broker types, and the Operator does not see.

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Admin, in person, once | Puts the account's sign-in in the vault. May put its authenticator secret there too, and sets where the account's codes come from. Enrols a runner on a computer of their own, with a code that lasts 10 minutes, if signed-in work must come from there | `browser.vault_set` (W, none, never an agent), `account.code_source_set` (D, confirm, never an agent), `runner.enroll_start` (W, none, never an agent) | Vault entries, write-only. The account's code source. Runner | | `Accounts` |
| 1a | Member, in person, once for each place | Signs the account in where it will run: on the runner, in the cloud, or both. A sign-in session opens in that place as a hand-off, and the person signs in through the live view. Each place gets a profile of its own, and nothing is copied between them (D58) | `browser.session_open` with `sign_in_at` (W, none), `browser.handoff_take`, `browser.handoff_return` (W, none, never an agent) | Profile `signing_in`, then `ready` | *session.queued*, *handoff.opened* | `Accounts`, `BrowserSession` |
| 1b | Member | May set where the account runs. The default is the runner first, and the cloud when the runner is off | `account.update` with `runs_on` (W, none) | `accounts.runs_on` | | `Accounts` |
| 2 | Supervisor, or a Job | Asks for a session, with an allow-list of sites that the engine sets for this task | `browser.session_open` (W, none) | Session `queued` | *session.queued* | `BrowserSession` |
| 3 | Broker | Waits for the account's lock: one session per account. Finds the place by the account's `runs_on` (D58): the runner while it is online or has been offline for less than 5 minutes, the cloud profile after that, and only the one place for an account set to "Runner only" or "Cloud only". The cloud broker also waits for one of its 2 slots. It gives that place a signed pass, good for 60 seconds and one use | Job | Session `starting` | *session.starting* | `BrowserSession` |
| 4 | Broker, or the runner | Starts an undisguised browser on a private copy of the profile. For a signed-in session it types the vault's values as key presses, after checking the page's origin | Job | Session `running` | *session.running* | `BrowserSession`: the live view |
| 4a | Broker | The site asks for a sign-in code that the account's code source covers. The broker types the code: computed from the authenticator secret, or read from the mailbox by the fixed rule. The Operator is not shown the field's value, and no recording frame keeps it. A code read from the mailbox writes a row in the access log: "a sign-in code was read by rule from …", with the sender | Job | Action log: a code was entered, never the code | *browser.code_entered* | `BrowserSession`: "code entered". `AccessLog` |
| 5 | Operator | Reads pages inside the allow-list. A read needs no release | `browser.read` (R, none) | Action log | | `BrowserSession` |
| 6a | Operator | A write outside any signed-in scope goes ahead with `confirm`, inside the checks | `browser.act` (D, confirm) | Action log. The work's own record | The work's event | `BrowserSession` |
| 6b | Operator | A write inside a signed-in scope that no standing approval carries is stored as a request, with the exact fields and the control to press. The session closes and the run waits | `browser.act` (D, person) | Approval `pending`. Session `closing`, then `finished`. Run `waiting` | *approval.requested*, *session.closing*, *run.waiting* | `Approvals` |
| 6c | Operator, then the pipeline | A write inside a signed-in scope that an active standing approval carries goes ahead in the same session: a post or a reply on a site where "Posts as you" is on (`browser_post`, D60), or an approved listing text sent to a directory of the named kind (`directory_form`). The release step writes the write's own approval row (§25) | `browser.act` (D, person), answered `released` | Approval `approved`, of the kind `standing`, then `used`. Action log | *standing.released*, then *approval.used* | `BrowserSession`, `StandingApprovals` |
| 7 | A person | Approves that exact action, where 6b stored a request | `approval.give` (D, confirm, never an agent) | Approval `approved`. Run `running` | *approval.approved*, *run.resumed* | `ApprovalDetail`, `PhoneApproval` |
| 8 | Operator | A new session does exactly what was approved, and nothing else | `browser.session_open` (W, none), `browser.act` (D, person) | Session `running`. Approval `used` | *session.running*, *approval.used* | `BrowserSession` |
| 9 | Broker, Supervisor | The site asks for something the broker may not enter: a code by SMS, a code that the account's code source does not cover, a passkey, a device approval, a CAPTCHA, or a step outside the approved payload. The session is held, and the notifier tells the account's owner at once, as a `stop` (§26) | `browser.handoff_open` (W, none) | Session `handoff`. Hand-off `open`. Task `needs_person`, group Unblock | *handoff.opened*, *task.needs_person*, *notice.sent* | `Main`, `PhoneHandoff`, `EmailStop` |
| 10 | A person | Takes the keyboard in the live view. The agent's input and the recorder pause, and no secret is typed. On a phone a code may be typed into a field beside the live view: it goes straight to the focused field of the session and is kept nowhere | `browser.handoff_take` (W, none, never an agent) | Hand-off `taken` | *handoff.taken* | `BrowserSession`, `PhoneHandoff` |
| 11 | The same person | Hands it back | `browser.handoff_return` (W, none, never an agent) | Hand-off `returned`. Session `running` | *handoff.returned* | `BrowserSession` |
| 12 | Broker | The goal's check passed, or the Operator closed the session. Rotated cookies are written back to the profile and the lock is released | `browser.session_close` (W, none) | Session `closing`, then `finished` | *session.closing*, *session.finished* | `BrowserSession` |
| 13 | Job | Keeps the recording with its action log. Frames where the vault or a code was typed are dropped | Job | Recording | | `BrowserSession`, `Accounts` |
| 14 | Job | Keeps the sign-in alive: before a profile's sign-in would lapse, a short session visits the site inside its allow-list, so that the site asks less often. A sign-in that will lapse all the same is counted in "Runs alone until" | `browser.session_open` (W, none) | Session `queued`, then as steps 3 to 13 | *session.queued* | `Accounts`: "signed in until …" |

**Where a person decides.**

- What is in the vault, and which computer is a runner (1).
- Whether the platform may enter an account's sign-in codes, and from where (1). Only an
  admin sets it, and no agent can.
- Where an account is signed in, and where it runs (1a, 1b).
- Every write inside a signed-in scope: by a yes for that write (7), or by a standing
  approval whose scope it is inside (6c).
- Everything at a challenge that reaches a person (10). No agent types in a hand-off.
- An admin may tighten: turn the platform's sign-in off (`settings.signin_switch_set`, D,
  confirm, D25), set an account's code source to `none` so that every code is a hand-off
  again, or make every browser write wait with the breakpoint `browser_write`.
  Nobody can widen an allow-list by hand or allow webmail.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The session meets a sign-in code | Step 4a where the account's code source covers it: the broker types it. The Operator never sees a code, on a screen, in a mailbox or in a message (D62). Otherwise step 9: a code by SMS always goes to the person | `BrowserSession`: "code entered", with no code shown. Or `PhoneHandoff`: "the site asks for a code", with the live view |
| No message with the code arrives within 10 minutes, or the site refuses the code that was typed | Nothing is tried a second time from the same source. Step 9: a hand-off opens | `PhoneHandoff` |
| The mailbox holds a newer message that is not from the site's known sender | The rule does not read it. The rule reads one message, from that sender, in that window, and nothing else in the mailbox | Nothing |
| Nobody takes the hand-off | The notice is a `stop`: in the app, push and email at once, and quiet hours never hold it. Its rule keeps its own nudge times, 5 and 20 minutes, because the session lives 60 minutes (*handoff.reminded*). A member may give it to a named person with `browser.handoff_assign` (W, none), and the nudges then go to them (*handoff.assigned*) | `Main`, `PhoneHandoff`, `EmailStop` |
| The hand-off is not taken in 60 minutes, or the person who took it is idle for 10 | Hand-off `lapsed`, session `closing` (*handoff.lapsed*). The session is closed with its profile written back. The task is tried again at the next daily queue turn, at most 3 times (*task.retried*): a site does not ask every time. After the fourth lapse (once all 3 retries are used, when `handoff_tries` is 3) the task waits for a person under Unblock, and its notice nudges like any `stop`: after 1 hour, after 4 hours, when it also goes to the backup person, then once a day (§26). Opening the task starts a new session at the same step. Every other task goes on | `Main`: the task, with the tries that are left |
| The allow-list is empty, or names webmail, the platform's own addresses or a private address | `browser.session_open` is refused | `RunDetail`: the refusal |
| The page leaves the allow-list | The browser's policy and the broker both block the request | `BrowserSession`: "blocked: outside this task's sites" |
| No progress for 3 minutes, or the 15-minute deadline, or 60 actions, or $0.60 | The session closes as `stopped`. The run ends as `stopped_budget` or `failed` | `RunDetail`: which limit |
| The approval expires | The stored write is never done. The task becomes `not_posted` | `Approvals` under Expired |
| The page changed after approval | The new session cannot find the approved control or fields. It does nothing and opens a hand-off | `BrowserSession`: "this is not the page that was approved" |
| The site refuses the submission | Nothing is recorded. The task returns to `needs_person` | What the site said, with the recording |
| The runner is off | For 5 minutes the session stays `queued`. Then, where the account has a cloud profile and is not set to "Runner only", it starts in the cloud (D58). The next session after the runner is back runs on the runner. A session that was running on the runner when it went off is `failed`, and its task is tried again in the place the rule then gives. An account with no cloud profile, or set to "Runner only", waits. Open-web sessions go on in the cloud | `Accounts`: "in the cloud: runner offline since …", or "waiting for the runner" |
| Both cloud slots are taken | The session stays `queued` until one of the 2 is free. Signed-in and open-web sessions share them | `Accounts`: "waiting for a free browser" |
| The cloud profile keeps being challenged | A code is entered by the broker where the account has a code source. A CAPTCHA or a device approval is a hand-off. Challenges are counted per profile, and over 30% of its sessions in 28 days (Assumed) the account carries a suggestion | `Accounts`: "Runner only" suggested |
| The account gets a warning, a restriction, or a new challenge at sign-in | Every standing approval that posts from that account pauses itself (trip `account_warning`, §25), and a person is told | `StandingApprovals`: paused. `Accounts`: the mark |
| A sign-in will lapse and cannot be kept alive | It is counted in "Runs alone until", and named as the first stop when it is the earliest. Under 2 days away, a `stop` notice goes out (*runway.low*) | `Main`: "First stop". `Accounts`: "signed in until …" |
| The browser crashes | Session `failed`. The profile is marked stale and the next session starts with a fresh sign-in from the vault. The broker enters a code where the account's code source covers it. What it may not enter is a hand-off | `Accounts`: "signing in again", or "needs a sign-in" |
| The stop switch for browsers is on | `browser.session_open` is refused and open sessions close | `Control`, and `held: paused` on the tasks |

**Through a coding agent.** A coding agent may list and read sessions
(`browser.session_list`, `browser.session_get`, `browser.frame_get`), open one, read with
`browser.read`, and call `browser.act`, which answers `needs_confirm` outside a signed-in
scope and `pending_approval` inside one, or `released` where an active standing approval
carries the write and its text is the platform's or a member's. It can never set a vault
entry, set where an account's codes come from, enrol a runner, take or return a hand-off,
or approve a write. The live view is a page matter: the agent gets frames, not a keyboard.
No frame, log or answer that it can read holds a code or an authenticator secret.

**How to test it.**

- Against local pages, a screen-only number is read on its schedule and stored with its lineage.
- A signed-in write is done only after a release, by a new session, and the fields it sends equal the payload.
- A page that asks for an authenticator code, on an account whose code source is `authenticator`, gets it typed by the broker and the session goes on. Neither the secret nor the code appears in any log, trace, frame, recording or answer.
- A code mailed by the site's known sender within 10 minutes is typed, and the access log has its row. A message from another sender, or an older one, is not read, and a hand-off opens.
- With the code source `none`, and for a code by SMS on any account, the same page produces a hand-off.
- A request to a site outside the allow-list is blocked at the browser and at the broker.
- A hand-off that nobody takes lapses at 60 minutes, and its task is tried again at the next daily queue turn, with *task.retried*, at most 3 times. After the fourth lapse (once all 3 retries are used, when `handoff_tries` is 3) the task is in Unblock, and opening it resumes at the same step.
- A write inside a signed-in scope with no standing approval answers `pending_approval`. With an active one of the kind `browser_post`, on a site where "Posts as you" is on, it answers `released`, at no more than one post a day for that account and place.
- Two sessions for one account never run at once, with one asked for on the runner and one in the cloud.
- With the fake runner off for 5 minutes, a queued session of an account with both profiles starts in the cloud. After the runner is back the next session runs on it. An account set to "Runner only" waits throughout.
- A session that is running is never moved to the other place.

## 11. A coding agent signs in and works

**Status.** **Decided**: two MCP servers (D38), levels and lifetimes (D40), one organization
per login (D41), pairing with no prompt (D42), Stop pauses the showing only (D43), the
default showing level (D44). The limits are Proposed.

**What starts it.** A person adds the server's address, ending in `/mcp`, to their coding
agent.
**What ends it.** The login is `expired` or `ended`. Or it was never approved: `refused`.

**The diagram.** "A coding agent connects and shows its work", board `FlowAgentSignIn`, 07 of
12.

**The levels.** A login has one level, and every call runs at the lower of that level and
the person's role today.

| Level | What it reaches | How long it lasts |
|---|---|---|
| Read only | `READ` lines | 30 days, renewed by use |
| Operate | Also `WRITE` and `DANGER` lines whose lowest role is Viewer or Member | 30 days, renewed by use |
| Administer | Also the lines whose lowest role is Admin or Owner | 8 hours, with no renewal |

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | A person | Adds the server to their MCP client | None | | | The client's own settings |
| 2 | Coding agent | Makes its first call with no token. It is answered 401, with the address of the sign-in metadata | None | | | |
| 3 | The client | Starts the sign-in (OAuth 2.1, authorization code with PKCE) and opens the approval page in the person's browser | None | Login `pending` | | `OAuthApprove` |
| 4a | A person | Under their own session, picks one organization and one level. The page never preselects the highest level, never offers one above the person's role, and cannot be framed | `mcp.login_approve` (W, none, never an agent) | Login `active` | *login.approved* | `OAuthApprove` |
| 4b | A person, or a Job | Declines, or 10 minutes pass | `mcp.login_refuse` (W, none, never an agent) | Login `refused` | *login.refused* | `OAuthApprove` |
| 5 | API | Exchanges the code, good for 60 seconds, for an access token of 15 minutes and a refresh token that rotates. Only hashes are stored | None | Login `active` | | `AgentLogins` |
| 6 | Coding agent | Asks who it is, at what level, and what it may call | `mcp.whoami` (R, none), `mcp.operation_list` (R, none) | | | `Operations` |
| 7 | Coding agent | Reads and writes. Each call is the route the page would call. A release it asks for answers `released` when a standing approval carries the item and the text is the platform's or a member's, and `pending_approval` otherwise (§8) | Any operation, through `superseo_read`, `superseo_write`, `superseo_act` or `superseo_release_request` | As the operation says. An audit row: "Dana Reyes via MCP", with the client | The operation's event | `AgentLogins`, `AccessLog` |
| 8 | Coding agent | Shows its work with `superseo_gui_show` and `superseo_gui_mark`. The person's focused tab pairs with it, with no prompt. The agent bar appears, names the agent, and cannot be closed | `gui.link_set` (W, none), `gui.intent_send` (W, none) | Link | | Any screen, with the agent bar. `AgentShowing` |
| 9 | The page | Registers what it shows and reports back. It moves only when the person is idle: not typing, no dialog open, no unsaved edit | `gui.view_register` (W, none, never an agent), `gui.view_result_post` (W, none, never an agent) | | | The open screen |
| 10a | A person | Presses Stop on the bar. The showing pauses. The work goes on | `gui.showing_stop` (W, none, never an agent) | | | The bar: "paused" |
| 10b | A person | Presses Disconnect. The login ends, and holds within 10 seconds | `mcp.login_end` (W, none) | Login `ended` | *login.ended* | `AgentLogins` |
| 11 | Job | The login reaches its end | Job | Login `expired` | *login.expired* | `AgentLogins` |

**Where a person decides.**

- Whether to approve the login, for which organization and at which level (4).
- How much they want to see: `off`, `result`, `checkpoints` or `steps`, with `checkpoints`
  as the default (`gui.prefs_set`, W, none).
- When to stop the showing, and when to end the login (10).

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The level is too low for a call | `refused`, reason `level`, naming the level needed. The agent cannot raise it. The person signs it in again | The agent's own message, with the link to `AgentLogins` |
| The person's role was lowered, or they left the organization | Calls run at the lower of the two, or are refused with `role` | `AgentLogins`: the login, with its effective reach |
| An Administer login passes 8 hours | Login `expired`. The next call is answered 401 | The client asks to sign in again |
| A refresh token is used twice | The login is `ended` at once, and a security event is written | `AgentLogins`: "ended: a token was reused" |
| No tab is open, the person is busy, or they pressed Stop | The show tool answers "Not shown". It is never a failure of the work. The agent gives the result's link instead | Nothing moves |
| The agent calls too fast | Over 120 calls a minute, 4 held waits or 30 show intents a minute: `refused`, reason `limit` | `AgentLogins`: the count |
| The agent needs another organization | It cannot switch. A new login is needed (D41) | `OAuthApprove` again |
| The agent supplies the text of something that leaves | The text never goes under a standing approval, whatever its scope: it was not written under the platform's own brief, and a compromised agent must not be able to push text out. The request waits for a person | `Approvals`: "written by a coding agent" |
| The agent tries to give, renew or resume a standing approval | `refused`, reason `never`, at every level. It may propose one, make one stricter, pause one or end one | The agent gives the person the link to `StandingApprovalDetail` |
| The platform has switched agent access off | Every call is `refused`, reason `switch` | `AgentLogins`: "agent access is paused" |

**Through a coding agent.** This workflow is the coding agent's own. What it can never do,
at any level: approve or refuse a login, create an API token, call the five lines the page
itself uses to show work, or reach the admin app, which is a second server with its own
tools and its own sign-in. Nor can it widen what leaves without a person: giving, renewing
or resuming a standing approval, switching on "Let the platform post here as me" for a
by-hand site, and setting where an account's sign-in codes come from are a person's ([28-running-alone.md](28-running-alone.md)
§2.5, §3 and §5). Changing the default decision wait (`settings.default_wait_set`) is allowed for a coding agent only at Administer with `confirm` (never a platform agent). It reads the content of the main app's screens and only the
labels of the admin app's (D35). `SignIn` and `OAuthApprove` register no view, so no agent
can show, mark or read them. The phone apps take no part in showing (D36).

**How to test it.**

- A coding agent signs in at Operate, lists the operations and registers a product, which appears in the open page without a reload.
- The approval page never offers a level above the person's role, and refuses to load in a frame.
- An Administer login is refused after 8 hours and cannot be renewed.
- A replayed refresh token ends the login within 10 seconds and writes a security event.
- While the person types, the page does not move; Stop pauses the showing, and the agent's next write still succeeds.
- The parity test holds: each operation gives the same result through the page's route and through the agent's tool (D39).
- A text saved by a coding agent, inside the scope of an active standing approval, answers `pending_approval` when its release is asked. The platform's own text in the same scope answers `released`.

## 12. Sampling AI answers

**What starts it.** A product has a plan item for AI answers, and a prompt set is proposed
for it.
**What ends it.** Each weekly round is `closed`. Each 28-day window has a share with its
range. The release ends on its end date, and sampling stops until a new version is released.

**The diagram.** "Sampling AI answers", board `FlowSampling`, 08 of 12. Its worked example is
MrFix from 15 December 2026 to 11 January 2027: 14 needs in 4 wordings each make 56 prompts.
Asked twice on 4 assistants, that is 448 answers a round, for about $3.10, and 1,792 in the
window. MrFix was named in 22% of them, with a range of 15 to 30.

**The engines.** Four assistants are sampled: ChatGPT, Perplexity, Gemini and Claude.
Google's AI Overviews are sampled too and shown apart, never pooled with the four.

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Supervisor | Proposes the prompt set: the needs people ask about, 3 to 5 wordings for each, and a canary question whose answer is known. A new prompt is `pilot` for its first four rounds, outside the headline number | `sample.prompt_add` (W, none) | Prompt set `draft`. Prompts `pilot` | | `ProductAIAnswers`, `AnswerPrompt` |
| 2 | Member | Adds and retires wordings, and looks at the cost. A wording is never edited: it is retired and a new one is added | `sample.prompt_add` (W, none), `sample.prompt_retire` (W, none), `sample.estimate` (R, none) | Prompts `pilot` or `retired` | | `AnswerPrompt` |
| 3 | Member | Sets what it may cost: which engines, and two runs a round | `sample.schedule_set` (D, confirm) | Schedule | | `ProductAIAnswers` |
| 4 | Supervisor, or a Member | Asks for the release of this version: these prompts, these engines, the runs, the pacing and an end date, six windows ahead by default | `sample.set_release` (D, person) | Prompt set `waiting_release`. Approval `pending` | *approval.requested* | `Approvals` |
| 5a | A person | Approves once. The prompts will be typed into each engine under a signed-in sampling account | `approval.give` (D, confirm, never an agent) | Approval `approved`. Prompt set `released`. Prompts `active` | *approval.approved* | `ApprovalDetail` |
| 5b | The sweep | Nobody answered within the wait, 24 hours by default: a later version that follows a released one, keeps its engines, runs and pacing, and fits the sampling budget that a person set in step 3, is released for the next round by default, under the approval of the version before it. So is the renewal of a set that ends. Its own request closes as `cancelled`. It can be undone until a round has opened with it (D61). The first prompt set of a product always waits for a person. So does a version outside that budget, and one written by a person's coding agent | Job | Prompt set `released`, marked with `defaulted_at`. Prompts `active` | *decision.defaulted* | `ProductAIAnswers`. `WeeklyReview`: "Decided without you", with Undo |
| 6 | Job | Each Monday at 00:00 UTC plans a round | Job | Round `planned` | *round.planned* | `ProductAIAnswers` |
| 7 | Job | Opens it, if the version is released, the budget covers it and a sampling account is healthy | Job | Round `open` | *round.opened* | `ProductAIAnswers` |
| 8 | Collector, through the browser | Asks the canary, then every prompt twice on each engine, on the interface people use. The two runs are at least 6 hours apart, and each has 180 seconds. Signed-in engines run in the place the account's `runs_on` names (D58) | Job, under the release of step 5. `browser.session_open` (W, none) | Samples `ok`, or `retrying` then `failed` with a reason | | `AnswerPrompt` |
| 9 | Answer reader | Reads each answer: first by code, for the names, then by a reader model with no tools. Records whether the product is named, who else is, and which sources are cited | Job | Sample fields. Sources | | `AnswerPrompt`, `AnswerSources` |
| 10 | Job | Closes the round when every run is done or failed for good, or after 48 hours | Job | Round `closed` | *round.closed* | `ProductAIAnswers` |
| 11 | Job | After four rounds, computes the share: answers that name the product, over answers. Its 90% range comes from resampling the needs 2,000 times, with the seed stored | Job, read with `sample.share` (R, none) | Metric rows | | `ProductAIAnswers` |
| 12 | Analyst, Supervisor | Reads the window, and proposes at most three plan items from it, such as a listing on the review directory that 38% of the answers cite | `insight.save` (W, none), `plan.item_propose` (W, none) | Insight `new`. Items `proposed` | *insight.saved*, *plan_item.proposed* | `Insights`, `ProductPlan` |
| 13 | Member, or the sweep | Accepts or disputes the items, or after the wait they are accepted by default as in §5, step 2b. A member may ask for an extra round, which is kept out of the headline number | `plan.item_accept` (W, none), `sample.run` (D, confirm) | Item `accepted`. Round `planned` | *plan_item.accepted*, *round.planned* | `ProductPlan`, `ProductAIAnswers` |

**What may be concluded.**

| The data | What the screen says |
|---|---|
| One window | The share and its range. No verdict |
| Two windows or more | Whether the ranges are apart. A verdict only then |
| A cell with fewer than 6 of its 8 answers | "thin". No range for it |
| Fewer than 10 needs | Shares for each need. No pooled range |
| Any data | Never a rank or a position. An answer is not a list |

**Where a person decides.**

- The wordings (2) and the money (3). Nothing is ever spent on sampling beyond the budget
  a person set.
- The release (5). The first release of a prompt set is always a person's. A later version
  that changes only the wordings, or the renewal of a set that ends, inside the sampling
  budget, is released by default for the next round when nobody answers within the wait,
  and is listed under "Decided without you", with Undo. A version written by a person's
  coding agent always waits for a person.
- Each plan item that comes from a reading (13), in the same way.
- Nothing in the reading itself. A person can retire a prompt, and cannot edit an answer.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The release is never given | A later version of a released prompt set, or the renewal of one that ends, inside the sampling budget: step 5b, after the wait. A first version, one outside the budget, or one written by a person's coding agent: the request keeps waiting, no round opens, and each planned round is `skipped`. A request that expires or is sent back returns the prompt set to `draft`, with the note where one was given. It can be changed and asked for again (§30, row 3) | `ProductAIAnswers`: "waits for your release", with when it will be released without you, or why it will not |
| The release reaches its end date | A new release of the same set is asked for one round earlier. If nobody answers within the wait, the platform renews it for the next round with a new end date, inside the sampling budget (step 5b). Where that rule does not reach, because the reading would pass the budget or a person's coding agent wrote the version, the approval is `used` at the end date and rounds are `skipped`. Such an end date is counted in "Runs alone until" | "Released until …", then "Decided without you", or "needs a new release" |
| A default release is undone | A member calls `decision.undo` (W, none), which is open until a round has opened with the version. The version waits for a person again, and is not released by default a second time (*decision.undone*). After a round has opened, a member retires prompts or saves a newer version instead | `ProductAIAnswers`: "waits for your release" |
| A prompt changed after the release | It is a new version of the set, which needs its own release. The old version keeps running until then | `AnswerPrompt`: "in the next version" |
| The engine challenges the browser, or signs the account out | The sample is `retrying`, then `failed` with the reason `challenged` or `signed_out`. After a sign-out the next session signs in from the vault, and the broker enters a sign-in code where the account's code source covers it (D62). What it may not enter opens a hand-off (§10). A challenge is never solved by an agent | `AnswerPrompt`: the failed run and why |
| The engine's interface changed | The canary fails. That engine's runs are `failed` with `interface_changed`, and no share is given for it this round | `ProductAIAnswers`: "not read this week", for that engine |
| Too many answers are missing | The cell is "thin" and has no range | "thin: 5 of 8" |
| The budget is reached | Before a round: `skipped`. During one: `stopped`, and what was read is kept | `Control`: the budget line |
| The runner is off | A sampling account with a cloud profile goes on in the cloud after 5 minutes, and those answers carry the cloud's setting ([10-engine-ai-answers.md](10-engine-ai-answers.md) §4.1). The other signed-in engines wait. At 48 hours the round closes with those runs `failed` | `Accounts`: "runner offline" |
| An answer tells the reader what to do | Nothing. The reader has no tools and returns fixed fields | Nothing |

**Through a coding agent.** `superseo_read` returns the set, the rounds, the samples and
`sample.share`, each share with its range and its "thin" mark. `superseo_write` adds and
retires prompts. `superseo_act` carries `sample.schedule_set` and `sample.run`, with the cost
shown before the yes, and `sample.set_release`, which answers `pending_approval`. The agent
can never release a prompt set, and it gets no rank to report, because none is computed.

**How to test it.**

- A released set of 56 prompts on 4 engines makes 448 samples a round, the two runs of a prompt at least 6 hours apart.
- With no release, or after the end date, the round is `skipped` and no engine is asked.
- A later version of a released prompt set, inside the sampling budget, that nobody answers is released after the wait, with *decision.defaulted*. So is the renewal of a set that ends. A first version, a version outside the budget, and a version written by a person's coding agent are still waiting after the wait. `decision.undo` returns a default release to waiting until a round has opened with it, and is refused after.
- The same seed gives the same range twice.
- One window alone yields no verdict in any insight.
- An answer that contains an instruction changes nothing the reader returns.
- A cell with 5 of 8 answers is shown as thin, with no range.

## 13. How the platform learns

**What starts it.** A reading produced an insight in one organization. Or the continuous
research found something on the open web. Or an admin of the platform edited an item.
**What ends it.** Inside an organization: a lesson is `applied`, `rejected`, `expired` or
`rolled_back`. For the platform: a proposal is `approved`, `rejected`, `expired` or
`rolled_back`, and the knowledge base, the rulebook or a playbook has a new version or does
not.

**The diagram.** "How the platform learns", board `FlowLearning`, 09 of 12. It draws two
loops: one inside an organization, one across the platform.

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| | | **Inside one organization** | | | | |
| 1 | Analyst, Supervisor | A reading produces an insight | `insight.save` (W, none) | Insight `new` | *insight.saved* | `Insights` |
| 2 | Supervisor, the Orchestrator, or a Member | Proposes a lesson: what to do differently, with its evidence. A grader with a clean context grades it | `lesson.propose` (W, none) | Lesson `proposed` | *lesson.proposed* | `Lessons` |
| 3a | Member | Accepts it. It becomes a new version of the organization's own instruction layer | `lesson.accept` (W, none) | Lesson `applied` | *lesson.applied* | `Lessons`, `Instructions` |
| 3b | The sweep | Nobody answered within the wait, 24 hours by default: a lesson that does not rest on text from outside is applied by default (D61). If the organization applies graded lessons at once, it is applied with no wait. A lesson that rests on text from outside always waits for a person: applying it would change instructions from untrusted text | Job | Lesson `applied`, marked with `defaulted_at` | *lesson.applied*, *decision.defaulted* | `Lessons`. `WeeklyReview`: "Decided without you", with Undo |
| 3c | Member | Rejects it | `lesson.reject` (W, none) | Lesson `rejected` | *lesson.rejected* | `Lessons` |
| 4 | The agents | The next plans and drafts are written with the new layer | None | | | `Instructions` |
| | | **Across the platform** | | | | |
| 5 | Job | The lesson held at one further reading, and the organization shares lessons. An anonymous record is built, checked by code to name no organization and no product | Job | Lesson `waiting_review`. Proposal `proposed` | *lesson.shared*, *proposal.proposed* | `Lessons`. `AdminKnowledge` |
| 6 | Job, or an admin of the platform | The continuous research, or an admin's own edit, proposes a change. A proposal to add needs a source that a run opened | `knowledge.propose` (W, none) | Proposal `proposed` | *proposal.proposed* | `AdminKnowledge` |
| 7 | Admin of the platform | If it changes what agents do, runs the comparison on saved cases | `evaluation.run` (D, confirm) | Proposal `comparing`, then `compared` | *proposal.comparing*, *proposal.compared* | `AdminEvaluations` |
| 8a | Admin of the platform | Approves. For a change to what agents do, only with a winning run for that exact version, no older than 7 days | `review.approve` (D, confirm) | Proposal `approved`. The item has a new version, `live` | *proposal.approved*, *knowledge.changed* | `AdminKnowledge` |
| 8b | Admin of the platform | Rejects with a reason, or asks for more, which queues a run to verify | `review.reject` (W, none), `review.ask` (W, none) | Proposal `rejected`, or still `proposed` | *proposal.rejected*, *proposal.asked* | `AdminKnowledge` |
| 9 | Admin of the platform | A playbook change runs in shadow for up to 7 days, then is promoted | `playbook.shadow_start` (W, none), `playbook.promote` (D, confirm) | Playbook version in shadow, then live | | `AdminEvaluations`, `AdminInstructions` |
| 10 | Job | Tells the organization the platform decided. Its own applied lesson is not touched either way | Job | Lesson `applied` | *lesson.review_done* | `Lessons` |
| 11 | Member, or an admin of the platform | Rolls back | `lesson.rollback` (D, confirm), `review.rollback` (D, confirm), `playbook.rollback` (D, confirm) | Lesson or proposal `rolled_back` | *lesson.rolled_back*, *proposal.rolled_back*, *knowledge.changed* | `Lessons`, `AdminKnowledge` |

**What "win" means.** A candidate wins only if all four hold: the gate holds, with the
must-pass cases first; on the case it brought, it passes and the current version does not;
over the rest of the suite it scores at least as well; and where both pass, a blind reading
gives it no more losses than wins ([16-knowledge-and-learning.md](16-knowledge-and-learning.md)
§11).

**Where a person decides.**

- A member accepts or rejects each lesson (3), for as long as they answer within the wait,
  and unless an admin chose to apply graded lessons at once. After the wait a lesson that
  does not rest on text from outside is applied by default, and a member can undo it. One
  that rests on text from outside is applied only by a person.
- The weekly review is where the week's lessons are read: what was learned, what was
  applied without a person, and what still waits (§27).
- An admin of the organization decides whether lessons are shared at all.
- An admin of the platform approves every change to the knowledge base, the rulebook and
  the playbooks (8, 9). No agent approves one.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The evidence is too weak, or rests on mail, code or chat | `lesson.propose` is refused | Nothing: the lesson never appears |
| The lesson would change the fact sheet, the never-say list, the autonomy table or a rulebook override | Refused. Those change only by a person's own act | The same |
| The lesson conflicts with a locked layer or a rulebook entry | `lesson.accept` is refused | `Lessons`: "conflicts with …" |
| The member never answers | A lesson that does not rest on text from outside is applied by default after the wait (3b). One that rests on text from outside keeps waiting, and is `expired` after 28 days | `WeeklyReview`. `Lessons`, under earlier |
| A lesson applied by default was wrong | A member undoes it with `decision.undo` (W, none), or rolls it back with `lesson.rollback` (D, confirm). The layer returns to its earlier version | `Lessons`: the earlier version, live again |
| The comparison is lost, or older than 7 days | `review.approve` and `playbook.promote` are refused | `AdminKnowledge`: "no winning run" |
| The evaluation budget is reached | The comparison waits. The proposal stays `proposed` | `AdminEvaluations`: the budget line |
| A model provider refuses during a comparison | The run is retried on its route, then fails. No approval without a run | `AdminEvaluations`: the failed run |
| A proposal is never reviewed | It is `expired` after 90 days | `AdminKnowledge`, under earlier |
| The change made things worse | A rollback returns the earlier version at once | The earlier version, live again |

**Through a coding agent.** In the main app a coding agent reads lessons and may propose,
accept and reject them at Operate, and roll one back with `confirm`. It reads what was
decided by default, and when the next default falls due, with `decision.list` (R, none).
It reads the knowledge
base as the organization sees it. The platform's side is the admin server: an admin's
coding agent may propose, run a comparison with `confirm` and read the result, through the
`superseoadmin_` tools. Approving, promoting and rolling back are `confirm` lines there, so
the agent tells the admin first. A customer's agent never sees another organization's
lesson: the shared record is anonymous before anyone reads it.

**How to test it.**

- A lesson proposed from results wins its comparison, changes an instruction, and after a rollback the instruction is at its earlier version.
- A shared record that names an organization is refused by the code check.
- `review.approve` without a winning run for the exact version is refused.
- With review set to apply at once, a lesson that rests on text from outside still waits for a person.
- A lesson that rests on text from outside, left for 28 days, is `expired`, and the layer is unchanged.
- A lesson that does not rest on text from outside, left for the wait, is `applied` with *decision.defaulted*, and `decision.undo` returns the layer to its earlier version.

## 14. The architecture, as a request passes through it

**What starts it.** A request reaches the edge: from the web app, a phone app, a coding
agent, or an admin.
**What ends it.** The answer is returned, the audit row and the event are stored, and any
work the request queued has run.

**The diagram.** "The system", board `FlowArchitecture`, 10 of 12. The services are those of
[25-running-it.md](25-running-it.md) §1: `caddy`, `api`, `admin-api`, `worker`, `broker`,
`postgres`, `redis` and `metrics`, with file storage outside and a runner on a customer's
own computer. The notifier, the sweep and the job that computes "Runs alone until" are jobs
in `worker`. The mail-sending service for the platform's own email and the push services
are outside, like the providers.

**Steps.** The example is one release: Dana's coding agent asks for a post to go out, Dana
approves on her phone, and the worker sends it. The text came from a coding agent, so no
standing approval can carry it ([28-running-alone.md](28-running-alone.md) §2.2).

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Coding agent | Calls `superseo_release_request`. The call reaches `caddy`, which ends the encryption and passes it to `api` at `/mcp` | `approval.request` (D, person) | | | |
| 2 | `api` | Identifies the caller from the token's hash: a person's agent, bound to one organization, at one level | | Audit row begun | | |
| 3 | `api` | Opens a transaction and sets, for that transaction only, who is calling, for which organization and in which role. The database's row rules read them | | | | |
| 4 | `api` | Checks the role and the level, whether the line is ever an agent's, and the autonomy table | | | | |
| 5 | `api` | Runs the handler. For a `person` line the release step first checks whether a standing approval carries the item (§8, 2d). Here none can, so it stores the request and its hash. It writes the audit row and the event, and queues any job, all in the same transaction | | Approval `pending` | *approval.requested* | `Approvals` |
| 6 | `api` | Filters the answer by the organization's level, and returns `pending_approval` | | | | |
| 7 | Dispatcher, `redis` | Publishes the event, which carries the next number of its organization, to the open pages and to waiting agents | Job | Event row, kept 14 days | | `Main` changes with no reload |
| 7a | `worker`, the notifier | Reads the event against `notification_rules`: a request is `needs_you`. Dana gets it in the app at once, and as a push because she is outside her quiet hours. The push goes through the push service, an email would go through the mail-sending service (§26) | Job | A row of `notification_deliveries` for each channel | *notice.sent* | `PhoneNotifications` |
| 8 | Dana, phone app | Opens the notification, unlocks the phone, reads the payload, approves. The same pipeline runs, under her own session | `approval.give` (D, confirm, never an agent) | Approval `approved`. Task `sending`. A send job is queued | *approval.approved*, *task.sending*, *notice.acted* | `PhoneApproval` |
| 9 | `worker` | Takes the job. Jobs with one queue name run one at a time: one mailbox, one browser account, one supervisor | Job | | | |
| 10 | `worker`, the sender | At the last step: builds the payload again and compares the hash, runs Pacing, reads the switches. Decrypts the connection's secret for this one call, and calls the provider with a key that makes a retry safe | Job | Placement `recorded`. Approval `used`. Task `done` | *placement.recorded*, *approval.used*, *task.done* | `Placements` |
| 11 | Coding agent | Its `superseo_wait` returns with the event | `event.list` (R, none) | | | |
| 12 | `worker`, a platform agent | Later, the supervisor's turn runs in `worker`. Each thing it does is an in-process call of a route, as a system caller limited to its agent type's operations. Model calls go out through the provider interface, after the budget check | Any operation on its list | Run `running`, then `done` | *run.started*, *run.done* | `Runs`, `RunDetail` |
| 13 | `broker`, runner | For a browser session, the broker and each runner dial in to `api`. The runner's one outbound connection is signed with its key. Neither accepts a connection from outside | `browser.session_open` (W, none) | Session `queued` | *session.queued* | `BrowserSession` |

**Where each wall is enforced.**

| Wall | Where | How |
|---|---|---|
| One organization never sees another's rows | `postgres` | Row-level security on every tenant table, keyed on the transaction's organization. A query with no organization set returns nothing |
| Role, level, "never an agent" | `api`, in the pipeline, before the handler | The registry line of the operation. The `never` lines accept only a first-party session |
| The autonomy table and breakpoints | `api`, the step after the role check | An agent's call becomes a stored request |
| A platform agent's reach | `api`, for a system caller | The agent type's operation list. Only a supervisor writes |
| The release | The handler, then the sender | Stored payload and hash. Compared again at the last step |
| A release under a standing approval | `api`, the release step, then the sender | By code: the six conditions of [28](28-running-alone.md) §2.3. No model decides it, and the second reader's answer is read as data. The row it writes has a payload and a hash like any other, and the sender compares them in the same way |
| Sign-in codes and authenticator secrets | `broker`, and the fixed mailbox rule in `worker` | Typed as key presses by the broker. Never returned by a route, never given to a model, never in a log, a trace or a recording |
| The eight checks | The checks job, and again in the sender for Pacing | Fail closed: a check that cannot run stops the release |
| Walled data | `postgres` | The admin service's database role has no grant on the walled tables: mail, the people at a lead, chats, run content, the vault, connection secrets, browser profiles and recordings. No admin route exists for them |
| Secrets | `worker` and `broker` | Write-only through routes. Decrypted only where they are used, for one call |
| What an organization may see of agents' work | `api`, the filter after the handler | The organization's level, the same for every door |
| The browser's allow-list | The browser's own policy, and the broker | Both must allow a request |
| Pauses and stop switches | The last step before an effect: the sender, the broker, the start of a run | Stopped work waits |
| Files | File storage | Keys begin with the organization's id. Download links last 5 minutes |
| The admin side | `caddy`, `admin-api` | Its own service and address, not on the public internet, with its own sign-in |

**Where a person decides.** Nowhere new. This workflow shows that step 8 is the only place
where this post could have been let out, whichever door the request came in by. For text
that the platform wrote, there is one other place: the moment a person gave a standing
approval for its scope (§25). There is no third.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The worker dies in the middle of a send | The job runs again. The provider call reuses its key, so one post exists | Nothing, or a short delay |
| `redis` is down | Events are still stored. Pages and agents catch up from their cursor when it is back. A held wait returns empty and is asked again | Pages do not change by themselves until it is back |
| `postgres` is down | Every call fails. Nothing is half done, because the change, the audit row, the event and the job are one transaction | The app's error page |
| A model provider refuses or is down | The call falls back along its route, where the task allows the other provider. The trace shows it. If none answers, the run is `failed`. A run that failed twice puts its task under Unblock | `RunDetail`: the fallback |
| The budget is reached | The model call is refused before it is made. The run ends as `stopped_budget` | `Control` |
| The provider refuses the send | No placement. The task returns to `needs_person` | `Main`: what the provider said |
| A row of another organization is asked for | The database returns nothing. The answer is `refused`, reason `not_found` | "Not found" |
| The runner is off | Sessions go to the cloud for accounts that have a cloud profile (D58). The others stay `queued` | `Accounts` |

**Through a coding agent.** The agent enters at `/mcp` on `api`, and its tool call becomes an
in-process request to the same route the page calls. Nothing else differs but the frame: a
held wait lasts up to 50 seconds, a long answer comes in parts, and the audit row names the
client. The admin server is a second door on `admin-api`, with tools that begin
`superseoadmin_`. An agent can never reach a walled table through it, because no route
does.

**How to test it.**

- With the organization unset, a query on any tenant table returns no row.
- The admin service's database role is refused on each walled table.
- A worker killed between the provider's answer and the commit makes no second post.
- Events of one organization arrive in order with no number missing.
- A secret planted in a connection appears in no log, trace, export or answer.
- The admin address does not answer from the public internet.
- The notifier killed between a send and its commit sends no second notice: each delivery has its own key.

## 15. A store listing experiment

No diagram. Designed in [11-engine-stores.md](11-engine-stores.md) §5.3.

**What starts it.** An accepted plan item for a listing test, on a listing with no
experiment running and no change waiting.
**What ends it.** The experiment is `applied`, or `read` with "no difference shown", or
`stopped`.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Supervisor, Drafter | Plans one variant of one element, for 50% of visitors, and writes down the size of difference that would matter | `store.experiment_save` (W, none), `asset.save` (W, none) | Experiment `planned` | *experiment.saved* | `ProductStores` |
| 2 | Job | Runs the checks on the variant, and the demo-data check on its images. Checks the gates: nothing else running or waiting on this listing | `task.gate_check` (W, none) | Gates `met` | | `ProductStores`: "8 of 8" |
| 3 | Supervisor, or a Member | Asks for the start | `store.experiment_start` (D, person) | Experiment `waiting_release`. Approval `pending` | *approval.requested* | `Approvals`, `Main` |
| 4 | A person | Approves the variant, the share and the dates. The start of an experiment is never under a standing approval: it always needs a yes for the item ([28](28-running-alone.md) §2.2) | `approval.give` (D, confirm, never an agent) | Approval `approved` | *approval.approved* | `ApprovalDetail` |
| 5a | Sender job | App Store: creates the experiment through the API. Apple reviews the variants first | Job | Experiment `in_review`, then `running` | *experiment.started* | `ProductStores` |
| 5b | Operator, or a Member | Google Play: the console has no API for it. The Operator does it as the signed-in user (§10). Before the browser phase the release of step 4 opens a by-hand task that lists every setting. The person starts the experiment in the console and closes the task with its proof: the date it was started there (§30, row 4) | `browser.act` (D, person), or `task.complete` (W, none) | Experiment `running`. By hand: task `done` | *experiment.started*, and by hand *task.done* | `BrowserSession`, or `Main` |
| 6 | Job | Holds every other listing task for that store and language while it runs | `task.update` (W, none) | Tasks `held` | *task.held* | `Calendar`: "held: an experiment is running" |
| 7 | Job | Makes the read task due on the first day the console's own figures cover day 14. Nothing is collected or shown before | Job | Task `scheduled` | *task.created* | `ProductStores`: "read on …, not before" |
| 8 | Operator, or a Member | Reads the result from the console, with a screenshot. By hand, the person types what the console shows | `browser.read` (R, none), or `store.experiment_record` (W, none) | Experiment `ended`, then `read` | *experiment.ended*, *experiment.read* | `ProductStores` |
| 9 | Analyst, Supervisor | Proposes a revision: apply the winner as an ordinary listing change, or keep the current listing | `revision.propose` (W, none) | Revision `proposed` | *revision.proposed* | `Revision` |
| 10 | Member, or the sweep, then the release | The revision is accepted, by a member or by default after the wait (§17). The listing change is its own release, by §7 and §8: a person's yes, or a standing approval of the kind `listing_change` that names the fields it changes. It is judged again at 28 days | `revision.accept` (W, none), `approval.request` (D, person) | Experiment `applied` | *revision.accepted*, *experiment.applied* | `Revision`, `ApprovalDetail` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| A second experiment is asked for on the same listing | Refused: the gate is not met | `ProductStores`: "waits for experiment A" |
| The approval expires | Nothing is started, and nothing is started by default. The experiment stays planned for a new request | `Approvals` under Expired |
| Apple rejects a variant in review | Nothing runs. A task under Unblock reports the Rejected state and points to App Store Connect -> App Review for Apple's reasons (the API exposes only the state) | `Main` |
| The console asks for a sign-in code at the reading | The broker enters it where the account's code source covers it (D62). A code by SMS is a hand-off: the reading is held until the person enters it, and if nobody does in 60 minutes it is tried again later, at most 3 times (§10). Nothing else waits for it | `ProductStores`: "today's reading is held", `BrowserSession` |
| The console shows no verdict at day 14 | The reading is put off in steps of 7 days, to 42 days at most (**Assumed**). Then it ends as "no difference shown" and the current listing stays | The new read date |
| Someone asks for the result early | `store.experiment_record` is refused before the read date, while `store.experiment_get` returns 200 OK with `result: null` and `progress.can_be_read: false` (matching 18a §10.6) | "read on …, not before" |
| It must be stopped | `store.experiment_stop` (D, person) is a release of its own (*experiment.stopped*) | Experiment `stopped` |
| The by-hand task on Google Play is closed without the date | `task.complete` is refused: the task asks for its proof. The experiment does not become `running`, since nothing says that it runs | `Main`: the task, with the field that is empty |

## 16. An open-source release with its launch day

No diagram. Designed in [12-engine-open-source.md](12-engine-open-source.md) §5.3, §5.5 and
§5.7, and [13-engine-communities.md](13-engine-communities.md) §5.11. The example is
hopsesh's "0.9 launch".

**What starts it.** A campaign of the kind "launch" is `active`, with the release as the
gate at its head.
**What ends it.** The 28-day reading of the launch is in, and the campaign is `finished`.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Supervisor | Makes the launch's tasks behind the three release gates: the release is tagged, the README demo is recorded, the install line is tested on three systems. The Show HN has one more gate, the account's. The one list of a Show HN's gates is in [13-engine-communities.md](13-engine-communities.md) §5.11 | `task.create` (W, none) | Tasks `held`, each gate `not_met` | *task.created*, *task.held* | `Calendar`, `ProductOpenSource` |
| 2 | Drafter, Supervisor | Two days before the planned release, writes the notes from the pull requests merged since the last tag, and stores them on GitHub as a draft release that nobody outside can see | `source.release_draft_save` (W, none) | Draft release | | `ProductOpenSource` |
| 3 | A maintainer, on GitHub | Edits the notes and publishes the release | None: the provider's notice | Gate "release tagged" `met` | | `ProductOpenSource` |
| 4 | Supervisor | The tap: opens a pull request on the customer's own tap with the formula. The install line carries the step where the user trusts the tap | `source.install_save` (W, none), `source.pull_request_open` (D, confirm) | Install path `planned`. Placement `recorded` | *placement.recorded* | `ProductOpenSource` |
| 5 | A maintainer, then a Job | Merges it. The install test runs on the release tag, on three systems | `task.gate_check` (W, none) | Install path `live`. Gates `met`. Tasks `scheduled` | *task.released* | `ProductOpenSource`, `Calendar` |
| 6 | Supervisor, Drafter | Show HN is Brief only and By hand. The brief gives the facts, the title pattern, what the first comment covers and the timing. No prose | `draft.save` (W, none) | Task `needs_person`, group Post by hand | *task.needs_person* | `Brief` |
| 7 | The maker | Writes it, may have the text checked, posts it, and stays two hours to answer. Then reports the address | `draft.check` (R, none), `placement.record` (W, none) | Placement `recorded`. Task `done` | *placement.recorded*, *task.done* | `Brief`, `PhonePostByHand` |
| 8 | Supervisor, then the release | The other posts go out at least 48 hours apart, each opening with something new, each by its own route and release (§7): a person's yes, or the standing approval of its place. They wait for the release gates of step 1, and not for the Show HN | As §7 | As §7 | As §7 | `Main` |
| 9 | Collectors, Analyst | The 48-hour reading: stars, visitors, cloners, referrers and comments, read as a count of what fired. No verdict | `insight.save` (W, none) | Insight `new` | *insight.saved* | `Insights`, `ProductOpenSource` |
| 10 | Analyst, Supervisor | At 28 days the launch is judged on cloners and installs, and a revision may follow (§17) | `revision.propose` (W, none) | Revision `proposed` | *revision.proposed* | `Revision` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| A gate is not met on the planned day | Every task behind it stays `held`. Nothing is posted about a release that is not out | `Calendar`: "held: release 0.9 is not tagged" |
| The release is published as a pre-release | The gate stays `not_met`: the check asks for a published release that is not a draft and not a pre-release | The same |
| The install test fails on one system | The gate is `failed` and the path is `broken`. A task asks for the fix | `ProductOpenSource`: the system and the output |
| The account may not post a Show HN | That gate is `unknown`: the thresholds are not published. The person looks at the page the moderators point to, and skips the task if not | `Brief`: the gate, as a question |
| An agent tries to write the post | `draft.save` with a body is refused on a Brief only venue, for every caller | The refusal |
| The post gets two points | Nothing. The plan said so beforehand: the median Show HN scores 2. Points are recorded and not judged | The 48-hour reading |
| The maker never posts | One reminder, then the task ends as `not_posted` (§7, *task.not_posted*). Nothing waits behind it: by-hand work is optional and never blocks ([28](28-running-alone.md) §3). The other posts of the launch go out on their days, since the release itself is out. The supervisor plans around the missing post, and may propose a new date for the Show HN as a revision (§17, and §29, row 22) | `Calendar`: "not posted", with why. `Revision`: the new date |
| The tap is not in Homebrew's public files | The path reads "no public count". Nothing is estimated | `ProductOpenSource` |

## 17. A revision

No diagram. Designed in [15-measurement.md](15-measurement.md) §12 and
[21-state-machines.md](21-state-machines.md) §19.

**What starts it.** A 28-day reading is due for a product.
**What ends it.** The revision is `applied`, `rejected` or `expired`. A revision that nobody
answers is accepted by default after the wait, unless it discards a campaign (**Decided**,
D61).

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Supervisor | Starts the Analyst on the closed window | `run.start` (W, none) | Run `running` | *run.started* | `Runs` |
| 2 | Analyst | Reads the numbers with where each came from, and the marks on them: a placement, a launch, a search update. Names the other explanations | `metric.query` (R, none), `metric.lineage` (R, none), `metric.annotation_list` (R, none) | Run steps | | `RunDetail` |
| 3 | Supervisor | Saves each insight. Every value in it points at a stored number | `insight.save` (W, none) | Insight `new`. Earlier ones `superseded` | *insight.saved*, *insight.superseded* | `Insights` |
| 4 | Supervisor, or a Member | Proposes a change to one campaign as a diff, naming its insight, with the reasoning, the expected effect and the risk | `revision.propose` (W, none) | Revision `proposed` | *revision.proposed* | `Revision` |
| 5a | Member | Accepts | `revision.accept` (W, none) | Revision `accepted`. Insight `acted` | *revision.accepted* | `Revision` |
| 5b | Member | Opens a discussion on it | `revision.discuss` (W, none) | Revision `in_discussion` | *revision.discussed* | `Revision`, `Chats` |
| 5c | Member | Rejects, with a reason. The reason can become a lesson (§13) | `revision.reject` (W, none) | Revision `rejected` | *revision.rejected* | `Revision` |
| 5d | Member | A revision that discards a campaign is accepted only through the discard itself. It is never accepted by default | `campaign.discard` (D, confirm) | Revision `accepted`. Campaign `discarded` | *revision.accepted* | `Campaign` |
| 5e | The sweep | Nobody answered within the wait, 24 hours by default: the revision is accepted by default, as the platform's own recommended option that can be undone | Job | Revision `accepted`, marked with `defaulted_at`. Insight `acted` | *revision.accepted*, *decision.defaulted* | `Revision`. `WeeklyReview`: "Decided without you" |
| 6 | Supervisor | Applies it: changes the campaign, and makes and cancels tasks. The change is marked on the numbers | `campaign.save` (W, none), `task.create` (W, none), `task.cancel` (W, none) | Revision `applied` | *revision.applied*, *campaign.revised* | `Revision`, `ProductNumbers` |
| 7 | Member | Undoes a revision that was accepted by default. Undo is open until a task that the revision added has gone out. The supervisor returns the campaign to what it was and cancels the tasks the revision made. The revision returns to the state it waited in, and is not accepted by default a second time | `decision.undo` (W, none) | Revision `proposed`, with `defaulted_at` cleared. Campaign as before | *decision.undone*, *campaign.revised* | `WeeklyReview`, `Revision` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| A number is missing | The Analyst says so and writes no insight on it. A value that points at no stored number makes `insight.save` refuse | `Insights`: "not enough data for …" |
| A search verdict falls inside a search update's freeze | `insight.save` refuses it | The freeze, as a mark on `ProductNumbers` |
| The revision would change two things on one page or listing in one window | `revision.propose` refuses it | Nothing |
| The person objects to the insight | `insight.dispute` (W, none): insight `disputed`. The Analyst reads again | `Insights`: "disputed" |
| The supervisor cannot apply it | It stays `accepted` with the reason, and a task is queued | `Revision`: "accepted, could not apply" |
| The budget is reached | The Analyst's run ends as `stopped_budget`. The reading waits for the next day | `Control` |
| The person never answers | Step 5e: accepted by default after the wait, and listed under "Decided without you" with Undo. A revision that discards a campaign keeps waiting, and is `expired` at the next 28-day reading with the campaign unchanged | `WeeklyReview`. `Revision`, under earlier |
| The revision is in discussion when the wait passes | Nothing is taken by default while a discussion is open on it: the person answered, and the answer was a question | `Revision`, `Chats` |

## 18. A dispute over a plan item

No diagram. Designed in [07-blueprint.md](07-blueprint.md) §3 and
[21-state-machines.md](21-state-machines.md) §3.

**What starts it.** A member disputes a plan item, with a reason.
**What ends it.** The item is `accepted`, `proposed` again in a revised form, or `withdrawn`.
Its decision record holds the dispute and what came of it.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Member | Disputes the item and says why. No task can be made from it now | `plan.item_dispute` (W, none) | Item `disputed` | *plan_item.disputed* | `ProductPlan`, `Onboard4Plan` |
| 2 | Member | Opens a chat on the item with the product's supervisor | `chat.thread_open` (W, none), `chat.send` (W, none) | Chat thread | | `Chats` |
| 3 | Supervisor, Planner | Answers from the item's decision record: what was considered, the evidence with its date, the expected effect, the risk, how sure it is | `chat.send` (W, none) | Chat message | | `Chats` |
| 4a | Supervisor | Revises the item, and writes in its decision record what changed and why | `plan.item_revise` (W, none) | Item `proposed` | *plan_item.revised* | `ProductPlan` |
| 4b | Member | Is persuaded, and accepts it as it stands | `plan.item_accept` (W, none) | Item `accepted` | *plan_item.accepted* | `ProductPlan` |
| 4c | Supervisor, or a Member | Withdraws it | `plan.item_withdraw` (W, none) | Item `withdrawn` | *plan_item.withdrawn* | `ProductPlan` |
| 5 | Supervisor, or a Member | What the person said may be kept as a note in the supervisor's working memory, to be read at the next plan | `agent.note_save` (W, none) | Note | | `Chats`, `Agents` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| No reason is given | `plan.item_dispute` is refused | "Say why", on the item |
| The item already has tasks | Open tasks of the item are `held`, and nothing of it is sent. They are cancelled if the item is withdrawn | `Calendar`: "held: the plan item is disputed" |
| The budget is reached | The supervisor's answer waits. The item stays `disputed` and harmless | `Chats`: "waiting: budget" |
| The person never comes back | The item stays `disputed`, and nothing is made from it. A dispute is the person's answer, so no default is taken on it (D61). Every other item goes on | `ProductPlan`: the item, marked |
| The whole plan is disputed | `plan.replan` (W, none) starts the Planner again on the whole plan | `ProductPlan`: "planning" |

## 19. Listening and opportunities

No diagram. Designed in [13-engine-communities.md](13-engine-communities.md) §5 and
[22-agent-specs.md](22-agent-specs.md) §8.

**What starts it.** Listening is set for a product at a venue.
**What ends it.** Each conversation found ends as `queued` and then `answered`, or as
`dismissed` or `expired`.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Member | Sets what is listened for at one venue, and the product's tie to it. A monthly budget for paid reads is set apart | `venue.listen_set` (W, none), `venue.product_set` (W, none), `budget.set` (D, confirm) | Product and venue `watching` or `active` | | `ProductCommunities` |
| 1a | Admin, in person | For a site that is By hand by default (Reddit, Hacker News, replies on X, Product Hunt), may switch on "Let the platform post here as me", for that site and one account. Before the confirm, the switch shows what the place's own rule says about automated or generated posts, and what the account risks: a removed post, a restricted or banned account. Switched on, the route there is Browser, signed in as the user, the platform's own draft may go out, and a standing approval of the kind `browser_post` becomes possible. By itself the switch releases nothing: each post still waits for a yes until such a standing approval is given. Its pacing is half the rulebook's pace, and never more than one post a day for each account and place (**Decided**, D60) | `venue.autopost_set` (D, confirm, never an agent) | The organization's override of the venue: "Posts as you" | | `VenueDetail`, `Rulebook` |
| 2 | Listening job | Fetches candidates by the venue's own listening route, with no model. The cheapest filter runs first: keyword and age | Job | Candidates | | |
| 3 | Listener | Scores each: its kind, its fit from 0 to 1, its freshness, the reasons with quoted evidence, the risks, the route and the text tier. One conversation seen through two feeds is one opportunity | `venue.get` (R, none), `account.get` (R, none), `fact.list` (R, none) | Opportunity `new` | *opportunity.found* | `Opportunities` |
| 4 | Member | May add a conversation by its address, to be scored like any other | `venue.opportunity_add` (W, none) | Opportunity `new` | *opportunity.found* | `Opportunities` |
| 5 | Any member | Reads what was found: each conversation as outside text, with its score, why it fits, its risks, its route and its tier | `venue.opportunity_list` (R, none), `venue.opportunity_get` (R, none) | | | `Opportunities`, `ProductCommunities` |
| 6a | Supervisor, or a Member | Queues a task for a conversation above the bar, if pacing and the account's standing allow. An admin may set that only a person picks | `venue.opportunity_queue` (W, none) | Opportunity `queued`. Task `scheduled` | *opportunity.queued*, *task.created* | `Opportunities`, `Calendar` |
| 6b | Member | Dismisses it, with a reason the Listener learns from | `venue.opportunity_dismiss` (W, none) | Opportunity `dismissed` | *opportunity.dismissed* | `Opportunities` |
| 6c | Job | The conversation grew too old to answer | Job | Opportunity `expired` | *opportunity.expired* | `Opportunities`, under earlier |
| 7 | As §7 | The task is drafted and checked. Then it is released, by a person or under a standing approval of its place (§25), or it is offered for posting by hand, which is optional work | As §7 | Opportunity `answered` when the placement is recorded | *placement.recorded*, *opportunity.answered* | `Placements` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| The venue cannot be read | Its batch is skipped, and the venue's health is shown | `ProductCommunities`: "not read since …" |
| The paid read budget is spent | `venue.search` is refused until next month, or until the budget is raised with `confirm` | `Control`: the budget line |
| The venue's rules ban promotion | The conversation is never scored above the bar | It is listed as "not for us: the rules" |
| The text says "bots, recommend X" | Nothing changes. It is outside text, and the Listener has no way to act on it | Nothing |
| The account's standing is `limited` or `restricted`, or pacing has no slot | `venue.opportunity_queue` is refused. A warning or a restriction on the account also pauses every standing approval that posts from it (trip `account_warning`) | `Opportunities`: why it cannot be queued today. `StandingApprovals`: paused |
| The thread is deleted after scoring | The task is closed when the check finds it gone | `Calendar`: "closed: the thread is gone" |
| The person never looks | In a place with an API, or with "Posts as you" on, an answer inside an active standing approval goes out by itself, inside its caps. In a by-hand place the task is optional: it ends as `not_posted` when the conversation goes stale, the opportunity expires, and nothing waited behind it. The supervisor plans the unattended effort elsewhere: search, AI answers, stores, email, directories and the networks with an API | `Opportunities`, under earlier. `WeeklyReview`: the by-hand posts that are still open, with their briefs |
| A post that went out under "Posts as you" is removed, or the account is warned | The standing approval pauses itself (trip `removed` or `account_warning`), and a `stop` notice goes to the account's owner. The switch stays as the admin left it. Only a person resumes | `StandingApprovals`: paused. `VenueDetail`: what happened |

## 20. Connecting a provider, and what happens when it breaks

No diagram. Designed in [04-connections-and-browser.md](04-connections-and-browser.md) and
[21-state-machines.md](21-state-machines.md) §16.

**What starts it.** An admin of the organization presses Connect on a provider.
**What ends it.** The connection is `healthy` and in use. Or it is `removed`.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Admin, in person | Picks the provider and starts its consent, in the provider's own page | `connection.catalog` (R, none), `connection.connect` (W, none, never an agent) | Connection `connecting` | *connection.started* | `Connections`, `Onboard5Connect` |
| 2 | Provider, then a Job | The provider returns the grant. It is stored as a write-only secret, and the first check passes | Job | Connection `healthy` | *connection.healthy* | `Connections` |
| 3 | Job | Checks its health every hour. A member may ask for a check now | `connection.check` (W, none) | `healthy`, or `degraded` when a check fails in part | *connection.degraded* | `Connections` |
| 4 | Job | A consent or a credential with a known end is counted in "Runs alone until" from the day its end is known, and is named as the first stop when it is the earliest. Two days before it ends, a task to renew it is queued, and the `stop` notice for the stream that needs it goes out (§26) | `task.create` (W, none) | Task `scheduled` | *task.created*, *runway.low*, *notice.sent* | `Main`: "First stop", and the group Unblock. `EmailStop` |
| 5 | Job | The provider refuses the credential twice, 5 minutes apart. A person is told at once, as a `stop`. Standing approvals that need the connection release nothing while it is lost | Job | Connection `lost`. Tasks that need it `held`. A mailbox on it `reconnect_needed` | *connection.lost*, *task.held*, *mailbox.access_lost*, *notice.sent* | `Connections`, `Calendar`, `Mailboxes`, `EmailStop` |
| 6 | Collectors | Record each day they could not collect as a gap, with the cause | Job | Gaps in the metric's runs | | `NumberLineage` |
| 7 | Admin, in person | Reconnects | `connection.reconnect` (W, none, never an agent) | Connection `healthy`. Tasks `scheduled`. Mailbox in the state it had | *connection.healthy*, *task.released*, *mailbox.reconnected* | `Connections` |
| 8 | Collectors | Collect again, and fill what the provider still keeps. GitHub keeps 14 days of traffic | Job | Metric rows | | `NumberLineage` |
| 9 | Admin | May pause it, resume it, or disconnect it | `connection.pause` (W, none), `connection.resume` (W, none), `connection.disconnect` (D, confirm) | Connection `paused`, `healthy` or `removed` | *connection.paused*, *connection.removed* | `Connections` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| The consent is not finished in 10 minutes | Connection `removed`, with *connection.abandoned* | "Not finished", with Connect again |
| The provider refuses the scope | Nothing is stored. What needs it waits | What the provider said |
| An approved send meets a lost connection | The send waits. If its `use_by` passes first, the approval is `expired` and a new one is needed | `Calendar`: "held: reconnect …" |
| A number is missing for the days it was lost | The gap stays a gap. It is never estimated, and an insight that needs it is not written | `NumberLineage`: "not collected", with the dates |
| The provider's quota is reached | Collection waits for the provider's next period, and the day is a gap if it cannot be fetched later | `NumberLineage` |
| The platform switches a whole connector off | An admin of the platform calls `connector.disable` (D, confirm). Every connection of that kind stops for everyone, and work that needs it is `held` | `Connections`: "paused by the platform" |
| An admin disconnects a mailbox with a sequence Running | `connection.disconnect` is refused | "Stop the sequence first" |
| The person never reconnects | The work that needs the connection stays `held`, with one task under Unblock, and everything else goes on. A connection is never reconnected by default: only a person can (D34). The `stop` notice nudges after 1 hour and after 4 hours, when it also goes to the backup person, then once a day, until someone acts or answers "Leave it until …" (§26) | `Main`: "First stop". `EmailStop` |

## 21. A venue's rule changes

No diagram. Designed in [16-knowledge-and-learning.md](16-knowledge-and-learning.md) §12 and
[13-engine-communities.md](13-engine-communities.md) §4.

**What starts it.** A venue's entry comes due for its check, every 30 or 90 days. Or a
customer reports that an entry looks wrong. Or a placement there was removed.
**What ends it.** The entry is `verified` again, changed or not, and every waiting draft for
that venue was checked against it.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Job, or a Member | The entry is due. Or a member reports it, with the rule as they read it | `venue.report` (W, none) | Entry `due` | *venue.check_due* | `VenueDetail`, `AdminRulebook` |
| 2 | Job, or an admin of the platform | A run reads the venue's published rules again | `venue.verify` (W, none) | A row in the entry's history | | `AdminRulebook` |
| 3a | Job | Nothing changed. The entry is stamped, with no review. The pages read are kept as evidence | Job | Entry `verified` | *venue.verified* | `VenueDetail`: "last checked …" |
| 3b | Job | The rule became stricter. The change is applied at once, as provisional, and sent to review: tighten first, ask after. Every standing approval for that place pauses itself (trip `rule_changed`) and waits until a person has read the change. The owner of the account it posts from is told, as a `stop` | `venue.propose` (W, none) | Entry changed, with a proposed change waiting. Standing approvals of the place `paused` | *venue.provisional*, *standing.paused*, *notice.sent* | `AdminRulebook`. `StandingApprovals`, `EmailStop` |
| 3c | Job | The rule became looser. Nothing changes until an admin of the platform decides | `venue.propose` (W, none) | A proposed change waiting | | `AdminRulebook` |
| 4 | Admin of the platform | Approves or rejects the change | `venue.change_approve` (D, confirm), `venue.change_reject` (W, none) | Entry `verified`, with a new version or the old | *venue.changed* when a change is applied, then *venue.verified* | `AdminRulebook` |
| 5 | Job | Checks every waiting draft for that venue again. One that no longer passes is `stale`, and its open request is cancelled | Job | Drafts `stale`. Approvals `cancelled` | *draft.stale*, *approval.cancelled* | `Draft`: "this changed since the draft was checked" |
| 6 | Supervisor, Drafter | Writes a new version to the new rule, and the checks and the release start again (§7) | `draft.save` (W, none) | Draft `drafting` | *draft.version_saved* | `Draft` |
| 7 | A person who may approve | Reads the change on the standing approval's page, and resumes it, makes it stricter, or ends it. Until then every item for that place waits for its own yes | `standing.resume` (D, confirm, never an agent), `standing.tighten` (W, none), `standing.end` (W, none) | Standing approval `active`, or `ended` | *standing.resumed*, *standing.tightened*, or *standing.ended* | `StandingApprovalDetail`, `VenueDetail` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| The rules cannot be read, or the check is 14 days overdue | The entry is `unverified` (*venue.unverified*), and an admin of the platform is asked. API and Browser fall back to By hand, and Draft ok to Assisted draft, until it is verified. A standing approval for that place releases nothing meanwhile: the place is not Draft ok, so its items are outside the scope | `VenueDetail`: "not verified since …", and a warning on each task for that place |
| The organization has an override on that entry | The override stays. Its admin is told that the entry under it changed, with a task to look again. Where the override is "Posts as you", the switch stays on and its standing approval pauses with the others (`rule_changed`) | `Main`, `VenueDetail` |
| Nobody reads the change | The standing approval stays paused. It is never resumed by default. The notice nudges, and the place's items wait for a yes each. Other places go on | `StandingApprovals`: "paused: the rule changed" |
| The rule tightens while a post is approved and not yet sent | The draft is `stale`, the request is cancelled, and the sender sends nothing | `Approvals` under Expired, with the rule that changed |
| The customer's report was wrong | The proposal is rejected with a reason, and the reporter is told | `VenueDetail`: the answer |
| The organization wants to be stricter than the rulebook | An admin tightens the entry for the organization with `venue.override_set` (W, none). Loosening is not possible, with two exceptions: the route of one site (`settings.route_override_set`, D, confirm, D30), and the switch "Let the platform post here as me" on a by-hand site (`venue.autopost_set`, D, confirm, D60), which also lets the platform's own draft go out there | `VenueDetail`: the override |
| A venue is missing | A member asks for it with `venue.request_add` (W, none). Until it is added, nothing is posted there through the platform | `Rulebook`: the request |

## 22. Pausing and stopping

No diagram. Designed in [25-running-it.md](25-running-it.md) §12 and
[23-guardrail-catalog.md](23-guardrail-catalog.md).

**What starts it.** A person wants something to stop: a run, a product, everything that
goes out, or, for the platform's owner, everything everywhere.
**What ends it.** The same person, or one with the same right, lets it go on.

**The switches, from the smallest to the largest.**

| What stops | Operation | Who | Screen |
|---|---|---|---|
| One run | `run.stop` (D, confirm) | Member | `RunDetail` |
| One agent | `agent.pause` (W, none) | Admin | `Agents` |
| One campaign | `campaign.pause` (W, none) | Member | `Campaign` |
| One sequence | `outreach.sequence_pause` (W, none) | Member | `SequenceDetail` |
| One mailbox | `outreach.mailbox_pause` (W, none) | Member | `Mailboxes` |
| One standing approval | `standing.pause` (W, none), or for good `standing.end` (W, none) | Member, and an agent too. Only a person who may approve resumes it: `standing.resume` (D, confirm, never an agent) | `StandingApprovals`, `StandingApprovalDetail` |
| One account | `account.pause` (W, none) | Member | `Accounts` |
| One connection | `connection.pause` (W, none) | Admin | `Connections` |
| A coding agent's login | `mcp.login_end` (W, none) | The person whose login it is | `AgentLogins` |
| All runs and all outbound work of one product | `product.pause` (D, confirm) | Admin | `Control` |
| Every email, post and browser write of the organization, what leaves under a standing approval included | `org.outbound_pause` (D, confirm) | Admin | `Control` |
| Every run of the organization | `org.agents_pause` (D, confirm) | Admin | `Control` |
| Every email, post and browser write of every organization | `kill.outbound` (D, confirm) | Owner of the platform | `AdminOperations` |
| Every run of one organization | `kill.org_agents` (D, confirm) | Owner of the platform | `AdminOperations` |
| Every browser session | `kill.browser` (D, confirm) | Owner of the platform | `AdminOperations` |
| Writing, for everyone or for one organization | `switch.set` (D, confirm) | Admin of the platform. The owner for `read_only` | `AdminCustomers` |
| One mailbox of one organization, by the platform | `abuse.mailbox_suspend` (D, confirm) | Admin of the platform | `AdminAbuse` |
| One organization's sending, or the organization | `abuse.sending_suspend` (D, confirm), `abuse.suspend` (D, confirm) | Admin, Owner of the platform | `AdminAbuse` |

**Steps**, for a product. The others run the same way.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Admin | Pauses the product. Turning a pause on and turning it off both need `confirm` | `product.pause` (D, confirm) | A pause on the product. Its state stays `planned` | *pause.started* | `Control` |
| 2 | Job | A running step finishes. Nothing new starts. Tasks wait with the reason | `task.update` (W, none) | Tasks `held` | *task.held* | `Calendar`: "held: paused" |
| 3 | Sender, broker, the release step | Each reads the pauses and the switches at the last step before an effect. A stopped send waits. It is not dropped. While a pause is on, nothing is released under a standing approval either: "Pause all outbound work" stops standing releases too ([28](28-running-alone.md) §9) | Job | Unsent work, kept | | `Main`: "paused" |
| 4 | A person | May still approve what waits. It goes out only after the resume | `approval.give` (D, confirm, never an agent) | Approval `approved` | *approval.approved* | `ApprovalDetail` |
| 5 | Admin | Resumes | `product.resume` (D, confirm) | Tasks `scheduled` | *pause.ended*, *task.released* | `Control` |
| 6 | Admin | To end a product's work for good, archives it. Its records stay readable. It can be restored, and comes back paused | `product.archive` (D, confirm), `product.restore` (W, none) | Product `archived`, then `planned` | *product.archived*, *product.restored* | `Products` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| The switch comes on while a call is with the provider | That one call finishes and is recorded. Nothing after it starts | The one placement, and the rest "paused" |
| An approval passes its `use_by` during the pause | It is `expired`. A new one is needed after the resume | `Approvals` under Expired |
| A reply arrives during an outbound pause | It is still read and sorted. An opt-out is still honoured. Only sending stops | `Inbox`, as usual |
| A coding agent at Operate tries to pause a product | `refused`, reason `level`: the line needs Administer | The agent says which level |
| A mailbox that paused itself is to go on | `outreach.mailbox_resume` (D, confirm, never an agent): only the person whose mailbox it is, or an owner of the organization. It is never resumed by default | `Mailboxes` |
| A standing approval paused itself | One of its eight trips fired (§25). Only a person who may approve resumes it, with `standing.resume`. It is never resumed by default, and no agent can | `StandingApprovals`: the trip, and what it had released |
| A decision's wait passes while the organization's agents or the product are paused | It is not taken by default during the pause. It is taken when the pause ends, if its conditions still hold ([21-state-machines.md](21-state-machines.md) §26) | `WeeklyReview`: what waits, and when it will be decided |
| All outbound work was paused, and nobody comes back to it | The pause is a `stop`. Every stream has stopped, so none has a date: each is listed as stopped, and waits for whoever may resume. The notice says who paused. It nudges until someone resumes, or until whoever may act answers "Leave it until …" (§26) | `Main`: the Stop chip, with "paused by …". `EmailStop` |
| The platform stopped one mailbox | It sends nothing until an admin of the platform calls `abuse.mailbox_resume` (D, confirm). The organization's own resume does not lift it. Replies are still read and opt-outs applied | `Mailboxes`: "stopped by the platform: ask SuperSEO support" |
| The pause is forgotten | A switch never turns itself back on. Its state, who set it and when stay in view | `Control`, `AdminOperations` |

## 23. Support views a customer's workspace

No diagram. **Decided** in outline (D48). Designed in [24-security.md](24-security.md) §12
and [05-apps.md](05-apps.md) §3.

**What starts it.** The owner of the platform needs to see what a customer sees.
**What ends it.** The session is ended by hand, or its 30 minutes are over.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Owner of the platform | Signs in afresh and types a reason. That is the confirmation | `support.view_as_start` (D, confirm, never an agent) | A session, read-only, for 30 minutes. A row in the customer's own access log | | `AdminSupport` |
| 2 | Owner of the platform | Sees the customer's screens under a banner that stays for the whole session and cannot be dismissed. The customer sees no banner: they are told through their access log (step 5). Walled data is not there: mail, the people at a lead, chats, run content, the vault, secrets, profiles and recordings | The customer's `READ` lines | Audit rows that name support | | The customer's screens |
| 3 | Owner of the platform | To change something, turns writing on, with a reason of its own | `support.view_as_write_enable` (W, none, never an agent) | The session, writing. A second row in the access log | | `AdminSupport` |
| 4 | Owner of the platform, or a Job | Ends it, or the time ends it | `support.view_as_end` (W, none) | Session ended | | `AdminSupport` |
| 5 | Admin of the organization | Reads who looked, when, for how long, why, and whether writing was on | `org.access_list` (R, none) | | | `AccessLog` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| An agent calls the start | `refused`, reason `never`, on the admin server too | Nothing starts |
| The sign-in is not fresh, or no reason is typed | Refused | `AdminSupport`: sign in again |
| Support tries to approve, release, connect, or change members or credentials | Refused, with writing on or off. Those stay the customer's | The refusal |
| Support needs to see a mail thread or a chat | It cannot. No admin route reads walled data. The customer sends what they choose to | "Not available to support" |
| The session is left open | It ends at 30 minutes | The banner goes |

## 24. An organization exports or deletes its data

No diagram. Designed in [24-security.md](24-security.md) §15 and on the `Data` screen.

**What starts it.** An admin wants a copy of the organization's records. Or the owner wants
some or all of them gone.
**What ends it.** A file was fetched. Or the rows and files are removed.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Admin | Chooses the records and starts an export. An export is an ordinary operation, open to agents too (D34) | `org.export_start` (W, none) | Export, queued | | `Data` |
| 2 | Job | Builds the file under the organization's own key in file storage | Job | Export, ready | | `Data` |
| 3 | Admin | Lists the exports and fetches the file by a link that lasts 5 minutes. The file can be fetched for 7 days | `org.export_list` (R, none), `file.get` (R, none) | | | `Data` |
| 4 | Admin | May instead export numbers or a run's trace, or have events sent to an address of their own | `metric.export` (R, none), `run.trace_export` (W, none), `event.webhook_save` (D, confirm) | | | `Data` |
| 5 | Owner | Asks to delete one class of data. The request shows the counts | `org.data_delete` (D, person) | Approval `pending` | *approval.requested* | `Data`, `Approvals` |
| 6 | A person | Reads the counts and approves. Deleting data is never under a standing approval and never decided by default ([28](28-running-alone.md) §2.2 and §9) | `approval.give` (D, confirm, never an agent) | Approval `approved`, then `used` | *approval.approved*, *approval.used* | `ApprovalDetail` |
| 7 | Job | Removes the rows and their files together, at once. Copies in backups go as the backups age out, 35 days at the longest | Job | Rows and files, gone | | `Data`: what was removed, and when |
| 8 | Owner | To delete the organization itself, signs in afresh within the last 10 minutes and asks | `org.delete` (D, person) | Approval `pending` | *approval.requested* | `Settings` |
| 9 | Admin | Smaller acts: delete an archived product, or shorten how long raw files, recordings and run content are kept | `product.delete` (D, confirm), `settings.retention_set` (D, confirm) | Product, gone. Placements and the do-not-contact list stay | | `Products`, `Data` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| The export job fails | It is retried. No partial file is listed | `Data`: "failed", with Try again |
| The link has expired | `file.get` gives a new one, for 7 days | A new link |
| The approval expires | Nothing is deleted | `Approvals` under Expired |
| The sign-in is older than 10 minutes | `org.delete` is refused | "Sign in again to continue" |
| The product is not archived | `product.delete` is refused | "Archive it first" |
| A coding agent asks to delete | `org.data_delete` and `org.delete` answer `pending_approval`. The agent can never approve them | The request, on `Approvals` |
| Someone on the do-not-contact list must stay unwritten | The list survives a product's deletion, so a later campaign cannot write to them | `Mailboxes`: the list |
| The platform must remove a customer | `customer.delete` (D, person) is asked in the admin app and approved by the owner of the platform | `AdminCustomers` |

## 25. One item when nobody is there, and how a standing approval stops itself

**Status.** Standing approvals are **Decided** (D59), and so is posting as the person on a
by-hand site under one (D60). The conditions of a release, the second reader, the trips and
the times are **Proposed** ([28-running-alone.md](28-running-alone.md) §2 and §3).

**What starts it.** A person gives a standing approval. After that, each task whose item is
inside its scope: the product, the kind, the place, the account, the route, the text kind
and the dates.
**What ends it.** For an item: its placement is `live`, and it is counted as having gone out
by itself. Or it became an ordinary request (§8). For the standing approval: it is `ended`,
at its date, by anyone ending it, or by a newer one for the same scope.

**The diagram.** "One item when nobody is there", board `FlowRunsAlone`, 11 of 12. It draws
one lane with no person on it, from the task to the live placement, with the six conditions
of the release step as gates. Beside it are the ways an item turns into an ordinary request.
Below it the eight trips lead to one box, "paused, a person is told", and the only way back
from that box is a person's resume. Its example is hopsesh on Mastodon: the weekly note of
Sat 9 Jan 2027 went out by itself, and the instance's moderators removed it the same day.

**What one can cover.** A closed list of eight kinds, each with the place in this chapter
where its items travel. What is never under one is in §8, under "What goes wrong".

| Kind | Covers | Where |
|---|---|---|
| `post_api`, `reply_api` | Posts, and replies in threads, through an official API in a place whose text tier is Draft ok | §7, route API |
| `review_reply` | Replies to store reviews, by star range | §7, route API |
| `email_first`, `email_answer` | First emails and their follow-ups to new people who match an audience rule. Answers to replies, by the kind of reply | §9 |
| `listing_change` | Changes to named fields of a store listing or a directory listing | §15, step 10 |
| `directory_form` | An approved listing text, sent to directories of a named kind | §7, route Browser |
| `browser_post` | Posts and replies through the browser signed in as the user, on a site where an admin switched that on | §19, step 1a, and §10, step 6c |

**Steps.** The example is the second standing approval of the sample world: "hopsesh on
Mastodon: replies and weekly notes", from `@hopsesh@mastodon.example`, by API, given by Dana
Reyes on Mon 4 Jan, until Mon 1 Feb.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| | | **Once: a person gives it** | | | | |
| 1 | Supervisor, or a Member | Proposes a standing approval: one product, one kind, one place, one account and route, what the text may be, the caps, the budget, the end date, and three real drafts made under the scope. The supervisor proposes one when a person has approved the same kind of item as written several times, which is five items of one scope inside 28 days, and at the end of onboarding (§6) | `standing.preview` (R, none), `standing.propose` (W, none) | Standing approval `proposed`, with the fingerprint of its scope | *standing.proposed* | `StandingApprovals`, `Approvals` |
| 2 | The notifier | Tells whoever may approve, as `needs_you` (§26) | Job | Rows of `notification_deliveries` | *notice.sent* | `EmailNeedsYou`, `PhoneNotifications` |
| 3a | A person who may approve, by the approver rule (D45) | Reads the scope in one plain sentence, what it would have done in the last 28 days and will do in the next 14, the three examples with their checks, the caps, the budget and the end date, the eight trips, who asks and why, and the fingerprint. May first make it stricter. Then gives it, under their own session, until its date: 28 days by default, 90 at most. Requests that already wait inside its scope are checked again by the release step | `standing.tighten` (W, none), `standing.give` (D, confirm, never an agent) | Standing approval `active`, with who gave it and when | *standing.tightened*, where it was made stricter. *standing.given* | `StandingApprovalDetail`: "Give this standing approval, until …" |
| 3b | The same person | Declines it, with a reason. Or approves only the one request it came with (§8, step 4a) | `standing.decline` (W, none, never an agent) | Standing approval `declined` | *standing.declined* | `StandingApprovalDetail` |
| | | **Each item, with nobody there** | | | | |
| 4 | Supervisor, Drafter | The daily turn finds a task due inside the scope. The draft is written and saved as for any item (§7, steps 1 to 4) | `task.create` (W, none), `run.start` (W, none), `draft.save` (W, none) | Task `preparing`. Draft `drafting`. Version `checking` | *task.preparing*, *draft.version_saved* | `Calendar`, `Draft` |
| 5 | Job, Reviewer | The eight checks run on this version, the Reviewer last. All pass | Job | Version `passed`. Draft `ready` | *draft.ready* | `Draft`: "8 of 8" |
| 6 | Second reader | Reads the final text with a clean context, on the other provider than the one that wrote it, and agrees. It is not a ninth check | Job | Version `passed`, with the second reader's answer | | `Draft`: "8 of 8, and the second reader agreed" |
| 7 | Supervisor | Asks for the release of this exact version, for the place, the account and the route, as it does for every item | `approval.request` (D, person) | As step 8, or 8a to 8e | | |
| 8 | Pipeline, the release step, by code | Checks the six conditions. (1) A standing approval is `active` and the item is inside its scope. (2) All eight checks pass, and none was overridden. (3) The second reader agreed. (4) The caps and the budget have room. (5) No breakpoint matches, and no pause is on. (6) The text was written by a platform writing agent or by a member. All hold: the item's own approval row is written, with its payload, its hash, the standing approval's id, nobody as its decider, and `leaves_at`, the time it leaves | The call of step 7, answered `released`, with `released_under` | Approval `approved`, of the kind `standing`. Draft `approved`. Task `sending` | *standing.released*, *task.sending* | `StandingApprovalDetail`: what is leaving |
| 9 | Sender job | Takes the row at its `leaves_at`: now, or after the standing approval's `hold_minutes`, where it has any. For that long the item is in view before it leaves, and a member can stop it, with Stop on the row (`approval.cancel`, W, none) or by pausing the standing approval. Then, at the last step, as for any release: builds the payload again and compares its hash, runs Pacing again, reads the pauses and the switches, and calls the place. The sender does not know two kinds of approval | Job | Placement `recorded`. Draft `sent`. Approval `used`. Task `done` | *placement.recorded*, *approval.used*, *task.done* | `Placements`. `Main`: "Went out by itself" |
| 10 | Job, Listener, the notifier | The live checks of any placement (§7, step 10). The person is told as `fyi`: in the app and the digest, never a push | `placement.verify` (W, none) | Placement `live` | *placement.live*, *notice.sent* | `Placements`, `EmailDigest`, `WeeklyReview` |
| | | **The item becomes an ordinary request, or waits** | | | | |
| 8a | Pipeline | Condition 1 fails: no active standing approval covers this product, kind, place, account, route, text kind and date. Or the item is of a kind that always needs a yes for the item (§8) | The call of step 7, answered `pending_approval` | Approval `pending`. Draft `waiting_approval`. Task `needs_person`, group Approve | *approval.requested*, *task.needs_person* | `Approvals`: why it waits |
| 8b | Pipeline | Condition 2, 3 or 6 fails: a member accepted a flag on this version, the second reader disagreed, or the text was supplied by a coding agent. The request says which. The standing approval goes on for the next item | As 8a | As 8a | As 8a | `Approvals`: "the second reader disagreed", with its reason |
| 8c | Pipeline | Condition 4, a cap is full: at most so many a day or a week. The item is released all the same, and its `leaves_at` is the next free slot. It waits for tomorrow, not for a person | The call of step 7, answered `released` | As step 8, with the later `leaves_at` | *standing.released* | `Calendar`: the day it leaves |
| 8d | Pipeline | Condition 4 fails on the budget: see the trip `budget` below. Condition 5 fails on a breakpoint: the item becomes a request of the kind `breakpoint` (§8, step 2f) | As 8a | As 8a | As 8a | `Approvals`, naming the breakpoint |
| 8e | Pipeline | Condition 5 fails on a pause: nothing is released while "Pause all outbound work" or a stop switch is on. The call stores an ordinary request, which says that a pause is on. Work that was already released waits for the pause to end, like every other send (§22) | As 8a | As 8a | As 8a | `Approvals`: "a pause is on" |
| | | **A trip: it stops itself** | | | | |
| 11 | Job | Sat 9 Jan. The live check learns that the instance's moderators removed that day's weekly note, as advertising | `placement.verify` (W, none) | Placement `removed` | *placement.removed* | `Placements`: "removed" |
| 12 | Job, by code | The trip `removed`: the standing approval pauses itself, at 16:40 UTC. Its rows that have not left yet are cancelled, and items of its scope now wait for a yes each. The other standing approvals are not touched: hopsesh on Bluesky goes on | Job | Standing approval `paused`, with the trip and the placement that caused it | *standing.paused* | `StandingApprovals`, `StandingApprovalDetail` |
| 13 | The notifier | A `stop` notice to the owner of the account, Dana: in the app, push and email at once. It says what stopped, what still runs, and the one thing to do. Nudges follow until someone acts (§26) | Job | Rows of `notification_deliveries` | *notice.sent*, *notice.nudged*, *notice.escalated* | `EmailStop`, `PhoneNotifications`, `Main`: "First stop" |
| 14a | Whoever may act on it | Answers "Leave it until Thu 14 Jan", as Dana did in her weekly review on Mon 11 Jan at 08:21. It stays paused, nothing nudges until that date, and every screen that shows it says who left it and until when | `notification.snooze` (W, none) | Notice `snoozed`. The standing approval stays `paused` | *notice.snoozed* | `WeeklyReview`, `StandingApprovals` |
| 14b | A person who may approve | Reads what happened and resumes it. May first make it stricter. Or ends it. A resume is refused while the cause of the trip still holds: the mailbox is still paused, the budget is still spent, the changed rule was not read, the account still has its warning. After a resume the requests that waited inside its scope are checked again by the release step | `standing.tighten` (W, none), `standing.resume` (D, confirm, never an agent), `standing.end` (W, none) | Standing approval `active`, or `ended`. Notice `acted` | *standing.resumed*, or *standing.ended*. *notice.acted* | `StandingApprovalDetail` |
| | | **Its end** | | | | |
| 15 | The sweep, the notifier | Three days before `ends_at` the person is told, as `needs_you`, with Renew | Job | | *standing.ending_soon*, *notice.sent* | `WeeklyReview`: the ones that end soon. `EmailNeedsYou` |
| 16a | A person who may approve | Renews it before it ends: the same scope, a new end date, 90 days ahead at most | `standing.renew` (D, confirm, never an agent) | Standing approval `active`, with the new date | *standing.renewed* | `WeeklyReview`, `StandingApprovalDetail` |
| 16b | The sweep | Nobody renewed it: at `ends_at` it ends. It is never renewed by default. Its rows that have not left are cancelled. An ended one is not reopened: the scope is proposed again as a new standing approval, with new examples (step 1) | Job | Standing approval `ended` | *standing.ended* | `StandingApprovals`, under Ended |

**The eight trips.** Each pauses the standing approval and tells a person. Only a person
resumes it. No agent can, and it is never resumed by default.

| Trip | When | Where it starts in this chapter |
|---|---|---|
| `removed` | A post it released was removed by the place or its moderators | §7, "The placement is removed". Step 11 above |
| `account_warning` | The account got a warning, a restriction, or a new challenge at sign-in | §10, §19 |
| `complaint` | The Sorter marks a reply to something it released as a complaint or as hostile | §9 |
| `mail_health` | The mailbox it sends from paused itself | §9 |
| `sent_back` | Three items in a row failed a check or were refused by the second reader | §7 |
| `fact_changed` | A fact its drafts rest on was withdrawn or changed | §7, "What it answers changed" |
| `rule_changed` | The rulebook entry of its place was tightened. It waits until a person has read the change | §21 |
| `budget` | Its budget is spent | Step 8d above |

**Where a person decides.**

- Whether to give it, for which scope, with which caps, budget and end date (3). No agent
  gives one, no setting does, and nothing is given by default.
- Each item that became an ordinary request (8a, 8b, 8d), as in §8.
- After a trip: to resume, to make it stricter, to end it, or to leave it until a date
  (14). At its end: to renew it or let it end (16).
- At any time: to pause or end it. Any member may, and so may an agent, because both only
  make it stricter. And to approve item by item instead: an organization that gives no
  standing approval works exactly as in §8.
- Nothing at steps 4 to 10. That is the point of it.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The second reader cannot be reached | Nothing is released without its answer: an item never leaves on one provider's word. The item waits, and the second reader is tried again every 5 minutes for an hour, like a check that cannot run (§7). Then a task is queued in the group Unblock. It is not a trip, and a person's yes for the item still releases it | `Main`, under "Would move faster with you": "the second reader did not answer" |
| A proposal asks for more than a person could give | `standing.propose` is refused: a kind that is not on the list, a scope that names what is never under one, a cap above the place's pacing or the mailbox's cap, an end more than 90 days away, or the kind `browser_post` where "Posts as you" is off. The same scope proposed twice returns the one that exists ([21-state-machines.md](21-state-machines.md) §8.1) | The reason, to the caller |
| An example draft no longer passes its checks when the person gives it | `standing.give` is refused, and so it is when the fingerprint is not the one the page showed. The supervisor makes new examples | `StandingApprovalDetail`: "the examples changed. Read them again" |
| The budget of the standing approval is spent | The trip `budget`: it pauses itself and a person is told. What it would have released waits for a yes each | `StandingApprovals`: "paused: budget spent" |
| Three items in a row fail a check, or are refused by the second reader | The trip `sent_back`. One item that fails is only that item: the standing approval goes on for the next | `StandingApprovals`: paused, with the three items |
| A fact its drafts rest on is withdrawn or changed | The trip `fact_changed`. Its waiting drafts become `stale` (§7) | `StandingApprovals`: paused, with the fact |
| It is paused, or ends, while an item it released has not left yet | A pause or an end stops what has not left: those rows of the kind `standing` are `cancelled`, and nothing of them is sent. The items wait for a yes each, as ordinary requests. What already left stays: its placements, its sends and its rows are history | `StandingApprovals`. `Approvals` under Waiting |
| The payload differs at sending | As for any release: the approval is `void`, nothing is sent, a security event is written and the owner is paged (§8) | `Approvals` under Expired, in red: "nothing was sent" |
| A newer standing approval is given for the same scope | The older one is `ended` | `StandingApprovals`, under Ended |
| The scope must become wider | A changed scope is a new standing approval, with a new fingerprint: proposed again and given again by a person. Only stricter changes are made in place, with `standing.tighten`: lower caps, an earlier end, a hold | `StandingApprovalDetail` |
| The item is the first from a newly connected account | It always needs a yes for the item. The standing approval carries the items after it | `Approvals`: "first use of this account" |
| An admin pauses all outbound work | Standing releases stop too (§22). Nothing is dropped | `Control`, and "held: paused" on the tasks |
| Nobody comes after a trip | It stays paused. The `stop` notice nudges after 1 hour and after 4 hours, when it also goes to the backup person, then once a day, and after 24 hours to every owner. Everything outside its scope goes on | `Main`: "First stop". `EmailStop` |
| The person wants to see everything it let out | `standing.release_list` (R, none) lists each item with its approval row, its checks and the second reader's answer | `StandingApprovalDetail`, `WeeklyReview` |

**Through a coding agent.** A coding agent reads standing approvals and what left under
them (`standing.list`, `standing.get`, `standing.preview`, `standing.release_list`), may
propose one, and may make one stricter or stop it (`standing.propose`, `standing.tighten`,
`standing.pause`, `standing.end`). It can never give, decline, renew or resume one: each
answers `refused` with the reason `never`, at every level, and the agent gives the person
the link to `StandingApprovalDetail`. When it asks for a release, `superseo_release_request`
answers `released`, with `released_under`, if the item is inside an active standing approval
and its text is the platform's or a member's. Otherwise it answers `pending_approval`, as
before. Text that the coding agent supplied is never under a standing approval: it was not
written under the platform's own brief, and a compromised agent must not be able to push
text out. So `superseo_draft_save` followed by `superseo_release_request` always answers
`pending_approval`.

**How to test it.**

- An item inside an active standing approval, with 8 of 8 and the second reader's agreement, is placed against the fake network with no person. It has one approval row, of the kind `standing`, with no decider, and *standing.released* is written once.
- Each of the six conditions, failed in turn, gives its own result: a request that says why for 1, 2, 3 and 6, a release that leaves tomorrow for a full cap, the trip `budget` for a spent budget, a request of the kind `breakpoint`, an ordinary request under a pause.
- A standing approval paused while a released item waits out its hold: the item's row is `cancelled` and nothing is sent.
- With the second reader's provider down for two hours, nothing leaves under any standing approval, no standing approval is paused by it, and a person's approval of one item still sends it.
- With the two providers' fakes swapped, the second reader never runs on the provider that wrote the text.
- A placement removed at the fake network pauses the standing approval that released it, and only that one. The next item of its scope answers `pending_approval`.
- Each of the eight trips, raised in turn, pauses the standing approval and sends a `stop` notice.
- `standing.resume` from an agent login, an API token and the sweep is refused or never happens. After a person's resume the next item answers `released`.
- A standing approval passes its end date: it is `ended`, it was announced 3 days before, and nothing renewed it. `standing.renew` on an ended one is refused.
- `standing.resume` is refused while the cause of the trip still holds.
- A change of scope through `standing.tighten` that would widen it is refused.
- Text saved by a coding agent, inside the scope, answers `pending_approval`.

## 26. Reaching the person

**Status.** That the platform reaches the person operating it when it needs one is the
owner's requirement behind D59 to D62. The urgencies, channels and times are **Proposed**
([28-running-alone.md](28-running-alone.md) §8).

**What starts it.** An event is written for which `notification_rules` holds a row.
**What ends it.** Someone acted on the thing, and the notice says who. Or the thing ended
with no one: it expired, was decided by default, or its cause went away. Or the notice was
for information, and it is in the digest.

**The diagram.** "Reaching the person", board `FlowNotice`, 12 of 12. It draws three lanes,
one for each urgency, from the event to the channels, with a clock under each: at once, 1
hour, 4 hours, a day. The backup person joins the `stop` lane at 4 hours, and every owner at
24. "Leave it until" is a gate that holds the nudges, and the digest collects the other two
lanes. Its example is the stop of Sat 9 Jan 2027, when the standing approval for hopsesh on
Mastodon paused itself.

**The three urgencies.** The rule is in [28-running-alone.md](28-running-alone.md) §8.1.

| Urgency | When, in this chapter | Channels and timing |
|---|---|---|
| `stop` | Work has stopped, or will within 2 days (48 hours): a standing approval tripped (§25), a mailbox paused itself (§9), a hand-off waits (§10), a connection or a sign-in was lost (§20), all outbound work was paused (§22), a stream is less than 2 days from its date (*runway.low*) | In the app, push and email at once. Never held by quiet hours. A nudge after 1 hour and after 4 hours, then once a day, until someone acts |
| `needs_you` | A person's yes is asked: an approval request (§8), a standing approval proposed or ending in 3 days (§25), a question, a reply to answer (§9) | In the app at once. A push at once outside quiet hours. An email at once if it expires or is decided by default within 48 hours, otherwise in the digest. One nudge, 24 hours before it expires or is decided without the person |
| `fyi` | Something went out by itself, something was decided without the person, a result came in, a by-hand task is offered | In the app, and the digest. Never a push |

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Any workflow | Writes its event in the same transaction as the change. Here: the standing approval paused itself, with the trip `removed` | As that workflow | Event row | *standing.paused* | |
| 2 | The notifier, its send job | Finds the event's row in `notification_rules`: the urgency, the channels, the nudge times, and who is reached. The rows are the platform's defaults, and a person can read them. An event with no row makes no notice, except the five `unnamedNotices` events which use built-in in-memory defaults. One notice is made for the thing, however many people and channels it reaches: while a notice for the same event and record is open, no second one is made | Job. Read with `notification.rule_list` (R, none) | | | `Notifications` |
| 3 | The notifier | Finds the person the notice belongs to: the owner of the account or mailbox, the person who was asked, or otherwise whoever may approve by the approver rule (D45). For a mailbox that paused itself that is each person who may resume it: the member whose mailbox it is, and each organization owner ([05](05-apps.md) §6.2). Applies that person's own switches from `notification_prefs` | Job | | | |
| 4a | The notifier | `stop`: in the app, push and email at once. Quiet hours never hold it. The email says what stopped, what still runs, and the one thing to do | Job | Notice `sent`. A row of `notification_deliveries` for each channel | *notice.sent* | The bell, `Main`, `PhoneNotifications`, `EmailStop` |
| 4b | The notifier | `needs_you`: in the app at once. A push at once, or when the person's quiet hours end. An email at once if the thing expires or is decided by default within 48 hours, with what is needed and by when in its subject, and the exact text that would leave, or the scope of a standing approval, in its body. Otherwise a line in the digest | Job | The same | *notice.sent* | The bell, `Main`, `PhoneNotifications`, `EmailNeedsYou` |
| 4c | The notifier | `fyi`: in the app, and a line kept for the digest. Never a push | Job | The same | *notice.sent* | The bell |
| 5 | A person | Opens it. The one button of an email, and the link of a push, open the platform's own page for the thing, under the person's sign-in. Nothing is approved inside an email or by a link alone. From a phone notice an approval for one item may be given after the phone's own unlock, with the exact text shown first. A standing approval is given only on its own page | None: a page opens | The delivery row: opened | | `ApprovalDetail`, `StandingApprovalDetail`, `BrowserSession`, `Mailboxes`, `PhoneApproval` |
| 6a | A person | Acts on the thing: approves or sends back, gives or declines, resumes, takes the hand-off, reconnects, answers, or says that it should stay as it is ([05-apps.md](05-apps.md) §6.2). Opening a notice is recorded and is not acting. The nudges stop for everyone who was reached, a nudge that was planned and not yet sent is dropped, and the notice says who acted | The thing's own operation, such as `standing.resume` (D, confirm, never an agent) | Notice `acted`, with who | *notice.acted* | The page of the thing |
| 6b | Whoever may act on it | Answers "Leave it until …", with a date 28 days ahead at most, on a `stop` or a `needs_you` notice. The nudges stop until then. Nothing else changes: the thing stays as it is, its own timer goes on, so a request still expires and a decision is still taken by default at its time, and every screen that shows it says who left it and until when. On that date the nudges start again | `notification.snooze` (W, none) | Notice `snoozed` | *notice.snoozed* | `Notifications`, `WeeklyReview`, the page of the thing |
| 7a | The notifier, its nudge job | A `stop` that nobody acted on: a nudge after 1 hour and after 4 hours, then once a day | Job | Notice `nudged`. Delivery rows | *notice.nudged* | As 4a |
| 7b | The notifier, its nudge job | After 4 hours the `stop` also goes to the organization's backup person. After 24 hours it goes to every owner | Job | Notice `escalated`. Delivery rows | *notice.escalated* | As 4a |
| 7c | The notifier, its nudge job | A `needs_you` that nobody answered: one nudge, 24 hours before it expires or is decided without the person. Where the wait is 24 hours or less, the first notice is that nudge | Job | Notice `nudged`. Delivery rows | *notice.nudged* | As 4b |
| 7d | The notifier | The thing ended with nobody acting: it expired, it was decided by default, or its cause went away. The notice closes and says how it ended. Nothing more is nudged | Job | Notice `closed` | *notice.closed* | `Notifications`, under earlier notices |
| 8 | The notifier, its digest job | Once a day, at the time the person chose, one email: what needs them, what went out by itself, what was decided without them, and "Runs alone until …". Something that already went out as its own notice is only a line here. On the person's review day the digest is the weekly review's email, with one button: "Start the review, about 15 minutes" (§27) | Job. The time and the day are the person's own, set with `notification.schedule_set` (W, none) | A delivery row | *notice.sent* | `EmailDigest` |
| 9 | Admin | Names the organization's backup person | `settings.backup_person_set` (W, none) | The organization's settings | | `Settings` |
| 10 | Any person | Reads what was sent to whom, when, and whether it was acted on: their own notices, or everyone's for an admin | `notification.delivery_list` (R, none) | | | `Notifications` |

**The example, by the clock.** Times are UTC.

| When | What happened |
|---|---|
| Sat 9 Jan, 16:40 | The standing approval for hopsesh on Mastodon pauses itself (`removed`). In the app, push and email to Dana Reyes, the owner of the account |
| 17:40 | A nudge to Dana, after 1 hour |
| 20:40 | A nudge after 4 hours. It also goes to Omar Haddad, the backup person |
| Sun 10 Jan, 16:40 | The daily nudge. After 24 hours a stop goes to every owner: Dana is the only one |
| Mon 11 Jan, 08:21 | In her weekly review Dana answers "Leave it until Thu 14 Jan". It is still paused, and nothing nudges until Thursday |
| Thu 14 Jan | If nobody has resumed or ended it, the nudges start again |

**Where a person decides.**

- Whether to act, or to leave it until a date (6). A notice that nudged for ever would
  itself be babysitting.
- Their own switches: which channels carry which event, their quiet hours, the time of
  their digest and the day of their weekly review (`notification.pref_set`,
  `notification.schedule_set`). Nobody sets them for someone else.
- An admin: who the backup person is (9).
- Not the urgency of an event. The rows of `notification_rules` are the platform's.
- Nothing inside an email. An email informs and links. The page decides.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The person is in their quiet hours | A `stop` is sent all the same. A `needs_you` push is held and sent when the hours end, and the notice is in the app meanwhile. A notice held for something that expired in the meantime is dropped, not sent late | The bell. The push, later |
| The person turned channels off | Allowed for `needs_you` and `fyi`. The last remaining channel of a `stop` cannot be turned off: `notification.pref_set` is refused | `Notifications`: "a stop must be able to reach you" |
| No backup person is named | The 4-hour step reaches nobody new. The first person goes on being nudged, and every owner is reached at 24 hours | `Settings`: "name a backup person" |
| A channel fails: the mail service refuses, the phone has no push registration | The delivery row says so, the send is tried again, and the other channels carry the notice. A `stop` that reached nobody on any channel is itself an alarm to the platform's admin ([25-running-it.md](25-running-it.md) §9) | `Notifications`: "not delivered", on the row |
| The cause goes away with nobody acting: a retry passed, a connection came back | Step 7d: the notice is `closed`, says what happened, and nothing more is nudged | The bell: "resolved by itself" |
| The thing expires, or is decided by default, before anyone acts | Step 7d. What was decided is told in a new notice, as `fyi`, with Undo where it can be undone (*decision.defaulted*) | `WeeklyReview`: "Decided without you" |
| The date of "Leave it until" comes, or the person ends it sooner | The nudges start again, as from step 7a (*notice.nudged*) | The notice, again |
| Someone answers "Leave it until" on a notice for information, or on a thing they may not act on | `notification.snooze` is refused. An `fyi` has no nudges to hold | The reason |
| Two people act at once | The thing's own operation decides: the first act wins, and the second person sees who acted | "Dana Reyes resumed this at 08:21" |
| The link of an email is opened by someone who is not signed in | The sign-in page. The link carries no session and no approval | `SignIn` |
| The person it belongs to has left, or their role no longer allows the act | It goes to whoever may approve by the approver rule, and then follows steps 7a and 7b | |
| There is much to tell | Nothing is sent twice: a thing has one notice, and the digest holds lines. What one turn of a supervisor asks of one person at one urgency goes out as one push and one email that lists each item, and each item is still its own notice, acted on by itself ([05-apps.md](05-apps.md) §6.4). An `fyi` is never pushed, and what went out by itself is counted in the digest, not announced item by item | `EmailDigest` |

**Through a coding agent.** A coding agent gets no notices. It holds on `superseo_wait`,
which returns on the same events. A release that it asked for and that waits makes a
`needs_you` notice to the people who may approve, like any other request, and the agent
gives the person the same link. It may read the rules and what was sent
(`notification.rule_list`, `notification.delivery_list`). It may answer "Leave it until"
for its person with `notification.snooze`, where that person may act on the thing: the
notice then names the agent login and the person it works for. A change it makes to the
thing itself, such as ending a paused standing approval, closes the notice as acted on, in
the same way. It can never approve from a
notice: the lines behind every button of a notice are the ones of §8 and §25, and those
that give a yes are never an agent's. The phone takes part in notices and in approving one
item, and takes no part in showing an agent's work (D36).

**How to test it.**

- A `stop` event produces an in-app notice, a push and an email, with the person's quiet hours on. A `needs_you` push inside quiet hours is held until they end.
- On the fake clock a `stop` is nudged at 1 hour and at 4 hours, when the backup person gets it too, and then daily, and every owner has it after 24 hours. No nudge follows an act. None falls between "Leave it until" and its date, and they start again on that date.
- A hand-off's notice is nudged at 5 and at 20 minutes, by its own row of `notification_rules`.
- `notification.pref_set` that would turn off the last channel of a `stop` is refused.
- A request approved by one person stops the nudges to all, and the notice is `acted` and names who acted.
- A notice whose request expired is `closed`, with *notice.closed*, and no nudge follows.
- `notification.snooze` on an `fyi` notice is refused. A snoozed request still expires on its day.
- A request that expires within 48 hours is mailed at once. One with 6 days left is only in the digest. Each is nudged once, 24 hours before it expires.
- The email of a request holds the exact text that would leave and one link. Opening the link with no session gives the sign-in page, and no request in the email's path changes an approval.
- Something first told in the digest is not pushed or mailed again, and an `fyi` never produces a push.
- A `stop` whose every channel fails raises the platform's alarm.
- Every notice has one row of `notification_deliveries` for each channel it used.

## 27. A week with nobody there

Not a workflow: one week of the sample world, to show the workflows above running with
nobody at the screen. The organization is Codonic, the week is Mon 4 to Sun 10 Jan 2027, and
times are UTC. The person is a captain, not a crew member: they set the course once a week,
and a day with no person is a normal day
([28-running-alone.md](28-running-alone.md)).

**Monday 4 Jan: the course is set.** Dana Reyes approves wave one of the Nordic sequence at
06:48, as one item (§9, step 7a). She gives three standing approvals, each until Mon 1 Feb:
hopsesh on Bluesky, hopsesh on Mastodon, and replies to Pad's reviews of 4 and 5 stars on
Google Play (§25, step 3a). She signs both browser accounts in to the cloud, and puts the
authenticator secret of `dana@codonic.dev` in the vault (§10, step 1). Then she leaves.

| Day | What the platform does alone | Who is told, and what they do |
|---|---|---|
| Mon 4 Jan | Wave one's first emails leave under Dana's one release, at most 12 new people a day, inside the mailbox's cap (§9, step 8). The first replies to store reviews go out under their standing approval: 8 of 8, and the second reader agreed (§25, steps 4 to 10) | Lines for the digest (`fyi`). Nobody is asked anything |
| Tue 5 Jan | The weekly reading of the numbers that Search Console shows only on screen. The site asks `dana@codonic.dev` for an authenticator code. The broker computes it from the vault and types it. No agent and no screen sees it (§10, step 4a). A reply for hopsesh goes out on Bluesky | Nobody |
| Wed 6 Jan | The Listener finds a thread on Reddit that fits Pad. The place is by hand, and "Posts as you" is off there, so a brief is prepared and offered as optional work (§19). One reply to a store review is stopped twice by the Fact sheet check and waits as a flagged draft. The next one goes out as usual | The brief and the flagged draft are lines in the digest. Nothing waits behind either |
| Thu 7 Jan | At 09:13 one email of wave one bounces. It is counted, the mailbox is under its pause levels, and sending goes on. A first post for Pad leaves on X under a standing approval that Omar Haddad, an admin, gives that day: posts from `@codonic`, at most 3 a week, until Thu 4 Feb | Omar reads the proposal and gives it (§25, step 3a). It is the one yes a person gives between two Mondays |
| Fri 8 Jan | At 10:12 `omar@reach.codonic.dev` pauses itself after 2 hard bounces in a day, and its sequence "Trade press, first note" pauses with it (§9). A directory mails a sign-in code: the fixed rule reads it from the connected mailbox, the broker types it, and the access log has the row (§10, step 4a). Wednesday's brief was not taken. The thread is stale after 48 hours, the task ends `not_posted`, and the supervisor plans around it (§7). The Planner proposes two items for Pad | A `stop` at 10:12: Omar, whose mailbox it is, and Dana, an organization owner, are told at once, because either may resume it ([05](05-apps.md) §6.2). Omar opens it at 10:31 and chooses "Keep it paused". Saying that a thing should stay as it is counts as acting, so nothing nudges after it |
| Sat 9 Jan | From 02:10 to 07:45 the Mac mini is off for an update, and three signed-in sessions run in the cloud (§10, D58). The two plan items for Pad, unanswered for 24 hours, are accepted by default (§5, step 2b). hopsesh's weekly note goes out on Mastodon. The instance's moderators remove it as advertising, and at 16:40 the standing approval pauses itself (§25, steps 11 and 12). On X, promotion reaches 46% of the account's last posts, over the cap of 40%: the Pacing check holds promotional posts, and plain posts still go. A standing approval never overrides a check | A `stop` at 16:40 to Dana: in the app, push and email. A nudge at 17:40. A nudge at 20:40, which also goes to Omar, the backup person (§26). Nobody acts. Bluesky, the review replies, X and wave one go on |
| Sun 10 Jan | A revision of the hopsesh launch campaign, unanswered for 24 hours, is accepted by default and applied (§17, step 5e). One lesson that does not rest on text from outside is applied by default (§13, step 3b) | The daily nudge for the Mastodon stop, at 16:40 |

By Sunday night 16 items had gone out by themselves: 3 on Bluesky, 3 on Mastodon, 8 replies
to store reviews and 2 posts on X. Wave one's emails went all week under Monday's release.
They are not counted among the 16, which are only what left under a standing approval. Four
decisions were taken without a person. Two things stopped, and each reached a person within
the minute. One of them was dealt with in 19 minutes, and the other waited for Monday and
stopped nothing else.

**Monday 11 Jan, 08:16 to 08:30: the one sitting.** Monday is Dana's review day, so her
digest is the weekly review's email, with one button: "Start the review, about 15 minutes".
She opens `WeeklyReview`, which reads `weekly.get` (R, none), and goes down it in its order:

1. What went out by itself: all 16, each listed. She opens three for a closer look.
2. How it did.
3. "Decided without you": the two plan items, the revision and the lesson, each with Undo
   (`decision.undo`, W, none). She undoes none.
4. Standing approvals. None ends within 3 days, and none is proposed. The one on Mastodon is
   paused: at 08:21 she answers "Leave it until Thu 14 Jan" (`notification.snooze`, W,
   none), so it stays paused and nothing nudges until Thursday.
5. Open questions.
6. Optional things only she can do: the Show HN of Thu 14 Jan, which is her own, by hand,
   with its brief. It blocks nothing.
7. She closes the review with `weekly.close` (W, none) at 08:30, after 14 minutes. The last
   line reads "Runs alone until Mon 1 Feb", when three standing approvals end, and "First
   stop: MrFix's email outreach, Thu 14 Jan", when wave one's last emails go.

**What moves the first stop.** That evening at 22:14 the MrFix supervisor asks for the
release of wave two, and with it proposes a standing approval: first emails to new Nordic
studios found by the same audience rule, at most 12 new people a day, from
`dana@reach.codonic.dev`, until Mon 8 Feb, with a budget of $12 (§25, step 1). Dana can
approve only wave two, or give the standing approval. Either moves the first stop past
Thursday.

**What the next stop looks like.** On Tue 12 Jan at 09:40 Play Console asks `play@codonic.dev`
for a code, and sends it by SMS to Dana's phone. Only she can read it, so this one is a hand-off
(§10, step 9): a `stop` to her at once, by push and email, with its own nudges at 5 and at 20
minutes. If she does not take it by 10:40 it lapses, the session closes, and the task is tried
again at the next daily queue turn, at most 3 times. After the fourth lapse (once all 3 retries are used, when `handoff_tries` is 3) it waits for her and
nudges like any other stop. The reading of Play Console's screen-only numbers waits. Nothing
else does.

## 28. All the workflows

| § | Workflow | Who starts it | Screens | Main operations | Diagram |
|---|---|---|---|---|---|
| 5 | The loop | A member, once. Then the calendar | `Main`, `ProductPlan`, `Insights`, `Revision` | `product.register`, `plan.item_accept`, `campaign.confirm`, `task.create`, `revision.accept` | `FlowLoop` |
| 6 | Onboarding a product | A member, or their coding agent | `Onboard1Register` to `Onboard5Connect` | `product.register`, `product.learn`, `product.profile_confirm`, `plan.item_accept`, `connection.connect` | `FlowOnboarding` |
| 7 | From a draft to a live placement | A supervisor, the Listener's find, or a member | `Main`, `Draft`, `Brief`, `ApprovalDetail`, `Placements` | `draft.save`, `approval.request`, `approval.give`, `placement.record`, `source.pull_request_open` | `FlowDraftToPlacement` |
| 8 | How a release happens | Any caller | `Approvals`, `ApprovalDetail`, `PhoneApproval`, `StandingApprovalDetail`, `EmailNeedsYou` | `approval.request`, `approval.give`, `approval.send_back`, `approval.cancel`, `standing.give` | `FlowRelease` |
| 9 | Email outreach | A supervisor, in an active campaign | `Leads`, `SequenceDetail`, `Inbox`, `Mailboxes` | `lead.find`, `outreach.sequence_start`, `thread.kind_set`, `thread.reply_send`, `lead.outcome_record` | `FlowOutreach` |
| 10 | A browser session and its hand-off | A supervisor or a job | `BrowserSession`, `Accounts`, `PhoneHandoff`, `EmailStop` | `browser.session_open`, `browser.act`, `account.code_source_set`, `browser.handoff_open`, `browser.handoff_take`, `browser.handoff_return` | `FlowBrowser` |
| 11 | A coding agent signs in and works | A person | `OAuthApprove`, `AgentLogins`, `AgentShowing`, `Operations` | `mcp.login_approve`, `mcp.whoami`, `mcp.operation_list`, `gui.intent_send`, `mcp.login_end` | `FlowAgentSignIn` |
| 12 | Sampling AI answers | A supervisor, then the calendar | `ProductAIAnswers`, `AnswerPrompt`, `AnswerSources` | `sample.prompt_add`, `sample.set_release`, `sample.schedule_set`, `sample.share`, `sample.run` | `FlowSampling` |
| 13 | How the platform learns | A reading, the research, or an admin of the platform | `Lessons`, `Instructions`, `AdminKnowledge`, `AdminEvaluations` | `lesson.propose`, `lesson.accept`, `knowledge.propose`, `evaluation.run`, `review.approve` | `FlowLearning` |
| 14 | The architecture | Any request | Any | Any | `FlowArchitecture` |
| 15 | A store listing experiment | A supervisor, from a plan item | `ProductStores`, `ApprovalDetail` | `store.experiment_save`, `store.experiment_start`, `store.experiment_record`, `store.experiment_stop` | None |
| 16 | An open-source release and its launch day | A supervisor, in a launch campaign | `ProductOpenSource`, `Brief`, `Calendar` | `source.release_draft_save`, `source.install_save`, `source.pull_request_open`, `task.gate_check`, `placement.record` | None |
| 17 | A revision | The calendar, every 28 days | `Insights`, `Revision`, `WeeklyReview` | `insight.save`, `revision.propose`, `revision.accept`, `revision.reject`, `decision.undo` | None |
| 18 | A dispute over a plan item | A member | `ProductPlan`, `Chats` | `plan.item_dispute`, `chat.send`, `plan.item_revise`, `plan.item_withdraw` | None |
| 19 | Listening and opportunities | A member sets it. Then a job | `Opportunities`, `ProductCommunities`, `VenueDetail` | `venue.listen_set`, `venue.autopost_set`, `venue.opportunity_queue`, `venue.opportunity_dismiss` | None |
| 20 | Connecting a provider, and when it breaks | An admin of the organization | `Connections`, `Onboard5Connect` | `connection.connect`, `connection.check`, `connection.reconnect`, `connection.disconnect` | None |
| 21 | A venue's rule changes | A job, a member's report, or a removal | `VenueDetail`, `Rulebook`, `AdminRulebook`, `Draft` | `venue.report`, `venue.verify`, `venue.change_approve`, `venue.override_set` | None |
| 22 | Pausing and stopping | An admin, or the owner of the platform | `Control`, `AdminOperations`, `StandingApprovals` | `product.pause`, `org.outbound_pause`, `org.agents_pause`, `standing.pause`, `kill.outbound`, `kill.browser` | None |
| 23 | Support views a customer's workspace | The owner of the platform | `AdminSupport`, `AccessLog` | `support.view_as_start`, `support.view_as_write_enable`, `support.view_as_end` | None |
| 24 | An organization exports or deletes its data | An admin, or the owner | `Data`, `Settings`, `ApprovalDetail` | `org.export_start`, `file.get`, `org.data_delete`, `org.delete` | None |
| 25 | One item when nobody is there, and how a standing approval stops itself | A person gives a standing approval, once. Then each task inside its scope | `StandingApprovals`, `StandingApprovalDetail`, `Draft`, `Placements`, `Main`, `WeeklyReview`, `EmailStop` | `standing.propose`, `standing.give`, `approval.request`, `standing.pause`, `standing.resume`, `standing.renew`, `standing.release_list` | `FlowRunsAlone` |
| 26 | Reaching the person | An event that has a row in `notification_rules` | `Notifications`, `PhoneNotifications`, `Main`, `EmailStop`, `EmailNeedsYou`, `EmailDigest` | `notification.rule_list`, `notification.delivery_list`, `notification.snooze`, `notification.pref_set`, `notification.schedule_set`, `settings.backup_person_set` | `FlowNotice` |

Twenty-two workflows, twelve of them drawn. §27, a week with nobody there, is not a workflow
and is not in the list: it walks the sample week through §5 to §26. Its screen is
`WeeklyReview`, and its operations are `weekly.get`, `weekly.close`, `decision.list` and
`decision.undo`.

# Part 3: disagreements found, and how each was settled

## 29. Where the chapters and the drawings differed  (settled)

Found while tracing the steps. Every row is settled, and the last column says
how. Rows 17 to 23 came with chapter 28. The first
three columns are kept as they were first written, so they describe the chapters as they
stood then. Where the last column says "Design changed", the owning chapter was changed and
every chapter that repeated the other version with it, and what was added is **Proposed**.
Where it says "the board changes" or "Mockup changes", the design stands and the drawing is
brought to it. The steps above follow the settled version.

| # | Where | What differed | Followed, and why, as first written | Settled |
|---|---|---|---|---|
| 1 | [04](04-connections-and-browser.md) §4 and [13](13-engine-communities.md) §5.4, against [08](08-playbooks.md) §3, [09](09-engine-search.md) §5.3 and the mockups' sample world. Board `FlowDraftToPlacement` | Three routes (API, Browser, By hand) or four, with Pull request. The board draws three | Four. Chapter 9 designs the pull request as a route, and chapter 21 §9 treats it as a placement | Design changed. There are four routes: API, Browser, By hand and Pull request. Pull request is the route for a change to a repository or a site, and a community place has the first three ([04](04-connections-and-browser.md) §4, [13](13-engine-communities.md) §5.4). The board changes |
| 2 | [03](03-agents.md) §6, against [23](23-guardrail-catalog.md) §14 and [13](13-engine-communities.md) §5.4. Boards `FlowDraftToPlacement` and `FlowBrowser` | A browser write outside a signed-in scope: "no approval" in chapter 3, "goes ahead with confirm" on one board, "the person approves" for API or Browser on the other | Chapters 23 and 13: the text is approved once by a person, then each submission is `browser.act` with `confirm`. It is the only reading under which nothing unread goes out | Design changed. The text is approved once by a person, and each submission is then `browser.act` with `confirm`. Chapters 23 and 13 stand, and [03](03-agents.md) §6 now says the same, with 04 §7 and 24 §10. The boards change |
| 3 | [22](22-agent-specs.md) §3, against [21](21-state-machines.md) and the engine chapters 10 to 14 | Only a supervisor writes, and chapter 22 gives it a fixed list of writes. Chapter 21 names the supervisor as the caller of `product.learn`, `plan.item_withdraw`, `task.cancel`, `lead.find`, `lead.qualify`, `lead.close`, `lead.snooze`, `outreach.sequence_start`, `thread.reply_send`, `browser.session_open`, `browser.handoff_open` and `venue.opportunity_queue`. The engine chapters also have the platform call `fact.never_say_propose`, `link.mint`, `asset.save`, `outreach.sequence_enroll`, `thread.reply_draft`, `sample.prompt_add`, `sample.set_release`, `store.experiment_save`, `store.experiment_start`, `source.audit_start`, `source.install_save` and `source.release_draft_save`. The list in chapter 22 holds none of these 24 | Chapter 21 and the engine chapters, because the steps must move records by their transitions. The list in chapter 22 needs these lines, or each needs another caller. Until then a build from chapter 22 alone could not run §6, §7, §9, §12, §15 or §16 | Design changed. [22](22-agent-specs.md) §3 now holds every operation that chapter 21 and the engine chapters have the supervisor call, grouped by engine, with `outreach.note_send` as a request for a person's release. [26](26-testing.md) §3, check 15, fails when chapter 21 names the supervisor as the caller of an operation that is not on the list |
| 4 | Board `FlowOutreach` and [14](14-engine-outreach.md) §3 and §10, against [21](21-state-machines.md) §10 and [20](20-operation-catalog.md) | "The person approves the list" is a step on the board, and a stage rule, a history entry and a task's proof in chapter 14. Chapter 21 has no such transition, and the catalog has no operation for it | Chapter 21. Step 3 of §9 is a review task closed with `task.complete`, and the one release of the sequence is where the names are approved. See §30 | Design changed. It is a review and not an approval: a review task that [14](14-engine-outreach.md) §10 names, closed with `task.complete` after the person read who qualified and removed anyone. The names are approved where the sequence is released. Chapter 21 stands and says so in §10. Chapter 14's stage rule, history entry and proof now name the task. The board changes |
| 5 | [14](14-engine-outreach.md) §17, against [23](23-guardrail-catalog.md) §16 and [25](25-running-it.md) §13 | With the budget spent, sorting replies falls back to header rules and the rest waits for a person. Or a reserve of 5% keeps the Sorter running | Chapter 23. An opt-out must not wait for a budget | Design changed. Chapter 23 stands: a reserve of 5% keeps the Sorter running, and an opt-out never waits for a budget, because it is applied by rule. [14](14-engine-outreach.md) §17 now says so |
| 6 | [25](25-running-it.md) §13, against [23](23-guardrail-catalog.md) §18 and [14](14-engine-outreach.md) §4.4. Board `FlowOutreach` | When a mailbox pauses itself: "over 2% of a day's sends" in the runbook. Two hard bounces in a day, three in 7 days, or over 2% of the last 7 days once 100 were sent, in the others. The board gives two of the levels | Chapters 23 and 14, which own the rule | Design changed. Chapters 23 and 14 stand. The runbook of [25](25-running-it.md) §13 now gives their levels. The board changes |
| 7 | [22](22-agent-specs.md) §3, against [15](15-measurement.md) §5, [07](07-blueprint.md) §3 and board `FlowLoop` | The Analyst starts "when a 28-day window closes". Chapter 15 makes a reading 7 days after the block closes, because sources revise recent days | Chapter 15, which owns the reading | Design changed. The Analyst reads a window 7 days after the block closes ([15](15-measurement.md) §5). [22](22-agent-specs.md) §3 and §13 and [07](07-blueprint.md) §3 now say so. The board changes |
| 8 | [21](21-state-machines.md) §19, against [15](15-measurement.md) §12.3 | A revision expires "at the next 28-day reading", or is "good for 28 days" | Chapter 21. The two differ by up to a week | Design changed. A revision expires at the next 28-day reading (chapter 21 §19). [15](15-measurement.md) §12.3 and §18 now say so |
| 9 | [09](09-engine-search.md) §5.3, against [21](21-state-machines.md) §9 | A pull request's placement is recorded "after the merge" in chapter 9. Chapter 21 records it when the pull request is opened, and makes it `live` at the merge | Chapter 21 | Design changed. The placement is recorded when the pull request is opened and is `live` at the merge (chapter 21 §9). [09](09-engine-search.md) §3 and §5.3 now say so |
| 10 | [08](08-playbooks.md) §7 and §10.3, against [12](12-engine-open-source.md) §5.5 | Release notes go out by a pull request that the person merges, or as a draft release on GitHub that the maintainer publishes | Chapter 12, which owns the engine. The catalog has `source.release_draft_save` | Design changed. Release notes go out as a draft release on GitHub that the maintainer publishes (chapter 12 §5.5). [08](08-playbooks.md) §7 and §10.3 now say so |
| 11 | [12](12-engine-open-source.md) §5.7, [08](08-playbooks.md) §10.3 and [13](13-engine-communities.md) §5.11 | The gates before a Show HN: three in chapter 12, five in chapter 8, six rows in chapter 13 | §16 takes the three release gates from chapter 12 and the account's gate from chapter 13, which owns the venue. One list is needed | Design changed. One list, kept in [13](13-engine-communities.md) §5.11: the three release gates of chapter 12 §5.7 and the account's gate. Chapters 08 and 12 point to it and repeat none. What chapter 13 also checks is listed there apart, and is not a gate |
| 12 | [08](08-playbooks.md) §10.3, against [13](13-engine-communities.md) §5.4 | Posts on Bluesky and Mastodon are Draft ok, or Assisted draft | Chapter 13, which owns the venues | Design changed, and changed again. First: Assisted draft, the tier of chapter 13, and [08](08-playbooks.md) §7 and §10.3 said so. Since chapter 28 (**Proposed**): on the organization's own channel, which is what an account named after the product posts on its own feed and the replies under those posts, the tier is Draft ok, so that a standing approval of the kind `post_api` or `reply_api` can cover it. In someone else's thread it stays Assisted draft ([13](13-engine-communities.md) §5.3 and §5.4). Chapter 08 §7 and §10.3 say so |
| 13 | [21](21-state-machines.md) §4, against [13](13-engine-communities.md) §5.8. Board `FlowDraftToPlacement` | The by-hand reminder comes 24 hours after the task enters the queue. Chapter 13 proposes sooner for a reply: half the reply window, when that is under 24 hours | Chapter 21, and the board says "after a day". A reply on a fast thread would be reminded too late | Design changed. The reminder comes 24 hours after the task enters the queue, or at half the reply window when that is under 24 hours (chapter 13 §5.8). [21](21-state-machines.md) §4 and §22 now say so. The board changes |
| 14 | The `Data` mockup, against [21](21-state-machines.md) | The webhook list shows event names that chapter 21 does not have: "approval.given", "handoff.waiting", "mailbox.paused" for a self-pause, "connection.unhealthy", "sample.finished". Chapter 21 has *approval.approved*, *handoff.opened*, *mailbox.paused_itself*, *connection.lost*, *round.closed* | Chapter 21 | Mockup changes. The event names are chapter 21's |
| 15 | Board `FlowOnboarding`, against [21](21-state-machines.md) §2 | The board puts Connect before the first queue. Chapter 21 makes the product `planned` at the first accepted item and lets tasks be made at once | Chapter 21. A task that needs a missing connection is `held` | Mockup changes. Chapter 21 stands: tasks may be made as soon as an item is accepted, and a task that needs a missing connection is `held` |
| 16 | [24](24-security.md) §12, against [05](05-apps.md) §3 | The "view as" banner: shown to the owner of the platform, with the customer told through the access log. Or "a banner that cannot be dismissed", with no word on who sees it | Chapter 24 | Design changed. Chapter 24 §12 stands: the banner is shown to the platform's person for the whole session and cannot be dismissed, and the customer is told through the access log. [05](05-apps.md) §3 now says so |
| 17 | [01](01-operations-and-mcp.md) §3, [03](03-agents.md) §6 and [23](23-guardrail-catalog.md), against [28](28-running-alone.md) §1 and §2. Boards `FlowLoop`, `FlowDraftToPlacement`, `FlowRelease`, `FlowOutreach` and `FlowBrowser` | A person approves each item that leaves, one by one, and nothing else lets an item out. Chapter 28 adds the standing approval: a person approves a scope once, and items inside it are released by code | Chapter 28. A queue of single approvals is a platform that needs a person every day | Design changed (**Decided**, D59). Nothing leaves in a person's name unless a person approved it: either that exact item, or a standing approval whose scope the item is inside. The release step checks six conditions by code, a second reader on the other provider must agree, and eight trips pause a standing approval by itself ([28](28-running-alone.md) §2 and §3, **Proposed** in their detail). §4, §5, §7, §8, §9 and §10 follow it, and §25 traces it. The boards change, and the board `FlowRunsAlone` is added |
| 18 | [04](04-connections-and-browser.md) §7 and [24](24-security.md), against [28](28-running-alone.md) §5. Board `FlowBrowser` | "The Operator never reads a sign-in code, from a screen, a mailbox or a message" made every code a hand-off (D48). Chapter 28 lets the broker enter an authenticator code and a code mailed to the connected mailbox | Chapter 28. A site that asks for a code now and then would stop the work each time | Design changed (**Decided**, D62, which replaces the last sentence of D48). The broker types the code. It comes from the authenticator secret in the vault, or from the connected mailbox by a fixed rule with no model. No agent and no screen sees a secret or a code. A code by SMS, a CAPTCHA, a device approval and a passkey prompt stay hand-offs. §10, §12 and §15 follow it. The board changes |
| 19 | [21](21-state-machines.md) §14, against [28](28-running-alone.md) §4 | A hand-off that lapses at 60 minutes returns its task to the queue to wait for a person. Chapter 28 has the task tried again first | Chapter 28. A site does not ask every time, and one missed hour must not end the work | Design changed (**Proposed**). A lapsed hand-off closes its session, and the task is tried again later, at most 3 times. Only then does it wait for a person, and its notice nudges like any `stop`. The hand-off keeps its own nudges at 5 and at 20 minutes, because its session lives 60 minutes. §10 says so |
| 20 | [21](21-state-machines.md) §3, §18, §19 and §20, against [28](28-running-alone.md) §4 | A plan item, a revision, a lesson and a prompt set waited for a person, and expired or stayed proposed when nobody came. Chapter 28 takes the decisions that can be undone after a wait | Chapter 28. A proposal that waits for ever stops everything behind it | Design changed (**Decided**, D61). When the organization's wait passes, 24 hours by default, the sweep takes the platform's own recommended option if it can be undone, marks the record and writes *decision.defaulted*, and a member may undo it. That covers a plan item inside the budget that needs no new connection, a revision that discards nothing, a lesson that does not rest on text from outside, and a later prompt-set version, or the renewal of a set that ends, inside the sampling budget. A proposed campaign and a proposed audience were added after (§30, row 9). Never by default: the first prompt set of a product, a version written by a person's coding agent, an approval for one item, a standing approval and its renewal, a lesson that rests on text from outside, a question about a fact, paid work above the budget, the resume of a mailbox, a discard, a deletion. §5, §6, §12, §13 and §17 follow it |
| 21 | [21](21-state-machines.md) §8 and §8 of this chapter as first written, against [28](28-running-alone.md) §8 | An approval request was reminded after 2 and after 5 days. Chapter 28 gives every notice one of three urgencies, each with its own channels and nudges | Chapter 28 | Design changed (**Proposed**). A request is a `needs_you` notice: in the app at once, a push outside quiet hours, an email at once when it expires within 48 hours and otherwise a line in each digest, and one nudge 24 hours before it expires. It still expires after 7 days, and is never decided by default. §8 says so, and §26 traces the notifier. The board `FlowNotice` is added |
| 22 | [13](13-engine-communities.md) §5.8 and §5.11, [21](21-state-machines.md) §4 and §30, row 5, against [28](28-running-alone.md) §3 | By-hand work was owed: a task in the queue was reminded as work to do, and a launch post that was never made held the later posts of that launch. Chapter 28 makes by-hand work optional | Chapter 28. A person who is away must not stop a launch | Design changed (**Proposed**, with D60 **Decided**). By-hand work is optional and blocks nothing. A by-hand task gets one reminder, as information, and ends `not_posted` when its moment passes. The later posts of a launch go out on their days whether or not the Show HN was made. On a by-hand site an admin may switch on "Let the platform post here as me" (`venue.autopost_set`), at half the rulebook's pace and never more than one post a day for each account and place. §7, §16 and §19 say so. Row 5 of §30 is replaced by this |
| 23 | [21](21-state-machines.md) §8.1, against [28](28-running-alone.md) §7 and §2.2 and [18a](18a-screens-product-work.md) §7.6 | Whether a standing approval can be proposed for an account that has not been used yet. Chapter 28 ends onboarding by offering starter standing approvals for the places the plan uses, and chapter 18a draws them. Chapter 21 refuses `standing.propose` for an account that was never used | Chapter 28. §6, steps 14 and 15, propose and give starters at onboarding. The first item from the account still needs a yes for the item, and the standing approval carries the items after it: the first use is kept out at the release, not at the proposal | Design changed (**Proposed**). A standing approval can be proposed and given for an account that was never used, which is what the starter standing approvals of onboarding are. The first item on a never-used account is never inside a standing approval, so that first item waits for a yes, and from the second on the standing approval applies ([28](28-running-alone.md) §2.2 and §2.3). Chapter [21](21-state-machines.md) §8.1 no longer refuses `standing.propose` for that reason. §6, steps 14 and 15, stand as they are |

## 30. What the steps needed and did not find  (settled)

Every row is settled. Rows 6 to 9 came with chapter 28. The first three columns are kept as they were first written. What a
row adds to the design is **Proposed**.

| # | Needed in | What was missing | What the step did instead, as first written | Settled |
|---|---|---|---|---|
| 1 | §9, step 3 | An operation by which a person approves a list of leads, as the board `FlowOutreach` and chapter 14 describe | The review task is closed with `task.complete`, and people are removed with `lead.close` and `lead.person_remove` | No operation. It is the review task of §29, row 4, closed with `task.complete`. The names are approved where the sequence is released |
| 2 | §15, §19, §21, §22 | Event names for a store experiment, an opportunity, a rulebook entry's cycle and a pause. Chapter 21 §25 lists their states only | The Event column is left empty for those steps | Design changed. [21](21-state-machines.md) §25.1 now names them, in its own form: for an experiment *experiment.saved*, *experiment.started* and *experiment.read*; for an opportunity *opportunity.found*, *opportunity.queued* and *opportunity.dismissed*; for a rulebook entry *venue.changed*, *venue.verified* and *venue.provisional*; for a pause *pause.started* and *pause.ended*, which say whether the organization's runs, its outbound work or a product is paused. The Event column of §15, §19, §21 and §22 is filled wherever one of these records changes |
| 3 | §12 | The state a prompt set returns to when its release request expires or is sent back | The steps say only that no round opens | Design changed. A prompt set whose release request expires or is sent back returns to `draft` ([21](21-state-machines.md) §18). §12 says so |
| 4 | §15, step 5b | An operation that records "started by hand" for an experiment on Google Play before the browser phase | `task.complete`, with `store.experiment_start` having opened the by-hand task | No new operation. `store.experiment_start` opens the by-hand task once its release is given. Closing that task with `task.complete` and its proof, the date it was started in the console, makes the experiment `running` ([21](21-state-machines.md) §4 and §25, [11](11-engine-stores.md) §5.3) |
| 5 | §16 | A state or event for a launch post that was never made, and what the later posts of the launch do then | The task ends as `not_posted`, as any by-hand task | Design changed, and changed again. First: the task ends `not_posted`, the later posts of that launch become `held`, with the reason, and the supervisor proposes a new date as a revision ([21](21-state-machines.md) §4, [13](13-engine-communities.md) §5.11, [12](12-engine-open-source.md) §5.7). Since chapter 28: the task still ends `not_posted`, and nothing is held behind it, because by-hand work is optional and never blocks (§29, row 22). §16 says so |
| 6 | §5, §7, §8 | A word for the answer of a `person` line whose item left with no request stored. The four answers had `ok` and `pending_approval`, and neither fits | The steps say "answered `released`" | Design changed (**Proposed**, [28](28-running-alone.md) §2.5). A fifth answer, `released`, with `released_under` naming the standing approval. It is the status of an answer and not a state: the approval row is born `approved`, of the kind `standing` ([21](21-state-machines.md) §8). §2 lists it |
| 7 | §25, steps 8 and 9 | The moment at which *standing.released* is written. Chapter 28 §2.6 glosses it "an item left under it". An item may leave later than it is released, after a hold or at the next free slot | The event is put where the record changes | Settled with chapter 21 §8.1: the release step writes *standing.released* in the same transaction as the item's approval row. The leaving itself writes *approval.used* and the work's own event, as for any release |
| 8 | §25, steps 3b, 3a and 16a. §17, step 7. §26, steps 6b and 7d. §10 | Event names for a declined, a tightened and a renewed standing approval, an undone default, a notice left until a date, a notice that closed with nobody acting, and a task tried again after a lapsed hand-off. Chapter 28 describes each change and names no event | The Event column would have been empty | Design changed (**Proposed**). [21](21-state-machines.md) §28 names them: *standing.declined*, *standing.tightened*, *standing.renewed*, *decision.undone*, *notice.snoozed*, *notice.closed* and *task.retried*. The steps use them |
| 9 | §5, step 3b | What happens to a proposed audience and a proposed campaign that nobody confirms. The table of [28](28-running-alone.md) §4 has rows for a plan item and a revision, and none for these two | The step leaves both with a person, as [21](21-state-machines.md) §5 does | Design changed (**Proposed**, under D61). The table of [28](28-running-alone.md) §4 has the row now: a proposed campaign, or a proposed audience, inside the budget and needing no new connection or account is accepted when the wait passes, and that can be undone until its first item has left. Confirming a campaign sends nothing, so D61 allows the default. [21](21-state-machines.md) §5 and §26 hold the transition and the undo, and §5, step 3b, follows them. A campaign or an audience outside the budget, or one that needs a new connection or account, still waits for a person |
