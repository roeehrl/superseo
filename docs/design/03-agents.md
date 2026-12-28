# 03 — Agents

Who does the work, how a run executes, what checks a draft passes, what may go out without a
person, and how the platform learns. Everything is **Proposed** unless marked. The rules by
which the platform works alone for days are restated here from their home,
[28-running-alone.md](28-running-alone.md) (**Decided**, D59 to D62).

## 1. The three levels  (Owner, D14)

| Level | One per | Does |
|---|---|---|
| Orchestrator | Organization | Sets priorities across products, shares budget, answers questions that span products, opens a thread when the platform needs something from the user |
| Supervisor | Product | Owns the product's profile, plan, campaigns and queue. It is the only agent that changes them. It plans the work so that the product goes on with no person, and proposes standing approvals (§3.1) |
| Subagent | Task | Researches, audits, drafts, sorts or reads, and returns a result to the supervisor |

The research is consistent that multi-agent systems work when writes stay single-threaded. So
a subagent never changes product state. It returns a result, and the supervisor decides what
to record. Every outward action has one agent and one person behind it: the person who
approved the item, or the person who gave the standing approval it left under (§6).

## 2. Subagent types

| Type | Does | May call |
|---|---|---|
| Learner | Reads a product's links and code and writes a proposed profile, with questions for the user | Read sources, fetch, browser read |
| Researcher | Web research for a product, an audience or a market | Web search, fetch, browser read in an unsigned session |
| Auditor | Checks the product's own surfaces: site, repository, store listing | Read connections, fetch, browser read in an unsigned session |
| Planner | Proposes plan items with reasoning, gates and lead times | Read knowledge and rulebook |
| Listener | Finds conversations where the product fits, scores them, reports them to the supervisor | Provider reads, browser read |
| Drafter | Writes a draft or, for a brief-only venue, the facts, structure and timing for the person to write from | Read the fact sheet, rulebook and knowledge |
| Reviewer | Checks one outgoing text with a clean context: no access to the drafter's reasoning. Before a text leaves under a standing approval it is read once more as the second reader, on a model of the other provider (§5) | Read the draft, facts and rulebook only |
| Outreach | Finds and qualifies leads from public information, and drafts emails and the answers to replies | Read CRM, web search, fetch |
| Sorter | Classifies a reply: interested, not now, unsubscribe, bounce, out of office. It also marks a complaint and a hostile reply, which pause the standing approval the answered text left under (§6.3) | Read one thread |
| Analyst | Turns collected numbers into insights and proposed revisions | Read metrics and samples |
| Operator | Drives a browser session for one task within its allow-list | Browser operations |

A power user can define a further subagent type from these permissions, and connect the
organization's own MCP server as a read-only data source for it. Read-only access relies on
the remote server declaring `annotations.readOnlyHint: true` on its tools and cannot be
enforced remotely by SuperSEO.

Collecting numbers is not an agent's job. Collectors are plain scheduled jobs
([04-connections-and-browser.md](04-connections-and-browser.md) §5). The one exception is a
number that exists only on a console screen: the Operator reads it.

## 3. What the supervisor's loop produces

| Stage | Output |
|---|---|
| Understand | A product profile and its type, with open questions sent to the user through a chat thread. A question never holds the work: a draft that would need the missing fact is written without the claim |
| Plan | Plan items, each with a decision record that the user can dispute. An item nobody answers is accepted after the wait, if it is inside the budget and needs no new connection (D61) |
| Campaigns | One per defined audience, with venues, tasks and a schedule that respects gates and lead times. A person confirms a new campaign and its audience once. When nobody answers, the platform accepts both after the organization's wait, if they are inside the budget and need no new connection or account, and that can be undone until the campaign's first item has left (§6.4). An accepted item that belongs to a campaign that is already active needs no new confirmation |
| Daily queue | What would move faster with a person today: requests that no standing approval covers, by-hand posts as optional work, hand-offs and questions, each with its draft or brief, the venue's rules and the place to post. An item inside a standing approval is not queued for a person: it goes out |
| Follow through | Whether each item went out, and whether by itself or after a person's yes. Verification that a post is live. Replies. Notices to the person (§6.6) |
| Measure | Insights from the collectors, at 28-day windows, counting mechanisms first when numbers are small |
| Revise | Proposed changes to a campaign, as revisions the user accepts or rejects. A revision nobody answers is accepted after the wait. Discarding a campaign keeps waiting (D61) |

### 3.1 The loop does not wait for a person  (Decided, D59 and D61, with proposed detail)

A day with no person is a normal day. The supervisor's turn is built for it.

| Rule | What the supervisor does |
|---|---|
| Nothing blocks the rest | When one item waits for a person, the agents go on with every other item. The supervisor never idles a product because one answer is missing |
| Unattended effort goes where it can run alone | It plans the effort that needs no person into the channels that run alone: search, AI answers, stores, email, directories and the networks with an official API. By-hand work is optional work: it is prepared and offered, and the plan never counts on it. A by-hand task that nobody does ends as `not_posted`, and the supervisor plans around it ([28-running-alone.md](28-running-alone.md) §3) |
| It proposes standing approvals | When a person has approved the same kind of item as written several times, the supervisor proposes a standing approval for that scope, with `standing.propose`. Several is five items of one scope inside 28 days, or two email sequences of one kind, with none edited or sent back ([22-agent-specs.md](22-agent-specs.md) §3). On a product's first plan (`version <= 1`) with no prior approvals, it also proposes starter standing approvals ([08-playbooks.md](08-playbooks.md) §2). It can make one stricter, pause it or end it (`standing.tighten`, `standing.pause`, `standing.end`). It can never give, renew or resume one (§6.3) |
| It plans against the first stop | At each turn it reads until when the product can run alone (`queue.runway_get`, §6.5). It asks early for what only a person can give, so that the first stop is as far off as the person's approvals allow |
| A question is asked, and the work goes on | A question about a fact goes to the person as a `needs_you` notice. The draft is written without the claim. The question stays open, and no fact is ever confirmed by default |
| A decision that can be undone is taken after a wait | A proposed plan item, a revision, a lesson that does not rest on text from outside: each has an `answer_by` time and a `default_action`. When the time passes, the default is taken, marked, and can be undone (§6.4) |

## 4. Runs

- A run is a job in the worker. Each step is stored as it finishes: a model call, a tool call,
  a handoff to a subagent, a wait.
- An agent's tool call is a route call as that agent ([01-operations-and-mcp.md](01-operations-and-mcp.md) §1), so its
  permissions, limits and audit are the routes' own.
- A wait holds no process. A run that needs an approval, an answer or a hand-off is saved as
  waiting, and the event that satisfies it queues the next job. A wait can last for days.
- A wait never holds another run. A wait for a decision that can be undone ends by itself:
  when its `answer_by` time passes, the sweep queues the job `decision.default`, which takes
  the `default_action`, and the event `decision.defaulted` queues the next job like any
  answer (§6.4).
- A run can be replayed from a completed step because each step's inputs are kept; `model_call` steps accept note edits, `handoff` steps accept `brief`, `becomes` and `budget_micros` edits, and `wait` steps replay without input or note edits.
- Each step charges its cost to the run. A run stops when its budget is spent, and says so.
- Every step of a run that calls a model has a deadline, a retry rule and a fallback model.

## 5. Guardrails on a draft

Every version of a draft passes these in order, and each result is stored as a check.

| Check | What it does |
|---|---|
| Text tier | The venue allows a draft, an assisted draft, or only a brief. For a brief-only venue no prose is produced, and for an assisted one the person's rewrite is required before release |
| Fact sheet | Every claim must be on the organization's sheet of true facts. Anything new is flagged |
| Never say | The never-say list and trademark rules |
| Mechanical rules | Published rules with penalties: no invented testimonial, rating or count, no self-ranked "best" list, no rating markup without real reviews, no text addressed to AI models, keyword repetition limits in store text, no incentive for reviews |
| Rulebook | The venue's self-promotion rules, posting cap and required disclosure that the author is the maker |
| Pacing | Limits per account and community, the promotional share of the account's activity, the account's age and standing |
| Near duplicate | No text close to one already used in another community |
| Reviewer | A separate agent with a clean context reads the final text |

The fact sheet, the never-say list, the release rule and the mechanical rules can be read by
the user and cannot be switched off (except the two mechanical warning flags `link_hosts` and
`play_best_practice`, which a member may override for an individual item; any override still
bars standing release).

**The second reader** (**Proposed**, [28-running-alone.md](28-running-alone.md) §2.3). A text
that would leave under a standing approval is read once more after the eight checks. A model
from the other provider than the one that wrote the text reads it with a clean context. This
is the model task `reviewer.second` (§10.2).

- It is not a ninth check. The count on screens stays "8 of 8". A release under a standing
  approval needs "8 of 8, and the second reader agreed".
- If the second reader disagrees, the item becomes an ordinary approval request, and the
  request says why. The standing approval goes on for the next item.
- While no model of the other provider can be reached, the item waits and is tried again. It
  never leaves on one provider's word.
- An item that a person approves one by one needs no second reader.
- An item with a check that was overridden never leaves under a standing approval.

## 6. The release rule and autonomy

**Decided** (D33, amended by D59), restated from
[01-operations-and-mcp.md](01-operations-and-mcp.md) §3 and
[28-running-alone.md](28-running-alone.md) §1: agents stage, and

> Nothing leaves in a person's name unless a person approved it: **either that exact item,
> or a standing approval whose scope the item is inside.**

The platform records an approval of either kind under the person's signed-in session. No
agent can give one. Binding an approval to the exact payload is a proposed detail.

### 6.1 What holds for both kinds of approval

- The eight checks run on every version (§5).
- Every item that leaves has its own row in `approvals`, with its own fingerprint. An item
  that left under a standing approval has `kind = standing`, the `standing_approval_id`, and
  no `decided_by`. So the sender's rule is one rule: it refuses anything whose fingerprint is
  not part of an approval.
- A person, the kill switches and the breakpoints always win. "Pause all outbound work" stops
  releases under standing approvals too.
- A standing approval never overrides a budget, a cap, a venue's pacing, the mailbox ramp, the
  do-not-contact list, a check, a text tier or the rulebook.
- A person can still approve item by item for anything. An organization that gives no
  standing approval works exactly as the design did before D59.

### 6.2 The autonomy table

| Action | With no standing approval | What a standing approval can cover ([28](28-running-alone.md) §2.2) | When nobody is there |
|---|---|---|---|
| Research, audits, plans, drafts, collecting numbers | The platform does it | Nothing to cover | It goes on |
| A post or a reply through an official API | A person approves the text, and then it goes out (D28, D30) | `post_api` and `reply_api`, in a place whose text tier is Draft ok | Inside the scope it goes out by itself. Outside it the item waits, and the rest goes on |
| A reply to a store review | A person approves it | `review_reply`, by star range | As above |
| A first email and its follow-ups | A person approves the sequence once, with its people, caps and dates | `email_first`: new people who match an audience rule, inside the sequence caps | As above. The `new_person` breakpoint still wins |
| An answer to a reply by email | A person approves it | `email_answer`, by the kind of reply: for example "not now", or an `interested` reply (`asks_question`) whose question the fact sheet answers. Never `interested` / `wants_to_go_on`, price/terms, a complaint or a hostile message. An out-of-office reply needs no answer | As above |
| A change to a store listing or a directory listing | A person approves it | `listing_change`, for named fields | As above |
| A browser write inside a signed-in scope | A person approves it (D26) | Only as one of the kinds in this table: a review reply, a listing change, a directory's form, or `browser_post` | As above |
| A browser write outside a signed-in scope, such as a directory's form | A person approves the text once. Each submission of it is then `browser.act` with `confirm`: it passes the guardrails and is recorded, and waits for no person (D26, [23-guardrail-catalog.md](23-guardrail-catalog.md) §14) | `directory_form`: the approved listing text may go to directories of a named kind, with no yes for each directory | It goes out |
| A post by hand: Reddit, Hacker News, X replies, Product Hunt and every other by-hand place | There is no approval: the person who posts is the release. It is optional work (D60) | Nothing. For Reddit, Hacker News, X replies and Product Hunt an admin may switch on "Let the platform post here as me". Then `browser_post`, at half the rulebook's pace and never more than one post a day per account per place ([28](28-running-alone.md) §3) | Not done, the task ends as `not_posted`. It blocks nothing |
| A pull request on the customer's repository | The platform opens it. Merging stays with the customer | Nothing to cover | It is opened |
| The start of a store listing experiment. An answer to a complaint or a hostile message. The first use of a newly connected account. Anything a breakpoint catches. Any text supplied by a person's coding agent. A billing change. Deleting data | A person approves the item | Never | The item waits, and the rest goes on |

Text from a person's coding agent is on the never list for a reason: it was not written under
the platform's own brief, and a compromised agent must not be able to push text out.

The autonomy table lets an organization's admin tighten any row, and set breakpoints such as
"pause before contacting a new person". It cannot loosen the release rule. A standing approval
is not a looser row: it is a person's approval, given for a scope where D33 asked for one for
each item. A tightened row and a breakpoint both win over it.

### 6.3 Standing approvals  (Decided, D59, with proposed detail)

A standing approval is a record a person gives once. It says: for this product, in this place,
from this account, this kind of text may go out by itself, inside these caps, until this
date. The fields, the page where one is given and the operations are in
[28-running-alone.md](28-running-alone.md) §2. In short:

| Topic | Rule |
|---|---|
| Scope | One product, one `kind` from the closed list of the table above, one place, one connected account and one route. For email: the mailbox and the audience rule, not a list of people. The text kinds, the campaign, and for a listing the fields that may change |
| Limits | Caps for a day and a week, never above the place's pacing, the mailbox's cap or the sequence caps. A budget. An optional hold of some minutes before each item leaves |
| It always ends | 28 days by default, 90 at most. Renewing is a person's act. A changed scope is a new standing approval |
| What the person saw | Three real drafts made under the scope, kept with the record as `examples` |
| When an item leaves by itself | All of these, checked by code in the release step: the standing approval is `active` and the item is inside its scope. All eight checks pass and none was overridden. The second reader agrees (§5). The caps and the budget have room. No breakpoint matches and no pause is on. The text was written by a platform writing agent or by a member |
| When it does not | A failed check, a second reader that disagrees, or text from another writer: the item becomes an ordinary approval request and says why. A full cap makes the item wait for tomorrow, not for a person. The standing approval goes on for the next item |
| It stops itself | Eight trips pause it and tell a person: `removed`, `account_warning`, `complaint`, `mail_health`, `sent_back`, `fact_changed`, `rule_changed`, `budget` ([28](28-running-alone.md) §2.4). Only a person resumes it |
| Who may do what | Any caller, an agent too, may propose one, make it stricter, pause it or end it. Only a person may give, renew or resume one, and a wider scope is a new one. Who may give is the approver rule (D45). `standing.give`, `standing.renew` and `standing.resume` are `DANGER` with `confirm`, and no agent may call them |
| A coding agent that asks for a release | It gets `released` with `released_under` when the item is inside an active standing approval and the text is the platform's or a member's. Otherwise `pending_approval`, as before |

States: `proposed`, `active`, `paused`, `ended`, `declined`. Table: `standing_approvals`.

### 6.4 Decisions that do not wait for ever  (Decided, D61, with proposed detail)

Each thing that waits for a person's decision has an `answer_by` time and a `default_action`.
The wait is the organization's setting `default_wait_hours`: 24 by default, 0 to 168, set by
an admin with `settings.default_wait_set`. The full table is in
[28-running-alone.md](28-running-alone.md) §4.

| When the wait passes | Decisions |
|---|---|
| The platform takes its recommended option | A proposed plan item, if it is inside the budget and needs no new connection. A proposed campaign, or a proposed audience, inside the budget and needing no new connection or account: it can be undone until its first item has left. A proposed revision of a campaign, except a discard. A lesson that does not rest on text from outside. A later version of a prompt set, or the renewal of a set that ends, inside the sampling budget |
| It works around it | A question about a fact: the draft is written without the claim, and the question stays open. A by-hand task nobody did: `not_posted`. A hand-off nobody took in 60 minutes: the session closes, the task is tried again later, at most 3 times, and then it waits |
| It keeps waiting | A campaign or an audience that is outside the budget, or that needs a new connection or account. The first prompt set of a product, and a version of one written by a person's coding agent. A discard of a campaign. A lesson that rests on text from outside, because it would change instructions from untrusted text. A paid collection above the budget. A mailbox that paused itself. An approval request for one item, which expires after 7 days as before. A standing approval that ends is never renewed by default |

A decision taken this way is marked on its record (`defaulted_at`), raises the event
`decision.defaulted`, and can be undone with `decision.undo` for as long as it can still be
undone. `decision.list` shows what waits and what will be decided without a person, and when.
The weekly review lists these under "Decided without you". No fact is ever confirmed by
default, and no approval is ever given by default.

### 6.5 How long it can run alone

The platform works out until when it can go on with its planned outward work if no person
does anything ([28-running-alone.md](28-running-alone.md) §6). It does so for each stream,
for each product and for the organization.

- A stream is one kind of planned outward work of one product in one place: MrFix's email
  outreach, Pad's replies to Play reviews, hopsesh on Bluesky. Its date is the earliest of:
  the end of the standing approval it runs under, the day its planned items run out of
  approvals (items outside every standing approval, or the last email of an approved
  sequence), the day its budget runs out, the day a connection or a sign-in it needs will
  lapse, and a decision that will keep waiting and blocks it. A stream that has already
  stopped, such as one whose standing approval or mailbox is paused, has no date: it is
  listed as stopped, with who it waits for.
- A product's "Runs alone until" is the earliest date among its running streams: the first
  day on which some of its planned work stops for want of a person.
- The organization shows two things, always together. "First stop" is the earliest date
  among its products, with what stops and the one thing a person can do to move it. "Runs
  alone until" is the latest of its products' dates: the day from which every product has
  something stopped.
- `queue.runway_get` returns the streams, each product's date and the organization's two
  dates. The job `runway.compute` in the worker keeps them current.
- The metric is `ops.runway_days`, kept for each product and for the organization. The
  event `runway.low` is raised once for a stream whose date is less than 2 days away, and
  its `stop` notice names that stream.
- Screens say "Runs alone until" with the date, and "First stop". They never say "runway".

### 6.6 Reaching the person

When a person is needed, the notifier reaches them at one of three urgencies: `stop` (work has
stopped, or will within 2 days (48 hours)), `needs_you` (a yes is asked) and `fyi` (something went out
or was decided by itself). The channels, the nudges, the backup person and "Leave it until"
are in [05-apps.md](05-apps.md) §6. The weekly review is the one sitting where a person reads
what went out by itself and sets the course for the next week
([28-running-alone.md](28-running-alone.md) §7).

## 7. Text from outside

A reply from a lead, a forum thread, a page: each reaches an agent in a field marked as data.
Marking alone is not trusted. The design follows the rule that a session should hold at most
two of these three: untrusted text, private data, the power to act outward.

- Research in the open web runs in sessions with no private data and no signed-in account.
- A session that reads private data, such as the mailbox, cannot send anything. It can only
  stage. The supervision is the release step, which is code and not that session: a person's
  approval of the item, or, inside a standing approval, the eight checks and a second reader
  that sees only the final text, with the caps of the scope around it (§5, §6.3).
- Nothing the platform returned as outside text can trigger an outward action by itself.
- Text that came through a person's coding agent never leaves under a standing approval, and
  a lesson that rests on text from outside is never applied by default (§6.2, §6.4).
- A sign-in code is not text for an agent. The browser broker types it, and no agent sees it
  ([04-connections-and-browser.md](04-connections-and-browser.md) §7, D62).

## 8. Traces and power-user mode  (Owner, D18)

- Every run is traced through one thin internal layer, pinned to one version of the
  OpenTelemetry conventions for AI, since those are still changing.
- Message content is stored apart from the trace, in `run_content`, and the trace holds
  references. That is what lets the observability level hide a platform prompt while the run
  still reads as a whole, with a labelled placeholder.
- A coding agent's own trace can join the platform's through the trace context that MCP
  carries.
- From these the page builds the live agent map, the run timeline, the assembled prompt
  coloured by layer, replay and fork, the guardrail trace and the cost ledger
  ([05-apps.md](05-apps.md) §2).

## 9. Knowledge and learning  (Owner, D11 and D21)

| Layer | Holds | Who sees it |
|---|---|---|
| Shared knowledge | Tactics per product type, each a separate item with sources, confidence and a last-verified date. Seeded from the research report | By observability level |
| Organization lessons | What this organization's results taught | Always fully visible to it |
| Instructions | Platform rules, product-type playbooks, then the organization's own layers | Platform layers by level, own layers always |

How it changes:

- Learning adds, merges and retires single items. It never rewrites a whole playbook, because
  repeated rewrites lose detail.
- Every change is a proposal in the ledger with a diff, the evidence and an author. A change
  to a shared item or a platform instruction is accepted only after it wins a comparison on
  saved cases ([16-knowledge-and-learning.md](16-knowledge-and-learning.md) §11.2), and then
  passes the platform's review queue.
- A lesson for one organization does not wait for ever. One that does not rest on text from
  outside is applied when nobody answers within the wait, is marked, and can be undone. One
  that rests on text from outside keeps waiting for a person (D61, §6.4). No fact is ever
  confirmed by default.
- A person reads what was learned in the weekly review: the lessons applied, what was decided
  without them, and the open questions ([28-running-alone.md](28-running-alone.md) §7).
- Outcomes are judged on 28-day windows, one change per page or listing at a time.
- The grader is a separate agent from the one whose work is graded.
- Every item has provenance, versions and a rollback.
- Continuous research is a scheduled researcher run per product type. Its findings enter the
  same ledger, and so does every dated change the planner must track, such as an API closing.
- What other customers' results taught is shown only in aggregate.

## 10. Models, providers and routing  (Decided, D50, with proposed detail)

**Decided:** several providers and models, starting with Anthropic and Gemini. Provider code is
modular, so that another provider can be written and plugged in. Each task uses its own
(provider, model) pair. A decision model may route between models and may make decisions.

The rest of this section is the **proposed** way to build that.

### 10.1 Providers as plug-ins

`packages/llm` holds one interface and one adapter per provider. Nothing outside it imports a
provider's SDK.

| Part of the interface | Meaning |
|---|---|
| `generate` | One call: messages, tools, an optional output schema, and settings. Streaming is an optional callback |
| `capabilities` | What this provider and model can do: tool calls, structured output, images, prompt caching, a context size, a thinking setting |
| `count` and `price` | Tokens in and out, mapped to cost through the price table |
| `check` | A live check that the key works, shown in the admin app |
| Errors | Each adapter maps its provider's errors to one normalized set (`auth`, `rate_limited`, `overloaded`, `refused`, `too_long`, `bad_request`, `invalid_output`, `timeout`, `cancelled`; unreachable/dropped connections map to `overloaded`) |

The platform's own format for messages, tool calls and results is neutral. Each adapter
translates it, so a run can change provider between steps and a fallback can take over inside
a run. Adding a provider is one adapter, its entry in the registry, and the shared test suite
that every adapter must pass. The first two adapters are `anthropic` and `gemini`.

### 10.2 Tasks and routes

A **task** is a named kind of model work, finer than an agent type: for example
`drafter.write`, `reviewer.check`, `reviewer.second`, `sorter.classify`, `planner.plan`,
`chat.reply`, `decide.route`, `decide.judge`. Every model call names its task. There are 31
tasks, listed in [22-agent-specs.md](22-agent-specs.md) §16.3: `reviewer.second`, the second
reader of §5, is the one D59 added.

A **route** is data, set in the admin app: for one task, an ordered list of (provider, model)
pairs with their settings.

| Kind of route | How the pair is chosen |
|---|---|
| Fixed | The first pair, and the next one when a call fails or the provider is down |
| By rule | Conditions on the request: its size, whether it has images, the organization's plan, the budget left |
| By decision model | A small, cheap model reads a short description of the request and picks one pair from the route's list |

Rules for all three:

- A pair is only offered if its capabilities cover what the task needs.
- The trace records which pair ran, which kind of route chose it, and the decision model's
  stated reason. The cost of the routing call is charged to the same step.
- A route change is gated by the evaluation cases for that task, and can run in shadow first.
- An organization can be given its own route for a task. Without one it uses the platform's.
- The route of `reviewer.second` has one rule more: the pair that reads must be of another
  provider than the pair that wrote the text. A fallback never goes to the writer's provider.

### 10.3 The decision model

Two uses, each an ordinary task with its own route, so the decision model is itself
replaceable.

| Task | What it decides | Limits |
|---|---|---|
| `decide.route` | Which pair handles a request, as above | It picks only from the route's list. If it fails or is slow, the first pair is used |
| `decide.judge` | A judgement an agent needs: whether an opportunity is worth a task, which of two drafts is better, whether a reply is interested, whether a run should stop | It returns a choice from a closed list, with a reason and a confidence. It never releases anything outward: the release rule still needs a person's approval, of the item or of a standing approval the item is inside |

Where two providers are set up, the reviewer and the grader default to a different provider
from the one that wrote the text, since a model grades its own work too kindly. For the second
reader this is a rule and not a default (§10.2): with one provider only, nothing leaves under
a standing approval.

### 10.4 Cost

- Prices are data per (provider, model), so the cost ledger is recomputed from tokens.
- Budgets exist per organization, product, campaign and agent.
- Subagents cost several times a single chat in tokens. The supervisor starts one only where
  the work is separable: research, an audit, a draft.

### 10.5 Choosing the models  (Decided, D57, with proposed detail)

**Decided:** which model each task uses is not fixed in advance. It is defined and refined as
the system is planned, built and observed.

**Proposed** way to make that practical:

- Every task ships with a starting route, so the system runs from the first day. The starting
  pairs are a guess and are marked as such in the admin app.
- The admin app shows, per task and per pair: calls, cost, time, failures, how often a
  fallback took over, and the quality signals the platform already collects, such as how much
  the user rewrote a draft, how often the reviewer sent text back, and how often the second
  reader disagreed.
- A candidate pair can run in shadow beside the current one on real requests, with its output
  kept and never used, so two pairs are compared before a switch.
- Changing a route is one edit in the admin app, with a version and a rollback. It needs no
  release.
