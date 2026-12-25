# 04 — The apps, the MCP connector and the chats

How people and their coding agents reach the platform. Status labels are explained in
[00-overview.md](00-overview.md).

## 1. The main app  (Owner)

The system is built with React Native, so that it works on the web and as native mobile apps.

**Decided** (decision 37): the stack is the one of the owner's InAction product, hosted on
Hetzner. It already meets this requirement: Expo, one route tree per app, and the web build
serving as the desktop app.

**Proposed:**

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
| GUI only | **Decided** since (decision 34, §2.3): credentials, issuing tokens, enrolling a runner, changing members and roles, and giving an approval. The earlier proposal also listed billing and deleting or exporting data |
| Untrusted text | Anything from outside reaches the coding agent marked as data ([03-agents-and-release-rule.md](03-agents-and-release-rule.md) §5) |
| Observability | Anything a user can see or tune in the UI is an operation the coding agent can reach too ([05-observability.md](05-observability.md) §4) |
| Chat | A coding agent can message a supervisor (§5) |
| Releasing messages | See [03-agents-and-release-rule.md](03-agents-and-release-rule.md) §3 |

### 2.1 The MCP guidelines  (Owner)

The owner supplied guidelines for the connector on 2026-12-25, with the requirement that the
whole system has a robust MCP. They are kept verbatim in
[mcp-server-guidelines.md](../guidelines/mcp-server-guidelines.md) and the design follows them.
In short:

- **Parity, one implementation, show the work.** An agent can do everything a person can do in
  the page. A tool ends in the same API route the page calls, in-process, as the same caller.
  The agent acts through tools and shows its work in the person's open tab, and showing never
  blocks the work.
- **A registry derived from the routes.** One line per API route with a name, an effect (`READ`,
  `WRITE`, `DANGER`) and one sentence. Everything else is read from the route table. A parity
  test fails the build when a route, a front-end call, a tool or a screen is not covered.
- **Two layers of tools.** A catalog tool and a call tool reach everything. A few high-level
  tools cover the common work: overview, workflows, wait, watch, files, authoring.
- **Sign-in.** OAuth with an approval page that offers levels, bound to one organization. API
  tokens for scripts. A list of agent logins the person can end.
- **Two servers.** One per app, with distinct tool prefixes and no gateway over both.
- **The page.** A declared screen list, view state in the address, one unsaved-edits signal,
  pushed updates, then views, intents, the agent bar, marks and reading.

The guidelines mention a companion file, `GUI_SHOW_YOUR_WORK_GUIDELINES.md`, with a fuller
treatment of marks and overlays. It has not been supplied.

### 2.2 Where the guidelines change the earlier proposals  (mixed)

| Topic | Earlier proposal (§2 and §3.1) | With the guidelines |
|---|---|---|
| Source of the registry | Every capability is a registered operation, and the app and the connector are surfaces over it | The API route table is the source. The registry adds only a name, an effect and a sentence per route. The platform's own agents call the same routes in-process |
| Things only the GUI does | A fixed list of seven | Every capability still gets a route and a registry line. Exceptions are named per operation, and the agent is told where the person does it. Credentials stay in the browser: connecting an account, sign-in secrets, the runner's enrolment code, issuing tokens. **Decided** (decision 34): changing members and roles and giving an approval also stay with the person. Billing changes and deleting data wait for a person's approval, and exporting data is an ordinary operation |
| Confirming a dangerous call | InAction's two steps: the first call returns a token bound to the exact arguments | **Decided** (decision 33): `confirm: true` on a dangerous call that stays inside the platform, as the guidelines say. A person's approval in the app for anything that goes out in the user's name, for billing changes and for deleting data. The two-step token is dropped |
| The call tool | Not discussed | **Decided** (decision 32): three call tools split by effect, read, write and act, where the guidelines have one. The assistant directories reject a tool that mixes safe and unsafe operations |
| Native apps | The agent bar "so the app follows along" | The guidelines describe a web page in a browser tab. **Decided** (decision 36): steering, marks and reading are built for the web build, and the phone apps take no part at first |
| Screens | Expo's route tree per app | One declared screen list is the source, with a test that the route tree matches it |
| "View as" | Available to the platform's owner role | Never offered to an agent |

Two points stay as they were. Driving other websites through the browser runner
([08-browser-control.md](08-browser-control.md)) is unaffected: "never by operating the page"
is about SuperSEO's own page. And connecting the organization's own MCP server as a data source
([05-observability.md](05-observability.md) §5) is a separate matter, where SuperSEO is the
client.

### 2.3 The guidelines' ten decisions  (Decided)

The guidelines list ten decisions for the owner. The owner decided all ten on 2026-12-25, as
below ([07-decisions-and-open-questions.md](07-decisions-and-open-questions.md), decisions 33
to 35 and 38 to 44).

| # | Decision | Answer |
|---|---|---|
| 1 | Shape | Two servers with their own sign-ins and tool prefixes, `superseo_` and `superseoadmin_`, as InAction has for its admin and HR apps. The admin server is reachable only where the admin app is. No gateway. The main server never describes admin operations |
| 2 | Parity | Everything the page can do, with named exceptions |
| 3 | Levels and lifetimes | Main server: Read only, Operate, and Administer for an organization's admins. Read only and Operate last 30 days and renew. Administer lasts 8 hours. Admin server: Read only and Administer, 8 hours each |
| 4 | Never available to an agent | **Decided** (decision 34): anything that takes or hands out a credential, issuing tokens, enrolling a runner, changing members and roles, and giving an approval. Outside that decision, from the guidelines and the walls: "View as", and whatever the walls already keep from the platform team |
| 5 | Danger | **Decided** (decision 33): `confirm: true` for `DANGER` operations. A person's approval in the app for anything that goes out in the user's name (email, a post, a signed-in browser write), for billing changes and for deleting an organization's data. The call answers "waiting for approval" with a link, as NimerPay's live server does. This replaces the two-step token |
| 6 | Tenants | The person picks one organization on the approval page. A person in two organizations approves twice |
| 7 | Pairing | The owner's InAction answer: the agent connects to the focused tab with no prompt, and the bar is the notice |
| 8 | After Stop | The owner's InAction answer: Stop pauses the showing in that tab until the person presses Resume, and the work continues. In a new or reloaded tab the agent may connect again. Stopping the work is a separate operation: pausing the organization's agents |
| 9 | Reading | **Decided** (decision 35): content in the main app. In the admin app, controls only, as the guidelines suggest. InAction allows content in both |
| 10 | Showing | `checkpoints` by default. The run timeline and the queue are the jobs panel |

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
| One MCP connector per app, a parity test, written exemptions, two-step confirmation, a call log that includes refused calls | A customer connector and a separate super admin connector. A token for one is refused on the other. Outward messages keep the stronger human release, and `confirm: true` replaces the two-step confirmation (decision 33) |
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
