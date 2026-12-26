# 03 — Agents

Who does the work, how a run executes, what checks a draft passes, and how the platform learns.
Everything is **Proposed** unless marked.

## 1. The three levels  (Owner, D14)

| Level | One per | Does |
|---|---|---|
| Orchestrator | Organization | Sets priorities across products, shares budget, answers questions that span products, opens a thread when the platform needs something from the user |
| Supervisor | Product | Owns the product's profile, plan, campaigns and queue. It is the only agent that changes them |
| Subagent | Task | Researches, audits, drafts, sorts or reads, and returns a result to the supervisor |

The research is consistent that multi-agent systems work when writes stay single-threaded. So
a subagent never changes product state. It returns a result, and the supervisor decides what
to record. Every outward action has one agent and one person behind it.

## 2. Subagent types

| Type | Does | May call |
|---|---|---|
| Learner | Reads a product's links and code and writes a proposed profile, with questions for the user | Read sources, fetch, browser read |
| Researcher | Web research for a product, an audience or a market | Web search, fetch, browser read in an unsigned session |
| Auditor | Checks the product's own surfaces: site, repository, store listing | Read connections, fetch, browser read in an unsigned session |
| Planner | Proposes plan items with reasoning, gates and lead times | Read knowledge and rulebook |
| Listener | Finds conversations where the product fits, scores them, reports them to the supervisor | Provider reads, browser read |
| Drafter | Writes a draft or, for a brief-only venue, the facts, structure and timing for the person to write from | Read the fact sheet, rulebook and knowledge |
| Reviewer | Checks one outgoing text with a clean context: no access to the drafter's reasoning | Read the draft, facts and rulebook only |
| Outreach | Finds and qualifies leads from public information, and drafts emails and the answers to replies | Read CRM, web search, fetch |
| Sorter | Classifies a reply: interested, not now, unsubscribe, bounce, out of office | Read one thread |
| Analyst | Turns collected numbers into insights and proposed revisions | Read metrics and samples |
| Operator | Drives a browser session for one task within its allow-list | Browser operations |

A power user can define a further subagent type from these permissions, and connect the
organization's own MCP server as a read-only data source for it.

Collecting numbers is not an agent's job. Collectors are plain scheduled jobs
([04-connections-and-browser.md](04-connections-and-browser.md) §5). The one exception is a
number that exists only on a console screen: the Operator reads it.

## 3. What the supervisor's loop produces

| Stage | Output |
|---|---|
| Understand | A product profile and its type, with open questions sent to the user through a chat thread |
| Plan | Plan items, each with a decision record that the user can dispute |
| Campaigns | One per defined audience, with venues, tasks and a schedule that respects gates and lead times |
| Daily queue | Tasks for today, each with its draft or brief, the venue's rules and the place to post |
| Follow through | Whether each task went out, reminders, verification that a post is live, replies |
| Measure | Insights from the collectors, at 28-day windows, counting mechanisms first when numbers are small |
| Revise | Proposed changes to a campaign, as revisions the user accepts or rejects |

## 4. Runs

- A run is a job in the worker. Each step is stored as it finishes: a model call, a tool call,
  a handoff to a subagent, a wait.
- An agent's tool call is a route call as that agent ([01-operations-and-mcp.md](01-operations-and-mcp.md) §1), so its
  permissions, limits and audit are the routes' own.
- A wait holds no process. A run that needs an approval, an answer or a hand-off is saved as
  waiting, and the event that satisfies it queues the next job. A wait can last for days.
- A run can be replayed from any step with changed inputs, because each step's inputs are kept.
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
the user and cannot be switched off.

## 6. The release rule

**Decided** (D33), restated from [01-operations-and-mcp.md](01-operations-and-mcp.md) §3:
agents stage, a person releases, and the approval is recorded by the platform under the
person's signed-in session. Binding it to the exact payload is a proposed detail.

| Action | Rule |
|---|---|
| Research, audits, plans, drafts | The platform does it |
| A post or comment | By an official API or the browser, the person approves the text and then it goes out (D28, D30). By hand there is no approval: the person who posts is the release |
| An email, or a sequence | A person releases it. A sequence is released once, with its caps and dates |
| A browser write inside a signed-in scope | A person releases it (D26) |
| A browser write outside a signed-in scope | A person approves the text once. Each submission of it is then `browser.act` with `confirm`: it passes the guardrails and is recorded, and waits for no person (D26, [23-guardrail-catalog.md](23-guardrail-catalog.md) §14) |
| A pull request on the customer's repository | The platform opens it. Merging stays with the customer |

The autonomy table lets an organization's admin tighten any row, and set breakpoints such as
"pause before contacting a new person". It cannot loosen the release rule.

## 7. Text from outside

A reply from a lead, a forum thread, a page: each reaches an agent in a field marked as data.
Marking alone is not trusted. The design follows the rule that a session should hold at most
two of these three: untrusted text, private data, the power to act outward.

- Research in the open web runs in sessions with no private data and no signed-in account.
- A session that reads private data, such as the mailbox, cannot send anything. It can only
  stage, and the person's release is the supervision.
- Nothing the platform returned as outside text can trigger an outward action by itself.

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
| `generate` | One call: messages, tools, an optional output schema, and settings. Streaming is a flag |
| `capabilities` | What this provider and model can do: tool calls, structured output, images, prompt caching, a context size, a thinking setting |
| `count` and `price` | Tokens in and out, mapped to cost through the price table |
| `check` | A live check that the key works, shown in the admin app |
| Errors | Each adapter maps its provider's errors to one set: rate limited, overloaded, refused, too long, bad request |

The platform's own format for messages, tool calls and results is neutral. Each adapter
translates it, so a run can change provider between steps and a fallback can take over inside
a run. Adding a provider is one adapter, its entry in the registry, and the shared test suite
that every adapter must pass. The first two adapters are `anthropic` and `gemini`.

### 10.2 Tasks and routes

A **task** is a named kind of model work, finer than an agent type: for example
`drafter.write`, `reviewer.check`, `sorter.classify`, `planner.plan`, `chat.reply`,
`decide.route`, `decide.judge`. Every model call names its task.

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

### 10.3 The decision model

Two uses, each an ordinary task with its own route, so the decision model is itself
replaceable.

| Task | What it decides | Limits |
|---|---|---|
| `decide.route` | Which pair handles a request, as above | It picks only from the route's list. If it fails or is slow, the first pair is used |
| `decide.judge` | A judgement an agent needs: whether an opportunity is worth a task, which of two drafts is better, whether a reply is interested, whether a run should stop | It returns a choice from a closed list, with a reason and a confidence. It never releases anything outward: the release rule still needs a person |

Where two providers are set up, the reviewer and the grader default to a different provider
from the one that wrote the text, since a model grades its own work too kindly.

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
  the user rewrote a draft and how often the reviewer sent text back.
- A candidate pair can run in shadow beside the current one on real requests, with its output
  kept and never used, so two pairs are compared before a switch.
- Changing a route is one edit in the admin app, with a version and a rollback. It needs no
  release.
