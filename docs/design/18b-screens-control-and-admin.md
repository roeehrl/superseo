# 18b — Screens: control, access, the admin app and the phone

**Status: Proposed.** A line that cites a decision, such as (D34), is **Decided**. A timing
marked Assumed is **Assumed**.

This chapter specifies 42 screens and 3 notice boards: the screens for agents and control,
setup, access for coding agents, the admin app and the phone app, and the three emails the
notifier sends (§3.7 to §3.9). The other 45 screens of the main app, and everything that is
true of the app as a whole, are in
[18a-screens-product-work.md](18a-screens-product-work.md). The two chapters are one
specification in two files.

The platform is built to work alone for days
([28-running-alone.md](28-running-alone.md)). The three screens made for that are in 18a §8,
with the daily loop: the weekly review (`WeeklyReview`, §8.9), the standing approvals
(`StandingApprovals`, §8.10) and the page where one is given (`StandingApprovalDetail`,
§8.11). This chapter holds what stands around them: the switches and the autonomy table, the
"Posts as you" switch of a By hand place, sign-in codes, the settings for what is decided
when nobody answers, and how a person is reached. Decisions 59 to 62 are **Decided**. Every
other rule taken from chapter 28 is **Proposed**.

## 1. How to read this chapter

### 1.1 What is here and what is in 18a

| In 18a | In this chapter |
|---|---|
| The four shells (§1), the menu and the product tabs (§2), the top bar and what Power mode adds (§3), the address scheme (§4), what is true of every screen (§5), how the page stays live and the rules for an agent in the page (§6) | Only what is particular to each screen below |
| The screens of the groups start, daily, product, surfaces, reach and measure. The daily group holds the three screens of running alone: `WeeklyReview`, `StandingApprovals` and `StandingApprovalDetail` (18a §8.9 to §8.11) | The screens of the groups agents, setup, agentnative, admin, adminai and phone, and the three notice boards `EmailStop`, `EmailNeedsYou` and `EmailDigest` (§3.7 to §3.9) |

Each screen has one section, headed by its title and its name in the mockups. The name is
also the screen's id in the screen list (`apps/app/src/gui/screens.ts`, or
`apps/admin/src/gui/screens.ts` for the admin app), so it is the value an agent gives to
`superseo_gui_show` (18a §4, [01-operations-and-mcp.md](01-operations-and-mcp.md) §11). A
notice board is an email and not a screen. It is not in the screen list, and its section
has the headings that §3 gives it.

| Heading | What it says |
|---|---|
| Path | The address, and the view state kept in its query |
| For | What the person comes here to do |
| Who | The lowest role that may open it, and what a lower role sees |
| Parts | What the screen shows, and the operation that feeds each part |
| Actions | Each control, its operation, the effect and release from the catalog, and what the person sees next |
| States | Only what is special to the screen. Loading, a failed read, a failed write, a pause and a hidden block are as in 18a §5. Record states are those of [21-state-machines.md](21-state-machines.md) |
| Agent in the page | The screen's id and parameters, the test ids an agent may anchor a mark to, the words the agent bar adds after "is showing you", and what holds a `show` on this screen. The rules of 18a §6 hold for every entry |
| Opens | The screens it links to |
| Phone | The phone screen that is drawn for the same job, or "single column, not drawn". Every address opens on a phone (18a §5) |

Every operation name is from [20-operation-catalog.md](20-operation-catalog.md). Where a
screen needed an operation the catalog did not have, the catalog gained the line. §7 lists
each need and the line that now covers it, and the sections below use that name.

### 1.2 Addresses

The address scheme is 18a §4, and this chapter follows it. That section gives `/runs`,
`/runs/:run`, `/agents`, `/rulebook`, `/rulebook/:venue`, `/connections`, `/accounts`,
`/sessions/:session` and `/settings/…`, and leaves the rest to this chapter: the paths under
`/agents` and `/settings`, `/notifications`, and the whole tree of the admin app.

| App | Host | Screen and path |
|---|---|---|
| Main | `superseo.codonic.dev` | `Agents` `/agents`. `Instructions` `/agents/instructions`. `Control` `/agents/control`. `Diagrams` `/agents/diagrams`. `Runs` `/runs`. `RunDetail` `/runs/:run`. `Rulebook` `/rulebook`. `VenueDetail` `/rulebook/:venue` |
| Main | The same | `Connections` `/connections`. `Accounts` `/accounts`. `BrowserSession` `/sessions/:session`. `Settings` `/settings`. `Notifications` `/settings/notifications`. `AgentLogins` `/settings/agent-logins`. `Operations` `/settings/operations`. `AccessLog` `/settings/access-log`. `Data` `/settings/data` |
| The API | `api.superseo.codonic.dev` | `OAuthApprove` `/oauth/authorize`. The API serves it, and it is not in the app's route tree ([25-running-it.md](25-running-it.md) §4) |
| Admin | `admin.superseo.codonic.dev` | `AdminOperations` `/operations`. `AdminCustomers` `/customers` and `/customers/:org`. `AdminAbuse` `/abuse`. `AdminSupport` `/support`. `AdminRecords` `/records`. `AdminRunners` `/runners`. `AdminConnectors` `/connectors`. `AdminAI` `/ai`. `AdminRoutes` `/ai/routes`. `AdminEvaluations` `/ai/evaluations`. `AdminInstructions` `/instructions`. `AdminKnowledge` `/knowledge`. `AdminRulebook` `/rulebook` |
| Phone | The main app's own addresses, at the narrow width (18a §1 and §5) | `PhoneToday` `/today`. `PhoneApproval` `/approvals/:approval`. `PhoneHandoff` `/sessions/:session`. `PhonePostByHand` `/briefs/:draft`. `PhoneInbox` `/inbox`. `PhoneReply` `/inbox/:thread`. `PhoneStatus` `/agents`. `PhoneNotifications` `/notifications` |

`CommandPalette`, `AgentShowing` and `ShowTheCall` have no address. They are states of every
screen (§4.5 to §4.7). The three notice boards have no address either: they are emails, and
each link in them opens an address of the main app. The three screens of running alone have
theirs in 18a §4: `/review`, `/standing` and `/standing/:standing`.

The admin tree follows the rules of 18a §4: a collection is a plural noun, a record is the
collection and its id, and view state is in the query. One query name is this chapter's own:
`range`, for a short span of hours or days on a screen of logs, runs or queues. It is not
18a's `window`, which counts in 28-day windows.

### 1.3 Words used in the tables

| Word | Meaning |
|---|---|
| READ, WRITE, DANGER | The operation's effect in the registry |
| none, confirm, person | Its release. For a person in the page, `confirm` opens **the confirm dialog**: it shows what the unconfirmed call answered in `would` (what will happen, in numbers, and what it costs), and the person's click sends the call again with `confirm: true`. `person` makes an approval request, and the page opens it: the call answers `pending_approval`. Where the item is inside an active standing approval it answers `released` with `released_under`, and the item leaves (20 §1). A `person` release is met by an approval row: a person's yes for that item, or a row written by code under an active standing approval whose scope the item is inside (**Decided**, D59, [28](28-running-alone.md) §2.1). No agent gives either kind |
| never | The line is marked `agents: never` (20 §6). Only a person on the app's own session can do it. An agent that calls it is refused with the reason `never` and is told what it can do instead |
| Held | The page did not move for an agent, and said why (§4.6) |
| Hidden | A labelled placeholder, "Hidden at your level: …", put there by the route's filter ([05-apps.md](05-apps.md) §4, [16-knowledge-and-learning.md](16-knowledge-and-learning.md) §13) |
| Stop, Needs you, For your information | The three urgencies of a notice, `stop`, `needs_you` and `fyi`, as their chips read on a screen: Stop in filled magenta, Needs you in a magenta outline, For your information quiet ([28](28-running-alone.md) §8.1, [17-design-language.md](17-design-language.md) §6) |
| Runs alone until, First stop | The date until which the planned outward work goes on if no person does anything, and what ends it first, both from `queue.runway_get` (28 §6). A product has one date: the earliest among its running streams, a stream being one kind of planned outward work of one product in one place. The organization shows two, always together: "First stop", the earliest date among its products, and "Runs alone until", the latest of them. A stream that has already stopped has no date and is listed as stopped, with who it waits for. They are drawn as the horizon: a level line from today to the date, with a tick for each day and a mark labelled "First stop" (17 §2). The organization has one line and each product its own. The word "runway" is never on a screen |
| Standing approval | A scope a person approved once. Inside it the platform releases by itself what passes all eight checks and the second reader (**Decided**, D59, 28 §2). It is given on `StandingApprovalDetail` and nowhere else |

A control the person's role cannot use is shown, disabled, with the role it needs. A screen
the role cannot open says which role opens it. Both are rules of 18a §5.

## 2. Agents and control

Eight screens. Agents, Instructions, Control and Diagrams share one row of tabs under the
menu entry Agents. Runs and Rulebook are menu entries. `RunDetail` opens from a run, and
`VenueDetail` from a place.

Six of them are Power mode screens ([05-apps.md](05-apps.md) §2). 18a §3 says exactly what
Power mode adds: the menu items, the way to the tabs, and "show the call". One kind of
"show the call" is in every mode: on a request or a change that an agent made, the link to
the call that made it (§4.7). Power mode changes no
screen's content and refuses no address, because every card in Simple mode has a "show work"
link into the same trace. Each section says which of these applies to it. Rulebook and
`VenueDetail` are Simple mode screens.

### 2.1 Agents: the live map — `Agents`

**Path:** `/agents`. Query: `agent` (the agent whose panel is open), `range`.

**For:** See who works for whom right now, what each agent is doing, what waits for a person
and what today has cost. A wait holds one item only: the agents go on with every other one
([28-running-alone.md](28-running-alone.md) §4).

**Who:** Viewer. Pausing needs an Admin, and removing a note needs a Member.

**Power mode:** Power mode puts Agents in the menu and gives this screen its tabs to
Instructions, Control and Diagrams. In Simple mode the same screen, with the same parts,
opens from the top bar's "agents working" link (18a §3).

| Part | What it shows | Fed by |
|---|---|---|
| Headline figures | How many agents work now, how many runs wait for a person and since when, today's spend against the day's budget, runs today by state, model calls today | `agent.list`, `run.list`, `budget.get` |
| Who works for whom | A tree: the orchestrator, each supervisor, and the subagents that run under it. Each row has what it is doing in one line, its state, for how long, and its cost today. A row that waits links to where the person acts | `agent.list`, kept live by the event stream |
| The last hours | One lane per agent. A bar is a run with its subagents, and a mark is where it stopped for a person or failed | `run.list` |
| Runs that wait for a person | Each with the kind of wait (approval, hand-off, question, post by hand), since when, and the link to act. A wait that the platform ends by itself says how and when: "decided without you on Tue 09:40" for a decision that can be undone (D61), "tried again later, try 2 of 3" for a hand-off nobody took, "optional" for a post by hand. A question about a fact holds no draft: the draft is written without the claim, and the question is listed here as open (28 §4) | `run.list` by the state `waiting`, `decision.list` |
| Cost today | Spend by product against each budget, the pace to the end of the day, the most expensive run, the median run and the last 28 days | `budget.get`, `budget.ledger` |
| The agent panel | For the chosen agent: what it is for, what it does now, its run and that run's cost against its budget, the operations it may call with their effects, its safety profile, its routes, its instruction layers, its notes | `agent.get`, `agent.type_list`, `agent.note_list` |
| Pause | The state of the organization's switch and of this agent | `org.get`, `agent.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Pause all agents, and resume | `org.agents_pause`, `org.agents_resume` | DANGER, confirm. Admin | The confirm dialog says how many runs will stop. A running step finishes and nothing new starts (D43). A banner says so on every screen |
| Pause one agent, and resume | `agent.pause`, `agent.resume` | WRITE, none. Admin | The row reads "paused". Its queued runs wait |
| Remove a note | `agent.note_remove` | WRITE, none. Member | The note leaves the panel |
| Save or remove an own subagent type (phase 8) | `agent.type_save`, `agent.type_remove` | WRITE, none. DANGER, confirm. Admin | The type is listed with what it may call |
| Chat with it | `chat.thread_open` | WRITE, none. Member | Chats opens on a thread with that agent |

**States:** With no product, the map holds the orchestrator alone and a link to register a
product. An idle agent shows its last run. A run's state reads as chapter 21 §15 gives it:
`queued` "queued", `running` "working", `waiting` "waits for you" or "hand-off", `failed`,
`stopped_budget` "stopped at its budget", `stopped`. A supervisor is never shown as waiting
because one answer is missing: it goes on with its other items, and only the run of that one
item waits. When no model answers, the agent shows
`waiting` with the reason "no model". When the organization is paused, or a platform switch
is on, the banner names which. Which provider and tier ran a call, and what it cost, show
at every level. Why a route was chosen is the subject `model_routes`: its routing rule and
its candidates. That is Hidden below the level Full (16 §13.2). So below Full the panel
names the provider and tier beside each cost, and shows a placeholder for the rule and the
candidates of a route. The model's own id is never shown to an organization (§8, row 26).

**Agent in the page:** Screen `Agents`, parameter `agent`. Marks: `agent-<id>`,
`figure-<name>`, `run-<id>`, `cost`, `pause`. The bar says "the agents map". Held while a
confirm dialog is open or the subagent type form has edits.

**Opens:** `Runs`, `RunDetail`, `Instructions`, `Control`, `Diagrams`, `Chats`, and the
screen where a waiting run is answered: `ApprovalDetail`, `BrowserSession`, `Brief` or
`Chats`.

**Phone:** `PhoneStatus`.

### 2.2 Runs — `Runs`

**Path:** `/runs`. Query: `state`, `agent`, `product`, `by` (who started it), `range`.

**For:** Find any run and watch work as it happens, whoever started it.

**Who:** Viewer. Starting a run needs a Member. Exporting traces needs an Admin.

**Power mode:** Power mode puts Runs in the menu. In Simple mode the address still opens,
with the same parts.

| Part | What it shows | Fed by |
|---|---|---|
| Running now | One card per running run: the agents in it, for how long, the step it is on, its cost against its budget | `run.list` by the state `running` |
| The last hours | Steps stored per interval, split into tool calls and model calls, with marks where a run stopped for a person, stopped at its budget or failed. Counts only | `run.activity` |
| All runs | A table: run, agent, product, what it is for, who started it (a supervisor, a button in the page, a coding agent), state, duration, steps, cost | `run.list` |
| Filters | By state, agent, product, starter and range. They live in the address | `run.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Start a run | `run.start` | WRITE, none. Member | A form asks for the agent type, the product and a brief. The new run appears as `queued`, and `RunDetail` opens |
| Export traces | `run.trace_export` | WRITE, none. Admin | An export is listed on Data with its file |
| Open a row | none | | `RunDetail` |

**States:** The list is live: a run started anywhere appears without a reload, because the
page listens to the event stream and never trusts its own button (01 §11). With no runs, the
screen says what starts one. When more than 20 runs are asked for at once, the rest show as
`queued` with "waiting for a free place" ([24-security.md](24-security.md) §14).
`stopped_budget` rows name the budget that stopped them. A `waiting` row says what it waits
for and how the wait ends: a decision with a default names the time at which the platform
takes it and the run goes on, and a request for one item's yes says that it waits for a
person while the supervisor goes on with its other items (D61, 28 §4).

**Agent in the page:** Screen `Runs`, with the filters as parameters. This is the screen an
agent shows when it started many jobs at once. Marks: `run-<id>`, `running`, `chart`. The
bar says "the runs it started". Held while the start form is open.

**Opens:** `RunDetail`, `Data`.

**Phone:** Single column, not drawn (05 §1). `PhoneStatus` lists the agents at work.

### 2.3 One run, step by step — `RunDetail`

**Path:** `/runs/:run`. Query: `step`, `view` (tree, flat, model calls), `format` (text or
JSON).

**For:** Read one run step by step: what went in, what came out, what it cost and why it
stopped.

**Who:** Viewer. Stop, retry, replay and fork need a Member. The export needs an Admin.

**Power mode:** Power mode adds nothing to the content: "show work" opens this screen in
Simple mode too (18a §3). It adds "show the call" on the buttons, as on every screen.

| Part | What it shows | Fed by |
|---|---|---|
| Header | What the run did in one sentence, who started it, its state, its duration, its cost against its budget, and, if it waits, for what, with the link to act | `run.get` |
| Steps | A tree or a flat list on a time axis. Four kinds: a model call, a tool call (a route call as that agent), a hand-off to a subagent, a wait. Each has its duration and cost | `run.get` |
| The chosen step | What went in and what came out, as text or as JSON. For a hand-off, the brief that was given and what came back. Text from outside is shown as data, marked as such | `run.step_get` |
| The checks | When the step made a draft: the eight checks with the result of each, stored with the version they ran on. Where a standing approval covered the draft, also what the second reader said (the model task `reviewer.second`): agreed or not, with its reason. It is not a ninth check, so the count stays "8 of 8", and a release by itself reads "8 of 8, and the second reader agreed" (28 §2.3) | `draft.get` |
| What this step used | The instruction versions, the knowledge items and facts, the tokens, and the provider and tier that ran it, at every level. At the level Full, also why that route was chosen: the kind and version of the route, its rule and its candidates. Never the model's own id (16 §13.2) | `run.step_get` |
| Try it differently | Replay from this step with changed inputs, or fork. The original run stays as it is | `run.replay`, `run.fork` |
| Around this run | The record it serves, its parent and children, and the approval it waits on, or the standing approval its item left under | `run.get`, `approval.get`, `standing.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Stop the run | `run.stop` | DANGER, confirm. Member | The run becomes `stopped`. What it recorded stays |
| Run it again | `run.retry` | WRITE, none. Member | A new run with the same brief. Only for a failed run |
| Replay from here | `run.replay` | WRITE, none. Member | A new run marked as a replay. It cannot reach outward |
| Fork | `run.fork` | WRITE, none. Member | A new run that goes on from this step |
| Export trace | `run.trace_export` | WRITE, none. Admin | A file, listed on Data |

**States:** `queued` says what it waits for. `running` adds steps as they are stored.
`waiting` names the reason and links to it: an approval, a hand-off, a question, a post by
hand, or "no model". Where the platform will go on by itself, the header says how and when:
the decision is taken after the organization's wait if it can be undone, and a hand-off
nobody took is tried again later, at most 3 times (28 §4). `failed` marks the failed step,
gives the reason and offers the retry.
`stopped_budget` names the budget. `stopped` says who stopped it. A step is `running`,
`done`, `failed` or `waiting`. The level decides how much of a step shows (16 §13.2): names
only at Outcomes, a summary at Summaries, the content at Read and above. The rest is Hidden.
Content past its retention reads "no longer kept", and the step's name, time and cost stay.
An unknown run id gives "not found".

**Agent in the page:** Screen `RunDetail`, parameters `run` and `step`. It is the screen a
tool result names in `show.while` for one job. Marks: `step-<n>`, `stop-reason`,
`check-<n>`, `cost`, `around`. The bar says "run …". Held while the replay form has edits or
a confirm dialog is open.

**Opens:** `Runs`, `Instructions`, `ApprovalDetail`, `StandingApprovalDetail`, `Draft`,
`BrowserSession`, `Data`, and the record the run serves.

**Phone:** Single column, not drawn (05 §1). On the phone a card gives the result and the reason.

### 2.4 Instructions — `Instructions`

**Path:** `/agents/instructions`. Query: `role`, `product`, `layer`, `version`, `compare`,
`view` (by layer or plain).

**For:** Read exactly what an agent is told, layer by layer, and change the organization's
own layers.

**Who:** Viewer reads. A Member saves a draft of the product, campaign and role layers, tests
it and keeps the saved cases. A draft of the organization layer needs an Admin. Making a
draft current needs an Admin.

**Power mode:** Power mode gives the tab that leads here from Agents. In Simple mode the
address still opens, for example from a "show work" link to the layer an item came from.

| Part | What it shows | Fed by |
|---|---|---|
| Role picker | The agent types, the platform's and the organization's own | `agent.type_list` |
| The assembled prompt | The eleven layers of [22-agent-specs.md](22-agent-specs.md) §1.3 in the order the agent reads them, by layer or as plain text. Each block names its layer, version and author. The locked safety layers are in full at every level. The platform base and the playbook show as far as the level allows. The organization's own layers are always in full | `instruction.get` |
| The editor | One of the organization's layers, with the version it started from. What is saved is a draft, which changes no run | `instruction.get`, `instruction.save` |
| Versions | Each version of the layer with its state (`draft`, `current` or `superseded`), its author (a person, a coding agent or a lesson), its difference from the one before, and the result of its last test or "not tested". An item made by a lesson links to the lesson. A lesson that was applied after the organization's wait, with no person, is marked "applied without you", and is undone on `Lessons` (D61, 28 §4) | `instruction.version_list` |
| How this role's work fared | Over 28 days: how much of its work went out by itself under a standing approval, how much was approved as written, edited or sent back, which checks stopped it, and how often the second reader disagreed | `draft.summary` |
| The test bench | The chosen version, a draft included, and the current one run on the organization's saved cases, side by side, with time and cost | `instruction.test` |
| Saved cases | The organization's own cases by model task: the frozen inputs and what is expected. They are private to the organization | `instruction.case_list` |
| What the level shows | The organization's level for each subject, with a link to Settings | `settings.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Save a draft | `instruction.save` | WRITE, none. Member, or Admin for the organization layer | A draft version with the person as author. It changes no run (16 §8) |
| Run the test bench | `instruction.test` | WRITE, none. Member | The cost is stated before it runs. The outputs appear side by side, and the result is kept with the version. This informs the person and is not a gate (16 §8) |
| Make the draft current | `instruction.activate` | DANGER, confirm. Admin | The confirm dialog shows how the draft did on the saved cases, and says plainly when it was not tested. Then runs that start after it use it, and runs under way finish on the version they began with |
| Make an earlier version current | `instruction.rollback` | DANGER, confirm. Member | Only a version that was current before. A rollback is a new version. History is kept |
| Save or remove a case | `instruction.case_save`, `instruction.case_remove` | WRITE, none. Member | The case joins or leaves the bench. Results of past tests keep it |
| Copy as text | none | | The assembled prompt is copied, without Hidden blocks |

**States:** A layer with no version yet shows an empty editor and what the layer is for. A
draft is marked "draft: changes no run", with the result of its last test or "not tested".
With fewer than three saved cases the test bench says so and does not run (16 §8). A draft
can still be made current then, and the confirm dialog says that it was not tested. A save
that conflicts with a locked layer or with the rulebook is refused with the reason
`guardrail`, and the refusal names what it conflicts with. A block above the level is
Hidden. A failed test run shows the run's reason and links to `RunDetail`.

**Agent in the page:** Screen `Instructions`, parameters `role`, `product`, `layer`,
`version`. Marks: `layer-<n>`, `block-<id>`, `diff-<n>`, `version-<n>`, `case-<id>`. The bar
says "the instructions of …". Held while the editor holds unsaved edits: the editor raises
the one unsaved-edits signal.

**Opens:** `Agents`, `Lessons`, `Settings`, `RunDetail`, `AccessLog`.

**Phone:** Single column, not drawn.

### 2.5 Control — `Control`

**Path:** `/agents/control`. Query: `ledger` (by agent type, by product, by run), `range`.

**For:** See how much the platform does alone, and make the rules stricter: what needs a
person's yes for each item, where a run must stop, what the agents may spend, and the
switches that halt work. Nothing here can loosen the release rule (D33, D59): nothing leaves
in a person's name unless a person approved that exact item, or gave a standing approval
whose scope the item is inside ([28-running-alone.md](28-running-alone.md) §1). A standing
approval is given on its own page by a person, never here and never by a row of this table.

**Who:** Viewer reads. Every change needs an Admin.

**Power mode:** Power mode gives the tab that leads here from Agents. In Simple mode the top
bar opens this screen when the agents are paused or the budget is spent (18a §3).

| Part | What it shows | Fed by |
|---|---|---|
| Runs alone | "Runs alone until *date*" and "First stop", for the organization and for each product: what stops first, why, and what a person can do now to move it (28 §6). Then the standing approvals as counts by state: active, paused, proposed, and ending within 3 days, with a link to `StandingApprovals` | `queue.runway_get`, `standing.list` |
| Switches | All agents, all outbound work, and each product: on or off, who set it and when. "All outbound work" holds what would leave under a standing approval too (28 §9). A platform switch that is on is shown too, and cannot be changed here | `org.get`, `product.list` |
| The autonomy table | One row per kind of action of [23-guardrail-catalog.md](23-guardrail-catalog.md) §15, with the floor that cannot be loosened and the organization's stricter setting ([03-agents.md](03-agents.md) §6). A row for what goes out in a person's name reads "a person's yes for the item, or a standing approval the item is inside". It names the kinds a standing approval can cover there (`post_api`, `reply_api`, `review_reply`, `email_first`, `email_answer`, `listing_change`, `directory_form`, `browser_post`), counts the active ones, and says what always needs a yes for the item (28 §2.2) | `settings.get`, `standing.list` |
| Breakpoints | The closed list of 23 §15, each on or off, with its amount where it has one. A breakpoint wins over a standing approval: an item it catches waits for a person's yes (28 §2.3) | `settings.get` |
| Decided without a person | "Decide without me after": the organization's wait, `default_wait_hours`, 24 by default, from 0 to 168 hours. After it the platform takes its own recommended option for a decision that can be undone, records it and marks it (**Decided**, D61). At 0 such a decision is taken at once. Then what waits now, each with the time it will be decided and what the platform would choose, and a table from 28 §4 of what always keeps waiting: an approval request for one item, a standing approval that ends, a mailbox that paused itself, a lesson that rests on text from outside, a paid collection above the budget, discarding a campaign. No fact is ever confirmed by default | `settings.get`, `decision.list` |
| The last stops | The runs a breakpoint or a budget stopped most recently | `run.list` |
| Directives | Per product: a budget share, a focus, a hold or a question for the supervisor | `agent.get` |
| Budgets | By organization, product, campaign and agent, by day and by month, with what is spent | `budget.get` |
| Cost ledger | Cost by day and by agent type, by product or by run, and by provider and tier. Cost is computed from stored tokens and price rows. The split by provider and tier shows at every level (16 §13.2) | `budget.ledger` |
| Queues and quotas | Each queue's depth, and each provider's quota with its use | `budget.quota_get` |
| How much agents show | The person's own showing level for this app | `gui.prefs_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Pause all agents, and resume | `org.agents_pause`, `org.agents_resume` | DANGER, confirm. Admin | As on Agents |
| Pause all outbound work, and resume | `org.outbound_pause`, `org.outbound_resume` | DANGER, confirm. Admin | Approved work waits, and so does everything that would leave under a standing approval (28 §9). Nothing is dropped. The pause is a Stop notice to whoever may approve. On resume each send is checked again as it leaves |
| Pause one product, and resume | `product.pause`, `product.resume` | DANGER, confirm. Admin | That product's runs and outbound work stop |
| Change a row of the table | `settings.autonomy_set` | DANGER, confirm. Admin | The row shows the stricter rule. A change that would loosen the release rule is refused |
| Add a breakpoint | `settings.breakpoint_set` | WRITE, none. Admin | The breakpoint is on. A run that meets it stops and asks. An item that would have left under a standing approval and meets it becomes an ordinary request |
| Remove a breakpoint | `settings.breakpoint_remove` | DANGER, confirm. Admin | The breakpoint is off |
| Set a directive | `agent.directive_set` | WRITE, none. Admin | The supervisor reads it at its next turn |
| Set a budget | `budget.set` | DANGER, confirm. Admin | The new amount, and how much of it is already spent |
| Showing level | `gui.prefs_set` | WRITE, none. Any role | Applies at once, for this person and this app (D44) |
| Ledger as a file | `org.export_start` | WRITE, none. Admin | An export, listed on Data |
| Open the standing approvals | none | | `StandingApprovals`. One is given, renewed or resumed there by a person, and paused, made stricter or ended by any member (28 §2.5) |
| Set the wait before the platform decides | `settings.default_wait_set` | DANGER, confirm. Admin | Preserves existing `answer_by` times on already-waiting decisions and applies the new wait to future decisions |

**States:** At 80% of a budget the row carries a notice. At 100% the runs it covers are
`stopped_budget` and are listed (23 §16). A stopped run holds no process and waits. A
provider that gives no quota shows "not reported". A paused switch shows who paused it. A
breakpoint stops an agent's call and turns it into an approval request. It does not stop a
person who does the same thing in the page (23 §15). When the first stop is under 2 days
away, the first part carries the Stop chip and names it. With no standing
approval, it says that every item waits for a yes, and links to `StandingApprovals`, where
the supervisor's proposals are. While all outbound work is paused, it says that nothing
leaves until a person resumes it, in place of a date. A standing approval that paused itself
is counted as paused, with its trip in words (28 §2.4). A budget that a standing approval
has spent pauses that one approval (`budget`) and stops no run. With the wait set to 0, the
part "Decided without a person" says that a decision that can be undone is taken at once,
and lists nothing as waiting for a time. A Member reads the wait and cannot change it.

**Agent in the page:** Screen `Control`. Marks: `runs-alone`, `standing`, `switch-<name>`,
`autonomy-<row>`, `breakpoint-<name>`, `default-wait`, `decided`, `budget-<level>`,
`ledger`, `quota-<provider>`. An agent at Administer
may call these lines, but each DANGER line answers `needs_confirm` first, and the agent must
bring the person's yes. The bar says "Control". Held while a confirm dialog is open or an
amount is being typed.

**Opens:** `Agents`, `Runs`, `RunDetail`, `Settings`, `Data`, `StandingApprovals`,
`Approvals`.

**Phone:** `PhoneStatus` carries "pause all agents" and "Runs alone until". The rest is a
single column, not drawn.

### 2.6 Diagrams — `Diagrams`

**Path:** `/agents/diagrams`. Query: `product`, `diagram` (strategy, flow, relationships,
keywords, communities), `node`, `zoom`.

**For:** See one product's plan as drawings and follow what is connected to what.

**Who:** Viewer.

**Power mode:** Power mode gives the tab that leads here from Agents. The product screens of
18a carry small versions of the drawings in both modes.

| Part | What it shows | Fed by |
|---|---|---|
| Pickers | The product and one of five diagrams: strategy map, flow, relationship graph, keyword map, community map | `product.list` |
| The drawing | Nodes and links. Choosing a node lights what it is connected to. Nothing is edited here: the plan changes and the drawing follows | `product.diagram_get` |
| The chosen node | What it is, its numbers with their source and date, and links to the plan item or the sources behind it | `product.diagram_get` |
| What the drawing says | Up to three sentences read from the same data, each pointing at stored numbers | `insight.list` |
| The agents map | The agents and the hand-offs between them, as a graph | `agent.map` |
| The same drawing for an agent | The call that returns these nodes and links (§4.7) | `mcp.operation_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Choose a product, a diagram or a node | `product.diagram_get` | READ, none | The drawing, with the choice in the address |
| Zoom | none | | The same drawing, nearer or further |
| Save as a picture | none | | A file made in the page from the drawing on screen |

**States:** With no confirmed plan the screen says so and links to the plan. A source that
is not connected leaves its part of the drawing labelled "not connected", never empty or
zero. A number too small to read is drawn hollow and labelled as too small
([15-measurement.md](15-measurement.md)). A drawing too large for the window groups its
nodes and says how many are inside each group.

**Agent in the page:** Screen `Diagrams`, parameters `product`, `diagram`, `node`. Marks:
`node-<id>`, `link-<id>`, `reading`, and an arrow from one node to another. The bar says
"the … of …". There is nothing to edit here, so it is held only by an open dialog.

**Opens:** `ProductPlan`, `AnswerSources`, `ProductSearch`, `ProductCommunities`, `Agents`.

**Phone:** Single column, not drawn (05 §1).

### 2.7 Rulebook — `Rulebook`

**Path:** `/rulebook`. Query: `route`, `q`, `changed`.

**For:** See, for every place, the route, the text tier and the pacing the agents hold to,
what changed lately, and where the platform posts as the person.

**Who:** Viewer. Asking for a place needs a Member.

**Power mode:** In the menu in both modes. Power mode adds only "show the call".

| Part | What it shows | Fed by |
|---|---|---|
| The places | One row per place: the network, how it is listened to, the route of an original post, the route of a reply, the text tier, the pacing, when it was last verified, and a mark where the organization has an override ([13-engine-communities.md](13-engine-communities.md) §8). A By hand place also says whether "Posts as you" is on, and for which account (D60) | `venue.list` |
| Filters | By route, and by words | `venue.list` |
| Dated changes | Changes that places and providers have announced with a date, on a line | `queue.calendar` |
| What re-verification found | The entries that changed in the last 28 days, and what changed | `venue.list` |
| The rulebook among the checks | Where the rulebook sits in the eight checks, and how often it stopped a draft | `draft.summary` |
| The organization's overrides | The places it tightened, the sites whose route it overrode, and the By hand places where "Posts as you" is on, each with the account, who switched it on and when | `settings.get`, `venue.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Ask for a place | `venue.request_add` | WRITE, none. Member | The request is listed as "asked". The platform's answer comes as a notification |
| Open a place | `venue.get` | READ, none | `VenueDetail` |

**States:** An entry's `verify_state` shows as "verified", "due" or "unverified" (21 §21, 16
§12). An unverified entry falls back to By hand and Assisted draft, and its row says so. A
tightening that a verification run applied provisionally reads "tightened, in review". It
also pauses the organization's standing approvals for that place until a person has read
the change (`rule_changed`, [28-running-alone.md](28-running-alone.md) §2.4), and the row
says so. A By hand place whose switch is off reads "By hand, optional": the platform
prepares the work and offers it, and nothing waits on it (28 §3). A search with no match
offers "Ask for a place".

**Agent in the page:** Screen `Rulebook`, with the filters as parameters. Marks:
`venue-<id>`, `change-<id>`, `override-<id>`. The bar says "the rulebook". Held while the
request form is being typed.

**Opens:** `VenueDetail`, `Calendar`, `Placements`, `StandingApprovals`.

**Phone:** Single column, not drawn. `PhonePostByHand` gives a place's rules in one line.

### 2.8 One place and its rules — `VenueDetail`

**Path:** `/rulebook/:venue`. Query: `action`.

**For:** Read one place's rules, the route and text tier for each action and why, and set
the organization's stricter rule, its route override, or, at a By hand place, the switch
that lets the platform post there as the person (**Decided**, D60).

**Who:** Viewer. Reporting a wrong entry needs a Member. An override and the "Posts as you"
switch need an Admin.

**Power mode:** The same in both modes. Power mode adds only "show the call".

| Part | What it shows | Fed by |
|---|---|---|
| Its rules, in short | The rules as read, quoted, with where they were read. A rule read from a third party and not the place's own page is flagged | `venue.get` |
| The route for each action | The route and the text tier for an original post, a reply and listening, each with the reason | `venue.get` |
| What holds up, and what gets removed | What the research found works there and what is taken down | `venue.get` |
| Pacing | The limits, and what is used this week | `venue.get` |
| What the account needs | The age and standing the place expects, beside the state of the organization's own account | `account.list` |
| Next here | The next task for this place, with its brief or draft | `task.list` |
| The override | The organization's stricter rule, and its route override if it has one, with who set it and when | `venue.get`, `settings.get` |
| Posts as you | Only at a place that is By hand by default: Reddit, Hacker News, X replies and Product Hunt (D60). The state of the switch "Let the platform post here as me" for each of the organization's accounts at the place: off, or "Posts as you", with who switched it on and when. Beside it, as product facts: what the place's own rule says about automated or generated posts, quoted, and what the account risks, a removed post or a restricted or banned account. Its pacing: half the rulebook's pace, and never more than one post a day for each account at the place. And the standing approval of kind `browser_post` that covers it, or "no standing approval: each post waits for your yes" ([28-running-alone.md](28-running-alone.md) §3) | `venue.get`, `standing.list` |
| Last verified | When, by which run, in which state, and what changed | `venue.get` |
| What was placed here before | Each placement and what became of it | `placement.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Tighten this place | `venue.override_set` | WRITE, none. Admin | A stricter text tier, lower pacing or a pause, marked on Rulebook. It only tightens |
| Override the route for one site | `settings.route_override_set` | DANGER, confirm. Admin (D30) | The confirm dialog states the warning in plain words: the site's own rule, quoted, and what the research found happens. The override is stored with who set it and when. It changes the route only: the text tier stays, and each post still waits for a yes |
| Return to the rulebook's route | `settings.route_override_clear` | WRITE, none. Admin | The mark leaves Rulebook |
| Let the platform post here as me, and stop that | `venue.autopost_set` | DANGER, confirm. Admin. Never (D60) | Before it is confirmed, the dialog shows what the place's own rule says about automated or generated posts, quoted, and what the account risks: a removed post, a restricted or banned account. Switched on, the place reads "Posts as you" for that account: the route is Browser, signed in as the person, the platform's own draft may go out there (the place is treated as Draft ok for this organization), and a standing approval of kind `browser_post` can be proposed and given. The switch does nothing by itself: without that standing approval each post still waits for a yes. Switched off, the place is By hand again from the next task, and nothing more leaves there under a standing approval. It is stored on `org_venue_overrides.autopost` |
| Open the standing approval, or propose one | `standing.propose` | WRITE, none. Member | `StandingApprovalDetail`, with the scope for this place and account. Only a person who may approve gives it (28 §2.5) |
| Say that an entry looks wrong | `venue.report` | WRITE, none. Member | The report goes to the platform's review, with the rule as the person read it |

**States:** The three verification states read as on Rulebook. A place that allows no
product posts says so and offers no draft. With no account at the place, the account part
says what is missing. A route override in force shows as a banner. A browser post under an
override still needs a person's approval of the exact text. Where "Posts as you" is on, a
standing approval of kind `browser_post` can stand in for it. Either way the post still
passes the eight checks and pacing, and runs as one session for that account (13 §5.4). A
place that is not in the rulebook gives "not found" and "Ask for a place".

The "Posts as you" part shows only at a place that is By hand by default. While the switch
is off, the part says that work there is optional: the platform prepares it and offers it,
a task that nobody does ends as `not_posted`, and the supervisor plans the unattended effort
elsewhere (28 §3). With no account signed in for the place, the switch is off and says what
is missing. While it is on, a banner in the Needs you outline names the account, who
switched it on and when, the pace, and the standing approval that covers it or that none
does. The pace is checked like any pacing: a post over it waits for the next free day, not
for a person. When a post is removed there, or the account gets a warning, a restriction or
a new challenge at sign-in, the standing approval pauses itself (`removed`,
`account_warning`), a Stop notice goes out, and the banner says which. Only a person resumes
it.

**Agent in the page:** Screen `VenueDetail`, parameter `venue`. Marks: `rule-<n>`,
`route-<action>`, `tier`, `pacing`, `override`, `autopost`, `placement-<id>`. The bar says
"the rules of …". An agent cannot set the "Posts as you" switch: it may bring the person
here. Held while the override dialog or the switch's dialog is open.

**Opens:** `Rulebook`, `Brief`, `Draft`, `Opportunities`, `Accounts`, `Placements`,
`StandingApprovals`, `StandingApprovalDetail`.

**Phone:** Single column, not drawn. `PhonePostByHand` gives the rules in one line.

## 3. Setup

Six screens and three notice boards. Connections and Accounts are menu entries.
`BrowserSession` opens from a session. Settings is a menu entry with a row of tabs:
Organization (the Settings screen), Notifications, Agent logins, Operations, Access log and
Data. Operations and Data are Power mode tabs.

The three notice boards (§3.7 to §3.9) are the emails the notifier sends, one for each
urgency of a notice (**Proposed**, [28-running-alone.md](28-running-alone.md) §8). The
mockups draw them as boards. They are not screens of the app: they have no address, no shell
and no entry in the screen list, so no agent can show, mark or read one. Their sections keep
the form of a screen's as far as it fits. "Path", "Who", "Agent in the page", "Opens" and
"Phone" give way to **Sent when** (the events and the urgency), **To whom** (28 §8.2) and
**What goes wrong**. The Parts table says what the email holds. Its "Fed by" column names
the read that returns the same data in the app: the notifier builds the email from the same
records. The Actions table says where each link leads. An email reads as plain text in a
mail program that shows no pictures, and in one column on a phone. Its words come from the
string catalogs, in the person's own locale ([05-apps.md](05-apps.md) §7).

### 3.1 Connections — `Connections`

**Path:** `/connections`. Query: `connection`, `kind`.

**For:** Connect providers, see each connection's health and what it may do, see which one
will lapse and when, and repair one that lost its health.

**Who:** Viewer reads. "Check now" needs a Member. Everything else needs an Admin.

| Part | What it shows | Fed by |
|---|---|---|
| Headline | How many connections are healthy, which one will lapse first and when, and which one needs a person | `connection.list`, `queue.runway_get` |
| The one that needs a person | What stopped, since when, what work waits because of it and what still runs, how long the repair takes, and the repair itself | `connection.get` |
| What will lapse | Each connection with a known end: a token's expiry, a key's date, a consent that must be given again. Each says when, what work stops then, and that the date is counted in "Runs alone until" ([28-running-alone.md](28-running-alone.md) §6). The earliest is named as the "First stop" where it is the first thing to end | `connection.list`, `queue.runway_get` |
| Connections by kind | Product sources, numbers, networks and mail. Each card has the provider, its label, its health, the access granted (the least that does the job), what it is used for, the last check, the date it lapses where it has one, its limits and, where reads are paid, the month's read budget and spend | `connection.list`, `connection.get`, `budget.get`, `outreach.mailbox_list` |
| What can be connected | The providers not yet connected, with what each would give | `connection.catalog` |
| How a credential is kept | It goes in once and is never returned: a label, a kind, when it was set and when it was last used are all that can be read ([24-security.md](24-security.md) §8) | Fixed text |
| Dated changes | Changes providers announced with a date | `queue.calendar` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Add a connection | `connection.connect` | WRITE, none. Admin. Never (D34) | The provider's own consent page or app install, or a key field. Then the card, as `connecting` and then healthy |
| Repair, or change what it may do | `connection.reconnect` | WRITE, none. Admin. Never (D34) | The consent again, or a new key. A check runs at once |
| Check now | `connection.check` | WRITE, none. Member | The result of the check, with the provider's own error if it failed |
| Change the label or what is read | `connection.update` | WRITE, none. Admin | The card changes. Only a property, app or repository already granted can be chosen |
| Pause, and resume | `connection.pause`, `connection.resume` | WRITE, none. Admin | Collecting and sending on it stop, or go on |
| Remove | `connection.disconnect` | DANGER, confirm. Admin | The stored credential is deleted. Work that needs it waits |
| Change a paid read budget | `budget.set` | DANGER, confirm. Admin | The new monthly amount (13 §9) |

**States:** A connection is `connecting`, `healthy`, `degraded` ("needs attention"), `lost`,
`paused` or `removed` (21 §16). A consent left unfinished for 10 minutes goes back to "not
connected". A lost connection names the work that waits for it, and is a Stop notice at
once to the person it belongs to (28 §8.1). A connection that will lapse warns before it
does: its date is counted in "Runs alone until", it is named on Today and in the digest
while it is the first stop, and when it is under 2 days away the Stop notice for the
stream that needs it goes out (`runway.low`). A token that the provider lets the platform renew is renewed
with nobody's help. What needs a person's consent or a new key waits for a person (D34). A
provider that is not connected is a card under "What can be connected", and screens that
would use it say "not connected" and never show a zero. When a read budget is spent, the
card says that listening there stops until next month.

**Agent in the page:** Screen `Connections`, parameter `connection`. An agent cannot connect
anything. It may bring the person here. Marks: `connection-<id>`, `repair`,
`catalog-<provider>`. The bar says "the connection that needs you". A key field is never
read. Held while a key is being typed. During the provider's consent the tab has left the
app, so there is no view and the agent is told `no_view`.

**Opens:** `Calendar`, `Mailboxes`, `Accounts`, `Numbers`, `Main`.

**Phone:** Single column, not drawn. A lost connection reaches the phone as a Stop notice.

### 3.2 Accounts and browser — `Accounts`

**Path:** `/accounts`. Query: `account`, `sessions` (a filter), `runner`.

**For:** See the accounts that work goes out from, with their standing and pace, how each
one's sign-in codes are entered, and the browser's sessions, recordings, profiles, vault and
runners.

**Who:** Viewer reads. A Member adds, changes, pauses and resumes an account. An Admin
removes one, and manages the vault, profiles, recordings, runners, the sign-in switch and
each account's code source.

| Part | What it shows | Fed by |
|---|---|---|
| Accounts | One row per account: the place, the handle, its owner, its age, its standing, its promotional share against the limit, the pacing left, the places it is signed in (a runner, the cloud), and where it runs: "Runner first, cloud when it is off", "Cloud only" or "Runner only" (D58). Then how its sign-in codes are entered (D62): "By you", "Authenticator", "Mailbox rule" or "Both", and the date its sign-in is expected to lapse, where the site sets one | `account.list`, `account.get` |
| Sessions | Browser sessions with account, task, state and place, filtered by "needs you", running, finished and stopped | `browser.session_list` |
| Recordings | The recording of each finished session | `browser.recording_list` |
| Signed-in profiles | At most one profile per account in each place, the cloud broker or a runner (D58). For each: its place, whether it is ready or needs a sign-in, when it last ran, and how often it was challenged in the last 28 days. An account whose cloud profile was challenged in more than 30% of its sessions (Assumed) carries the suggestion "Runner only". A profile is kept alive: a short visit before its sign-in would lapse, so that the site asks less often ([28-running-alone.md](28-running-alone.md) §5). The row gives the last such visit | `browser.profile_list` |
| The vault | Entries by label and origin, with when each was set and last used. Never a value. An account's authenticator secret is an entry of kind `totp_seed`, write-only like the rest (D62) | `browser.vault_list` |
| Sign-in codes | For each account, over the last 28 days: how many codes the broker entered with nobody there, by source (the authenticator secret, the mailbox rule), and how many sign-ins still went to a person and why (a code by SMS, a CAPTCHA, a device approval, a passkey prompt). Never a code and never a secret: no agent and no screen sees either | `account.get`, `event.list` |
| Runners | Each runner with its label, version, health, when it was last seen, the accounts it holds and its queue | `runner.list`, `runner.get` |
| Sign-in by the platform | Whether the platform may type a sign-in from the vault (D25). While it is off the person signs in through the live view every time, so the platform enters no code either | `settings.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Add an account | `account.add` | WRITE, none. Member | The account by its handle. No credential is asked for |
| Change the label, owner or note | `account.update` | WRITE, none. Member | The row changes |
| Set where the account runs | `account.update` with `runs_on` | WRITE, none. Member | "Runner first, cloud when it is off", "Cloud only" or "Runner only". It holds from the next session. A session that runs is not moved ([04](04-connections-and-browser.md) §7.1, Proposed) |
| Sign the account in, on a runner or in the cloud | `browser.session_open` with `sign_in_at` | WRITE, none. Member | `BrowserSession` opens as a hand-off in that place, and the person signs in through the live view. Handing it back saves that place's profile. Refused for the cloud while the platform's switch "Signed-in sessions in the cloud" is off (Proposed, D58) |
| Read the standing again | `account.standing_check` | WRITE, none. Member | A fresh reading of age and standing |
| Record what happened to an account | `account.standing_report` | WRITE, none. Member | A warning, a hold or a restriction, on the account's history |
| Pause, and resume | `account.pause`, `account.resume` | WRITE, none. DANGER, confirm. Member | All work for the account stops, or goes on |
| Remove an account | `account.remove` | DANGER, confirm. Admin | The account and its browser profile go. Its placements stay |
| Enrol a runner | `runner.enroll_start` | WRITE, none. Admin. Never (D34). Needs a fresh sign-in | A one-time code, shown once, to type on the machine |
| Rename or revoke a runner | `runner.update`, `runner.revoke` | WRITE, none. DANGER, confirm. Admin | The label changes, or the runner's key is refused from then on |
| Store a sign-in secret | `browser.vault_set` | WRITE, none. Admin. Never (D34). Needs a fresh sign-in | The entry by its label. The page seals the secret before it leaves the browser (24 §8). An authenticator secret is stored the same way, as an entry of kind `totp_seed`. It is never shown again |
| Set how sign-in codes are entered | `account.code_source_set` | DANGER, confirm. Admin. Never (D62) | One account at a time: `none` ("By you"), `authenticator`, `mailbox_rule` or `both`. The confirm dialog says what the platform will then do with nobody there. With `authenticator`, the browser broker computes the code from the stored secret and types it as key presses. With `mailbox_rule`, a fixed rule with no model reads the newest message from the site's known sender that arrived within 10 minutes after the site asked, takes the code and hands it to the broker to type. That message is not stored, not shown to any agent and not used for anything else |
| Delete a vault entry | `browser.vault_remove` | DANGER, confirm. Admin | The entry goes |
| Reset a profile | `browser.profile_reset` | DANGER, confirm. Admin | Its cookies are deleted. The next session needs a fresh sign-in |
| Watch, or replay | `browser.session_get`, `browser.recording_get` | READ, none. A replay needs a Member | `BrowserSession`. Watching a recording writes the access log |
| Delete a recording | `browser.recording_delete` | DANGER, confirm. Admin | The recording goes before its retention ends |
| Turn sign-in by the platform on or off | `settings.signin_switch_set` | DANGER, confirm. Admin | Off: the person signs in in the live view, and the platform enters no sign-in code either, whatever an account's code source says |

**States:** Standing reads `good`, `new`, `limited`, `restricted` or `unknown` (21 §25). A
session reads as chapter 21 §14 gives it: "waiting" with what for, "starting", running,
"paused for a hand-off", "finishing", finished, "stopped" or "failed" with the reason. When
a runner has been offline for 5 minutes, an account with a cloud profile that is not set to
"Runner only" goes on in the cloud, and its row says "in the cloud: runner offline since …"
(D58). The sessions of the other accounts wait and say "waiting for the runner". The next
session after the runner is back runs on the runner again.
With no runner enrolled and no cloud profile, signed-in work stays by hand and the card says
how to enrol a runner or sign in in the cloud. A
recording past its retention reads "no longer kept".

Sign-in codes (**Decided**, D62, which replaces the last sentence of D48). When a site asks
for a code and the account's source covers it, the broker enters it, the session goes on,
and nobody is asked. The event `browser.code_entered` is written, with the source and never
the code. For the mailbox rule the access log also gets a row: "a sign-in code was read by
rule from *sender*". `authenticator` is offered only when the account has a `totp_seed`
entry, `mailbox_rule` only when a mailbox is connected, and `both` only with the two. A
choice that lacks its part is shown off, and says what is missing. A code by SMS, a CAPTCHA,
a device approval and a passkey prompt still open a hand-off to a person. With the source
`none`, every code does. A sign-in that will lapse is counted in "Runs alone until", and its
row gives the date. A sign-in that was lost is a Stop notice to the account's owner. A
warning, a restriction or a new challenge at sign-in pauses every standing approval that
sends from the account (`account_warning`, 28 §2.4).

**Agent in the page:** Screen `Accounts`, parameters `account` and `sessions`. Marks:
`account-<id>`, `session-<id>`, `profile-<id>`, `runner-<id>`, `codes-<id>`. The bar says
"your accounts". The vault and the enrolment code are never read, and no agent sets a code
source. Held while the enrolment dialog, a vault field or the code-source dialog is open.

**Opens:** `BrowserSession`, `VenueDetail`, `Placements`, `Connections`, `AccessLog`,
`StandingApprovals`.

**Phone:** `PhoneHandoff`, for a session that waits. The rest is a single column, not drawn.

### 3.3 A browser session — `BrowserSession`

**Path:** `/sessions/:session`. Query: `at` (a place in the recording), `step`.

**For:** Watch one browser session, take it over when it needs a person, hand it back, or
stop it.

**Who:** Viewer watches. Taking over, handing back and stopping need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Header | What the session is asking for, why it is held, until when, and for a hand-off which try this is, of 3 | `browser.session_get` |
| Live view | The page as the session sees it, with the state of the session. After "Take over", the person's keys and pointer go to that page | `browser.frame_get`, and the live stream while a person is attached |
| The recording | A time line of the session: when the Operator worked and when it was held, with replay | `browser.recording_get` |
| What the Operator did | Each step: what it read, typed or pressed, with the cost. A sign-in code that the broker entered is a row here with its time: "a code was entered from the authenticator" or "a code was read from the mailbox by rule". The row never holds the code: the broker types, and the Operator, every other agent and every screen do not see it (D62) | `browser.session_get` |
| Whose hands are on the keyboard | The Operator, the person, or nobody | `browser.session_get` |
| The task and the sites | The task this session serves, and the sites it may touch. The task fixes that list, and nothing in the session can widen it | `browser.session_get`, `task.get` |
| Session facts | The account, the place it runs (the cloud broker or a runner), and when it runs in the cloud because the runner is off, that reason (D58). When it started, its deadline | `browser.session_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Take over | `browser.handoff_take` | WRITE, none. Member. Never | The live view takes the person's keys and pointer |
| Hand back | `browser.handoff_return` | WRITE, none. Member. Never | The session is `running` again and the Operator goes on |
| Stop the session | `browser.session_close` | WRITE, none. Member | "Finishing": the profile is written back first. Then "stopped" |
| Replay | `browser.recording_get` | READ, none. Member | The recording plays. The access log gets a row |
| Ask another member to take it | `browser.handoff_assign` | WRITE, none. Member | The member named is told, and the nudges go to them. Any member who may take it still can |

**States:** "Starting" while the profile is copied. Running: the live view, the steps and
"Stop the session". `handoff`: "paused for a hand-off", why, and "Take over". What opens
one: a first sign-in, a code by SMS, a CAPTCHA, a device approval, a passkey prompt, or a
code that the account's source does not cover. A code from an authenticator app or from the
connected mailbox is entered by the broker where the account is set so, and opens no
hand-off (D62, [28-running-alone.md](28-running-alone.md) §5). The hand-off itself is
`open`, `taken`, `returned`, `lapsed` or `cancelled`. It is a Stop notice: in the app, by
push and by email at once, never held by quiet hours. Its nudges come at 5 and at 20
minutes, because the session lives 60 minutes. It lapses when nobody takes it in 60 minutes
(Proposed), or when the person who took it is idle for 10 (Assumed, 21 §14). A lapsed
hand-off loses no work and stops nothing else: the session is closed and the task is tried
again later, at most 3 times (D61, 28 §4). After the fourth lapse (once all 3 retries are used, when `handoff_tries` is 3) the task waits for a
person, on Today under "Would move faster with you", and nudges like any Stop: after 1 hour,
after 4 hours, then once a day, until someone acts or answers "Leave it until" (28 §8).
Finished: the recording
only. Failed: the reason, and whether the next session needs a fresh sign-in. When the
runner cannot be reached the live view says so. When the platform has stopped browser work,
the screen says "stopped by the platform".

**Agent in the page:** Screen `BrowserSession`, parameter `session`. The screen does not register a view (`registersView: false`, matching 01 §11 and 24 §6), so neither the live view frame nor session controls are shown to or controlled by an agent through page-view registration. An agent sees a frame through `browser.frame_get`, which returns nothing while a person is attached, and cannot take over or hand back.

**Opens:** `Accounts`, `RunDetail`, `Main`, and the product screen of the task.

**Phone:** `PhoneHandoff`.

### 3.4 Settings — `Settings`

**Path:** `/settings`. Query: `section`.

**For:** Manage who is in the organization, who may approve, what the platform decides when
nobody answers and who is told second, how much the agents show, what the organization sees
of the platform's own material, its languages, its billing and the organization itself.

**Who:** Viewer reads, and changes their own profile, sessions and showing level. An Admin
changes members, rules and the organization. An Owner changes billing, makes or unmakes an
owner, and deletes the organization.

| Part | What it shows | Fed by |
|---|---|---|
| People | Members with role, state and last sign-in. Open invitations. The invite form | `member.list` |
| What each role may do | Owner, Admin, Member and Viewer against the kinds of action. A role counts in this app only | The registry, through `mcp.operation_list` |
| Who may approve a release | The rule (`any_member`, `admins` or `account_owner`) and who can approve today under it (D45). The same people give, renew and resume a standing approval (D59, [28-running-alone.md](28-running-alone.md) §2.5) | `settings.get`, `member.list` |
| Running alone | Three things. The backup person: the member who is also told when a Stop notice was not acted on in 4 hours (28 §8.2). It is set here. "Decide without me after": the organization's wait, `default_wait_hours`, as a line that is read only here, with a link to `Control`, where an Admin sets it (D61, 28 §4). And the standing approvals as a count, with a link | `settings.get`, `member.list`, `standing.list` |
| Agent logins | A count and a link | `mcp.login_list` |
| How much agents show | The person's own level: `off`, `result`, `checkpoints` or `steps` (D44) | `gui.prefs_get` |
| What the organization sees | The ceiling the platform set, and the organization's own level inside it, for each subject of 16 §13.2 | `settings.get` |
| The organization | Name, time zone, default language and the other languages (D55), reminder times, how long an approval request waits | `org.get`, `settings.get` |
| Learning | Whether lessons need review, and whether lessons are shared. A lesson that waits for review and does not rest on text from outside is applied after the organization's wait, which is set on `Control`. One that rests on text from outside keeps waiting (28 §4) | `settings.get` |
| Billing (phase 9) | The plan, its limits, use against them, the next invoice and past invoices | `billing.get`, `billing.invoice_list` |
| My sign-in | The person's own sessions | `member.session_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Invite a person, or withdraw an invitation | `member.invite`, `member.invite_cancel` | WRITE, none. Admin. Never (D34) | The invitation is listed as open, or leaves the list |
| Send an open invitation again | `member.invite_resend` | WRITE, none. Admin. Never (D34) | The same address and the same role. The earlier link stops working |
| Change a role | `member.role_set` | DANGER, confirm. Admin. Never. Needs a fresh sign-in | The new role. Only an owner makes or unmakes an owner |
| Remove a member | `member.remove` | DANGER, confirm. Admin. Never. Needs a fresh sign-in | The member goes. Their agent logins and API tokens end at once |
| Change my name, language or time zone | `member.profile_update` | WRITE, none. Any role | Applies at once |
| End one of my sessions | `member.session_end` | DANGER, confirm. Any role | That device is signed out |
| Set who may approve | `settings.approver_rule_set` | DANGER, confirm. Admin | The rule, and the list of who can approve under it |
| Set how long a request waits | `settings.approval_expiry_set` | WRITE, none. Admin | From 1 to 14 days, 7 by default. A request for one item is never decided by default: it expires |
| Set the backup person, or clear the name | `settings.backup_person_set` | WRITE, none. Admin | The member named is told. From then on a Stop notice that nobody acted on in 4 hours also goes to them. With the name cleared, the 4-hour step is skipped |
| Change the wait before the platform decides | none | | `Control`, where an Admin sets it with `settings.default_wait_set` |
| Set my showing level | `gui.prefs_set` | WRITE, none. Any role | Applies at once, in this app |
| Change the organization | `org.update`, `settings.update` | WRITE, none. Admin | Name, time zone, languages, reminder times, the learning switches, the organization's own level |
| Open the payment page | `billing.portal_open` | WRITE, none. Owner | The payment provider's own page, where card details are typed |
| Change or end the plan | `billing.plan_change`, `billing.cancel` | DANGER, person. Owner (D33) | An approval request that shows the plan and price before and after |
| Delete the organization | `org.delete` | DANGER, person. Owner (D33). Needs a fresh sign-in | An approval request that shows what will be deleted |

**States:** With one member the approver rule says that this person gives every yes, for an
item or for a standing approval, and the backup part says that there is nobody else to
tell. With no backup person set, a Stop notice that nobody acted on goes to every owner
after 24 hours, as always, and the part says that nobody is told at 4 hours. An
invitation is open until it is taken up, withdrawn or out of date. Before phase 9 the
billing part says the plan is internal and offers no change. A level the organization chose
above the platform's ceiling is shown as cut to the ceiling. The last owner cannot be
removed or lowered: the refusal has the reason `state`.

**Agent in the page:** Screen `Settings`, parameter `section`. Marks: `member-<id>`,
`approver-rule`, `backup-person`, `showing-level`, `level`, `languages`, `billing`. The
member lines are `never`, so an agent can only bring the person here. The bar says
"Settings". Held while the invite form is being typed or a dialog is open.

**Opens:** `Notifications`, `AgentLogins`, `Operations`, `AccessLog`, `Data`, `Control`,
`Accounts`, `StandingApprovals`.

**Phone:** Single column, not drawn.

### 3.5 Data — `Data`

**Path:** `/settings/data`. Query: `part` (query, exports, traces, webhooks, kept).

**For:** Ask read-only questions of the organization's own data, and carry data out by
export, webhook and trace export.

**Who:** A Viewer sees the files they may read, the events and how long things are kept. The
query console, exports, webhooks and trace export need an Admin. Deleting a class of data
needs the Owner.

**Power mode:** Power mode gives the tab that leads here from Settings (18a §3). The address
opens in either mode.

| Part | What it shows | Fed by |
|---|---|---|
| Query | A console over the organization's reporting views. It is read-only, and its answer passes the same level filter as every other read. The result is a table with its row count and time | `org.query_run` |
| Saved queries and history | The organization's saved queries by name, and the person's own history of the queries they ran. A saved query holds its text and no result | `org.query_list` |
| The same question as a call | The call a coding agent would make for the query on screen (§4.7) | `mcp.operation_get` |
| Exports | Each export with what it holds, its state and its file. The exports that repeat, with how often and the last and next run | `org.export_list`, `org.export_schedule_list`, `file.list` |
| Numbers as a file | Values with their sources | `metric.export` |
| Trace export | What is sent (time and cost, or also what went in and out) and where to: the standing destination with its address, what is carried and when its header was set. Never the header | `run.trace_destination_get` |
| Webhooks | Each address with its events, its state (`active`, `failing` or `paused`) and its last deliveries. Deliveries are signed | `event.webhook_list`, `event.webhook_delivery_list` |
| Events | The newest event number and the events after a cursor | `event.cursor_get`, `event.list` |
| How long things are kept | Each kind of data with its period and the platform's longest | `settings.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Run | `org.query_run` | READ, none. Admin | The rows. A statement that would change a row is refused with the reason `invalid`, and the screen says "nothing ran" |
| Save a query, or remove one | `org.query_save`, `org.query_remove` | WRITE, none. Admin | The query is listed by its name, or leaves the list. Saving runs nothing |
| New export | `org.export_start` | WRITE, none. Admin | The export is listed as preparing, then with its file |
| Make an export repeat, or end that | `org.export_schedule_set` | WRITE, none. Admin | The schedule with its next run. Each run is listed as an export like any other |
| Download a file | `file.get` | READ, none | A short-lived link |
| Delete a file | `file.delete` | DANGER, confirm. Admin | The export or upload goes |
| Export traces | `run.trace_export` | WRITE, none. Admin | A file, or a delivery to the standing destination |
| Set the destination for traces | `run.trace_destination_set` | DANGER, confirm. Admin | The confirm dialog names the outside address and what is carried. The header is typed once and is never shown again |
| Add or change a webhook | `event.webhook_save` | DANGER, confirm. Admin | The confirm dialog names the outside address and the events. The signing secret is shown once |
| Send a test | `event.webhook_test` | WRITE, none. Admin | The delivery and its outcome |
| Resume a paused webhook | `event.webhook_resume` | WRITE, none. Admin | The webhook is `active` again. Sending starts with the next event |
| Remove a webhook | `event.webhook_remove` | DANGER, confirm. Admin | The address goes |
| Shorten or restore a period | `settings.retention_set` | DANGER, confirm. Admin | The new period. It can be shortened, and never made longer than the platform's |
| Delete a class of data | `org.data_delete` | DANGER, person. Owner (D33) | An approval request that shows the counts |

**States:** An answer too long for one page is cut, with how to narrow it. A column that
holds a subject above the level is Hidden. An export is preparing, ready or failed. A
delivery that fails is tried 12 times over 24 hours, with growing gaps, and the webhook
shows as `failing` meanwhile. Then the webhook pauses itself and says so, and the person who
made it is told. It never resumes by itself
([01-operations-and-mcp.md](01-operations-and-mcp.md) §8). What it missed is read with
`event.list`. `event.list` says when a cursor is too old. With no webhook, the part says
what one is for. With no destination set, a trace export is a file.

**Agent in the page:** Screen `Data`, parameter `part`. Marks: `result-row-<n>`,
`export-<id>`, `webhook-<id>`, `kept-<kind>`. The bar says "a query result". Held while a
query is typed and not yet run. The header of the trace destination is never read.

**Opens:** The other `Settings` tabs, `RunDetail`, `AccessLog`.

**Phone:** Single column, not drawn.

### 3.6 Notifications — `Notifications`

**Path:** `/settings/notifications`. The list of notices itself is at `/notifications`
(§6.8).

**For:** See how the platform reaches this person when it needs them, choose the channels
where the choice is theirs, set quiet hours, the digest and the day of the weekly review,
and check what was sent.

**Who:** Viewer. The switches, the schedule and the devices are the person's own. The
platform's defaults are read only. A person sees their own deliveries. An Admin sees every
member's, so that someone can check that a Stop reached a person.

| Part | What it shows | Fed by |
|---|---|---|
| The three urgencies | Every notice has one ([28-running-alone.md](28-running-alone.md) §8.1), shown as a chip. **Stop** (`stop`): work has stopped, or will within 2 days (48 hours). It goes in the app, by push and by email at once, is never held by quiet hours, and nudges after 1 hour, after 4 hours and then once a day, until someone acts. **Needs you** (`needs_you`): a person's yes or answer is asked. It goes in the app at once, by push at once outside quiet hours, and by email at once if it expires or is decided without the person within 48 hours. Otherwise it is in the digest. It has one nudge, 24 hours before. **For your information** (`fyi`): something went out by itself, something was decided without the person, a result came in. It goes in the app and in the digest, and never as a push | `notification.rule_list` |
| What tells you what | Each kind of event with its urgency, against each channel: in the app, push and email. The platform's default for an event is a row of `notification_rules`: its urgency, its channels, its nudge times and who is reached. A hand-off keeps its own nudge times, 5 and 20 minutes (§3.3). The person's own switches are rows of `notification_prefs`. A switch may turn a channel off for Needs you and For your information. The last remaining channel of a Stop cannot be turned off: that switch is shown locked, with the reason. One service, the notifier, sends all three from the event hub ([05-apps.md](05-apps.md) §6) | `notification.rule_list`, `notification.pref_get` |
| When they may arrive | The person's own quiet hours, the time of their digest, and the day of their weekly review (`review_day`, Monday by default). Beside them: quiet hours never hold a Stop (05 §6.4) | `notification.schedule_get` |
| Who else is told | The order of 28 §8.2, in words. A notice goes first to the person it belongs to: the owner of the account or mailbox, the person who was asked, or otherwise whoever may approve (D45). A mailbox that paused itself is told at once to its owner and to the organization's owners, since any of them may resume it. A Stop that nobody acted on in 4 hours also goes to the organization's backup person, who is named here. After 24 hours it goes to every owner. A notice stops nudging the moment anyone acts on it, and says who did | `settings.get`, `member.list` |
| Recent | The latest notices, each with its chip and where it leads. A Stop or a Needs you also says whether it was acted on and by whom, or who left it and until when | `notification.list` |
| What was sent | One row for each notice sent: the channel, when it was sent, whether it was opened, whether it was acted on and by whom, and each nudge and each copy that went further. They are the rows of `notification_deliveries` | `notification.delivery_list` |
| Where they reach you | Each device with its app, when the last push was delivered, and whether push is on. The phone app, which is the iOS and Android builds, gets push through its own push service, Expo's. A desktop browser gets web push where the person allowed it. Email is the channel that reaches every phone (05 §6.7) | `notification.device_list` |
| Approving from a notice | What a push with actions looks like: it shows the exact payload first and asks for the phone's own unlock (§6.0). Nothing is approved inside an email or by a link alone, and a standing approval is given only on `StandingApprovalDetail` | Fixed text |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Change one switch | `notification.pref_set` | WRITE, none | Applies at once, for this person only. A change that would turn off the last channel of a Stop is refused, and the switch says why |
| Set quiet hours, the time of the digest or the day of the weekly review | `notification.schedule_set` | WRITE, none | Applies from the next notice, for this person only |
| Leave it until | `notification.snooze` | WRITE, none. Member | On a Stop or a Needs you that the person may act on. A date is asked for. The nudges stop until then, the thing stays as it is, and every screen that shows it says who left it and until when. On that date the nudges start again (28 §8.2). The same control with no date ends it early |
| Mark as read | `notification.read_mark` | WRITE, none | The notice is no longer new. A Stop goes on nudging: only an act or "Leave it until" ends that |
| Remove a device | `notification.device_remove` | WRITE, none | No more push to it |
| Send me a test | `notification.test_send` | WRITE, none | One test notice, on the person's own devices and nobody else's |
| Back to the defaults | `notification.pref_reset` | WRITE, none | Every switch returns to the platform's default in `notification_rules` |
| Change the backup person | none | | `Settings`, where an Admin sets it with `settings.backup_person_set` |

**States:** With no device, the push column is off and says how to get push: install the
phone app, or allow notices for the web build on the phone. A Stop then still goes by email
and in the app. When the device refuses push, the device row says so. Quiet hours are off
until the person sets them, and they never hold a Stop. What they do hold, the push and the
email of a Needs you, is sent when they end, and a held notice for a request that has
expired in the meantime is dropped, not sent late (05 §6.4 and §6.8). The digest is on from
the start, at 07:00 in the person's time zone until they choose a time (matching `notices.ts` and `people.ts`). A person
may switch it off: what would have waited for it is then in the app only, and the email at
48 hours and the nudge at 24 hours still come. What the digest told is not sent again as its
own notice, apart from the one nudge of a Needs you, and a day with nothing to tell sends no
digest (§3.9). A notice whose thing was acted on says who did and when, and offers nothing
more. Opening a notice is recorded and is not acting. One that was left says who left it and
until when. With no backup person set, "Who else is told" says that the 4-hour step is
skipped.

**Agent in the page:** Screen `Notifications`. Marks: `urgency-<name>`,
`pref-<event>-<channel>`, `schedule`, `backup-person`, `device-<id>`, `notice-<id>`,
`delivery-<id>`. The bar says "your notification settings". Held only by an open dialog.

**Opens:** `PhoneNotifications` (the list), `Settings`, `WeeklyReview`,
`StandingApprovalDetail`, the other `Settings` tabs.

**Phone:** `PhoneNotifications`.

### 3.7 The email for a stop — `EmailStop`

A notice board: an email, not a screen (§3).

**For:** Tell the right person at once that work has stopped, or will within 2 days (48 hours): what
stopped, what still runs, and the one thing to do.

**Sent when:** For a notice of the urgency `stop`
([28-running-alone.md](28-running-alone.md) §8.1). Six things make one: a standing approval
paused itself on one of its trips (the event `standing.paused`), a mailbox paused itself
(`mailbox.paused_itself`), a hand-off waits (`handoff.opened`), a connection or a sign-in
was lost (`connection.lost`, `mailbox.access_lost`), all outbound work was paused
(`pause.started`), and a stream is less than 2 days from its date (`runway.low`). The email is sent at
once, with the push and the in-app notice, by a job of the kind `notify.send`. Quiet hours
never hold it. While nobody acts, a job of the kind `notify.nudge` sends it again after 1
hour, after 4 hours, and then once a day. A hand-off has its own nudge times, 5 and 20
minutes, because its session lives 60 minutes (§3.3).

**To whom:** First the person it belongs to: the owner of the account or the mailbox, the
person who was asked, or otherwise whoever may approve by the approver rule (D45). For a
mailbox that paused itself, each person who may resume it: the member whose mailbox it is,
and each organization owner (28 §8.2, [05-apps.md](05-apps.md) §6.2). If nobody
acted on it in 4 hours, also the organization's backup person. After 24 hours, every owner.
A copy that goes further says who was told first and since when nobody has acted. It stops
nudging for everyone the moment anyone acts on it or answers "Leave it until", and the
notice then says who did (28 §8.2).

| Part | What it shows | Fed by |
|---|---|---|
| Subject | What stopped and since when, with the product: "Stopped: hopsesh on Mastodon paused itself, Sat 16:40". A nudge and a copy that goes further keep the same subject, so a mail program keeps them in one thread | The record named below |
| Chip and sender | "Stop", in magenta, the organization's name, and the platform's own sending address. Never the outreach mailbox ([25-running-it.md](25-running-it.md) §4) | Fixed |
| What stopped, and why | One sentence. For a standing approval, its trip in words, such as "the instance's moderators removed Saturday's weekly note" for `removed`. For a mailbox, the level it passed. For a hand-off, what the site asked for and which try this is, of 3. For a connection or a sign-in, what was lost and the provider's own reason. For a pause of all outbound work, who paused it. For a stream less than 2 days from its date, the stream, its date and why it stops then | `standing.get`, `outreach.mailbox_get`, `browser.session_get`, `connection.get`, `account.get`, `org.get`, `queue.runway_get` |
| What still runs | What the stop does not touch, so that the person can judge how soon to come: the other standing approvals, the other products, and "Runs alone until *date*" for the rest | `queue.runway_get`, `standing.list` |
| The one thing to do | One sentence, and the one button | The same record |
| If nobody acts | What happens, and when. The thing stays stopped: nothing is resumed by default (D61). Who is told next, and at what time. For a hand-off: the session closes after 60 minutes, and the task is tried again later, at most 3 times | `notification.rule_list`, `settings.get` |
| Footer | Why this person got it, the link to their notification settings, and that the last channel of a Stop cannot be switched off | `notification.pref_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| The one button | none | | The platform's own page for the thing, under the person's sign-in: `StandingApprovalDetail` for a standing approval that paused itself, `Mailboxes` for a mailbox, `BrowserSession` for a hand-off (`PhoneHandoff` on a phone), `Connections` for a lost connection (lost account sign-ins notify through `handoff.opened` -> `BrowserSession`), `Control` for a pause of all outbound work, `Main` when "runs alone" fell under 2 days |
| "Or leave it until a date", a plain link under the button | none | | Opens `Notifications?notice=<id>` focused on "Leave it until". The date is given there, under the person's sign-in |
| Notification settings | none | | `Notifications` |

The email holds no control that acts. Resume, Take over, Reconnect and "Leave it until
*date*" (`notification.snooze`) are on the page the button opens: nothing is approved,
resumed or put off inside an email or by a link alone (28 §8.3).

**States:** One email in six variants, by what stopped. They differ in three places only:
the sentence, the page the button opens, and the line "If nobody acts". A nudge is the same
email with one line on top, such as "Still stopped, 4 hours", and nothing else new. A copy
that goes further adds who was told first. The variant for a standing approval also gives
what left under it before it paused, as a count, with a link to the list
(`standing.release_list`). After someone acted, or answered "Leave it until", no more is
sent, and the in-app notice says who did and when.

| What goes wrong | What happens |
|---|---|
| The email could not be delivered: the address bounced, or the mail service refused it | The row of `notification_deliveries` says so. The push and the in-app notice still carry the Stop, and the nudges go on. A Stop that reached nobody on any channel is itself an alarm to the platform's admin ([25-running-it.md](25-running-it.md) §9) |
| Someone had already acted when the person opens it | The page says who did and when. The button only opens a page, so nothing is done twice. A nudge that was planned is not sent once someone has acted |
| The thing went on by itself in the meantime: a connection came back, a hand-off passed at its next try | No further nudge is sent, and the in-app notice says that it cleared (Proposed) |
| The person is signed out, or opens it on another device | They sign in first and land on the same address. The link carries no session and no token |
| The person may no longer act: they left, their role changed, or the approver rule leaves them out | The notice goes to whoever may approve by the rule today (05 §6.8). For the person who got the earlier one, the page opens, shows the control off with the role it needs, and names who can act |
| The person's locale and time zone | The email is in the person's own locale. Times are in their time zone, or the organization's when theirs is not known (05 §6.8 and §7) |
| Text from outside: a moderator's reason, a provider's error | Quoted as data, in plain text, and never as a live link ([24-security.md](24-security.md) §9.1). The email never holds a code, a secret or a credential |

### 3.8 The email that asks for a yes — `EmailNeedsYou`

A notice board: an email, not a screen (§3).

**For:** Ask one person for a yes or an answer, and give them what they need to decide when
to open it: the exact text that would leave, or the scope, and what happens if nobody
answers.

**Sent when:** For a notice of the urgency `needs_you`
([28-running-alone.md](28-running-alone.md) §8.1): an approval request (the event
`approval.requested`), a standing approval that was proposed (`standing.proposed`) or ends
in 3 days (`standing.ending_soon`), a question, a reply to answer, and any other decision of
28 §4 for which a person's yes is asked. It is an email of its own only when the thing
expires or is decided without the person within 48 hours. Otherwise it is a line in the
digest (§3.9). The in-app notice goes at once, and the push at once outside quiet hours. One
nudge follows, 24 hours before the thing expires or is decided without the person, by a job
of the kind `notify.nudge`. Quiet hours hold the push and the email until they end
([05-apps.md](05-apps.md) §6.4).

**To whom:** The person it belongs to: the person who was asked, the owner of the account or
mailbox the item would leave from, or otherwise whoever may approve by the approver rule
(D45). A Needs you does not go further to the backup person: only a Stop does (28 §8.2).

| Part | What it shows | Fed by |
|---|---|---|
| Subject | What is needed and by when: "Approve by Thu: 38 first emails for MrFix" | `approval.get`, `standing.get` |
| Chip and sender | "Needs you", in the magenta outline, the organization's name, and the platform's own sending address | Fixed |
| What, and why | One sentence: what is asked, who asks, and why it waits for a person. For an approval request the reason is one of these: no standing approval covers it, a check flagged it, the second reader did not agree, a coding agent supplied the text, a breakpoint caught it, or it is of a kind that always needs a yes for the item (28 §2.2 and §2.3) | `approval.get`, `draft.get` |
| Exactly what would leave | The exact text, whole, and never a summary in its place. For a post or a reply: the text, the place, the account and the time. For a sequence: every step as the first recipient gets it, the count of people, the caps and the dates. The list of people is on the page. For a listing change: before and after. For a standing approval: its scope in one plain sentence, its caps, its budget and its end date, and that the three example drafts are on the page. For a question: the question, and that drafts go on without the claim meanwhile. For a reply to answer: the drafted answer (inbound lead reply text stays inside the app per [24-security.md](24-security.md) §7.2) | `approval.get`, `outreach.sequence_preview`, `standing.get`, `thread.get` |
| If nobody answers | What happens, and when (28 §4). An approval request for one item is never decided by default: it expires on the date shown, after 7 days unless an admin set another time, and nothing is sent. A proposed standing approval stays proposed, and items of its kind go on waiting one by one. A standing approval that ends is never renewed by default: it ends on its date, and what it covered waits for a yes from then on. A question is never decided: the draft is written without the claim and the question stays open. A decision that can be undone is taken at the time shown, and can be undone afterwards | `decision.list`, `approval.get`, `standing.get` |
| The one button | "Open it", to the platform's own page | |
| Footer | Why this person got it, when the nudge would come, and the link to their notification settings | `notification.pref_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| The one button | none | | The platform's own page, under the person's sign-in: `ApprovalDetail` for a request (`PhoneApproval` on a phone), `StandingApprovalDetail` for a standing approval, proposed or ending, `Chats` on the thread for a question, `Inbox` on the thread for a reply (`PhoneReply` on a phone), and the record's own screen for another decision that waits: `ProductPlan`, `Revision` or `Lessons` |
| "See the standing approval", a plain link, where one was proposed with the request | none | | `StandingApprovalDetail`, with `approval` set to the request. It is given there or not at all |
| Notification settings | none | | `Notifications` |

Nothing is approved inside the email or by a link alone (28 §8.3). Approve, Send back, Give,
Renew, Decline and Answer are on the page the button opens. The page asks for the person's
sign-in, shows the exact payload with its fingerprint, and takes the person's own click.
The text in the email is a copy for reading. What a yes is bound to is the payload the page
shows ([24-security.md](24-security.md) §7).

**States:** Five variants, by what is asked: an approval request, a standing approval that
was proposed, a standing approval that ends in 3 days, a question, and a reply to answer.
They differ in the subject, in "Exactly what would leave" and in "If nobody answers". A
standing approval that was proposed together with a single request says so, and that the
page offers both "Give this standing approval" and "Approve only this one" (28 §2.6). One
that ends names the date and how many items left under it, and says that renewing is a
person's act. The nudge is the same email with one line on top, "Expires tomorrow at 14:20"
or "Will be decided without you tomorrow at 09:40", and it is sent once. Where the first
notice already falls inside those 24 hours, no separate nudge is sent.

| What goes wrong | What happens |
|---|---|
| The email could not be delivered | The row of `notification_deliveries` says so. The in-app notice and the push carry it, and the item is in the next digest. Only a Stop that reached nobody raises an alarm |
| It was already decided when the person opens it | The page shows what happened, who did it and when, and no buttons |
| It expired, or was withdrawn because approval was asked for a newer version | The page says so. The email's text is then only a record of what was asked |
| The draft changed after the email was sent | A request is bound to one version and one fingerprint, so its text does not change. Asking for approval of a newer version is a new request, with its own notice (21 §6) |
| The person is signed out, or may no longer approve | They sign in first and land on the same address. A person the approver rule leaves out sees the buttons off, with the rule in words |
| The person's locale and time zone | As for `EmailStop` |
| Text from outside: a lead's reply, a thread | Quoted as data, in plain text, marked as text from outside, and never as a live link (24 §9.1) |

### 3.9 The digest, and the weekly review's email — `EmailDigest`

A notice board: an email, not a screen (§3).

**For:** Tell one person, once a day at the time they chose, what would move faster with
them, what the platform did by itself and what it decided without them. Once a week it
opens the weekly review.

**Sent when:** By the person's own schedule (`notification.schedule_set`), by a job of the
kind `notify.digest`: each day at the digest's time, in the person's time zone, and at
07:00 until they choose a time (matching `notices.ts` and `people.ts`). It carries
the For your information notices, which are never pushed, and the Needs you items that were
not mailed on their own ([28-running-alone.md](28-running-alone.md) §8.1 and §8.3). On the
person's `review_day`, Monday by default, the digest of that day is the weekly review's
email. A day with nothing to tell sends no digest. The weekly review's email is sent on its
day all the same, because the week has something to tell (Proposed).

**To whom:** Each person gets their own, with what their role may read and act on. Nothing
in a digest goes further to anyone else.

| Part | What it shows | Fed by |
|---|---|---|
| Subject | First how long the platform runs alone, then what the person may do: "Runs alone until Mon 1 Feb. First stop: Thu 14 Jan, MrFix's email outreach". It never leads with a count of chores ([17-design-language.md](17-design-language.md) §2). On the review day: "Your weekly review is ready, about 15 minutes" | `queue.runway_get` |
| Runs alone until | The first thing in the body. The horizon in words (17 §2), since an email draws no line: "Runs alone until Mon 1 Feb" for the organization, then "First stop: Thu 14 Jan, MrFix's email outreach", the two always together (28 §6), then one line for each product with its own date. What has stopped already is listed as stopped, with who it waits for. Then what a person can do now to move the first stop | `queue.runway_get` |
| What needs you | Each open Needs you item as one line: what, by when, and what happens if nobody answers. An item that already went out as its own email is a line only. An item someone left says who left it and until when. A Stop that nobody has acted on is listed first | `notification.list`, `decision.list`, `approval.list` |
| Went out by itself | What left under standing approvals since the last digest: a count by place, then each item as a line with its link. Then how many items were held for a person, and why: a check, or the second reader | `standing.release_list`, `approval.list` |
| Decided without you | Each decision taken by default since the last digest: what the platform chose and when, and that it can be undone on its page for as long as it can (`decision.undo`) | `decision.list` |
| For your information | Results that came in, and by-hand work that is offered: optional, with its brief, and blocking nothing | `notification.list`, `queue.get` |
| The weekly review, on its day | What the review holds, as counts: what went out by itself, what was decided without the person, standing approvals to renew or to give, open questions, optional by-hand work. One button: "Start the review, about 15 minutes" | `weekly.get` |
| Footer | The time of the digest, the day of the review, and the link to change both | `notification.schedule_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| A line | none | | The page of its record: `ApprovalDetail`, `StandingApprovalDetail`, `Placements`, `ProductPlan`, `Revision`, `Lessons` or `Brief` |
| Open Today | none | | `Main`. On a daily digest this is the one button |
| Start the review, about 15 minutes | none | | `WeeklyReview`, on the week that closed. The review is done there, and closed there with `weekly.close`. On the review day's digest this is the one button |
| Change the schedule | none | | `Notifications` |

**States:** Two forms: the daily digest, and the weekly review's email on its day. An item
is told once: what the digest told is not sent again as its own notice, apart from the one
nudge of a Needs you, and what already went out as its own notice is a line here (05 §6.4).
A Stop is never left to the digest: it went out at once, and the digest only lists it while
nobody has acted. A decision listed under "Decided without you" is not undone from the
email: Undo is on the page. When the first stop is under 2 days away, the first part
carries the Stop chip, and the Stop notice has already gone out. A person who switched the
digest off gets none: what would have waited for it is in the app only, and the email at 48
hours and the nudge at 24 hours still come.

| What goes wrong | What happens |
|---|---|
| The email could not be delivered | The row of `notification_deliveries` says so. The in-app notices hold the same items, and the next digest holds what is still open. No alarm is raised |
| It is read late | Each link opens the live page, which says what happened since: decided, expired, sent or undone |
| The person's time zone is not known | The organization's is used (05 §6.8) |
| Something is above the person's role or the organization's level | It is left out of that person's digest. A digest holds only what the person could read in the app |
| Text from outside | A digest quotes none. A line names its record and links to it |

## 4. Access for coding agents

Seven entries. Four are screens: `AgentLogins`, `OAuthApprove`, Operations and `AccessLog`.
Three are not screens but **states of every screen**: the command box (`CommandPalette`), an
agent showing its work in the page (`AgentShowing`), and the panel that shows the call
behind a control (`ShowTheCall`). The mockups draw each of the three over one sample screen.
The design is for all screens, in both apps.

The rules behind this part are in [01-operations-and-mcp.md](01-operations-and-mcp.md) §11,
[17-design-language.md](17-design-language.md) §9, [24-security.md](24-security.md) §5 and
§6, and the guidelines in
[../guidelines/mcp-server-guidelines.md](../guidelines/mcp-server-guidelines.md) (G9 to
G14). 18a §3 says where the command box sits in the top bar, and 18a §6 gives the short
rules that every screen's "Agent in the page" entry relies on. §4.5 to §4.7 are the full
specification of the three states.

### 4.1 Agent logins — `AgentLogins`

**Path:** `/settings/agent-logins`. Query: `login`.

**For:** See the coding agents that work in the organization as this person, choose how much
each shows, end one, and manage API tokens for scripts.

**Who:** Viewer, for their own logins and tokens. An Admin sees every member's logins and
may end any of them.

| Part | What it shows | Fed by |
|---|---|---|
| Each login | The client and whether it is verified, its level, its organization, when it was approved, until when it lives, its last call | `mcp.login_list`, `mcp.client_list` |
| Its calls | The latest calls: tool, operation, outcome and time, with no bodies. A count per hour | `mcp.call_list` |
| How much it shows | The person's showing level | `gui.prefs_get` |
| The three levels | Read only, Operate and Administer, each with what it may call, counted from the registry. Read only and Operate last 30 days and renew while in use. Administer lasts 8 hours (D40) | `mcp.operation_list` |
| What no agent can do | The lines marked `never`, by kind, each with why and with the screen where the person does it (20 §6) | `mcp.operation_list` |
| Connect a coding agent | The connector's address to copy, and the steps | Fixed text |
| Ended logins | Logins that ended, with when and why | `mcp.login_list` |
| API tokens | Each token by label, level, expiry and last use. Never a value | `mcp.token_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| End a login | `mcp.login_end` | WRITE, none. Viewer for their own, Admin for a member's | The login is `ended`. The agent's next call is refused within 10 seconds (24 §5) |
| Set the showing level | `gui.prefs_set` | WRITE, none | Applies at once (D44) |
| Make an API token | `mcp.token_create` | WRITE, none. Never. Needs a fresh sign-in | The value, shown once. Its level is no higher than the person's role, and it lasts 90 days at most |
| Revoke an API token | `mcp.token_revoke` | WRITE, none | The token is `revoked` |
| Copy the connector's address | none | | The address is copied |

There is no control that changes a login's level. A level is chosen on `OAuthApprove`, so a
different level is a new approval: the person ends the login, and the agent asks again.

**States:** A login is `pending` while its approval page is open, then `active`, `expired`,
`ended` or `refused` (21 §17). A token is `active`, `expired` or `revoked`. With no login,
the screen shows only how to connect one. A client that registered itself is marked "not
verified", with the address it returns to.

**Agent in the page:** Screen `AgentLogins`, parameter `login`. An agent may show the
screen, for example to explain its own level. Marks: `login-<id>`, `level-<name>`,
`never-<kind>`. The bar says "its own login". A new token's value is never read. Held while
the token dialog is open.

**Opens:** `AccessLog`, `Operations`, `FlowAgentSignIn`, and the screens where the `never`
lines are done: `Connections`, `Accounts`, `Settings`, `Approvals`, `BrowserSession`.

**Phone:** Single column, not drawn.

### 4.2 A coding agent asks to connect — `OAuthApprove`

**Path:** `/oauth/authorize` on `api.superseo.codonic.dev`. The API serves it. It has no
menu, no command box and no agent bar, and it cannot be framed (24 §5). The admin API serves
its own copy for the admin server.

**For:** Let a person decide whether a coding agent may work in one organization as them,
and how far it may go.

**Who:** Any signed-in person, for an organization they belong to. It never offers a level
above the person's own role and never preselects the highest.

| Part | What it shows | Fed by |
|---|---|---|
| Who is asking | The client's name, whether it is verified, where it returns to, and when it asked | The authorization request, `mcp.client_list` |
| The organization | One per login (D41). A person in several picks one | `org.list` |
| How far it may go | The levels the person may give, each with what it allows | `mcp.operation_list` |
| How long it lasts | 30 days, renewing while in use. 8 hours for Administer, with no renewal | Fixed text |
| What it can never do | The `never` lines, by kind | `mcp.operation_list` |
| What it will hold | A token for this server and this organization, and nothing else | Fixed text |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Approve at a level | `mcp.login_approve` | WRITE, none. Never. Administer needs a fresh sign-in | The browser returns to the client with a code that works once and for 60 seconds. The page says the tab can be closed |
| Deny | `mcp.login_refuse` | WRITE, none. Never | The client is told the person said no. Nothing is granted |

**States:** A person who is not signed in signs in first and comes back to the same request.
A request that is out of date says so and asks the person to start again from the agent. A
client that is not verified shows a warning and its return address in full. A person who
belongs to no organization is told so and can approve nothing.

**Agent in the page:** None. This page never registers a view (01 §11). No agent can open
it, mark it or read it, and no agent can press its buttons.

**Opens:** The client, on approval. `AgentLogins`, by a link.

**Phone:** The same page in the phone's browser. It is not a screen of the phone app.

### 4.3 The operation catalog — `Operations`

**Path:** `/settings/operations`. Query: `q`, `group`, `operation`, `effect`, `release`,
`agents`.

**For:** Browse the registry: every operation, with its effect, its release and whether an
agent may call it.

**Who:** Viewer. Every line is listed. A line above the person's role says which role it
needs.

**Power mode:** Power mode gives the tab that leads here from Settings (18a §3). The address
opens in either mode.

| Part | What it shows | Fed by |
|---|---|---|
| Counts | Lines by effect, by release and by whether an agent may call them. The page counts them from the list. No count is typed into the screen | `mcp.operation_list` |
| Parity | That the test which fails the build when a route has no line passed, and for which build ([26-testing.md](26-testing.md) §3) | The build's own record |
| The named exceptions | The `never` lines by kind, with the screen of each (20 §6) | `mcp.operation_list` |
| What a plain call cannot carry | The event stream, a file and a long wait, and the tool that carries each (20 §5) | Fixed text |
| Groups | Each group with its lines: name, sentence, effect, release, agents, lowest role and screen | `mcp.operation_list` |
| One operation | Its line and its exact input schema, with an example call and the link "open the screen" | `mcp.operation_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Search and filter | `mcp.operation_list` | READ, none | The matching lines, with the filter in the address |
| Open a line | `mcp.operation_get` | READ, none | The line's panel, which is the panel of §4.7 |
| Save the list as a file | none | | A file made in the page from the list on screen |

**States:** A search with no match says so and keeps the filters. When a new build changed
the registry while the screen was open, the screen says so and reloads the list.

**Agent in the page:** Screen `Operations`, parameters `group` and `operation`. Marks:
`operation-<name>`, `group-<name>`, `counts`. The bar says "the operation …". Held only by
an open dialog.

**Opens:** `AccessLog`, and the screen named by any line.

**Phone:** Single column, not drawn.

### 4.4 Access log — `AccessLog`

**Path:** `/settings/access-log`. Query: `range`, `actor`, `outcome`, `call`.

**For:** See who did what in the organization and through what, and what was read of its
code, its mail and its recordings.

**Who:** Admin. A Member or a Viewer sees only the calls of their own agent logins, and a
line that says the full log needs an admin.

| Part | What it shows | Fed by |
|---|---|---|
| Who was at work | Activity per hour in lanes: people, the platform's agents, coding agents, support, and refusals | `org.audit_list`, `mcp.call_list` |
| Who did what | One row per change: the time, the person, what they acted through (the app, a coding agent with its client and login, a platform agent with its run, support), the operation, the record and the outcome. What the platform did with no person there is a row too: an item that left under a standing approval, with that approval and the person who gave it, a standing approval that a trip paused, with the trip, and a decision taken by default, with the job that took it (24 §13). Rows hold ids and names, never content ([24-security.md](24-security.md) §13) | `org.audit_list` |
| Calls by coding agents | Every call through the connector, reads too | `mcp.call_list` |
| One row | For a refusal: the reason, the level or role it needed, and that nothing changed | `org.audit_list` |
| What was read | Reads that deserve a record: a repository file or a mail thread read by an agent, a recording watched, an admin operation that named the organization, and a sign-in code that the mailbox rule read: "a sign-in code was read by rule from *sender*". That row holds the account, the site and the time, and never the code or the message (D62, 24 §13) | `org.access_list` |
| Support sessions | Each "view as" session by the platform's team, with its reason, from the moment it starts (D48) | `org.access_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Filter by range, actor and outcome | `org.audit_list` | READ, none. Admin | The rows, with the filter in the address |
| Export | `org.export_start` | WRITE, none. Admin | An export, listed on Data |

**States:** A range with no rows says so. A support session that is open now is pinned at
the top. A refusal carries one of the reasons of the registry (`level`, `role`, `never`,
`state`, `guardrail`, `limit`, `budget`, `switch`, `scope`, `expired`, `invalid`,
`not_found`). Rows are added and never changed.

**Agent in the page:** Screen `AccessLog`, parameters `range`, `actor`, `call`. Marks:
`row-<id>`, `refusal`, `read-<id>`, `support-<id>`. The bar says "the access log". The
screen needs an Admin, so for a Member the agent is told `forbidden` and gives the link.

**Opens:** `Operations`, `AgentLogins`, `RunDetail`, `Settings`.

**Phone:** Single column, not drawn.

### 4.5 The command box: a state of every screen — `CommandPalette`

The command box is not a screen. It has no address and no entry in the screen list. It opens
over whatever screen the person is on, and that screen stays as it was underneath.

| Topic | Design |
|---|---|
| Opens | With ⌘K, or a click in the top bar's box (18a §3). Esc closes it. In both apps, and in both modes |
| For | Find any record or screen, or run any operation the person's role allows, without leaving the screen |
| Who | Any role. Results are what the role may read. An operation above the role is listed, disabled, with the role it needs |
| While it is open | It is a dialog. An agent that tries to move the page is told `held` (§4.6) |
| Phone | None. The phone app has no command box |

| Part | What it shows | Fed by |
|---|---|---|
| The input | The words typed, the count of results and the organization they are from | |
| Operations | Lines whose name or sentence matches, each with its effect and release | `mcp.operation_list` |
| Screens | Screens whose name or sentence matches, with the menu path to each | `gui.manifest` |
| Records | Products, tasks, drafts, leads, venues and runs that match | `org.search` |
| Recent | What this person ran from the box lately. It is kept on the device | None |
| The chosen operation | Its sentence, effect and release, a form for its parameters built from its schema, what it would do and cost, who may call it, the screen its result shows on, and the call a coding agent makes for it | `mcp.operation_get`, and the operation's own estimate where it has one |

| Key or control | What it does |
|---|---|
| Up and down | Move through the results |
| Tab | Fill in the chosen operation's parameters |
| Enter | Open the chosen screen or record, or run the chosen operation |
| ⌘ and Enter | Open the panel of §4.7 for the chosen operation, without running it |
| Esc | Close the box. The screen under it has not moved |

What Enter does depends on the operation's line:

| Line | What happens |
|---|---|
| READ | The answer shows in the box, or the screen named by the line opens on it |
| WRITE, none | It runs. A notice gives the result and a link to where it shows |
| DANGER, confirm | The first Enter runs it unconfirmed, so the box shows what would happen and what it costs. Only a second, separate confirm runs it |
| DANGER, person | It makes an approval request and opens it on `Approvals`. Nothing goes out. Where the item is inside an active standing approval, the answer is `released`: the box says that it goes out by itself, when, and under which standing approval, with a link to `StandingApprovalDetail` (D59) |
| Never, and anything that needs a secret or a consent page | It does not run from the box. The box opens the screen where the person does it |

**States:** With nothing typed, the box shows Recent and the operations of the screen
underneath. No match: it says so and offers to search the records only. A refusal shows the
refusal's own sentence and its `next`. In the admin app the box searches the admin registry
and the admin screens, and has no record search.

### 4.6 An agent shows its work: a state of every screen — `AgentShowing`

Any screen of the web build of either app can be in this state. It is not a screen of its
own. The phone apps take no part (D36): they show the same live updates, with no steering,
no marks and no reading.

**How a tab comes to be shown**

| Step | What happens | Operation |
|---|---|---|
| 1 | An open tab registers itself as a view, and keeps reporting its screen, its parameters and whether it holds unsaved edits | `gui.view_register`, `gui.view_state_put` (the page's own lines, never an agent's) |
| 2 | An agent links to the focused tab of the same account, with no prompt (D42) | `gui.link_set` |
| 3 | The agent sends an intent: `show`, `mark`, `clear` or `look` | `gui.intent_send` |
| 4 | The page takes the intent first and acts second. It answers, and it acts only after the backend has accepted its answer | `gui.view_result_post` |
| 5 | The link ends when the agent or the person ends it | `gui.link_remove` |

Every intent is checked: the same account by id, the view exists, showing is not stopped,
the screen may be opened by both the agent's level and the person's role, and the body is
valid against the screen list. Each intent writes one audit row.

**The agent bar**

| Element | Design |
|---|---|
| Where | Across the top of the page, above the screen. Nothing can cover it and it cannot be closed while a link exists |
| What it says | "*agent's name* is showing you", then the words the screen's own section gives, such as "the agents map" (18a §6) |
| The showing level | `off`, `result`, `checkpoints` (the start value) or `steps`, per person and app (D44). The bar shows it and can change it (`gui.prefs_set`) |
| Stop showing | Pauses showing in this tab only. The work goes on (D43). Esc pressed twice does the same. `gui.showing_stop` |
| Resume | Lets showing go on in this tab. Only the person can press it. `gui.showing_resume` |
| Disconnect | Ends the link. `gui.link_remove` |
| Clear | Removes every mark on the page |
| The quiet state | When the page is holding still, the bar turns from the agent's colour to a plain one and says why: "holding still: you have unsaved edits". It offers "Go now", which lets the waiting move happen |
| In the admin app | A different colour, and "*agent's name* is administering, and showing you", then the screen's words |
| Open the list | The agent's latest calls (`mcp.call_list`) and its marks on this page, each with its text |

**The four intents**

| Intent | What the page does |
|---|---|
| `show` | Opens a screen from the screen list with the given parameters. It never leaves the app, and it never opens a screen the person's role could not open |
| `mark` | Draws marks over the screen that is open. Marking never navigates |
| `clear` | Removes the agent's marks |
| `look` | Returns what the view shows: the screen, its parameters and its typed state always. In the main app, also the content on screen. In the admin app, controls and labels only (D35). Never a password field, a chosen file or HTML |

**What a mark is.** A mark is a shape the agent draws over the page to point at something,
with an optional short line of plain text. It is drawn on a layer above the screen that
takes no clicks, so it can change nothing and press nothing. It is volatile: it is not
stored with the record, and only the audit row of the intent remains.

| Kind | What it is for |
|---|---|
| `pointer` | A dot with a label at one place |
| `outline` | A box round one control or one card |
| `circle` | A ring round a figure or a word |
| `highlight` | A wash over a run of text |
| `underline` | A line under a run of text |
| `arrow` | From one thing to another |
| `note` | A short text beside something |
| `step` | A numbered mark. Several of them give an order to read in |
| `stroke` | A freehand line, given as points |

| Property | Rule |
|---|---|
| Anchor | By a test id, by the visible label of a thing (`text`, `kind`, `nth`, `exact`), or by fractions of the page. Each screen's section lists its test ids, and a row of a record is `<kind>-<id>` (18a §6). The screen list carries them, so `gui.manifest` returns them |
| Text | Plain text, 200 characters at most. It is shown as text and never as markup |
| Colour | The agent's colour ([17-design-language.md](17-design-language.md) §9), or another from the closed list of G13. Never the colour that means "a person must act" |
| Life | Until the person goes to another screen, presses Stop or Disconnect, reloads, presses Esc once, closes the mark or uses the bar's Clear. Until the agent sends `clear`. Or until its own time runs out, if it was given one |
| Limits | 12 marks in one call, 40 on screen, 300 points in a stroke, 30 intents a minute, and one navigation a second. Marks do not count as navigations (24 §14) |
| An anchor that is not found | The page answers `not_found` for that mark and draws the others |

**When the page moves, and when it refuses.** The page answers every intent with one word.

| Answer | When | What the person sees | What the agent is told |
|---|---|---|---|
| `ok` | The page did it | The screen, or the marks | Shown |
| `held` | The person is typing, a dialog is open (the command box and the panel of §4.7 count), the screen holds unsaved edits, or the person holds a browser session | The bar in its quiet state, with the reason and "Go now" | Not shown, and why. Carry on, and give the link |
| `stopped` | The person pressed Stop showing in this tab | The bar says showing is paused, with Resume | Not shown. Do not try again |
| `not_found` | The screen name, the record or a mark's anchor does not exist | Nothing moves | Which part was not found |
| `forbidden` | The agent's level or the person's role may not open that screen | Nothing moves | Which role or level opens it |
| `unsupported` | The page is an older build that does not know the screen or the kind of mark | Nothing moves | To give the link |
| `no_view` | No tab is open, the tab is on a page that never registers (a sign-in page, the approval page, a provider's consent page), or the person is on the phone | Nothing | To give the link |
| `timeout` | The tab did not answer in time, for example because it sleeps in the background | Nothing | To give the link |

A refusal by a show tool is never an error of the work. The tool answers "Not shown", with
the reason and the link, and the agent goes on. Showing never blocks the work, and the work
never waits for the page.

**What is shown, by the showing level and the kind of work**

| Level | What the agent shows |
|---|---|
| `off` | Nothing. The person gets a link in the conversation |
| `result` | Each result, once |
| `checkpoints` | Also where work runs, decisions and failures |
| `steps` | Every step |

| Kind of work | What the agent shows |
|---|---|
| A change that is done at once | The record, with a mark on what changed (`show.result`) |
| One job | The run, on `RunDetail`, while it runs (`show.while`), then its result |
| Many jobs | Runs, filtered to them |
| Several steps | The screen of each step at a checkpoint, with numbered marks |
| A failure | The place where it can be seen, with a mark on the reason |
| Something that waits for a person | The approval, the hand-off or the question. The person acts |
| A change in the admin app | The admin screen, under the "administering" bar |

**What is never done through the page.** An approval is never given by an agent through the
page: `show` can bring the person to the approval, and only the person's own click approves
it (01 §11). The same holds for a standing approval: an agent may propose one, make one
stricter, pause one and end one by calling the lines, and only a person gives, renews or
resumes one, on `StandingApprovalDetail` (28 §2.5). An agent never types into the page and
never presses a control. It changes things by calling operations, and the page follows
because it listens to the same events.

**States of the state:** linked and showing, holding still, stopped, and not linked. A tab
with no link shows no bar.

**Operations:** `gui.manifest`, `gui.view_list`, `gui.view_state_get`, `gui.intent_send`,
`gui.link_set`, `gui.link_remove`, `gui.prefs_get`, `gui.prefs_set` for an agent.
`gui.view_register`, `gui.view_state_put`, `gui.view_result_post`, `gui.showing_stop` and
`gui.showing_resume` for the page alone: they are `never`, since an agent that could answer
for the page could claim the person saw something they did not (20 §6).

**Tools:** `superseo_gui` lists screens and open views, `superseo_gui_show` links and shows,
`superseo_gui_mark` marks and clears, `superseo_gui_state` looks, and `superseo_open_gui`
builds a link for the person to open (20 §7).

**Built in:** phase 6 ([06-phases.md](06-phases.md)).

### 4.7 Every control can show its call: a state of every screen — `ShowTheCall`

Any control that has an operation behind it can show that operation. The panel is not a
screen and has no address.

| Topic | Design |
|---|---|
| Opens | In Power mode: ⌥ and a click on any control (18a §3), or the "Show the call" button in a screen's header, which shows the call of the screen's main read. In either mode: from the command box, for the chosen operation, and from the link "the call that made this" on a request or a change that an agent made. Esc closes it |
| For | See what a button would send, and the same call as a coding agent makes it, before pressing anything |
| Who | Anyone who can see the control. Opening the panel runs nothing |
| While it is open | It is a dialog. An agent that tries to move the page is told `held` |
| Fed by | `mcp.operation_get` for the line and the exact input schema, and the page's own state for the values the control would send now |
| Phone | None |

| Part of the panel | What it prints |
|---|---|
| The line | The operation's name, effect, release, whether an agent may call it, the lowest role, and the route |
| The call | The tool a coding agent uses and its input, filled with the values this control would send now: the record's id, the version, the filter. A field marked secret prints as "typed by you, never shown" |
| The answer | What comes back, by the kind of line (the table below) |
| Who may | The role for a person, and the level for an agent |
| Where it shows | The screen the result shows on, from the line's `show` |
| The record | The audit row the call would write: the person, what they acted through, the operation and the outcome. A click and an agent's call differ in one cell only |
| Copy | Copies the call as text |

| The control's line | The call it prints | The answer it prints |
|---|---|---|
| READ | `superseo_read`, or the workflow tool that wraps the line | `ok` with the data, cut to its first lines |
| WRITE, none | `superseo_write`, or the workflow tool that wraps the line | `ok`, the event number, and `show.result` |
| DANGER, confirm | `superseo_act` with `confirm: true` | Both answers. Without the confirm: `needs_confirm` with what would happen and what it costs, and nothing runs. With it: `ok`. A note says an agent must get the person's yes first |
| DANGER, person | `superseo_act`, or `superseo_release_request` for a release | `pending_approval` with the approval's id, state, fingerprint, expiry and link. Nothing goes out. A person's click gets the same answer. Inside an active standing approval the answer is `released` with `released_under`, for text that a platform writing agent or a member wrote. Text that a coding agent supplied always gets `pending_approval` (20 §1, 28 §2.3) |
| DANGER, by the state of the record | The same tool, with which of the two releases holds for this record now, and why | The answer of that release |
| Never | No call. The panel says "no agent can do this", gives the kind of reason (a credential, a secret, a runner, a login, a member, a hand-off, an approval, "view as"), and says what an agent can do instead | `refused` with the reason `never` and the `next` an agent is given |
| A line above the person's role | The call, as for its kind | `refused` with the reason `role` and the role it needs |
| No operation: a link, a filter, a copy, a file made in the page | The address the control opens, and the `superseo_gui_show` call that opens the same view | "No operation. This changes only what you look at" |

**One kind in every mode.** The control on every button is one of the four things Power
mode adds (18a §3). One kind is shown in every mode: on a request or a change that an agent
made, a link to the call that made it. A person who is asked to approve something, or who
finds a record changed, can see what asked, whatever their mode. The panel then prints that
call as it was made: who called and as whom, through which tool, the operation, when, and
its outcome. It is read from the record itself: a request names its caller (`approval.get`),
a coding agent's call is a row of `mcp.call_list`, and a platform agent's call is a step of
its run (`run.step_get`). It prints no body above the person's level.

The panel can unfold two explanations: that a click, a coding agent's tool call and a
platform agent's own tool lead to one route with one body, and the steps of the one pipeline
in order (01 §1). In the admin app, which has no mode switch, ⌥ and a click always works,
and the panel prints `superseoadmin_` tools.

## 5. The admin app

Thirteen screens for the platform's own team. The menu has three groups: Platform
(Operations, Customers, Abuse, Support), Intelligence (AI, Instructions and playbooks,
Knowledge review, Rulebook) and Plumbing (Connectors, Runners, Records). AI has three tabs:
providers and models (`AdminAI`), tasks and routes (`AdminRoutes`), and evaluations and
shadow runs (`AdminEvaluations`).

### 5.0 What is different about the admin app

| Topic | Design |
|---|---|
| Address | `admin.superseo.codonic.dev`, with its API at `admin-api.superseo.codonic.dev`. Both are reachable on the owner's private network only (D56, [25-running-it.md](25-running-it.md) §4) |
| Sign-in | Its own. A main-app session is unknown to it, and the reverse ([24-security.md](24-security.md) §3 and §4). The session lasts 12 hours, or 1 hour unused |
| Look | The admin shell of 18a §1: the night theme always, an "ADMIN" tag, and "Platform" where the main app has the organization switcher ([17-design-language.md](17-design-language.md)). There is no Simple and Power switch: everything is shown |
| Roles | Support, Scoped, Admin and Owner, as the catalog names them ([02-data-model.md](02-data-model.md) §2). Each section's Who line uses these |
| Registry | The admin registry ([20-operation-catalog.md](20-operation-catalog.md) §4). Every control on these screens is one of its lines. Operation names below are from that registry, even where the main registry has a line of the same name |
| Coding agents | A second MCP server with tools prefixed `superseoadmin_` (D38): `_overview`, `_operations`, `_read`, `_write`, `_act`, `_wait`, `_watch`, `_file` and the five show tools. Two levels, Read only and Administer, each for 8 hours |
| The agent in the page | As §4.6 and 18a §6, with three differences: the bar has its own colour and reads "*agent's name* is administering, and showing you", reading returns controls and labels only (D35), and the screen list is `apps/admin/src/gui/screens.ts` |
| The command box and "show the call" | As §4.5 and §4.7, over the admin registry, which has its own `mcp.operation_list`, `mcp.operation_get` and `mcp.whoami` |
| An agent's login | Approved or refused by the person on the admin API's own approval page, the copy of §4.2 (`mcp.login_approve`, `mcp.login_refuse`, never an agent). A person's own logins are listed and ended on `AdminRecords` |
| The platform's own team | No screen is drawn. In the internal phase the platform has one owner, who invites, sets roles and removes with the `ops` tool (`staff.invite`, `staff.role_set`, `staff.remove`). `AdminSupport` lists the team |
| A new connector | Not an operation. A connector is code and arrives with a release. Only its key is set by an operation |
| When it is built | Phase 7 ([06-phases.md](06-phases.md) §2). The admin routes and their registry exist from phase 0. Until the app exists, the owner runs the same operations with the `ops` command-line tool on the server (`ops call <operation>`, `ops read <operation>`), through the same pipeline ([25-running-it.md](25-running-it.md) §5) |

**The walls.** These hold for everyone on the platform's team, the owner included, in every
screen below and inside "view as" (02 §3, 24 §12):

| There is no admin route for | So an admin screen shows instead |
|---|---|
| The contents of mail | Counts: sends, bounces, complaints |
| Repository code | That a repository is connected |
| Chat threads | Nothing |
| Browser profiles, cookies, recordings and live views | That a session ran, when and for how long |
| The vault and every credential | A label, a kind and dates |
| The content of a job, a run or a draft | Its kind, its state and its error |
| A standing approval's scope, its example drafts and what left under it | Counts by state, by kind and by trip |
| The text of a notice | That it was sent, on which channel, and whether it was delivered |

Every support session, and every admin operation that names a customer, writes a row in that
customer's own access log, which the customer reads on `AccessLog` (D48).

Each admin screen is in the admin screen list under the name given in its heading. The
"Phone" line is left out below: the admin app runs on the web only, so no admin screen has a
phone form (05 §1).

### 5.1 Operations — `AdminOperations`

**Path:** `/operations`. Query: `range`, `queue`, `state`, `org`.

**For:** See that the queues drain and that notices reach people, find the jobs that
failed, and stop things.

**Who:** Support reads. Retrying a job, or marking one as looked at, needs Scoped. Cancelling
a job and changing a schedule need Admin. The stop switches need the Owner.

| Part | What it shows | Fed by |
|---|---|---|
| Queue depth | Jobs waiting over time, against the alert line | `job.stats` |
| Queues | Each queue with its depth now, running, failed and oldest job | `job.list` |
| Failed and retrying jobs | The kind of job, the organization, the tries, the error and the next try. Never the job's content. The notifier's jobs are kinds like any other: `notify.send`, `notify.nudge` and `notify.digest`. So is `runway.compute`, which works out until when each organization runs alone | `job.list`, `job.get` |
| Notices that reached nobody | Each Stop notice that could not be delivered on any channel: the organization, the kind of event, the time and the channels that failed. Never its text. It is itself an alarm to the platform's admin, because a customer's work has stopped and nobody there knows ([25-running-it.md](25-running-it.md) §9, [28-running-alone.md](28-running-alone.md) §8) | `job.list` |
| Stop switches | Each switch of [25-running-it.md](25-running-it.md) §12 with its state, who set it, when and why | `kill.list` |
| The workers | Each worker's health: its last heartbeat, the queues it serves, what it runs now and its failures | `worker.list` |
| Next on the clock | Scheduled jobs with their last and next run | `job.schedule_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Retry a job | `job.retry` | WRITE, none. Scoped | The job is queued again. A send is checked again as it leaves |
| Mark a failed job as looked at | `job.ack` | WRITE, none. Scoped | The job stays in the list, marked, with the note. It is not run again |
| Cancel a job | `job.cancel` | DANGER, confirm. Admin | The queued job is gone |
| Change a schedule | `job.schedule_set` | WRITE, none. Admin | The next run changes |
| Stop all sending, or let it go on | `kill.outbound` | DANGER, confirm. Owner | The confirm dialog asks for a reason. Every email, post and browser write waits, and so does everything that would leave under a standing approval (28 §9). Reading, drafting and approving go on |
| Stop one organization's agents | `kill.org_agents` | DANGER, confirm. Owner | A running step finishes and nothing new starts. The organization's people can still work in the page |
| Stop browser work | `kill.browser` | DANGER, confirm. Owner | New sessions do not start. Live ones are closed with their write-back |

**States:** A queue over its alert line is flagged. A switch that is on shows as a banner on
every admin screen, and on the Control screen of the organizations it stops. Work that a
switch stops waits and is not dropped. A switch never turns itself back on (25 §12). A Stop
notice that reached nobody is pinned above the failed jobs until someone marks it as looked
at (`job.ack`). The notice itself goes on nudging the customer's people. The
read-only switch and the hard forms set in the environment are shown here and can be changed
only with `ops`.

**Agent in the page:** Screen `AdminOperations`. An agent at Administer may call the job
lines, and each switch answers `needs_confirm` first. Marks: `queue-<name>`, `job-<id>`,
`notice-<id>`, `switch-<name>`. The bar says "the queues". Held while a confirm dialog is
open.

**Opens:** `AdminCustomers`, `AdminRecords`, `AdminAbuse`.

### 5.2 Customers — `AdminCustomers`

**Path:** `/customers` and `/customers/:org`. Query: `plan`, `state`.

**For:** See each organization as the platform may see it, and set its plan, its limits, its
switches and how much of the platform's own material it sees.

**Who:** Support reads. A note needs Scoped. Plans, limits, switches and levels need Admin.
The starting level, deleting an organization and deciding a request need the Owner.

| Part | What it shows | Fed by |
|---|---|---|
| Organizations | Each with its plan, its state, its model spend and its health | `customer.list` |
| One organization | Its plan, use against each limit, its switches, its notes and its health. Never content | `customer.get` |
| How it runs alone | Its standing approvals as counts: by state, by kind, and how many paused themselves in the last 28 days and on which trip. How many items went out by themselves, how many were held for a person and how many decisions were taken without one, and until when it runs alone (`ops.released_standing`, `ops.held_for_person`, `ops.decided_by_default`, `ops.runway_days`, [15-measurement.md](15-measurement.md)). Counts only: never a scope's words, an example draft or what left (28 §2) | `customer.get` |
| What it sees | The ceiling (Outcomes, Summaries, Read or Full) and the override for each of the eight subjects of 16 §13.2 (D22, D48) | `level.get` |
| Plan and limits | The plan, and each limit with its use now | `plan.list`, `customer.get` |
| Feature switches | Each switch, for the platform and for this organization. One of them is "Signed-in sessions in the cloud" (`cloud_signed_in`, Proposed), which is on for the internal organization (D58) | `switch.list` |
| Changes | The audit rows that name this organization | `audit.list` |
| Requests that wait | The requests that a `person` line of the admin registry waits on, for this organization: the operation, who asked and why, its state, and what happens when it is approved. Never content | `approval.list`, `approval.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Invite a new organization's first owner | `customer.invite` | WRITE, none. Admin | An invitation, while sign-up is closed |
| Add a note | `customer.note_add` | WRITE, none. Scoped | The note, with its author |
| Set the plan | `plan.assign` | DANGER, confirm. Admin | The plan and its limits |
| Make or change a plan | `plan.save` | WRITE, none. Admin | Organizations already on it do not change until it is assigned again |
| Set one limit | `plan.limit_set` | DANGER, confirm. Admin | The limit, above or below the plan's |
| Turn a switch on or off | `switch.set` | DANGER, confirm. Admin. `read_only` and `mcp` need the Owner | The switch, for everyone or for this organization |
| Set the ceiling, or one subject's | `level.set`, `level.override_set` | DANGER, confirm. Admin | What the organization sees changes at its next read. What is recorded does not change |
| Set the ceiling new organizations start with | `level.default_set` | DANGER, confirm. Owner | The start value |
| Delete an organization | `customer.delete` | DANGER, person. Owner | A request, listed under "Requests that wait". Nothing is deleted until the platform owner approves it |
| Approve a request, or reject it | `approval.approve`, `approval.reject` | DANGER, confirm, and WRITE, none. Owner. Never (D34). Approving needs a fresh sign-in | The operation that waited runs, or the request closes with the reason and nothing runs |

**States:** With one organization the list has one row and the screen opens on it. A
suspended organization is marked, with the link to `AdminAbuse`. A limit that is reached is
flagged. The owner's own organization is at Full (16 §13.1).

**Agent in the page:** Screen `AdminCustomers`, parameter `org`. Marks: `org-<id>`,
`limit-<name>`, `switch-<name>`, `level-<subject>`, `request-<id>`. The bar says "a
customer". An agent cannot approve or reject a request. Held while a
confirm dialog is open or a note is being typed. Each change that names the customer writes
that customer's access log.

**Opens:** `AdminSupport`, `AdminAbuse`, `AdminRecords`.

### 5.3 Abuse — `AdminAbuse`

**Path:** `/abuse`. Query: `range`, `org`, `flag`.

**For:** See each organization's sending against the platform's limits, read the flags, and
stop one mailbox, stop an organization's sending, or suspend an organization.

**Who:** Support reads. Closing a flag needs Scoped. Stopping and resuming one mailbox, or an
organization's sending, need Admin. Suspending, and changing the limits, need the Owner.

| Part | What it shows | Fed by |
|---|---|---|
| Flags | Each open flag: what tripped, when, for which organization and mailbox label, and what is held because of it | `abuse.list`, `abuse.get` |
| Against the limits | Hard bounces and complaints as a share of sends over time, beside the limit, per organization | `abuse.get` |
| Mailboxes | Labels and counts only: sends, bounces, complaints and the state of each mailbox. Never a message | `abuse.get` |
| Outbound volume | What the platform sent for the organization each day, by kind | `abuse.get` |
| What the providers say | Notices a provider sent about the platform's own sending. Never a customer's message | `abuse.notice_list` |
| The lines | The platform's levels for a warning and for a pause | `abuse.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Close a flag | `abuse.flag_resolve` | WRITE, none. Scoped | The flag closes, with the note |
| Stop one mailbox, and lift that | `abuse.mailbox_suspend`, `abuse.mailbox_resume` | DANGER, confirm. Admin | That mailbox, named by its label, sends nothing, with a reason. The rest of the organization's sending goes on. The customer sees "stopped by the platform" on Mailboxes. It harms the customer less than the next row, so it is tried first when one mailbox does the harm |
| Stop an organization's sending, and resume | `abuse.sending_suspend`, `abuse.sending_resume` | DANGER, confirm. Admin | All of its outbound sending waits, or goes on |
| Suspend an organization, and lift it | `abuse.suspend`, `abuse.unsuspend` | DANGER, confirm. Owner | Its sign-in shows a notice and all its work stops |
| Change the lines | `abuse.limit_set` | DANGER, confirm. Owner | The new levels, from the next count |

**States:** With no flag, the screen says so and still shows the counts. At low volume a
rate says little, so a pause rule is a count, and the screen says which rule fired
([04-connections-and-browser.md](04-connections-and-browser.md) §6). A share from too few
sends is shown with its count and not as a trend. A mailbox that paused itself is resumed by
the customer, not from here, and never by default (28 §4). While it is paused, the
customer's standing approvals that send from it are paused too (`mail_health`). Lifting the
platform's stop on a mailbox does not resume one that also paused itself (23 §18).

**Agent in the page:** Screen `AdminAbuse`, parameters `org` and `flag`. Marks: `flag-<id>`,
`line-<name>`, `mailbox-<label>`. The bar says "a flag". Held while a confirm dialog is
open.

**Opens:** `AdminSupport`, `AdminCustomers`, `AdminRecords`.

### 5.4 Support: view as — `AdminSupport`

**Path:** `/support`. Query: `session`, `filter`.

**For:** Start, watch and end a "view as" session in one organization, and see every past
session with its reason.

**Who:** Admin reads the history. Only the platform Owner starts, widens or ends a session,
and never through an agent.

| Part | What it shows | Fed by |
|---|---|---|
| The open session | The organization, the role it reads as, whether it may write, when it ends, and "End now" | `support.view_as_list` |
| The banner | The banner that sits above the viewed screens for the whole session. It cannot be dismissed | Fixed |
| Start a session | The organization, a typed reason, and the fresh sign-in | `customer.list` |
| History | Each session: who, which organization, the reason, read-only or with writes, how long | `support.view_as_list` |
| What the customer sees | The row this session wrote in the customer's access log when it started | `support.view_as_list` |
| The team | The platform's own people, each with their admin role, state and last sign-in. It is read only here. Inviting a person, setting a role and removing a person have no screen: in the internal phase the platform has one owner, who does them with the `ops` tool ([25-running-it.md](25-running-it.md) §5) | `staff.list` |
| The rules | 30 minutes. Read-only unless a second switch is set with its own reason. It can never approve, release, connect, change a member or touch a credential, and never give, renew or resume a standing approval. The walls of §5.0 hold | Fixed text ([24-security.md](24-security.md) §12) |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Sign in again and start | `support.view_as_start` | DANGER, confirm. Owner. Never. Its confirmation is the fresh sign-in and the typed reason | A read-only session of 30 minutes. The customer's access log has the row at once |
| Allow writing | `support.view_as_write_enable` | WRITE, none. Owner. Never. Needs its own reason | The banner says the session can write |
| End now | `support.view_as_end` | WRITE, none. Owner | The session ends before its time |

**States:** No session open: the start form and the history. One open: the banner and the
time left. At 30 minutes it ends by itself. A start without a reason or without a fresh
sign-in is refused. A session is an admin session that reads one organization through admin
routes. It is not a sign-in as the customer and holds no member's session (24 §12).

**Agent in the page:** Screen `AdminSupport`. An agent may read the history and end a
session. Marks: `session-<id>`, `rules`. It cannot start one or allow writing. The bar says
"support sessions". Held while the reason is being typed.

**Opens:** `AdminRecords`, and the organization's view inside the admin app.

### 5.5 Records — `AdminRecords`

**Path:** `/records`. Query: `part` (audit, logins, requests, viewas, releases), `range`, `q`,
`effect`, `group`, `org`, `by`, `server`.

**For:** Read what was changed on the platform, by whom and through what: the audit log,
agent logins and their calls, "view as" sessions and releases.

**Who:** Support reads. Security events and the export need Admin.

| Part | What it shows | Fed by |
|---|---|---|
| Audit log | The platform's own changes: the time, both identities, the operation, the organization it named, the reason and the outcome. No body and no secret | `audit.list` |
| Agent logins | Logins on both servers: who approved each, at which level, and how long it lives. The person's own logins on the admin server, each with "End" | `audit.login_list`, `mcp.login_list` |
| Requests | Every request of the admin registry by state: who asked, for which operation and which organization, and who decided | `approval.list` |
| Calls | Calls through both connectors: tool, operation, outcome, time. No bodies | `audit.call_list` |
| Security events | A refresh token used twice, an approval whose hash did not match, a pass a runner refused | `audit.security_list` |
| "View as" | The sessions, with their reasons | `support.view_as_list` |
| Releases | Releases of the apps, the servers and the runner, each with its hash and what it changed | `release.list`, `release.get` |
| Switch history | Every change of a feature switch | `switch.history` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Filter | `audit.list` | READ, none | The rows, with the filter in the address |
| Export | `audit.export` | WRITE, none. Admin | A file of the chosen range |
| End one of my agent logins | `mcp.login_end` | WRITE, none | The login ends within seconds. The Owner may end anyone's |
| Record a release | `release.record` | WRITE, none. Admin | The deploy tool calls it. The screen has no button for it |

**States:** Rows are added and never changed. A hash of each day's rows is kept apart, so a
later change would show ([27-data-model-full.md](27-data-model-full.md)). A range with no
rows says so.

**Agent in the page:** Screen `AdminRecords`, parameter `part`. Marks: `row-<id>`,
`login-<id>`, `release-<id>`. The bar says "the records". Held only by an open dialog.

**Opens:** `AdminSupport`, `AdminCustomers`.

### 5.6 Runners — `AdminRunners`

**Path:** `/runners`. Query: `runner`, `range`.

**For:** See that customers' runners are alive and which release each runs, and publish
runner releases. The screen does not know what is on a runner.

**Who:** Support reads. The update channel and refusing work need Admin. Publishing or
withdrawing a release, and changing the rules for every runner, need the Owner.

| Part | What it shows | Fed by |
|---|---|---|
| Runners | Each with its organization, version, health and when it was last seen | `runner.list` |
| One runner | Its heartbeats over the range, its sessions as counts and times, its update channel, and the signed release it runs with the result of the signature check | `runner.get` |
| Runner releases | Each release, the channel it is offered on, and how many runners run it | `release.list` |
| What the platform holds | A table of what is held by the platform for a runner (a label, a public key, a version) and what stays on the machine (the runner's profile, cookies and secrets). A line under it says that an account's cloud profile is a different one: it is kept on the server, encrypted, and no admin route reads it (D58, 24 §10) | Fixed text (D47) |
| Rules for every runner | The oldest release that still gets work, and the timings | `runner.policy_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Set the update channel | `runner.channel_set` | WRITE, none. Admin | The runner follows that channel |
| Give it no work, or lift that | `runner.refuse` | DANGER, confirm. Admin | Sessions for its accounts wait, or run in the cloud where the account has a cloud profile and is not set to "Runner only" (D58). The customer sees why on Accounts |
| Publish a signed release on a channel | `release.runner_publish` | DANGER, confirm. Owner | The release is offered. It is signed off the server: the signing key is never here |
| Withdraw a release | `release.runner_withdraw` | DANGER, confirm. Owner | Runners are no longer offered it |
| Change the rules for every runner | `runner.policy_set` | DANGER, confirm. Owner | The confirm dialog says how many runners would stop getting work. A runner on an older release gets no work until it updates |

**States:** A runner is online, asleep or off, or refused. A runner on a release older than
the oldest allowed gets no work and says so on the customer's Accounts screen. A release
whose signature does not check is not offered. Which site and which account a session used
are the customer's to see, and are not shown here.

**Agent in the page:** Screen `AdminRunners`, parameter `runner`. Marks: `runner-<id>`,
`release-<id>`. The bar says "the runners". Held while a confirm dialog is open.

**Opens:** `AdminCustomers`, `AdminRecords`.

### 5.7 Connectors — `AdminConnectors`

**Path:** `/connectors`. Query: `connector`.

**For:** See what the platform itself holds at each provider, how much of each quota is
used, and the changes providers have announced.

**Who:** Support reads. A check needs Scoped. Quotas and turning a connector off need Admin.
Setting an app credential needs the Owner.

| Part | What it shows | Fed by |
|---|---|---|
| Dated changes | Changes providers announced with a date. The Planner works to the same dates | `connector.list` |
| Provider apps | Each of the platform's own apps at a provider: health, quota use today, the last check, the age of its key | `connector.list`, `connector.get` |
| Providers with no platform credential | The providers where each customer brings their own access | `connector.list` |
| One connector | What it is used for, the checks of the last days and their failures. Never a key | `connector.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Check now | `connector.check` | WRITE, none. Scoped | The result of the health check |
| Set or rotate an app credential | `connector.key_set` | WRITE, none. Owner. Never | The key goes in and is not shown again. A check runs |
| Share a quota between organizations | `connector.quota_set` | WRITE, none. Admin | The new shares |
| Turn a connector off, and on | `connector.disable`, `connector.enable` | DANGER, confirm. Admin | Its collectors and senders wait, or go on |

**States:** A connector is answering, failing its check, or off. No control adds a provider
app: a connector is code and arrives with a release, and only its key is set by an
operation. A key older than the time
to replace it is flagged (24 §8). A dated change inside its warning time is flagged. A quota
near its end names the organizations that use most of it.

**Agent in the page:** Screen `AdminConnectors`, parameter `connector`. An agent may run a
check. Marks: `connector-<id>`, `change-<id>`. It cannot set a key. The bar says "a
connector". A key field is never read. Held while a key is being typed.

**Opens:** `AdminOperations`, `AdminRecords`.

### 5.8 AI: providers and models — `AdminAI`

**Path:** `/ai`. Query: `provider`, `range`.

**For:** See that each model provider answers, set its key and its budget, keep prices as
data, and see where the money went.

**Who:** Support reads. Adding a provider, a check, a model entry and a price need Admin. A
key, a budget and turning a provider off need the Owner.

| Part | What it shows | Fed by |
|---|---|---|
| Providers | Each provider: its adapter, the result and time of the last live check, its models by tier, its spend against its budget and allowance, the age of its key | `provider.list`, `provider.get`, `model.list` |
| Add a provider | What an adapter must supply, and how the providers in place answer each point ([22-agent-specs.md](22-agent-specs.md) §16) | Fixed text |
| Prices | Price rows per model and kind of token, with start dates | `price.list` |
| Spend | Cost by day and provider, by task, and today by provider and tier | `price.usage` |
| What changed here | The audit rows of this screen's operations | `audit.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Check now | `provider.check` | WRITE, none. Admin | The live check's result. A provider marked down comes back on a good check |
| Set or rotate a key | `provider.key_set` | WRITE, none. Owner. Never | The key goes in, is checked live and is not shown again |
| Add a provider | `provider.add` | WRITE, none. Admin | It is listed. It serves nothing until a key is set and a route names it |
| Add or change a model entry | `model.save` | WRITE, none. Admin | The model, with its tier and what it can do |
| Add a price row | `price.set` | WRITE, none. Admin | The ledger is computed again from stored tokens |
| Set a budget | `provider.budget_set` | DANGER, confirm. Owner | The budget and the allowance |
| Turn a provider off, and on | `provider.disable`, `provider.enable` | DANGER, confirm. Owner | Routes skip its pairs, or use them again |

**States:** A provider is answering, marked down for a short time after repeated failures,
or off (22 §16.6). With one provider off, every route that names only that provider is
flagged, since it has no fallback. The second reader (`reviewer.second`) must be a model
from the other provider than the one that wrote the text. So while only one provider
answers, no second reader can agree: nothing leaves under a standing approval in any
organization, each item waits and then becomes a task for a person, and the screen says so
(28 §2.3, 22 §16.6). A key older
than its time to replace is flagged. A route
names a model by tier and never by version, so no version is shown outside the model
entries.

**Agent in the page:** Screen `AdminAI`, parameter `provider`. Marks: `provider-<id>`,
`price-<id>`, `spend`. It cannot set a key. The bar says "the model providers". Held while a
key is being typed.

**Opens:** `AdminRoutes`, `AdminEvaluations`, `AdminRecords`.

### 5.9 AI: tasks and routes — `AdminRoutes`

**Path:** `/ai/routes`. Query: `show` (most used, all, starting guess, tuned, in shadow),
`task`, `version`, `compare`.

**For:** See which provider and tier serve each model task, and change a route as one edit
with a version and a rollback (D57).

**Who:** Support reads. Changing a task or a route needs Admin.

**How many tasks it lists.** Chapter 22 §16.3 is the list of model tasks, and it has 31
rows: the second reader's task `reviewer.second` joined the 30 that were counted before
(28 §2.3). The screen opens on the tasks most used in the last 24 hours, nine of
them at the width drawn, and says so: "the nine most used, of" the total. "All" lists every
task. The total and every count beside a filter are read from `model.task_list`. None is
typed into the screen, so the screen stays right when chapter 22 gains or loses a task.

| Part | What it shows | Fed by |
|---|---|---|
| Tasks and their routes | Each task with who uses it, its route as ordered pairs of provider and tier, the kind of route (`fixed`, `rule` or `decision`), its deadline, its retry rule, and whether it still runs on its starting guess | `model.task_list` |
| One route | Its pairs in order with their settings, its rules, its version, who changed it and why. A route with one provider only is marked, since it has no fallback (22 §16.6). The route of `reviewer.second` is read against the writer: before a pair is picked, every pair of the provider that wrote the text is dropped (22 §16.4) | `model.route_get` |
| History | Every version with the gate it passed and a rollback | `model.route_history` |
| The decision model | The tasks that choose a pair and judge a result, which have routes like any other, and how their choices spread | `model.task_list`, `price.usage` |
| In shadow | The candidate that runs beside the live route, with a link to its run | `model.shadow_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Change a deadline or a retry rule | `model.task_update` | WRITE, none. Admin | The task's row |
| Make a new version active | `model.route_set` | DANGER, confirm. Admin (D57) | The route's new version. It is refused while the evaluation gate is not met, and the control says which part is missing ([26-testing.md](26-testing.md) §7) |
| Roll back | `model.route_rollback` | DANGER, confirm. Admin | The previous version is active again |
| Keep a draft of a route | `model.route_draft_save` | WRITE, none. Admin | The draft is listed in the history as a draft. It serves nothing until it is made active, and a shadow run may name it as its candidate (22 §16.8) |
| Start a shadow run of a candidate | `model.shadow_start` | WRITE, none. Admin | `AdminEvaluations`, on the run |
| Compare two versions | `model.route_history` | READ, none | The two, side by side |

**States:** A task on its starting guess is marked as a guess until a version is promoted on
evidence (22 §16.4). The screen refuses to save a route whose first pair does not cover the
task's needs. It also refuses to save a route for `reviewer.second` whose pairs are all of
one provider, because then no second reader could agree and nothing could leave under a
standing approval. A pair whose provider is down is shown as skipped. When every pair of a route
is down, the task's runs wait with the reason "no model".

**Agent in the page:** Screen `AdminRoutes`, parameters `task` and `version`. Marks:
`task-<name>`, `pair-<n>`, `version-<n>`. The bar says "the route of …". Held while the
route editor has unsaved edits.

**Opens:** `AdminAI`, `AdminEvaluations`, `AdminRecords`.

### 5.10 AI: evaluations and shadow runs — `AdminEvaluations`

**Path:** `/ai/evaluations`. Query: `task`, `suite`, `run`, `shadow`.

**For:** Compare a candidate with what is live, on saved cases and then on real requests in
shadow, before a person promotes it.

**Who:** Support reads. Cases, runs and shadow runs need Admin. The pass bars need the
Owner.

| Part | What it shows | Fed by |
|---|---|---|
| The suites | One suite per model task, with its cases, its pass bars and its last result. The screen opens on the most used tasks and counts the rest, as `AdminRoutes` does | `evaluation.list`, `evaluation.get` |
| One comparison | Every route for the task on the same cases: wins, losses, ties, must-pass failures and cost | `evaluation.run_get` |
| The shadow run | The candidate against the live route on the same real requests: the difference request by request, where they differed most, cost, and how many requests are still needed | `model.shadow_get` |
| Promoted, and on watch | Versions promoted lately, each in its watch of 28 days with a rollback (16 §11) | `model.route_history` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Run a suite or a comparison | `evaluation.run` | DANGER, confirm. Admin | The confirm dialog gives the cost, which comes from the platform's model budget. Then the comparison |
| Add, change or remove a case | `evaluation.case_save`, `evaluation.case_remove` | WRITE, none. DANGER, confirm. Admin. A must-pass case needs the Owner | The suite. A case is never taken from a customer's run |
| Change the pass bars | `evaluation.gate_set` | DANGER, confirm. Owner | The bars, from the next run |
| Start or stop a shadow run of a route | `model.shadow_start`, `model.shadow_stop` | WRITE, none. Admin | The run and its count of requests |
| Start or stop a shadow run of a playbook | `playbook.shadow_start`, `playbook.shadow_stop` | WRITE, none. Admin | The same, for a playbook version that won its comparison |
| Promote the candidate | `model.route_set` | DANGER, confirm. Admin | As on `AdminRoutes` |
| Roll back | `model.route_rollback` | DANGER, confirm. Admin | The previous version is active again |

**States:** A comparison is running, done or failed. A shadow run that has too few requests
says how many more it needs and offers no promotion: a result from too few requests is not
read. A shadow run answers a share of live calls, its output is kept and never used, and it
never takes mailbox content (22 §16.8). A winning run older than 7 days no longer opens the
gate (16 §11).

**Agent in the page:** Screen `AdminEvaluations`, parameters `task` and `run`. Marks:
`suite-<task>`, `case-<id>`, `result`, `shadow`. The bar says "an evaluation". Reading
returns labels only, so the text of a case is not read through the page. Held while a case
is being edited.

**Opens:** `AdminRoutes`, `AdminAI`, `AdminInstructions`.

### 5.11 Instructions and playbooks — `AdminInstructions`

**Path:** `/instructions`. Query: `layer`, `playbook`, `version`, `compare`, `view`
(changes, whole, side by side).

**For:** Read and change the layers the platform owns: the locked safety layers, the
platform base and the six product-type playbooks.

**Who:** Support reads. Drafts, promotion and rollback need Admin. A locked layer needs the
Owner.

| Part | What it shows | Fed by |
|---|---|---|
| How a prompt is assembled | The layers in order, the platform's and the organization's, and which are locked ([22-agent-specs.md](22-agent-specs.md) §1.3) | `instruction.list` |
| The platform's layers | Each layer with its versions | `instruction.list`, `instruction.get` |
| The playbooks | Each of the six with its versions and their states | `playbook.list` |
| One version | Its instruction layer and its rows, as changes only, whole, or side by side with the live one | `playbook.get`, `instruction.get` |
| One saved case | The same case as planned by both versions | `evaluation.run_get` |
| The evaluation that gates it | The comparison this version won or lost, and when | `evaluation.run_get` |
| Versions | Each with its author, its difference and a rollback | `playbook.list`, `instruction.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Save a draft | `instruction.draft_save`, `playbook.draft_save` | WRITE, none. Admin | A draft version |
| Make a version live | `instruction.promote`, `playbook.promote` | DANGER, confirm. Admin. A locked layer needs the Owner | The version is live for runs that start after it. Refused without a won comparison |
| Roll back | `instruction.rollback`, `playbook.rollback` | DANGER, confirm. Admin | The previous version is live |

**States:** A playbook version is a draft, in evaluation, in shadow, live or retired (21
§25). "Make it live" is off, with the reason, until the version has a winning comparison no
older than 7 days. Learning changes one item at a time and never rewrites a whole layer
(16).

**Agent in the page:** Screen `AdminInstructions`, parameters `playbook` and `version`.
Marks: `layer-<name>`, `playbook-<type>`, `diff-<n>`, `gate`. The bar says "a playbook".
Held while the editor has unsaved edits.

**Opens:** `AdminEvaluations`, `AdminKnowledge`.

### 5.12 Knowledge review — `AdminKnowledge`

**Path:** `/knowledge`. Query: `source`, `proposal`, `item`.

**For:** Decide each proposed change to shared knowledge: add an item, merge two, or retire
one.

**Who:** Support reads. Every decision needs Admin.

| Part | What it shows | Fed by |
|---|---|---|
| The queue | Each proposal with where it came from (research, results, a dated change), what it would do, and how long it has waited | `review.list` |
| One proposal | The difference, the evidence with the date of each source and when it was last read, what it would touch as counts, who proposed it and who graded it, and the result of the comparison | `review.get` |
| What shared knowledge holds | The items by surface and product type, with sources, versions and support counts | `knowledge.list`, `knowledge.get` |
| What was decided | Past decisions, each with a rollback | `review.list`, `knowledge.history` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Approve | `review.approve` | DANGER, confirm. Admin | The proposal is live. Refused without a winning comparison no older than 7 days (16 §11) |
| Reject, with a reason | `review.reject` | WRITE, none. Admin | The proposal closes |
| Ask for more evidence | `review.ask` | WRITE, none. Admin | A Verify run is queued. The proposal waits |
| Roll back a decision | `review.rollback` | DANGER, confirm. Admin | The version before it is restored |
| Propose an edit | `knowledge.propose` | WRITE, none. Admin | The edit joins the queue like any other |
| Retire an item now | `knowledge.retire_now` | DANGER, confirm. Admin | The item is retired at once, with a typed reason, because a rule or an API changed |
| Start a research run now | `research.run_start` | DANGER, confirm. Admin | The confirm dialog names the kind of run (a Scan, a Verify or a Watch) and that it spends the platform's model budget. What it finds joins the queue as proposals |

**States:** A proposal is `proposed`, `comparing`, `compared`, `approved`, `rejected`,
`rolled_back` or `expired`, and expires after 90 days (21 §21). An item is `live`, `due` or
`retired`. An empty queue says when the next research run is due. No proposal holds a
customer's private data: it holds counts.

**Agent in the page:** Screen `AdminKnowledge`, parameter `proposal`. Marks:
`proposal-<id>`, `diff-<n>`, `source-<n>`, `item-<id>`. The bar says "a proposal". Held
while a reason is being typed.

**Opens:** `AdminEvaluations`, `AdminInstructions`, `AdminRulebook`.

### 5.13 Rulebook — `AdminRulebook`

**Path:** `/rulebook` on the admin host. Query: `filter`, `venue`, `change`.

**For:** Keep the rulebook right: every place's routes, text tier and pacing, what is due
for a check, and each proposed change.

**Who:** Support reads. Starting a check needs Scoped. Proposing, accepting and rejecting a
change need Admin.

| Part | What it shows | Fed by |
|---|---|---|
| Places | Every entry with its routes, its text tier, its pacing, when it was last verified and its state. For a place that is By hand by default, the entry also holds what the place's own rule says about automated or generated posts and what an account risks there. Those are the words a customer's "Posts as you" switch shows before it is confirmed (D60, 28 §3) | `venue.list` |
| The schedule | When each entry is read again: every 30 days for a place whose route is By hand or that has a dated change ahead, every 90 for the rest (16 §12) | `venue.list` |
| What is due | Entries that are due or unverified | `venue.due` |
| Dated changes | Changes announced with a date. Each one starts a check of its places on the day | `venue.list` |
| One proposed change | The entry before and after, as a difference, with the capture of the rules page it was read from | `venue.get` |
| Places customers asked for | As counts | `venue.request_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Verify now | `venue.verify` | WRITE, none. Scoped | A check of that entry runs. Its cost is shown first |
| Accept a change | `venue.change_approve` | DANGER, confirm. Admin | The entry changes. Waiting drafts for that place are checked again. A change that tightens the entry pauses each organization's standing approvals for that place (`rule_changed`), until a person there has read the change (28 §2.4) |
| Reject a change | `venue.change_reject` | WRITE, none. Admin | The proposal closes, and a provisional tightening is undone |
| Propose an edit, or add a place | `venue.propose` | WRITE, none. Admin | A proposed change in the queue, like a run's |

**States:** An entry is `verified`, `due` or `unverified`. One that stays due for 14 days
becomes unverified, and falls back to By hand and Assisted draft for every organization. A
change that tightens an entry is applied at once as provisional and then waits here. The
standing approvals for that place pause at the provisional step already, not only when the
change is accepted. A
change that loosens one is never applied by itself (16 §12). A check that could not read the
place's page says so and leaves the entry as it was.

**Agent in the page:** Screen `AdminRulebook`, parameters `venue` and `change`. Marks:
`venue-<id>`, `change-<id>`, `diff-<n>`, `due`. The bar says "a rulebook change". Held while
a confirm dialog is open.

**Opens:** `AdminKnowledge`, `AdminConnectors`.

## 6. The phone app

Eight screens. The phone app is the main app's iOS and Android build
([05-apps.md](05-apps.md) §1). It is built in phase 2, with push
([06-phases.md](06-phases.md) §2). Push reaches those builds through the phone app's own
push service, Expo's. Web push is for a desktop browser, where the person allowed it. Before
a build is installed, email is what reaches a phone (05 §6.7).

### 6.0 What the phone is for, and what it cannot do

| Topic | Design |
|---|---|
| For | To be reached, and to act in a minute: see until when the platform runs alone and what stops first, give a yes, take a hand-off, answer a lead, and see what the agents are doing (05 §1). The phone is not a list of chores. A day on which nobody opens it is a normal day: what nobody answers is decided after the organization's wait where it can be undone, and waits where it cannot ([28-running-alone.md](28-running-alone.md) §4) |
| Shell and tab bar | The phone shell of 18a §1: a header with the title and Back, the content, and four tabs: Today (`PhoneToday`), Approvals (`PhoneApproval`), Inbox (`PhoneInbox`) and Status (`PhoneStatus`). `PhonePostByHand` opens under Today and `PhoneReply` under Inbox. `PhoneHandoff` and `PhoneNotifications` have no tab: a hand-off opens from a notice or from the queue, and the bell at the top of every tab opens the notices |
| Addresses | The main app's own addresses at the narrow width, under 720 px (§1.2, 18a §5). A phone screen is the narrow layout of an address the desktop also has |
| Operations | The same lines as the desktop, through the same pipeline, under the person's own session. The phone app's session counts as the person's, so the `never` lines for an approval and a hand-off work here (20 §6) |
| No agent in the page | **Decided** (D36): the phone takes no part in showing. It has no agent bar, no marks, and no agent can move or read it. It still updates live from the same events. So the "Agent in the page" line is left out of every section below |
| What it deliberately cannot do | It has no command box and no "show the call". It has no graphs, diagrams or run timeline (05 §1). It has no setup: no connections, accounts, vault, runners, members, billing, data or agent logins. It has no Control beyond "pause all agents". It never shows the admin app. It gives no standing approval from a notice or from `PhoneApproval`: one is given only on `StandingApprovalDetail`, which opens on a phone in a single column, with the same confirm dialog as on a computer (18a §8.11) |
| A screen that is not drawn for the phone | Its address still opens, so a link in a notice never ends nowhere. It opens in a single column: its title, figures and lists, and a line in place of each chart or diagram (18a §5). That is what "single column, not drawn" means in a "Phone" line |
| Offline | A screen shows what it last read, with the time, and turns its actions off. Nothing is queued on the phone to be sent later: an approval given with no connection is not given |

**How an approval on the phone is bound to the same exact payload**
([24-security.md](24-security.md) §7, 21 §8):

| Step | What happens |
|---|---|
| 1 | A push carries one line, what is needed and by when, and the approval's id. It holds no payload. An email shows the exact text for reading (§3.8), and nothing is approved inside it |
| 2 | The phone fetches the request with `approval.get` under the person's own session, and shows the exact payload and its fingerprint. It never shows a summary in place of the payload |
| 3 | When the person presses Approve, the phone asks for its own unlock just before: a face, a fingerprint or the passcode |
| 4 | `approval.give` carries the hash of the payload the screen showed. The server compares it with the hash it stored. If they differ, the call is refused, a security event is written, and the screen loads the request again |
| 5 | The approver rule is checked at that moment, not when the request was made (D45) |
| 6 | The approval is recorded with the channel `phone`. The sender computes the hash again at the moment of sending and refuses anything that differs |

**How a notice opens the right screen.** A push carries one line, the kind of event, its
urgency and the record's id. A tap opens the app on that record's address. If the person is
signed out, they sign in first and land on the same address. The urgency decides whether
the phone is pushed at all (28 §8.1): a Stop at once, also in quiet hours. A Needs you at
once outside quiet hours. For your information never: it is in the list and in the digest.

| Notice | Urgency | Opens |
|---|---|---|
| A hand-off waits | Stop | `PhoneHandoff` |
| A standing approval paused itself | Stop | `StandingApprovalDetail`, in a single column: its trip, what left under it, and Resume for a person who may approve |
| A mailbox paused itself, a connection or a sign-in was lost, all outbound work was paused | Stop | `PhoneNotifications`, on the notice, which says what stopped, what still runs, and that the repair is done on a computer |
| A stream is less than 2 days from its date | Stop | `PhoneToday`, which names it as the first stop |
| An approval request | Needs you | `PhoneApproval` |
| A standing approval was proposed, or ends in 3 days | Needs you | `StandingApprovalDetail`, in a single column |
| A lead replied, and the answer waits for a person | Needs you | `PhoneReply` |
| An agent asked a question | Needs you | Chats, on the thread. The draft goes on without the claim meanwhile |
| A decision will be taken without the person when the wait passes: a plan item, a campaign or an audience, a revision, a lesson, a later version of a prompt set or the renewal of one that ends | Needs you | The record's own screen, in a single column, with the time at which it is decided and what the platform would choose |
| A by-hand post was prepared, or its one reminder | For your information | No push. From the list: `PhonePostByHand` |
| Something went out by itself, something was decided without the person, a result came in | For your information | No push. From the list: the record's own screen |

### 6.1 Today — `PhoneToday`

**Path:** `/today`, at the narrow width. Query: `group`.

**For:** See how long the platform runs alone and what stops first, what went out by
itself, and what would move faster with the person. Then act on that from the phone.

**Who:** Viewer reads. Acting on an item needs a Member.

**Mirrors:** `Main`.

| Part | What it shows | Fed by |
|---|---|---|
| Runs alone | The first thing on the first screen, drawn as the horizon ([17-design-language.md](17-design-language.md) §2): "Runs alone until Mon 1 Feb", then "First stop: Thu 14 Jan, MrFix's email outreach". The line is the organization's, and carries both of its dates: the mark stands at the first stop, and the line goes on to the date it runs alone until. A tap opens what a person can do now to move the first stop. What has stopped already comes above it, with the Stop chip: a standing approval that paused itself, a mailbox that paused itself, a hand-off that waits, a connection or a sign-in that was lost, all outbound work paused. A thing someone left says who left it and until when | `queue.runway_get`, `notification.list` |
| Went out by itself | What left under standing approvals since the person last looked: a count by place, and the latest items with whether each was seen live. Then "Held for you": how many items were inside a scope and became a request | `standing.list`, `standing.release_list`, `placement.list`, `approval.list` |
| The queue | What would move faster with the person, in the queue's three groups, `approve`, `by_hand` and `unblock`, shown as "Approve", "Post by hand (optional)" and "Would move faster with you". None of them stops the rest. Each item has what it is, its route, its text tier and its minutes. An approval says why it still waits for a yes. A decision with a default says when it will be taken without the person | `queue.get`, `decision.list` |
| The bell | A count of new notices, in magenta while a Stop is among them | `notification.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Start the queue | none | | The first item's screen with `walk=queue` (18a §4), then the next after each one |
| Open an item | `task.get` | READ, none | The screen for its kind: `PhoneApproval`, `PhonePostByHand`, `PhoneHandoff`, Chats for a question, Brief for a Brief only task |
| Remind me later | `task.snooze` | WRITE, none. Member | The item leaves today's list until then |
| Open the first stop, or a stop | none | | The page where it is moved, in a single column: `StandingApprovalDetail` to resume, to renew or to give, `PhoneApproval` for a request, `PhoneHandoff` for a hand-off. For a connection or a sign-in that will lapse: `PhoneNotifications`, on the notice, which says that the repair is done on a computer |
| Leave it until | `notification.snooze` | WRITE, none. Member | On a stop or on an item that asks for a yes. The nudges stop until the date, the thing stays as it is, and the row says who left it and until when (28 §8.2) |

**States:** The screen never leads with a count of chores. With an empty queue it says that
nothing would move faster with the person, and still leads with how long the platform runs
alone. When the first stop is under 2 days away its mark turns magenta, the part carries the
Stop chip, and the Stop notice has gone out. With no standing approval the first part says
that every item waits for a yes, and links to the proposals. While all outbound work is
paused it says that nothing leaves until a person resumes it. When the organization's agents
are paused, a banner says so. An item whose approval expired, or whose conversation went
stale, leaves the list with a line that says why. An item that was decided without the
person leaves the list too, and is under "Decided without you" in the weekly review, with
Undo. A by-hand item that nobody does ends as `not_posted` and stops nothing.

**Opens:** `PhoneApproval`, `PhonePostByHand`, `PhoneHandoff`, `PhoneNotifications`,
`Chats`, `Brief`, and the narrow layouts of `StandingApprovalDetail`, `StandingApprovals`
and `WeeklyReview`.

### 6.2 One approval — `PhoneApproval`

**Path:** `/approvals/:approval`. The Approvals tab opens the waiting requests
(`approval.list`), and goes straight to the request when there is one.

**For:** Read exactly what would go out, and approve it or send it back.

**Who:** A Member whom the approver rule allows. Anyone else reads, with the buttons off and
the rule named.

**Mirrors:** `ApprovalDetail`.

| Part | What it shows | Fed by |
|---|---|---|
| What it is | The kind of release, the route, the account it leaves from, who asked and when | `approval.get` |
| Why it waits | Why this item needs a yes of its own: no standing approval covers it, a check flagged it, the second reader did not agree, a coding agent supplied the text, a breakpoint caught it, or it is of a kind that always needs a yes for the item ([28-running-alone.md](28-running-alone.md) §2.2 and §2.3) | `approval.get` |
| Exactly what goes out | Every text in full, every recipient or the place, the caps and the dates. A long payload is folded and can always be opened in full. The list of recipients opens as a list | `approval.get` |
| The checks | The eight checks in order, with the result of each. Where the item was inside a standing approval's scope, also what the second reader said | `draft.get` |
| The fingerprint | The first characters of the payload's hash, the same as the desktop shows | `approval.get` |
| What happens after | What a yes starts, and when. And what happens with no answer: a request for one item is never decided by default. It expires on the date shown, after 7 days unless an admin set another time, and nothing is sent | `approval.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Approve | `approval.give` | DANGER, confirm. Member. Never. The phone's own unlock comes first | "Approved", with what starts now. The confirm step is the unlock |
| Send back | `approval.send_back` | WRITE, none. Member. Never | A note is asked for. The request is `sent_back` and the agent that asked reads the note |
| Open the standing approval proposed for requests like this | none | | `StandingApprovalDetail`, in a single column, where a proposal came with the request. It offers "Give this standing approval" and "Approve only this one". Nothing is given on this screen |

**States:** `pending`: both buttons. It is a Needs you notice: in every digest while it
waits, with one nudge 24 hours before it expires. `approved` and `used`: who approved, when
and through which channel. A row that code wrote under a standing approval has no buttons:
it says "went out by itself", and names the standing approval it left under. `sent_back`:
the note. `expired`: that it must be asked for again.
`cancelled`: who withdrew it. `void`: the draft moved on, and a yes here would no longer
send anything. When the payload on the server no longer matches the one on screen, the
approval is refused and the screen loads the request again.

**Opens:** `PhoneToday`, and the narrow layouts of `Draft`, `StandingApprovalDetail` and
`ApprovalDetail`'s recipient list.

### 6.3 A hand-off — `PhoneHandoff`

**Path:** `/sessions/:session`, at the narrow width.

**For:** Take over a held browser session for the one step only a person can do, such as a
code sent by SMS, a CAPTCHA or a device approval, and hand it back. A code from an
authenticator app or from the connected mailbox does not come here where the account is set
so: the broker enters it (**Decided**, D62, [28-running-alone.md](28-running-alone.md) §5).

**Who:** Viewer reads; writing requires a Member.

**Mirrors:** `BrowserSession`, without the recording, the step detail and the allow-list.

| Part | What it shows | Fed by |
|---|---|---|
| What it asks | Why the session is held, for which task, how long it will wait, and which try this is, of 3 | `browser.session_get` |
| What the Operator did | The last few steps, in plain words | `browser.session_get` |
| Live view | The page as the session sees it. After "Take over", the phone's keyboard types into that page | The live stream |
| A field for a code | Beside the live view, which is small on a phone. It is for a code that only the person can read, such as one sent by SMS to their phone. What the person types there goes straight to the focused field of the session, as key presses. It is kept nowhere: not stored, not logged, not in a trace. No agent and no screen sees a code ([24-security.md](24-security.md) §10) | The live stream |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Take over | `browser.handoff_take` | WRITE, none. Member. Never | The live view takes the person's touches and keys |
| Hand back to the Operator | `browser.handoff_return` | WRITE, none. Member. Never | The session runs again. The screen says the Operator has it |
| Stop the session | `browser.session_close` | WRITE, none. Member | The profile is written back and the session ends. The task stays in the queue |
| Ask another member to take it | `browser.handoff_assign` | WRITE, none. Member | The member named is told. Any member who may take it still can |

**States:** The hand-off is `open` (Take over), `taken` (Hand back), `returned`, `lapsed` or
`cancelled`. The field for a code shows only after "Take over", and holds nothing once a
key is sent. The hand-off is a Stop notice: push and email at once, also in quiet hours,
with nudges at 5 and at 20 minutes. A lapsed hand-off says that nobody took it in 60
minutes, that the session is closed, and that the task will be tried again later, at most 3
times. After the fourth lapse (once all 3 retries are used, when `handoff_tries` is 3) it says that the task waits for a person, under "Would move
faster with you", and the notice nudges like any Stop until someone acts or answers "Leave
it until" on `PhoneNotifications`. A lapsed hand-off stops nothing else. A session that
ended meanwhile says how it ended. When the runner cannot be reached, the live view says so.

**Opens:** `PhoneToday`, and the narrow layout of the task's screen.

### 6.4 Post by hand — `PhonePostByHand`

**Path:** `/briefs/:draft`, at the narrow width. A by-hand task that has a draft opens the
same layout at `/drafts/:draft`. 18a gives a task no address of its own.

**For:** Do a post by hand from the phone: read the rules, copy the text or write it in the
person's own words, post it in the place's own app, and record where it went
([13-engine-communities.md](13-engine-communities.md) §5.8). By-hand work is optional: the
platform prepares it and offers it, and nothing waits on it (**Decided**, D60,
[28-running-alone.md](28-running-alone.md) §3).

**Who:** Viewer reads; writing requires a Member.

**Mirrors:** `Brief`, and `Draft` for a by-hand task that has a draft.

| Part | What it shows | Fed by |
|---|---|---|
| The task | What to do and where, how well it fits, and how old the conversation is | `task.get` |
| The place's rules | In one line, with the steps for this place | `venue.get` |
| The text | The text with the tagged link already in it. Where the place is Assisted draft, the draft and an area for the person's own words. Where it is Brief only, a link to Brief and no text | `draft.get`, `link.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Copy | none | | The text is on the phone's clipboard |
| Write here first | `draft.save`, `draft.check` | WRITE, none. READ, none. Member | The person's own version, with the checks' results |
| Open the thread | none. The pacing check runs again first | | The place's own app, on the thread or the submit form |
| I posted it | `placement.record` | WRITE, none. Member | The address is pasted, or filled by sharing the post to the app. The placement is recorded and its live check starts |
| Skip | `task.skip` | WRITE, none. Member | A reason is asked for. The supervisor reads it |

**States:** There is no approval on this route: the person writes or rewrites the text and
posts it, and that is the release (13 §5.8). When a gate is not met or the pacing is used
up, "Open the thread" is off and says why and until when. An address that is not at that
place is refused with the reason `invalid`. When the person reports nothing, one reminder
follows as a For your information notice, in the app and in the digest and never as a push.
A task that nobody does ends as `not_posted`, and the supervisor plans around it: it stops
nothing. Where "Posts as you" is on for the place and the account, a post there is not a
by-hand task: it leaves through the browser, under its standing approval or after a yes,
and this screen is not used for it.

**Opens:** `PhoneToday`, `Brief`, and the narrow layouts of `Draft` and `VenueDetail`.

### 6.5 Inbox — `PhoneInbox`

**Path:** `/inbox`. Query: `kind`.

**For:** See the replies, sorted by kind: what was handled or answered without the person,
and what waits for an answer from them.

**Who:** Viewer reads. Acting needs a Member.

**Mirrors:** `Inbox`.

| Part | What it shows | Fed by |
|---|---|---|
| Headline | How many replies were handled without the person, how many need no answer, and how many wait for an answer from them | `thread.list` |
| Replies that need the person | Who wrote, from where, when, the first line, and the kind the Sorter gave. Text from outside is shown as data | `thread.list` |
| Handled without the person | An unsubscribe, a bounce, an automatic reply, each with what was done. And an answer that went out by itself under a standing approval of kind `email_answer`, which names the kinds of reply it covers, for example "not now" or a question the fact sheet answers (28 §2.2) | `thread.list` |
| Replies under placements | Replies the Listener saw under a post | `placement.reply_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Open a reply | `thread.get` | READ, none | `PhoneReply` |
| Correct a kind | `thread.kind_set` | WRITE, none. Member | The reply moves to that kind, and the Sorter learns from it |
| Needs nothing more | `thread.close` | WRITE, none. Member | The thread leaves the list |

**States:** An empty inbox says so. With no mailbox connected, the screen says "not
connected" and that mail is set up on a computer. A mailbox that paused itself shows a line
with the Stop notice. It is never resumed by default: it waits for its owner or an organization owner (28 §4).

**Opens:** `PhoneReply`, `PhoneNotifications`.

### 6.6 Reply to a lead — `PhoneReply`

**Path:** `/inbox/:thread`.

**For:** Read one reply and send the answer.

**Who:** Viewer reads. Sending needs a Member whom the approver rule allows.

**Mirrors:** `Inbox` with a thread open, and `LeadDetail` for who the lead is.

| Part | What it shows | Fed by |
|---|---|---|
| Who | The person and their organization, with the lead's stage | `lead.get` |
| The thread | Each message, as text from outside | `thread.get` |
| The suggested answer | The answer an agent drafted, with the result of its checks | `thread.get`, `approval.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Approve and send | `thread.reply_send`, then the person's own `approval.give` | DANGER, person, then DANGER, confirm. Member. No agent gives it. The phone's unlock comes first | One sheet with the text and the fingerprint. The answer is sent from the thread's mailbox. The approval is bound to this text and this thread |
| Edit | `thread.reply_draft` | WRITE, none. Member | The new text goes through the checks. The old request no longer stands, and a new one is made for the new text |
| Correct the kind | `thread.kind_set` | WRITE, none. Member | The thread's kind changes |
| Set the stage | `lead.stage_set` | WRITE, none. Member | The stage, set by hand. Any sequence for that lead stops |

**States:** A thread in `needs_reading` has no suggested answer until the person names its
kind (21 §11). While an answer is being drafted, the screen says so and offers "write it
myself". An answer that fails a check cannot be sent and names the check. A person who asked
not to be contacted gets no answer: the send is refused with the reason `guardrail`. When
outbound work is paused, the approved answer waits and says so. Where an active standing
approval of kind `email_answer` names the reply's kind, the answer has gone out by itself
once all eight checks passed and the second reader agreed, and the thread shows it as sent,
with the standing approval it left under. An answer whose kind no standing approval names
waits here for a yes. So does every answer to a complaint or a hostile message, always
(28 §2.2).

**Opens:** `PhoneInbox`, and the narrow layout of `LeadDetail`.

### 6.7 Status — `PhoneStatus`

**Path:** `/agents`, at narrow width.

**For:** See at a glance what the agents are doing, until when they go on alone, what went
out and what waits, and pause everything.

**Who:** Viewer. The pause needs an Admin.

**Mirrors:** `Agents`, without the timeline, the map's tree and the agent panel. It adds a
short list from `Placements`.

| Part | What it shows | Fed by |
|---|---|---|
| Headline | How many agents work, "Runs alone until *date*", and whether anything stopped or failed today | `agent.list`, `queue.runway_get` |
| Runs alone | The horizon in one line ([17-design-language.md](17-design-language.md) §2): "Runs alone until Mon 1 Feb", then "First stop: Thu 14 Jan, MrFix's email outreach". Then the standing approvals as counts: active, paused and proposed | `queue.runway_get`, `standing.list` |
| Agents | Each working or waiting agent: what it is doing, its state and for how long | `agent.list` |
| Went out | The latest placements: where, by which route, whether it went out by itself under a standing approval or after a person's yes, whether seen live, and clicks | `placement.list` |
| Would move faster with you | The queue by group, with its minutes. None of it stops the rest | `queue.get` |
| Spent today | Spend against the day's budget | `budget.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Pause all agents, and resume | `org.agents_pause`, `org.agents_resume` | DANGER, confirm. Admin | A sheet says how many runs will stop. Then a banner on every tab |
| Open a row | none | | `PhoneHandoff` for a hand-off, `PhoneToday` for the queue, the narrow layout of Placements for a placement, and the narrow layout of `StandingApprovals` for the counts |

**States:** With nothing running, the screen says when the next run is due. A stop is listed
first, with the Stop chip: a standing approval that paused itself, with its trip, a mailbox
that paused itself, a hand-off that waits. Then a failure today. When the first stop is
under 2 days away, its mark is magenta. A placement not yet seen live says "not seen live
yet", never zero clicks as a result. For a Member the pause is shown, off, with the role it
needs. "Pause all outbound work", which also holds what would leave under a standing
approval, is not on the phone: it is on `Control` (§2.5).

**Opens:** `PhoneHandoff`, `PhoneToday`, `PhoneNotifications`, `Brief`, and the narrow
layouts of `Placements` and `StandingApprovals`.

### 6.8 Notifications — `PhoneNotifications`

**Path:** `/notifications`. At wide width the same address shows the same list.

**For:** Read the notices and get to what each is about, and answer one with "Leave it
until". It is also where the phone is registered for push.

**Who:** Viewer. The list is the person's own.

**Mirrors:** `Notifications`, its "Recent" part.

| Part | What it shows | Fed by |
|---|---|---|
| Notices | A Stop that nobody has acted on stays on top. Then newest first: the urgency chip (Stop, Needs you or For your information), the kind of event, the time, one line about it, what happens if nobody answers and when, and where it leads. New ones are marked. One that was acted on says who did. One that was left says who left it and until when | `notification.list` |
| Push | Whether this phone may receive push, through the phone app's own push service: Expo's, in the iOS and Android builds ([05-apps.md](05-apps.md) §6.7). A Stop is pushed at once, also in quiet hours. A Needs you is pushed at once outside quiet hours. For your information is never pushed | `notification.device_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Open a notice | none | | The screen of its record, as the table in §6.0 says |
| Mark all read | `notification.read_mark` | WRITE, none | Nothing is marked new. Reading is not acting: a Stop goes on nudging |
| Leave it until | `notification.snooze` | WRITE, none. Member | On a Stop or a Needs you that the person may act on. A date is asked for. The nudges stop until then, the thing stays as it is, and every screen that shows it says who left it and until when. On that date the nudges start again (28 §8.2) |
| Allow push | `notification.device_register` | WRITE, none | The phone asks its own permission first. Then the device is listed on Notifications |

**States:** With no notice, the screen says so. When the phone refused push, a line says how
to allow it, and that a Stop still comes by email. A notice about an approval that was
already decided shows the outcome and no buttons. A notice about something that was decided
without the person says what the platform chose, and links to where it is undone. A notice
whose record is gone says so. A viewer sees "Leave it until" off, with the role it needs.

**Opens:** `PhoneToday`, `PhoneApproval`, `PhoneHandoff`, `PhoneReply`, `PhonePostByHand`,
`Chats`, the narrow layouts of `StandingApprovalDetail` and `WeeklyReview`, and
`Notifications` for the switches.

## 7. Operations these screens needed that the catalog lacked  (settled; the new lines are Proposed)

Each row is something a screen above shows or does for which
[20-operation-catalog.md](20-operation-catalog.md) had no line. Every row is settled. The
last column names the catalog line that now covers it, and the screens above use that name.
The other columns are kept as they were first written. Rows 1 to 12 are for the main
registry and rows 13 to 23 for the admin registry. Rows 24 to 31 came with
[28-running-alone.md](28-running-alone.md), and all eight are for the main registry.

| # | What was needed | Screen | The nearest lines before, and why they did not cover it | Settled |
|---|---|---|---|---|
| 1 | List, save and remove the organization's saved cases for the test bench | `Instructions` | `instruction.test` runs a version on the saved cases, and nothing lists or saves one. `evaluation.case_save` in the admin registry is for the platform's own suites | `instruction.case_list`, `instruction.case_save` and `instruction.case_remove`. The cases are rows of `instruction_cases` ([27](27-data-model-full.md) §14) |
| 2 | Save a version of a layer without making it current, and make it current after the test | `Instructions` | `instruction.save` makes a version that the next run uses. `instruction.rollback` makes an earlier version current. So the test bench can only test what is already live | `instruction.save` now saves a draft, which changes no run. `instruction.activate`, `DANGER` with `confirm`, for an Admin, makes a draft current. Its confirmation shows how the draft did on the saved cases, and says plainly when it was not tested. The test bench is still not a gate ([16](16-knowledge-and-learning.md) §8). `instruction.rollback` stays |
| 3 | A summary over a period: how a role's work fared (approved as written, edited, sent back), and how often each of the eight checks stopped a draft | `Instructions`, `Rulebook` | `draft.list` and `approval.list` list records one by one. `metric.check_list` is about the mechanism checks of `Insights` | `draft.summary`, `READ`, for a Viewer |
| 4 | Run activity over time: steps stored per interval, by kind | `Runs` | `run.list` lists runs. `budget.ledger` gives cost by day | `run.activity`, `READ`, for a Viewer |
| 5 | Saved queries, and the history of queries | `Data` | `org.query_run` runs one query and keeps nothing | `org.query_list`, `org.query_save` and `org.query_remove` |
| 6 | An export that repeats on a schedule | `Data` | `org.export_start` starts one export | `org.export_schedule_list` and `org.export_schedule_set`. Setting is for an Admin |
| 7 | A standing destination for traces: its address, its header (a secret, write-only) and what is carried | `Data` | `run.trace_export` exports "to the organization's own trace store", and nothing stores where that is | `run.trace_destination_get` and `run.trace_destination_set`. Setting is `DANGER` with `confirm`, for an Admin. The header is a secret: write-only and never returned |
| 8 | Resume a webhook that paused itself | `Data` | `event.webhook_save` makes or changes a webhook. This may be a parameter of it and not a line | `event.webhook_resume`, for an Admin. It is a line and not a parameter. The retry rule is in [01](01-operations-and-mcp.md) §8 |
| 9 | Quiet hours, and the time of the daily digest | `Notifications` | `notification.pref_set` changes one switch: one event on one channel. No chapter defines quiet hours or a digest yet (§8, row 21) | `notification.schedule_get` and `notification.schedule_set`, for the caller's own quiet hours and digest time. [05](05-apps.md) §6 now defines both. Since chapter 28 the two lines also carry the day of the person's weekly review, `notification_schedules.review_day`, Monday by default (28 §7, 05 §6.4) |
| 10 | Send a test notice to one's own devices, and return every switch to its start value | `Notifications` | `event.webhook_test` tests a webhook only | `notification.test_send`, to the caller's own devices, and `notification.pref_reset` |
| 11 | Name the member who should take a hand-off, and tell them | `BrowserSession`, `PhoneHandoff` | `browser.handoff_open` asks "the person". `task.update` changes a task's owner, but a hand-off is not said to follow it | `browser.handoff_assign`, for a Member |
| 12 | Send an open invitation again | `Settings` | `member.invite_cancel` and then `member.invite`, which makes a new invitation | `member.invite_resend`, for an Admin. No agent may call it, as with `member.invite` (D34) |
| 13 | The admin registry has no `mcp` group. It needs: list the admin registry and return one line's schema, say who the caller is, approve or refuse an admin agent login, list the caller's logins and end one | The admin API's approval page, `AdminRecords`, the admin command box and "show the call" | `audit.login_list` and `audit.call_list` read. Chapter 20 §7 says what `superseoadmin_operations` does only by pointing at the main registry's lines | A new admin group `mcp`: `mcp.operation_list`, `mcp.operation_get`, `mcp.whoami`, `mcp.login_list` and `mcp.login_end`. `mcp.login_approve` and `mcp.login_refuse` are done by the person on the admin API's approval page, and never by an agent |
| 14 | List, give and send back the approval that a `person` line of the admin registry waits for | `AdminCustomers` | `customer.delete` says "the platform owner approves it in the admin app". No admin line gives an approval and no admin screen shows one | A new admin group `approval`: `approval.list`, `approval.get`, `approval.approve` and `approval.reject`. The last two are never an agent's. They are for the `person` lines of the admin registry, such as `customer.delete`, and are seen on `AdminCustomers` and `AdminRecords` |
| 15 | The platform's own team: list its people, invite one, set a role, remove one | No screen is drawn. `AdminSupport` shows which role may do what | Nothing in the admin registry. The main registry's `member` group is for an organization | A new admin group `staff`: `staff.list`, and `staff.invite`, `staff.role_set` and `staff.remove`, each `DANGER` with `confirm` and never an agent's. No screen is drawn: in the internal phase the platform has one owner, and the `ops` tool does this ([25](25-running-it.md) §5). `AdminSupport` lists the team |
| 16 | Queue depth over time, and the health of each worker | `AdminOperations` | `job.list` gives the depth now and jobs by state | `job.stats`, and `worker.list` in a new admin group `worker` |
| 17 | Mark a failed job as looked at | `AdminOperations` | `job.retry` queues it again. `job.cancel` is for a queued job | `job.ack` |
| 18 | Add a provider app, which is a new connector | `AdminConnectors` | `connector.key_set` sets a key on a connector that exists. `provider.add` is for model providers | No line. A connector is code and arrives with a release. Only its key is set by an operation, `connector.key_set`. The control is gone from §5.7 |
| 19 | Change the rules that hold for every runner: the oldest release that still gets work, and the timings | `AdminRunners` | `runner.channel_set` and `runner.refuse` act on one runner | `runner.policy_get`, and `runner.policy_set`, `DANGER` with `confirm`, for the Owner |
| 20 | Keep a version of a route as a draft. Chapter 22 §16.8 calls a candidate "a draft version of the route" | `AdminRoutes` | `model.route_set` makes a version active. `model.shadow_start` takes a candidate and stores it only with the shadow run | `model.route_draft_save` |
| 21 | Start a research run by hand | `AdminKnowledge` | `review.ask` queues a Verify run for one proposal. `job.schedule_set` moves a scheduled job | `research.run_start`, `DANGER` with `confirm`, in a new admin group `research`. It spends the platform's model budget |
| 22 | Notices that providers sent about the platform's own sending | `AdminAbuse` | `abuse.get` returns one organization's counts and flags | `abuse.notice_list` |
| 23 | Three smaller ones: send a draft version back with a note, edit a proposed rulebook change before accepting it, reopen a rejected proposal | `AdminInstructions`, `AdminRulebook`, `AdminKnowledge` | `playbook.draft_save`, `venue.propose` with `venue.change_reject`, and `knowledge.propose` each do it in two steps | No lines. Each is done in two steps with the lines that exist |
| 24 | Turn "Let the platform post here as me" on or off, for one by-hand place and one account | `VenueDetail` | `settings.route_override_set` changes the route only, and under D30 every post still waited for a yes and the place's text tier still held. Nothing let the platform's own draft go out on such a place, and nothing set the stricter pace | `venue.autopost_set`, `DANGER` with `confirm`, for an Admin, and never for an agent. It is stored on `org_venue_overrides.autopost` (**Decided**, D60, [28-running-alone.md](28-running-alone.md) §3, [20](20-operation-catalog.md)) |
| 25 | Say where the platform may take a sign-in code for one account | `Accounts` | `browser.vault_set` stores a sign-in secret, and `settings.signin_switch_set` turns sign-in by the platform on or off. Under D48 every code went to a person, so nothing said who enters one | `account.code_source_set`, `DANGER` with `confirm`, for an Admin, and never for an agent. Its value is `none`, `authenticator`, `mailbox_rule` or `both`, stored on `accounts.code_source`. The authenticator secret is a vault entry of the kind `totp_seed`, set with `browser.vault_set` (**Decided**, D62, [28-running-alone.md](28-running-alone.md) §5, [20](20-operation-catalog.md)) |
| 26 | Set how long a decision waits for a person before the platform takes its own recommended option | `Control` | `settings.autonomy_set` and `settings.breakpoint_set` say what a run may do and where it stops. Nothing said what happens when nobody answers | `settings.default_wait_set`, `DANGER` with `confirm`, for an Admin: 0 to 168 hours, 24 by default. At 0 a decision that can be undone is taken at once (**Decided**, D61, [28-running-alone.md](28-running-alone.md) §4, [20](20-operation-catalog.md)) |
| 27 | Name the member who is also told when nobody acted on a Stop | `Settings`, shown on `Notifications` | `settings.approver_rule_set` says who may approve. Nothing named a second person to reach | `settings.backup_person_set`, `WRITE`, for an Admin. It names the member or clears the name ([28-running-alone.md](28-running-alone.md) §8.2, [20](20-operation-catalog.md)) |
| 28 | Read the platform's rule for each kind of notice: its urgency, its channels, its nudge times and who is reached | `Notifications` | `notification.pref_get` returns the caller's own switches, and nothing returned what they are set against | `notification.rule_list`, `READ`, for a Viewer. The rules are rows of `notification_rules` ([28-running-alone.md](28-running-alone.md) §8.4, [20](20-operation-catalog.md)) |
| 29 | Read what was sent: each notice with its channel, to whom, when, whether it was opened, and who acted on it | `Notifications`, and the side of each notice board | `notification.list` lists the notices in the app. It says nothing of push, of email, of a nudge or of a copy to another person | `notification.delivery_list`, `READ`, for a Viewer: the caller's own, or everyone's for an admin. They are rows of `notification_deliveries` ([28-running-alone.md](28-running-alone.md) §8.4, [20](20-operation-catalog.md)) |
| 30 | Answer a notice with "Leave it until" a date, so that the nudges stop and every screen says who left it | `Notifications`, `PhoneNotifications`, `PhoneToday` | `notification.read_mark` marks a notice as read and stops no nudge. `task.snooze` moves a task in the queue and knows nothing of a notice | `notification.snooze`, `WRITE`, for a Member. With no date it ends the snooze ([28-running-alone.md](28-running-alone.md) §8.2, [20](20-operation-catalog.md)) |
| 31 | Until when the planned outward work goes on if no person does anything, what stops first and why, and what a person can do now to move that date | `Control`, `Connections`, `PhoneToday`, `PhoneStatus`, `EmailDigest` | `queue.get` lists what waits for a person, and `queue.calendar` the dated things. Neither says when work stops | `queue.runway_get`, `READ`, for a Viewer. It returns the streams, each product's date and the organization's two dates. The catalog names `Main` as the screen where it is seen (18a §8.1). The job `runway.compute` works it out ([28-running-alone.md](28-running-alone.md) §6, [20](20-operation-catalog.md)) |

The other lines of chapter 28 belong to the three screens of 18a §8.9 to §8.11 and are in
its closing list (18a §13): the group `standing`, `decision.list`, `decision.undo`,
`weekly.get` and `weekly.close`. The screens here read them and link to those three
screens. They give, renew and resume nothing.

Two more lines came from §8, row 30, and not from this list: `abuse.mailbox_suspend` and
`abuse.mailbox_resume`, both `DANGER` with `confirm`, for an Admin of the platform. With
them a platform admin stops one mailbox and not all of an organization's sending.

One more need is not an operation. Every screen's entry in the screen list needs the test
ids named under "Agent in the page", in both apps, so that `gui.manifest` can return them
(18a §13). That one is a rule for the screen list, and it stands.

## 8. Differences between the mockups and the design  (settled)

Each row is a place where a mockup and a design chapter disagreed. Every row is settled, and
the last column says how. The sections above follow it. Sample data that differs between two
mockups is not listed.

| Settled as | Meaning |
|---|---|
| Design changed | A chapter or the catalog changed, and the column says where. What it adds is **Proposed** |
| Mockup changes | The design stands, and the mockup is brought to it |
| Kept | What is drawn is accepted as it is, and the design is the rule |

The column "Which should change" is kept as it was first written: "Mockup", "Design", or
"Decide" where a choice was to be made. The column "What differed" is kept too, so it
describes the chapters as they stood then.

| # | Screen | What differed | Which should change, as first written | Settled |
|---|---|---|---|---|
| 1 | `AdminRoutes`, `AdminAI`, `AdminEvaluations` | The number of model tasks. `AdminRoutes` first showed nine tasks with nothing to say they were a part. It now says it shows the nine most used "of 27", and the other two screens say "9 of 27", "the 18 other tasks" and "all 27 suites". Chapter 22 §16.3 lists 30 tasks | Mockup: the total. The rule of §5.9 settles it for the app: the screen shows the most used nine and reads every count from `model.task_list`, so no figure is typed | Mockup changes. Since chapter 28 the list has 31 tasks: the second reader's `reviewer.second` joined it ([28-running-alone.md](28-running-alone.md) §2.3, §5.9 here). The rule stands, and no figure is typed |
| 2 | `AdminRoutes` | Deadlines and retries. The mockup gives `decide.route` 400 ms and "1 retry, then the next pair" for every task. Chapter 22 §16.3 gives it 3 seconds, and §16.6 has a different rule for each kind of error | Decide. A choice made before a call may need the shorter time, and then chapter 22 changes | Mockup changes. The design's 3 seconds stand, and so does its rule by kind of error ([22](22-agent-specs.md) §16.3 and §16.6) |
| 3 | `AdminAI` | A provider's errors are mapped to a set of five. Chapter 22 §16.6 has eight: it adds `timeout`, `invalid_output` and `auth` | Mockup | Mockup changes |
| 4 | `Control`, `Diagrams`, `Data`, `Agents`, `AgentShowing`, `VenueDetail`, `AdminOperations`, `AdminRecords`, `AdminRunners` | Operation names that are not in the catalog are printed on the screens: "settings.pause", "diagram.get", "data.query", "never_say.list", "brief.request", "kill.sending_stop", "runner.release_promote", "release.deploy", "abuse.flag_open", "queue.today" | Mockup. The catalog's names are `org.outbound_pause`, `product.diagram_get`, `org.query_run`, `fact.never_say_list`, `kill.outbound`, `release.runner_publish`, `release.record` and `queue.get`. A brief is read with `draft.get`. A flag is raised by a job, not by an operation | Mockup changes |
| 5 | `Operations`, `AgentLogins`, `OAuthApprove`, `CommandPalette` | Counts of operations are typed in: 429 lines, of which an agent may call 409. The registry's own counts are in [20](20-operation-catalog.md) §8, and they changed several times while this chapter was being written | Mockup. In the app every count is made from the registry | Mockup changes |
| 6 | `Accounts`, `Notifications`, `BrowserSession`, `PhoneStatus` | A held session "expires after 60 minutes", or is held for an hour. Chapter 21 §14 lets a hand-off lapse when nobody takes it in 15 minutes, and marks that Assumed | Decide. 15 minutes is short for a person who is away from the desk | Design changed. A hand-off that nobody takes lapses after 60 minutes, not 15. The person is reminded at 5 and at 20 minutes. On the lapse the session is closed and the task returns to the queue as needing a person ([21](21-state-machines.md) §14, with 04 §7, 19 §10, 24 §10, 25 §13, and §3.3 and §6.3 here). Changed again by chapter 28: the two reminders are the nudges of a Stop notice, and after a lapse the task is tried again later, at most 3 times, before it waits for a person. A lapsed hand-off stops nothing else (D61, 28 §4, row 43) |
| 7 | `RunDetail`, `Runs` | The button reads "Cancel the run". The operation is `run.stop`, and a stopped run keeps what it recorded. "Export traces" is drawn for everyone and needs an Admin | Mockup | Mockup changes |
| 8 | `Instructions` | Five layers are drawn. Chapter 22 §1.3 has eleven: the mockup leaves out the campaign and role layers, the job, the reference data, the text from outside and the closing rules, and does not show the safety layer apart | Mockup | Mockup changes |
| 9 | `Instructions` | A block of the locked safety layer is hidden at the level Read, with "the Full level shows it". Chapter 16 §13.2 shows the safety layers in full at every level | Mockup | Mockup changes |
| 10 | `Instructions` | The mockup has a draft, a test on saved cases and "Make version 8 current", and says a change goes live only after it passes the saved cases. In the design `instruction.save` makes the version that the next run uses, and the test bench "is not a gate" (16 §8) | Decide. If the mockup's order is wanted, the catalog gains the lines of §7, rows 1 and 2 | Design changed: a save is a draft, and `instruction.activate` makes it current (§7, rows 1 and 2, and [16](16-knowledge-and-learning.md) §8). The mockup's sentence changes too: the test bench is still not a gate, so a change does not go live "only after it passes" |
| 11 | `Control` | The autonomy table has six rows. Chapter 23 §15 has eight: the mockup has no row for queueing a task from a conversation the Listener found, for reading as the signed-in user, for a paid collection or for applying a lesson | Mockup | Mockup changes |
| 12 | `Control` | Three breakpoints are drawn that are not in the closed list of chapter 23 §15: a draft that names another product, a pull request that touches more than five files, a browser session that opens a new site. Three of the list are not drawn: `new_account`, `browser_write`, `paid_collection` | Decide. The list is closed but Proposed | Mockup changes. The closed list of [23](23-guardrail-catalog.md) §15 stands |
| 13 | `Control` | The table is saved as a whole, with "Reset to the defaults". `settings.autonomy_set` changes one row, and nothing resets the table | Mockup: one confirm for each row | Mockup changes |
| 14 | `Rulebook`, `AdminRulebook` | When an entry is read again. `Rulebook` says every four weeks, every week with a dated change ahead, and before a launch. `AdminRulebook` says every 28, 56 or 84 days. Chapter 16 §12 says 30 days for a By hand place or a dated change, and 90 for the rest | Mockup, both | Mockup changes, both |
| 15 | `Rulebook`, `AdminRulebook` | `AdminRulebook` lists 22 places and has Email as one. `Rulebook` lists 16 and says "Email is not a place" | Mockup: `AdminRulebook` | Mockup changes |
| 16 | `AdminRulebook` | A change that tightens an entry "waits here until a person accepts or rejects it". Chapter 16 §12 applies a tightening at once as provisional, and then queues it | Mockup | Mockup changes |
| 17 | `AccessLog` | The screen counts every operation of a day, reads by people and by the platform's agents included. The design keeps changes in `audit_log`, reads that deserve a record in `access_log`, and every connector call in `mcp_calls` ([24-security.md](24-security.md) §13). An ordinary read by a person is not kept | Decide. Keeping every read is a larger log | Mockup changes. [24](24-security.md) §13 stands: an ordinary read by a person is not kept |
| 18 | `AgentLogins` | "Change level" on a login. No operation changes a level: it is chosen on `OAuthApprove`. "Revoke" is drawn where chapter 24 §5 says "End" | Mockup | Mockup changes |
| 19 | `AgentLogins` | API tokens are "made on your profile", and chapter 24 §5 says "the profile screen". There is no profile screen, and the catalog puts `mcp.token_create` on `AgentLogins` | Design: chapter 24 §5. Mockup: the sentence | Design changed, and the mockup's sentence changes. API tokens are made on `AgentLogins` ([24](24-security.md) §5) |
| 20 | `ShowTheCall` | The printed answer gives the approval's state as "waiting". The state is `pending` (21 §8) | Mockup | Mockup changes |
| 21 | `Notifications` | Quiet hours and a daily digest are drawn. No design chapter defines either ([05-apps.md](05-apps.md) §6) | Design: chapter 05 §6 should say whether they exist, and what quiet hours never hold back | Design changed. [05](05-apps.md) §6 now defines quiet hours and the daily digest, and says what quiet hours never hold back. The lines are in §7, row 9. Since chapter 28 the rule is one sentence: quiet hours never hold a Stop (05 §6.4, row 39) |
| 22 | `Notifications` | "All" on the desktop screen opens the phone screen | Mockup. §6.8 gives the list one address at every width | Mockup changes |
| 23 | `Data` | The mockup has no part for files and none for events, though the catalog puts `file.list`, `event.list`, `event.cursor_get` and `metric.export` on this screen | Mockup | Mockup changes |
| 24 | `Data` | A failed delivery is "tried 12 times over 24 hours", then the webhook pauses itself. No chapter sets this. The events it offers are named "handoff.waiting", "approval.given" and "connection.unhealthy", where chapter 21 has `handoff.opened`, `approval.approved` and `connection.lost` | Design: set the retry rule. Mockup: the event names | Design changed: a failed delivery is tried 12 times over 24 hours, with growing gaps. Then the webhook pauses itself and its owner is told, and a person resumes it with `event.webhook_resume` ([01](01-operations-and-mcp.md) §8, 21 §25). Mockup changes: the event names |
| 25 | `CommandPalette` | "Recent" shows an operation that another member ran. No line lists other people's commands for a Member | Mockup: a person's own, kept on the device | Mockup changes |
| 26 | `Agents`, `Runs`, `RunDetail`, `Control` | Provider and tier at the level Read. The screens show which provider and tier ran each call, and `Agents` shows an agent's routes, for an organization drawn at Read. Chapter 16 §13.2 hides "which provider and tier ran, and why" below Full. But `budget.ledger`, chapter 22 §16.7 and chapter 23 §16 give every organization its cost by provider and tier | Decide, and then Design: two design chapters disagree. This chapter follows 16 §13.2 for routes and leaves the ledger's split open | Design changed. Every organization, at every level, sees which provider and tier ran a call and what it cost. The level Full adds only why a route was chosen: its routing rule and its candidates. The model's own id is never shown to an organization ([16](16-knowledge-and-learning.md) §13.2, and §2.1, §2.3 and §2.5 here) |
| 27 | `AdminSupport` | "View as" is drawn as the main app, at the main app's address, seen as one named member. Chapter 24 §12 says it is an admin session that reads one organization through admin routes, is not a sign-in as the customer and holds no member's session | Decide. If the drawn form is wanted, chapter 24 §3 and §12 change, and the walls must be shown to hold on main routes too | Mockup changes. [24](24-security.md) §12 stands |
| 28 | `AdminCustomers` | Five subjects are drawn, with names such as "platform.safety". Chapter 16 §13.2 has eight, named `safety_layers`, `run_trace`, `base_instructions`, `playbooks`, `shared_knowledge`, `platform_learning`, `evaluations` and `model_routes`. The mockup gives the safety layers a level, though they are in full at every level | Mockup | Mockup changes |
| 29 | `AdminCustomers` | "Changing a plan is a billing change, so it waits for a person's approval." In the admin registry `plan.assign` is DANGER with `confirm` | Decide | Mockup changes. `plan.assign` with `confirm` stands |
| 30 | `AdminAbuse` | "Hold it from here" stops one mailbox. The admin registry stops an organization's sending as a whole (`abuse.sending_suspend`) | Decide | Design changed. A platform admin can stop one mailbox, with `abuse.mailbox_suspend` and `abuse.mailbox_resume`. That harms a customer less than stopping all of an organization's sending ([24](24-security.md) §12, 23 §18, and §5.3 here) |
| 31 | `AdminRunners` | "Revoke its key". The admin registry can refuse work to a runner (`runner.refuse`). Revoking the key is the customer's own act, `runner.revoke` on `Accounts` | Mockup | Mockup changes |
| 32 | `AdminConnectors` | Keys are to be replaced "by 180 days". Chapter 24 §8 changes a model provider's key every 90 days and the platform's app credentials once a year | Mockup | Mockup changes |
| 33 | `PhoneApproval`, and the phone screens' links | The Approvals tab opens one request, and no list of requests is drawn for the phone. Phone screens link to screens drawn only for the desktop: the recipient list, `Draft`, `Brief`, `LeadDetail`, `Placements`, `Chats` | Decide, with 18a §14, row 33: the narrow form of each address is proposed and not drawn | Kept. On a phone, approvals are a stack, one request at a time, and every other address opens in a single column that is not drawn |
| 34 | `PhoneHandoff` | A field beside the live view, "type the code into the page". In the design the person's keys go to the live view itself after `browser.handoff_take` | Decide. If the field stays, what is typed in it must go straight to the session and be kept nowhere | Design changed. On a phone a hand-off may show a field for a code beside the live view. What is typed goes straight to the focused field of the session and is kept nowhere: not stored, not logged, not in a trace ([04](04-connections-and-browser.md) §7, 24 §10, 23 §14, and §6.3 here). Since D62 the field is for a code that only the person can read, such as one sent by SMS: the broker enters a code from an authenticator secret or from the connected mailbox where the account is set so (row 41) |
| 35 | `PhoneStatus` | "Pause all agents" is drawn as a plain button for the person shown. It is DANGER with `confirm`, for an Admin | Mockup: show the confirm, and the role when it is off | Mockup changes |
| 36 | `Operations`, `ShowTheCall`, and the "Show the call" buttons | The two are marked as Power mode screens, and the button is drawn on screens in Simple mode. 18a §3 makes "show the call" one of the four things Power mode adds, and §4.7 makes it a panel over any screen | Mockup | Design changed, and the mockup changes. The control on every button is one of the four things Power mode adds. One kind is shown in every mode: on a request or a change that an agent made, a link to the call that made it (18a §3, and §4.7 here) |
| 37 | The menus | `Instructions`, `Control` and `Diagrams` are tabs under Agents. `Data`, `Operations`, `AccessLog`, `AgentLogins` and `Notifications` are tabs under Settings. `AdminRoutes` and `AdminEvaluations` are tabs under AI. Chapter 05 §2 lists Instructions, Diagrams, Control and Data as screens of their own | Neither. The tabs are followed here, and chapter 05 §2 already says its table is the areas as first drawn | Kept |
| 38 | `EmailStop`, `EmailNeedsYou`, `EmailDigest` | No mockup drew an email, and no chapter said what an email from the platform holds. `Notifications` had "Email" as a column of switches and nothing more | Design | Design changed, and the three were drawn. Chapter 28 §8 defines the notifier and its three emails, one for each urgency, and [05](05-apps.md) §6 holds the service. They are §3.7 to §3.9 here, as notice boards: they have no address, they are not in the screen list, and they are not counted as screens. Nothing is approved, resumed or put off inside one |
| 39 | `Notifications` | The mockup was a list of eight kinds of event with a switch for each channel, under "Six things may interrupt you", with quiet hours, a digest and a list "Recent". It had no urgency, no nudge, no word on who else is told, no record of what was sent on which channel, no "Leave it until" and no day for the weekly review. Only a hand-off came through quiet hours | Design | Design changed, and the mockup changes. Every notice has one of three urgencies with fixed channels and nudges. A Stop is never held, nudges until someone acts, reaches the backup person after 4 hours and every owner after 24. The last channel of a Stop cannot be switched off. The screen shows the platform's rules and what was sent ([28-running-alone.md](28-running-alone.md) §8, 05 §6, §3.6 here). The lines are in §7, rows 27 to 30. A hand-off keeps its own nudges, at 5 and at 20 minutes, and not at 1 hour (§3.3) |
| 40 | `PhoneToday` | The headline was a count, "Nine things need you", with "Nothing leaves until you say so". The queue's third group was "Unblock an agent: work is paused on these", and the screen ended with "35 min in all, 0 of 9 done" | Design | Design changed, and the mockup changes. The screen leads with "Runs alone until *date*" and the first stop, then what went out by itself. The queue is what would move faster with the person, in the groups "Approve", "Post by hand (optional)" and "Would move faster with you", and nothing in it stops the rest. The headline is never a count of chores (28 §7, 18a §8.1, §6.1 here). `PhoneStatus` and `PhoneNotifications` follow it (§6.7, §6.8) |
| 41 | `Accounts` | "The Operator never reads codes", and every sign-in code was a hand-off to a person (D48). The mockup had no word on where a code comes from, and no date on which a sign-in is expected to lapse | Design | Design changed, and the mockup changes. An Admin sets for each account where the platform may take a sign-in code: "By you", "Authenticator", "Mailbox rule" or "Both". The broker enters the code, and no agent and no screen sees it. A code by SMS, a CAPTCHA, a device approval and a passkey stay hand-offs. A profile is kept alive, and the screen says when a sign-in is expected to lapse (**Decided**, D62, 28 §5, [04](04-connections-and-browser.md) §7, §3.2 here). The line is in §7, row 25 |
| 42 | `VenueDetail` | The organization's override was the only way to post on a by-hand place through a browser. Under it "every post still waits for Dana's approval of the exact text", and the place's text tier still held, so no text of the platform's own could go out on a place that is Brief only | Design | Design changed, and the mockup changes. One switch for a by-hand place and one account, "Let the platform post here as me", off by default. On, the route is the browser signed in as the person, the platform's own draft may go out, a standing approval of the kind `browser_post` may be given, and the pace is half the rulebook's, with at most one post a day. The confirm dialog shows the place's own rule and what the account risks. Where it is off, by-hand work is optional and nothing waits on it (**Decided**, D60, 28 §3, [13](13-engine-communities.md), §2.8 here). The line is in §7, row 24. `Rulebook` shows the state of the switch for each such place (§2.7) |
| 43 | `BrowserSession`, `Connections`, `PhoneHandoff` | "A browser session never reads a sign-in code. Not from a page, not from a phone, not from the outreach mailbox", and on `Connections` a code that a site sends to a connected mailbox "is never read: it goes to you as a hand-off". A held session that nobody took returned its task to the queue as needing a person | Design | Design changed, and the mockup changes. As row 41: the Operator still reads no code, and the broker enters one from an authenticator secret or from a mailbox rule where the account is set so. A hand-off is a Stop notice with nudges at 5 and at 20 minutes. One that nobody took in 60 minutes is closed, and the task is tried again later, at most 3 times, before it waits for a person (D62 and D61, 28 §5 and §4, §3.3 and §6.3 here) |
| 44 | `Control`, `Settings`, `Agents`, `PhoneStatus`, `PhoneApproval` | "Agents prepare, a person releases" stood for every item: `Control` said "Nothing goes out in a person's name without that person", and the phone said "Nothing leaves until you say so". No screen said until when the platform goes on alone, or what it does when nobody answers | Design | Design changed, and the mockup changes. Nothing leaves in a person's name unless a person approved that exact item, or gave a standing approval whose scope the item is inside. `Control` gains "Runs alone" and "Decided without a person", with the wait before the platform decides. `Settings` gains the backup person. `Agents` says how each wait ends. The phone shows "Runs alone until" and what went out by itself (**Decided**, D59 and D61, 28 §1, §2, §4 and §6, and §2.1, §2.5, §3.4, §6.2 and §6.7 here). The lines are in §7, rows 26, 27 and 31 |
