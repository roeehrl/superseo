# 05 — The apps

The screens of the main app and the admin app, chats, how the observability level is
applied, and how the platform reaches a person. Everything is **Proposed** unless marked.

The tables in §2 and §3 name the areas of each app as first drawn. They are not the full
list. The mockups hold 87 screens, 79 for a desktop window and 8 for a phone, 3 notice boards
that show the emails the platform sends to its own users, and 12 workflow diagrams. Each
screen and each notice board is specified in
[18a-screens-product-work.md](18a-screens-product-work.md) or
[18b-screens-control-and-admin.md](18b-screens-control-and-admin.md), and the workflows in
[19-workflows.md](19-workflows.md).

The apps are built for a person who is not there every day
([28-running-alone.md](28-running-alone.md)). A screen first says what runs by itself, and
then what the person may do. Today leads with "Runs alone until" and a date. One sitting a
week, the weekly review, is where the person reads what went out and sets the course.

## 1. Shape  (Owner, D3 and D19)

- Two Expo apps on shared packages. The main app runs on the web, iOS and Android. The admin
  app runs on the web.
- One route tree per app and three width classes. The web build at wide width is the desktop
  app.
- Every screen is declared once in the app's screen list, with its address parameters
  ([01-operations-and-mcp.md](01-operations-and-mcp.md) §11). View state lives in the address.
- The page never holds a capability of its own. Whatever it does, it does through a route.
- The phone is where the platform reaches the person. Its first screen says until when the
  platform runs alone and what stops first. Then come approvals, hand-offs, replies, by-hand
  posts as optional work, and a condensed live status. Graphs, diagrams and the run timeline
  are for wide screens.
- Every address opens on a phone, since there is one route tree. The eight phone screens
  that are drawn are the phone forms of the daily loop. Every other screen opens on a phone
  in a single-column form that is not drawn.

## 2. Main app screens

| Screen | Shows | Mode |
|---|---|---|
| Today | "Runs alone until" with its date, and "First stop": what stops first and why. Then what went out by itself. Then what would move faster with the person, in three groups: approvals, posts by hand as optional work, and hand-offs and questions, each with its draft or brief, the venue's rules and where to post. The headline is never a count of chores | Simple |
| Weekly review | One sitting of about 15 minutes on the day the person chose: what went out by itself and how it did, what was decided without them, each with Undo, standing approvals to renew, give or decline, open questions, optional by-hand work, and then until when the platform runs alone ([28-running-alone.md](28-running-alone.md) §7) | Simple |
| Products | All products with type and status | Simple |
| Product | Profile and open questions, sources, plan with reasons, campaigns, numbers | Simple |
| Campaign | Audience, venues, tasks, schedule, results, proposed revisions | Simple |
| Draft | The editor with versions and authors, the guardrail results, the venue's text tier, "discuss this" | Simple |
| Approvals | Each request with its exact payload, why it still waits, and the history. The Standing tab: every standing approval with its scope, caps, end date, state and what left under it, and the page where one is given, with three real example drafts | Simple |
| Placements | What went out, where, by which route, whether it is live, what it brought | Simple |
| Leads | The CRM: people and organizations, stages, each with its mail threads and events | Simple |
| Inbox | Replies sorted by kind, with draft answers | Simple |
| Numbers | Per product: the funnel for its type, each value with its source and date | Simple |
| Insights | What was noticed, with evidence | Simple |
| Chats | Threads with the orchestrator and the supervisors | Simple |
| Connections | Each provider with health, scopes and its own connect steps | Simple |
| Accounts and browser | Connected accounts with standing, sessions, the live view, recordings, runners. For each account, where its sign-in codes come from (D62) | Simple |
| Rulebook | Each venue's rules, route, text tier and pacing, with the organization's overrides. For Reddit, Hacker News, X replies and Product Hunt, the admin's switch "Let the platform post here as me" (D60) | Simple |
| Agents | The live map: orchestrator, supervisors, subagents, what each is doing and what it has cost | Power |
| Runs | The run timeline with steps, inputs and outputs, replay and fork. This is also the jobs panel that running work is shown on | Power |
| Instructions | The assembled prompt coloured by layer, layered editing, versions, the test bench | Power |
| Knowledge | Tactics with sources and dates, pin or veto, and the learning ledger | Power |
| Diagrams | Strategy map, flow, relationship graph, keyword and community maps | Power |
| Control | The autonomy table with what a standing approval can cover in each row, breakpoints, how long a decision waits before it is taken without a person, budgets and the cost ledger, queues and quotas. "Pause all outbound work", which stops releases under standing approvals too | Power |
| Data | Read-only queries, exports, webhooks, trace export | Power |
| Settings | Members and roles, agent logins and tokens, the showing level, notifications, the backup person who is told when a stop is not acted on, billing, the access log | Simple |

In simple mode every card has a "show work" link into the same trace. The command palette
reaches every operation from the keyboard, and each button can show the call a coding agent
would make for it.

## 3. Admin app screens

| Screen | Shows |
|---|---|
| Customers | Organizations, plans, limits, feature switches, the observability ceiling for each (D22). Standing approvals of each organization as counts by kind and state, never their text or their examples |
| AI | Providers with write-only keys and a live check, a route of (provider, model) pairs per task, prices, budgets and allowances, evaluations, shadow runs |
| Instructions and playbooks | The platform's base instructions, product-type playbooks and locked safety layers, versioned and gated by evaluations |
| Knowledge review | The queue of what research and learning want to add or retire, with approve, reject and rollback |
| Rulebook | Venues, routes, text tiers and pacing, with the date each was last verified |
| Connectors | The platform's own app credentials per provider, quota use and health |
| Operations | Jobs, queues, failures, and kill switches for one customer's agents or for all outbound sending. Stopping outbound sending stops releases under standing approvals too. The notifier's health: notices sent, failed, nudged and escalated, and an alarm for any `stop` notice that reached nobody ([25-running-it.md](25-running-it.md) §9) |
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
| Two-way | An agent opens a thread when it needs something from the user, with a `needs_you` notice (§6). The work goes on meanwhile: a draft that would need a missing fact is written without the claim |
| Memory | What an agent learns in a chat is saved as an editable note on the agent (`agent_notes`; supervisor notes correspond to a product) |
| Over MCP | `superseo_ask` sends a message and returns the reply |
| Privacy | Private to their owner unless shared. No admin route reads them |

## 6. Notifications and nudges: reaching the person

The owner asked that notices and nudges, by email and in the app, are designed and wired up,
so that the person who operates the platform is reached when a hand or a yes is needed. This
section is that design. Its home is [28-running-alone.md](28-running-alone.md) §8. It is
**Proposed** unless a line names a decision.

One notifier sends in-app notices, push and email from the event hub. It runs in the `worker`
([00-overview.md](00-overview.md) §3). It has two duties that pull against each other: reach
the right person at the right strength, and stay quiet otherwise. A platform that works alone
for days must not ask to be watched, and a notice that nudges for ever would itself be
babysitting.

### 6.1 Three urgencies

Every notice has one of three urgencies. The urgency decides the channels and the timing.

| Urgency | When | In the app | Push | Email | Nudges |
|---|---|---|---|---|---|
| `stop` | Work has stopped, or will within 2 days (48 hours) | At once | At once | At once | After 1 hour and after 4 hours, then once a day, until someone acts. Never held by quiet hours |
| `needs_you` | A person's yes is asked | At once | At once outside quiet hours | At once if it expires or is decided without the person within 48 hours. Otherwise in the digest | One, 24 hours before it expires or is decided without the person |
| `fyi` | Something went out or was decided by itself, or a result came in | At once | Never | In the digest | None |

| Urgency | What is told at this urgency |
|---|---|
| `stop` | A standing approval tripped and paused itself (event `standing.paused`, with its trip). A mailbox paused itself. A hand-off waits. A connection or a sign-in was lost. All outbound work was paused. A stream of planned outward work is less than 2 days from its date (event `runway.low`, 28 §6) |
| `needs_you` | An approval request. A standing approval was proposed (`standing.proposed`) or ends in 3 days (`standing.ending_soon`). A question about a fact. A reply to answer. A decision that will be taken without the person when the wait passes: a proposed plan item, a proposed campaign or audience, a revision, a lesson, a later version of a prompt set or the renewal of one that ends ([28-running-alone.md](28-running-alone.md) §4) |
| `fyi` | Something went out by itself (`standing.released`). Something was decided without the person (`decision.defaulted`). A result came in: a placement was seen live, an insight, a reading. A by-hand post was prepared, and its one reminder |

The platform's default for each event is a row of `notification_rules` (§6.6). Two rows are
worth naming, because they replace earlier rules:

- **A hand-off** is a `stop`, with nudge times of its own: 5 and 20 minutes, because its
  session lives 60 minutes
  ([04-connections-and-browser.md](04-connections-and-browser.md) §7). When a hand-off has
  lapsed three times and its task waits for a person, the notice nudges like any `stop`.
- **An approval request** is a `needs_you`. It is in every digest while it waits, and it is
  nudged once, 24 hours before it expires. This replaces the earlier reminders after 2 and 5
  days. It still expires after 7 days, or after the time an admin set with
  `settings.approval_expiry_set`. An approval is never given by default.

### 6.2 Who is reached

| Step | Who gets the notice |
|---|---|
| First | The person it belongs to: the owner of the account or the mailbox, the person who was asked, or otherwise whoever may approve by the approver rule (D45) |
| A `stop` that nobody acted on in 4 hours | Also the organization's **backup person**, set by an admin with `settings.backup_person_set` (`WRITE`, Admin) |
| A `stop` that nobody acted on in 24 hours | Also every owner of the organization |

Where a thing's own rule lets more than one person act on it, each of them is told first
(28 §8.2). The case is a mailbox that paused itself: only the member whose mailbox it is
or an organization owner may resume it
([14-engine-outreach.md](14-engine-outreach.md) §4.4), so its owner and the organization's
owners are told at once. The backup person follows after 4 hours, as for any `stop`.

A notice stops nudging the moment anyone acts on it, and says who did. Acting is a decision on
the thing itself: approving or sending back, giving or declining, taking the hand-off,
reconnecting, resuming, or saying that it should stay as it is. Opening a notice is recorded,
and is not acting.

**Leave it until.** Whoever may act on a `stop` or a `needs_you` notice can answer "Leave it
until" with a date (`notification.snooze`, `WRITE`, Member). The nudges stop until then, and
the thing stays as it is. Every screen that shows it says who left it and until when. On that
date the nudges start again. In the sample world a standing approval on Mastodon paused itself
on a Saturday, and in Monday's weekly review its owner chose "Leave it until Thu 14 Jan":
nothing nudged until Thursday.

### 6.3 What a notice holds

| Channel | What it holds |
|---|---|
| Email | The subject says what is needed and by when: "Approve by Thu: 38 first emails for MrFix". The body has one sentence of what and why, the exact text that would leave (or the scope, for a standing approval), what happens if nobody answers and when, and one button that opens the platform's own page for it. A `stop` email says what stopped, what still runs, and the one thing to do. The emails are specified as `EmailStop` and `EmailNeedsYou` ([18b-screens-control-and-admin.md](18b-screens-control-and-admin.md) §3.7 and §3.8) |
| Push | One line, and the same deep link. From a push on a phone an approval of one item may be given after the phone's own unlock, and it shows the exact payload first. A standing approval is never given from a notice: the link opens its page |
| In the app | The bell in the top bar, and the row on Today. Each notice carries its urgency as a chip: "Stop", "Needs you" or "For your information" ([17-design-language.md](17-design-language.md) §6) |
| The digest | One email on the person's schedule: what needs them, what went out by itself, what was decided without them, and "Runs alone until" with its date. Specified as `EmailDigest` (18b §3.9) |
| The weekly review's email | The digest of the review day, with one button: "Start the review, about 15 minutes" |

**Nothing is approved inside an email or by a link alone.** The button opens the approval page
under the person's own sign-in, and the yes is given there. Every address opens on a phone
(§1), so a link in a notice never ends nowhere.

### 6.4 Quiet hours, the digest and the review day

Each person sets when notices may arrive, with `notification.schedule_get` and
`notification.schedule_set`. The three settings are the caller's own: nobody sets them for
someone else. They are fields of `notification_schedules`
([27-data-model-full.md](27-data-model-full.md) §2).

| | Rule |
|---|---|
| Quiet hours | A start and an end, in the person's own time zone. Between them the push and the email of a `needs_you` notice are held back and sent when the hours end. In-app notices are not held: they are there when the person opens the app. Off until the person sets them |
| What quiet hours never hold | A `stop`. Work has stopped, or a clock is running |
| The digest | One email a day at the time the person chose, and at 07:00 in their time zone, as quiet hours end, until they choose (**Assumed**). A day with nothing to tell sends no digest. A person may switch it off: what would have waited for the digest is then in the app only, and the email at 48 hours and the nudge at 24 hours still come |
| The review day | `review_day`: the day of the person's weekly review, Monday until they choose. On that day the digest is the weekly review's email |
| No second notice | Nothing in a digest is sent a second time as its own notice, apart from the nudges of §6.1. An item that already went out as a notice is in the digest as a line |
| One notice for one sitting | What one turn of a supervisor asks of one person at one urgency goes out as one push and one email that lists each item, not as one for each item. A plan of twelve proposed items is one notice |

### 6.5 The person's own switches

Each person sets, for each kind of event, which channels carry it (`notification.pref_get`,
`notification.pref_set`). The switches are rows of `notification_prefs`
([27-data-model-full.md](27-data-model-full.md) §2).

- A channel may be turned off for `needs_you` and for `fyi`.
- For a `stop`, a channel may be turned off, but not the last one that remains:
  `notification.pref_set` refuses it and says why. A `stop` always has a way to the person.
- `notification.pref_reset` puts every switch back to the platform's default.
- `notification.test_send` sends a test notice to the caller's own devices and to nobody
  else. Devices are kept with `notification.device_list`, `notification.device_register` and
  `notification.device_remove`.

### 6.6 Records and operations

| Table | Holds |
|---|---|
| `notification_rules` | The platform's default for each event: the event, its urgency, its channels, its nudge times, and who is reached |
| `notification_prefs` | A person's own switches |
| `notification_schedules` | A person's quiet hours, digest time and `review_day` |
| `notification_deliveries` | Every notice sent: the channel, when it was sent, whether it was opened, whether it was acted on, and by whom |

| Operation | Effect | What it does |
|---|---|---|
| `notification.list`, `notification.read_mark` | `READ`, `WRITE` | The caller's notices, and marking them read |
| `notification.pref_get`, `notification.pref_set`, `notification.pref_reset` | `READ`, `WRITE`, `WRITE` | The caller's switches (§6.5) |
| `notification.schedule_get`, `notification.schedule_set` | `READ`, `WRITE` | The caller's quiet hours, digest time and review day (§6.4) |
| `notification.rule_list` | `READ` | The platform's defaults: for each event, its urgency, channels, nudge times and who is reached |
| `notification.delivery_list` | `READ` | What was sent to whom, when, and whether it was acted on. The caller's own notices, or everyone's for an admin |
| `notification.snooze` | `WRITE`, Member | "Leave it until" (§6.2). With no date it ends the wait, and the nudges start again |
| `settings.backup_person_set` | `WRITE`, Admin | Names the backup person of the organization |
| `notification.test_send`, `notification.device_list`, `notification.device_register`, `notification.device_remove` | As before | The test notice, and the caller's devices |

Events: `notice.sent`, `notice.nudged`, `notice.escalated` (it went to the backup person or to
the owners) and `notice.acted`. Job kinds: `notify.send`, `notify.nudge` and `notify.digest`.
The roles and releases of every line are in
[20-operation-catalog.md](20-operation-catalog.md).

### 6.7 What the notifier needs

| Channel | Carried by |
|---|---|
| Email | Brevo carries the platform's own email (the service that also sends sign-in links), with its DNS records on `superseo.codonic.dev`, separate from the outreach mailbox ([25-running-it.md](25-running-it.md) §4) |
| Push | The phone app's own push service: Expo's push service for the iOS and Android builds ([00-overview.md](00-overview.md) §2). And web push in a desktop browser, where the person allowed it. A phone with no build installed gets no push: email is the channel that reaches every phone |
| In the app | The event hub's stream, which the page already listens to ([01-operations-and-mcp.md](01-operations-and-mcp.md) §8) |

### 6.8 What goes wrong

| Case | What happens |
|---|---|
| The person's time zone is not known | The organization's is used |
| A notice was held by quiet hours and its approval request expired meanwhile | It is dropped, not sent late |
| A channel fails to deliver | The failure is a row of `notification_deliveries`, and the other channels still carry the notice. The mail-sending service reports a bounce the same way |
| A `stop` notice could not be delivered on any channel | It is itself an alarm to the platform's admin ([25-running-it.md](25-running-it.md) §9). The thing stays stopped, which is the safe state |
| No backup person is set | The 4-hour step is skipped, and the notice goes to every owner after 24 hours. `Settings` says so while none is set |
| The person it belongs to cannot act: they left, or the approver rule changed | It goes to whoever may approve by the rule today |
| Someone acted between a nudge being planned and sent | The nudge is not sent. A person who opens an older notice sees who acted and when |
| Text from outside inside a notice, such as a lead's reply | It is shown as data, in its own voice, and a link in it is never live ([24-security.md](24-security.md) §9.1) |

## 7. Languages  (Decided, D55, with proposed detail)

**Decided:** the app is in English, and support for several locales is built in from the very
beginning, so that a language can be added when it is needed.

**Proposed** way to hold to that from the first screen:

| Topic | Design |
|---|---|
| Strings | No user-facing text is written in a component. Every string has a key in `packages/i18n`, with English as the first catalog. A convention check flags literal text in listed UI props and a test fails when a locale lacks a key |
| Adding a language | One new catalog and its entry in the locale list. No code changes |
| Direction | Layout uses start and end, never left and right, so a right-to-left language such as Hebrew works when it is added |
| Formatting | Dates, numbers, currencies and plurals go through the locale's formatter |
| Server text | Notifications, emails the platform sends to its own users, refusals and the screen list's sentences come from the same catalogs, in the person's locale |
| The person's locale | A setting per person, defaulting to the device's |
| MCP | Tool names, descriptions and operation sentences stay in English. Refusal reasons follow the person's locale only where the text is meant for the person |
| Content is separate | The language of a draft, an email or a store listing belongs to the campaign and its audience, and has nothing to do with the app's locale. Agents write in the campaign's language |
