# 07 — The blueprint

The whole platform on one read: what it is and for whom, what it holds, how the work moves,
what a week and a day look like, what "found" means, what it never does, and where each part is
designed in detail. This file adds almost no mechanism of its own. It joins the first design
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
work. Nothing leaves in a person's name unless a person approved it: either that exact item, or
a standing approval whose scope the item is inside (D59,
[28-running-alone.md](28-running-alone.md) §1). So the platform works for days with nobody
there, stops itself when something is wrong, and reaches the person when it needs them. A
coding agent can do everything the page can, through an MCP connector (D16, D39).

It is built for an organization whose products are good and have no users, and where nobody's
job is discovery. That is the owner's own case: the owner is the first and, until the lawyer's
audit, the only user (D29, D53). It is still designed as a product for other organizations
(D47).

| Who | What they want | How they use it |
|---|---|---|
| A maker or a small team | To be found, without becoming a full-time marketer | One sitting a week of about 15 minutes, and a notice when the platform needs them. The daily queue is optional (§5) |
| The same person, working in a coding agent | To do it without leaving their editor | The MCP connector (§6) |
| A power user | To see and steer how the agents think | Power mode: the agent map, runs, instructions, knowledge (D18) |
| The platform team | To run it, and to set what each organization sees | The admin app (D19, D22) |

What the platform does, in three parts. This split is the release rule (D33, D34, and D59 to
D62, which let the platform work alone), stated for a reader who has not met it yet.

| Part | Contents |
|---|---|
| The platform does it by itself | Learns the product, audits the product's own site, repository and listings, researches, plans, listens for conversations, drafts, collects numbers, proposes revisions. Opens pull requests on the customer's own repository. Writes in the browser outside any signed-in scope, within the guardrails (D26). Releases a post, a reply, an email or a listing change that is inside a standing approval, when all eight checks pass and the second reader agrees (D59, [28](28-running-alone.md) §2.3). Takes a decision that can be undone when nobody answers within the wait the organization set, 24 hours by default (D61). Enters a sign-in code from an authenticator secret in the vault, or one a fixed rule read from the connected mailbox (D62) |
| It waits for a person's approval | What goes out in the person's name and is outside every standing approval, or that a check or the second reader flagged: an email or a sequence, a post or a comment, a store listing change, a browser write inside a signed-in scope. Always for the item, whatever standing approval exists: billing changes, deleting data (D33), the start of a store listing experiment, an answer to a complaint or a hostile message, the first use of a newly connected account, anything a breakpoint catches, and any text a coding agent supplied ([28](28-running-alone.md) §2.2). Merging a pull request stays with the customer |
| Only a person can do it | Hand over a credential, approve an agent's login, enrol a runner, change members and roles, type in a hand-off, give an approval for an item, and give, renew or resume a standing approval (D34, D59). Write and post in a place that wants the maker's own words (D30). This last one is optional work: it blocks nothing (D60) |

Three findings of the research explain this shape. They are restated here because every later
chapter leans on them.

| Finding | Where | What it means for the product |
|---|---|---|
| No product plans across web search, AI answers, app stores, open-source discovery and outreach, and none plans by product type | `competitive_landscape.md` §2 | The plan is built per product type ([08-playbooks.md](08-playbooks.md)), over all surfaces at once |
| The products that send by themselves are the ones with banned accounts. A founder who approved every reply still lost an account through frequency and promotional share | The report, finding 6; `competitive_landscape.md` §1 and §3 | Approval is necessary and not enough. Routes, text tiers and pacing are part of the product, and a standing approval never overrides one of them ([28](28-running-alone.md) §9) |
| Hacker News, Stack Overflow, Lobsters, some subreddits and the main curated lists reject machine-written text. X, LinkedIn, Reddit, Discord and Hacker News have written rules against automating a personal account | The report, findings 4 and 5; `community_launch_playbooks.md` §10 | In those places the platform prepares and the person writes or submits, by default. That work is optional, and the platform plans its unattended effort elsewhere. For Reddit, Hacker News, X replies and Product Hunt an admin may switch on posting as the user for one site, after the screen has shown what the account risks (D60, [28](28-running-alone.md) §3) |

SuperSEO is therefore not a bulk poster, not a rank tracker and not a bulk mailer. It plans
and prepares, and inside a scope a person approved it sends by itself, within the place's
pacing. Where a place wants the maker's own words it keeps the person in the act of speaking.
It records what came of it. The person is a captain, not a crew member: they set the course
once a week, and a day with no person is a normal day ([28](28-running-alone.md)).

## 2. The objects  (tables as in [02](02-data-model.md); the relations are Proposed)

Twenty-one objects carry the product. Each row names the table from
[02-data-model.md](02-data-model.md) §4, who writes it, the operation group from
[01-operations-and-mcp.md](01-operations-and-mcp.md) §2, and the screen where it is seen. The
standing approval is the twenty-first: its table and its group `standing` are those of
[28-running-alone.md](28-running-alone.md) §2.

| Object | What it is | Tables | Who writes it | Group | Seen on |
|---|---|---|---|---|---|
| Organization | A customer. Every customer row belongs to one | `organizations`, `memberships`, `org_settings` | A person. Settings by an admin | `org`, `member`, `settings` | `Settings` |
| Product | One thing to be discovered, with its type and its sources | `products`, `product_sources` | A person registers it. The Learner records what it read from each source | `product`, `source` | `Products`, `ProductOverview` |
| Profile | What the platform understands about the product, versioned, with the questions it still has | `product_profile` | The Learner proposes, a person confirms, the supervisor records | `product` | `Onboard3Profile`, `ProductProfile` |
| Fact sheet and never-say list | The only claims a draft may make, and what is never said. Kept per organization and per product | `facts`, `never_say` | The Learner proposes. A person confirms each fact. No fact is ever confirmed because nobody answered (D61) | `fact` | `ProductProfile` |
| Audience | A defined group of people the product is for | `audiences` | The supervisor proposes, a person confirms. A proposed audience nobody answers within the wait is accepted, if it is inside the budget and needs no new connection or account (D61) | `audience` | `ProductProfile`, `Campaign` |
| Plan | The current plan for one product | `plans` | The supervisor, from the Planner's proposal | `plan` | `ProductPlan` |
| Plan item | One thing worth doing, with its decision record (below) | `plan_items` | The Planner proposes. A person accepts or disputes. An item nobody answers within the wait is accepted, if it is inside the budget and needs no new connection (D61) | `plan` | `Onboard4Plan`, `ProductPlan` |
| Campaign | A plan of action for one product and one audience (D7) | `campaigns` | The supervisor proposes, a person confirms. A proposed campaign nobody answers within the wait is accepted on the same terms as its audience, and that can be undone until its first item has left (D61) | `campaign` | `Campaign` |
| Task | One piece of work in the queue: kind, venue, route, text tier, due date, owner, state | `tasks` | The supervisor: from a plan item, or from a conversation the Listener found | `task`, `queue` | `Main`, `Calendar` |
| Draft | Text for one venue, in versions. Each version names its author: an agent, the person, or the person's coding agent. For a Brief only place it is a brief and holds no prose | `drafts`, `draft_versions`, `guardrail_checks` | The Drafter, the person, a coding agent | `draft` | `Draft`, `Brief` |
| Approval | The yes under which one exact payload leaves. Either a person's, recorded under their own signed-in session, or a row written by the release step for an item inside an active standing approval (`kind = standing`, with `standing_approval_id` and no `decided_by`) | `approvals` | Any caller may ask. Only a person gives one for an item. Platform code writes the standing kind, and no agent can | `approval` | `Approvals`, `ApprovalDetail` |
| Standing approval | A scope a person approves once: one product, one kind from a closed list of eight, one place, account and route, with caps, a budget and an end date. Inside it an item leaves by itself when every check passes and the second reader agrees. It pauses itself on a trip (D59) | `standing_approvals` | Any caller may propose one, make it stricter, pause it or end it. Only a person gives, renews or resumes one | `standing` | `StandingApprovals`, `StandingApprovalDetail`, `WeeklyReview` |
| Placement | What went out: the address, the route, who posted it, when it was seen live, and its one tagged link | `placements`, `links` | The sender, or the person's own report | `placement`, `link` | `Placements` |
| Lead | A person or organization worth writing to (buyer, partner, editor, creator, reviewer, curator, maintainer, contributor), with a stage and a history | `leads`, `lead_events` | The Outreach agent proposes. A person reviews the list, and approves the names where the sequence is released. Under a standing approval of kind `email_first` the person approved the audience rule instead, and new people who match it join without a yes for each | `lead` | `Leads`, `LeadDetail` |
| Thread | A mail conversation with a lead, each reply sorted by kind. A conversation with an agent is a different object, a chat thread (`chat_threads`) | `mail_threads`, `mail_messages` | The mailbox sync. The Sorter classifies | `thread` | `Inbox`, `LeadDetail` |
| Sequence | A short, capped series of emails to a small list. The list is approved by name and released once, or it is filled by the audience rule of a standing approval, inside the same caps | `sequences`, `sequence_steps` | The Outreach agent drafts. A person releases it, or it leaves under a standing approval of kind `email_first` | `outreach` | `Sequences`, `SequenceDetail` |
| Sample | One repeated observation: an AI answer or a search result, with the engine, the setting, the date and whether the product was named | `samples` | A collector | `sample` | `ProductAIAnswers`, `AnswerPrompt` |
| Metric | A collected value with its source, its fetch time and a pointer to the raw response | `metric_sources`, `metric_snapshots` | A collector | `metric` | `Numbers`, `NumberLineage` |
| Insight | Something the numbers show, with its evidence and how sure it is | `insights` | The Analyst | `insight` | `Insights` |
| Revision | A proposed change to a campaign, as a diff a person accepts or rejects | `revisions` | The Analyst proposes. The supervisor applies it after a person accepts, or after the wait when nobody answers (D61). A revision that discards a campaign always waits for a person | `revision` | `Revision`, `WeeklyReview` |
| Lesson | What this organization's results taught, private to it. A change to shared knowledge is a separate proposal in the ledger | `org_lessons`, `learning_proposals`, `knowledge_items` | The supervisor records. A separate grader judges. A lesson that does not rest on text from outside is applied after the wait when nobody reviews it. One that does keeps waiting (D61) | `lesson`, `knowledge` | `Lessons`, `Knowledge`, `WeeklyReview` |

**The decision record** is what makes a plan item more than a to-do. It holds: what is
proposed; why, with dated evidence; what else was considered and rejected; the confidence; the
gate that must be met first; the lead time; the mechanism the item relies on; how we will know
it worked; and the person's effort. A plan item is `proposed`, `accepted`, `running`, `done`,
`disputed` or `withdrawn` ([21-state-machines.md](21-state-machines.md) §3). A disputed item opens a chat thread anchored to it and is never dropped silently.
An item accepted because nobody answered is marked (`defaulted_at`), is listed under "Decided
without you", and can be undone with `decision.undo` ([28](28-running-alone.md) §4).
The fields are those of [02](02-data-model.md) §4, with "mechanism", "how we will know" and
"effort" added here as **new fields** of `plan_items`.

Seven more objects stand around these and are owned by other chapters: the **venue** (`venues`,
one place with its rules, route, text tier and pacing), the **account** (`accounts`, a
connected account with its age and standing), the **connection** (`connections`), the **agent**
and its **runs** (`agents`, `runs`, `run_steps`), the **conversation the Listener found**
(shown on `Opportunities`; [02](02-data-model.md) has no table for it, and
[13-engine-communities.md](13-engine-communities.md) §3 adds `opportunities`), the
**chat thread**, and the **notice** that reaches a person (`notification_rules`,
`notification_prefs`, `notification_deliveries`; [28-running-alone.md](28-running-alone.md)
§8.4).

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
  PROD --> STAND[standing approval<br/>one scope, until a date]
  STAND -. the item is inside it .-> APPR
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
- Every task points back to the plan item that caused it, the conversation it answers, or (for
  setup, repair, and reading tasks) its subject via `record_kind`/`record_id`, and names the
  engine it belongs to (§4). `tasks.plan_item_id` and `tasks.engine` are **new fields**. No task
  exists without a non-empty reason a person can open.
- An approval is for one exact payload: recipient or venue, account, route and final text. Its
  hash is stored, and the sender refuses anything that differs
  ([01](01-operations-and-mcp.md) §3).
- A standing approval does not change that. Every item that leaves under one still gets its
  own approval row with its own hash, so the sender's rule stays one rule: one approval row for
  every item that leaves, and a hash that must match ([28](28-running-alone.md) §2.1). A
  standing approval always ends: after 28 days by default, 90 at most.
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

The column "A person" says what a person may do at each stage. Since D59 to D61 little of it
has to be done on the day: a day with no person is a normal day, and the supervisor never
idles a product because one answer is missing ([28-running-alone.md](28-running-alone.md) §4).
The person's one fixed sitting is the weekly review (§5).

| Stage | A person | The agents and the platform | Written | Seen on |
|---|---|---|---|---|
| 1. Understand | Pastes the links. Picks the type, or lets the Learner propose it. Installs the GitHub App on chosen repositories. Answers about four questions. Confirms the profile, the facts and the never-say list | The Learner reads the links and the code. The Researcher reads the market. The Auditor checks the product's own site, repository and listings. Every file read is written to the access log | `products`, `product_sources`, `product_profile`, `facts`, `never_say`, `audiences` | `Onboard1Register` to `Onboard3Profile`, `ProductProfile`, `Chats` |
| 2. Plan | Accepts or disputes each item, or lets the wait pass: an item inside the budget that needs no new connection is then accepted (D61). Sets the weekly effort they can give | The Planner proposes items from the product type's playbook ([08-playbooks.md](08-playbooks.md)), each with a decision record. It checks every gate and lead time. It plans the unattended effort into channels that run alone, and by-hand work as optional | `plans`, `plan_items` | `Onboard4Plan`, `ProductPlan`, `Calendar` |
| 3. Campaigns | Confirms each audience and its venues, or lets the wait pass: a proposed campaign or audience inside the budget that needs no new connection or account is then accepted, and can be undone until its first item has left (D61). Connects what the plan needs. Says how much the platform should do alone: gives or declines each standing approval that is offered | The supervisor groups accepted items into one campaign per audience and schedules tasks so that gates and lead times hold. It proposes a standing approval for each place the plan uses that can run alone, with three example drafts (`standing.propose`). Nothing is switched on without the person's yes. The orchestrator shares the budget across products | `campaigns`, `tasks`, `links`, `standing_approvals` | `Campaign`, `Onboard5Connect`, `StandingApprovalDetail`, `ProductAssets` |
| 4. Daily queue | Nothing, on a day with nobody there. When they come: the queue in three groups. Approve: what is outside every standing approval, or was held. Post by hand (optional). Would move faster with you: hand-offs, questions, merges | The Listener finds conversations and scores them. The Drafter writes a draft, or a brief where the place wants the person's own words. Every version passes the eight checks, the Reviewer last. For an item inside a standing approval a second reader from the other provider then reads it (`reviewer.second`), and the release step lets it leave or makes it an ordinary request that says why. The Operator drives a browser session where a task needs one, and the broker enters a sign-in code where the account allows it (D62) | `tasks`, `drafts`, `draft_versions`, `guardrail_checks`, `approvals` | `Main`, `Draft`, `Brief`, `Approvals`, `ApprovalDetail`, `StandingApprovals`, `Opportunities` |
| 5. Follow through | Posts what goes by hand, if they choose to, and says so. Answers replies. Releases the reply drafts that no standing approval covers | The sender sends by the venue's route after the approval, a person's or one under a standing approval. The Listener checks the post is live. The notifier reaches the person by urgency: `stop`, `needs_you` or `fyi` ([28](28-running-alone.md) §8). The Sorter classifies each reply. An unsubscribe is applied with nobody's help. A removed post, a complaint or an account warning pauses the standing approval it came from | `placements`, `lead_events`, `mail_threads`, `mail_messages`, `suppression`, `notification_deliveries` | `Placements`, `Inbox`, `Leads`, `LeadDetail`, `SequenceDetail` |
| 6. Measure | Reads. Connects a source that is missing | Collectors fetch on schedules, with no model. The Analyst turns numbers into insights for each 28-day block, in a reading made 7 days after the block closes so that the sources have settled ([15-measurement.md](15-measurement.md) §5). It counts mechanisms first when numbers are small | `metric_snapshots`, `samples`, `insights` | `Numbers`, `ProductNumbers`, `NumberLineage`, `Insights` |
| 7. Revise | In the weekly review: reads what went out by itself and how it did, undoes what was decided without them if they disagree, renews or gives standing approvals. Accepts or rejects each revision. Pins or vetoes a tactic | The Analyst proposes revisions. The supervisor applies an accepted one, or one nobody answered within the wait (D61). What was learned is written as a lesson, and a proposal to change shared knowledge enters the ledger. The supervisor proposes a standing approval when a person has approved the same kind of item as written several times | `revisions`, `org_lessons`, `learning_proposals` | `WeeklyReview`, `Revision`, `Lessons`, `Knowledge` |

The whole loop is drawn on `FlowLoop`, registering a product on `FlowOnboarding`, and stages 4
and 5 on `FlowDraftToPlacement`. One item that leaves with nobody there, and how a standing
approval stops itself, is drawn on `FlowRunsAlone`. Reaching the person is drawn on
`FlowNotice`.

What happens when a stage cannot finish:

| Stage | What goes wrong | What the platform does |
|---|---|---|
| Understand | A link cannot be fetched | It tries the browser. If that fails too, the source is marked unread with the reason, and the Learner asks for another link |
| Understand | The person does not answer a question | The profile stays proposed. No draft waits: each is written without the claim, and the queue says which (`Main`: "2 drafts went on without a price"). The question stays open as a `needs_you` notice. No fact is ever confirmed by default (D61) |
| Plan | A gate cannot be checked, such as an account's standing on a site with no API | The item is proposed as blocked, with "unknown" as the reason, and a task asks the person to look |
| Plan | A person disputes an item | A chat thread opens with the item loaded. The Planner revises it or the item stays disputed. It never becomes a task |
| Plan | Nobody answers a proposed item | After the wait (`default_wait_hours`, 24 by default) it is accepted, if it is inside the budget and needs no new connection. It is listed under "Decided without you" with Undo. Any other item keeps waiting, and the rest of the plan goes on (D61) |
| Campaigns | A connection the plan needs is missing | The plan is still made. Tasks that need the connection wait, and numbers from it read "not connected" |
| Campaigns | Nobody confirms a proposed campaign or its audience | After the wait both are accepted, if they are inside the budget and need no new connection or account. They are listed under "Decided without you", with Undo until the campaign's first item has left. Any other keeps waiting, and the rest goes on (D61, [28](28-running-alone.md) §4) |
| Daily queue | A check flags a draft | The draft goes back to the Drafter with the flag. After two rounds it goes to the person with the flag shown (`Draft`). Inside a standing approval, an item that fails a check or that the second reader refuses becomes an ordinary approval request that says why. Three in a row pause that standing approval (`sent_back`) |
| Daily queue | A standing approval trips | It pauses itself and a `stop` notice goes out at once. Only a person resumes it. Its items wait as ordinary requests, and everything outside it goes on ([28](28-running-alone.md) §2.4) |
| Daily queue | A cap of a standing approval is full | The item waits for tomorrow, not for a person |
| Daily queue | A hand-off is not taken | After 60 minutes the session closes and the task is tried again later, at most 3 times. Then it waits for a person and nudges like any `stop` |
| Daily queue | The day's model budget is spent | Runs stop and say so ([03](03-agents.md) §4). The queue shows what was not prepared. Nothing already approved is held back |
| Follow through | A by-hand post is not reported | It is optional work and blocks nothing. One reminder, as an `fyi` notice in the app and the digest, never a push. Then the Listener looks for it. If the conversation has gone stale the task closes as `not_posted`, and the supervisor plans around it |
| Follow through | A provider refuses a send | The placement is not recorded, the approval stays valid for the same payload, and the task returns to the queue with the provider's reason |
| Measure | A collector fails or a number is missing | The last good value stays, with its date. The gap is shown as a gap, never filled in. A source that loses data if left, such as GitHub traffic after 14 days, raises an alert on the first missed day |
| Revise | The numbers are too few to judge | The insight says so and reports which mechanisms fired (`Insights`: "too few numbers to tell") |

What keeps the loop going with nobody there. These parts exist once, for every engine. Each is
a job in the `worker` service ([00-overview.md](00-overview.md) §3,
[25-running-it.md](25-running-it.md) §2), and none is an agent. The rules are those of
[28-running-alone.md](28-running-alone.md).

| Part | What it does | Where it runs |
|---|---|---|
| The release step | For an item inside an active standing approval: checks the scope, the eight checks, the second reader's answer, the caps and the budget, the breakpoints and the pauses, and who wrote the text. It then writes the item's approval row (`kind = standing`) or makes an ordinary request that says why. Code, with no model | The pipeline of the route that asks for the release, in the `api` and in the `worker` |
| The second reader | The model task `reviewer.second`: a model from the other provider than the one that wrote the text reads it with a clean context. It is not a ninth check | A standalone worker job (`release.second_reader`), not an agent run step |
| The notifier | Turns events into in-app notices, push and email, by urgency, with nudges, the backup person and the digest. Job kinds `notify.send`, `notify.nudge`, `notify.digest`. Every notice sent is a row of `notification_deliveries` | The `worker`, fed by the event hub |
| The platform's own mail | Notices, the digest and the weekly review's email go through Brevo, the service that already sends sign-in links. It has nothing to do with the outreach mailbox | An outside service, called by the `worker` ([25](25-running-it.md) §4) |
| Push | The phone app's own push service, which is Expo's push service for the iOS and Android builds, and web push in a desktop browser where the person allowed it | Outside services, called by the `worker` |
| "Runs alone until" | The job kind `runway.compute` works out until when the planned outward work can go on if no person does anything. It gives a date to each stream, which is one kind of planned outward work of one product in one place. A product's date is the earliest among its running streams. The organization has two dates: its first stop, the earliest among its products, and the date it runs alone until, the latest of them ([28](28-running-alone.md) §6). The job runs after any event that can move a date, and once a day. Read with `queue.runway_get` | The `worker` |
| Decisions taken after a wait | The one-a-minute sweep job of [21-state-machines.md](21-state-machines.md) §1 finds each waiting decision whose `answer_by` has passed and queues the job kind `decision.default` for it: it takes the `default_action` if the decision can be undone, and writes the event `decision.defaulted` | The `worker` ([21](21-state-machines.md) §28) |
| Standing approvals that end | The same sweep queues the job kind `standing.expire`: it raises the event `standing.ending_soon` 3 days before a standing approval's `ends_at`, and ends it on that date. Nothing renews one by default | The `worker` ([21](21-state-machines.md) §28) |
| Sign-in codes | The browser broker computes an authenticator code from the vault entry and types it. A fixed rule with no model reads an emailed code from the connected mailbox and hands it to the broker. No agent and no screen sees a code | The `browser broker`, or the runner where the profile lives. The mailbox rule runs in the `api` broker handler (`services/api/src/browser/reports.ts`) |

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
| The queue | `tasks`, read through `queue` and the tool `superseo_queue`. One list per person per day, in three groups: Approve, Post by hand (optional), Would move faster with you (`approve`, `post_by_hand`, `unblock`). `queue.runway_get` says until when each product runs alone, and for the organization its first stop and the date it runs alone until | An engine never has a queue of its own. A store review reply and a forum answer sit in the same list with the same time estimate. No item in it stops the rest |
| The draft and its eight checks | `drafts`, `draft_versions`, `guardrail_checks`. The checks run in the order of [03](03-agents.md) §5: text tier, fact sheet, never say, mechanical rules, rulebook, pacing, near duplicate, Reviewer | A store listing, an email, a release note and a forum answer pass the same checks. An engine adds mechanical rules, never a second pipeline. For a standing release the second reader follows the eight: "8 of 8, and the second reader agreed" |
| The rulebook | `venues`. Every place text can go is a venue with a route, a text tier and pacing: a subreddit, a store listing, a review reply box, the customer's own repository, an inbox | Route and text tier are looked up, never decided by an agent in the moment |
| The approval | `approvals`, with the three strengths `none`, `confirm`, `person` (D33). A `person` release is met by a person's yes for the item, or by a standing approval the item is inside (D59) | There is one approval screen and one notifier for all engines |
| The standing approval | `standing_approvals`, with one closed list of eight kinds ([28](28-running-alone.md) §2.2) | An engine never has a rule of its own for sending alone. Its catalog of tasks says which kind covers each task, or that none can |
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

## 5. A week for the person: one sitting, and days that need nobody  (Proposed; the minutes are Assumed)

The person is a captain, not a crew member. They set the course once a week, the platform
works for days, and it reaches them when it needs them ([28-running-alone.md](28-running-alone.md)
§7 and §8). So this section has two parts: the one sitting that is asked of the person, and a
day on which they choose to look in.

**The weekly review, about 15 minutes.** Dana's review day is Monday. On Monday 11 January 2027
she opened `WeeklyReview` at 08:16 and closed it at 08:30: 14 minutes, for the week of 4 to 10
January.

| In this order | What Dana read | What she did |
|---|---|---|
| What went out by itself | 16 items under four standing approvals: 3 replies and weekly notes on Bluesky and 3 on Mastodon for hopsesh, 8 replies to reviews of 4 and 5 stars for Pad on Google Play, 2 posts on X for Pad. Every item is listed, each with "8 of 8, and the second reader agreed" | Opened three for a closer look |
| How it did | Clicks, replies and what was seen live, for each standing approval | Read |
| Held for you | Items that were inside a scope and still waited for her: a check flagged them, or the second reader disagreed. Each says why | Read why each was held |
| Decided without you | 4 decisions the platform took after the wait of 24 hours: two plan items for Pad accepted on Saturday, a revision of the hopsesh launch campaign accepted on Sunday, one lesson applied on Sunday. Each with Undo | Undid none |
| Standing approvals | Three active, ending Mon 1 Feb and Thu 4 Feb. One paused: Mastodon for hopsesh paused itself on Sat 9 Jan at 16:40, because the instance's moderators removed that day's weekly note as advertising (`removed`) | At 08:21 chose "Leave it until Thu 14 Jan" for the paused one. The nudges stopped, and every screen that shows it says who left it and until when |
| Open questions, and optional things only she can do | Questions the supervisors asked, and the by-hand posts of the coming week with their briefs | Noted Thursday's Show HN |
| Runs alone until | "Runs alone until Mon 1 Feb", when three standing approvals end | Closed the review (`weekly.close`) |

Between two reviews the platform does not wait for her. What it cannot do alone it asks for
with a notice, and it says until when it can go on without the answer.

**A day she looks in: Tuesday 12 January 2027.** `Main` no longer leads with a count of chores.
It leads with "Runs alone until Mon 1 Feb" and "First stop: Thu 14 Jan", when wave one's last
emails go and MrFix's email outreach stops, unless wave two is approved or the standing
approval proposed with it is given. Then "Went out by itself": 4 items on Monday, 3 replies to
reviews and 1 reply on Bluesky. Then the queue: nine things, about 35 minutes if she does all
of them. None of the nine stops the rest. The minutes are the estimates shown on each task.
They are a design target, to be replaced by measured times once the queue is used (phase 2 in
[06-phases.md](06-phases.md)).

| # | Min | What Dana does | What was prepared, and why it waits for her | What happens next | Seen on |
|---|---|---|---|---|---|
| | | **Approve: three requests that no standing approval covers** | | | |
| 1 | 6 | Reads the first email in full, skims steps 2 and 3, checks the first rows of the list. Presses Approve and start. Or reads the standing approval that was proposed with it, and gives that | Wave two of a sequence: 38 more Nordic architecture studios, 3 steps over 9 days for each, at most 12 new studios a day, in the recipients' working hours. Each studio carries the public reason it was chosen. The eight checks passed, and the mailbox is healthy. It waits because no standing approval covers first emails yet. The MrFix supervisor proposed one with the request: first emails to new Nordic studios of 3 to 20 people found by the same rule, at most 12 new people a day, from `dana@reach.codonic.dev`, until Mon 8 Feb, budget $12 | The approval is bound to this text and this list by its hash. Sending starts inside the caps. A reply, an unsubscribe or a bounce stops the sequence for that person. Any change to the text needs a new approval. If she gives the standing approval, later studios that match the rule are written to with no new yes, and the first stop moves from Thu 14 Jan to Mon 1 Feb | `ApprovalDetail`, `StandingApprovalDetail` |
| 2 | 2 | Reads a LinkedIn post for MrFix and approves it | A draft at text tier Draft ok, 8 of 8 checks passed, route API, with its tagged link. It waits because it goes on Dana's personal profile, where she keeps a yes for each post | It is posted through LinkedIn's API. The placement is recorded. LinkedIn gives an app no way to read results back, so the proof is the clicks on the tagged link | `Draft`, `Approvals` |
| 3 | 4 | Compares Pad's new Google Play short description with the current one, and approves the listing experiment that tests it | The experiment: the short description only, for 50% of visitors, for 14 days from Monday 18 January. Its route is Browser, signed in, because Play Console has no API for an experiment. It waits because the start of a listing experiment is never under a standing approval | What is set up is exactly what she saw. The experiment already running, on the first screenshot, is read on Friday, at day 14 and not before | `Approvals`, `ProductStores` |
| | | **Post by hand (optional): these places want a person, and nothing waits on them** | | | |
| 4 | 5 | Writes an answer in her own words to a question in a tablet community (r/ipad in the mockups), posts it herself, presses "I posted it" | The thread, why it fits (fit 86), the points to make, the community's rule that she says she makes Pad, and the pacing: 1 of 2 posts allowed there this week. Text tier Assisted draft. "Posts as you" is off for Reddit at Codonic (D60) | The placement is recorded with the address. The Listener checks that it is live and reports any replies worth an answer, which the supervisor queues | `Main`, `PhonePostByHand` |
| 5 | 10 | Reads the brief for Thursday's Show HN for hopsesh 0.9 and starts her own text | A brief and no prose, because Hacker News is Brief only: the facts she may use, the structure that works there, the best window, what not to do, and the gates with their state | On Thursday she posts after the release is tagged. The Listener then watches the thread. If she does not post, the task ends as `not_posted` and the supervisor plans around it | `Brief` |
| 6 | 3 | Rewrites a suggested reply to a maker's comment on Pad's Product Hunt page and posts it | An assisted draft and the page to open | As row 4 | `Main` |
| | | **Would move faster with you** | | | |
| 7 | 1 | Opens the live view of a paused browser session, types the code Google sent to her phone by SMS, hands the session back | The session was held at 09:40, when Play Console asked for a code by SMS. Only she can read it, so it is a hand-off (D62). The same account's authenticator codes never reach her: the broker has typed 6 of them from the vault with nobody there. No agent sees a code | The collector reads the numbers that exist only on the console screen. A hand-off nobody takes in 60 minutes closes, and the task is tried again later, at most 3 times | `BrowserSession`, `PhoneHandoff` |
| 8 | 1 | Answers the MrFix supervisor's question: is the price per seat public? | The question, asked at 09:37. Nothing waited on it: two drafts went on without a price | The supervisor saves the answer as a note on the product, which Dana can edit. Later drafts may say the price once it is a confirmed fact. No fact is confirmed by default | `Chats` |
| 9 | 3 | Reads a pull request on the Codonic site and merges it | One new comparison page for tablet-as-pen-display apps and two internal links. The supervisor opened the pull request by itself | Merging is hers. After the merge the Auditor checks that the page is indexed | `Main` |

A fourth request is in `Approvals` and is not due today: the Bluesky and Mastodon posts for
hopsesh 0.9, which go out on Thursday after the tag. They were written by Dana's coding agent,
so no standing approval covers them ([28](28-running-alone.md) §2.2).

What she did not do: read 14 new threads, score them, draft, check every claim against the
fact sheet, collect yesterday's numbers from every connected source, approve the 20 texts that
went out by themselves since Monday 4 January, or remember that Apple's report files are
deleted after 35 days. Those ran overnight for $1.84 of a $6.00 daily budget.

If she does nothing today, the platform goes on. Replies to reviews, posts on Bluesky and posts
on X keep leaving under their standing approvals, each after its eight checks and the second
reader. Wave one's last emails go as approved. The three requests wait: each is in the digest
while it waits, with one nudge 24 hours before it expires, and a request expires after 7 days
by default. A request for one item is never decided for her (except the later/renewed
`prompt_set` version exception in [28-running-alone.md](28-running-alone.md) §4). A by-hand task is offered once
more, in the app and the digest, and closes as `not_posted` when its conversation goes stale.
The hand-off closes after 60 minutes and its task is tried again later. The question stays
open, and drafts go on without the claim.

If she does nothing all week, one thing stops: MrFix's email outreach, on Thursday. The
platform says so before it happens. When that stream's date, which is MrFix's own "runs
alone" date, is less than 2 days away (`runway.low`), a `stop` notice that names the stream
goes out in the app, by push and by email, whatever her quiet
hours, with nudges after 1 hour and 4 hours and then once a day. After 4 hours it also goes to
Omar Haddad, the backup person. She can answer "Leave it until" a date, and the nudges stop
until then ([28](28-running-alone.md) §8).

The same queue on the phone is `PhoneToday`, which also opens with "Runs alone until". An
approval for one item can be given from a push notification after the phone's own unlock, and
it shows the exact payload first ([05-apps.md](05-apps.md) §6). A standing approval is given
only on its own page, `StandingApprovalDetail`. Nothing is approved inside an email or by a
link alone.

## 6. The same day for a coding agent  (tools Decided, D32 to D44; the walk-through Proposed)

Dana works in her editor, in the Codonic site's repository. Her coding agent holds an agent
login at level Operate, bound to Codonic, approved once on `OAuthApprove` and renewed every 30
days (D40, D41). It calls the tools of [01-operations-and-mcp.md](01-operations-and-mcp.md) §6.
Every tool call ends in the same route the page calls, as Dana, at the lower of the login's
level and her role today.

| # | Dana says | The agent calls | The server answers | What stays with Dana |
|---|---|---|---|---|
| 0 | "What does SuperSEO need from me today?" | `superseo_overview`, then `superseo_read` with `queue.runway_get`, then `superseo_queue` | Who it is and its level. That Codonic runs alone until Mon 1 Feb, and that the first stop is MrFix's email on Thu 14 Jan, with what would move it. Nine tasks, none of which stops the rest, each with its draft or brief, the venue's rules and a link | Nothing yet |
| 1 | "Show me the sequence" | `superseo_read` with `approval.get` | The exact payload: three steps, 38 recipients, the caps | The approval. An agent cannot give one (D34). The answer carries the link to `ApprovalDetail`, and `superseo_gui_show` can bring her open tab there. The standing approval proposed with it is hers to give too: the agent can read it (`standing.get`, `standing.preview`) and show her `StandingApprovalDetail`, and `standing.give` is never an agent's |
| 2 | "Tighten the LinkedIn post and send it for approval" | `superseo_guide` for LinkedIn and the fact sheet. `superseo_draft_save` as a dry run, then the save. `superseo_release_request`. `superseo_wait` | The dry run returns what the checks flag. The save is a new version whose author is "Dana's coding agent". The release answers `pending_approval` with an id and a link. It would do so under any standing approval: text that a coding agent supplied always needs a yes for the item ([28](28-running-alone.md) §2.2). `superseo_wait` holds up to 50 seconds and returns the state | The approval, in the app or from the phone notification. Then the platform posts it through LinkedIn's API |
| 3 | "What changes in the Play listing?" | `superseo_read` with `draft.get` | Both versions of the short description, and the screenshots through `superseo_file` | The approval |
| 4 | "Help me answer the tablet thread" | `superseo_queue` for the task, `superseo_guide` for the community | The thread as labelled outside text, the points to make, the rule sheet, the pacing left | The words and the posting. On an Assisted draft place a coding agent's version counts as a suggestion, like the Drafter's: the text tier check still asks for the person's own rewrite (**Proposed**, and chapter 23 holds the check). After she posts, the agent calls `superseo_placement_record` with the address |
| 5 | "Draft the Show HN" | `superseo_draft_save` | A refusal (`text_tier`): this place is Brief only, the platform holds no prose for it; the agent reads any existing brief with `draft.get` | The whole text. The agent can read her the brief |
| 6 | As row 4 | | | |
| 7 | "Deal with the Play Console code" | `superseo_read` with `browser.session_get` | The session's state: held for a hand-off. Typing into it is refused, with the reason and the link to the live view | The code, typed in the live view. It came by SMS, so it is hers. A code from the account's authenticator would not have reached her or the agent: the broker types it (D62) |
| 8 | "Answer the MrFix supervisor's question about the price" | `superseo_ask` | The supervisor's reply and the note it saved. No draft had waited: two went on without a price | Confirming the fact, if later drafts are to say the price |
| 9 | "Review the comparison page" | Nothing in SuperSEO. The agent has the repository: it checks out the branch, builds the site and reads the diff | | The merge, on GitHub |

More that the agent can do on the same day, none of which is on the queue:

| Dana says | The agent calls | Release |
|---|---|---|
| "Sample the AI answers for MrFix now" | `superseo_act` with `sample.run` and `confirm: true`, after telling her the cost (about $3.10 on `ProductAIAnswers`) | `confirm`: a paid collection that stays inside the platform |
| "Why was that draft flagged?" | `superseo_trace` for the run, at the organization's observability level | `none` |
| "Export this window's numbers" | `superseo_write` with the export operation, then `superseo_file` | `none`: exporting is an ordinary operation (D34) |
| "Tell me when a lead replies" | `superseo_watch` from its cursor | `none` |
| "Send the reply the Drafter wrote under our Bluesky note" | `superseo_release_request` | `person`, met by the standing approval for hopsesh on Bluesky. The text is the platform's own, the thread is under hopsesh's own post, and the item is inside the scope, so the answer is `released` with `released_under`, once the eight checks pass and the second reader agrees. Nobody is asked |
| "What did you decide without me this week?" | `superseo_read` with `decision.list`, and `superseo_write` with `decision.undo` for one she disagrees with | `none` |
| "Hold the X posts for a while" | `superseo_write` with `standing.pause` | `none`. Any caller may make a standing approval stricter or stop it. Resuming it is Dana's, on `StandingApprovalDetail` |

What the agent's answers look like. This is an illustration, and the exact shapes are in
chapter 20.

```
superseo_release_request { draft, version }
→ status: pending_approval
  approval: <id>
  link: the approval page, opened under Dana's own session
  show: { result: the Approvals screen with this request selected, link: the same address }

superseo_release_request { draft, version }      the platform's own text, inside a standing approval
→ status: released
  released_under: <the standing approval's id>
  show: { result: the placement, link: its address }
```

How Dana sees the agent's work: every answer carries `show.while`, `show.result` and
`show.link`. With her tab open and the showing level at `checkpoints` (D44), the agent brings
the page to the draft it saved and marks what it changed. The agent bar names it and cannot be
closed (`AgentShowing`). Stop pauses the showing and the work goes on (D43). Showing never
blocks the work, and an approval is never given through the page by an agent.

What does not change when the agent does the work: the eight checks, the release rule, the
pacing, the audit row (it reads "Dana Reyes via MCP" with the client's name) and the access
log (`AccessLog`). What is left for Dana, if she wants the day to move faster, is three
approvals of exact payloads, three optional texts in her own words, one code and one merge.
None of them stops the rest.

**Assumed:** how each MCP client behaves on `pending_approval` and on a held `superseo_wait`
differs, and is the fourth test in [06-phases.md](06-phases.md) §1. An agent that runs with
nobody present gets `released` for the platform's own text inside a standing approval, and
leaves every other request pending. Those are on `Approvals` and in the digest, and each is
nudged once, 24 hours before it expires.

The sign-in and the pairing with the open tab are drawn on `FlowAgentSignIn`, the release on
`FlowRelease`, a release with nobody there on `FlowRunsAlone`, and the same call from a button
on `ShowTheCall`.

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
([03](03-agents.md) §5 and §6). Decisions 59 to 62 changed six rows and added three. A
standing approval is a person's approval too, so the first row still holds
([28-running-alone.md](28-running-alone.md) §1 and §9).

| The product never | From | Held by |
|---|---|---|
| Sends, posts or submits text in a person's name unless a person approved it: that exact item, or a standing approval whose scope the item is inside | D8, D28, D33, D59 | Release `person`, one approval row for every item that leaves, and the payload hash the sender checks |
| Takes an approval from an agent, from a prompt inside a coding agent, or from a script. Lets an agent give, widen, renew or resume a standing approval | D33, D34, D59 | Approvals of both kinds exist only under a person's own signed-in session. `approval.give`, `standing.give`, `standing.renew` and `standing.resume` are `agents: never` |
| Lets a standing approval cover a billing change, deleting data, the start of a store listing experiment, an answer to a complaint or a hostile message, the first use of a newly connected account, anything a breakpoint catches, or text that a coding agent supplied | D59 | The closed list of kinds, and the release step ([28](28-running-alone.md) §2.2 and §2.3) |
| Lets a standing approval override a check, a cap, pacing, a pause or a breakpoint, or run without an end date | D59 | The release step. An end date of 90 days at most. The eight trips |
| Takes by default a decision that cannot be undone or that costs money beyond the budget. Confirms a fact because nobody answered | D61 | The table of [28](28-running-alone.md) §4 |
| Automates the submit on a by-hand site of its own accord. On X replies, Reddit, Hacker News, Product Hunt and chat communities the route is By hand. For the first four an admin may switch on "Let the platform post here as me" for one site and one account, after the screen has shown what the account risks. Each post then still needs a yes for the item or a standing approval of kind `browser_post`, at half the rulebook's pace and at most one post a day. Only an organization's admin can override a site's route (D30) | D30, D60 | The route in the rulebook, and `venue.autopost_set` |
| Writes prose for a place that wants the maker's own words, unless the admin's switch of the row above is on for that place | D46, finding 5, D60 | Text tier Brief only: the Drafter produces facts, structure and timing |
| Posts the same or nearly the same text in two communities | The owner's rules | The near-duplicate check |
| Hides that the author is the maker | The owner's rules | The rulebook check |
| Sends mass mail. A sequence is a small, capped list: approved by hand and released once, or filled by the audience rule of a standing approval inside the same caps | The owner's rules, D15, D59 | Caps on the sequence, the mailbox's cap, the pacing check |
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
| Shows a sign-in code or an authenticator secret to an agent, on a screen, in a log or in a trace. The broker types a code it computed from the vault, or one that a fixed rule with no model read from the connected mailbox. A code by SMS, a CAPTCHA, a device approval and a passkey prompt go to the person | D62, which replaces the last sentence of D48 | The broker, the write-only vault entry `totp_seed`, the mailbox rule, and the hand-off |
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

The mockups have 87 screens in 12 groups, 79 for a desktop window and 8 for a phone, and 12
workflow diagrams in a thirteenth group. Three notice boards, `EmailStop`, `EmailNeedsYou` and
`EmailDigest`, show the emails the notifier sends. They are not app screens. Every one is
named below at least once. [05-apps.md](05-apps.md) §2 lists the areas of the main app. The
mockups split several of those and add `Calendar`, `Opportunities`, `Sequences`, `Mailboxes`,
`NumberLineage`, `Lessons`, `VenueDetail`, `Operations`, `AccessLog`, `CommandPalette` and
`Notifications`. Chapter [28](28-running-alone.md) added three screens, `WeeklyReview`,
`StandingApprovals` and `StandingApprovalDetail`, the three notice boards, and two diagrams,
`FlowRunsAlone` and `FlowNotice`. Chapters [18a](18a-screens-product-work.md) and
[18b](18b-screens-control-and-admin.md) are the authority for screens.

By stage of the loop:

| Stage | Screens |
|---|---|
| Before the loop | `SignIn`, `Products` |
| Understand | `Onboard1Register`, `Onboard2Learning`, `Onboard3Profile`, `ProductProfile`, `Chats` |
| Plan | `Onboard4Plan`, `ProductPlan`, `Calendar` |
| Campaigns | `Onboard5Connect`, `Campaign`, `ProductOverview`, `ProductAssets`, `Diagrams`, `StandingApprovalDetail` |
| Daily queue | `Main`, `Draft`, `Brief`, `Approvals`, `ApprovalDetail`, `StandingApprovals`, `CommandPalette` |
| Follow through | `Placements`, `Inbox`, `Opportunities`, `Notifications` |
| Measure | `Numbers`, `ProductNumbers`, `NumberLineage`, `Insights` |
| Revise | `WeeklyReview`, `Revision`, `Lessons`, `Knowledge` |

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
| Running alone ([28](28-running-alone.md)) | `WeeklyReview`, `StandingApprovals`, `StandingApprovalDetail`, and "Runs alone until" on `Main` and `PhoneToday` |
| Reaching the person ([28](28-running-alone.md) §8) | `Notifications`, `PhoneNotifications`, and the notice boards `EmailStop`, `EmailNeedsYou`, `EmailDigest` |
| A coding agent works here too ([01](01-operations-and-mcp.md)) | `AgentLogins`, `OAuthApprove`, `Operations`, `AccessLog`, `CommandPalette`, `AgentShowing`, `ShowTheCall` |
| The admin app: running the platform ([05](05-apps.md) §3) | `AdminOperations`, `AdminCustomers`, `AdminAbuse`, `AdminSupport`, `AdminRecords`, `AdminRunners`, `AdminConnectors` |
| The admin app: models, instructions, knowledge | `AdminAI`, `AdminRoutes`, `AdminEvaluations`, `AdminInstructions`, `AdminKnowledge`, `AdminRulebook` |
| The phone: queue, approvals, hand-offs, replies, status (D36) | `PhoneToday`, `PhoneApproval`, `PhoneHandoff`, `PhonePostByHand`, `PhoneInbox`, `PhoneReply`, `PhoneStatus`, `PhoneNotifications` |
| Diagrams of how the work moves | `FlowLoop`, `FlowOnboarding`, `FlowDraftToPlacement`, `FlowRelease`, `FlowOutreach`, `FlowRunsAlone` |
| Diagrams of how the system does it | `FlowBrowser`, `FlowAgentSignIn`, `FlowSampling`, `FlowLearning`, `FlowArchitecture`, `FlowNotice` |

## 10. Index of the design chapters

| # | Chapter | What it settles |
|---|---|---|
| 00 | [Overview](00-overview.md) | The seven rules, the stack, the services, hosting, where each requirement is met |
| 01 | [Operations and the MCP servers](01-operations-and-mcp.md) | The one pipeline, the registry, the three strengths of release, the two servers, tools, sign-in, showing the work |
| 02 | [Data model](02-data-model.md) | Tenancy, roles, walls and the tables |
| 03 | [Agents](03-agents.md) | The three levels, the subagent types, runs, the eight checks and the second reader, the release rule, learning, models and routes |
| 04 | [Connections and the browser](04-connections-and-browser.md) | Each provider, the route of a post, collectors, email, the browser, sign-in codes, the runner |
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
| 28 | [Running alone](28-running-alone.md) | How the platform works for days with no person: standing approvals, decisions taken after a wait, sign-in codes, "runs alone until", the weekly review, and the notices that reach the person. Where an earlier chapter says a person releases every item, this one holds (D59 to D62) |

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
| A connection loses its credential, for example after a password change | Sending and collecting on it pause. A "reconnect" task is queued and a `stop` notice goes out. Only a person can reconnect (D34). A connection or a sign-in that is known to lapse on a date is counted in "Runs alone until", so the person is told before it lapses | `Main`, `Connections`, a notification |
| A number is missing or late | The last value stays with its date. The gap is shown. No insight is drawn across a gap | `Numbers`, `NumberLineage` |
| A person does not answer | The rest goes on. What is inside a standing approval keeps leaving. A decision that can be undone is taken after the wait, 24 hours by default, and listed under "Decided without you" with Undo (D61). A request for one item is never decided for the person: it expires after 7 days (except the later/renewed `prompt_set` version default-release rule of [28-running-alone.md](28-running-alone.md) §4). By-hand tasks close as `not_posted`. A question stays open and drafts go on without the claim. Nothing is guessed | `Main`, `Approvals`, `WeeklyReview` |
| A notice is not acted on | A `stop` nudges after 1 hour and 4 hours, then once a day. After 4 hours it also goes to the organization's backup person, after 24 hours to every owner. "Leave it until" a date stops the nudges until then | `Notifications`, the notice boards |
| A standing approval trips | It pauses itself and a `stop` notice goes out. Only a person resumes it. The eight trips are in [28](28-running-alone.md) §2.4 | `StandingApprovals`, `StandingApprovalDetail` |
| A stream of planned outward work is less than 2 days from its date | The event `runway.low`, once for that stream, and a `stop` notice that names the stream and what a person can do to move its date | `Main`, `PhoneToday` |
| A pacing limit or a posting cap is reached | The task waits for the next free slot. The planner does not move it to another community with the same text | `Calendar`, `ProductCommunities` |
| An account's standing drops | Tasks for that account stop. A standing approval on that account pauses itself (`account_warning`). The supervisor asks the person and proposes a pause for that place | `Accounts`, `Chats`, `StandingApprovals` |
| A mailbox passes its bounce or complaint level | It pauses itself. Its sequences stop where they are, and a standing approval that sends from it pauses too (`mail_health`). Only its owner or an organization owner resumes the mailbox, never by default | `Mailboxes`, a notification |
| The daily budget is spent | Runs stop and say so. What was not prepared is listed | `Main`, `Control` |
| The runner is off | After 5 minutes, signed-in work for an account that has a cloud profile goes on in the cloud (D58). Accounts set to "Runner only", or with no cloud profile, wait in their queue. Open-web reading goes on in the cloud | `Accounts` |
| A site challenges the browser | A code from an authenticator, or one sent to the connected mailbox, is entered by the broker where the account allows it (D62). A CAPTCHA, a code by SMS, a device approval or a passkey prompt holds the session for the person. Nobody takes it in 60 minutes: the session closes and the task is tried again later, at most 3 times, then it waits. The challenge is counted per site | `BrowserSession`, `PhoneHandoff` |
| The payload changed after it was approved | The sender refuses it. A new approval is asked | `Approvals` |
| A rule of a place changed | The rulebook entry is re-verified on a schedule. A changed entry re-checks every waiting draft for that place. A tightened entry pauses the standing approvals of that place until a person has read the change (`rule_changed`) | `Rulebook`, `VenueDetail` |
| A dated change arrives, such as Reddit's public API closing in March 2027 | The planner tracks the date, and plan items that depend on it carry it as a gate | `Calendar` |
| A Google core update is rolling out | Search verdicts are frozen until a week after it completes | `ProductSearch`, `Insights` |

## 12. How this maps to the phases  (Proposed; the phases are Decided, D49)

| Phase in [06](06-phases.md) | What becomes real |
|---|---|
| 0. Foundation | The objects `organizations` and `products`, the one pipeline, the registry, the connector's first tools |
| 1. Understand and plan | Stages 1 and 2. The `knowledge` engine as a seeded knowledge base and the six playbooks. The first rulebook entries |
| 2. Draft and follow through | Stages 3 to 5 for work that goes out by hand or as a pull request. The eight checks, approvals, placements, tagged links. With the first thing that leaves through an API: standing approvals of the kinds `post_api` and `reply_api`, the second reader, the notifier with its three urgencies, email, push and the digest, decisions taken after a wait, "Runs alone until" and the weekly review. The week and the day of §5, from the app and from a coding agent |
| 3. Measure | Stage 6. The `measure` engine, and the numbers of `search`, `answers`, `stores` and `oss` |
| 4. Outreach | The `outreach` engine. Standing approvals of the kinds `email_first` and `email_answer`, the trip `mail_health`, and the fixed rule that reads a sign-in code from the connected mailbox |
| 5. Browser | Numbers that exist only on console screens, signed-in writes after a release, the runner. Authenticator codes typed by the broker, sessions kept alive, the "posts as you" switch with the kind `browser_post`, and `directory_form` |
| 6. Show the work | The agent bar and marks of §6 |
| 7. Admin | The admin app, observability levels, the knowledge review queue |
| 8. Learning and power tools | Stage 7 in full: the ledger with comparisons, the remaining power screens. Lessons applied after the wait |
| 9. Open to others | Billing, plans and limits, after the lawyer's audit |

Samples need the browser before phase 5. [10-engine-ai-answers.md](10-engine-ai-answers.md)
§13 settled how, and [06](06-phases.md) §2 now says the same: in phase 3 an early browser for
the open web only, with no sign-in and no
private data, reads the engines that answer without a sign-in. The engines that need one are
read through their API as a separate series until phase 5.

Each other kind of standing approval arrives with the phase of its route
([06](06-phases.md) §2): `review_reply` and `listing_change` when the stores engine can write.

## 13. What changed since the first design

Chapters 00 to 06 were corrected in place. Each row names the chapter with the full answer.
The last rows are the change of decisions 59 to 62, which reached every chapter.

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
| 04 §5 | Samples "several times", by browser only | Weekly rounds (2 runs per prompt per engine, >=6h apart). API readings apart until phase 5 | [10](10-engine-ai-answers.md) §4.2, §13 |
| 04 §7 | No known gap | A read may follow a link that changes state | [24](24-security.md) §10 |
| 05 §2, §3 | Tables read as the list of screens. A model per agent type | Areas only: there are 87 screens, 79 for a desktop window and 8 for a phone, 3 notice boards and 12 workflow diagrams. A route of pairs per task | [18a](18a-screens-product-work.md), [18b](18b-screens-control-and-admin.md), [22](22-agent-specs.md) §16 |
| 06 §1 | Seven tests, no plans | Plans, and three smaller checks | [26](26-testing.md) §12 |
| 06 §2 | Admin routes in phase 7 | The first in phase 0, behind `ops` | [25](25-running-it.md) §5 |
| 06 §2 | GitHub traffic in phase 3. No phase for the Orchestrator, Listener, Analyst | Traffic in phase 1. Orchestrator in 2, the others in 3 | [12](12-engine-open-source.md) §13, [22](22-agent-specs.md) §18 |
| 06 §2 | Every browser in phase 5 | Open-web browser and samples with no sign-in in phase 3 | [10](10-engine-ai-answers.md) §13 |
| 00 §6, 04 §7 and §8, 06 §3 | Signed-in sessions only on the owner's runner in the internal phase. One profile per account, pinned to one place. With the runner off, signed-in work waits | Signed-in sessions also in the cloud (D58). A profile in each place, each made by its own sign-in, one live session per account across both, and `accounts.runs_on` says where a session runs. With the runner off, work goes on in the cloud | [04](04-connections-and-browser.md) §7.1, [24](24-security.md) §10 and §11, [25](25-running-it.md) §2 |
| 00 §1, 03 §6 | Nothing leaves in a person's name without a person's yes for that item | A person's yes for that item, or a standing approval whose scope the item is inside (D59). The sender's rule is unchanged: one approval row for every item, and a hash that must match | [28](28-running-alone.md) §1 and §2 |
| 03 §5 | Eight checks, then a person | For a standing release a second reader from the other provider follows the eight checks. The model task `reviewer.second` makes 31 model tasks where 30 were counted | [28](28-running-alone.md) §2.3 |
| 03 §3 and §6 | A plan item, a revision, a lesson and a question wait for the person without end. A question holds its drafts | A decision that can be undone is taken after a wait, 24 hours by default, and can be undone. A draft is written without the missing claim. What cannot be undone, or costs money beyond the budget, keeps waiting (D61) | [28](28-running-alone.md) §4 |
| 04 §4 | Reddit, Hacker News, X replies and Product Hunt are by hand, and a by-hand task waits in the queue | By hand by default, and optional work that blocks nothing. For each site an admin may switch on posting as the user, with strict pacing (D60) | [28](28-running-alone.md) §3, [13](13-engine-communities.md) |
| 04 §6 and §7 | The platform never reads a sign-in code. Every code is a hand-off | The broker types an authenticator code from the vault, and a fixed rule with no model reads a code from the connected mailbox. No agent sees a code. A code by SMS, a CAPTCHA, a device approval and a passkey prompt still go to the person (D62) | [28](28-running-alone.md) §5 |
| 04 §7 | A hand-off nobody takes returns its task to the queue as needing a person | The task is tried again later, at most 3 times, and then waits | [28](28-running-alone.md) §4 |
| 05 §2 | Today is the daily queue, and its headline is a count of things to do | Today leads with "Runs alone until" and "First stop", then what went out by itself, then the queue. A weekly review of about 15 minutes is the person's one fixed sitting | [28](28-running-alone.md) §6 and §7, [18a](18a-screens-product-work.md) §8 |
| 05 §6 | Notifications in a few paragraphs | One notifier with three urgencies, nudges, a backup person, "Leave it until", the digest and the weekly review's email. Nothing is approved inside an email | [28](28-running-alone.md) §8, [05](05-apps.md) §6 |
| 06 §2 | No phase for working alone | Standing approvals, the second reader and the notifier in phase 2. The other kinds with the phase of their route | [06](06-phases.md) §2, §12 above |
