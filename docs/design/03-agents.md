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
| Researcher | Web research for a product, an audience or a market | Fetch, browser read in an unsigned session |
| Auditor | Checks the product's own surfaces: site, repository, store listing | Read connections, fetch |
| Planner | Proposes plan items with reasoning, gates and lead times | Read knowledge and rulebook |
| Listener | Finds conversations where the product fits, scores them, queues a task | Provider reads, browser read |
| Drafter | Writes a draft or, for a brief-only venue, the facts, structure and timing for the person to write from | Read the fact sheet, rulebook and knowledge |
| Reviewer | Checks one outgoing text with a clean context: no access to the drafter's reasoning | Read the draft, facts and rulebook only |
| Outreach | Finds and qualifies leads from public information and drafts emails | Read CRM, fetch |
| Sorter | Classifies a reply: interested, not now, unsubscribe, bounce, out of office | Read one thread |
| Analyst | Turns collected numbers into insights and proposed revisions | Read metrics and samples |
| Operator | Drives a browser session for one task within its allow-list | Browser operations |

A power user can define a further subagent type from these permissions, and connect the
organization's own MCP server as a read-only data source for it.

Collecting numbers is not an agent's job. Collectors are plain scheduled jobs
([04-connections-and-browser.md](04-connections-and-browser.md) §5).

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
| A post or comment | The person approves the text. Then it goes out by the venue's route: an official API, the browser, or by hand (D28, D30) |
| An email, or a sequence | A person releases it. A sequence is released once, with its caps and dates |
| A browser write inside a signed-in scope | A person releases it (D26) |
| A browser write outside a signed-in scope | No approval. It passes the guardrails and is recorded (D26) |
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
  saved cases, and then passes the platform's review queue.
- Outcomes are judged on 28-day windows, one change per page or listing at a time.
- The grader is a separate agent from the one whose work is graded.
- Every item has provenance, versions and a rollback.
- Continuous research is a scheduled researcher run per product type. Its findings enter the
  same ledger, and so does every dated change the planner must track, such as an API closing.
- What other customers' results taught is shown only in aggregate.

## 10. Models and cost

- The model for each agent type is data: a primary and a fallback, set in the admin app.
- Prices are data, so the cost ledger is recomputed from tokens.
- Budgets exist per organization, product, campaign and agent, with an allowance per plan.
- Subagents cost several times a single chat in tokens. The supervisor starts one only where
  the work is separable: research, an audit, a draft.
