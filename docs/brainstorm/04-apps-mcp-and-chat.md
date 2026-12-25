# 04 — The apps, the MCP connector and the chats

How people and their coding agents reach the platform. Status labels are explained in
[00-overview.md](00-overview.md).

## 1. The main app  (Owner)

The system is built with React Native, so that it works on the web and as native mobile apps.

**Proposed:**

- Reuse the stack of the owner's InAction product, which already meets this requirement: Expo,
  one route tree per app, and the web build serving as the desktop app.
- A daily queue with push notifications is the main reason for the native app
  ([01-product.md](01-product.md) §7).
- Graph and diagram views are for wide screens. The phone gets a condensed live status with
  approvals and alerts.

## 2. The MCP connector  (Owner)

- The system has an MCP connector, so users can connect their coding agents and work from
  there.
- A user should never have to open the GUI, except for sensitive things and perhaps setup.
- There is full parity between what the GUI can do and what the MCP connector can do.

**Proposed** mechanics:

| Topic | Proposal |
|---|---|
| One registry | Every capability is one registered operation. The app and the MCP server are both thin surfaces over it. A parity test fails the build if they drift. This is the rule the owner already uses in NimerProxy |
| The platform's own agents | They go through the same operations, so permissions and the audit log are identical whoever acts |
| GUI only | A short, explicit list: connecting accounts and granting permissions, entering sign-in secrets, enrolling a browser runner, billing, members and roles, deleting or exporting data, and issuing the MCP tokens themselves |
| Untrusted text | Anything from outside reaches the coding agent marked as data ([03-agents-and-release-rule.md](03-agents-and-release-rule.md) §5) |
| Observability | Anything a user can see or tune in the UI is an operation the coding agent can reach too ([05-observability.md](05-observability.md) §4) |
| Chat | A coding agent can message a supervisor (§5) |
| Releasing messages | See [03-agents-and-release-rule.md](03-agents-and-release-rule.md) §3 |

## 3. The super admin app  (Owner)

- There is a super admin control GUI where everything can be managed.
- AI providers are set up there, "and much more".
- InAction is the reference for how the admin app is separated from the main app, and for
  control.

### 3.1 What InAction does, and how it maps  (Proposed)

| InAction pattern | In SuperSEO |
|---|---|
| Separate apps on shared packages. The session carries the app, and a role counts only in its own app | Two apps: the main app for customer organizations, and a super admin app for the platform team. An admin who opens the main app is an ordinary user there |
| Platform roles: owner, admin, scoped admin, read-only support. Scope filters what a person sees and never removes features | The same four roles |
| "View as": owner only, fresh sign-in, typed reason, 30-minute limit, read-only by default, a banner that cannot be dismissed, full audit | The same, for opening a customer's workspace |
| Walls: some data has no admin route at all | Mailbox contents, private repository code, chat history, browser sessions and connected-account credentials stay unreadable to the platform team, even in "View as" |
| One MCP connector per app, a parity test, written exemptions, two-step confirmation, a call log that includes refused calls | A customer connector and a separate super admin connector. A token for one is refused on the other. Outward messages keep the stronger human release |
| Agent bar: a connected assistant's work shows in the person's open tab, with Stop | The same, so the app follows along while a coding agent works |
| AI screen: providers with write-only keys and a live check, a primary and a fallback model per job, prices kept as data, budgets and allowances per organization, evaluations that gate a change, a shadow run before promotion | The same, where the jobs are the agent roles (orchestrator, supervisor, researcher, drafter and so on) |

### 3.2 What the super admin app would also manage  (Proposed)

| Area | What |
|---|---|
| Customers | Organizations, plans, limits and feature switches per organization |
| Platform instructions | The base prompts, the product-type playbooks and the locked safety layers, each versioned and gated by evaluations |
| Shared knowledge base | A review queue for what the ongoing research wants to add or retire |
| Connector registry | The platform's own app credentials for Google, X, Reddit and GitHub, with quota use and health per provider |
| Operations | Jobs, queues, failures, and kill switches for one customer's agents or for all outbound sending |
| Browser runners | The version and health of customers' own runners, never their contents ([08-browser-control.md](08-browser-control.md) §7) |
| Abuse and compliance | Bounce and complaint rates per customer, suspension, and data export or deletion requests |
| Records | The audit log, MCP connections and calls, "View as" history, app releases |
| Observability levels | The level each organization is allowed ([05-observability.md](05-observability.md) §3). This one is **Decided** |
| Billing | **Assumed:** through NimerPay, as with the owner's other products |

### 3.3 One deviation from InAction  (Proposed)

In InAction a person is not told when an owner views the app as them. SuperSEO holds customers'
code and their outreach mailbox, so every support session would be shown in the customer's own
access log.

## 4. Where to look in InAction

Paths are relative to the owner's InAction repository.

| File | What it settles |
|---|---|
| `docs/architecture/00-overview.md` | The stack, the three apps, the repository layout, dependency injection |
| `docs/architecture/03-backend.md` §3–§4 | Tenancy, the session context, the roles of each app |
| `docs/architecture/06-impersonation.md` | "View as" |
| `docs/architecture/admin-mcp.md` | The connector: parity test, exemptions, confirmation, call log, the second connector |
| `docs/architecture/gui-steering.md` | The agent bar and the levels of showing work |
| `docs/architecture/org-feature-switches.md` | Feature switches per organization |
| `docs/architecture/05-intelligence.md` §8 | Model calls, budgets, the evaluation harness, learning from results |
| `docs/architecture/03-backend.md` §2.11 and §9 | Chat threads and history, budgets, prices kept as data |
| `apps/admin/src/screens/Ai.tsx`, `AiProvidersTab.tsx` | The AI screen of the admin app |

## 5. Chats  (Owner)

The app itself has AI chats as needed, to talk to the orchestrator or to the supervisors, with
proper chat history.

**Proposed** detail:

| Topic | Proposal |
|---|---|
| Who the user talks to | The organization's orchestrator for questions across products, and each product's supervisor for that product. In power-user mode, a specific subagent too |
| Threads | Several per agent, titled and searchable, stored on the server so the history follows the user across devices. A long thread is summarised and continued, as InAction's companion does |
| Anchored threads | "Discuss this" on any draft, plan item, insight or lead opens a thread with that item loaded |
| Same operations | The agent in a chat acts through the registry under the same release rule, and shows the work it did inline |
| Two-way | An agent opens a thread when it needs something from the user, with a notification. This is how the platform asks for more information |
| Visible memory | What an agent learns in a chat is saved as an editable note on the product |
| Over MCP | A coding agent can message a supervisor too |
| Privacy | Private by default, shareable with teammates. The platform team cannot read them |
