# 03 — Agents and the release rule

Who does the work, what the agents may do on their own, and who lets a message go out. Status
labels are explained in [00-overview.md](00-overview.md).

## 1. The agents  (Owner)

The system is AI-driven:

- a parent orchestrator AI for the whole organization;
- a supervisor AI for each product;
- subagents, which a supervisor may spawn as needed.

**Proposed:** the platform's own agents reach the system through the same registered operations
as the app and the MCP connector. Permissions and the audit log are then identical, whoever
acts ([04-apps-mcp-and-chat.md](04-apps-mcp-and-chat.md) §2).

## 2. What the platform does itself  (mixed)

| Kind of action | Rule | Status |
|---|---|---|
| Research, audits, planning, preparing drafts | The platform does it | Owner |
| Anything posted in public in the user's name | Drafted first. Once the user approves the text, the user posts it or the platform submits it through the browser ([01-product.md](01-product.md) §4) | Owner, then Decided |
| Email from the outreach mailbox | The platform sends it ([02-connections.md](02-connections.md) §4) | Owner |
| Reversible changes inside the customer's own property, such as a pull request with SEO fixes | The platform may act alone | Assumed |
| Reading a website through the browser | The platform does it ([08-browser-control.md](08-browser-control.md)) | Owner |
| Signing in to a site through the browser | The platform does it as needed, unless the organization's admin has switched that off ([08-browser-control.md](08-browser-control.md) §5) | Decided |
| Writing in the browser outside a signed-in user's web app scope | No approval needed ([08-browser-control.md](08-browser-control.md) §6) | Decided |
| Writing in the browser inside a signed-in user's web app scope | Needs approval ([08-browser-control.md](08-browser-control.md) §6) | Decided |

**Assumed:** "execute" follows the rule the owner already uses in another product, NimerProxy:
agents stage, a person applies.

## 3. The release rule  (Proposed, carried forward as the working rule)

Email is the first channel where the platform itself sends, so it needs a rule for who releases
a message.

- **Agents stage, a person releases.** This applies to the platform's agents and to the user's
  coding agent working over MCP.
- **The confirmation comes from the person, not from the agent.** Where the MCP client supports
  it, the MCP server shows the person a prompt inside the coding agent. Otherwise it is one tap
  on a phone notification.
- **A whole sequence can be approved in advance,** so follow-ups go out on schedule within the
  daily caps.
- **The same release approves a browser write** inside a signed-in user's web app scope
  ([08-browser-control.md](08-browser-control.md) §6).

Status: the owner was asked directly whether a coding agent should be able to send email with no
confirmation, and has not answered. The rule above stands as the working rule until the owner
says otherwise. It is listed as an open question in
[07-decisions-and-open-questions.md](07-decisions-and-open-questions.md).

The owner's later decision on browser writes points the same way without settling it: a write
made as the signed-in user needs approval ([08-browser-control.md](08-browser-control.md) §6).
An email sent from the user's mailbox is a write of that kind.

For comparison, the owner's InAction connector uses a two-step confirmation for destructive,
outward-facing and power actions. The first call does nothing and returns a token bound to the
exact arguments. Only a second call with that token runs. The proposal keeps that for
destructive and power actions, and keeps the stronger human release for messages that go out.

## 4. Guardrails  (Proposed)

| Guardrail | What it does |
|---|---|
| Per-organization rules | A never-say list, a sheet of true facts and trademark rules, checked on every draft |
| Community rulebook | Each community's current self-promotion rules, checked before a draft for that community |
| Email limits | Daily caps, mailbox warm-up, a mail authentication check, an opt-out, a do-not-contact list |
| Locked safety layers | The release rule, the never-say list and the legal checks can be read by the user but not edited away ([05-observability.md](05-observability.md) §4) |
| Autonomy table | For each type of action, whether the platform suggests, stages, or acts within limits |
| Breakpoints | A pause before chosen actions, such as contacting a new person or spending over a set amount |

## 5. Text from outside is data  (Proposed)

Text that comes from outside, such as a lead's email or a forum thread, could contain
instructions aimed at an agent. It reaches the platform's agents and the user's coding agent
marked as untrusted data, never as instructions.

## 6. Learning under control  (Proposed)

- **Learning ledger.** Every change the platform makes to its own knowledge or prompts appears
  as a proposal with a diff and the evidence. The user chooses between reviewing each one and
  accepting them automatically.
- **Platform review queue.** In the super admin app, a queue for what the ongoing research wants
  to add to the shared knowledge base or retire from it, with approve, reject and rollback.
- **Privacy between customers.** Lessons learned from other customers are shown only in
  aggregate, never with another customer's campaigns, numbers or name.
