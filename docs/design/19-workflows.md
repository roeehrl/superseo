# 19 — Workflows

The end-to-end stories: what happens, in order, across people, agents, screens, operations
and records, for each thing the platform does. Ten of them are drawn on the "Workflows" page
of the mockups ([`mockups/`](../../mockups/README.md), group `flows`). This chapter writes
each one out as a numbered walk-through, and adds ten that have no drawing. A developer builds
and tests from the steps. A product owner reads them to approve what the platform does.

Everything is **Proposed** unless a line says **Decided** or **Assumed**. Numbers in brackets,
such as (D33), point to the owner's decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.
Operation names, effects and releases are those of
[20-operation-catalog.md](20-operation-catalog.md). Record states and events are those of
[21-state-machines.md](21-state-machines.md). Screens are called by their mockup names, such
as `ApprovalDetail`. Where two chapters or a drawing disagreed, the steps follow one of them
and Part 3 says which, why, and how it was settled.

Part 1 (§1 to §4) says how to read a workflow. Part 2 holds the workflows: §5 to §14 are the
ten that are drawn, §15 to §24 the ten that are not, and §25 lists all twenty. Part 3 (§26
and §27) lists the disagreements and the gaps found while tracing them, each with how it
was settled.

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
| Screen | The mockup screen where a person sees the step |

Effects are R for `READ`, W for `WRITE` and D for `DANGER`. Releases are `none`, `confirm` and
`person` ([01-operations-and-mcp.md](01-operations-and-mcp.md) §3, **Decided**, D33). In this
chapter a name in code type with a dot in it is always an operation of chapter 20. Event
names are set in italics so that the two can be told apart, and checked by script.

A call returns one of four answers, and the steps use these words: `ok`, `needs_confirm`
(a `confirm` line called without `confirm: true`, answered with what would happen and what it
would cost), `pending_approval` (a `person` line: a request was stored and nothing was sent)
and `refused` (with a reason such as `level`, `role`, `never`, `state`, `guardrail`, `limit`,
`budget`, `switch` or `expired`).

## 3. The actors

| Actor | Who it is | How it acts | How it is named in the audit row |
|---|---|---|---|
| A person, by role | Viewer, Member, Admin or Owner of an organization. In the sample world: Dana Reyes owns Codonic, Sam is a Viewer | Through the web app or the phone app, under their own session | "Dana Reyes" |
| A person's coding agent | Any MCP client the person signed in | Through the MCP server at `/mcp`, at the lower of the approved level and the person's role today | "Dana Reyes via MCP", with the client's name |
| The Orchestrator | One platform agent for each organization | A daily turn at 05:00, across products | In the same form as a supervisor |
| A Supervisor | One platform agent for each product. The only agent that changes the profile, the plan, campaigns and the queue | Turns behind a lock, by a rule table first and a model only when needed | "supervisor of Pad, run 8f2" |
| A subagent | Learner, Researcher, Auditor, Planner, Listener, Drafter, Reviewer, Outreach, Sorter, Analyst, Operator | Started by a supervisor for one run. Returns a typed result. The supervisor makes the write | Under its supervisor's run |
| A job | A collector, the sender, the reminder and expiry timers, the health checks, the answer reader | Platform code on the queue, with no model, except the reader's one small call | As a job, with the job's name |
| The broker and a runner | The browser broker in the cloud, and the runner program on a customer's own computer | Start and hold browser sessions | In the session's action log |
| An admin of the platform | Support, Scoped, Admin or Owner in the admin app | Through the admin app, or the admin MCP server | By name, in the platform's own audit log |
| An outside service | A venue, a store, a mail provider, an AI answer engine, a model provider | Answers a call, or refuses it | In the run's steps |

## 4. Three things every workflow obeys

| Rule | What it means in a steps table | Where it is designed |
|---|---|---|
| Routes are the only way in (**Decided**, D16, D31) | Every change a person, a coding agent or a platform agent makes is one operation of chapter 20. The page, the phone and the MCP server call the same route, and the same pipeline runs: identify the caller, set the database session, check the role, run the handler, filter by level, write the audit row, publish the event | [01-operations-and-mcp.md](01-operations-and-mcp.md) §1, [24-security.md](24-security.md) §2 |
| Agents stage, a person releases (**Decided**, D33, D34) | Anything sent in a person's name waits for a person, who approves the exact payload. `approval.give` is never an agent's, for any caller and at any level. A release is refused if the payload changed after approval. The two lighter cases, a pull request on the customer's own repository and a form with no sign-in, are in §7 | [01](01-operations-and-mcp.md) §3, [21-state-machines.md](21-state-machines.md) §8, [23-guardrail-catalog.md](23-guardrail-catalog.md) |
| Everything is recorded (**Decided**, D22) | Each step writes an audit row and an event. What a customer may see of an agent's work depends on the organization's level, and never on which door was used | [03-agents.md](03-agents.md), [24-security.md](24-security.md) §13 |

Two more hold everywhere and are not repeated in each table. A pause or a stop switch is
checked at the last step before an effect, so stopped work waits and is not dropped (§22).
And a record moves only along the transitions of chapter 21: a step that names a state names
the state the record is in after the step.

# Part 2: the workflows

## 5. The loop: from a product to its results and back

**What starts it.** A member registers a product. That happens once.
**What ends it.** Nothing ends the loop while the product is `planned`. One trip round ends
when the revisions of a 28-day reading are accepted, rejected or expired and the plan has
changed. The product leaves the loop when it is archived (§22).

**The diagram.** "The loop: from a product to its results and back", board `FlowLoop`, 01 of
10. It draws Register and seven stages, and puts a person on six of the seven. Measure has no
person on it. Each stage below is a whole workflow elsewhere in this chapter; this table is
the map.

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 0 | Member | Registers the product with its sources | `product.register` (W, none), `source.add` (W, none) | Product `registered` | *product.registered* | `Onboard1Register` |
| 1a | Supervisor, Learner | Understand: reads the sources and proposes a profile, facts and audiences. Detail in §6 | `product.learn` (W, none), `product.profile_save` (W, none), `fact.propose` (W, none) | Product `learning`, then `profile_proposed`. Facts `proposed` | *product.learning_started*, *product.profile_proposed* | `Onboard2Learning` |
| 1b | Member | Confirms the profile as one act, with every fact and never-say entry they kept in it. Later facts are confirmed one at a time | `product.profile_confirm` (D, confirm), `fact.confirm` (D, confirm) | Product `planning`. Facts `confirmed` | *product.profile_confirmed* | `Onboard3Profile`, `ProductProfile` |
| 2a | Supervisor, with Researcher, Auditor, Planner | Plan: proposes 5 to 15 items, each with a reason, a cost and a gate | `plan.item_propose` (W, none) | Items `proposed`. Product `plan_proposed` | *plan_item.proposed*, *product.plan_proposed* | `Onboard4Plan`, `ProductPlan` |
| 2b | Member | Accepts or disputes each item | `plan.item_accept` (W, none), `plan.item_dispute` (W, none) | Items `accepted` or `disputed`. Product `planned` at the first accepted item | *plan_item.accepted*, *plan_item.disputed*, *product.planned* | `ProductPlan` |
| 3a | Supervisor | Campaigns: turns accepted items into campaigns with an audience, venues and a pace | `campaign.save` (W, none) | Campaign `proposed` | *campaign.proposed* | `Campaign` |
| 3b | Member | Confirms the audience, then the campaign | `audience.confirm` (W, none), `campaign.confirm` (W, none) | Campaign `active` | *campaign.confirmed* | `Campaign` |
| 4a | Supervisor, each day at 06:00 in the organization's time | Daily queue: makes the day's tasks and has each one prepared. Detail in §7 | `task.create` (W, none), `run.start` (W, none) | Item `running`. Tasks `scheduled`, `preparing`, then `needs_person` or `held` | *task.created*, *task.preparing*, *task.needs_person* | `Main`, `Calendar` |
| 4b | Member | Works the queue in its three groups: approve, post by hand, unblock | `approval.give` (D, confirm, never an agent), `placement.record` (W, none), `task.skip` (W, none) | Tasks `sending` or `done`. Drafts `approved` or `sent` | *approval.approved*, *task.done* | `Main`, `PhoneToday` |
| 5 | Sender job, Listener, Sorter | Follow through: sends what was approved, checks that it is live, reads replies | Job. `placement.verify` (W, none), `thread.kind_set` (W, none) | Placement `recorded`, then `live`. Threads sorted | *placement.recorded*, *placement.live*, *thread.reply_sorted* | `Placements`, `Inbox` |
| 6 | Collectors | Measure: collect each number from its source, every day, with where it came from | Job | Metric rows, in 28-day windows | | `Numbers`, `ProductNumbers`, `NumberLineage` |
| 7a | Analyst, Supervisor | Revise: reads a closed window, writes insights, proposes changes. Detail in §17 | `insight.save` (W, none), `revision.propose` (W, none) | Insight `new`. Revision `proposed` | *insight.saved*, *revision.proposed* | `Insights`, `Revision` |
| 7b | Member | Accepts, rejects or discusses each revision | `revision.accept` (W, none), `revision.reject` (W, none), `revision.discuss` (W, none) | Revision `accepted` then `applied`, or `rejected` | *revision.accepted*, *revision.applied* | `Revision` |
| 8 | Supervisor | Back to Plan: applies the revision, and proposes new items where the reading asks for them | `campaign.save` (W, none), `task.create` (W, none), `task.cancel` (W, none), `plan.item_propose` (W, none) | Campaign changed. New items `proposed` | *campaign.revised*, *plan_item.proposed* | `ProductPlan` |

**Where a person decides.**

- The profile and each fact (1b). Nothing is said about the product that is not on the
  confirmed fact sheet.
- Each plan item (2b), each audience and campaign (3b).
- Each thing that goes out (4b): an approval, or the post itself by hand.
- Each revision (7b). An agent never changes a campaign from the numbers without one.
- Nothing in Measure. Numbers are collected, not decided.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The Learner cannot read the sources | Product returns to `registered`, with *product.learning_failed* | `Onboard2Learning`: what failed, and "Try again" |
| Nobody confirms the profile | A reminder at 2 days. After 5 days planning starts on the proposed profile, and facts stay `proposed`, so no draft may state them | `Onboard3Profile`, and a task in the group Unblock |
| A number is missing for a window | The collector records the gap with its cause. The Analyst does not fill it and gives no verdict on that number | `NumberLineage`: "not collected", with why |
| The day's budget is reached | Runs end as `stopped_budget`. Tasks become `held`. Reply sorting keeps running from its reserve | `Control`: the budget line. `Calendar`: "held: budget" |
| The person never works the queue | By-hand tasks get one reminder, then close as `not_posted`. Approvals expire after 7 days. The plan is not pushed harder | `Calendar`: "not posted", with why |
| A revision is not answered | It becomes `expired` at the next reading, and the campaign stays as it was | `Revision`, under earlier revisions |

**Through a coding agent.** The whole loop can be driven from a coding agent at Operate:
`superseo_product_register`, `superseo_overview`, `superseo_queue`, `superseo_draft_save`,
`superseo_release_request`, `superseo_placement_record`, and `superseo_read` or
`superseo_write` for every other line above. Three things it can never do: call a line
marked `agents: never`, such as connecting a provider or giving an approval; write the prose
of a Brief only task; and have its own version count as a person's on an Assisted draft
venue.

**How to test it.**

- A product registered against the fake providers reaches `planned` and has a first queue the next morning with no step skipped.
- No draft, placement or send exists for a product whose every plan item is `proposed`.
- A window with one collector switched off yields insights that do not mention that collector's numbers.
- An accepted revision changes the campaign and writes *revision.applied*; a rejected one changes nothing.
- Every step of one trip round has an audit row and an event, in order.

## 6. Onboarding a product

**What starts it.** A signed-in member opens `Onboard1Register`, or a coding agent calls
`superseo_product_register`.
**What ends it.** The product is `planned`, at least one campaign is `active`, and the first
tasks are on `Main`.

**The diagram.** "Registering a product", board `FlowOnboarding`, 02 of 10. Its five steps are
the five onboarding screens: Register, Learn, Confirm, Plan, Connect.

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
| 8 | Supervisor | Proposes the first plan: 5 to 15 items, each with its reason, cost, gate and what it needs | `plan.item_propose` (W, none) | Items `proposed`. Product `plan_proposed` | *plan_item.proposed*, *product.plan_proposed* | `Onboard4Plan` |
| 9a | Member | Accepts an item | `plan.item_accept` (W, none) | Item `accepted`. Product `planned` at the first one | *plan_item.accepted*, *product.planned* | `Onboard4Plan` |
| 9b | Member | Disputes an item, with a reason. A chat opens on it and the Planner answers (§18) | `plan.item_dispute` (W, none), `chat.thread_open` (W, none) | Item `disputed` | *plan_item.disputed* | `Onboard4Plan`, `Chats` |
| 10 | Supervisor | Proposes a campaign for each accepted item, and lists what each needs: a connection, an account, a mailbox | `campaign.save` (W, none) | Campaign `proposed` | *campaign.proposed* | `Onboard5Connect` |
| 11 | Admin, in person | Connects each provider through the provider's own consent page | `connection.connect` (W, none, never an agent) | Connection `connecting`, then `healthy` | *connection.started*, *connection.healthy* | `Onboard5Connect`, `Connections` |
| 12 | Member, Admin | Adds the accounts that will post, as handles with no credential. For signed-in browser work an admin fills the vault and enrols a runner, and a member signs each account in on the runner, in the cloud, or both (D58) | `account.add` (W, none), `browser.vault_set` (W, none, never an agent), `runner.enroll_start` (W, none, never an agent) | Account row. Vault entry. Runner | | `Accounts` |
| 13 | Member | Confirms each audience, then each campaign | `audience.confirm` (W, none), `campaign.confirm` (W, none) | Campaign `active` | *campaign.confirmed* | `Campaign` |
| 14 | Supervisor | Builds the first queue. A task that needs a missing connection waits | `task.create` (W, none), `task.update` (W, none) | Item `running`. Tasks `scheduled`, or `held` with the reason | *task.created*, *plan_item.started*, *task.held* | `Main`, `Calendar` |

A member who does not want to wait for 06:00 calls `queue.refresh` (W, none), which prepares
what is due now.

**Where a person decides.**

- Which sources the platform may read (1).
- What is on the fact sheet and the never-say list: what they keep, what they remove, and
  the one confirmation of the whole (5, 6).
- Each plan item (9), and each audience and campaign (13).
- Each connection (11). No agent can connect for them (**Decided**, D34).

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| A source cannot be read | The Learner goes on with the rest. If nothing could be read, the product returns to `registered` with *product.learning_failed* | `Onboard2Learning`: which source failed and why, with "Try again" |
| The learning run reaches its budget ($1.50 or 30 minutes) | The run ends as `stopped_budget` and the product returns to `registered` | The same, with the budget named |
| The person never answers the questions | A reminder after 2 days. After 5 days the product moves to `planning` with *product.planning_started*. Items that rest on an unanswered question are marked, and campaigns that depend on one are held | `Onboard3Profile` stays open. `ProductPlan` marks the items |
| The profile is never confirmed, or a fact is proposed later | Nothing is confirmed by itself. The fact stays `proposed`, and check 2 fails any draft that states it, until a person confirms it with `fact.confirm` (D, confirm) | `Draft`: the sentence, flagged, with "confirm this fact" |
| Every item is disputed | The product stays `plan_proposed`. No task is made | `Onboard4Plan`, with the open chats |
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
with the reason `never` and the screen where the person does it. The five-step ladder is a
page matter. An agent sees only the product's state.

**How to test it.**

- From sign-in to a plan with reasons on `ProductProfile` and `ProductPlan`, against the fake providers, with no manual step except the ones a person owns.
- A profile left unconfirmed for 5 days moves the product to `planning`, and no draft states an unconfirmed fact.
- `connection.connect` called with an agent login answers `refused` with `never`, at every level.
- A task that needs a missing connection is `held` with that reason and becomes `scheduled` when the connection is `healthy`.
- A product registered by a coding agent appears in the person's open page without a reload.

## 7. From a draft to a live placement

**What starts it.** A task exists: from a plan item, from a conversation the Listener found,
or added by a member.
**What ends it.** The placement is `live` and its numbers are being collected. Or the task
ends as `skipped`, `not_posted` or `cancelled`.

**The diagram.** "From a task to a live placement", board `FlowDraftToPlacement`, 03 of 10.
It draws three routes. There are four, because a pull request is a placement too (§26,
row 1).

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
| API | The sender calls the venue's API as the connected account | `approval.request` (D, person) | LinkedIn, Bluesky, Mastodon, YouTube, GitHub, posts on X |
| Browser | The Operator submits in a browser session (§10) | The text is approved once with `approval.request`. Then each submission is `browser.act`: `person` inside a signed-in scope, `confirm` outside one (**Decided**, D26) | Directories, forms with no sign-in |
| By hand | The person posts. The platform gives the brief or the draft, and the tagged link | No approval exists. The person reports with `placement.record` (W, none) | Reddit, Hacker News, replies on X |
| Pull request | The platform opens a pull request on the customer's own repository | `source.pull_request_open` (D, confirm). The merge is the release, and it is the customer's (**Decided**, [03-agents.md](03-agents.md) §6) | Not drawn |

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
| 8 | Reviewer: a second reading by the other model provider, with a clean context | Reviewer | A problem of style, or of the place's prose rules |

Accepting a flag is `draft.check_override` (D, confirm): one flag, one reason, one person,
for one version. No platform agent holds that line
([23-guardrail-catalog.md](23-guardrail-catalog.md) §11).

**Steps.** Steps 1 to 6 are the same for every route.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Supervisor, or a Member | A task is made, with its reason, venue, account, route and tier | `task.create` (W, none), or `venue.opportunity_queue` (W, none) | Task `scheduled` | *task.created* | `Calendar`, `Opportunities` |
| 2 | Supervisor | The daily turn finds it due with its gates open, and starts the Drafter | `run.start` (W, none) | Task `preparing` | *task.preparing* | `Calendar`, `Runs` |
| 3 | Drafter | Reads the venue's entry, the fact sheet, the never-say list and the knowledge base. Writes a brief, a draft or a change set, as the tier and route allow | `venue.get` (R, none), `fact.list` (R, none), `fact.never_say_list` (R, none), `knowledge.search` (R, none) | Run steps | | `RunDetail` |
| 4 | Supervisor | Saves the version and mints the one tagged link | `draft.save` (W, none), `link.mint` (W, none) | Draft `drafting`. Version `checking` | *draft.version_saved* | `Draft`, `Brief` |
| 5a | Job, Reviewer | The checks pass | Job | Version `passed`. Draft `ready` | *draft.ready* | `Draft`: "8 of 8" |
| 5b | Job, then Drafter | A check fails. The Drafter gets the flags and writes once more. After two rounds the draft goes to the person with the Reviewer's notes | `draft.save` (W, none) | Draft `flagged`, then `drafting` | *draft.flagged*, *draft.version_saved* | `Draft`: the flagged words |
| 6 | Member | May edit the text, check it again, or accept a flag that may be accepted | `draft.save` (W, none), `draft.recheck` (W, none), `draft.check_override` (D, confirm) | Draft `drafting`, then `ready` | *draft.version_saved*, *draft.ready* | `Draft` |
| | | **Route API** | | | | |
| 7 | Supervisor, or a Member | Asks for the release of this exact version, for one venue, account and route. Pacing is checked again | `approval.request` (D, person) | Approval `pending`. Draft `waiting_approval`. Task `needs_person`, group Approve | *approval.requested*, *task.needs_person* | `Main`, `Approvals` |
| 8 | A person | Reads the payload and its fingerprint, and approves (§8) | `approval.give` (D, confirm, never an agent) | Approval `approved`. Draft `approved`. Task `sending` | *approval.approved*, *task.sending* | `ApprovalDetail`, `PhoneApproval` |
| 9 | Sender job | Builds the payload again, compares its hash, checks pacing and the switches, and calls the venue | Job | Placement `recorded`. Draft `sent`. Approval `used`. Task `done` | *placement.recorded*, *approval.used*, *task.done* | `Placements` |
| | | **Route Browser** | | | | |
| 7 | Supervisor, or a Member | Asks for the release of the text, as on the API route | `approval.request` (D, person) | Approval `pending`. Task `needs_person` | *approval.requested* | `Approvals` |
| 8 | A person | Approves the text once | `approval.give` (D, confirm, never an agent) | Approval `approved`. Task `sending` | *approval.approved* | `ApprovalDetail` |
| 9 | Operator | Opens a session and submits exactly the approved text. Outside a signed-in scope each submission is a `confirm`. Inside one it is a `person` release of its own (§10) | `browser.session_open` (W, none), `browser.act` (D, `confirm` or `person`) | Session `running`, then `finished`. Placement `recorded`. Task `done` | *session.running*, *placement.recorded*, *task.done* | `BrowserSession`, `Placements` |
| | | **Route By hand** | | | | |
| 7 | Supervisor | The brief or the draft is ready, and goes to the queue with the tagged link. No approval is asked | `draft.save` (W, none) | Draft `ready`. Task `needs_person`, group Post by hand | *task.needs_person* | `Main`, `Brief`, `PhonePostByHand` |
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
- The release (8), on API and Browser. On By hand, the act of posting. On Pull request, the
  merge.
- Whether to skip the task, with a reason (`task.skip`).

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| A check stops the draft | The Drafter writes once more. After two rounds the draft stays `flagged` and the task goes to the group Unblock | `Draft`: the words, the check, and what to do |
| A check cannot run | The version is `not_run` and cannot be released. The check is retried every 5 minutes for an hour, then a task is queued in Unblock | `Draft`: "one check has not run yet" |
| The approval expires | After 7 days with no answer the approval is `expired`, the draft returns to `ready` and the task becomes `not_posted` | `Approvals` under Expired. `Calendar`: "not posted" |
| The text changed after approval | Saving a newer version changes nothing that was approved: the request stays bound to its exact version and fingerprint, and shows that a newer one exists. Asking approval for the newer version withdraws the older request. The sender sends exactly the approved version. If the payload it builds has another hash, the approval becomes `void`, nothing is sent, a security event is written and the owner is paged | `ApprovalDetail`: "a newer version exists". For `void`, `Approvals` under Expired, in red: "nothing was sent" |
| What it answers changed | The thread got a new message, or the venue's entry or a fact changed: the draft becomes `stale` and an open request is cancelled | `Draft`: "this changed since the draft was checked" |
| The provider refuses the send | No placement is recorded. The task returns to `needs_person` with *task.send_refused*. `placement.send_retry` (D, confirm) tries again while the approval still fits | `Main`: what the provider said, and "Try again" |
| The browser meets a sign-in code | A hand-off opens. The Operator never reads a code (§10) | `BrowserSession`, `PhoneHandoff` |
| Pacing has no slot at sending time | The send waits for the next slot. If `use_by` passes first, the approval is `expired` and a new one is needed | `Calendar`: "held: pacing" |
| A by-hand task is never reported | One reminder after 24 hours. When the conversation goes stale, after 48 hours by default, the task becomes `not_posted` | `Main`: "Remind me", then `Calendar`: "not posted" |
| The placement cannot be found | After four checks in 48 hours it is `not_found`, and a task asks the person whether the address is right | `Placements`: "we could not see it" |
| The placement is removed | Two checks a day apart no longer find it: `removed`. The venue's entry and the account's standing are checked. It still counts against pacing | `Placements`: "removed". `Accounts`: a mark |
| The pull request gets no answer | Reminders after 3 and 10 days. After 30 days the platform closes it with a note, the placement is `removed`, and the item returns to the plan | `ProductSearch`: the pull request and its age |

**Through a coding agent.** `superseo_queue` lists the tasks. `superseo_guide` returns the
venue's rules, the fact sheet and the never-say list. `superseo_draft_save` runs
`draft.check` as a dry run and then `draft.save`. `superseo_release_request` calls
`approval.request` and always comes back `pending_approval` with the request's id, its
fingerprint and a link. `superseo_wait` returns when the person has decided.
`superseo_placement_record` reports a by-hand post that the person made. Where it differs
from the page: a version saved by a coding agent is an agent's version, so on an Assisted
draft venue it cannot be released until a person has rewritten it, and on a Brief only venue
its prose is refused. An agent can never give the approval, never accept a flag that a
person could not accept, and never post by hand: `placement.record` reports a post, it does
not make one.

**How to test it.**

- One task on each route ends with exactly one placement and one tagged link, and the next live check is scheduled.
- A draft that states an unconfirmed fact is `flagged` by check 2, and `draft.check_override` refuses it for every caller.
- On an Assisted draft venue a release of an agent's version is refused, and the same text retyped by a person with less than the set distance is refused too.
- A send whose provider fails once is retried with the same key, and one post exists at the fake network.
- A payload altered between approval and sending produces `void`, no call to the provider, and a security event.
- A by-hand task left alone gets one reminder and ends as `not_posted`.

## 8. How a release happens

**Status.** The release rule is **Decided** (D33, D34, D45). The timers are Proposed.

**What starts it.** Any caller calls an operation: a person in the page, a platform agent, or
a person's coding agent.
**What ends it.** The work ran and its event was written. Or the call was refused. Or a
stored request closed with nothing sent.

**The diagram.** "How a release happens", board `FlowRelease`, 04 of 10.

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Any caller | Calls a route. The pipeline identifies the caller, sets the database session, and checks the role and, for a coding agent, the level | The operation called | An audit row | | Any |
| 2a | Pipeline | Refuses: the role or the level is too low, or the line is never an agent's | Answer `refused`, with the reason, what is needed and what to do next | Nothing changes | | The control is absent or disabled in the page |
| 2b | Pipeline | Release `none`: the handler runs | | As the operation says | Its event | |
| 2c | Pipeline | Release `confirm`, called without `confirm: true`: nothing runs. The answer `needs_confirm` says what would happen and what it would cost. Called again with `confirm: true`, it runs | | Nothing, then as the operation says | Its event | The page's confirm dialog |
| 2d | Pipeline | Release `person`: the payload is stored as a request, as JSON with sorted keys and its SHA-256 hash. The caller is answered `pending_approval` with the id, the fingerprint, the expiry and a link. Nothing is sent | Any `person` line, such as `approval.request` (D, person) | Approval `pending` | *approval.requested* | `Approvals` under Waiting. `Main`, group Approve |
| 2e | Pipeline | A breakpoint or a tightened row of the autonomy table turns an agent's call into a request in the same way, of the kind `breakpoint`. A person in the page is not stopped by it | The operation called | Approval `pending` | *approval.requested* | `Approvals`, naming the breakpoint |
| 3 | Job | Tells the people who may approve, by the organization's rule: any member, admins only, or the owner of the account (D45). Reminds them after 2 and 5 days | Job | Notifications | | `Notifications`, `PhoneNotifications` |
| 4a | A person | Reads the exact payload, its fingerprint, the checks and what happens next. Approves under their own session: in the app, from the phone after its unlock, or on the approval page. The call carries the hash the page showed | `approval.give` (D, confirm, never an agent) | Approval `approved`, with who, when and the channel | *approval.approved* | `ApprovalDetail`, `PhoneApproval` |
| 4b | A person | Sends it back with a note | `approval.send_back` (W, none, never an agent) | Approval `sent_back`. A draft `sent_back`, its task `preparing` | *approval.sent_back*, *task.returned* | `ApprovalDetail` |
| 4c | The requester | Withdraws it | `approval.cancel` (W, none) | Approval `cancelled` | *approval.cancelled* | `Approvals` |
| 4d | Job | Nobody answered by `expires_at`: 7 days by default, 1 to 14 by `settings.approval_expiry_set` (W, none) | Job | Approval `expired` | *approval.expired* | `Approvals` under Expired |
| 5a | Sender job | At the last step before the effect: builds the payload again and compares its hash, runs the Pacing check again, reads the pauses and stop switches, checks `use_by`. Then does the work | Job | Approval `used`. The work's own record | *approval.used*, and the work's event | `Approvals` under Approved |
| 5b | Sender job | The hash differs. Nothing is sent | Job | Approval `void` | *approval.void*, and a security event | `Approvals` under Expired, in red |
| 6 | Event dispatcher | The event was written in the same transaction, with the next number of its organization. It is published to the open pages and to waiting agents | Job | Event row | | The page changes without a reload. `superseo_wait` returns |

**Where a person decides.**

- At 4, and only there, for everything that leaves the platform under the customer's name.
- At 2c in the page: the confirm dialog of a `confirm` line is the person's own yes.
- An admin decides who may approve (`settings.approver_rule_set`, D, confirm) and which
  breakpoints exist (`settings.breakpoint_set`, W, none). Nobody can make a `person` line
  weaker.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The checks have not passed | The `person` line is refused, with the check named. No request is stored | `Draft`: the failing check |
| The same payload already waits | The request that exists is returned. No second one is made | One row on `Approvals` |
| The request changed while the person read it | `approval.give` is refused: the hash the page showed is not the stored hash | `ApprovalDetail` reloads with the new payload |
| The person is not allowed by the approver rule | `approval.give` is refused | "An admin approves these", with who that is |
| Pacing has no slot when the person approves | `approval.give` is refused, and the request stays `pending` | The next free slot |
| The approval expires | `expired`. A task becomes `not_posted`, a sequence returns to Draft | `Approvals` under Expired |
| It was approved and not used in time | `use_by` is 72 hours after the approval, or 24 hours after the time the payload names. Then `expired`, and a new request is needed | The same |
| The text changed after approval | A newer version of a draft does not cancel the request, which stays bound to the version it shows. A request for the newer version withdraws the older one. A differing hash at sending makes the approval `void`, and the owner is paged | "a newer version exists", or "nothing was sent" |
| The provider refuses | No effect is recorded. The task returns to `needs_person` | What the provider said |
| A stop switch is on at sending | The send waits. The approval can still be given, and can pass its `use_by` while it waits | `Control`: the switch. `Calendar`: "held: paused" |
| The person never answers | Reminders after 2 and 5 days, then 4d | `Main` keeps the task until it expires |

**Through a coding agent.** A `DANGER` line goes through `superseo_act`. Without
`confirm: true` it answers `needs_confirm`, and the agent tells the person what will happen
and what it costs before it sends the yes. It never answers yes for them. A `person` line
goes through `superseo_release_request` and always answers `pending_approval`, with the
request's id, its fingerprint, its expiry and its link in the `approval` part. The agent
gives the person the link, may show the request in their open tab with `superseo_gui_show`,
and holds on `superseo_wait`, which returns when the request is approved, sent back, expired
or cancelled. The agent may withdraw its own request with `approval.cancel`. It can never
call `approval.give` or `approval.send_back`: not at Administer, not with an API token, not
by any tool. Those two lines accept only a first-party session of the web or the phone app
(**Decided**, D34). The phone takes part in approving and takes no part in showing an
agent's work (D36).

**How to test it.**

- Every `person` line, called by a person, a platform agent and a coding agent in turn, answers `pending_approval` and nothing leaves the platform.
- `approval.give` is refused with `never` for an agent login at each level and for an API token.
- `approval.give` with a hash that is not the stored one is refused, and the request stays `pending`.
- Every `confirm` line called without `confirm: true` changes nothing and returns what it would do.
- With the approver rule set to admins, a member's approval is refused.
- A request left for 7 days is `expired`, and its task is `not_posted`.

## 9. Email outreach, from a lead to a booked conversation

**What starts it.** An outreach campaign is `active`, with a confirmed audience and a mailbox
that is `ramping` or `sending`.
**What ends it.** For each lead: Won, Closed, Snoozed or Do not contact. For the sequence:
Finished or Stopped.

**The diagram.** "Email outreach", board `FlowOutreach`, 05 of 10. Its example is a sequence
to 38 Nordic architecture studios: 3 steps over 9 days, at most 12 new people a day.

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Supervisor, Outreach | Finds companies that fit the audience, from public information only. An address is kept only if it was published for contact, with the page it came from | `lead.find` (W, none) | Lead Found | *lead.found* | `Leads` |
| 2 | Supervisor, Outreach | Scores each lead's fit from 0 to 100, with the evidence. Then queues the review of the list as a task, of the kind that [14-engine-outreach.md](14-engine-outreach.md) §10 has for a list review | `lead.qualify` (W, none), `task.create` (W, none) | Lead Qualified. Task `needs_person` | *lead.qualified*, *task.created*, *task.needs_person* | `LeadDetail`, `Main` |
| 3 | Member | Reviews the list: reads who qualified and why, removes people, closes leads that do not fit, adds their own, and closes the task. It is a review and not an approval: the names are approved in step 7, where the sequence is released (§26, row 4) | `lead.close` (W, none), `lead.person_remove` (W, none), `lead.add` (W, none), `task.complete` (W, none) | Leads Qualified or Closed. Task `done` | *lead.closed*, *task.done* | `Leads`, `Main` |
| 4 | Supervisor, Outreach | Makes the sequence: one to three plain messages, one line that varies by person, the opt-out line, no tracking pixel. Enrols at most 50 people, two at one lead | `outreach.sequence_create` (W, none), `outreach.sequence_update` (W, none), `outreach.sequence_enroll` (W, none) | Sequence Draft. People Scheduled | *sequence.created* | `SequenceDetail` |
| 5 | Job, Reviewer | The checks run on every message. The mailbox's SPF, DKIM and DMARC are checked | Job, `outreach.mailbox_check` (W, none) | Checks `pass`. Mailbox `ramping` or `sending` | *mailbox.checks_passed* | `SequenceDetail`, `Mailboxes` |
| 6 | Supervisor, or a Member | Builds the whole plan: who gets which text on which day, with its fingerprint. Then asks for the one release | `outreach.sequence_preview` (R, none), `outreach.sequence_start` (D, person) | Sequence Waiting for approval. Approval `pending` | *approval.requested* | `Approvals`, `Main` |
| 7 | A person | Reads every message and every name, and releases the sequence once. The text of every message is frozen | `approval.give` (D, confirm, never an agent) | Approval `approved`. Sequence Running. Leads In sequence | *approval.approved*, *sequence.started*, *lead.in_sequence* | `ApprovalDetail` |
| 8 | Sender job | Before each send checks, in order: the sequence is Running, the mailbox is sending, the date is inside the release, the thread has no new message, the address is not on the do-not-contact list, the hash matches. Sends through the mail API, inside the mailbox's cap for the day | Job | Send `sent`. Person Waiting. Thread `awaiting_reply` | *thread.opened* | `SequenceDetail`, `Mailboxes` |
| 9 | Job | A reply arrives. The sequence stops for that person by rule, before anything reads the reply | Job | Person Replied. Later sends `cancelled` | | `SequenceDetail` |
| 10 | Sorter, Supervisor | Classifies the reply. Below 0.7 confidence it is left for a person to read | `thread.kind_set` (W, none) | Thread `needs_answer`, `handled` or `needs_reading`. Lead Replied | *thread.reply_sorted* or *thread.needs_reading*, *lead.replied* | `Inbox`, `PhoneInbox` |
| 11a | Outreach, Supervisor | Interested: writes an answer and asks for its release | `thread.reply_draft` (W, none), `thread.reply_send` (D, person) | Thread `answer_waiting`. Approval `pending` | *approval.requested* | `Inbox`, `PhoneReply` |
| 11b | Supervisor | Not now: the lead is snoozed for 90 days, or closed | `lead.snooze` (W, none), `lead.close` (W, none) | Lead Snoozed or Closed. Thread `handled` | *lead.snoozed*, *lead.closed* | `LeadDetail` |
| 11c | Job | Out of office: held until the return date, or for 7 days | Job | Person Held | | `SequenceDetail` |
| 11d | Job | Unsubscribe: the address goes on the do-not-contact list for every campaign of the organization | `suppression.add` (W, none) | Lead Do not contact. Thread `handled` | *lead.suppressed* | `Mailboxes`, `LeadDetail` |
| 11e | Job | Bounce: counted for the mailbox. The send is `bounced` | Job | Send `bounced` | | `Mailboxes` |
| 12 | A person | Approves the answer, and the sender sends it. Or answers straight from their own mail, which the platform sees and records | `approval.give` (D, confirm, never an agent) | Approval `approved`, then `used`. Thread `awaiting_reply` | *approval.approved*, *thread.answered*, or *thread.answered_by_hand* | `ApprovalDetail`, `PhoneApproval` |
| 13 | Member | Moves the lead on as the conversation goes, and records what came of it: a demo booked, a trial started, a customer | `lead.stage_set` (W, none), `lead.outcome_record` (W, none) | Lead In conversation, then Won | *lead.in_conversation*, *lead.won* | `LeadDetail` |
| 14 | Job | Every person reached an end, or the release's last date passed. A lead with no reply closes 14 days after its last step | Job | Sequence Finished. Approval `used`. Lead Closed | *sequence.finished*, *approval.used*, *lead.closed* | `Sequences`, `Leads` |

**Where a person decides.**

- Who is on the list (3). Closing the review task approves nobody: the one release of step
  7 names every person.
- The one release of the whole sequence (7). Any later change to a text, a person, the cap,
  the dates or the mailbox returns the sequence to Draft and needs a new release.
- Each answer to a reply (12).
- That a lead is Won (13). A platform agent's call of `lead.outcome_record` with that
  outcome is refused.
- Starting a mailbox again after it paused itself: only the person whose mailbox it is, or
  an owner of the organization.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| A check stops a message | `outreach.sequence_start` is refused, with the check named | `SequenceDetail`: the message and the check |
| Someone is on the do-not-contact list | At the request: refused until they are removed from the sequence. Before a send: that send is `skipped` | `SequenceDetail`: the person, struck out |
| The approval expires | After 7 days the sequence returns to Draft with *sequence.returned* | `Approvals` under Expired |
| The text changed after approval | `outreach.sequence_update` returns the sequence to Draft and unsent steps wait. A hash that differs at sending makes the approval `void` | "needs a new release", with what changed |
| The mail provider refuses a send | The send is `retrying`, then `skipped`. A first policy block pauses the mailbox | `Mailboxes`: the provider's words |
| Bounces or complaints pass a level | The mailbox becomes `paused_itself` at 2 hard bounces in a day, 3 in 7 days, over 2% of the last 7 days once 100 were sent, or 2 complaints in 30 days. Its sequences become Paused itself | `Mailboxes`: the cause. A task in Unblock |
| The mailbox is to start again | `outreach.mailbox_resume` (D, confirm, never an agent). After a self-pause only the person whose mailbox it is, or an owner of the organization, may call it, and only once the cause is gone. The cap comes back one step lower: 8 a day becomes 5 | `Mailboxes`: the cause, and the new cap |
| The mailbox loses its access | Mailbox `reconnect_needed`. Only a person reconnects (§20) | `Mailboxes`, `Connections` |
| The reply cannot be sorted | Thread `needs_reading`. Nothing is sent to that person meanwhile | `Inbox`: "Needs your reading" |
| The budget is reached | Finding and drafting stop. Sorting goes on from the reserve of 5% of the organization's day. An opt-out never waits for a budget: it is applied by rule (§26, row 5) | `Control`: the budget line |
| The person never answers an Interested reply | The request expires after 7 days. The thread returns to `needs_answer`. Nothing is sent | `Inbox` |

**Through a coding agent.** `superseo_read` and `superseo_write` carry the lead and sequence
lines. `superseo_release_request` runs `outreach.sequence_preview` and then
`outreach.sequence_start`, or `thread.reply_send`, and answers `pending_approval` each time.
A single note to one person is its own `person` line, `outreach.note_send`, with no
follow-up. The agent may find, qualify, enrol, draft and pause. It can never release a
sequence, a note or an answer, never resume a mailbox, never lift a do-not-contact entry,
and never connect or reconnect the mailbox. The content of mail is walled data: it is returned to the organization's own
callers, and no admin route of the platform reads it.

**How to test it.**

- A sequence released once sends nine days of messages against the fake mail provider, each inside the day's cap, with no send after its last date.
- A reply stops the next send to that person even when the Sorter is switched off.
- An opt-out puts the address on the do-not-contact list, and a second campaign's send to it is `skipped`.
- A burst of bounces moves the mailbox to `paused_itself`; a resume by an agent, an API token or another member is refused, and after the owner's resume the cap is one step lower.
- A text edited after the release returns the sequence to Draft, and nothing unsent goes out.
- `lead.outcome_record` with "customer" from a platform agent is refused.

## 10. A browser session and its hand-off

**Status.** The write rule (D26), the runner (D27), the per-site route (D30), "sign-in
codes are never read" (D48) and signed-in sessions in the cloud as well as on the runner
(D58) are **Decided**. How a session is placed is **Proposed**
([04](04-connections-and-browser.md) §7.1). The times are **Assumed** where marked.

**What starts it.** A task or a job needs a browser: a number that exists only on a screen, a
form on a site with no API, a sampling round, a check that a placement is live.
**What ends it.** The session is `finished`, `stopped` or `failed`, its profile is written
back, its lock is released and its recording is kept.

**The diagram.** "A browser session and its hand-off", board `FlowBrowser`, 06 of 10.

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Admin, in person, once | Puts the account's sign-in in the vault. Enrols a runner on a computer of their own, with a code that lasts 10 minutes, if signed-in work must come from there | `browser.vault_set` (W, none, never an agent), `runner.enroll_start` (W, none, never an agent) | Vault entry, write-only. Runner | | `Accounts` |
| 1a | Member, in person, once for each place | Signs the account in where it will run: on the runner, in the cloud, or both. A sign-in session opens in that place as a hand-off, and the person signs in through the live view. Each place gets a profile of its own, and nothing is copied between them (D58) | `browser.session_open` with `sign_in_at` (W, none), `browser.handoff_take`, `browser.handoff_return` (W, none, never an agent) | Profile `signing_in`, then `ready` | *session.queued*, *handoff.opened* | `Accounts`, `BrowserSession` |
| 1b | Member | May set where the account runs. The default is the runner first, and the cloud when the runner is off | `account.update` with `runs_on` (W, none) | `accounts.runs_on` | | `Accounts` |
| 2 | Supervisor, or a Job | Asks for a session, with an allow-list of sites that the engine sets for this task | `browser.session_open` (W, none) | Session `queued` | *session.queued* | `BrowserSession` |
| 3 | Broker | Waits for the account's lock: one session per account. Finds the place by the account's `runs_on` (D58): the runner while it is online or has been offline for less than 5 minutes, the cloud profile after that, and only the one place for an account set to "Runner only" or "Cloud only". The cloud broker also waits for one of its 2 slots. It gives that place a signed pass, good for 60 seconds and one use | Job | Session `starting` | *session.starting* | `BrowserSession` |
| 4 | Broker, or the runner | Starts an undisguised browser on a private copy of the profile. For a signed-in session it types the vault's values as key presses, after checking the page's origin | Job | Session `running` | *session.running* | `BrowserSession`: the live view |
| 5 | Operator | Reads pages inside the allow-list. A read needs no release | `browser.read` (R, none) | Action log | | `BrowserSession` |
| 6a | Operator | A write outside any signed-in scope goes ahead with `confirm`, inside the checks | `browser.act` (D, confirm) | Action log. The work's own record | The work's event | `BrowserSession` |
| 6b | Operator | A write inside a signed-in scope is stored as a request, with the exact fields and the control to press. The session closes and the run waits | `browser.act` (D, person) | Approval `pending`. Session `closing`, then `finished`. Run `waiting` | *approval.requested*, *session.closing*, *run.waiting* | `Approvals` |
| 7 | A person | Approves that exact action | `approval.give` (D, confirm, never an agent) | Approval `approved`. Run `running` | *approval.approved*, *run.resumed* | `ApprovalDetail`, `PhoneApproval` |
| 8 | Operator | A new session does exactly what was approved, and nothing else | `browser.session_open` (W, none), `browser.act` (D, person) | Session `running`. Approval `used` | *session.running*, *approval.used* | `BrowserSession` |
| 9 | Broker, Supervisor | The site asks for more: a sign-in code, a passkey, a device approval, a CAPTCHA, or a step outside the approved payload. The session is held | `browser.handoff_open` (W, none) | Session `handoff`. Hand-off `open`. Task `needs_person`, group Unblock | *handoff.opened*, *task.needs_person* | `Main`, `PhoneHandoff` |
| 10 | A person | Takes the keyboard in the live view. The agent's input and the recorder pause, and no secret is typed. On a phone a code may be typed into a field beside the live view: it goes straight to the focused field of the session and is kept nowhere | `browser.handoff_take` (W, none, never an agent) | Hand-off `taken` | *handoff.taken* | `BrowserSession`, `PhoneHandoff` |
| 11 | The same person | Hands it back | `browser.handoff_return` (W, none, never an agent) | Hand-off `returned`. Session `running` | *handoff.returned* | `BrowserSession` |
| 12 | Broker | The goal's check passed, or the Operator closed the session. Rotated cookies are written back to the profile and the lock is released | `browser.session_close` (W, none) | Session `closing`, then `finished` | *session.closing*, *session.finished* | `BrowserSession` |
| 13 | Job | Keeps the recording with its action log. Frames where the vault was typed are dropped | Job | Recording | | `BrowserSession`, `Accounts` |

**Where a person decides.**

- What is in the vault, and which computer is a runner (1).
- Where an account is signed in, and where it runs (1a, 1b).
- Every write inside a signed-in scope (7).
- Everything at a challenge (10). No agent types in a hand-off.
- An admin may tighten: turn the platform's sign-in off (`settings.signin_switch_set`, D,
  confirm, D25), or make every browser write wait with the breakpoint `browser_write`.
  Nobody can widen an allow-list by hand or allow webmail.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The session meets a sign-in code | Step 9. The Operator never reads a code, from a screen, a mailbox or a message (D48) | `PhoneHandoff`: "the site asks for a code", with the live view |
| Nobody takes the hand-off | The person is reminded at 5 and at 20 minutes (*handoff.reminded*). A member may give it to a named person with `browser.handoff_assign` (W, none), and the reminders then go to them (*handoff.assigned*) | `Main`, `PhoneHandoff`, a notification that quiet hours do not hold back |
| The hand-off is not taken in 60 minutes, or the person who took it is idle for 10 | Hand-off `lapsed`, session `closing` (*handoff.lapsed*). The session is closed with its profile written back. The work is not lost: the task returns to the queue under Unblock as needing a person, and opening it starts a new session at the same step | `Main`: the task, still there |
| The allow-list is empty, or names webmail, the platform's own addresses or a private address | `browser.session_open` is refused | `RunDetail`: the refusal |
| The page leaves the allow-list | The browser's policy and the broker both block the request | `BrowserSession`: "blocked: outside this task's sites" |
| No progress for 3 minutes, or the 15-minute deadline, or 60 actions, or $0.60 | The session closes as `stopped`. The run ends as `stopped_budget` or `failed` | `RunDetail`: which limit |
| The approval expires | The stored write is never done. The task becomes `not_posted` | `Approvals` under Expired |
| The page changed after approval | The new session cannot find the approved control or fields. It does nothing and opens a hand-off | `BrowserSession`: "this is not the page that was approved" |
| The site refuses the submission | Nothing is recorded. The task returns to `needs_person` | What the site said, with the recording |
| The runner is off | For 5 minutes the session stays `queued`. Then, where the account has a cloud profile and is not set to "Runner only", it starts in the cloud (D58). The next session after the runner is back runs on the runner. A session that was running on the runner when it went off is `failed`, and its task is tried again in the place the rule then gives. An account with no cloud profile, or set to "Runner only", waits. Open-web sessions go on in the cloud | `Accounts`: "in the cloud: runner offline since …", or "waiting for the runner" |
| Both cloud slots are taken | The session stays `queued` until one of the 2 is free. Signed-in and open-web sessions share them | `Accounts`: "waiting for a free browser" |
| The cloud profile keeps being challenged | Each challenge is a hand-off. Challenges are counted per profile, and over 30% of its sessions in 28 days (Assumed) the account carries a suggestion | `Accounts`: "Runner only" suggested |
| The browser crashes | Session `failed`. The profile is marked stale and the next session starts with a fresh sign-in as a hand-off | `Accounts`: "needs a sign-in" |
| The stop switch for browsers is on | `browser.session_open` is refused and open sessions close | `Control`, and `held: paused` on the tasks |

**Through a coding agent.** A coding agent may list and read sessions
(`browser.session_list`, `browser.session_get`, `browser.frame_get`), open one, read with
`browser.read`, and call `browser.act`, which answers `needs_confirm` outside a signed-in
scope and `pending_approval` inside one. It can never set a vault entry, enrol a runner,
take or return a hand-off, or approve a write. The live view is a page matter: the agent
gets frames, not a keyboard.

**How to test it.**

- Against local pages, a screen-only number is read on its schedule and stored with its lineage.
- A signed-in write is done only after a release, by a new session, and the fields it sends equal the payload.
- A page that asks for a code produces a hand-off, and no code appears in any log or recording.
- A request to a site outside the allow-list is blocked at the browser and at the broker.
- A lapsed hand-off leaves the task in Unblock, and opening it resumes at the same step.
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
10.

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
| 7 | Coding agent | Reads and writes. Each call is the route the page would call | Any operation, through `superseo_read`, `superseo_write` or `superseo_act` | As the operation says. An audit row: "Dana Reyes via MCP", with the client | The operation's event | `AgentLogins`, `AccessLog` |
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
| The platform has switched agent access off | Every call is `refused`, reason `switch` | `AgentLogins`: "agent access is paused" |

**Through a coding agent.** This workflow is the coding agent's own. What it can never do,
at any level: approve or refuse a login, create an API token, call the five lines the page
itself uses to show work, or reach the admin app, which is a second server with its own
tools and its own sign-in. It reads the content of the main app's screens and only the
labels of the admin app's (D35). `SignIn` and `OAuthApprove` register no view, so no agent
can show, mark or read them. The phone apps take no part in showing (D36).

**How to test it.**

- A coding agent signs in at Operate, lists the operations and registers a product, which appears in the open page without a reload.
- The approval page never offers a level above the person's role, and refuses to load in a frame.
- An Administer login is refused after 8 hours and cannot be renewed.
- A replayed refresh token ends the login within 10 seconds and writes a security event.
- While the person types, the page does not move; Stop pauses the showing, and the agent's next write still succeeds.
- The parity test holds: each operation gives the same result through the page's route and through the agent's tool (D39).

## 12. Sampling AI answers

**What starts it.** A product has a plan item for AI answers, and a prompt set is proposed
for it.
**What ends it.** Each weekly round is `closed`. Each 28-day window has a share with its
range. The release ends on its end date, and sampling stops until a new version is released.

**The diagram.** "Sampling AI answers", board `FlowSampling`, 08 of 10. Its worked example is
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
| 5 | A person | Approves once. The prompts will be typed into each engine under a signed-in sampling account | `approval.give` (D, confirm, never an agent) | Approval `approved`. Prompt set `released`. Prompts `active` | *approval.approved* | `ApprovalDetail` |
| 6 | Job | Each Monday at 00:00 UTC plans a round | Job | Round `planned` | *round.planned* | `ProductAIAnswers` |
| 7 | Job | Opens it, if the version is released, the budget covers it and a sampling account is healthy | Job | Round `open` | *round.opened* | `ProductAIAnswers` |
| 8 | Collector, through the browser | Asks the canary, then every prompt twice on each engine, on the interface people use. The two runs are at least 6 hours apart, and each has 180 seconds. Signed-in engines run in the place the account's `runs_on` names (D58) | Job, under the release of step 5. `browser.session_open` (W, none) | Samples `ok`, or `retrying` then `failed` with a reason | | `AnswerPrompt` |
| 9 | Answer reader | Reads each answer: first by code, for the names, then by a reader model with no tools. Records whether the product is named, who else is, and which sources are cited | Job | Sample fields. Sources | | `AnswerPrompt`, `AnswerSources` |
| 10 | Job | Closes the round when every run is done or failed for good, or after 48 hours | Job | Round `closed` | *round.closed* | `ProductAIAnswers` |
| 11 | Job | After four rounds, computes the share: answers that name the product, over answers. Its 90% range comes from resampling the needs 2,000 times, with the seed stored | Job, read with `sample.share` (R, none) | Metric rows | | `ProductAIAnswers` |
| 12 | Analyst, Supervisor | Reads the window, and proposes at most three plan items from it, such as a listing on the review directory that 38% of the answers cite | `insight.save` (W, none), `plan.item_propose` (W, none) | Insight `new`. Items `proposed` | *insight.saved*, *plan_item.proposed* | `Insights`, `ProductPlan` |
| 13 | Member | Accepts or disputes the items. May ask for an extra round, which is kept out of the headline number | `plan.item_accept` (W, none), `sample.run` (D, confirm) | Item `accepted`. Round `planned` | *plan_item.accepted*, *round.planned* | `ProductPlan`, `ProductAIAnswers` |

**What may be concluded.**

| The data | What the screen says |
|---|---|
| One window | The share and its range. No verdict |
| Two windows or more | Whether the ranges are apart. A verdict only then |
| A cell with fewer than 6 of its 8 answers | "thin". No range for it |
| Fewer than 10 needs | Shares for each need. No pooled range |
| Any data | Never a rank or a position. An answer is not a list |

**Where a person decides.**

- The wordings (2), the money (3) and the one release (5).
- Each plan item that comes from a reading (13).
- Nothing in the reading itself. A person can retire a prompt, and cannot edit an answer.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The release is never given | No round opens. Each planned round is `skipped`. A request that expires or is sent back returns the prompt set to `draft`, with the note where one was given. It can be changed and asked for again (§27, row 3) | `ProductAIAnswers`: "waits for your release" |
| The release reaches its end date | A new release is asked for one round earlier. If none is given, the approval is `used` at the end date and rounds are `skipped` | "Released until …", then "needs a new release" |
| A prompt changed after the release | It is a new version of the set, which needs its own release. The old version keeps running until then | `AnswerPrompt`: "in the next version" |
| The engine challenges the browser, or signs the account out | The sample is `retrying`, then `failed` with the reason `challenged` or `signed_out`. A sign-out opens a hand-off. A challenge is never solved by an agent | `AnswerPrompt`: the failed run and why |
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

**The diagram.** "How the platform learns", board `FlowLearning`, 09 of 10. It draws two
loops: one inside an organization, one across the platform.

**Steps.**

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| | | **Inside one organization** | | | | |
| 1 | Analyst, Supervisor | A reading produces an insight | `insight.save` (W, none) | Insight `new` | *insight.saved* | `Insights` |
| 2 | Supervisor, the Orchestrator, or a Member | Proposes a lesson: what to do differently, with its evidence. A grader with a clean context grades it | `lesson.propose` (W, none) | Lesson `proposed` | *lesson.proposed* | `Lessons` |
| 3a | Member | Accepts it. It becomes a new version of the organization's own instruction layer | `lesson.accept` (W, none) | Lesson `applied` | *lesson.applied* | `Lessons`, `Instructions` |
| 3b | Job | If the organization applies graded lessons at once, it is applied with no review. A lesson that rests on text from outside always waits for a person | Job | Lesson `applied` | *lesson.applied* | `Lessons` |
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

- A member accepts or rejects each lesson (3), unless an admin chose to apply graded lessons
  at once.
- An admin of the organization decides whether lessons are shared at all.
- An admin of the platform approves every change to the knowledge base, the rulebook and
  the playbooks (8, 9). No agent approves one.

**What goes wrong.**

| What | What the platform does | What the person sees |
|---|---|---|
| The evidence is too weak, or rests on mail, code or chat | `lesson.propose` is refused | Nothing: the lesson never appears |
| The lesson would change the fact sheet, the never-say list, the autonomy table or a rulebook override | Refused. Those change only by a person's own act | The same |
| The lesson conflicts with a locked layer or a rulebook entry | `lesson.accept` is refused | `Lessons`: "conflicts with …" |
| The member never answers | The lesson is `expired` after 28 days | `Lessons`, under earlier |
| The comparison is lost, or older than 7 days | `review.approve` and `playbook.promote` are refused | `AdminKnowledge`: "no winning run" |
| The evaluation budget is reached | The comparison waits. The proposal stays `proposed` | `AdminEvaluations`: the budget line |
| A model provider refuses during a comparison | The run is retried on its route, then fails. No approval without a run | `AdminEvaluations`: the failed run |
| A proposal is never reviewed | It is `expired` after 90 days | `AdminKnowledge`, under earlier |
| The change made things worse | A rollback returns the earlier version at once | The earlier version, live again |

**Through a coding agent.** In the main app a coding agent reads lessons and may propose,
accept and reject them at Operate, and roll one back with `confirm`. It reads the knowledge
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
- A lesson left for 28 days is `expired`, and the layer is unchanged.

## 14. The architecture, as a request passes through it

**What starts it.** A request reaches the edge: from the web app, a phone app, a coding
agent, or an admin.
**What ends it.** The answer is returned, the audit row and the event are stored, and any
work the request queued has run.

**The diagram.** "The system", board `FlowArchitecture`, 10 of 10. The services are those of
[25-running-it.md](25-running-it.md) §1: `caddy`, `api`, `admin-api`, `worker`, `broker`,
`postgres`, `redis` and `metrics`, with file storage outside and a runner on a customer's
own computer.

**Steps.** The example is one release: Dana's coding agent asks for a post to go out, Dana
approves on her phone, and the worker sends it.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Coding agent | Calls `superseo_release_request`. The call reaches `caddy`, which ends the encryption and passes it to `api` at `/mcp` | `approval.request` (D, person) | | | |
| 2 | `api` | Identifies the caller from the token's hash: a person's agent, bound to one organization, at one level | | Audit row begun | | |
| 3 | `api` | Opens a transaction and sets, for that transaction only, who is calling, for which organization and in which role. The database's row rules read them | | | | |
| 4 | `api` | Checks the role and the level, whether the line is ever an agent's, and the autonomy table | | | | |
| 5 | `api` | Runs the handler. For a `person` line it stores the request and its hash. It writes the audit row and the event, and queues any job, all in the same transaction | | Approval `pending` | *approval.requested* | `Approvals` |
| 6 | `api` | Filters the answer by the organization's level, and returns `pending_approval` | | | | |
| 7 | Dispatcher, `redis` | Publishes the event, which carries the next number of its organization, to the open pages and to waiting agents | Job | Event row, kept 14 days | | `Main` changes with no reload |
| 8 | Dana, phone app | Opens the notification, unlocks the phone, reads the payload, approves. The same pipeline runs, under her own session | `approval.give` (D, confirm, never an agent) | Approval `approved`. Task `sending`. A send job is queued | *approval.approved*, *task.sending* | `PhoneApproval` |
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
| The eight checks | The checks job, and again in the sender for Pacing | Fail closed: a check that cannot run stops the release |
| Walled data | `postgres` | The admin service's database role has no grant on the walled tables: mail, the people at a lead, chats, run content, the vault, connection secrets, browser profiles and recordings. No admin route exists for them |
| Secrets | `worker` and `broker` | Write-only through routes. Decrypted only where they are used, for one call |
| What an organization may see of agents' work | `api`, the filter after the handler | The organization's level, the same for every door |
| The browser's allow-list | The browser's own policy, and the broker | Both must allow a request |
| Pauses and stop switches | The last step before an effect: the sender, the broker, the start of a run | Stopped work waits |
| Files | File storage | Keys begin with the organization's id. Download links last 5 minutes |
| The admin side | `caddy`, `admin-api` | Its own service and address, not on the public internet, with its own sign-in |

**Where a person decides.** Nowhere new. This workflow shows that step 8 is the only place
where the post could have been let out, whichever door the request came in by.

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
| 4 | A person | Approves the variant, the share and the dates | `approval.give` (D, confirm, never an agent) | Approval `approved` | *approval.approved* | `ApprovalDetail` |
| 5a | Sender job | App Store: creates the experiment through the API. Apple reviews the variants first | Job | Experiment `in_review`, then `running` | *experiment.started* | `ProductStores` |
| 5b | Operator, or a Member | Google Play: the console has no API for it. The Operator does it as the signed-in user (§10). Before the browser phase the release of step 4 opens a by-hand task that lists every setting. The person starts the experiment in the console and closes the task with its proof: the date it was started there (§27, row 4) | `browser.act` (D, person), or `task.complete` (W, none) | Experiment `running`. By hand: task `done` | *experiment.started*, and by hand *task.done* | `BrowserSession`, or `Main` |
| 6 | Job | Holds every other listing task for that store and language while it runs | `task.update` (W, none) | Tasks `held` | *task.held* | `Calendar`: "held: an experiment is running" |
| 7 | Job | Makes the read task due on the first day the console's own figures cover day 14. Nothing is collected or shown before | Job | Task `scheduled` | *task.created* | `ProductStores`: "read on …, not before" |
| 8 | Operator, or a Member | Reads the result from the console, with a screenshot. By hand, the person types what the console shows | `browser.read` (R, none), or `store.experiment_record` (W, none) | Experiment `ended`, then `read` | *experiment.ended*, *experiment.read* | `ProductStores` |
| 9 | Analyst, Supervisor | Proposes a revision: apply the winner as an ordinary listing change, or keep the current listing | `revision.propose` (W, none) | Revision `proposed` | *revision.proposed* | `Revision` |
| 10 | Member, then a person | Accepts. The listing change is its own release, by §7 and §8. It is judged again at 28 days | `revision.accept` (W, none), `approval.request` (D, person) | Experiment `applied` | *revision.accepted*, *experiment.applied* | `Revision`, `ApprovalDetail` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| A second experiment is asked for on the same listing | Refused: the gate is not met | `ProductStores`: "waits for experiment A" |
| The approval expires | Nothing is started. The experiment stays planned for a new request | `Approvals` under Expired |
| Apple rejects a variant in review | Nothing runs. A task under Unblock carries Apple's words | `Main` |
| The console asks for a sign-in code at the reading | A hand-off. The reading is held until the person enters it | `ProductStores`: "today's reading is held", `BrowserSession` |
| The console shows no verdict at day 14 | The reading is put off in steps of 7 days, to 42 days at most (**Assumed**). Then it ends as "no difference shown" and the current listing stays | The new read date |
| Someone asks for the result early | `store.experiment_record` and the result in `store.experiment_get` are refused before the read date | "read on …, not before" |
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
| 8 | Supervisor, a person | The other posts go out at least 48 hours apart, each opening with something new, each by its own route and release (§7) | As §7 | As §7 | As §7 | `Main` |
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
| The maker never posts | One reminder, then the task ends as `not_posted` (§7, *task.not_posted*). The later posts of the launch do not go out behind it: each becomes `held`, with the reason "the launch post was not made" (*task.held*). The supervisor proposes a new date for the launch as a revision (§17), and the held tasks are released when the launch post is recorded | `Calendar`: "held: the launch post was not made". `Revision`: the new date |
| The tap is not in Homebrew's public files | The path reads "no public count". Nothing is estimated | `ProductOpenSource` |

## 17. A revision

No diagram. Designed in [15-measurement.md](15-measurement.md) §12 and
[21-state-machines.md](21-state-machines.md) §19.

**What starts it.** A 28-day reading is due for a product.
**What ends it.** The revision is `applied`, `rejected` or `expired`.

| # | Who | What happens | Operation | Record and state | Event | Screen |
|---|---|---|---|---|---|---|
| 1 | Supervisor | Starts the Analyst on the closed window | `run.start` (W, none) | Run `running` | *run.started* | `Runs` |
| 2 | Analyst | Reads the numbers with where each came from, and the marks on them: a placement, a launch, a search update. Names the other explanations | `metric.query` (R, none), `metric.lineage` (R, none), `metric.annotation_list` (R, none) | Run steps | | `RunDetail` |
| 3 | Supervisor | Saves each insight. Every value in it points at a stored number | `insight.save` (W, none) | Insight `new`. Earlier ones `superseded` | *insight.saved*, *insight.superseded* | `Insights` |
| 4 | Supervisor, or a Member | Proposes a change to one campaign as a diff, naming its insight, with the reasoning, the expected effect and the risk | `revision.propose` (W, none) | Revision `proposed` | *revision.proposed* | `Revision` |
| 5a | Member | Accepts | `revision.accept` (W, none) | Revision `accepted`. Insight `acted` | *revision.accepted* | `Revision` |
| 5b | Member | Opens a discussion on it | `revision.discuss` (W, none) | Revision `in_discussion` | *revision.discussed* | `Revision`, `Chats` |
| 5c | Member | Rejects, with a reason. The reason can become a lesson (§13) | `revision.reject` (W, none) | Revision `rejected` | *revision.rejected* | `Revision` |
| 5d | Member | A revision that discards a campaign is accepted only through the discard itself | `campaign.discard` (D, confirm) | Revision `accepted`. Campaign `discarded` | *revision.accepted* | `Campaign` |
| 6 | Supervisor | Applies it: changes the campaign, and makes and cancels tasks. The change is marked on the numbers | `campaign.save` (W, none), `task.create` (W, none), `task.cancel` (W, none) | Revision `applied` | *revision.applied*, *campaign.revised* | `Revision`, `ProductNumbers` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| A number is missing | The Analyst says so and writes no insight on it. A value that points at no stored number makes `insight.save` refuse | `Insights`: "not enough data for …" |
| A search verdict falls inside a search update's freeze | `insight.save` refuses it | The freeze, as a mark on `ProductNumbers` |
| The revision would change two things on one page or listing in one window | `revision.propose` refuses it | Nothing |
| The person objects to the insight | `insight.dispute` (W, none): insight `disputed`. The Analyst reads again | `Insights`: "disputed" |
| The supervisor cannot apply it | It stays `accepted` with the reason, and a task is queued | `Revision`: "accepted, could not apply" |
| The budget is reached | The Analyst's run ends as `stopped_budget`. The reading waits for the next day | `Control` |
| The person never answers | `expired` at the next 28-day reading. The campaign is unchanged | `Revision`, under earlier |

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
| The person never comes back | The item stays `disputed`, and nothing is made from it | `ProductPlan`: the item, marked |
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
| 2 | Listening job | Fetches candidates by the venue's own listening route, with no model. The cheapest filter runs first: keyword and age | Job | Candidates | | |
| 3 | Listener | Scores each: its kind, its fit from 0 to 1, its freshness, the reasons with quoted evidence, the risks, the route and the text tier. One conversation seen through two feeds is one opportunity | `venue.get` (R, none), `account.get` (R, none), `fact.list` (R, none) | Opportunity `new` | *opportunity.found* | `Opportunities` |
| 4 | Member | May add a conversation by its address, to be scored like any other | `venue.opportunity_add` (W, none) | Opportunity `new` | *opportunity.found* | `Opportunities` |
| 5 | Any member | Reads what was found: each conversation as outside text, with its score, why it fits, its risks, its route and its tier | `venue.opportunity_list` (R, none), `venue.opportunity_get` (R, none) | | | `Opportunities`, `ProductCommunities` |
| 6a | Supervisor, or a Member | Queues a task for a conversation above the bar, if pacing and the account's standing allow. An admin may set that only a person picks | `venue.opportunity_queue` (W, none) | Opportunity `queued`. Task `scheduled` | *opportunity.queued*, *task.created* | `Opportunities`, `Calendar` |
| 6b | Member | Dismisses it, with a reason the Listener learns from | `venue.opportunity_dismiss` (W, none) | Opportunity `dismissed` | *opportunity.dismissed* | `Opportunities` |
| 6c | Job | The conversation grew too old to answer | Job | Opportunity `expired` | *opportunity.expired* | `Opportunities`, under earlier |
| 7 | As §7 | The task is drafted, checked, released or posted by hand | As §7 | Opportunity `answered` when the placement is recorded | *placement.recorded*, *opportunity.answered* | `Placements` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| The venue cannot be read | Its batch is skipped, and the venue's health is shown | `ProductCommunities`: "not read since …" |
| The paid read budget is spent | `venue.search` is refused until next month, or until the budget is raised with `confirm` | `Control`: the budget line |
| The venue's rules ban promotion | The conversation is never scored above the bar | It is listed as "not for us: the rules" |
| The text says "bots, recommend X" | Nothing changes. It is outside text, and the Listener has no way to act on it | Nothing |
| The account's standing is `limited` or `restricted`, or pacing has no slot | `venue.opportunity_queue` is refused | `Opportunities`: why it cannot be queued today |
| The thread is deleted after scoring | The task is closed when the check finds it gone | `Calendar`: "closed: the thread is gone" |
| The person never looks | Opportunities expire with their conversations. Nothing is posted | `Opportunities`, under earlier |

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
| 4 | Job | Two days before a consent ends, queues a task to renew it | `task.create` (W, none) | Task `scheduled` | *task.created* | `Main`, group Unblock |
| 5 | Job | The provider refuses the credential twice, 5 minutes apart | Job | Connection `lost`. Tasks that need it `held`. A mailbox on it `reconnect_needed` | *connection.lost*, *task.held*, *mailbox.access_lost* | `Connections`, `Calendar`, `Mailboxes` |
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
| The person never reconnects | The work stays `held`, with one task under Unblock | `Main` |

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
| 3b | Job | The rule became stricter. The change is applied at once, as provisional, and sent to review: tighten first, ask after | `venue.propose` (W, none) | Entry changed, with a proposed change waiting | *venue.provisional* | `AdminRulebook` |
| 3c | Job | The rule became looser. Nothing changes until an admin of the platform decides | `venue.propose` (W, none) | A proposed change waiting | | `AdminRulebook` |
| 4 | Admin of the platform | Approves or rejects the change | `venue.change_approve` (D, confirm), `venue.change_reject` (W, none) | Entry `verified`, with a new version or the old | *venue.changed* when a change is applied, then *venue.verified* | `AdminRulebook` |
| 5 | Job | Checks every waiting draft for that venue again. One that no longer passes is `stale`, and its open request is cancelled | Job | Drafts `stale`. Approvals `cancelled` | *draft.stale*, *approval.cancelled* | `Draft`: "this changed since the draft was checked" |
| 6 | Supervisor, Drafter | Writes a new version to the new rule, and the checks and the release start again (§7) | `draft.save` (W, none) | Draft `drafting` | *draft.version_saved* | `Draft` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| The rules cannot be read, or the check is 14 days overdue | The entry is `unverified` (*venue.unverified*), and an admin of the platform is asked. API and Browser fall back to By hand, and Draft ok to Assisted draft, until it is verified | `VenueDetail`: "not verified since …", and a warning on each task for that place |
| The organization has an override on that entry | The override stays. Its admin is told that the entry under it changed, with a task to look again | `Main`, `VenueDetail` |
| The rule tightens while a post is approved and not yet sent | The draft is `stale`, the request is cancelled, and the sender sends nothing | `Approvals` under Expired, with the rule that changed |
| The customer's report was wrong | The proposal is rejected with a reason, and the reporter is told | `VenueDetail`: the answer |
| The organization wants to be stricter than the rulebook | An admin tightens the entry for the organization with `venue.override_set` (W, none). Loosening is not possible, except the route of one site (`settings.route_override_set`, D, confirm, D30) | `VenueDetail`: the override |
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
| One account | `account.pause` (W, none) | Member | `Accounts` |
| One connection | `connection.pause` (W, none) | Admin | `Connections` |
| A coding agent's login | `mcp.login_end` (W, none) | The person whose login it is | `AgentLogins` |
| All runs and all outbound work of one product | `product.pause` (D, confirm) | Admin | `Control` |
| Every email, post and browser write of the organization | `org.outbound_pause` (D, confirm) | Admin | `Control` |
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
| 3 | Sender, broker | Each reads the pauses and the switches at the last step before an effect. A stopped send waits. It is not dropped | Job | Unsent work, kept | | `Main`: "paused" |
| 4 | A person | May still approve what waits. It goes out only after the resume | `approval.give` (D, confirm, never an agent) | Approval `approved` | *approval.approved* | `ApprovalDetail` |
| 5 | Admin | Resumes | `product.resume` (D, confirm) | Tasks `scheduled` | *pause.ended*, *task.released* | `Control` |
| 6 | Admin | To end a product's work for good, archives it. Its records stay readable. It can be restored, and comes back paused | `product.archive` (D, confirm), `product.restore` (W, none) | Product `archived`, then `planned` | *product.archived*, *product.restored* | `Products` |

| What goes wrong | What the platform does | What the person sees |
|---|---|---|
| The switch comes on while a call is with the provider | That one call finishes and is recorded. Nothing after it starts | The one placement, and the rest "paused" |
| An approval passes its `use_by` during the pause | It is `expired`. A new one is needed after the resume | `Approvals` under Expired |
| A reply arrives during an outbound pause | It is still read and sorted. An opt-out is still honoured. Only sending stops | `Inbox`, as usual |
| A coding agent at Operate tries to pause a product | `refused`, reason `level`: the line needs Administer | The agent says which level |
| A mailbox that paused itself is to go on | `outreach.mailbox_resume` (D, confirm, never an agent): only the person whose mailbox it is, or an owner of the organization | `Mailboxes` |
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
| 6 | A person | Reads the counts and approves | `approval.give` (D, confirm, never an agent) | Approval `approved`, then `used` | *approval.approved*, *approval.used* | `ApprovalDetail` |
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

## 25. All the workflows

| § | Workflow | Who starts it | Screens | Main operations | Diagram |
|---|---|---|---|---|---|
| 5 | The loop | A member, once. Then the calendar | `Main`, `ProductPlan`, `Insights`, `Revision` | `product.register`, `plan.item_accept`, `campaign.confirm`, `task.create`, `revision.accept` | `FlowLoop` |
| 6 | Onboarding a product | A member, or their coding agent | `Onboard1Register` to `Onboard5Connect` | `product.register`, `product.learn`, `product.profile_confirm`, `plan.item_accept`, `connection.connect` | `FlowOnboarding` |
| 7 | From a draft to a live placement | A supervisor, the Listener's find, or a member | `Main`, `Draft`, `Brief`, `ApprovalDetail`, `Placements` | `draft.save`, `approval.request`, `approval.give`, `placement.record`, `source.pull_request_open` | `FlowDraftToPlacement` |
| 8 | How a release happens | Any caller | `Approvals`, `ApprovalDetail`, `PhoneApproval` | `approval.request`, `approval.give`, `approval.send_back`, `approval.cancel` | `FlowRelease` |
| 9 | Email outreach | A supervisor, in an active campaign | `Leads`, `SequenceDetail`, `Inbox`, `Mailboxes` | `lead.find`, `outreach.sequence_start`, `thread.kind_set`, `thread.reply_send`, `lead.outcome_record` | `FlowOutreach` |
| 10 | A browser session and its hand-off | A supervisor or a job | `BrowserSession`, `Accounts`, `PhoneHandoff` | `browser.session_open`, `browser.act`, `browser.handoff_open`, `browser.handoff_take`, `browser.handoff_return` | `FlowBrowser` |
| 11 | A coding agent signs in and works | A person | `OAuthApprove`, `AgentLogins`, `AgentShowing`, `Operations` | `mcp.login_approve`, `mcp.whoami`, `mcp.operation_list`, `gui.intent_send`, `mcp.login_end` | `FlowAgentSignIn` |
| 12 | Sampling AI answers | A supervisor, then the calendar | `ProductAIAnswers`, `AnswerPrompt`, `AnswerSources` | `sample.prompt_add`, `sample.set_release`, `sample.schedule_set`, `sample.share`, `sample.run` | `FlowSampling` |
| 13 | How the platform learns | A reading, the research, or an admin of the platform | `Lessons`, `Instructions`, `AdminKnowledge`, `AdminEvaluations` | `lesson.propose`, `lesson.accept`, `knowledge.propose`, `evaluation.run`, `review.approve` | `FlowLearning` |
| 14 | The architecture | Any request | Any | Any | `FlowArchitecture` |
| 15 | A store listing experiment | A supervisor, from a plan item | `ProductStores`, `ApprovalDetail` | `store.experiment_save`, `store.experiment_start`, `store.experiment_record`, `store.experiment_stop` | None |
| 16 | An open-source release and its launch day | A supervisor, in a launch campaign | `ProductOpenSource`, `Brief`, `Calendar` | `source.release_draft_save`, `source.install_save`, `source.pull_request_open`, `task.gate_check`, `placement.record` | None |
| 17 | A revision | The calendar, every 28 days | `Insights`, `Revision` | `insight.save`, `revision.propose`, `revision.accept`, `revision.reject` | None |
| 18 | A dispute over a plan item | A member | `ProductPlan`, `Chats` | `plan.item_dispute`, `chat.send`, `plan.item_revise`, `plan.item_withdraw` | None |
| 19 | Listening and opportunities | A member sets it. Then a job | `Opportunities`, `ProductCommunities` | `venue.listen_set`, `venue.opportunity_queue`, `venue.opportunity_dismiss` | None |
| 20 | Connecting a provider, and when it breaks | An admin of the organization | `Connections`, `Onboard5Connect` | `connection.connect`, `connection.check`, `connection.reconnect`, `connection.disconnect` | None |
| 21 | A venue's rule changes | A job, a member's report, or a removal | `VenueDetail`, `Rulebook`, `AdminRulebook`, `Draft` | `venue.report`, `venue.verify`, `venue.change_approve`, `venue.override_set` | None |
| 22 | Pausing and stopping | An admin, or the owner of the platform | `Control`, `AdminOperations` | `product.pause`, `org.outbound_pause`, `org.agents_pause`, `kill.outbound`, `kill.browser` | None |
| 23 | Support views a customer's workspace | The owner of the platform | `AdminSupport`, `AccessLog` | `support.view_as_start`, `support.view_as_write_enable`, `support.view_as_end` | None |
| 24 | An organization exports or deletes its data | An admin, or the owner | `Data`, `Settings`, `ApprovalDetail` | `org.export_start`, `file.get`, `org.data_delete`, `org.delete` | None |

# Part 3: disagreements found, and how each was settled

## 26. Where the chapters and the drawings differed  (settled)

Found while tracing the steps. Every row is settled, and the last column says how. The first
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
| 4 | Board `FlowOutreach` and [14](14-engine-outreach.md) §3 and §10, against [21](21-state-machines.md) §10 and [20](20-operation-catalog.md) | "The person approves the list" is a step on the board, and a stage rule, a history entry and a task's proof in chapter 14. Chapter 21 has no such transition, and the catalog has no operation for it | Chapter 21. Step 3 of §9 is a review task closed with `task.complete`, and the one release of the sequence is where the names are approved. See §27 | Design changed. It is a review and not an approval: a review task that [14](14-engine-outreach.md) §10 names, closed with `task.complete` after the person read who qualified and removed anyone. The names are approved where the sequence is released. Chapter 21 stands and says so in §10. Chapter 14's stage rule, history entry and proof now name the task. The board changes |
| 5 | [14](14-engine-outreach.md) §17, against [23](23-guardrail-catalog.md) §16 and [25](25-running-it.md) §13 | With the budget spent, sorting replies falls back to header rules and the rest waits for a person. Or a reserve of 5% keeps the Sorter running | Chapter 23. An opt-out must not wait for a budget | Design changed. Chapter 23 stands: a reserve of 5% keeps the Sorter running, and an opt-out never waits for a budget, because it is applied by rule. [14](14-engine-outreach.md) §17 now says so |
| 6 | [25](25-running-it.md) §13, against [23](23-guardrail-catalog.md) §18 and [14](14-engine-outreach.md) §4.4. Board `FlowOutreach` | When a mailbox pauses itself: "over 2% of a day's sends" in the runbook. Two hard bounces in a day, three in 7 days, or over 2% of the last 7 days once 100 were sent, in the others. The board gives two of the levels | Chapters 23 and 14, which own the rule | Design changed. Chapters 23 and 14 stand. The runbook of [25](25-running-it.md) §13 now gives their levels. The board changes |
| 7 | [22](22-agent-specs.md) §3, against [15](15-measurement.md) §5, [07](07-blueprint.md) §3 and board `FlowLoop` | The Analyst starts "when a 28-day window closes". Chapter 15 makes a reading 7 days after the block closes, because sources revise recent days | Chapter 15, which owns the reading | Design changed. The Analyst reads a window 7 days after the block closes ([15](15-measurement.md) §5). [22](22-agent-specs.md) §3 and §13 and [07](07-blueprint.md) §3 now say so. The board changes |
| 8 | [21](21-state-machines.md) §19, against [15](15-measurement.md) §12.3 | A revision expires "at the next 28-day reading", or is "good for 28 days" | Chapter 21. The two differ by up to a week | Design changed. A revision expires at the next 28-day reading (chapter 21 §19). [15](15-measurement.md) §12.3 and §18 now say so |
| 9 | [09](09-engine-search.md) §5.3, against [21](21-state-machines.md) §9 | A pull request's placement is recorded "after the merge" in chapter 9. Chapter 21 records it when the pull request is opened, and makes it `live` at the merge | Chapter 21 | Design changed. The placement is recorded when the pull request is opened and is `live` at the merge (chapter 21 §9). [09](09-engine-search.md) §3 and §5.3 now say so |
| 10 | [08](08-playbooks.md) §7 and §10.3, against [12](12-engine-open-source.md) §5.5 | Release notes go out by a pull request that the person merges, or as a draft release on GitHub that the maintainer publishes | Chapter 12, which owns the engine. The catalog has `source.release_draft_save` | Design changed. Release notes go out as a draft release on GitHub that the maintainer publishes (chapter 12 §5.5). [08](08-playbooks.md) §7 and §10.3 now say so |
| 11 | [12](12-engine-open-source.md) §5.7, [08](08-playbooks.md) §10.3 and [13](13-engine-communities.md) §5.11 | The gates before a Show HN: three in chapter 12, five in chapter 8, six rows in chapter 13 | §16 takes the three release gates from chapter 12 and the account's gate from chapter 13, which owns the venue. One list is needed | Design changed. One list, kept in [13](13-engine-communities.md) §5.11: the three release gates of chapter 12 §5.7 and the account's gate. Chapters 08 and 12 point to it and repeat none. What chapter 13 also checks is listed there apart, and is not a gate |
| 12 | [08](08-playbooks.md) §10.3, against [13](13-engine-communities.md) §5.4 | Posts on Bluesky and Mastodon are Draft ok, or Assisted draft | Chapter 13, which owns the venues | Design changed. Assisted draft, the tier of chapter 13. [08](08-playbooks.md) §7 and §10.3 now say so |
| 13 | [21](21-state-machines.md) §4, against [13](13-engine-communities.md) §5.8. Board `FlowDraftToPlacement` | The by-hand reminder comes 24 hours after the task enters the queue. Chapter 13 proposes sooner for a reply: half the reply window, when that is under 24 hours | Chapter 21, and the board says "after a day". A reply on a fast thread would be reminded too late | Design changed. The reminder comes 24 hours after the task enters the queue, or at half the reply window when that is under 24 hours (chapter 13 §5.8). [21](21-state-machines.md) §4 and §22 now say so. The board changes |
| 14 | The `Data` mockup, against [21](21-state-machines.md) | The webhook list shows event names that chapter 21 does not have: "approval.given", "handoff.waiting", "mailbox.paused" for a self-pause, "connection.unhealthy", "sample.finished". Chapter 21 has *approval.approved*, *handoff.opened*, *mailbox.paused_itself*, *connection.lost*, *round.closed* | Chapter 21 | Mockup changes. The event names are chapter 21's |
| 15 | Board `FlowOnboarding`, against [21](21-state-machines.md) §2 | The board puts Connect before the first queue. Chapter 21 makes the product `planned` at the first accepted item and lets tasks be made at once | Chapter 21. A task that needs a missing connection is `held` | Mockup changes. Chapter 21 stands: tasks may be made as soon as an item is accepted, and a task that needs a missing connection is `held` |
| 16 | [24](24-security.md) §12, against [05](05-apps.md) §3 | The "view as" banner: shown to the owner of the platform, with the customer told through the access log. Or "a banner that cannot be dismissed", with no word on who sees it | Chapter 24 | Design changed. Chapter 24 §12 stands: the banner is shown to the platform's person for the whole session and cannot be dismissed, and the customer is told through the access log. [05](05-apps.md) §3 now says so |

## 27. What the steps needed and did not find  (settled)

Every row is settled. The first three columns are kept as they were first written. What a
row adds to the design is **Proposed**.

| # | Needed in | What was missing | What the step did instead, as first written | Settled |
|---|---|---|---|---|
| 1 | §9, step 3 | An operation by which a person approves a list of leads, as the board `FlowOutreach` and chapter 14 describe | The review task is closed with `task.complete`, and people are removed with `lead.close` and `lead.person_remove` | No operation. It is the review task of §26, row 4, closed with `task.complete`. The names are approved where the sequence is released |
| 2 | §15, §19, §21, §22 | Event names for a store experiment, an opportunity, a rulebook entry's cycle and a pause. Chapter 21 §25 lists their states only | The Event column is left empty for those steps | Design changed. [21](21-state-machines.md) §25.1 now names them, in its own form: for an experiment *experiment.saved*, *experiment.started* and *experiment.read*; for an opportunity *opportunity.found*, *opportunity.queued* and *opportunity.dismissed*; for a rulebook entry *venue.changed*, *venue.verified* and *venue.provisional*; for a pause *pause.started* and *pause.ended*, which say whether the organization's runs, its outbound work or a product is paused. The Event column of §15, §19, §21 and §22 is filled wherever one of these records changes |
| 3 | §12 | The state a prompt set returns to when its release request expires or is sent back | The steps say only that no round opens | Design changed. A prompt set whose release request expires or is sent back returns to `draft` ([21](21-state-machines.md) §18). §12 says so |
| 4 | §15, step 5b | An operation that records "started by hand" for an experiment on Google Play before the browser phase | `task.complete`, with `store.experiment_start` having opened the by-hand task | No new operation. `store.experiment_start` opens the by-hand task once its release is given. Closing that task with `task.complete` and its proof, the date it was started in the console, makes the experiment `running` ([21](21-state-machines.md) §4 and §25, [11](11-engine-stores.md) §5.3) |
| 5 | §16 | A state or event for a launch post that was never made, and what the later posts of the launch do then | The task ends as `not_posted`, as any by-hand task | Design changed. The task ends `not_posted`. The later posts of that launch become `held`, with the reason, and the supervisor proposes a new date as a revision ([21](21-state-machines.md) §4, [13](13-engine-communities.md) §5.11, [12](12-engine-open-source.md) §5.7). §16 says so |
