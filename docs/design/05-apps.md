# 05 — The apps

The screens of the main app and the admin app, chats, and how the observability level is
applied. Everything is **Proposed** unless marked.

The tables in §2 and §3 name the areas of each app as first drawn. They are not the full
list. The mockups hold 84 screens, 76 for a desktop window and 8 for a phone, and 10 workflow
diagrams. Each screen is specified in
[18a-screens-product-work.md](18a-screens-product-work.md) or
[18b-screens-control-and-admin.md](18b-screens-control-and-admin.md), and the workflows in
[19-workflows.md](19-workflows.md).

## 1. Shape  (Owner, D3 and D19)

- Two Expo apps on shared packages. The main app runs on the web, iOS and Android. The admin
  app runs on the web.
- One route tree per app and three width classes. The web build at wide width is the desktop
  app.
- Every screen is declared once in the app's screen list, with its address parameters
  ([01-operations-and-mcp.md](01-operations-and-mcp.md) §11). View state lives in the address.
- The page never holds a capability of its own. Whatever it does, it does through a route.
- The phone is for the daily queue, approvals, hand-off alerts, replies and a condensed live
  status. Graphs, diagrams and the run timeline are for wide screens.
- Every address opens on a phone, since there is one route tree. The eight phone screens
  that are drawn are the phone forms of the daily loop. Every other screen opens on a phone
  in a single-column form that is not drawn.

## 2. Main app screens

| Screen | Shows | Mode |
|---|---|---|
| Today | The daily queue: tasks with their draft or brief, the venue's rules and where to post. Approvals waiting. Hand-offs waiting | Simple |
| Products | All products with type and status | Simple |
| Product | Profile and open questions, sources, plan with reasons, campaigns, numbers | Simple |
| Campaign | Audience, venues, tasks, schedule, results, proposed revisions | Simple |
| Draft | The editor with versions and authors, the guardrail results, the venue's text tier, "discuss this" | Simple |
| Approvals | Each request with its exact payload, and the history | Simple |
| Placements | What went out, where, by which route, whether it is live, what it brought | Simple |
| Leads | The CRM: people and organizations, stages, each with its mail threads and events | Simple |
| Inbox | Replies sorted by kind, with draft answers | Simple |
| Numbers | Per product: the funnel for its type, each value with its source and date | Simple |
| Insights | What was noticed, with evidence | Simple |
| Chats | Threads with the orchestrator and the supervisors | Simple |
| Connections | Each provider with health, scopes and its own connect steps | Simple |
| Accounts and browser | Connected accounts with standing, sessions, the live view, recordings, runners | Simple |
| Rulebook | Each venue's rules, route, text tier and pacing, with the organization's overrides | Simple |
| Agents | The live map: orchestrator, supervisors, subagents, what each is doing and what it has cost | Power |
| Runs | The run timeline with steps, inputs and outputs, replay and fork. This is also the jobs panel that running work is shown on | Power |
| Instructions | The assembled prompt coloured by layer, layered editing, versions, the test bench | Power |
| Knowledge | Tactics with sources and dates, pin or veto, and the learning ledger | Power |
| Diagrams | Strategy map, flow, relationship graph, keyword and community maps | Power |
| Control | The autonomy table, breakpoints, budgets and the cost ledger, queues and quotas | Power |
| Data | Read-only queries, exports, webhooks, trace export | Power |
| Settings | Members and roles, agent logins and tokens, the showing level, notifications, billing, the access log | Simple |

In simple mode every card has a "show work" link into the same trace. The command palette
reaches every operation from the keyboard, and each button can show the call a coding agent
would make for it.

## 3. Admin app screens

| Screen | Shows |
|---|---|
| Customers | Organizations, plans, limits, feature switches, the observability ceiling for each (D22) |
| AI | Providers with write-only keys and a live check, a route of (provider, model) pairs per task, prices, budgets and allowances, evaluations, shadow runs |
| Instructions and playbooks | The platform's base instructions, product-type playbooks and locked safety layers, versioned and gated by evaluations |
| Knowledge review | The queue of what research and learning want to add or retire, with approve, reject and rollback |
| Rulebook | Venues, routes, text tiers and pacing, with the date each was last verified |
| Connectors | The platform's own app credentials per provider, quota use and health |
| Operations | Jobs, queues, failures, and kill switches for one customer's agents or for all outbound sending |
| Runners | Version and health of customers' runners, never their contents |
| Abuse | Bounce and complaint counts per customer, suspension |
| Support | "View as": owner only, fresh sign-in, a typed reason, 30 minutes, read-only by default. A banner is shown to the platform's person for the whole session, and they cannot dismiss it. The customer sees no banner: they are told through their access log, where each session is written ([24-security.md](24-security.md) §12) |
| Records | The audit log, agent logins and calls, "View as" history, app releases |

The walls in [02-data-model.md](02-data-model.md) §3 hold on every one of these screens.

## 4. Observability levels  (Decided, D22)

- The platform sets a ceiling per organization: Outcomes, Summaries, Read or Full, with a
  per-subject override. Power-user mode is the user's own switch inside that ceiling. The
  mode and the person's theme, day or night, are kept with their showing level
  (`gui.prefs_get`, `gui.prefs_set`), so both follow the person to every device.
- The ceiling covers only what the platform owns: its instructions, playbooks, shared
  knowledge and cross-customer learning. An organization's own material is always visible to
  it.
- **Where it is applied:** in the route, after the handler. Each registry line names the
  subject its answer belongs to. A block above the caller's level is replaced by a labelled
  placeholder. So the page, both MCP servers, exports, the query console and chat cannot
  differ.
- Recording never changes with the level.
- An agent's chat answer is checked for leaks of a hidden platform prompt. This deters and
  does not guarantee.

## 5. Chats  (Owner, D20)

| Topic | Design |
|---|---|
| With whom | The orchestrator across products, a supervisor for its product, and in power-user mode a chosen subagent |
| Threads | Several per agent, titled and searchable, kept on the server. A long thread is summarised and continued |
| Anchored | "Discuss this" on a draft, plan item, insight or lead opens a thread with that item loaded |
| Acting | The agent in a chat acts through routes under the same release rule, and shows its work inline with the same `show` hints |
| Two-way | An agent opens a thread when it needs something from the user, with a notification |
| Memory | What an agent learns in a chat is saved as an editable note on the product |
| Over MCP | `superseo_ask` sends a message and returns the reply |
| Privacy | Private to their owner unless shared. No admin route reads them |

## 6. Notifications

One service sends push, email and in-app notices from the event hub. The ones that matter
most: an approval is waiting, a hand-off is waiting, a lead replied, a task is due, a mailbox
paused itself, a connection lost health. An approval can be given from the notification after
the phone's own unlock, and it shows the exact payload first.

Each person sets, for each kind of event, which channels carry it (`notification.pref_get`,
`notification.pref_set`). The switches are rows of `notification_prefs`
([27-data-model-full.md](27-data-model-full.md) §2). `notification.pref_reset` puts every
switch back to its default. `notification.test_send` sends a test notice to the caller's own
devices and to nobody else.

**Quiet hours and the daily digest** (Proposed). Each person also sets when notices may
arrive, with `notification.schedule_get` and `notification.schedule_set`. Both are the
caller's own: nobody sets them for someone else.

| | Rule |
|---|---|
| Quiet hours | A start and an end, in the person's own time zone. Between them, push and email are held back and sent when the hours end. In-app notices are not held: they are there when the person opens the app |
| What quiet hours never hold back | Three notices: a hand-off that waits, a mailbox that paused itself, and a stop of all outbound work. Each has a person or a clock waiting on it |
| The daily digest | One email a day, at the time the person chose, with what waits for that person: approvals, tasks that need them, replies to read. A day with nothing waiting sends no digest |
| No second notice | Nothing in a digest is sent a second time as its own notice. An item that already went out as a notice is in the digest as a line, and an item first told in the digest is not pushed or mailed again |
| Off | Quiet hours and the digest are both off until the person sets them |

What goes wrong: if the person's time zone is not known, the organization's is used. A notice
held by quiet hours for an approval that has expired in the meantime is dropped, not sent
late. Both settings are fields of `notification_schedules`
([27-data-model-full.md](27-data-model-full.md) §2).

## 7. Languages  (Decided, D55, with proposed detail)

**Decided:** the app is in English, and support for several locales is built in from the very
beginning, so that a language can be added when it is needed.

**Proposed** way to hold to that from the first screen:

| Topic | Design |
|---|---|
| Strings | No user-facing text is written in a component. Every string has a key in `packages/i18n`, with English as the first catalog. A lint rule refuses literal text in screens, and a test fails when a locale lacks a key |
| Adding a language | One new catalog and its entry in the locale list. No code changes |
| Direction | Layout uses start and end, never left and right, so a right-to-left language such as Hebrew works when it is added |
| Formatting | Dates, numbers, currencies and plurals go through the locale's formatter |
| Server text | Notifications, emails the platform sends to its own users, refusals and the screen list's sentences come from the same catalogs, in the person's locale |
| The person's locale | A setting per person, defaulting to the device's |
| MCP | Tool names, descriptions and operation sentences stay in English. Refusal reasons follow the person's locale only where the text is meant for the person |
| Content is separate | The language of a draft, an email or a store listing belongs to the campaign and its audience, and has nothing to do with the app's locale. Agents write in the campaign's language |
