# 18a — Screens: the product work

What each screen of the main app is: where it sits, who may open it, what each part shows and
which operation feeds it, what each button does, and how it behaves when there is nothing,
when something fails and when the reader is not allowed. The mockups in
[`mockups/`](../../mockups/README.md) show how a screen looks, and
[17-design-language.md](17-design-language.md) says why. This chapter says how it behaves.

**Status: Proposed**, for the owner to accept. A line marked **Decided** carries the number of
the decision in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.

The mockups hold 84 screens, 76 for a desktop window and 8 for a phone, and 10 workflow
diagrams. Part 1 (§1 to §6) is the app as a whole. Part 2 (§7 to §12) is 42 of the screens, in
six mockup groups. The sibling chapter 18b covers the other 42, in six more groups (`agents`,
`setup`, `agentnative`, `admin`, `adminai`, `phone`) and follows the address scheme of §4.
Screens are called by their mockup names, such as `ApprovalDetail`. Operation names, effects, releases and lowest roles
are those of [20-operation-catalog.md](20-operation-catalog.md), which wins where a name
differs. Record states are those of [21-state-machines.md](21-state-machines.md).

# Part 1: the app as a whole

## 1. The four shells  (Proposed)

A shell is the frame around a screen. Every screen has exactly one.

| Shell | Screens | What it always shows |
|---|---|---|
| Main app | Every signed-in screen of the main app | The agent bar, only while a coding agent is linked to the tab. The side menu: the mark, the organization switcher (`org.list`), the navigation of §2, the person and their role. The top bar of §3. On a product screen, the product header and tabs (§9). Then the content |
| Admin app | The admin screens (18b) | The same structure on the night chart, with ADMIN beside the mark and its own menu. No organization switcher, no mode switch. Its agent bar has another colour and says "administering" ([01](01-operations-and-mcp.md) §5) |
| Bare page | `SignIn`, the emailed-link and invitation pages, the five onboarding steps, `OAuthApprove` | The mark only: no menu, no top bar, no command box. Onboarding adds its step ladder. `SignIn` and `OAuthApprove` never register a view, so no agent can show, mark or read them |
| Phone app | The main app at the narrow width, in the iOS and Android builds | A header with the title and Back, the content, and four tabs: Today (`PhoneToday`), Approvals (`PhoneApproval`), Inbox (`PhoneInbox`), Status (`PhoneStatus`). No agent bar and no marks (**Decided**, D36) |

Switching the organization ends every agent link in that tab and opens Today. An agent login
is bound to one organization (**Decided**, D41) and never follows the switch.

## 2. Navigation of the main app  (Proposed, from `APP_NAV`, `TABS` and chapter 08)

### 2.1 The side menu

From `APP_NAV` in `mockups/build.py`. A number in brackets is a live count of the records in
that state. The Approvals count is magenta: a person is needed.

| Group | Items, each named with the screen it opens |
|---|---|
| Work | Today (`Main`). Approvals (`Approvals`: requests in `pending`). Inbox (`Inbox`: threads in `needs_reading` or `needs_answer`). Calendar (`Calendar`). Chats (`Chats`) |
| Products | One item for each product, in its colour (`ProductOverview`). All products (`Products`) |
| Reach | Opportunities (`Opportunities`: conversations in `new`). Placements (`Placements`). Leads (`Leads`). Sequences (`Sequences`). Rulebook (`Rulebook`) |
| Measure | Numbers (`Numbers`). Insights (`Insights`: insights in `new`) |
| Agents, in Power mode only | Agents (`Agents`). Runs (`Runs`). Knowledge (`Knowledge`) |
| Setup | Connections (`Connections`). Accounts and browser (`Accounts`). Settings (`Settings`) |

The Agents group of the side menu shows in Power mode only. In Simple mode the way to it is
the "agents working" control of the top bar (§3). Rulebook sits under Reach in both modes.

A screen with no item of its own keeps its parent lit: `ApprovalDetail` under Approvals,
`Draft` and `Brief` under Today, `SequenceDetail` and `Mailboxes` under Sequences,
`LeadDetail` under Leads, `NumberLineage` under Numbers, `Revision` under Insights, `Lessons`
under Knowledge.

### 2.2 The product tabs

Four tabs come first and two come last for every product. Between them is one tab for each
engine in the playbook of the product's type ([08-playbooks.md](08-playbooks.md)), in this
fixed order. Outreach has no tab: its screens are in the Reach group, filtered by product.

| Tab | Id | Screen | Shown for |
|---|---|---|---|
| Overview | `overview` | `ProductOverview` | Every type |
| Profile and facts | `profile` | `ProductProfile` | Every type |
| Plan | `plan` | `ProductPlan` | Every type |
| Campaigns | `campaigns` | `Campaign` | Every type |
| Stores | `stores` | `ProductStores` | Store app, browser extension, desktop software or plugin |
| Open source | `oss` | `ProductOpenSource` | Open source or developer tool |
| Search | `search` | `ProductSearch` | Every type |
| AI answers | `answers` | `ProductAIAnswers` | Every type |
| Communities | `communities` | `ProductCommunities` | Every type |
| Assets | `assets` | `ProductAssets` | Every type |
| Numbers | `numbers` | `ProductNumbers` | Every type |

So a business platform or an appliance has neither Stores nor Open source, as MrFix shows. Pad
has Stores, and hopsesh has Open source. A trait can add a tab ([08](08-playbooks.md) §1): a
business platform with a public repository under an open licence gets Open source. The address
of a tab the product does not have opens Overview and says so in one line.

## 3. The top bar  (Proposed, with D18 decided)

| Control | What it does | Fed by |
|---|---|---|
| Crumbs | The organization, then the way to this screen, each part a link. A draft shows its product and campaign, whatever its address is | The screen list, the record |
| Search and command box | Opens the palette (`CommandPalette`), also on ⌘K. It finds records by words, lists screens, and lists every operation the person's role may call with its effect and release. A chosen operation shows a form made from its input schema, its cost where it has one, and the call a coding agent would make. Enter runs it: a `confirm` line first says what would happen and asks, a `person` line stores a request and opens it on `Approvals`, and a line no agent may call opens the screen where the person does it | `org.search`, `mcp.operation_list`, `mcp.operation_get` |
| Simple and Power | The person's own switch (**Decided**, D18). The choice is kept with the person, so it follows them to every device | `gui.prefs_get`, `gui.prefs_set` |
| Agents working | A dot and "3 agents working": agents with a run in `running`. "Agents idle" at zero. "Agents paused" or "Budget spent" when that is why nothing runs. It opens `Agents`, or `Control` when paused or spent | `agent.list`, `budget.get` |
| Notifications | A bell, with a dot when something is unread. It lists the last notices, each a link to its record, with "Mark all read" and a link to `Notifications` | `notification.list`, `notification.read_mark` |
| The person's menu | Name and role. Name, language and time zone. Day or night, kept with the person like the mode. The showing level for agents. Agent logins (`AgentLogins`). Sign-in sessions. Sign out | `member.profile_update`, `gui.prefs_get`, `gui.prefs_set`, `member.session_list` |

Power adds exactly four things:

1. The menu group Agents, with its items Agents, Runs and Knowledge.
2. The way to `Instructions`, `Control` and `Diagrams` from `Agents`, to `Lessons` from
   `Knowledge`, and to `Data` and `Operations` from `Settings`.
3. "Show the call" on every button: ⌥ and a click opens the call a coding agent would make
   for it (`ShowTheCall`).
4. In `Chats`, a thread with one chosen subagent.

One kind of "show the call" is not among the four, because it is shown in every mode: on a
request or a change that an agent made, a link to the call that made it. A person who is
asked to approve something can see what asked, whatever their mode
([18b-screens-control-and-admin.md](18b-screens-control-and-admin.md) §4.7).

Mode never refuses an address: "Show work" opens `RunDetail` in Simple mode too. Mode gives
no role and raises no level ([16-knowledge-and-learning.md](16-knowledge-and-learning.md)
§13.1).

## 4. The address scheme  (Proposed)

One scheme for the main app, at `superseo.codonic.dev`. The admin app has its own tree on its
own host and follows the same rules (18b).

| Rule | Detail |
|---|---|
| No organization in the address | It belongs to the session. Record ids are unique across organizations. A link to a record of another organization the person belongs to switches to it and says so. Any other record answers `not_found` |
| A collection is a plural noun. A record is the collection and its id | `/approvals`, `/approvals/:approval` |
| What belongs to one product is under `/p/:product` | `:product` is the product's key, such as `mrfix`: lower case, unique in the organization, set at registration, never changed. It is the field `products.key` ([02-data-model.md](02-data-model.md) §4, [27-data-model-full.md](27-data-model-full.md) §3) |
| What a person reaches from the queue is at the top | A draft, an approval, a placement, a lead, a sequence and a run are not nested under a product or a campaign |
| A list and its chosen record | `/inbox` is the list. `/inbox/:thread` is the list with that thread open beside it |
| View state is in the query | Filters, the window, the tab, the version. Each screen declares its parameters and their allowed values, and Part 2 names them under Path. An unknown parameter is dropped. A wrong value opens the default and says so |
| Never in the address | Mode, theme and locale. They are the person's own |

| Address | Screen |
|---|---|
| `/sign-in` | `SignIn` |
| `/products`, `/products/new` | `Products`, `Onboard1Register` |
| `/p/:product/setup/learn`, `…/profile`, `…/plan`, `…/connect` | `Onboard2Learning` to `Onboard5Connect` |
| `/today` | `Main` |
| `/approvals`, `/approvals/:approval` | `Approvals`, `ApprovalDetail` |
| `/drafts/:draft`, `/briefs/:draft` | `Draft`, `Brief` |
| `/inbox`, `/inbox/:thread` | `Inbox` |
| `/calendar` | `Calendar` |
| `/chats`, `/chats/:thread` | `Chats` |
| `/p/:product` | `ProductOverview` |
| `/p/:product/profile` | `ProductProfile` |
| `/p/:product/plan`, `/p/:product/plan/:item` | `ProductPlan` |
| `/p/:product/campaigns`, `/p/:product/campaigns/:campaign` | `Campaign` |
| `/p/:product/assets`, `/p/:product/numbers` | `ProductAssets`, `ProductNumbers` |
| `/p/:product/search`, `…/stores`, `…/oss`, `…/communities` | `ProductSearch`, `ProductStores`, `ProductOpenSource`, `ProductCommunities` |
| `/p/:product/answers` | `ProductAIAnswers` |
| `/p/:product/answers/prompts`, `…/prompts/:prompt` | `AnswerPrompt` |
| `/p/:product/answers/sources`, `…/answers/readiness` | `AnswerSources`, `AgentReadiness` |
| `/opportunities`, `/opportunities/:opportunity` | `Opportunities` |
| `/placements`, `/placements/:placement` | `Placements` |
| `/leads`, `/leads/:lead` | `Leads`, `LeadDetail` |
| `/sequences`, `/sequences/:sequence`, `/mailboxes` | `Sequences`, `SequenceDetail`, `Mailboxes` |
| `/numbers`, `/numbers/lineage` | `Numbers`, `NumberLineage` |
| `/insights`, `/insights/:insight`, `/revisions/:revision` | `Insights`, `Revision` |
| `/knowledge`, `/knowledge/:item`, `/lessons`, `/lessons/:lesson` | `Knowledge`, `Lessons` |
| `/runs`, `/runs/:run` | `Runs`, `RunDetail` (18b) |
| `/agents`, `/rulebook`, `/rulebook/:venue`, `/connections`, `/accounts`, `/sessions/:session`, `/settings/…` | 18b |

Two parameters mean the same everywhere. `window` is `28d` (the default: the last full 28
days), `prev`, `6w` for six windows, or two dates. `walk` is `queue` or `approvals`: the
screen then ends with "Next" and the count left, so a person can work a list in order.

**How an agent names a screen.** The screen list holds each screen once
([01](01-operations-and-mcp.md) §11). A screen's id is its mockup name, exactly as the
"Seen on" column of the catalog writes it. So the registry's `show` field, the mockups and the
screen list share one set of names. Its parameters are the names in its address and query.

```
superseo_gui_show { screen: "ApprovalDetail", params: { approval: "ap_7Q2M" } }
superseo_open_gui { screen: "ProductAIAnswers", params: { product: "mrfix", engine: "perplexity" } }
  → https://superseo.codonic.dev/p/mrfix/answers?engine=perplexity
```

`superseo_gui_show` moves the person's linked tab. `superseo_open_gui` only builds the link,
for when no tab is open. Both answer `forbidden` for a screen that the agent's level or the
person's role may not open.

## 5. What is true of every screen  (Proposed, with D55 decided)

| Thing | Rule |
|---|---|
| A number | A survey mark under it gives the source and the last day covered, from `metric.get`. A click opens `NumberLineage` for that value. A change follows [15-measurement.md](15-measurement.md) §11.1: a count and its difference under 30, a percentage only when both windows hold 30 or more, "9 of 38" for a rate with under 100 in its base |
| A gap | "Not connected", "Not reported" or "Not in yet", with the reason, and a link to `Connections` where a person can close it. A withheld value reads "under 5". Never 0, never an estimate |
| A sampled value | A sounding: "22% 15–30", with the count of answers and the date, from `sample.share`. Never a rank |
| Text from outside | An engine's answer, a thread, a reply, a review or a search query is set in the serif voice, in a dashed box with its origin and read time when long. It comes from the `outside` field, is drawn as plain text, and a link in it is not live until the person opens it ([24-security.md](24-security.md) §9.1) |
| A route, a text tier | A route chip with its line and name: API, Browser, By hand, Pull request. A tier tag: Brief only, Assisted draft, Draft ok. Both are read from the rulebook with the organization's override, and always carry the word |
| A control the role may not use | Shown and disabled, with the role in words beside it: "Needs a member", "Needs an admin". If a call is refused all the same, the reason, what it needs and the next step from `refusal` appear beside the control |
| A screen the role may not open | A page with the screen's name, the role needed, and the organization's admins by name (`member.list`) |
| A block hidden by observability | A striped box in its place, from `placeholder`: "Hidden at your level: Summaries. Shown from Read." The rest reads as a whole. Only the platform raises a ceiling, so it says "ask SuperSEO support" |
| Loading | The frame and headings draw at once, and each part shows grey rows of its own shape until its read answers. Running work is read from the run, never from the button that started it, so a reload shows the same state |
| A read that fails | The part keeps its last data with its time and says "Could not refresh", with Retry. Other parts are not affected |
| A write that fails | Nothing changes. The reason appears beside the control. Retry sends the same idempotency key |
| A provider that failed | The part names the provider and the time, keeps the last reading with its date, and links to `Connections` |
| A pause | A line under the top bar says what is paused and by whom. Records keep their state |
| Empty | One sentence on why, and the one thing to do next with its button |
| Unsaved edits | One signal, raised by every editor and form. Leaving asks first |
| A narrow window | Three width classes ([05-apps.md](05-apps.md) §1; the numbers are **Assumed**). 1,200 px and more: menu, content and aside. 720 to 1,199: the menu is icons, an aside moves under the main column, a wide table scrolls inside its card. Under 720: the phone shell, and a table is a list of cards. Every address opens on a phone, so a link in a notice never ends nowhere. The eight phone screens that are drawn are the phone forms of the daily loop (18b §6). Every other screen opens on a phone in a single column that is not drawn: its title, figures and lists, and a line in place of each chart or diagram |
| Keyboard | Every control is reached with Tab, in reading order. ⌘K opens the palette. J and K move in a list and Enter opens. Esc closes a dialog and removes an agent's marks. Esc twice is the agent bar's Stop. No single key gives an approval or runs a `DANGER` operation |
| Locale | **Decided** (D55): English first, with locale support from the start. Every string has a key in `packages/i18n`, and a title sentence is a template with plural forms. Dates, numbers, currencies and ranges go through the person's locale and time zone. Layout uses start and end. Text from outside, drafts and emails keep their own language. Operation names, screen ids and test ids stay in English ([05](05-apps.md) §7) |

## 6. How the page stays live  (Proposed, on 01 §8 and §11)

The page listens to the organization's event hub ([01](01-operations-and-mcp.md) §8). There is
no polling.

| Topic | Design |
|---|---|
| The stream | One for each tab. An event carries the record's id, its state before and after, and who caused it. Each part of a screen declares the events it depends on, and an event refreshes only those parts and the menu's counts |
| Work the page did not start | A run started by a supervisor or a coding agent shows as it happens, because it publishes to the same hub |
| A list being read | It does not jump. New rows wait behind a line, "3 new" |
| A record being edited | It is never overwritten. A line says who changed it and offers the new version |
| An approval that changed while open | The Approve button is replaced by what happened: withdrawn, expired, or withdrawn because approval was asked for a newer version. A newer version that was only saved does not close the request: a line names it, with who made it and whether it passed its checks, and the request can still be approved ([21](21-state-machines.md) §6). `approval.give` carries the hash the page showed, so a stale page cannot approve |
| Reconnecting | The page resumes from its last event number. If that is older than the 14 days kept, it reads every part again |

**The agent in the page.** These rules hold for every "Agent in the page" entry of Part 2:

- A `show` is answered `held` while the person is typing, has a dialog open or holds unsaved
  edits. The bar says why, and the page does not move ([01](01-operations-and-mcp.md) §11).
  The agent connects with no prompt, and Stop pauses the showing (**Decided**, D42, D43).
- The bar reads "*agent's name* is showing you" and the words Part 2 gives.
- A mark is anchored to one of the test ids Part 2 lists, or to a label. A row of a record is
  `<kind>-<id>`, such as `task-<id>`.
- Reading returns the screen's content (**Decided**, D35), with text from outside labelled as
  data. A secret field is never read.
- An agent can bring the person to an approval. Only the person's own click gives it.

# Part 2: the screens

Each screen has the same headings. Unless a section says otherwise:

- **Who**: a Viewer may open and read. A control that writes needs a Member, and is shown
  disabled to a Viewer.
- **States**: loading, a failed read, a failed write and a pause are as in §5. Only what is
  special to the screen is listed.
- In an Actions table, W is `WRITE` and D is `DANGER`, followed by the release.
- **Phone**: every address opens on a phone (§5). The line names the phone screen that is
  drawn for the same job, or says "single column, not drawn".

## 7. Getting started  (Proposed)

Seven screens: one to get in, five that take a product from its links to a running plan, and
the list of products. The five onboarding steps are bare pages with a ladder of the steps.
Each step of the ladder is a link and shows what that step produced. A step that the
product's state has not reached is shown and not yet a link ([21](21-state-machines.md) §3).

### 7.1 Sign in — `SignIn`

**Path:** `/sign-in`. Query: `next`, the address to open after. Bare page.

**For:** A person proves who they are and gets a session.

**Who:** Anyone who is not signed in. A signed-in person is sent to `next`, or to Today.

| Part | What it shows | Fed by |
|---|---|---|
| What the product is | A fixed text: the loop in six steps, and that a person approves what leaves | The translation catalog |
| Where, sessions, record | The host, how long a session lasts (30 days, or 14 days unused), and that each sign-in is written to the access log | Fixed text from [24-security.md](24-security.md) §4 |
| Status | Whether the services are normal, with the time of the check | The health route, which is not an operation (catalog §5) |
| Sign in | A Google button, and a field for a work email | |
| Link sent | The address the link went to, the time, and a count-down to "Send again" | The answer of the sign-in route |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Continue with Google | The sign-in route (catalog §5: not an operation, never an agent) | | Google's page, then `next` or Today. With an open invitation, the invitation page |
| Email me a sign-in link | The same route | | "The link is on its way". The link works once, for 15 minutes, in the browser that asked, and its page needs a click |
| Accept, on the invitation page | `member.invite_accept` | W, none. Agents never | Today, in the organization that invited |
| Signing in a coding agent? | | | A line that says the agent opens `OAuthApprove` itself |

**States:** Link sent. Link used or expired: "This link no longer works", with a new one
offered. Link opened in another browser: it signs nobody in and says so. Google refused: the
reason Google gave. Too many tries (5 an hour for an address): the time to wait. A person who
belongs to no organization and holds no invitation sees "An owner invites you". This screen
offers no way to make an organization: in the internal phase one is made with the `ops`
tool, and the screen that would offer `org.create` is not drawn.

**Agent in the page:** None. The screen is not in the screen list and registers no view, so
it cannot be shown, marked or read.

**Opens:** `OAuthApprove`, `Main`.

**Phone:** The same page is the phone app's first screen.

### 7.2 Register a product — `Onboard1Register`

**Path:** `/products/new`. Bare page, step 1 of 5. The product does not exist yet, so the
address has no key.

**For:** A person names a product and pastes the links that already exist for it.

**Who:** Member. A Viewer sees the role page of §5.

| Part | What it shows | Fed by |
|---|---|---|
| The ladder | Five steps with the time each takes | Fixed, then `product.get` |
| What exists | A field for the name and a field for one or many links. Each link added is a row: what kind of source it is, how it would be read (an official API, a plain fetch, the GitHub App), and whether it was reached | `product.links_check` while the product does not exist yet, then `source.list` |
| Product type | "Let the Learner propose it", or the six types, each with how such a product is found and what is counted. The type the links point to is marked "Likely" | Fixed text from [08-playbooks.md](08-playbooks.md) |
| What happens next | What the Learner will read and what it never does | Fixed |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Add a link, Remove | `product.links_check`, while the links are kept in the form. Once the product exists, `source.add` and `source.remove` | READ, none. Then W, none, and D, confirm | The row, with its kind, its route and "Reachable" or "Not found" |
| Choose repositories | | | `Connections`, at the GitHub App |
| Register and start learning | `product.register` | W, none | `Onboard2Learning`. The learning run has started |

**States:** No link yet: the button is disabled and says a product needs at least one link.
A link that was not found stays as a row with the reason and is not sent. The plan's limit on
products is reached: the refusal's sentence, with a link to `Settings`. Agents paused: the
product is registered, stays `registered`, and the next step says why learning has not
started.

**Agent in the page:** Screen `Onboard1Register`, no parameters. Marks: `field-name`,
`field-links`, `source-row-<n>`, `type-<type>`. The bar says "where to paste the links". An
agent that registers a product itself calls `product.register` and shows `Onboard2Learning`.

**Opens:** `Onboard2Learning`, `Connections`, `Products`.

**Phone:** Single column, not drawn.

### 7.3 The Learner reads the product — `Onboard2Learning`

**Path:** `/p/:product/setup/learn`. Bare page, step 2 of 5.

**For:** A person sees what the Learner reads, as it reads, and may leave.

**Who:** Viewer. Stop and "Read again" need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The run | The step in hand, time so far, cost so far with the amount at which it stops, and how much is read | `run.get` for the product's learning run, kept live by events |
| Stages | Open the links, repository, site and packages, docs, issues, write the profile: each done, running or to come | `run.get` |
| What it has read | A row for each source: the route it was read through, how much, how many facts, its state | `source.list` |
| What it has found | The first facts, each with where it was read | `fact.list`, filtered to proposed |
| What it will not do | It sends nothing and signs in nowhere | Fixed |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| You will be told when it is done | | | A notice is sent when the profile is proposed. The person may close the page |
| Open the trace | | | `RunDetail` |
| Stop the run | `run.stop` | D, confirm | The run ends. What was read is kept, and the page offers "Read again" |
| Read again | `product.learn` | W, none | A new run on all sources, or on one |

**States by product state:** `registered` with no run: why (agents paused, or nothing could
be read) and "Read again". `learning`: as above. `profile_proposed` and later: the page
opens `Onboard3Profile`, and the ladder shows the totals of the run. Run `failed` or
`stopped_budget`: which source failed and why, with what was read. A source that needs a
sign-in: a row that says so and links to `Accounts`. Observability at Outcomes: the stages
and the totals show, and the step in hand is a placeholder for `run_trace`.

**Agent in the page:** Screen `Onboard2Learning`, parameter `product`. It is the screen that
`product.register` and `product.learn` name in `show` for the running work. Marks: `run-progress`, `source-row-<id>`,
`fact-row-<id>`. The bar says "the Learner reading *product*".

**Opens:** `RunDetail`, `Onboard3Profile`, `Accounts`.

**Phone:** Single column, not drawn. The phone gets the notice, which opens
`Onboard3Profile` in a single column.

### 7.4 Confirm the profile — `Onboard3Profile`

**Path:** `/p/:product/setup/profile`. Bare page, step 3 of 5.

**For:** A person corrects what the Learner understood and answers what only they can know.

**Who:** Member. A Viewer reads it.

| Part | What it shows | Fed by |
|---|---|---|
| The proposed profile | The one line, what it does, and who it is for, each with the source it was written from. All can be edited | `product.profile_get`, `audience.list` |
| Things only you can confirm | The open questions, each with the evidence, the place it was read and two or three answers | `product.profile_get` |
| What it did not read | Where the profile is thin | `source.list`, `run.get` |
| Type | The proposed type, the reasons, and where the product lives | `product.get` |
| Never say | The proposed entries with reasons, and a field to add one | `fact.never_say_list` |
| Others in the same space | Alternatives, each with how it differs and how often public threads name it | `product.profile_get` |
| Facts found | Every proposed fact with where it was read, and a tick to keep it | `fact.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| An answer to a question | `product.question_answer` | W, none | The question closes. An answer that makes a fact proposes it |
| Edit the one line or the description | `product.profile_save` | W, none | A new proposed version |
| Change the type | `product.update` | W, none | The playbook named under it changes |
| Add a never-say entry | `fact.never_say_add` | W, none | The entry, marked as the person's |
| Untick a fact | `fact.reject` | W, none | The fact is struck and never reaches a draft |
| Read again | `product.learn` | W, none | `Onboard2Learning` |
| Confirm the profile | `product.profile_confirm` | D, confirm | One dialog names the counts of what it confirms: the type, the audiences, and the facts and never-say entries that were kept. Then `Onboard4Plan`. The Planner has started |

**States:** Open questions do not block confirming. Each open one names what waits on it.
After 5 days with no confirmation the supervisor goes on and marks what rests on an open
question. Nothing is confirmed by that: the facts stay `proposed` ([21](21-state-machines.md)
§2). A newer version arrived while the page was open: confirming is refused with
`state`, and the page offers the new version. Product already `planned`: the same parts, as
a proposed new version beside the confirmed one. No source could be read: only the type and
"Read again".

**Agent in the page:** Screen `Onboard3Profile`, parameter `product`. Marks: `question-<id>`,
`fact-row-<id>`, `never-say-<id>`, `type`. The bar says "the profile of *product*, with what
needs your word". No platform agent holds `product.profile_confirm` or `fact.confirm`. A
coding agent may call either with `confirm: true` after telling the person.

**Opens:** `RunDetail`, `ProductProfile`, `Onboard2Learning`, `Onboard4Plan`.

**Phone:** Single column, not drawn. A question that waits is also a task, and can be answered from
`PhoneToday`.

### 7.5 The first plan — `Onboard4Plan`

**Path:** `/p/:product/setup/plan`. Bare page, step 4 of 5.

**For:** A person reads the first plan, item by item, and accepts or disputes each.

**Who:** Member. A Viewer reads it.

| Part | What it shows | Fed by |
|---|---|---|
| What the plan asks of you | Minutes a week, split by kind of work, the one-time work, and the agents' cost a day against the budget | `plan.get`, `budget.get` |
| Dates the plan is built around | The dated gates and readings | `plan.get` |
| Items, grouped by surface | For each: the reason with its evidence class, the route, the text tier, the gate, the lead time, what it asks of the person | `plan.get` |
| Left out, and why | Tactics the Planner considered and did not propose, each with the reason | `plan.get` |
| Totals | How many are accepted, disputed and still open | `plan.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Accept | `plan.item_accept` | W, none | The row says "Accepted". The first acceptance moves the product to `planned` |
| Dispute | `plan.item_dispute`, with a reason | W, none | The row says "Disputed" and links to the chat thread on it |
| Accept all that are open | `plan.item_accept` for each | W, none | The count |
| An evidence chip | | | `Knowledge`, at the tactic |
| Change the minutes I can give | `product.update` | W, none | A line offers `plan.replan` |
| Add anyway, on a left-out tactic | `plan.item_propose` | W, none | A proposed item, marked as the person's |
| Continue | | | `Onboard5Connect` |

**States:** Product `planning`: the Planner's run with its stage, and "You will be told".
`plan_proposed`: as above. `planned`: the same list with each item's state, and a link to
`ProductPlan`. An item that rests on an unanswered question says which. A disputed item never
becomes a task. Planner run failed: the reason and "Plan again" (`plan.replan`).

**Agent in the page:** Screen `Onboard4Plan`, parameter `product`. Marks: `plan-item-<id>`,
`effort`, `left-out-<id>`. The bar says "the first plan for *product*". An agent with Operate
may accept or dispute items for the person. It then shows the item it changed.

**Opens:** `Knowledge`, `Chats`, `ProductPlan`, `Onboard5Connect`.

**Phone:** Single column, not drawn.

### 7.6 Connect what the plan needs — `Onboard5Connect`

**Path:** `/p/:product/setup/connect`. Bare page, step 5 of 5.

**For:** A person connects the accounts the accepted items need, and starts the plan.

**Who:** Admin, because connecting is an admin's act. A Member sees every card with its
state and "Needs an admin", and may start the plan with what is connected.

| Part | What it shows | Fed by |
|---|---|---|
| What the plan needs | A card for each connection the accepted items need: its state, what it is for, exactly what it asks (read, write, send), and which items wait on it. One that nothing needs is marked optional | `connection.catalog`, `connection.list`, `plan.get` |
| A runner | The one-time code, the command to run on the machine, and its state | `runner.list` |
| Ready to start | How many items can start today, and what each waiting item waits for | `plan.get`, `task.gate_check` |
| What happens after you start | The first runs, the first collection, the first approval, with dates | `queue.calendar` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Connect, Grant, Continue on your server | `connection.connect` | W, none, Admin. Agents never (**Decided**, D34) | The provider's consent page, then the card as `connecting` and `healthy` |
| Make a code, for a runner | `runner.enroll_start` | W, none, Admin. Agents never. Needs a fresh sign-in | The code with its count-down. The card turns to "enrolled" when the runner calls |
| Manage | | | `Connections` |
| Connect anyway, on an optional card | `connection.connect` | As above | As above |
| Start the plan | No operation of its own: the accepted items already run | | `ProductOverview`. The supervisor makes the first tasks |

**States:** A connection `degraded` or `lost`: the reason and "Reconnect"
(`connection.reconnect`, agents never). A secret field is write-only and shows only that a
value is stored. Nothing connected: the plan can still start, and the card says which items
wait. The provider refused consent: what it said, on the card.

**Agent in the page:** Screen `Onboard5Connect`, parameter `product`. Marks:
`connection-<provider>`, `runner`, `ready`. The bar says "what to connect for *product*". An
agent may bring the person here and outline a card. It can never connect, and never reads a
secret field or the one-time code.

**Opens:** `Connections`, `Accounts`, `ProductOverview`.

**Phone:** Single column, not drawn.

### 7.7 Products — `Products`

**Path:** `/products`. Query: `show=archived`. Main app, under Products.

**For:** A person sees every product at once, with the one number that matters for its type.

**Who:** Viewer. Register needs a Member. Archive, restore and delete need an Admin.

| Part | What it shows | Fed by |
|---|---|---|
| A card for each product | Name, type, one line, and its state | `product.list` |
| The main number | The one number of the type for the last 28 days, with the steps that lead to it, its source and date | `product.get`, `metric.query` |
| Three more figures | Such as the share in AI answers as a sounding, and search clicks | `metric.query`, `sample.share` |
| Plan | The week of the plan, campaigns running, items done, running and gated | `plan.get`, `campaign.list` |
| This week | The count of tasks, how many need the person, and the first three with their route | `queue.get` |
| The supervisor | What it is doing now, with the time | `agent.list` |
| Register another product | What registering takes | Fixed |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| The card, Open | | | `ProductOverview` |
| Plan, Numbers, Ask | `chat.thread_open` for Ask | W, none | `ProductPlan`, `ProductNumbers`, `Chats` |
| A task row | | | The task's own screen: `ApprovalDetail`, `Brief`, `BrowserSession` |
| Register a product | | | `Onboard1Register` |
| Archive, in the card's menu | `product.archive` | D, confirm, Admin | The card moves under "Archived" |
| Restore | `product.restore` | W, none, Admin | The card returns, paused |
| Delete, on an archived card | `product.delete` | D, confirm, Admin | The card goes. Placements and the do-not-contact list stay |

**States:** No product: one sentence and "Register a product". A product still in
onboarding: its card shows the step it is at and opens that step. `archived`: listed only
with `show=archived`. Archive refused while a sequence runs or a browser session is live:
the refusal names it. A number with a source not connected reads "Not connected". A paused
product says so on its card.

**Agent in the page:** Screen `Products`. Marks: `product-<key>`, `product-<key>-number`,
`product-<key>-tasks`. The bar says "your products".

**Opens:** `ProductOverview`, `ProductPlan`, `ProductNumbers`, `Chats`, `Numbers`,
`Onboard1Register`, and a task's screen.

**Phone:** `PhoneStatus` shows the same cards in a short form.

## 8. The daily loop  (Proposed)

Eight screens a person uses every day: the queue, the approvals, the two editors, the inbox,
the calendar and the chats.

### 8.1 Today — `Main`

**Path:** `/today`. Query: `group` (`approve`, `by_hand`, `unblock`), `product`.

**For:** A person sees what needs them today, in order, with the minutes each thing takes.

**Who:** Viewer reads. Acting on a task needs a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Title | How many things need the person and about how long | `queue.get` |
| Four figures | One figure for each surface in use, each with its change, source and date. The share in AI answers is a sounding | `metric.query`, `sample.share` |
| Your queue | Three groups. Approve: what goes out in the person's name. Post by hand: places that want a person, with the thread as outside text, the points to make and the pacing left. Unblock an agent: hand-offs and questions. Each row has its route, text tier and minutes | `queue.get`, `browser.handoff_list` |
| Agents at work | Each running agent with what it does and for how long | `agent.list` |
| This week | The next dated things | `queue.calendar` |
| Went out yesterday | Each placement with its route and whether it was seen live | `placement.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Start the queue | | | The first task's screen with `walk=queue` |
| Review | | | `ApprovalDetail`, or `Draft` |
| Open the thread | | | The outside page in a new tab. The app posts nothing |
| Write it here first | | | `Draft` |
| I posted it | `placement.record`, with the address | W, none | The row leaves. The placement is `recorded` and a live check follows |
| Skip | `task.skip`, with a reason | W, none | The row leaves. The supervisor reads the reason |
| Remind me | `task.snooze` | W, none | The row returns at the time chosen |
| Read the brief | | | `Brief` |
| Take over | | | `BrowserSession`, where the person takes the keyboard |
| Answer | `product.question_answer`, or a reply in `Chats` | W, none | The drafts that waited start again |
| Prepare again | `queue.refresh` | W, none | The queue as the supervisors rebuild it |

**States:** Nothing needs the person: one sentence, and what the agents are doing. A task
that is `held` names its gate and is not counted in the minutes. A task past its window is
`not_posted` and says so. A venue with no pacing left shows the limit, and its task moves to
the day it frees. A new organization: "Register a product".

**Agent in the page:** Screen `Main`. Marks: `task-<id>`, `queue-<group>`,
`figure-<metric>`. The bar says "today's queue".

**Opens:** `Calendar`, `ApprovalDetail`, `Draft`, `Brief`, `BrowserSession`, `Chats`,
`Agents`, `Placements`.

**Phone:** `PhoneToday`.

### 8.2 Approvals — `Approvals`

**Path:** `/approvals`. Query: `state` (`pending` by default, `approved`, `sent_back`,
`expired`), `product`.

**For:** A person sees every request that waits for a yes, with the exact thing each would
send.

**Who:** Viewer reads. Approve and Send back need a Member whom the organization's approver
rule allows (**Decided**, D45). A person the rule leaves out sees both disabled, with the
rule in words.

| Part | What it shows | Fed by |
|---|---|---|
| State tabs | Waiting, Approved, Sent back, Expired, each with a count for the window | `approval.list` |
| A card for each request | Title, product, campaign, route, text tier, when it expires. The payload itself, or its first part with the counts of the rest. Who asked, when, the account it leaves from, when it goes, the caps, the fingerprint, the checks | `approval.list`, `approval.get` |
| Who may approve | The rule in force | `settings.get` |
| If you approve all | What would go out on which day | `queue.calendar` |
| What a yes is bound to | The text, the list, the account, the caps and the dates | Fixed |
| What the agent got back | The answer a coding agent received when it asked | `approval.get` |
| The last decisions | Who decided what and when, and what came of it | `approval.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Approve | `approval.give`, with the hash shown | D, confirm. Agents never | The card says "Approved", then "Sent" with a link to the placement or the sequence |
| Send back | `approval.send_back`, with a note | W, none. Agents never | The card moves to Sent back. The one who asked gets the note |
| Withdraw | `approval.cancel` | W, none | The card leaves. The draft is `ready` again |
| Review in order | | | `ApprovalDetail` with `walk=approvals` |
| Open all of it | | | `ApprovalDetail`, or `Draft` for a single text |
| Change, on the rule | `settings.approver_rule_set` | D, confirm, Admin | The new rule, on `Settings` |
| Approve from your phone | | | `Notifications` |

**States:** By request state: `pending`, with a reminder mark after 2 and 5 days.
`approved`: waits for its time, with "use by". `used`: sent. `sent_back`, `expired`,
`cancelled`. `void`: at sending, the payload built again did not match the yes. Nothing was
sent, and the card says so.
Nothing waiting: one sentence, and the last decisions. A card is never a summary: a payload
too long for the card says how much more there is.

**Agent in the page:** Screen `Approvals`. Marks: `approval-<id>`, `approver-rule`. The bar
says "what waits for your yes". An agent cannot press Approve or Send back.

**Opens:** `ApprovalDetail`, `Draft`, `ProductStores`, `Campaign`, `Calendar`, `Settings`,
`Notifications`, `AccessLog`, `Inbox`.

**Phone:** `PhoneApproval`.

### 8.3 One request — `ApprovalDetail`

**Path:** `/approvals/:approval`. Query: `walk`.

**For:** A person reads exactly what would go out, and approves it or sends it back.

**Who:** As `Approvals`.

| Part | What it shows | Fed by |
|---|---|---|
| Header | Where this request is in the list, when it was asked, when it expires, its state | `approval.get` |
| What the yes is bound to | The fingerprint and what it covers | `approval.get` |
| The payload | A sequence: every step as the first recipient gets it, the waits, what stops it, every recipient with the public fact used for them, and the emails a day. A post or a reply: the whole text as it will appear. A listing: before and after | `approval.get`, `outreach.sequence_preview` |
| Who asked | The agent or person, the run, the campaign | `approval.get`, `run.get` |
| Caps, dates, account | Pacing and the health of the account or mailbox it leaves from | `approval.get`, `outreach.mailbox_get`, `account.get` |
| The eight checks | Each with its result. An overridden flag is shown above the buttons, with who overrode it and why ([23](23-guardrail-catalog.md) §11) | `draft.get` |
| After you approve | What happens and when | `approval.get` |
| Since it was asked | Anything that changed. A newer version of the draft is named here, with who made it and whether it passed its checks. The request stays bound to its own version and fingerprint | `event.list`, `draft.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Approve | `approval.give`, with the hash shown | D, confirm. Agents never | A dialog that names the person and the fingerprint. Then "Approved", and in a walk the next request |
| Send back with a note | `approval.send_back` | W, none. Agents never | "Sent back". The note goes to the one who asked |
| Withdraw | `approval.cancel` | W, none | `Approvals` |
| Show work | | | `RunDetail` |

**States:** `pending`: as above. `approved`, `used`, `sent_back`, `expired`, `cancelled`:
the buttons give way to what happened, by whom and when. `void`: nothing was sent, and the
page says what differed. Approve is refused with `state` when the hash no longer
matches, with `expired` after the last day, and with `role` when the rule leaves the person
out. The account or mailbox is paused or needs reconnecting: approving is allowed, and the
page says the send waits.

**Agent in the page:** Screen `ApprovalDetail`, parameter `approval`. It is the screen that
every `person` line names in `show` for its result. Marks: `payload`, `fingerprint`, `recipient-<id>`, `check-<n>`,
`changes`. The bar says "the request that waits for your yes". A mark never presses a
button. While the dialog is open, a `show` is `held`.

**Opens:** `Approvals`, `Draft`, `RunDetail`, `Campaign`, `Leads`, `Mailboxes`, `Inbox`.

**Phone:** `PhoneApproval`.

### 8.4 A draft — `Draft`

**Path:** `/drafts/:draft`. Query: `version`, `compare`, `walk`.

**For:** A person reads, edits and checks one text, and asks for its approval.

**Who:** Viewer reads. Editing, checking and asking need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| State line | Which version waits where, under which fingerprint | `draft.get`, `approval.list` |
| The text | An editor, with a tab for each version and its author: an agent or a person. A flagged phrase is marked, with the ways to fix it | `draft.get` |
| Compare | What changed between two versions | `draft.get` |
| Versions | Author, time, the note behind each, and the agents' cost | `draft.get`, `run.get` |
| As it will look | A preview in the venue's form, with the length against its limit | `draft.get`, `venue.get` |
| The eight checks | In order, each with its result and the version it ran on | `draft.get` |
| The venue | Route, text tier, rules, pacing left, the account | `venue.get`, `account.get` |
| The link it carries | The tagged link and where its clicks will show | `link.get` |
| When you request approval | What would be bound and when it would go | `draft.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Save, Remove the phrase, Use this instead, Restore | `draft.save` | W, none | A new version by the person. The checks run on it |
| Add the fact | `fact.propose`, then `fact.confirm` | W, none, then D, confirm | The fact is on the sheet and the checks run again |
| Run again | `draft.recheck` | W, none | Each check's new result |
| Override, on a flag that allows it | `draft.check_override`, with a reason | D, confirm | The flag is `overridden`. The reason shows on the request |
| Request approval | `approval.request` | D, person | The draft is `waiting_approval`, with a link to its request. An open request for an older version is withdrawn |
| Discard | `draft.discard` | W, none | Back to the queue. An open request is withdrawn |
| Discuss this | `chat.thread_open`, anchored to the draft | W, none | `Chats` |

**States:** By draft state. `drafting`: an agent is writing, the text is read-only and the
run shows. `flagged`: a check failed, and Request approval is disabled and names the check.
`ready`: asking is refused until the Reviewer has run on this version. `waiting_approval`:
saving a new version does not cancel the open request. The state line says which version
waits, and that the newer one needs its own request. Asking for it withdraws the older
request, and approving sends exactly the approved version ([21](21-state-machines.md) §6).
`sent_back`: the note is at the top. `approved`, `sent`: read-only, with a link to the
placement. `stale`: a fact or a rule changed, so the checks must run again. `discarded`. A
check that is `not_run` says why. A fact-sheet flag and a never-say flag cannot be
overridden. On a venue of tier Brief only this address opens `Brief`.

**Agent in the page:** Screen `Draft`, parameters `draft`, `version`. It is the screen that
`draft.save` names in `show` for its result. Marks: `text`, `flag-<id>`, `check-<n>`, `version-<n>`, `preview`. The bar
says "the draft for *venue*". An unsaved edit holds every `show`, which is the usual case
here.

**Opens:** `RunDetail`, `Chats`, `ApprovalDetail`, `VenueDetail`, `ProductProfile`,
`ProductNumbers`, `Placements`.

**Phone:** Single column, not drawn. The text is read on `PhoneApproval`.

### 8.5 A brief — `Brief`

**Path:** `/briefs/:draft`. Query: `walk`.

**For:** A person gets what they need to write and post a text themselves, where the place
wants no drafted text.

**Who:** Viewer reads. The actions need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Gates before you post | Each gate, met or not, with its evidence | `task.get` |
| The structure that works there | How such a post is built, with the source | `draft.get`, `knowledge.get` |
| Your words | An empty field for the person's own text. No agent fills it | The page |
| Post it yourself | The steps, and the place to post | `task.get` |
| What happens after | What the agents do once it is live | `task.get` |
| Facts you may use | Facts from the sheet, each dated where it is a count | `fact.list` |
| When to post | The best window, and that it is held in the calendar | `venue.get`, `queue.calendar` |
| What not to do | The place's rules that matter | `venue.get` |
| Why there is no draft | The rule behind the tier | `venue.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Check my text | `draft.check` | READ | The problems code can find, beside the text. Nothing is saved |
| Check the gates again | `task.gate_check` | W, none | Each gate's new state |
| Open the submit page | | | The outside page in a new tab |
| I posted it | `placement.record`, with the address | W, none | `Placements`, at the new record. The task is `done` |
| Skip | `task.skip`, with a reason | W, none | Back to the queue |
| Discuss this | `chat.thread_open` | W, none | `Chats` |

**States:** A gate not met: the task is `held`, the page says what holds it, and posting is
still the person's own act. The window passed: `not_posted`, with the next window. The
person's text is an unsaved edit: leaving asks first. Already posted: the page shows the
placement.

**Agent in the page:** Screen `Brief`, parameter `draft`. Marks: `gate-<n>`, `fact-<id>`,
`window`, `rules`. The bar says "the brief for *venue*". No intent types into "Your words".

**Opens:** `Chats`, `ProductProfile`, `Calendar`, `VenueDetail`, `RunDetail`, `Placements`.

**Phone:** `PhonePostByHand`.

### 8.6 Inbox — `Inbox`

**Path:** `/inbox`, `/inbox/:thread`. Query: `kind`, `state`, `product`.

**For:** A person reads the replies that need them and releases the answers.

**Who:** Viewer reads. Answering needs a Member, and the release follows the approver rule.

| Part | What it shows | Fed by |
|---|---|---|
| Mailboxes | Each mailbox and when it was last read | `outreach.mailbox_list` |
| Kinds | A filter for each kind of reply, with counts | `thread.list` |
| Threads | Grouped by state: needs your reading, needs an answer, answer waiting | `thread.list` |
| Handled without you | Unsubscribes, bounces and out-of-office replies, with what was done | `thread.list`, `suppression.list` |
| The open thread | Each message as text from outside. Our own earlier steps, folded. The lead | `thread.get`, `lead.get` |
| The kind | What the Sorter read it as, and how sure | `thread.get` |
| The drafted answer | The text, its checks, and its cost | `thread.get`, `draft.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| A kind button | `thread.kind_set` | W, none | The kind changes. The sequence stops or goes on as the kind says |
| Edit | `thread.reply_draft` | W, none | A new version, checked |
| Approve and send | `thread.reply_send`, then the person's own `approval.give` | D, person, then D, confirm. Agents never give it | One dialog with the text and the fingerprint. The thread is `answer_waiting`, then `handled` |
| Not interested | `thread.kind_set`, then `thread.close` | W, none | The thread leaves. The lead is closed |
| Lead | | | `LeadDetail` |

**States:** By thread state. `needs_reading`: the Sorter was under 0.7 sure, so there is no
drafted answer until a person names the kind. `needs_answer`. `answer_waiting`: only the
approval is left. `handled`, `closed`. A mailbox that needs reconnecting or paused itself: a
line at the top, and sends wait. No mailbox connected: one sentence and a link to
`Connections`.

**Agent in the page:** Screen `Inbox`, parameter `thread`. Marks: `thread-<id>`,
`message-<id>`, `reply`. The bar says "a reply that needs you". Reading returns each message
labelled as data.

**Opens:** `Mailboxes`, `Leads`, `LeadDetail`, `RunDetail`.

**Phone:** `PhoneInbox` and `PhoneReply`.

### 8.7 Calendar — `Calendar`

**Path:** `/calendar`. Query: `view` (`month`, `week`, `list`), `from`, `product`.

**For:** A person sees what goes out when, what each date depends on, and where there is
room.

**Who:** Viewer reads. Moving a task needs a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The grid | Each day's tasks, releases, readings and gates, with the product's colour and name | `queue.calendar` |
| What the planner moved | Each date it changed, and why | `queue.calendar` |
| The rest of this week | The week by the hour | `queue.calendar` |
| The 28-day readings | When each product's next reading is due | `queue.calendar` |
| Gates not yet met | Each gate, what it holds, and what would meet it | `queue.calendar`, `task.list` |
| Dated changes | Outside changes with a date, such as a store's new rule | `queue.calendar` |
| Room left this week | Pacing left for each account and place | `account.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Move, on a task | `task.update`, with the new date | W, none | The task on its new day. A refusal names the limit or the gate |
| An item | | | Its own screen |
| Month, Week, List, Today | | | The other view |

**States:** An empty week says so and links to `ProductPlan`. A held task shows its gate. A
past task that did not go out is `not_posted`. Moving never depends on dragging: the menu
does the same.

**Agent in the page:** Screen `Calendar`. Marks: `day-<date>`, `task-<id>`, `gate-<id>`. The
bar says "the week".

**Opens:** `Main`, `Approvals`, `ApprovalDetail`, `Draft`, `Brief`, `ProductAIAnswers`,
`ProductProfile`, `ProductPlan`.

**Phone:** Single column, not drawn. `PhoneToday` lists the day.

### 8.8 Chats — `Chats`

**Path:** `/chats`, `/chats/:thread`. Query: `agent`, `q`.

**For:** A person talks with the orchestrator or a product's supervisor, and sees what it
did.

**Who:** Viewer reads shared threads. Writing needs a Member. A private thread is seen by
its owner only (**Decided**, D48).

| Part | What it shows | Fed by |
|---|---|---|
| Threads | The person's threads and the shared ones, each with the record it is anchored to | `chat.thread_list` |
| Start a thread with | The orchestrator and each supervisor. In Power mode, a subagent | `agent.list` |
| What agents asked you | Open questions | `task.list` |
| The thread | The messages. Under an agent's message: what it did, in how long, at what cost, and the records it changed | `chat.thread_get` |
| What this thread has loaded | The fact sheet, the never-say list, the runs it read | `chat.thread_get` |
| Notes | What the agent keeps in working memory from here | `agent.note_list` |
| What it may do from a chat | The autonomy in force | `settings.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| New thread | `chat.thread_open` | W, none | An empty thread |
| Send, or a suggested answer | `chat.send` | W, none | The reply as it is written, then what it did |
| Stop | `run.stop` | D, confirm | The reply ends where it is |
| Confirm, on a fact the agent proposed | `fact.confirm` | D, confirm | The fact is on the sheet. Drafts that waited start again |
| Edit or Remove, on a note | `agent.note_save`, `agent.note_remove` | W, none | The note changes |
| Share, Make private | `chat.thread_share`, `chat.thread_unshare` | W, none | The thread's mark changes |
| Archive, Delete | `chat.thread_archive`, `chat.thread_delete` | W, none. Delete is D, confirm | The thread leaves the list |

**States:** No thread: the agents to start one with. A reply is running: it streams, and
the composer offers Stop. Agents paused or the budget spent: the composer is disabled and
says why. A run that failed says so in the thread, with "Try again". A long thread is
summarised and says so. At Outcomes, "what it did" is a placeholder for `run_trace`.

**Agent in the page:** Screen `Chats`, parameter `thread`. Marks: `message-<id>`,
`note-<id>`, `loaded`. The bar says "a thread with *agent*". Typing in the composer holds
every `show`.

**Opens:** `RunDetail`, `Draft`, `ProductProfile`, `ProductPlan`.

**Phone:** Single column, not drawn.

## 9. One product  (Proposed)

Six screens under `/p/:product`. Each has the product header above its tabs. The header
shows the product's mark in its colour, its name, its type, its one line and its state from
`product.get`: "Learning", "Plan proposed", "Plan running", "Paused" or "Archived". It has
two controls. "Ask the supervisor" calls `chat.thread_open` and opens `Chats`. "New
campaign" calls `campaign.save` and opens the new campaign, as proposed, on `Campaign`.

A product that is still in onboarding opens its onboarding step instead of these screens. An
archived product opens read-only, with "Restore" for an admin.

### 9.1 Overview — `ProductOverview`

**Path:** `/p/:product`. Query: `window`.

**For:** A person sees where the product is found, what changed, and what happens this week.

**Who:** Viewer reads. Pause needs an Admin.

| Part | What it shows | Fed by |
|---|---|---|
| Where it is found | The exposure rose: one petal for each surface of the product's type, with this window's reading. A surface with no data is an empty petal with the reason | `product.get` |
| The funnel of the type | The steps from being seen to the type's main outcome. A step with no source is a gap | `metric.query` |
| Pipeline | Leads by stage, where the type has leads | `lead.list` |
| What changed in this window | The largest changes against the window before, each with its surface and how sure it is | `insight.list`, `metric.query` |
| Campaigns | Each campaign with its state and its next dated step | `campaign.list` |
| This week's tasks | Task, day, route, and how many need the person | `task.list` |
| The plan | Items by state, and the next gate | `plan.get` |
| The supervisor | What it does now, its runs and cost in the window | `agent.get`, `budget.get` |
| Open questions | What the Learner or the supervisor still asks | `product.profile_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| A window button | | | The same screen for that window |
| A petal, or Open on a change | | | The surface's tab |
| Where each figure comes from | | | `NumberLineage` |
| Answer | `product.question_answer` | W, none | The question closes |
| Pause, Resume | `product.pause`, `product.resume` | D, confirm, Admin | The header says "Paused". Runs and outbound work of this product stop |

**States:** No full window yet: the figures read "First reading on *date*", and the tasks
and the plan show. A source not connected: its petal and its funnel step say so and link to
`Connections`. Under 30 in a window: a count and its difference, with no percentage. Paused:
the line of §5.

**Agent in the page:** Screen `ProductOverview`, parameters `product`, `window`. Marks:
`rose`, `petal-<surface>`, `funnel-<step>`, `change-<id>`, `task-<id>`. The bar says "where
*product* stands".

**Opens:** Every tab of the product, `NumberLineage`, `Numbers`, `Insights`, `Leads`,
`SequenceDetail`, `Calendar`, `Main`, `Runs`, `Chats`, `Control`.

**Phone:** `PhoneStatus`.

### 9.2 Profile and facts — `ProductProfile`

**Path:** `/p/:product/profile`. Query: `facts` (`all`, `confirmed`, `proposed`, `changed`),
`version`.

**For:** A person keeps what agents may say about the product: the profile, the fact sheet,
the never-say list and the audiences.

**Who:** Viewer reads. Changes need a Member. Removing a never-say entry needs an Admin.

| Part | What it shows | Fed by |
|---|---|---|
| The profile | The one line, what it does, the type, with who proposed and who confirmed each | `product.profile_get` |
| Two lists that cannot be switched off | How many drafts each list stopped in the window | `fact.list`, `fact.never_say_list`, `draft.list` |
| Fact sheet | Each fact with its state, its source, who confirmed it and when. A fact whose source changed is marked | `fact.list` |
| Never say | The organization's entries and the product's, each with its reason | `fact.never_say_list` |
| Names and trademarks | How names are written, and which other products may be named | `fact.names_get` |
| Audiences | Each audience with its traits, its signals and the campaigns that use it | `audience.list`, `campaign.list` |
| Sources | Each link, how and when it was last read | `source.list` |
| Open questions | What the Learner still asks | `product.profile_get` |
| Notes saved from chats | What agents keep from talks, with the thread and who reads it | `agent.note_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Edit the profile | `product.profile_save`, then `product.profile_confirm` | W, none, then D, confirm | A new version. The dialog names the counts, and the person confirms it |
| Add a fact, Change the wording | `fact.propose` | W, none | A proposed fact |
| Confirm as written | `fact.confirm` | D, confirm | The fact is `confirmed`. Waiting drafts are checked again |
| Reject, Retire | `fact.reject`, `fact.retire` | W, none. Retire is D, confirm | The fact leaves the sheet. Drafts that state it are checked again |
| Add a phrase | `fact.never_say_add` | W, none | The entry. Waiting drafts are checked again |
| Remove a phrase | `fact.never_say_remove`, with a typed reason | D, confirm, Admin | The entry leaves, and the audit log has the reason |
| An audience: save, confirm, remove | `audience.save`, `audience.confirm`, `audience.remove` | W, none. Remove is D, confirm | The audience's new state |
| Add or remove a source | `source.add`, `source.remove` | W, none. Remove is D, confirm | What was learned from a removed source is marked |
| Read the sources again | `product.learn` | W, none | The run, on `Onboard2Learning` |
| Answer a question | `product.question_answer` | W, none | The question closes |
| A note: add, edit, remove | `agent.note_save`, `agent.note_remove` | W, none | The note changes |
| Edit, on names and trademarks | `fact.names_set` | D, confirm | The names as they are now written, and the other products a draft may name. Waiting drafts are checked again |

**States:** Fact states: `proposed`, `confirmed`, `rejected`, `retired`. A profile version
that waits for confirmation is shown beside the confirmed one. Removing an audience is
refused while a campaign uses it. A source that could not be read says why. No platform
agent can confirm a fact, confirm a profile or change the names, and the page says so
beside each button.

**Agent in the page:** Screen `ProductProfile`, parameters `product`, `facts`. Marks:
`fact-<id>`, `never-say-<id>`, `audience-<id>`, `source-<id>`, `question-<id>`. The bar says
"the facts of *product*".

**Opens:** `Chats`, `Campaign`, `ProductPlan`, `Runs`, `AccessLog`, `Onboard2Learning`.

**Phone:** Single column, not drawn.

### 9.3 Plan — `ProductPlan`

**Path:** `/p/:product/plan`, `/p/:product/plan/:item`. Query: `state`, `group` (`surface`,
`state`, `gate`), `version`.

**For:** A person reads the plan, with the reason for each item, and decides on what is
proposed.

**Who:** Viewer reads. Decisions need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Gates and lead times | The next eight weeks as a timeline: when each gate opens and what each item waits for | `plan.get` |
| Items | Grouped by surface, state or gate. Each with its route, text tier, gate, state and what it asks of the person | `plan.get` |
| Decision record | For the open item: what was considered, the evidence with its class and date, the expected effect, the risk, how sure the Planner is, and the facts it needs | `plan.item_get` |
| In dispute | The disputed items with the person's reason and the thread | `plan.get` |
| What the plan rests on | The knowledge items behind the plan, with their dates | `plan.get`, `knowledge.get` |
| Versions | Earlier versions with what changed | `plan.version_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Accept | `plan.item_accept` | W, none | "Accepted". The supervisor may make its tasks |
| Dispute | `plan.item_dispute`, with a reason | W, none | "Disputed", and the thread in `Chats`. Its open tasks are held |
| Revise | `plan.item_revise` | W, none | The item is `proposed` again |
| Withdraw | `plan.item_withdraw`, with a reason | W, none | The item moves under earlier items. Its open tasks are cancelled |
| Mark done | `plan.item_close` | W, none | "Done", with what its proof showed |
| Propose an item | `plan.item_propose` | W, none | A proposed item, marked as the person's |
| Plan again | `plan.replan` | W, none | The Planner's run, then new proposals |

**States:** By item state: `proposed`, `accepted`, `running`, `done`, `disputed`,
`withdrawn`. An item still `proposed` at the next reading is proposed again or withdrawn,
and the page says which. Closing is refused while a task is open. A proposal is refused when
it rests on a knowledge item the organization vetoed. No plan yet: the Planner's run, or why
it has not started.

**Agent in the page:** Screen `ProductPlan`, parameters `product`, `item`. Marks:
`plan-item-<id>`, `gate-<id>`, `record`, `evidence-<n>`. The bar says "the plan for
*product*".

**Opens:** `Diagrams`, `Chats`, `RunDetail`, `ProductProfile`, `Knowledge`.

**Phone:** Single column, not drawn.

### 9.4 A campaign — `Campaign`

**Path:** `/p/:product/campaigns`, `/p/:product/campaigns/:campaign`. Query: `tasks` (`open`,
`done`, `all`). The first address opens the product's newest active campaign, with the
others in a switcher. A campaign that is one email sequence opens `SequenceDetail`.

**For:** A person sees one campaign whole: its audience, its places, its tasks and what it
brought.

**Who:** Viewer reads. Changes need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The switcher | The product's campaigns with their state | `campaign.list` |
| Venues | Each place with the account used, its route, text tier, pacing rule and the count of placements | `campaign.get`, `venue.get`, `account.list` |
| Tasks | Each task with its state, day and route | `task.list` |
| The audience | Who it is for | `audience.get` |
| Revisions proposed | Each with its expected effect and its evidence | `revision.list` |
| Who works on it | The agents and their last runs | `run.list` |
| The next four weeks | Dated steps | `queue.calendar` |
| What went out, and what it brought | Each placement with its clicks and conversations, with source and date | `placement.list`, `link.stats` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Confirm, on a proposed campaign | `campaign.confirm` | W, none | `active`. Its tasks can be made |
| Pause, Resume | `campaign.pause`, `campaign.resume` | W, none | Its tasks and sequences wait, or go on |
| Finish | `campaign.finish` | W, none | `finished`. Its results stay |
| Discard | `campaign.discard` | D, confirm | Its open tasks are cancelled |
| Edit | `campaign.save` | W, none | The change, as proposed |
| Accept or Reject, on a revision | `revision.accept`, `revision.reject` | W, none | The supervisor applies the diff, or the reason is kept |
| Evidence | | | `Revision` |

**States:** By campaign state: `proposed`, `active`, `paused`, `finished`, `discarded`. No
campaign: one sentence and "New campaign". No placement yet: the tasks show and the results
part says when the first one is due. A venue whose rules changed is marked.

**Agent in the page:** Screen `Campaign`, parameters `product`, `campaign`. Marks:
`venue-<id>`, `task-<id>`, `revision-<id>`, `results`. The bar says "the campaign *name*".

**Opens:** `SequenceDetail`, `Chats`, `Runs`, `Revision`, `Rulebook`, `VenueDetail`, `Draft`,
`Brief`, `BrowserSession`, `Opportunities`, `Main`, `ProductProfile`, `Calendar`,
`Placements`.

**Phone:** Single column, not drawn.

### 9.5 Assets — `ProductAssets`

**Path:** `/p/:product/assets`. Query: `state`.

**For:** A person sees every screenshot, video and press image, what is out of date, and
records new ones from a scripted demo.

**Who:** Viewer reads. Recording, uploading and removing need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| A set for each store, and the press kit | Each asset with its size, its state (current, needs an update, missing), the result of its demo-data check and where it is used | `asset.list` |
| Frozen | A listing that an experiment holds, and until when | `store.experiment_list` |
| Capture plan and script | The scenes, the sizes and languages each is recorded in, and the last run | `asset.capture_plan_get` |
| Where the assets are used | Listings, pages and drafts | `asset.list` |
| What needs work | Each gap with the plan item behind it | `asset.list`, `plan.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Record a set | `asset.capture_start` | W, none | The run. "Watch it record" opens `BrowserSession` |
| Upload | `file.upload_start`, then `asset.save` with the statement that it shows demo data only | W, none | The asset with its check |
| Download | `file.get` | READ | The file |
| Remove | `asset.remove` | D, confirm | The asset leaves. Refused while a waiting draft uses it |
| Edit the script | `asset.capture_plan_save` | W, none | The plan with its new scenes. The next recording uses it |

**States:** An asset whose demo-data check failed cannot be used by a draft and says why. A
frozen listing takes no new asset until the experiment ends. No demo source marked: recording
is disabled and says what to mark. A capture run that failed names the scene.

**Agent in the page:** Screen `ProductAssets`, parameter `product`. Marks: `asset-<id>`,
`set-<store>`, `scene-<n>`. The bar says "the assets of *product*".

**Opens:** `BrowserSession`, `Runs`, `ProductPlan`, `ProductStores`.

**Phone:** Single column, not drawn.

### 9.6 Numbers of one product — `ProductNumbers`

**Path:** `/p/:product/numbers`. Query: `window`.

**For:** A person reads the product's numbers for one window, and sees what is not known.

**Who:** Viewer reads and exports. Collecting now needs a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The funnel of the type | Each step with source and date | `metric.query` |
| A chart by day | The main outcome, with the dated marks it is read against | `metric.query`, `metric.annotation_list` |
| Breakdowns | By what the type has: by keyword, by link tag, by store, by query group | `store.keyword_list`, `link.stats`, `metric.query` |
| Collectors | Each source with its route, schedule, state and last run | `metric.source_list`, `metric.runs` |
| What is not known | Each gap, why, and what would close it | `metric.source_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| A window button | | | The same screen for that window |
| A figure | | | `NumberLineage` |
| Export | `metric.export` | READ | A file, with each value's source |
| Collect now | `metric.collect`, or `metric.collect_paid` | W, none. Paid is D, confirm, and says the cost first | The collector's run, then the new value |
| A source's switch | `metric.source_set` | W, none | The source is on or off |
| Add a mark | `metric.annotation_add` | W, none | A dated mark on the chart |
| Connect | | | `Connections` |

**States:** A source `degraded` or `lost`: its figures keep their last date, and the gap is
drawn as a gap. A collector that stopped at a sign-in code links to the hand-off. A store
that withholds a small value shows "under 5". An experiment before its read date shows no
result.

**Agent in the page:** Screen `ProductNumbers`, parameters `product`, `window`. Marks:
`figure-<metric>`, `chart`, `collector-<id>`, `gap-<id>`. The bar says "the numbers of
*product*".

**Opens:** `NumberLineage`, `Data`, `Connections`, `Placements`, `BrowserSession`.

**Phone:** `PhoneStatus` shows the main figure.

## 10. The surfaces of a product  (Proposed)

Eight screens, each the home of one engine for one product. Which of them a product has is
set by its type (§2.2). The four AI-answer screens share a second row of tabs: Visibility
(`ProductAIAnswers`), Prompts (`AnswerPrompt`), Sources (`AnswerSources`) and Agent readiness
(`AgentReadiness`).

### 10.1 Search — `ProductSearch`

**Path:** `/p/:product/search`. Query: `window` (here also `3m` and `16m`), `engine`, `group`.

**For:** A person sees what people type, which pages answer them, what is technically wrong
and what to publish next.

**Who:** Viewer reads. Audits, plan changes and pull requests need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Day by day | Clicks and impressions, with the dated marks | `metric.search_report`, `metric.annotation_list` |
| What people type | Query groups by what the searcher wants, each with its page and its numbers. A query is text from outside | `metric.query_group_list` |
| The pages | Each page with its kind, index state and the window's numbers | `source.page_list` |
| The technical check | The Auditor's findings by check and page, and speed as visitors felt it | `source.audit_get`, `source.finding_list` |
| Every fix is a pull request | The pull requests, each with its task and its state | `source.pull_request_list` |
| What to publish next | Proposed pages, each with its reason, route and text tier | `plan.get` |
| Links earned | Links and mentions on other sites, and one to follow up | `metric.earned_link_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Run the audit | `source.audit_start` | W, none | The run, then new findings. The cost on the button is an estimate, taken from the product's budget. Nothing asks first: a run that would pass its budget stops and says so ([09](09-engine-search.md) §5.1) |
| Review pull requests | | | `Draft`, for each change set |
| Open the pull request | `source.pull_request_open` | D, confirm | The pull request's number and state. Merging stays with the maintainer |
| Add to plan | `plan.item_accept` on a proposed item | W, none | The item, accepted, on `ProductPlan` |
| Move a query, set a group's page | `metric.query_group_update` | W, none | The group's new numbers |
| Set a page's kind, or leave it alone | `source.page_update` | W, none | The page's row |
| Dismiss a finding | `source.finding_update`, with a reason | W, none | The finding moves under dismissed |
| Not ours, on a mention | `metric.earned_link_update` | W, none | The mention leaves the list |

**States:** Search Console not connected: the query and page parts say so, and the audit
still shows. The last days of a window are "Not in yet". Queries the source hides are one
row, "Not reported", with its share of clicks. Under 30 clicks: counts only. An audit is
running, or failed with the page it stopped at.

**Agent in the page:** Screen `ProductSearch`, parameters `product`, `window`, `group`.
Marks: `chart`, `group-<id>`, `page-<id>`, `finding-<id>`, `pull-request-<id>`. The bar says
"search for *product*".

**Opens:** `AnswerSources`, `Chats`, `ProductNumbers`, `RunDetail`, `ProductPlan`,
`Placements`, `Draft`.

**Phone:** Single column, not drawn.

### 10.2 AI answers — `ProductAIAnswers`

**Path:** `/p/:product/answers`. Query: `window`, `engine`.

**For:** A person sees how often AI engines name the product, against whom, and why.

**Who:** Viewer reads. Sampling and plan changes need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The share | For each engine sampled, the share of answers that name the product, as a sounding with its counts | `sample.share` |
| Six windows | The share over six rounds. A change of the prompt set is marked | `sample.share`, `sample.round_list` |
| Who is named | The products named, with their shares | `sample.named_list` |
| Prompts with the most to gain | Prompts where others are named and the product is not | `sample.prompt_list` |
| A typical answer | One answer, as text from outside, with the engine and the time | `sample.get` |
| Why the others are named | The sources the answers cite, and whether the product is there | `sample.source_list` |
| What the supervisor proposes | Proposed plan items | `plan.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Sample now | `sample.estimate`, then `sample.run` | D, confirm. It says the cost first | An extra round, marked as extra. Its answers stay out of the headline |
| Prompt set | | | The set's version, engines, runs a round and day, from `sample.set_get` and `sample.schedule_get` |
| Change the day or the runs | `sample.schedule_set` | D, confirm | The next round's plan and cost |
| Plan it, Add all to the plan | `plan.item_accept` | W, none | The items, accepted, on `ProductPlan` |
| Confirm a competitor, merge two names | `sample.named_update` | W, none | The list changes |

**States:** By round state. `open`: the round's progress shows, and the headline stays on
the last `closed` round. `skipped` or `stopped`: the window says why and draws no value. No
round yet: "First reading on *date*". An engine that could not be read in a round has no
value for it. Under 30 runs: a count with its range. The sampling budget is spent: Sample
now is refused with `budget`.

**Agent in the page:** Screen `ProductAIAnswers`, parameters `product`, `window`, `engine`.
Marks: `share-<engine>`, `windows`, `named-<id>`, `prompt-<id>`, `answer`, `source-<id>`. The
bar says "how AI engines answer about *product*".

**Opens:** `AnswerPrompt`, `AnswerSources`, `AgentReadiness`, `ProductPlan`, `Chats`,
`NumberLineage`.

**Phone:** Single column, not drawn. `PhoneStatus` shows the share.

### 10.3 Prompts — `AnswerPrompt`

**Path:** `/p/:product/answers/prompts`, `/p/:product/answers/prompts/:prompt`. Query:
`window`, `sort`. The first address is the list of the set. The second is one prompt.

**For:** A person sees how one question was answered each time it was asked, and keeps the
set of questions.

**Who:** Viewer reads. Running and changing the set need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The same question, asked many times | A grid of runs by engine and time: named or not, and where | `sample.prompt_get` |
| Two answers | Two answers side by side, as text from outside, with the one difference that mattered | `sample.get` |
| What the answers cited | Sources over all runs of this prompt | `sample.source_list` |
| Why the range is wide | The counts behind the range | `sample.share` |
| The prompt set | Every prompt with its kind, origin, state and share. Prompts the Analyst proposes from search queries | `sample.prompt_list`, `sample.set_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Run this prompt again | `sample.run`, for one prompt | D, confirm. It says the cost first | New runs in the grid, marked as extra |
| All answers | | | Every run of the prompt, from `sample.list` |
| Add | `sample.prompt_add` | W, none | The prompt, in the draft of the next version of the set |
| Retire | `sample.prompt_retire` | W, none | Retired in the draft of the next version. A wording is never edited |
| Release the next version | `sample.set_release` | D, person | A request on `Approvals`. The new set starts with the round after the yes |

**States:** A prompt that is only in the draft version has no runs and says when it joins.
A retired prompt keeps its runs. A run that failed is an empty cell with the reason. An
answer whose capture is missing says so. A draft version waits for release: a line with what
it adds and retires.

**Agent in the page:** Screen `AnswerPrompt`, parameters `product`, `prompt`. Marks: `grid`,
`run-<id>`, `answer-<id>`, `prompt-<id>`, `draft-version`. The bar says "one question, asked
*n* times".

**Opens:** `ProductAIAnswers`, `AnswerSources`, `RunDetail`, `Approvals`.

**Phone:** Single column, not drawn.

### 10.4 Sources — `AnswerSources`

**Path:** `/p/:product/answers/sources`. Query: `window`, `engine`.

**For:** A person sees which pages the engines read when they answer, where the product is
missing from them, and what would put it there.

**Who:** Viewer reads. Plan changes need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The sources | Each cited source with its share of answers, its kind, whether the product is on it, and the way in | `sample.source_list`, `sample.source_get` |
| Where the product is listed | Its listings in directories, with their state and the facts they show | `venue.listing_list` |
| Two ways a product comes to be named | The share of answers that came with a search, and the share from the model's memory | `sample.share` |
| Can the engines reach our pages | For each crawler: allowed or blocked, and what it fetched | `source.audit_get`, `source.finding_list` |
| Tasks that would close the gaps | Proposed items, each with its route and text tier | `plan.get` |
| What we will not do, and why | Tactics left out, with the evidence | `plan.get`, `knowledge.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Plan it, Add the others | `plan.item_accept` | W, none | The items on `ProductPlan` |
| Read again, on a source | `sample.source_check` | W, none | Whether the product is on it now, with the time |
| Check a listing again | `venue.listing_check` | W, none | The listing against the fact sheet |
| Export the citations | `sample.source_export` | READ, none. Member | A file |

**States:** A source that could not be read says so and keeps its last reading. An engine
that cites nothing is shown as "answers from memory", with no sources. A crawler that is
blocked is a finding with its fix. No closed round: the screen says when the first one is
due.

**Agent in the page:** Screen `AnswerSources`, parameters `product`, `engine`. Marks:
`source-<id>`, `crawler-<name>`, `task-<id>`. The bar says "what the engines read".

**Opens:** `ProductAIAnswers`, `AnswerPrompt`, `ProductPlan`, `Chats`, `RunDetail`.

**Phone:** Single column, not drawn.

### 10.5 Agent readiness — `AgentReadiness`

**Path:** `/p/:product/answers/readiness`.

**For:** A person sees whether a coding agent can find, install and run the product from its
documentation alone, and what would fix where it stops.

**Who:** Viewer reads. Trials and pull requests need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The result | How many of the agents tried got the product running | `source.trial_list` |
| The path, check by check | Each install path and each step, its state, and the pull request that fixes it | `source.install_list`, `source.pull_request_list` |
| Where a trial stopped | The commands and the error at that point, as recorded text | `source.trial_get` |
| What agents ask the site for | Which files agents fetch | `metric.query` |
| Do the engines name it | The share from the samples | `sample.share` |
| The fixes | Each pull request with what it changes and what it waits for | `source.pull_request_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Run the agent test | `source.trial_start` | D, confirm. It says the cost first | The trial's run, then its result |
| Review pull requests | | | `Draft`, for each |
| Open the recording | | | `RunDetail` |
| Add an install path | `source.install_save` | W, none | A new row, "Not run" |

**States:** A trial is running. A trial that stopped because the agent could not go on is a
result, and one that failed on our side is a failure: the page keeps them apart. A path that
only a person can test is a task with its owner and date. A product with no install path:
one sentence on what the screen needs. At Outcomes the recording is a placeholder for
`run_trace`.

**Agent in the page:** Screen `AgentReadiness`, parameter `product`. Marks: `path-<id>`,
`step-<n>`, `trial-<id>`, `pull-request-<id>`. The bar says "whether an agent can install
*product*".

**Opens:** `ProductOpenSource`, `Brief`, `RunDetail`, `Draft`, `AnswerPrompt`.

**Phone:** Single column, not drawn.

### 10.6 Stores — `ProductStores`

**Path:** `/p/:product/stores`. Query: `store`, `window` (here also `3m`).

**For:** A person sees the listings, how many visitors install, the running experiment and
the reviews that wait for a reply.

**Who:** Viewer reads. Changes need a Member. A reply or a listing change is released under
the approver rule.

| Part | What it shows | Fed by |
|---|---|---|
| Page views to installs | The rate for each store, with source and date | `metric.query` |
| The listings, side by side | Each field with its length against the store's limit, and when it was last read | `store.listing_get`, `store.listing_history` |
| What people search | The tracked terms with their dated readings | `store.keyword_list` |
| The experiment | What is tested, on what share of visitors, since when and until when. No result before its read date | `store.experiment_list`, `store.experiment_get` |
| Next experiment | The planned one and the request it waits on | `store.experiment_list`, `approval.list` |
| Replies waiting | Each review as text from outside, with the drafted reply and its checks | `store.review_list`, `draft.get` |
| Ratings | As the stores show them | `metric.query` |
| What the collectors keep | Each source with its route and its last day | `metric.source_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Read the listing now | `store.listing_refresh` | W, none | The fields as just read |
| Track or drop a term | `store.keyword_save` | W, none | The term's row |
| Plan an experiment | `store.experiment_save` | W, none | A planned experiment |
| Start, Stop | `store.experiment_start`, `store.experiment_stop` | D, person | A request on `Approvals`, or the by-hand task that does it |
| Record the result | `store.experiment_record` | W, none | The result. Refused before the read date |
| Edit, on a reply | `draft.save` | W, none | A new version, checked |
| Approve, on a reply | `approval.give` | D, confirm. Agents never | The reply is sent by the store's route |
| Enter the code | | | `BrowserSession` |

**States:** A store not connected: its column says so. A listing is frozen while an
experiment runs on it. A reading that waits for a person's sign-in code is held, and says
until when. A day not in yet. A value the store withholds reads "under 5".

**Agent in the page:** Screen `ProductStores`, parameters `product`, `store`. Marks:
`listing-<store>`, `field-<name>`, `term-<id>`, `experiment-<id>`, `review-<id>`. The bar
says "the store listings of *product*".

**Opens:** `ProductAssets`, `Approvals`, `ApprovalDetail`, `Insights`, `BrowserSession`,
`ProductProfile`, `NumberLineage`.

**Phone:** Single column, not drawn. A reply's approval is on `PhoneApproval`.

### 10.7 Open source — `ProductOpenSource`

**Path:** `/p/:product/oss`.

**For:** A person sees how the repository is found and used, what a release needs, and who
waits for an answer.

**Who:** Viewer reads. Changes need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Cloners and stars | The counts, dated | `metric.query` |
| Stars, and what went out | Stars over time against the placements and releases | `metric.query`, `metric.annotation_list` |
| The next release | The tasks around the tag, in order | `task.list` |
| Traffic | Where visitors came from, and cloners a day, stored daily | `metric.query` |
| The repository's health | The Auditor's findings, read as a signed-out visitor | `source.audit_get`, `source.finding_list` |
| Issues and discussions | Those that need an answer, each with its text tier and its draft | `task.list`, `draft.list` |
| Curated lists and package managers | Each with its rule, its gate and its state | `venue.listing_list`, `source.install_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Open on GitHub | | | The outside page in a new tab |
| Review | | | `Draft`, or `Brief` |
| Save release notes | `source.release_draft_save` | W, none | A draft release on the repository. Publishing stays with the maintainer |
| Set labels | `source.label_set` | D, confirm | The labels, from the accepted list |
| Open a pull request | `source.pull_request_open` | D, confirm | Its number and state |
| Run the audit | `source.audit_start` | W, none | The run, then findings. The cost is an estimate, as on `ProductSearch` |
| Check a list again | `venue.listing_check` | W, none | The listing against the fact sheet |

**States:** The GitHub App lacks the permission for traffic: the traffic parts read "Not
connected", and each day not stored is drawn as a gap. A count is dated, and never shown
without its date. A list whose gate is not met says what is missing. Repository not chosen:
a link to `Connections`.

**Agent in the page:** Screen `ProductOpenSource`, parameter `product`. Marks: `stars`,
`traffic`, `finding-<id>`, `issue-<id>`, `list-<id>`, `release`. The bar says "the
repository of *product*".

**Opens:** `Brief`, `Approvals`, `Placements`, `AgentReadiness`, `RunDetail`, `Inbox`,
`Draft`.

**Phone:** Single column, not drawn.

### 10.8 Communities — `ProductCommunities`

**Path:** `/p/:product/communities`.

**For:** A person sees which communities fit the product, where a maker is welcome, and how
much each account may still say.

**Who:** Viewer reads. Changes need a Member. Tightening a place for the whole organization
needs an Admin.

| Part | What it shows | Fed by |
|---|---|---|
| The map | Each place by fit and by openness to makers | `product.diagram_get` |
| Promotion against each account's limit | The promotional share of each account, against the place's rule | `account.list` |
| Where the product takes part | Each place with the account, route, text tier, pacing rule, and the last placement | `venue.list`, `placement.list` |
| Where it stays out, and why | Places with the rule that closes them | `venue.list` |
| Conversations found this week | The newest ones | `venue.opportunity_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Set a place to watching, active, paused or closed, and choose the account | `venue.product_set` | W, none | The row moves |
| Set what is listened for | `venue.listen_get`, then `venue.listen_set` | READ, none, then W, none | The terms, on the row |
| Tighten for the organization | `venue.override_set` | W, none, Admin | A stricter tier, lower pacing or a pause |
| This rule looks wrong | `venue.report` | W, none | A report to the platform |
| Ask for a place | `venue.request_add` | W, none | A request to the platform |
| Check an account's standing | `account.standing_check` | W, none | A fresh reading |

**States:** A young account is paced lower, and the row says until when. An account with a
warning is paused and says why. A rulebook entry that is `due` or `unverified` is marked
with the date it was last verified. No account at a place: "Add your account", on
`Accounts`.

**Agent in the page:** Screen `ProductCommunities`, parameter `product`. Marks: `map`,
`venue-<id>`, `account-<id>`, `opportunity-<id>`. The bar says "where *product* takes part".

**Opens:** `Rulebook`, `VenueDetail`, `Accounts`, `Opportunities`, `Placements`.

**Phone:** Single column, not drawn.

## 11. Reach  (Proposed)

Seven screens across all products: the conversations found, what went out, and email
outreach. Each list takes `product` as a filter.

### 11.1 Opportunities — `Opportunities`

**Path:** `/opportunities`, `/opportunities/:opportunity`. Query: `product`, `kind`, `route`,
`tier`, `state`, `fit`.

**For:** A person sees the conversations the Listeners found, why each fits, and decides
which become a task.

**Who:** Viewer reads. Queueing and dismissing need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Open conversations | Each with its title as text from outside, the place, the product, its fit as a whole number from 0 to 100, and beside it how fresh it is, the route, the text tier and the kind | `venue.opportunity_list` |
| What your reasons taught the Listeners | Lessons that came from dismissals | `lesson.list` |
| The open conversation | The post as text from outside. Why it fits, with the words quoted. The risks. The place's rules. The standing of the account there. The facts a reply may use | `venue.opportunity_get`, `venue.get`, `account.get`, `fact.list` |
| Found by | The Listener, the time and the cost | `run.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Queue the task | `venue.opportunity_queue` | W, none | The conversation is `queued`, and its task is on `Main` |
| Dismiss | `venue.opportunity_dismiss`, with a reason | W, none | It leaves the list. The Listener learns from the reason |
| Add a conversation | `venue.opportunity_add`, with its address | W, none | It is scored like any other |
| Listening terms | `venue.listen_get`, then `venue.listen_set` | READ, none, then W, none | The terms for one place and one product, with the health of each listening source and what its paid reads have cost this month |
| Open the thread | | | The outside page in a new tab |

**States:** By state: `new`, `queued`, `dismissed`, `expired`, `answered`. Fit is the only
score: `fit` is stored from 0 to 1 and shown as a whole number from 0 to 100
([13](13-engine-communities.md) §5.1). Freshness (`fresh`, `aging`, `stale`) is shown apart
from fit, and so are the risks. The supervisor queues a conversation at a fit of 70 or more,
or a person queues it by hand. A conversation with a fit under 50 is shown only when the
`fit` filter asks. A place whose paid reads are
spent for the month says so on its cards. No Listener source connected: one sentence and a
link to `Connections`.

**Agent in the page:** Screen `Opportunities`, parameter `opportunity`. Marks:
`opportunity-<id>`, `post`, `fit`, `risks`, `standing`. The bar says "a conversation that
fits *product*".

**Opens:** `Rulebook`, `VenueDetail`, `Main`, `Lessons`, `Accounts`, `ProductProfile`,
`Chats`, `RunDetail`.

**Phone:** Single column, not drawn. A queued task shows on `PhoneToday`.

### 11.2 Placements — `Placements`

**Path:** `/placements`, `/placements/:placement`. Query: `product`, `state`, `route`,
`window`.

**For:** A person sees everything that went out, whether it is still there, and what it
brought.

**Who:** Viewer reads. Recording and checking need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| What went out | Each placement with its place, product, route, state, date and clicks | `placement.list`, `link.stats` |
| The open placement | Its address, the approved text, the live checks, the replies as text from outside, its tagged link and its campaign | `placement.get`, `placement.reply_list`, `link.get` |
| Record something you posted by hand | The by-hand tasks whose time has passed, each with three answers | `task.list` |
| How we know something is live | The checks and when they run | Fixed |
| Removed | What was removed, by whom if known, and the rule it met | `placement.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Yes, I posted it; Record the placement | `placement.record`, with the address | W, none | The placement is `recorded`, and a live check follows |
| Not yet, Remind me | `task.snooze` | W, none | The task returns at the time chosen |
| I decided not to | `task.skip`, with a reason | W, none | The task closes |
| Check now | `placement.check` | W, none | A fresh live check |
| I saw it live | `placement.verify`, with the evidence | W, none | `live` |
| It was removed | `placement.removal_record` | W, none | `removed`, with the reason |
| Try sending again | `placement.send_retry` | D, confirm | The approved payload is sent again. The hash is checked first |
| Export | `placement.export` | READ, none. Member | A file |

**States:** By state: `recorded`, `live`, `not_found`, `removed`. A send that the provider
refused shows the reason and "Try sending again". A placement with no tagged link has no
clicks and says why. Nothing went out yet: one sentence and a link to `Main`.

**Agent in the page:** Screen `Placements`, parameter `placement`. It is the screen a
send names in `show` for its result. Marks: `placement-<id>`, `checks`, `replies`, `link`. The bar says "what went
out".

**Opens:** `Draft`, `RunDetail`, `Campaign`, `VenueDetail`.

**Phone:** Single column, not drawn. `PhonePostByHand` records a post made by hand.

### 11.3 Leads — `Leads`

**Path:** `/leads`. Query: `product`, `stage`, `kind`, `sequence`, `country`.

**For:** A person sees every organization that could become a customer, and where each
stands.

**Who:** Viewer reads. Changes need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Where the leads stand | The count at each stage | `lead.list` |
| Leads | Each with its place and size, its people, kind, stage, sequence, next step and owner. What needs the person comes first | `lead.list` |
| How leads are found | The audience's traits, and that only public pages are read | `audience.get` |
| The do-not-contact list | Its size | `suppression.list` |
| What Outreach did this week | Runs, with cost | `run.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Add a lead | `lead.add`, with its source | W, none | The lead, at Found |
| Import | `lead.import` | W, none | Up to 50 leads, each with its source |
| Ask Outreach to find more | `lead.find` | W, none | A run that finds and qualifies up to 50 |
| Qualify, Close, Snooze, on a row | `lead.qualify`, `lead.close`, `lead.snooze` | W, none | The row's stage |
| Set the stage | `lead.stage_set` | W, none | The stage. Any sequence for that lead stops |
| Merge | `lead.merge` | W, none | One record with both histories |

**States:** Stages: Found, Qualified, In sequence, Replied, In conversation, Won, Closed.
A booked conversation is not a stage. It is an outcome, a dated fact on the lead
(`lead.outcome_record`).
Snoozed and Do not contact are marks beside the stage. A lead whose mailbox paused itself is
"Held" and links to `Mailboxes`. No audience confirmed: finding is disabled and links to
`ProductProfile`.

**Agent in the page:** Screen `Leads`. Marks: `lead-<id>`, `stage-<name>`. The bar says "the
leads of *product*".

**Opens:** `LeadDetail`, `Mailboxes`, `Sequences`, `RunDetail`.

**Phone:** Single column, not drawn.

### 11.4 One lead — `LeadDetail`

**Path:** `/leads/:lead`.

**For:** A person sees one organization whole: why it fits, who was written to, what they
answered and what comes next.

**Who:** Viewer reads. Changes need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Suggested next step | The drafted reply or step, with what it rests on | `lead.get`, `thread.get` |
| The mail thread | Each message as text from outside, with the kind the Sorter gave it | `thread.get` |
| Why it fits | The facts, each with its public source. What is not known | `lead.get` |
| Notes | Notes by people. Agents read them as background, and they are never sent | `lead.get` |
| The organization, the people | Each fact from a page anyone can open. Each person with where the address was published | `lead.get` |
| Do not contact | Whether an address or the domain is on the list | `suppression.check` |
| Everything that happened | The events in order | `lead.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Review and send | | | `Inbox`, at the thread |
| Edit first | `thread.reply_draft` | W, none | A new version, checked |
| Save the note | `lead.note_add` | W, none | The note |
| A person: add, change, remove | `lead.person_add`, `lead.person_update`, `lead.person_remove` | W, none | Removing also takes the person out of any sequence |
| Remove a fact | `lead.fact_remove` | W, none | Unsent messages that rest on it are held |
| Record an outcome | `lead.outcome_record` | W, none | The outcome, dated, on the product's numbers |
| Stage, Close, Reopen, Snooze | `lead.stage_set`, `lead.close`, `lead.reopen`, `lead.snooze` | W, none | The stage |
| Do not contact | `suppression.add` | W, none | It applies at once, in every sequence |
| Delete | `lead.delete` | D, confirm | The lead and its threads go. Do-not-contact entries stay |
| Read again | `lead.refresh` | W, none | An Outreach run reads the lead's public facts again. Each fact gets a new read date, or is marked as changed |

**States:** By stage. A lead on the do-not-contact list shows it at the top, and nothing can
be sent. An entry is lifted on `Mailboxes`, by an Admin and never by an agent. A fact whose
source page changed is marked. No thread yet: the planned first step.

**Agent in the page:** Screen `LeadDetail`, parameter `lead`. Marks: `next-step`,
`message-<id>`, `fact-<id>`, `person-<id>`, `timeline`. The bar says "the lead *name*".
Reading returns people's details only to a login that may read leads.

**Opens:** `Leads`, `Chats`, `Inbox`, `RunDetail`, `Calendar`, `Mailboxes`.

**Phone:** Single column, not drawn. The reply is released on `PhoneReply`.

### 11.5 Sequences — `Sequences`

**Path:** `/sequences`. Query: `product`, `state`.

**For:** A person sees every email sequence and which one needs a decision.

**Who:** Viewer reads. Changes need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| What needs a decision | A sequence that waits for a yes, and one that paused itself | `outreach.sequence_list` |
| All sequences | Each with its audience, mailbox, state, people, steps, what was sent and answered, and its caps | `outreach.sequence_list` |
| The rule: released once | One yes covers the texts, the people, the mailbox, the caps and the dates | Fixed |
| Where each kind of person starts | Which sequence a kind of lead enters | `outreach.sequence_list` |
| Mailbox health | Each mailbox's state | `outreach.mailbox_list` |
| What came back | Replies by kind, and what was not a reply | `thread.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| New sequence | `outreach.sequence_create` | W, none | `SequenceDetail`, in Draft |
| Read the exact text | | | `ApprovalDetail` |
| See why, and decide | | | `Mailboxes` |
| Delete, on a draft | `outreach.sequence_delete` | D, confirm | The row leaves. Refused once it was released |

**States:** By sequence state: Draft, Waiting for approval, Running, Paused itself, Paused,
Finished, Stopped. No mailbox connected: creating is allowed, and release is refused until
one is. No sequence: one sentence and "New sequence".

**Agent in the page:** Screen `Sequences`. Marks: `sequence-<id>`, `mailbox-<id>`. The bar
says "the email sequences".

**Opens:** `SequenceDetail`, `ApprovalDetail`, `Mailboxes`, `Inbox`, `FlowOutreach`.

**Phone:** Single column, not drawn.

### 11.6 One sequence — `SequenceDetail`

**Path:** `/sequences/:sequence`.

**For:** A person sees one sequence: what was released, what was sent to whom, what stops it
and what came back.

**Who:** Viewer reads. Changes need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The sending plan | Emails a day, sent and planned, against the cap | `outreach.sequence_preview`, `outreach.sequence_get` |
| Released once | Who approved, when, under which fingerprint, and the cost to prepare | `outreach.sequence_get`, `approval.get` |
| The guards | The caps, the stops, the do-not-contact check, and the hash checked before each send | `outreach.sequence_get` |
| What came back | Replies and outcomes. Opens are not measured | `outreach.sequence_get`, `thread.list` |
| The steps | Each text, with its wait | `outreach.sequence_get` |
| The people | Grouped by start day, each with a state. Those held before their first send, with the reason | `outreach.sequence_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Edit steps, waits, caps, dates or mailbox, in Draft | `outreach.sequence_update` | W, none | The plan again |
| Add people, in Draft | `outreach.sequence_enroll` | W, none | The people, each checked against the do-not-contact list |
| Ask for release | `outreach.sequence_start` | D, person | A request on `ApprovalDetail`, bound to the previewed payload |
| Pause | `outreach.sequence_pause` | W, none | Paused. Nothing is sent |
| Resume | `outreach.sequence_resume` | D, confirm | Running, inside the same release. Refused if the dates no longer fit |
| Stop for everyone | `outreach.sequence_stop` | D, confirm | Stopped. Unsent steps are cancelled for good |
| Remove, on a person | `outreach.sequence_remove` | W, none | That person gets nothing more |

**States:** Draft: the editor. Waiting for approval: read-only, and a change cancels the
request. Running, Paused, Finished, Stopped. Paused itself: the reason, and a link to
`Mailboxes`. A person's state: Scheduled, Waiting, Held, Replied, Stopped, Done.

**Agent in the page:** Screen `SequenceDetail`, parameter `sequence`. A released sequence
names it in `show` for the running work. Marks: `plan`, `step-<n>`, `person-<id>`, `guards`,
`release`. The bar says "the sequence *name*".

**Opens:** `ApprovalDetail`, `RunDetail`, `LeadDetail`, `Leads`, `Inbox`, `Mailboxes`.

**Phone:** Single column, not drawn.

### 11.7 Mailboxes — `Mailboxes`

**Path:** `/mailboxes`. Query: `mailbox`, `list` (`all`, `addresses`, `domains`).

**For:** A person sees whether each mailbox may send, why one stopped, and who must never be
written to.

**Who:** Viewer reads. Pausing, checking and adding an entry need a Member. Mailbox settings
and lifting an entry need an Admin. A mailbox that paused itself is resumed only by the
person whose mailbox it is, or by an organization owner.

| Part | What it shows | Fed by |
|---|---|---|
| Each mailbox | Its state, whose mailbox it is, its cap today and its step on the ramp (5, 8, 10, 12, 14, 16, 18 and 20 emails a day, one step for each clean week of real sending), the sending checks, and the sequences it carries | `outreach.mailbox_list`, `outreach.mailbox_get` |
| Bounces and complaints | The counts against each limit | `outreach.mailbox_get` |
| Every pause | When it paused, why, and who resumed it | `outreach.mailbox_get` |
| The do-not-contact list | Each address or domain with its reason and source | `suppression.list` |
| How unsubscribing works | The link, the reply, and that it is at once | Fixed |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Connect a mailbox | | | `Connections` |
| Run the checks now | `outreach.mailbox_check` | W, none | Each check's result |
| Pause | `outreach.mailbox_pause` | W, none | `paused`. Its sequences wait |
| Resume | `outreach.mailbox_resume` | D, confirm. Agents never. After it paused itself, only the person whose mailbox it is or an organization owner | The dialog names the cap it comes back at. After a self-pause that is one step lower, so 8 a day becomes 5. Then it ramps again |
| Hours, sender name, ceiling | `outreach.mailbox_update` | W, none, Admin | The setting. The ceiling is 20 a day by default. It can be raised, to 50 at most, only after four clean weeks at the ceiling |
| Add an entry, Import | `suppression.add`, `suppression.import` | W, none | It applies at once, in every sequence |
| Lift an entry | `suppression.remove`, with a typed reason | D, confirm, Admin. Agents never | The entry leaves, where chapter 14 §7 allows it |

**States:** By mailbox state: `connecting`, `checks_failing`, `ramping`, `sending`,
`paused_itself`, `paused`, `reconnect_needed`, `removed`. A failing check holds every send
and names the record to fix. `paused_itself` never starts again by itself, and after Gmail's
own daily limit Resume is refused for 24 hours. For anyone else Resume is shown disabled,
with who may use it. `reconnect_needed` links to `Connections`. No mailbox: one
sentence and "Connect a mailbox".

**Agent in the page:** Screen `Mailboxes`, parameter `mailbox`. Marks: `mailbox-<id>`,
`checks`, `limits`, `pause-<id>`, `entry-<id>`. The bar says "the mailbox *address*".
No agent can resume a mailbox or lift an entry (20 §6). An agent may pause a mailbox and add
an entry.

**Opens:** `Sequences`, `SequenceDetail`, `Connections`, `Chats`, `Leads`, `Approvals`.

**Phone:** Single column, not drawn. `PhoneStatus` says when a mailbox paused itself.

## 12. Measure and learn  (Proposed)

Six screens: the numbers across products, where one number comes from, what the Analyst
concludes, what it proposes to change, and what the system knows and has learned.

### 12.1 Numbers — `Numbers`

**Path:** `/numbers`. Query: `window` (here also `12w`).

**For:** A person compares the products and surfaces in one window, and sees which changes
are large enough to mean something.

**Who:** Viewer reads and exports. Collecting now needs a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Products against surfaces | A grid. Each cell is one number with its change, source and date. A cell with no source is a gap with the reason | `metric.query` |
| A chart by day | The one series large enough to draw as a line | `metric.query`, `metric.annotation_list` |
| Collectors | How many are healthy, wait for a person or are not connected, and each one's route and last run | `metric.source_list`, `metric.runs` |
| The rule for small numbers | The rule of §5, and which figures on this screen it changed | Fixed, from [15](15-measurement.md) §11.1 |
| What the sources forget | How long each source keeps its days | `metric.source_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| A window button | | | The same screen for that window |
| A cell | | | `NumberLineage`, or the surface's tab |
| Export | `metric.export` | READ | A file, each value with its source |
| Collect now | `metric.collect` | W, none | The free collectors run, and the cells refresh |
| Connect, Sign-in code | | | `Connections`, `BrowserSession` |

**States:** No full window: counts so far, marked "partial". Under 30 in either window: a
count beside what it was, with no percentage and no line. A collector that waits for a
person names the hand-off. A paid collector is never run from here without its own confirm.

**Agent in the page:** Screen `Numbers`, parameter `window`. Marks: `cell-<product>-<surface>`,
`chart`, `collector-<id>`, `rule`. The bar says "the numbers across products".

**Opens:** `NumberLineage`, each surface tab, `SequenceDetail`, `Connections`,
`BrowserSession`, `FlowSampling`.

**Phone:** `PhoneStatus`.

### 12.2 Where a number comes from — `NumberLineage`

**Path:** `/numbers/lineage`. Query: `metric`, `product`, `window`, `by`. Every figure in
the app links here with its own parameters.

**For:** A person follows one number back to the rows the source sent.

**Who:** Viewer.

| Part | What it shows | Fed by |
|---|---|---|
| From the source to this screen | The path: the source, the collector, the stored snapshot, the steps worked on it, the value | `metric.lineage` |
| The parts | The value split by `by`, such as by store | `metric.query` |
| The collector runs | Each run with its route, day, rows and state | `metric.runs` |
| What was done to it | Each step of the definition, in words | `metric.lineage`, `metric.list` |
| A sample of the raw rows | Rows exactly as the source sent them | `metric.lineage` |
| How fresh it is, corrections | The last day covered, and days the source later revised | `metric.get`, `metric.lineage` |
| What this number means | How to read it, what never to conclude from it, how long it is kept | `metric.list` |
| What is worked out from it | Insights and values that use it | `insight.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Raw files | `file.get` | READ | The stored responses, as files |
| Show the call | | | `ShowTheCall`, with `metric.lineage` filled in |
| All runs | | | `Runs` |
| Shorten it in Data | | | `Data` |

**States:** A value a person entered has no collector: it shows who entered it, when, and
the note. A value the source withholds shows the threshold and no rows. A run that waits for
a sign-in code links to the hand-off. A value from a sample opens the rounds and answers
behind it instead of rows. Unknown `metric`: the list of metrics.

**Agent in the page:** Screen `NumberLineage`, parameters `metric`, `product`, `window`.
Marks: `path`, `step-<n>`, `run-<id>`, `rows`, `meaning`. The bar says "where *figure* comes
from".

**Opens:** `Numbers`, `Runs`, `ShowTheCall`, `Data`, `Insights`, `ProductStores`,
`ProductNumbers`, `Main`.

**Phone:** Single column, not drawn.

### 12.3 Insights — `Insights`

**Path:** `/insights`, `/insights/:insight`. Query: `product`, `state`.

**For:** A person reads what the Analyst concluded from a window, how sure it is, and what
it proposes.

**Who:** Viewer reads. Disputing and dismissing need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Each insight | The product and surface, the finding as one sentence, and how sure it is on a ladder of three rungs: Counted, Direction, Holds. The first rung gives the count, with the note "too few to tell" or "one source". A Fact is not on the ladder: it is a check with its evidence, on the list of mechanisms | `insight.list` |
| The evidence | The numbers it rests on, each a link to its lineage, and the other explanations that were considered | `insight.get` |
| What it proposes | The revision, if there is one | `revision.list` |
| What came of earlier insights | What was acted on and what that brought | `insight.list`, `lesson.list` |
| Next readings | When each product is read next | `queue.calendar` |
| How an Analyst reads | The rules it follows | Fixed, from [15](15-measurement.md) §12 |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Dispute | `insight.dispute`, with the objection | W, none | `disputed`. The Analyst answers or withdraws it |
| Set aside | `insight.dismiss` | W, none | `dismissed` |
| Open the revision | | | `Revision` |
| Discuss | `chat.thread_open`, anchored to the insight | W, none | `Chats` |
| Tell me on that day | `task.create`, with the date | W, none | A task on that day |

**States:** By state: `new`, `disputed`, `dismissed`, `acted`, `superseded`. The ladder is
only a display of the five stored levels, and the stored level decides what the Analyst may
say ([15](15-measurement.md) §12.2). A product with
no insight says what was read and that nothing could be concluded. An experiment before its
read date has no insight, and the page says when it is read. A value the insight used that
the source later revised is marked on the insight.

**Agent in the page:** Screen `Insights`, parameter `insight`. Marks: `insight-<id>`,
`evidence-<n>`, `confidence`. The bar says "what the last window showed".

**Opens:** `RunDetail`, `Chats`, `Revision`, `Campaign`, `Brief`, `Lessons`, `Calendar`,
`Numbers`, `NumberLineage`.

**Phone:** Single column, not drawn.

### 12.4 A revision — `Revision`

**Path:** `/revisions/:revision`.

**For:** A person reads one proposed change to a campaign, as a diff with its reasons, and
accepts or rejects it.

**Who:** Viewer reads. The answer needs a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The reasoning | The insights behind it, each with how sure it is | `revision.get`, `insight.get` |
| What changes in the campaign | The diff: what is added, moved and dropped | `revision.get` |
| The expected effect, the risk | What should change, by when, and what could go wrong | `revision.get` |
| Checked before it reached you | The fact sheet, the rulebook and the budget, each passed or not | `revision.get` |
| Said about it so far | The thread on it | `chat.thread_get` |
| What changes in your queue | Tasks that appear and tasks that go | `revision.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Accept the revision | `revision.accept` | W, none | `accepted`, then `applied` when the supervisor has changed the campaign |
| Accept, when it discards the campaign | `campaign.discard`, with the revision's id | D, confirm | The campaign is discarded and the revision accepted |
| Reject | `revision.reject`, with a reason | W, none | `rejected`. The reason can become a lesson |
| Discuss | `revision.discuss` | W, none | `in_discussion`, and the thread in `Chats` |

**States:** By state: `proposed`, `in_discussion`, `accepted`, `applied`, `rejected`,
`expired`. One that the supervisor could not apply stays `accepted` with the reason, and a
task is queued. A check that did not pass names what is missing, such as a fact to confirm.

**Agent in the page:** Screen `Revision`, parameter `revision`. `revision.propose` names it in
`show` for its result. Marks: `diff`, `change-<n>`, `effect`, `risk`, `checks`. The bar says "a
change proposed for *campaign*". An agent with Operate may accept it: it changes a plan and
sends nothing.

**Opens:** `Insights`, `Campaign`, `RunDetail`, `Chats`, `ProductProfile`.

**Phone:** Single column, not drawn.

### 12.5 Knowledge — `Knowledge`

**Path:** `/knowledge`, `/knowledge/:item`. Query: `surface`, `type`, `mine`, `q`. In the
menu in Power mode. A second row of tabs holds Tactics (this screen) and Learning ledger
(`Lessons`).

**For:** A person sees the tactics the plans rest on, each with its sources and the day it
was last checked, and sets the organization's own say.

**Who:** Viewer reads, as far as the organization's level shows. A pin or a veto for one
product needs a Member, and for the organization an Admin.

| Part | What it shows | Fed by |
|---|---|---|
| Tactics | Each with its surface, the types it is for, how strong its evidence is, when it was last verified and how much it is used | `knowledge.list`, `knowledge.search` |
| Changed lately | Items added, changed or retired in the last 30 days | `knowledge.list`, filtered by the date an item last changed |
| The organization's own say | Its pins and vetoes, with reasons | `knowledge.list` |
| The open item | The statement, each source with its date, where it is used, its versions | `knowledge.get`, `knowledge.used_by` |
| The playbook text | The platform's wording behind the item | `knowledge.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Pin | `knowledge.pin` | W, none | "Pinned", for the product or the organization |
| Veto | `knowledge.veto`, with a reason | W, none | "Vetoed". No plan item may rest on it |
| Clear | `knowledge.clear` | W, none | The pin or veto goes |
| Compare | | | Two versions side by side |

**States:** By item state: `live`, `due` (its check is late, and it says since when),
`retired`. Below the level Read, the playbook text is a placeholder for `playbooks`, and
below Summaries the sources are a placeholder for `shared_knowledge`. The organization's own
pins, vetoes and lessons always show. A search with no result says so and offers the
filters.

**Agent in the page:** Screen `Knowledge`, parameter `item`. Marks: `item-<id>`,
`source-<n>`, `used-by`, `say`. The bar says "the tactic *name*". Reading returns what the
level shows and the placeholders.

**Opens:** `Lessons`, `Revision`, `ProductPlan`, `Settings`.

**Phone:** Single column, not drawn.

### 12.6 Lessons — `Lessons`

**Path:** `/lessons`, `/lessons/:lesson`. Query: `scope` (`product`, `organization`,
`platform`), `state`. Reached from `Knowledge`, in Power mode.

**For:** A person sees what the system learned here, on what evidence, what each lesson
changed, and can take one back.

**Who:** Viewer reads. Accepting, rejecting and rolling back need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The ledger | Each lesson with its date, evidence, scope, state and what it changed | `lesson.list` |
| The open lesson | The evidence, the one-line change as a diff, and the runs and results since | `lesson.get` |
| What leaves the organization | For a shared lesson, the exact record that left or would leave | `lesson.shared_get` |
| How a lesson becomes a rule | The steps, and who decides at each | Fixed, from [16](16-knowledge-and-learning.md) |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Accept | `lesson.accept` | W, none | `applied`. A new instruction version exists |
| Reject | `lesson.reject`, with a reason | W, none | `rejected` |
| Roll back | `lesson.rollback` | D, confirm | `rolled_back`. Its change is out of the instructions |
| Review | | | `Instructions`, at the version it made |
| Propose a lesson | `lesson.propose`, with evidence | W, none | `proposed` |

**States:** By state: `proposed`, `applied`, `waiting_review`, `rejected`, `rolled_back`,
`expired`. A lesson that failed its check twice is marked for rollback, with a task. A
proposal is refused when its evidence is too thin or when it would change the fact sheet,
the never-say list or the autonomy table. Lessons of the platform are a placeholder for
`platform_learning` below the level that shows them.

**Agent in the page:** Screen `Lessons`, parameter `lesson`. Marks: `lesson-<id>`, `diff`,
`evidence`, `shared-record`. The bar says "what was learned here".

**Opens:** `Knowledge`, `Instructions`, `RunDetail`.

**Phone:** Single column, not drawn.

# Closing sections

## 13. Operations these screens needed that the catalog lacked  (settled; the new lines are Proposed)

Each row is something a screen above shows or does for which
[20-operation-catalog.md](20-operation-catalog.md) had no line. Every row is settled. The
last column names the catalog line that now covers it, and the screens above use that name.
The row numbers are kept, because 18b refers to them.

| # | What was needed | Screen | The nearest lines before, and why they did not cover it | Settled |
|---|---|---|---|---|
| 1 | Store the person's own interface settings so they follow the person: Simple or Power, day or night | The top bar | `member.profile_update` holds name, language and time zone. `gui.prefs_set` holds the showing level. Until a line exists these two settings stay on the device | `gui.prefs_get` and `gui.prefs_set`. They now hold the mode and the theme with the showing level, in `gui_prefs` ([27](27-data-model-full.md) §2), so both follow the person |
| 2 | Check links before a product exists: what kind of source each is, whether it can be reached, and the route it would be read by | `Onboard1Register` | `product.register` takes the links and starts learning at once. `source.add` needs a product. Without a line, the rows of the first step can only appear after registering | `product.links_check`, `READ` with no release |
| 3 | Read and change a product's capture plan: the scenes, and the sizes and languages each is recorded in | `ProductAssets` | `asset.capture_start` runs a script and `asset.list` lists results. Nothing returns or saves the plan. If the script lives only in the product's repository, the screen still needs the read | `asset.capture_plan_get` and `asset.capture_plan_save` |
| 4 | Export, for a Member, records that are not metric values: placements, and the sources that answers cite | `Placements`, `AnswerSources` | `metric.export` returns values only. `org.export_start` needs an Admin and is the organization's data export | `placement.export` and `sample.source_export`, both `READ`, for a Member |
| 5 | Read the public facts of one lead again | `LeadDetail` | `lead.find` finds new leads for an audience. `lead.update` changes details by hand | `lead.refresh` |
| 6 | Confirm many proposed facts in one act, with one confirmation that counts them | `Onboard3Profile` | `fact.confirm` confirms one fact. `product.profile_confirm` does not say that it confirms the facts kept. A first profile has some thirty facts | `product.profile_confirm`, now `DANGER` with `confirm`. It confirms the type, the audiences and every fact and never-say entry kept, as one act that names the counts ([21](21-state-machines.md) §2) |
| 7 | Read what is listened for at a place for a product, with the health of each listening source and what its paid reads have cost this month | `Opportunities`, `ProductCommunities` | `venue.listen_set` writes the terms and nothing returns them. `budget.get` gives budgets, not a source's health | `venue.listen_get` |
| 8 | Change how the product's own names are written, and which other products a draft may name | `ProductProfile` | `fact.never_say_list` returns the trademark rules. The platform keeps the trademark list ([23](23-guardrail-catalog.md) §5), and no line changes the organization's part | `fact.names_get` and `fact.names_set`. Setting is `DANGER` with `confirm`, and no platform agent holds it. The organization's part is the table `name_rules` ([23](23-guardrail-catalog.md) §5) |
| 9 | A filter on `knowledge.list` by the date an item changed. A parameter, not a line | `Knowledge` | `knowledge.list` filters by surface and product type | `knowledge.list` now filters by the date an item last changed |

Two more needs were not operations. The address scheme needed a `key` field on `products`
(§4). It is now `products.key`, in [02-data-model.md](02-data-model.md) §4 and
[27-data-model-full.md](27-data-model-full.md) §3. And every screen's entry in the screen list
needs the test ids named under "Agent in the page", so that `gui.manifest` can return them.
That one is a rule for the screen list ([01](01-operations-and-mcp.md) §11), and it stands.

## 14. Differences between the mockups and the design  (settled)

Each row is a place where a mockup and a design chapter disagreed. Every row is settled, and
the last column says how. The sections above follow it.

| Settled as | Meaning |
|---|---|
| Design changed | A chapter or the catalog changed, and the column says where |
| Mockup changes | The design stands, and the mockup is brought to it |
| Kept, as a shortcut of the mockups | The mockups draw less than the design says, and that is accepted. The design is the rule |

The column "Which should change" is kept as it was first written: "Mockup", "Design", or
"Decide" where the owner was to choose. What a design change adds is **Proposed**, and two
rows, 1 and 16, wait for the owner's word ([06-phases.md](06-phases.md) §3).

| # | Screen | What differed | Which should change, as first written | Settled |
|---|---|---|---|---|
| 1 | `Mailboxes`, `LeadDetail` | The mockups say that no agent can resume a mailbox, that resuming is for the mailbox's owner or an organization owner, and that no agent can lift a do-not-contact entry. The catalog lets an agent call `outreach.mailbox_resume` (a `person` request after a self-pause, lowest role Member) and `suppression.remove` (with `confirm`, Admin) | Decide. If the mockup's rule is wanted, both lines become `never` for agents and the role rises | Design changed. `outreach.mailbox_resume` and `suppression.remove` are `agents: never` (20 §6, [14](14-engine-outreach.md) §4.4 and §7, 23 §12 and §17, 24 §6). A mailbox that paused itself is resumed only by the person whose mailbox it is or by an organization owner. An entry is lifted only by an Admin. The owner is asked to confirm this ([06](06-phases.md) §3) |
| 2 | `Onboard3Profile` | One button writes all kept facts, never-say entries and audiences. In the catalog `product.profile_confirm` is `WRITE` with no release and does not mention facts, and `fact.confirm` is `DANGER` with `confirm`, one fact at a time | Design. Chapters 20 and 21 should say what confirming a profile does to its facts (§13, row 6) | Design changed. `product.profile_confirm` is `DANGER` with `confirm`, and confirms the type, the audiences and every fact and never-say entry kept, as one act that names the counts (20 §3, 21 §2, 23 §4) |
| 3 | `Onboard5Connect` | "Start the plan" is drawn as the act that starts the accepted items. The design has no such operation and no such state: a product is `planned` at the first accepted item, and an accepted item may get tasks at once | Decide. Either the button only opens the product, or chapter 21 gains a start step | Mockup changes. The button only finishes onboarding and opens the product. Accepted items start at once |
| 4 | `Chats` | The supervisor is shown adding a fact as "confirmed by you, here" and adding a never-say entry, with lines named "fact.add" and "never_say.add". No platform agent holds `fact.confirm`, and the lines are `fact.propose`, `fact.confirm` and `fact.never_say_add` | Mockup. The agent proposes, and the thread shows a Confirm button for the person | Mockup changes |
| 5 | `Inbox`, `ProductOverview`, `Leads` | Three different sets of lead stages, none of them the stages of [21](21-state-machines.md) §10: Found, Qualified, In sequence, Replied, In conversation, Won, Closed. `Leads` uses "Ready" and "Not now" as stages and has no "Replied" | Mockup. If a booked demo must be a stage, chapter 21 changes instead | Mockup changes. The stages of 21 §10 stand. A booked conversation is a dated fact on the lead, not a stage |
| 6 | `Inbox` | No group for a reply the Sorter was not sure about. Chapter 21 §11 requires `needs_reading`, with no drafted answer until a person names the kind | Mockup | Mockup changes |
| 7 | `Opportunities` | A score from 0 to 100 built from five weighted parts, one of them freshness. Chapter 13 has `fit` from 0 to 1, with freshness and risks kept apart | Mockup | Design changed, and the mockup changes. `fit` is stored from 0 to 1 and shown as a whole number from 0 to 100 ([13](13-engine-communities.md) §5.1). It is the only score, and the mockup shows freshness and risks apart from it |
| 8 | `Opportunities` | "Queued by a person, never by an agent." Chapter 13 has the supervisor queue a conversation at a fit of 0.7 or more | Decide | Mockup changes. The supervisor queues a conversation at a fit of 70 or more, or a person does |
| 9 | `Opportunities` | The reasons offered for a dismissal are not the six of chapter 13 | Mockup | Mockup changes |
| 10 | `AnswerPrompt`, `ProductAIAnswers` | "Add: it joins the next sample", and "Edit" on the prompt set. In the design a prompt is added to or retired in the draft of the next version, a wording is never edited, and a person releases the version (`sample.set_release`) | Mockup | Mockup changes |
| 11 | `Numbers`, `Insights` | The small-number rule is drawn as "50 a day", and the confidence words as Counted, Direction, Holds. Chapter 15 has 30 in a window and 100 in a base (§11.1), and Fact, Measured, Likely, Possible, Too few to tell (§12.2) | Mockup | Mockup changes for the thresholds: 15 §11.1 stands. Design changed for the words: the five stored levels are shown as a ladder of three rungs, Counted, Direction, Holds (15 §12.2) |
| 12 | `Insights` | Filters for New, Acted on and Set aside only. The states are `new`, `disputed`, `dismissed`, `acted`, `superseded` | Mockup: add Disputed | Mockup changes |
| 13 | `NumberLineage` | A member is shown to have changed a counting rule for one store. Metric definitions belong to the platform, and no operation changes one | Mockup | Mockup changes |
| 14 | `Lessons` | One lesson is shown changing the organization's own rule for a place. Chapter 21 §20 refuses a lesson that would change a rulebook override | Mockup | Mockup changes |
| 15 | `ApprovalDetail` | No place for an overridden flag. Chapter 23 §11 requires it above Approve, with who overrode it and why | Mockup | Mockup changes |
| 16 | `Draft` | Version 2 still waits in `Approvals` while version 3 exists, and "version 3 needs its own request". In [21](21-state-machines.md) §6, saving a new version cancels the open request | Decide. The mockup's rule lets a person approve the older text while a newer one exists | Design changed. Saving a newer version does not cancel an open request, which stays bound to its exact version and fingerprint (21 §6 and §8, 01 §3, 24 §7, 26 §6). The mockup adds the line that says a newer version exists. The owner is asked to confirm this (06 §3) |
| 17 | `Approvals` | The approver rule is three buttons on the page. `settings.approver_rule_set` is `DANGER` with `confirm`, for an Admin, on `Settings` | Mockup: show the rule and a link | Mockup changes |
| 18 | `Approvals` | "Show the call" opens `AccessLog` | Mockup: it opens `ShowTheCall` | Mockup changes |
| 19 | `Main` | "Take over" on a hand-off opens `Accounts`. The hand-off is taken on `BrowserSession` | Mockup | Mockup changes |
| 20 | The side menu | The menu item of two products opens their main surface tab, and only one product has a drawn `ProductOverview`. In §2 every product opens Overview | Mockup | Kept, as a shortcut of the mockups: the menu's product items open the surface that is drawn. In the app every product opens Overview (§2) |
| 21 | The side menu, `Knowledge`, `Lessons` | The menu is the same in both modes and always shows Agents, Runs and Knowledge, though [05](05-apps.md) §2 and the mockups' own `mode: power` mark them as Power | Mockup | Mockup changes, and it is done. The Agents group of the side menu shows in Power mode only, and Rulebook sits under Reach in both modes (§2.1) |
| 22 | The Campaigns tab | It opens one campaign. There is no drawn list, though `campaign.list` exists and a product has several | Mockup: add the switcher of §9.4, or a list | Kept, as a shortcut of the mockups: the campaign switcher that is already drawn stands for the list |
| 23 | The product tabs | Three of the six types are not drawn: browser extension, desktop software or plugin, appliance. The rule of §2.2 for them is derived from chapter 08 alone | Mockup: draw one, to test the rule | Kept, as a shortcut of the mockups: three product types are not drawn. The rule of §2.2 holds for them |
| 24 | `SignIn` | "30 days on a device you have used before, 12 hours on a new one." Chapter 24 §4 has 30 days, or 14 days unused | Mockup | Mockup changes |
| 25 | `SignIn` | The catalog places `org.create` on this screen. The mockup offers no such control and says an owner invites | Decide | Design changed. The catalog no longer places `org.create` on `SignIn` (20 §3). In the internal phase an organization is made with the `ops` tool, and the screen that would offer the line is not drawn (§7.1) |
| 26 | `Onboard1Register` | Each pasted link shows whether it was reached, before the product exists. No operation can do that (§13, row 2) | Design, or the mockup shows the rows after registering | Design changed. `product.links_check` checks the links before the product exists (§13, row 2) |
| 27 | `Onboard5Connect` | Drawn for a person who may connect. `connection.connect` and `runner.enroll_start` need an Admin, and the Member's view is not drawn | Mockup | Kept, as a shortcut of the mockups: the Member's view of the connect step is not drawn. §7.6 says what it shows |
| 28 | `Mailboxes` | "Resume at 5 a day." The design resumes at half the cap after a self-pause | Mockup | Design changed. After a self-pause a mailbox comes back one step lower on its ramp, so 8 a day becomes 5, as the mockup shows (14 §4.3, 21 §13) |
| 29 | `ProductSearch`, `Numbers` | "Run the audit" shows a cost on the button. `source.audit_start` is `WRITE` with no release, so nothing asks before the money is spent | Decide | Design changed. `source.audit_start` stays `WRITE` with no release, and [09](09-engine-search.md) §5.1 says why: the cost is an estimate taken from the product's budget, and a run that would pass its budget stops and says so |
| 30 | `ProductProfile`, `ProductAssets` | "Edit" on names and trademarks, and "Edit the script" on the capture plan, have no operation (§13, rows 8 and 3) | Design | Design changed. `fact.names_get` and `fact.names_set` for the names, `asset.capture_plan_get` and `asset.capture_plan_save` for the script (§13, rows 8 and 3) |
| 31 | `Main`, `Approvals`, `ProductStores`, `ProductAssets`, `ProductNumbers`, `Insights` | The store listing experiment is described in different ways: what the variants change, and a route chip that names an API where the kit's own world file says Browser | Mockup | Mockup changes, and it is done |
| 32 | `Approvals`, `ApprovalDetail`, `Calendar`, `Sequences`, `SequenceDetail`, `Mailboxes` | The email waves disagree across screens: the size of the first wave, which sequence waits and who asked for it, and one fingerprint shown for two different releases | Mockup | Mockup changes, and it is done |
| 33 | Phone | Eight phone screens are drawn. [05](05-apps.md) §1 has one route tree with three widths, so every address opens on a phone. The reduced "desktop only" form of §5 is this chapter's proposal and is not drawn | Decide | Design changed. Every address opens on a phone. A "Phone" line names the phone screen that is drawn, or says "single column, not drawn" (§5, [05](05-apps.md) §1) |
