# 18a — Screens: the product work

What each screen of the main app is: where it sits, who may open it, what each part shows and
which operation feeds it, what each button does, and how it behaves when there is nothing,
when something fails and when the reader is not allowed. The mockups in
[`mockups/`](../../mockups/README.md) show how a screen looks, and
[17-design-language.md](17-design-language.md) says why. This chapter says how it behaves.

**Status: Proposed**, for the owner to accept. A line marked **Decided** carries the number of
the decision in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.

The mockups hold 87 screens, 79 for a desktop window and 8 for a phone, 3 notice boards that
show the emails the platform sends, and 12 workflow diagrams. Part 1 (§1 to §6) is the app as
a whole. Part 2 (§7 to §12) is 45 of the screens, in six mockup groups. The sibling chapter
18b covers the other 42 screens, in six more groups (`agents`, `setup`, `agentnative`,
`admin`, `adminai`, `phone`), and the three notice boards. It follows the address scheme of §4.
Screens are called by their mockup names, such as `ApprovalDetail`. Operation names, effects, releases and lowest roles
are those of [20-operation-catalog.md](20-operation-catalog.md), which wins where a name
differs. Record states are those of [21-state-machines.md](21-state-machines.md).

How the platform works for days with no person is designed in
[28-running-alone.md](28-running-alone.md): standing approvals (**Decided**, D59), the
by-hand sites (D60), decisions that do not wait for ever (D61), sign-in codes (D62), "Runs
alone until", the weekly review and the notices that reach a person. Where a screen below
releases, waits or asks, it follows that chapter. The operations, states and events that
chapter adds (`standing.*`, `decision.*`, `weekly.*`, `queue.runway_get`,
`notification.snooze`) are written here as it names them.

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

The three notice boards (18b §3.7 to §3.9) have no shell. They are emails. The one button of
each opens an address of §4, under the person's sign-in.

## 2. Navigation of the main app  (Proposed, from `APP_NAV`, `TABS` and chapter 08)

### 2.1 The side menu

From `APP_NAV` in `mockups/build.py`. A number in brackets is a live count of the records in
that state. The Approvals count is magenta: a person's yes is asked. It counts requests in
`pending` only. What went out under a standing approval is never counted, and a proposed
standing approval is counted on the Standing tab of `Approvals`. Weekly review has no count:
on the person's review day it shows a dot until the review is closed.

| Group | Items, each named with the screen it opens |
|---|---|
| Work | Today (`Main`). Approvals (`Approvals`: requests in `pending`). Inbox (`Inbox`: threads in `needs_reading` or `needs_answer`). Calendar (`Calendar`). Chats (`Chats`). Weekly review (`WeeklyReview`) |
| Products | One item for each product, in its colour (`ProductOverview`). All products (`Products`) |
| Reach | Opportunities (`Opportunities`: conversations in `new`). Placements (`Placements`). Leads (`Leads`). Sequences (`Sequences`). Rulebook (`Rulebook`) |
| Measure | Numbers (`Numbers`). Insights (`Insights`: insights in `new`) |
| Agents, in Power mode only | Agents (`Agents`). Runs (`Runs`). Knowledge (`Knowledge`) |
| Setup | Connections (`Connections`). Accounts and browser (`Accounts`). Settings (`Settings`) |

The Agents group of the side menu shows in Power mode only. In Simple mode the way to it is
the "agents working" control of the top bar (§3). Rulebook sits under Reach in both modes.

A screen with no item of its own keeps its parent lit: `ApprovalDetail`, `StandingApprovals` and
`StandingApprovalDetail` under Approvals, `Draft` and `Brief` under Today, `SequenceDetail` and
`Mailboxes` under Sequences, `LeadDetail` under Leads, `NumberLineage` under Numbers, `Revision`
under Insights, `Lessons` under Knowledge.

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
| Search and command box | Opens the palette (`CommandPalette`), also on ⌘K. It finds records by words, lists screens, and lists every operation the person's role may call with its effect and release. A chosen operation shows a form made from its input schema, its cost where it has one, and the call a coding agent would make. Enter runs it: a `confirm` line first says what would happen and asks, a `person` line stores a request and opens it on `Approvals`, or releases the item and says under which standing approval when an active one covers it ([28](28-running-alone.md) §2.3), and a line no agent may call opens the screen where the person does it | `org.search`, `mcp.operation_list`, `mcp.operation_get` |
| Simple and Power | The person's own switch (**Decided**, D18). The choice is kept with the person, so it follows them to every device | `gui.prefs_get`, `gui.prefs_set` |
| Agents working | A dot and "3 agents working": agents with a run in `running`. "Agents idle" at zero. "Agents paused" or "Budget spent" when that is why nothing runs. It opens `Agents`, or `Control` when paused or spent. One item that waits for a person never shows here as a stop: the agents go on with every other item ([28](28-running-alone.md) §4) | `agent.list`, `budget.get` |
| Notifications | A bell. Its dot is magenta while a `stop` notice is open, a magenta outline for an unread `needs_you`, and quiet for `fyi` alone. It lists the last notices, each with its urgency chip (§5), what happens if nobody answers and when, who acted on it or left it, and a link to its record. A `stop` or a `needs_you` row offers "Leave it until" (`notification.snooze`). Then "Mark all read" and a link to `Notifications` | `notification.list`, `notification.read_mark`, `notification.snooze` |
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
| A collection is a plural noun. A record is the collection and its id | `/approvals`, `/approvals/:approval`. Standing approvals are at `/standing`, named as their operations are (`standing.*`) |
| What belongs to one product is under `/p/:product` | `:product` is the product's key, such as `mrfix`: lower case, unique in the organization, set at registration, never changed. It is the field `products.key` ([02-data-model.md](02-data-model.md) §4, [27-data-model-full.md](27-data-model-full.md) §3) |
| What a person reaches from the queue is at the top | A draft, an approval, a standing approval, a placement, a lead, a sequence and a run are not nested under a product or a campaign |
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
| `/standing`, `/standing/:standing` | `StandingApprovals`, `StandingApprovalDetail` |
| `/review` | `WeeklyReview` |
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
| A route, a text tier | A route chip with its line and name: API, Browser, By hand, Pull request. A tier tag: Brief only, Assisted draft, Draft ok. Both are read from the rulebook with the organization's override, and always carry the word. A by-hand place where an admin switched on "Let the platform post here as me" reads Browser and Draft ok for this organization, with "Posts as you" beside the chip ([28](28-running-alone.md) §3) |
| Runs alone until | The horizon ([17](17-design-language.md) §2): a level line from today to a date, with a tick for each day and a mark labelled "First stop". Over it stand the words "Runs alone until" and the date, and beside the mark what stops first, why, and what a person can do now to move it. All of it comes from `queue.runway_get`, which returns the streams, each product's date and the organization's two dates ([28](28-running-alone.md) §6). A stream is one kind of planned outward work of one product in one place, such as MrFix's email outreach. Its date is the earliest of: the end of the standing approval it runs under, the day its planned items run out of approvals, the day its budget runs out, the day a connection or a sign-in it needs will lapse, and a decision that keeps waiting and blocks it. A product has one line, to the earliest date among its running streams, and the mark at its end names the stream that stops. The organization has one line with two dates, always together: the mark stands on its first stop, the earliest date among its products, and the line goes on, thinner, to the latest of its products' dates: "Runs alone until Mon 1 Feb", then "First stop: Thu 14 Jan, MrFix's email outreach". A stream that has already stopped has no date: it is listed as stopped, with who it waits for. The mark turns magenta when the stop is under 2 days away. The word "runway" is never on a screen |
| An urgency | Three chips, always with the word ([17](17-design-language.md) §6). Stop, filled magenta: work has stopped, or will within 2 days (48 hours). Needs you, a magenta outline: a person's yes is asked. For your information, quiet: something went out by itself, was decided without the person, or came in. They are the urgencies `stop`, `needs_you` and `fyi` ([28](28-running-alone.md) §8.1). A row that someone left keeps its chip, greyed |
| What went out by itself | An item released under a standing approval is marked "Went out by itself" and names that standing approval, with a link to it. Its approval row has `kind = standing` and no person as decider. An item that was inside a scope and became a request instead is "Held for you", with the reason |
| A decision that waits | Beside the thing that waits: what the platform will do and when, from its `default_action` and `answer_by`, such as "Accepted on Sat 9 Jan at 09:00 if nobody answers". What is never decided that way reads "Waits for you". After a default: "Decided without you", the time, and Undo (`decision.undo`) for as long as it can be undone. An undone record waits for a person again and is not decided by default a second time ([28](28-running-alone.md) §4) |
| A thing someone left | "Left by Dana Reyes until Thu 14 Jan", on every screen that shows the thing. Until that date it does not nudge, and it stays as it is. Whoever may act on a `stop` or a `needs_you` notice sets it with "Leave it until" (`notification.snooze`), and ends it early by calling the same line with no date ([28](28-running-alone.md) §8.2) |
| Voice | A screen first says what runs by itself, then what the person may do. A headline is never a count of chores. What the person may do is offered, not owed: "Would move faster with you", never "Blocked on you" for work that blocks nothing ([17-design-language.md](17-design-language.md) §4.1) |
| A control the role may not use | Shown and disabled, with the role in words beside it: "Needs a member", "Needs an admin". If a call is refused all the same, the reason, what it needs and the next step from `refusal` appear beside the control |
| A screen the role may not open | A page with the screen's name, the role needed, and the organization's admins by name (`member.list`) |
| A block hidden by observability | A striped box in its place, from `placeholder`: "Hidden at your level: Summaries. Shown from Read." The rest reads as a whole. Only the platform raises a ceiling, so it says "ask SuperSEO support" |
| Loading | The frame and headings draw at once, and each part shows grey rows of its own shape until its read answers. Running work is read from the run, never from the button that started it, so a reload shows the same state |
| A read that fails | The part keeps its last data with its time and says "Could not refresh", with Retry. Other parts are not affected |
| A write that fails | Nothing changes. The reason appears beside the control. Retry sends the same idempotency key |
| A provider that failed | The part names the provider and the time, keeps the last reading with its date, and links to `Connections` |
| A pause | A line under the top bar says what is paused and by whom. Records keep their state. "Pause all outbound work" stops releases under standing approvals too |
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
| Work the page did not start | A run started by a supervisor or a coding agent shows as it happens, because it publishes to the same hub. So does an item that leaves under a standing approval |
| What changes with nobody there | The events `standing.proposed`, `standing.given`, `standing.released`, `standing.paused`, `standing.resumed`, `standing.ending_soon` and `standing.ended`, `decision.defaulted`, `runway.low`, and `notice.sent`, `notice.nudged`, `notice.escalated` and `notice.acted` refresh the parts that declare them: "Runs alone until", "Went out by itself", "Decided without you", the Standing tab and the bell |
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
- The same holds for a standing approval. An agent may propose one, make it stricter, pause
  it and end it. Giving, declining, renewing and resuming one are a person's own acts
  ([28](28-running-alone.md) §2.5).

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
| What the product is | A fixed text: the loop in six steps, and that nothing leaves in a person's name unless a person approved it, either that item or a standing approval the item is inside | The translation catalog |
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
belongs to no organization and holds no invitation sees "An owner invites you". Organizations can be created on `Products` via the organizations card (`org.create`).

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

**States:** Open questions do not block confirming, and they block no draft. Each open one names
the claim that drafts leave out until it is answered. After 5 days with no confirmation the
supervisor goes on and marks what rests on an open question. Nothing is confirmed by that: the
facts stay `proposed` ([21](21-state-machines.md) §2), and no fact is ever confirmed because
nobody answered ([28](28-running-alone.md) §4, **Decided**, D61). A newer version arrived while
the page was open: confirming is refused with `state`, and the page offers the new version.
Product already `planned`: the same parts, as a proposed new version beside the confirmed one.
No source could be read: only the type and "Read again".

**Agent in the page:** Screen `Onboard3Profile`, parameter `product`. Marks: `question-<id>`,
`fact-row-<id>`, `never-say-<id>`, `type`. The bar says "the profile of *product*, with what
needs your word". No platform agent holds `product.profile_confirm` or `fact.confirm`. A
coding agent may call either with `confirm: true` after telling the person.

**Opens:** `RunDetail`, `ProductProfile`, `Onboard2Learning`, `Onboard4Plan`.

**Phone:** Single column, not drawn. An open question is also a task, in the group "Would
move faster with you", and can be answered from `PhoneToday`.

### 7.5 The first plan — `Onboard4Plan`

**Path:** `/p/:product/setup/plan`. Bare page, step 4 of 5.

**For:** A person reads the first plan, item by item, sees which items the platform carries
out alone, and accepts or disputes each.

**Who:** Member. A Viewer reads it.

| Part | What it shows | Fed by |
|---|---|---|
| What the plan does by itself, and what it offers you | First, how much of the plan runs alone, by surface: the items the platform carries out with no person once step 5 is done. Then the optional work that only a person can do, in minutes a week and split by kind, the one-time work, and the agents' cost a day against the budget | `plan.get`, `budget.get` |
| Dates the plan is built around | The dated gates and readings | `plan.get` |
| Items, grouped by surface | For each: the reason with its evidence class, the route, the text tier, the gate, the lead time, and how it runs. "Runs alone": its route needs no yes for each item, or a standing approval can cover it, and the kind is named ([28](28-running-alone.md) §2.2). "A yes for each item": no standing approval can cover it. "Optional, by hand": the place wants the person's own post, and nothing waits on it | `plan.get` |
| If you do not answer | For each open item, when it is decided without the person and how: accepted at its `answer_by` time if it is inside the budget and needs no new connection. Otherwise "Waits for you" | `plan.get`, `decision.list` |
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
| Undo, on an item decided without you | `decision.undo` | W, none | The item is `proposed` again, and now waits for a person |
| Continue | | | `Onboard5Connect` |

**States:** Product `planning`: the Planner's run with its stage, and "You will be told".
`plan_proposed`: as above. `planned`: the same list with each item's state, and a link to
`ProductPlan`. An item that rests on an unanswered question says which. It is not held: its
drafts go without that claim. A disputed item never becomes a task. Planner run failed: the
reason and "Plan again" (`plan.replan`).
An item still open at its `answer_by` time is accepted by the platform, if it is inside the
budget and needs no new connection (**Decided**, D61). The wait is the organization's
`default_wait_hours`, 24 by default. The row then reads "Decided without you", with the time
and Undo. An item that costs beyond the budget or needs a new connection keeps waiting and
says so ([28](28-running-alone.md) §4).

**Agent in the page:** Screen `Onboard4Plan`, parameter `product`. Marks: `plan-item-<id>`,
`alone`, `effort`, `left-out-<id>`. The bar says "the first plan for *product*". An agent with
Operate may accept or dispute items for the person. It then shows the item it changed.

**Opens:** `Knowledge`, `Chats`, `ProductPlan`, `Onboard5Connect`.

**Phone:** Single column, not drawn.

### 7.6 Connect what the plan needs — `Onboard5Connect`

**Path:** `/p/:product/setup/connect`. Bare page, step 5 of 5.

**For:** A person connects the accounts the accepted items need, says how much the platform
should do alone, and starts the plan.

**Who:** Admin, because connecting is an admin's act. A Member sees every card with its
state and "Needs an admin", and may start the plan with what is connected. Giving or
declining a starter standing approval needs whoever may approve by the approver rule
(**Decided**, D45). Setting how an account's sign-in codes are entered needs an Admin.

| Part | What it shows | Fed by |
|---|---|---|
| What the plan needs | A card for each connection the accepted items need: its state, what it is for, exactly what it asks (read, write, send), and which items wait on it. One that nothing needs is marked optional | `connection.catalog`, `connection.list`, `plan.get` |
| A runner | The one-time code, the command to run on the machine, and its state | `runner.list` |
| Sign-in codes | For each connected account that signs in through the browser: how its codes are entered. By a hand-off to the person, from an authenticator secret kept in the vault, by the fixed rule that reads a code from the connected mailbox, or both of the last two. A code by SMS, a CAPTCHA, a device approval and a passkey prompt always go to the person (**Decided**, D62) | `account.list` |
| How much should the platform do alone? | The last part of onboarding. A card for each starter standing approval the supervisor proposes, one for each place and account the plan uses: its scope in one plain sentence, its kind, its caps, its end date 28 days from now, and three example drafts made under it, each with its checks. A by-hand place has no card: it says that its work is optional and blocks nothing. Nothing here is switched on without the person's yes | `standing.list`, `standing.get` |
| Ready to start | How many items can start today, and what each waiting item waits for. Then "Runs alone until *date*" and the first stop (§5), as it stands with what is connected and given | `plan.get`, `task.gate_check`, `queue.runway_get` |
| What happens after you start | The first runs, the first collection, the first thing that goes out by itself, the first request for a yes and the first weekly review, with dates | `queue.calendar` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Connect, Grant, Continue on your server | `connection.connect` | W, none, Admin. Agents never (**Decided**, D34) | The provider's consent page, then the card as `connecting` and `healthy` |
| Make a code, for a runner | `runner.enroll_start` | W, none, Admin. Agents never. Needs a fresh sign-in | The code with its count-down. The card turns to "enrolled" when the runner calls |
| Manage | | | `Connections` |
| Connect anyway, on an optional card | `connection.connect` | As above | As above |
| Set how codes are entered, on an account | `account.code_source_set`, with `none`, `authenticator`, `mailbox_rule` or `both` | D, confirm, Admin. Agents never | The account reads "Codes: hand-off", "Codes: authenticator", "Codes: mailbox rule" or both. An authenticator secret (`totp_seed`) is entered into its write-only field on `Accounts` (`browser.vault_set`). The same control is on `Accounts` |
| Read and give, on a starter standing approval | | | `StandingApprovalDetail`, where it is given (`standing.give`: D, confirm, agents never) |
| Not now, on a starter | `standing.decline`, with a reason | W, none. Agents never | The card reads "Declined". Each item of that place then waits for its own yes |
| Start the plan | No operation of its own: the accepted items already run | | `ProductOverview`. The supervisor makes the first tasks |

**States:** A connection `degraded` or `lost`: the reason and "Reconnect"
(`connection.reconnect`, agents never). A secret field is write-only and shows only that a
value is stored. Nothing connected: the plan can still start, and the card says which items
wait. The provider refused consent: what it said, on the card.
No starter given: onboarding still finishes. Every item that leaves then waits for its own
yes, "Runs alone until" names the first request as the first stop, and the platform works
as it does for any organization with no standing approval ([28](28-running-alone.md) §9). A
starter whose account is not connected yet is shown disabled, and names the card it waits
for. A starter may be proposed and given for an account that was never used. Under a
starter too, the first use of a newly connected account needs a yes for that one item
([28](28-running-alone.md) §2.2 and §2.3), so the first item of each place arrives as an
ordinary request, and the starter applies from the second item on. A starter is never given by default: one that nobody answers stays
`proposed`.

**Agent in the page:** Screen `Onboard5Connect`, parameter `product`. Marks:
`connection-<provider>`, `runner`, `code-source-<account>`, `standing-<id>`, `ready`. The
bar says "what to connect for *product*". An agent may bring the person here and outline a
card. It can never connect, and never reads a secret field or the one-time code. It may
propose a starter standing approval (`standing.propose`). It can never give or decline one,
and never sets where a code comes from.

**Opens:** `Connections`, `Accounts`, `StandingApprovalDetail`, `StandingApprovals`,
`ProductOverview`.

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
| Runs alone until | The product's date and its first stop (§5) | `queue.runway_get` |
| This week | The count of tasks, how many go out by themselves, how many would move faster with the person, and the first three with their route | `queue.get` |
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

Eleven screens. Eight are for the day: Today, the approvals, the two editors, the inbox, the
calendar and the chats. Three are for the week: the weekly review and the two screens of
standing approvals. A day on which nobody opens any of them is a normal day. The platform
goes on inside its standing approvals, stops itself when something is wrong, and reaches
the person when it needs them ([28-running-alone.md](28-running-alone.md)).

### 8.1 Today — `Main`

**Path:** `/today`. Query: `group` (`approve`, `by_hand`, `unblock`), `product`.

**For:** A person sees until when the platform runs alone and what stops first, what went
out by itself, and what would move faster with them.

**Who:** Viewer reads. Acting on a task needs a Member.

The parts are in this order ([28](28-running-alone.md) §7).

| Part | What it shows | Fed by |
|---|---|---|
| Title | "Runs alone until *date*", for the organization: "Runs alone until Mon 1 Feb". Never a count of things to do, and no total of minutes | `queue.runway_get` |
| Runs alone until | The horizon of §5 for the organization, with its mark: "First stop: Thu 14 Jan, MrFix's email outreach", why, and the one thing a person can do now to move it. Then a horizon for each product, with its own date and the stream that stops then. What has stopped already comes first, with the Stop chip and who it waits for: a standing approval that paused itself with its trip, a mailbox that paused itself, a hand-off that waits, a connection or a sign-in that was lost, all outbound work paused. A thing someone left says who left it and until when | `queue.runway_get`, `notification.list`, `standing.list`, `browser.handoff_list` |
| Went out by itself | What left under standing approvals yesterday, and the count since the last weekly review: each item with its place, its route, the standing approval it left under and whether it was seen live. An item that has not left yet, inside its hold or behind a full cap, reads "Leaves at 14:20", with Stop. Under it, what a person approved or posted themselves. Then "Held for you": items that were inside a scope and became a request, each with why | `standing.list`, then `standing.release_list` for each active one, `placement.list`, `approval.list` |
| The queue: would move faster with you | What would move faster with the person, in three groups. None of them stops the rest. Approve: requests that no standing approval covers, each with why it waits. Post by hand (optional): places that want a person's own words, with the thread as outside text, the points to make and the pacing left. Would move faster with you: hand-offs, open questions, and things only the person can finish, such as a merge. Each row has its route, text tier and minutes | `queue.get`, `browser.handoff_list` |
| Decided without you | Decisions the platform took by default since yesterday, each with Undo while it can be undone. Then those it will take next, each with when | `decision.list` |
| Four figures | One figure for each surface in use, each with its change, source and date. The share in AI answers is a sounding | `metric.query`, `sample.share` |
| Agents at work | Each running agent with what it does and for how long | `agent.list` |
| This week | The next dated things, with what goes out by itself marked | `queue.calendar` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| The one thing to do, on a stop | | | The screen where it is done: `StandingApprovalDetail` to resume or renew, `ApprovalDetail`, `Mailboxes`, `Connections`, `BrowserSession` or `Control` |
| Leave it until | `notification.snooze`, with a date | W, none | The nudges stop until that date. The thing stays as it is, and every screen that shows it says who left it and until when |
| Undo, on a decision taken without you | `decision.undo` | W, none | The record is as it stood before. It waits for a person again and is not decided by default a second time. Refused with `state` once it can no longer be undone |
| Stop, on an item that has not left yet | `approval.cancel` | W, none | The item does not leave. It waits for a yes instead |
| Start the queue | | | The first task's screen with `walk=queue` |
| Review | | | `ApprovalDetail`, or `Draft` |
| Open the thread | | | The outside page in a new tab. The app posts nothing |
| Write it here first | | | `Draft` |
| I posted it | `placement.record`, with the address | W, none | The row leaves. The placement is `recorded` and a live check follows |
| Skip | `task.skip`, with a reason | W, none | The row leaves. The supervisor reads the reason |
| Remind me | `task.snooze` | W, none | The row returns at the time chosen |
| Read the brief | | | `Brief` |
| Take over | | | `BrowserSession`, where the person takes the keyboard |
| Answer | `product.question_answer`, or a reply in `Chats` | W, none | The question closes. Drafts written from now on may make the claim. The ones written meanwhile went on without it |
| Prepare again | `queue.refresh` | W, none | The queue as the supervisors rebuild it |
| All that went out by itself | | | `StandingApprovals` |
| Weekly review | | | `WeeklyReview` |

**States:** An empty queue is the normal state of a day: the title and "Runs alone until"
stand as they are, with one sentence and what the agents are doing. No standing approval
given yet: "Runs alone until" names the first request as the first stop, the proposed
standing approvals are offered, and every item waits for its own yes as before
([28](28-running-alone.md) §9). A stop under 2 days away: the mark is magenta, and a `stop`
notice that names the stream has gone out (`runway.low`).
A task that is `held` names its gate and is not counted in the minutes. A by-hand task past
its window is `not_posted` and says so: it blocked nothing, and the supervisor planned
around it. A hand-off that nobody took in 60 minutes closed its session. Its row says the
task is tried again later, and after the third time that it waits for the person. An open
question holds no draft: its row names the drafts that went on without the claim. A venue
with no pacing left shows the limit, and its task moves to the day it frees. A standing
approval whose cap is full moves the item to tomorrow and asks nobody. A new organization:
"Register a product".

**Agent in the page:** Screen `Main`. Marks: `runs-alone`, `first-stop`, `went-out`,
`decided-<id>`, `task-<id>`, `queue-<group>`, `figure-<metric>`. The bar says "what runs
alone today".

**Opens:** `Calendar`, `ApprovalDetail`, `Draft`, `Brief`, `BrowserSession`, `Chats`,
`Agents`, `Placements`, `WeeklyReview`, `StandingApprovals`, `StandingApprovalDetail`,
`Mailboxes`, `Connections`, `Control`.

**Phone:** `PhoneToday`.

### 8.2 Approvals — `Approvals`

**Path:** `/approvals`. Query: `state` (`pending` by default, `approved`, `sent_back`,
`expired`), `product`. The Standing tab is the address `/standing` (§8.10).

**For:** A person sees every request that waits for a yes, with the exact thing each would
send and why it did not go out by itself.

**Who:** Viewer reads. Approve and Send back need a Member whom the organization's approver
rule allows (**Decided**, D45). A person the rule leaves out sees both disabled, with the
rule in words.

A request is here for one of two reasons: no standing approval covers the item, or one does
and the item did not pass ([28](28-running-alone.md) §2.3). What passed went out by itself
and is in the history.

| Part | What it shows | Fed by |
|---|---|---|
| State tabs | Waiting, Approved, Sent back, Expired, each with a count for the window. Then Standing, which opens `StandingApprovals`, with the count of active ones and, in magenta, of proposed ones | `approval.list`, `standing.list` |
| A card for each request | Title, product, campaign, route, text tier, when it expires. The payload itself, or its first part with the counts of the rest. Who asked, when, the account it leaves from, when it goes, the caps, the fingerprint, the checks. Why it waits, in one line, from `waits_because` ([21](21-state-machines.md) §8.1): no standing approval covers it, its standing approval is paused, a check flagged, the second reader disagreed, the text was written by a coding agent, a breakpoint matched, a pause is on, or it is of a kind that always needs a yes for the item | `approval.list`, `approval.get` |
| A standing approval for requests like this | On a request that no standing approval covers and whose kind one can cover ([28](28-running-alone.md) §2.2): the proposed standing approval, with its scope in one sentence, or the offer to propose one | `standing.list` |
| Who may approve | The rule in force | `settings.get` |
| If you approve all | What would go out on which day | `queue.calendar` |
| What a yes is bound to | The text, the list, the account, the caps and the dates. A yes here is for this one item | Fixed |
| What the agent got back | The answer a coding agent received when it asked: `pending_approval`, or `released` with `released_under` where an active standing approval covered the item | `approval.get` |
| The last decisions | Who decided what and when, and what came of it. A row of kind `standing` has no person: it reads "Went out under *standing approval*", with a link to it and what the second reader said. One that has not left yet, inside its hold or behind a full cap, reads "Leaves at 14:20", with Stop | `approval.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Approve | `approval.give`, with the hash shown | D, confirm. Agents never | The card says "Approved", then "Sent" with a link to the placement or the sequence |
| Send back | `approval.send_back`, with a note | W, none. Agents never | The card moves to Sent back. The one who asked gets the note |
| Withdraw | `approval.cancel` | W, none | The card leaves. The draft is `ready` again |
| Stop, on an item released under a standing approval that has not left yet | `approval.cancel` | W, none | The item does not leave. It waits for a yes instead |
| Review in order | | | `ApprovalDetail` with `walk=approvals` |
| Open all of it | | | `ApprovalDetail`, or `Draft` for a single text |
| Give a standing approval for requests like this | `standing.propose`, where none is proposed for the scope yet | W, none | `StandingApprovalDetail` for the proposal, with `approval` set to this request, so that page also offers "Approve only this one" |
| Standing | | | `StandingApprovals` |
| Leave it until | `notification.snooze`, with a date | W, none | The request stops nudging until that date. It still expires on its day |
| Change, on the rule | | | Opens `Settings` (where `settings.approver_rule_set` lives; settled in §14 row 17) |
| Approve from your phone | | | `Notifications` |

**States:** By request state. `pending`: it is in every digest while it waits, and gets one
nudge 24 hours before it expires ([28](28-running-alone.md) §8.1). A request for one item is
never decided without the person. It expires after 7 days, or the time set with
`settings.approval_expiry_set`.
`approved`: waits for its time, with "use by". `used`: sent. `sent_back`, `expired`,
`cancelled`. `void`: at sending, the payload built again did not match the yes. Nothing was
sent, and the card says so.
A row of kind `standing` is written by code when the release step releases an item under a
standing approval. It is born `approved`, was never `pending`, carries the item's own
fingerprint, and is listed under Approved with "Went out by itself". A request that waited
is closed as `cancelled`, with the reason "released under a standing approval", when a
standing approval that covers it is given or resumed and the item then passes.
Nothing waiting: one sentence, what went out by itself since yesterday, and the last
decisions. A card is never a summary: a payload too long for the card says how much more
there is.

**Agent in the page:** Screen `Approvals`. Marks: `approval-<id>`, `why-<id>`,
`tab-standing`, `approver-rule`. The bar says "what waits for your yes". An agent cannot
press Approve or Send back. It may propose a standing approval and bring the person to it.

**Opens:** `ApprovalDetail`, `StandingApprovals`, `StandingApprovalDetail`, `Draft`,
`ProductStores`, `Campaign`, `Calendar`, `Settings`, `Notifications`, `AccessLog`, `Inbox`.

**Phone:** `PhoneApproval`.

### 8.3 One request — `ApprovalDetail`

**Path:** `/approvals/:approval`. Query: `walk`.

**For:** A person reads exactly what would go out, and approves it or sends it back.

**Who:** As `Approvals`.

| Part | What it shows | Fed by |
|---|---|---|
| Header | Where this request is in the list, when it was asked, when it expires, its state | `approval.get` |
| Why this waits for you | One sentence, from `waits_because`: no standing approval covers it, its standing approval is paused, a check flagged, the second reader disagreed and why, the text was written by a coding agent, a breakpoint matched, a pause is on, or it is of a kind that always needs a yes for the item ([28](28-running-alone.md) §2.2 and §2.3). Where a standing approval is proposed for requests like this, its scope in one sentence | `approval.get`, `standing.list` |
| What the yes is bound to | The fingerprint and what it covers. This one item, and nothing after it | `approval.get` |
| The payload | A sequence: every step as the first recipient gets it, the waits, what stops it, every recipient with the public fact used for them, and the emails a day. A post or a reply: the whole text as it will appear. A listing: before and after | `approval.get`, `outreach.sequence_preview` |
| Who asked | The agent or person, the run, the campaign | `approval.get`, `run.get` |
| Caps, dates, account | Pacing and the health of the account or mailbox it leaves from | `approval.get`, `outreach.mailbox_get`, `account.get` |
| The eight checks | Each with its result. An overridden flag is shown above the buttons, with who overrode it and why ([23](23-guardrail-catalog.md) §11). Under them, where it ran, the second reader's result: "8 of 8, and the second reader agreed", or that it disagreed and why. The second reader runs only on an item that a standing approval's scope covers. It is not a ninth check, and the count stays "8 of 8" ([28](28-running-alone.md) §2.3) | `draft.get`, `approval.get` |
| After you approve | What happens and when | `approval.get` |
| If nobody answers | That a request for one item is never decided without the person. It expires on its day, and one nudge goes out 24 hours before | `approval.get` |
| Since it was asked | Anything that changed. A newer version of the draft is named here, with who made it and whether it passed its checks. The request stays bound to its own version and fingerprint | `event.list`, `draft.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Approve | `approval.give`, with the hash shown | D, confirm. Agents never | A dialog that names the person and the fingerprint. Then "Approved", and in a walk the next request. Where a standing approval is proposed for requests like this, the button reads "Approve only this one" |
| Give a standing approval for requests like this | `standing.propose`, where none is proposed for the scope yet | W, none | `StandingApprovalDetail`, with `approval` set to this request. It is given there, never here |
| Send back with a note | `approval.send_back` | W, none. Agents never | "Sent back". The note goes to the one who asked |
| Leave it until | `notification.snooze`, with a date | W, none | The request stops nudging until that date. It still expires on its day |
| Withdraw | `approval.cancel` | W, none | `Approvals` |
| Show work | | | `RunDetail` |

**States:** `pending`: as above. `approved`, `used`, `sent_back`, `expired`, `cancelled`:
the buttons give way to what happened, by whom and when. `void`: nothing was sent, and the
page says what differed. Approve is refused with `state` when the hash no longer
matches, with `expired` after the last day, and with `role` when the rule leaves the person
out. The account or mailbox is paused or needs reconnecting: approving is allowed, and the
page says the send waits. A standing approval that covers the item was given or resumed
while the request was open, and the item passed under it: the request is `cancelled` with
the reason "released under a standing approval", and the buttons give way to "Went out
under *standing approval*".

**Agent in the page:** Screen `ApprovalDetail`, parameter `approval`. It is the screen that
every `person` line names in `show` for its result. Marks: `payload`, `fingerprint`, `recipient-<id>`, `check-<n>`,
`second-reader`, `why`, `changes`. The bar says "the request that waits for your yes". A
mark never presses a button. While the dialog is open, a `show` is `held`.

**Opens:** `Approvals`, `StandingApprovalDetail`, `StandingApprovals`, `Draft`, `RunDetail`,
`Campaign`, `Leads`, `Mailboxes`, `Inbox`.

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
| The eight checks | In order, each with its result and the version it ran on. Under them, where it ran, the second reader's result ([28](28-running-alone.md) §2.3) | `draft.get` |
| The venue | Route, text tier, rules, pacing left, the account | `venue.get`, `account.get` |
| The link it carries | The tagged link and where its clicks will show | `link.get` |
| When you request approval | What would be bound and when it would go. Where an active standing approval covers this text: that it leaves by itself once the eight checks pass and the second reader agrees, and under which one. Otherwise why none covers it | `draft.get`, `standing.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Save, Remove the phrase, Use this instead, Restore | `draft.save` | W, none | A new version by the person. The checks run on it |
| Add the fact | `fact.propose`, then `fact.confirm` | W, none, then D, confirm | The fact is on the sheet and the checks run again |
| Run again | `draft.recheck` | W, none | Each check's new result |
| Override, on a flag that allows it | `draft.check_override`, with a reason | D, confirm | The flag is `overridden`. The reason shows on the request. A text with an overridden check never leaves under a standing approval: it becomes a request |
| Request approval | `approval.request` | D, person | The draft is `waiting_approval`, with a link to its request. An open request for an older version is withdrawn. Where an active standing approval covers the text and it passes ([28](28-running-alone.md) §2.3), the answer is `released` with `released_under`: the draft is `sent` and names the standing approval |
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
overridden. On a venue of tier Brief only this address opens `Brief`. A draft that rests on
an open question was written without the claim, and its state line says which question
([28](28-running-alone.md) §4).

**Agent in the page:** Screen `Draft`, parameters `draft`, `version`. It is the screen that
`draft.save` names in `show` for its result. Marks: `text`, `flag-<id>`, `check-<n>`, `version-<n>`, `preview`. The bar
says "the draft for *venue*". An unsaved edit holds every `show`, which is the usual case
here.

**Opens:** `RunDetail`, `Chats`, `ApprovalDetail`, `StandingApprovalDetail`, `VenueDetail`,
`ProductProfile`, `ProductNumbers`, `Placements`.

**Phone:** Single column, not drawn. The text is read on `PhoneApproval`.

### 8.5 A brief — `Brief`

**Path:** `/briefs/:draft`. Query: `walk`.

**For:** A person gets what they need to write and post a text themselves, where the place
wants no drafted text. This work is optional: nothing waits on it.

**Who:** Viewer reads. The actions need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Optional | That this post is the person's own and blocks nothing. If nobody posts, the task ends as `not_posted` and the supervisor plans around it. On Reddit, Hacker News, X replies and Product Hunt: a link to the place's rules, where an admin may switch on "Let the platform post here as me" ([28](28-running-alone.md) §3, **Decided**, D60) | `task.get`, `venue.get` |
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
still the person's own act. The window passed: `not_posted`, with the next window. It
blocked nothing, and the supervisor planned around it. The
person's text is an unsaved edit: leaving asks first. Already posted: the page shows the
placement. Where "Posts as you" is on for the place, the task has a draft, and this address
opens `Draft`.

**Agent in the page:** Screen `Brief`, parameter `draft`. Marks: `gate-<n>`, `fact-<id>`,
`window`, `rules`. The bar says "the brief for *venue*". No intent types into "Your words".

**Opens:** `Chats`, `ProductProfile`, `Calendar`, `VenueDetail`, `RunDetail`, `Placements`.

**Phone:** `PhonePostByHand`.

### 8.6 Inbox — `Inbox`

**Path:** `/inbox`, `/inbox/:thread`. Query: `kind`, `state`, `product`.

**For:** A person reads the replies that need them and releases the answers that no standing
approval covers.

**Who:** Viewer reads. Answering needs a Member, and a person's release follows the approver
rule. An answer inside a standing approval of kind `email_answer` leaves by itself.

| Part | What it shows | Fed by |
|---|---|---|
| Mailboxes | Each mailbox and when it was last read | `outreach.mailbox_list` |
| Kinds | A filter for each reply kind (`interested`, `not_now`, `unsubscribe`, `bounce`, `out_of_office`), plus complaint (`reply_detail: 'complaint'` / `is_complaint`) and hostile (`is_hostile`) booleans, with counts | `thread.list` |
| Threads | Grouped by state: needs your reading, needs an answer, answer waiting | `thread.list` |
| Handled without you | Unsubscribes, bounces and out-of-office replies, with what was done. And the answers that went out by themselves under a standing approval of kind `email_answer`, which names the kinds of reply it covers, such as "not now" or a question the fact sheet answers, and never "interested", a complaint or a hostile message. Each with the text that left | `thread.list`, `suppression.list`, `standing.release_list` |
| The open thread | Each message as text from outside. Our own earlier steps, folded. The lead | `thread.get`, `lead.get` |
| The kind | What the Sorter read it as, and how sure | `thread.get` |
| The drafted answer | The text, its checks, and its cost. Whether it leaves by itself: the standing approval that covers this kind of reply, or the reason none does. An answer to a complaint or a hostile message always waits for a person | `thread.get`, `draft.get`, `standing.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| A kind button | `thread.kind_set` | W, none | The kind changes. The sequence stops or goes on as the kind says |
| Edit | `thread.reply_draft` | W, none | A new version, checked |
| Approve and send | `thread.reply_send`, then the person's own `approval.give` | D, person, then D, confirm. Agents never give it | One dialog with the text and the fingerprint. The thread is `answer_waiting`, then `handled`. Where the kind of the reply is inside an active standing approval, `thread.reply_send` answers `released` with `released_under`, and no yes is asked |
| Not interested | `thread.kind_set`, then `thread.close` | W, none | The thread leaves. The lead is closed |
| Lead | | | `LeadDetail` |

**States:** By thread state. `needs_reading`: the Sorter was under 0.7 sure, so there is no
drafted answer until a person names the kind. `needs_answer`. `answer_waiting`: only the
approval is left, and it is never given by default. `handled`, `closed`. A mailbox that
needs reconnecting or paused itself: a line at the top, and sends wait. A mailbox that
paused itself also pauses the standing approvals that send from it (trip `mail_health`). A
reply the Sorter marks as a complaint or as hostile, to something a standing approval
released, pauses that standing approval (trip `complaint`), and the thread says so. No
mailbox connected: one sentence and a link to `Connections`.

**Agent in the page:** Screen `Inbox`, parameter `thread`. Marks: `thread-<id>`,
`message-<id>`, `reply`. The bar says "a reply that needs you". Reading returns each message
labelled as data.

**Opens:** `Mailboxes`, `Leads`, `LeadDetail`, `RunDetail`, `StandingApprovalDetail`.

**Phone:** `PhoneInbox` and `PhoneReply`.

### 8.7 Calendar — `Calendar`

**Path:** `/calendar`. Query: `view` (`month`, `week`, `list`), `from`, `product`.

**For:** A person sees what goes out when and what of it goes out by itself, what each date
depends on, and where there is room.

**Who:** Viewer reads. Moving a task needs a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The grid | Each day's tasks, releases, readings and gates, with the product's colour and name. What goes out by itself is drawn apart from what waits for a yes, and names its standing approval. The day each standing approval ends is marked, and so is the time a waiting decision is taken without the person | `queue.calendar`, `standing.list`, `decision.list` |
| Runs alone until | The horizon of §5, laid over the grid. The mark "First stop" stands on its day, with the reason, and the line goes on to the day the whole runs until. After its stop, a planned item of the work that stopped reads "Waits for a yes" | `queue.runway_get` |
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
| The end of a standing approval, or the first stop | | | `StandingApprovalDetail`, where it is renewed, or the screen where the stop is moved |
| Month, Week, List, Today | | | The other view |

**States:** An empty week says so and links to `ProductPlan`. A held task shows its gate. A
past task that did not go out is `not_posted`: a by-hand one blocked nothing. A day on which
a standing approval's cap is full shows the items moved to the next day. No standing
approval is active: every outward item reads "Waits for a yes", and the first of them is the
first stop. Moving never depends on dragging: the menu does the same.

**Agent in the page:** Screen `Calendar`. Marks: `day-<date>`, `task-<id>`, `gate-<id>`,
`standing-<id>`, `first-stop`. The bar says "the week".

**Opens:** `Main`, `Approvals`, `ApprovalDetail`, `StandingApprovalDetail`, `WeeklyReview`,
`Draft`, `Brief`, `ProductAIAnswers`, `ProductProfile`, `ProductPlan`.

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
| What agents asked you | Open questions. None of them holds a draft: each names the drafts that go without the claim until it is answered | `task.list` |
| The thread | The messages. Under an agent's message: what it did, in how long, at what cost, and the records it changed | `chat.thread_get` |
| What this thread has loaded | The fact sheet, the never-say list, the runs it read | `chat.thread_get` |
| Notes | What the agent keeps in working memory from here | `agent.note_list` |
| What it may do from a chat | The autonomy in force, and the standing approvals in force. An agent may propose a standing approval from a chat. It shows as a card with its scope in one sentence. No chat gives one | `settings.get`, `standing.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| New thread | `chat.thread_open` | W, none | An empty thread |
| Send, or a suggested answer | `chat.send` | W, none | The reply as it is written, then what it did |
| Stop | `run.stop` | D, confirm | The reply ends where it is |
| Confirm, on a fact the agent proposed | `fact.confirm` | D, confirm | The fact is on the sheet. Drafts written from now on may state it. The ones written meanwhile went on without the claim |
| Read and give, on a standing approval the agent proposed | | | `StandingApprovalDetail` |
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

**Opens:** `RunDetail`, `Draft`, `ProductProfile`, `ProductPlan`, `StandingApprovalDetail`.

**Phone:** Single column, not drawn.

### 8.9 Weekly review — `WeeklyReview`

**Path:** `/review`. Query: `week`, the first day of the week under review. Without it, the
week that ended before the person's last review day.

**For:** A person sets the course for the week in one sitting of about 15 minutes: reads
what went out by itself, takes back what they would have decided otherwise, renews or gives
standing approvals, and sees until when the platform then runs alone.

**Who:** Viewer reads. Undo, answering, pausing and closing need a Member. Renew, Decline
and the giving of a standing approval need whoever may approve by the approver rule
(**Decided**, D45).

The parts are in this order, and the page is read from top to bottom
([28](28-running-alone.md) §7).

| Part | What it shows | Fed by |
|---|---|---|
| Header | The week covered, the person's review day, and whether the person's own review of this week is open or was closed, when and in how many minutes. Under it, the horizon of §5 as it stands before the review | `weekly.get`, `queue.runway_get` |
| 1. Went out by itself | Every item that left under a standing approval in the week, listed: place, product, route, the standing approval, and whether it was seen live. Three of them, chosen by `weekly.get`, are opened for a closer look: the whole text, its checks, and "8 of 8, and the second reader agreed". Then "Held for you": the items that became a request instead, each with why | `weekly.get`, `standing.release_list` |
| 2. How it did | What the week's placements and emails brought: visits, replies and conversations, each with its source and date, by the small-number rule of §5. What was removed, and any complaint | `weekly.get`, `metric.query`, `placement.list` |
| 3. Decided without you | Each decision the platform took by default in the week: what it was, when, and what it changed. Each with Undo while it can still be undone | `decision.list` |
| 4. Standing approvals | Those that end soon, each with what it did and Renew. Those that paused themselves, each with its trip, and who left it until when. New ones proposed, each with its scope in one sentence, who asks and why, with Give and Decline | `weekly.get`, `standing.list` |
| 5. Open questions | Each question about a fact, with the drafts that went on without the claim | `weekly.get`, `product.profile_get` |
| 6. Only you can do | Optional things: by-hand posts with their briefs, a hand-off that waits, a merge that stays with the person. None of them stops the rest | `queue.get` |
| 7. After this review | The horizon of §5: "Runs alone until *date*" and the first stop, for the organization and for each product, as they stand with what was just decided. The line moves as the person renews, gives and answers | `queue.runway_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Open, on an item that went out | | | Its text, checks and live check in place. "All of it" opens `Placements` |
| Pause this standing approval, on an item that should not have gone out | `standing.pause` | W, none | `paused`. Nothing more leaves under it until a person resumes it. What already left stays |
| Undo | `decision.undo` | W, none | The record is as it stood before. It waits for a person again and is not decided by default a second time. Refused with `state` once it can no longer be undone |
| Renew | `standing.renew`, with the new end date | D, confirm. Agents never | A dialog names the person, the scope and the new end date: 28 days on by default, 90 at most. Then the row says until when |
| Give | | | `StandingApprovalDetail`, where the scope and the three examples are read and it is given (`standing.give`: D, confirm, agents never) |
| Decline | `standing.decline`, with a reason | W, none. Agents never | `declined`. The supervisor reads the reason. Each item of that scope keeps waiting for its own yes |
| Resume, on one that paused itself | | | `StandingApprovalDetail`, which shows the trip first (`standing.resume`: D, confirm, agents never) |
| Leave it until | `notification.snooze`, with a date | W, none | Its notices stop nudging until that date. It stays as it is, and the row says who left it and until when |
| Answer, on a question | `product.question_answer` | W, none | The question closes. Drafts written from now on may make the claim |
| Read the brief, on a by-hand post | | | `Brief` |
| Close the review | `weekly.close` | W, none | The person's review of this week is closed, with the time and the minutes it took. "Runs alone until *date*" is its last line |
| Change my review day | | | `Notifications`, where the day is set with `notification.schedule_set`. Monday by default |

**States:** A review belongs to the person who reads it: each person closes their own. Open:
the person's review day came and they have not closed it. The parts are as above, and the
menu item shows its dot. Closed: the same parts, with when it was closed and in how many
minutes. Closing records that the week was read. It decides nothing, and every control still
works, because each is its own operation. Not opened: the digest of the review day carried
the button "Start the review, about 15 minutes" (`EmailDigest`, 18b §3.9). A review that
nobody opens stops nothing, and nothing is decided by leaving it unread: each waiting
decision follows its own `answer_by` (§5). It stays reachable with `week`. The first week:
what there is so far, and the date of the first full review. Nothing went out by itself: one
sentence on why, such as no standing approval being active, and the proposed ones. A
standing approval that ends within 3 days comes first in part 4, with the Needs you chip. It
is never renewed by default: it ends, and what it covered then waits for a yes for each
item. Renew and Decline are refused with `role` where the approver rule leaves the person
out, and are shown disabled, with the rule in words.

**Agent in the page:** Screen `WeeklyReview`, parameter `week`. Marks: `went-out`,
`release-<id>`, `how-it-did`, `decided-<id>`, `standing-<id>`, `question-<id>`,
`only-you-<id>`, `runs-alone`. The bar says "the week, and until when it runs alone". An
agent can bring the person here and outline a row. It may pause a standing approval. It can
never give, decline, renew or resume one, and a mark never presses a button.

**Opens:** `StandingApprovalDetail`, `StandingApprovals`, `Placements`, `Approvals`, `Brief`,
`Revision`, `Lessons`, `ProductPlan`, `ProductProfile`, `BrowserSession`, `Notifications`,
`Main`.

**Phone:** Single column, not drawn. The digest of the review day opens it.

### 8.10 Standing approvals — `StandingApprovals`

**Path:** `/standing`. Query: `state` (`active` by default, `proposed`, `paused`, `ended`,
`declined`), `product`. It is the Standing tab of `Approvals`, and keeps Approvals lit in
the menu. `declined` opens the Ended tab, filtered.

**For:** A person sees every standing approval: what each lets out by itself, what it has
done, when it ends, and which one stopped itself.

**Who:** Viewer reads. Proposing one, making one stricter, pausing and ending need a Member.
Giving, declining, renewing and resuming need whoever may approve by the approver rule
(**Decided**, D45), and are never an agent's.

A standing approval is a record a person gives once (**Decided**, D59). It says: for this
product, in this place, from this account, this kind of text may go out by itself, inside
these caps, until this date ([28](28-running-alone.md) §2.1).

| Part | What it shows | Fed by |
|---|---|---|
| State tabs | Active, Proposed, Paused and Ended, each with a count. A declined proposal is listed under Ended, with its reason. Beside them, the tabs of `Approvals` | `standing.list` |
| A card for each standing approval | Its scope in one plain sentence: the product, the place, the account, the route, the kind and the kinds of text. Its caps for a day and a week, and how much of each is used. Its budget and what is spent. Who gave it and when, and its end date. How many items left under it, and how many were held for a person. On a paused one: the trip, the time, and who left it until when. On a proposed one: who asks and why | `standing.list`, `standing.get` |
| What one can cover | The closed list of eight kinds, in plain words: posts through an official API where the text tier is Draft ok (`post_api`), replies in threads through an official API (`reply_api`), replies to store reviews by star range (`review_reply`), first emails and their follow-ups to new people who match an audience rule (`email_first`), answers to replies by the kind of reply (`email_answer`), changes to named fields of a listing (`listing_change`), an approved listing text to directories of a named kind (`directory_form`), and posts through the browser signed in as the user, on a site where an admin switched that on (`browser_post`) | Fixed, from [28](28-running-alone.md) §2.2 |
| What always needs a yes for the item | Billing changes, deleting data, the start of a store listing experiment, an answer to a complaint or a hostile message, the first use of a newly connected account, anything a breakpoint catches, and any text supplied by a person's coding agent | Fixed, from [28](28-running-alone.md) §2.2 |
| When an item leaves by itself | Six conditions, checked by code at the release step: a standing approval is `active` and the item is inside its scope. All eight checks pass, none overridden. The second reader agrees. The caps and the budget have room. No breakpoint matches and no pause is on. The text was written by a platform writing agent or by a member | Fixed, from [28](28-running-alone.md) §2.3 |
| It stops itself | The eight trips of §8.11. A standing approval that trips pauses itself and tells a person. Only a person resumes it | Fixed, from [28](28-running-alone.md) §2.4 |
| Went out by itself | The last items that left, each with its standing approval | `standing.release_list` |
| Runs alone until | The horizon of §5 for the organization. The end dates on the cards are its usual stops | `queue.runway_get` |
| Who may give one | The approver rule in force | `settings.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Open, or Read and give | | | `StandingApprovalDetail` |
| Propose one | `standing.propose` | W, none | `StandingApprovalDetail`, as `proposed`, with what it would let out |
| Decline, on a proposal | `standing.decline`, with a reason | W, none. Agents never | `declined`. The supervisor reads the reason |
| Make it stricter | `standing.tighten` | W, none | Lower caps, a lower budget, an earlier end, or a longer hold. Refused if any value would be looser: a wider scope is a new standing approval |
| Pause | `standing.pause` | W, none | `paused`. Nothing leaves under it. Its items that have not left yet are cancelled, what it would have let out waits for a yes instead, and what already left stays |
| Resume | `standing.resume` | D, confirm. Agents never | A dialog names the trip that paused it and what changed since. Then `active`. Refused while the cause of the trip still holds |
| Renew | `standing.renew`, with the new end date | D, confirm. Agents never | An active or paused one keeps its scope until the new date: 28 days on by default, 90 at most |
| End | `standing.end` | W, none | `ended`, for good: a new one is proposed and given. Items it released that have not left yet are cancelled |
| Leave it until, on a paused one or one that ends soon | `notification.snooze`, with a date | W, none | Its notices stop nudging until that date. The card says who left it and until when |
| Pause all outbound work | | | `Control`. That switch stops releases under every standing approval too |

**States:** By state ([21](21-state-machines.md) §8.1). `proposed`: it waits for a person, and
is never given by default. One that nobody answers in 28 days ends (**Assumed**). `active`.
`paused`: by a trip, named in one sentence with the item that caused it, or by a person.
`ended`: on its date, by whoever ended it, or by a newer one for the same scope. `declined`,
with the reason. Ended and declined ones do not come back: the scope is proposed again as a new
record, with new examples. One that ends within 3 days carries the Needs you chip and Renew
(`standing.ending_soon`). It is never renewed by default: it ends, and the person was told 3
days before. Nothing given yet: one sentence. Every item then waits for its own yes, which is a
complete way to use the platform ([28](28-running-alone.md) §9), and the proposed ones are
offered. A cap that is full: the card says the next item waits for tomorrow, and nobody is
asked. A scope that is no longer possible: the card names what changed, such as "Let the
platform post here as me" switched off for the place, a text tier that is no longer Draft ok, a
changed route, a removed account or a disconnected mailbox. Nothing leaves under it, and it can
be ended. Where the rulebook entry of its place was tightened, it is `paused` with the trip
`rule_changed` until a person has read the change. "Pause all outbound work" is on: every card
says so. Give, Decline, Renew and Resume are shown disabled, with the approver rule in words, to
a person the rule leaves out.

**Agent in the page:** Screen `StandingApprovals`. Marks: `standing-<id>`, `tab-<state>`,
`kinds`, `never`, `trips`, `went-out`, `runs-alone`. The bar says "what may go out by
itself". An agent may propose a standing approval, make one stricter, pause one and end
one. It can never give, decline, renew or resume one.

**Opens:** `StandingApprovalDetail`, `Approvals`, `WeeklyReview`, `Placements`,
`VenueDetail`, `Mailboxes`, `Accounts`, `Control`, `Settings`.

**Phone:** Single column, not drawn.

### 8.11 One standing approval — `StandingApprovalDetail`

**Path:** `/standing/:standing`. Query: `approval`, the single request the page was reached
from.

**For:** A person reads exactly what a standing approval lets out by itself, and gives it,
declines it or makes it stricter.

**Who:** As `StandingApprovals`. Part 2 is read with `standing.preview`, which needs a
Member: a Viewer sees "Needs a member" in its place.

The parts are in this order ([28](28-running-alone.md) §2.6).

| Part | What it shows | Fed by |
|---|---|---|
| 1. The scope, in one plain sentence | Such as "Replies and weekly notes for hopsesh on Bluesky, from `@hopsesh.codonic.dev` through the API, at most 4 a week, until Mon 1 Feb". It is built from `product_id`, `kind`, `venue_id`, `account_id`, `route`, `scope`, `caps` and `ends_at`. For email it names the mailbox and the audience rule, which is how leads qualify, and never a list of people. For a listing it names the fields that may change. For a review reply, the star range | `standing.get` |
| 2. What it would have done, and what it will do | What would have left under this scope in the last 28 days, and what will leave in the next 14, by day | `standing.preview` |
| 3. Three real example drafts | Three drafts made under the scope, each whole, with its eight checks and the second reader's result. `standing.preview` makes them and stores nothing. On a proposal they are kept on the record as `examples`, and stay there as what the person saw when giving it | `standing.preview`, `standing.get` |
| 4. Caps, budget, end date | At most N a day and N a week (`caps`), never above the place's pacing in the rulebook, the mailbox's cap or the sequence caps. What may be spent under it on models and paid sources in its period (`budget_cents`). The end date (`ends_at`): 28 days by default, 90 at most, and it always ends. An optional hold (`hold_minutes`, 0 by default): each item waits that long, visible, before it leaves. Each can be edited only towards stricter | `standing.get` |
| 5. The eight trips | What makes it pause itself. `removed`: a post it released was removed by the place or its moderators. `account_warning`: the account got a warning, a restriction or a new challenge at sign-in. `complaint`: a reply to something it released that the Sorter marks as a complaint or as hostile. `mail_health`: the mailbox it sends from paused itself. `sent_back`: three items in a row failed a check or were refused by the second reader. `fact_changed`: a fact its drafts rest on was withdrawn or changed. `rule_changed`: the rulebook entry of its place was tightened. `budget`: its budget is spent | Fixed, from [28](28-running-alone.md) §2.4 |
| 6. Who is asking, and why | The member or the supervisor that proposed it, and the run. A supervisor proposes one when a person has approved the same kind of item as written several times: five items of one scope inside 28 days, with none edited or sent back ([22-agent-specs.md](22-agent-specs.md) §3). The page lists those requests | `standing.get`, `run.get`, `approval.list` |
| 7. The fingerprint | A hash of the scope. A changed scope is a new standing approval | `standing.get` |
| What left under it | Once it is given: every item that left, each with its own approval row, its own fingerprint, the time and the live check. And what was held for a person instead, with why | `standing.release_list` |
| What it never does | It covers none of the kinds that always need a yes for the item (§8.10). It never overrides a check, a cap, the pacing, the mailbox ramp and its self-pauses, the do-not-contact list, the text tier, the rulebook, a budget, a breakpoint or a pause | Fixed, from [28](28-running-alone.md) §2.2 and §9 |
| History | Proposed, given, made stricter, paused with its trip, left until, resumed, renewed, ended: each with who and when | `standing.get`, `event.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Give this standing approval, until *date* | `standing.give`, with the fingerprint shown | D, confirm. Agents never | The one magenta button. A dialog names the person, the scope in its sentence, the end date and the fingerprint. Then `active`. With `approval` set, the request the page was reached from is checked like any item under it and leaves, or stays `pending` and says why |
| Approve only this one, with `approval` set | `approval.give`, with the hash shown | D, confirm. Agents never | That one item is approved, as on `ApprovalDetail`. The standing approval stays `proposed` |
| Decline | `standing.decline`, with a reason | W, none. Agents never | `declined`. The supervisor reads the reason. Each item of the scope keeps waiting for its own yes |
| Make it stricter | `standing.tighten` | W, none | Lower caps, a lower budget, an earlier end, or a longer hold. Refused if any value would be looser. The fingerprint does not change, because the scope did not |
| Pause | `standing.pause` | W, none | `paused`. Nothing leaves under it. Its items that have not left yet are cancelled. What already left stays |
| Resume | `standing.resume` | D, confirm. Agents never | The dialog shows the trip, the item that caused it, and what changed since. Then `active`. Refused while the cause of the trip still holds |
| Renew | `standing.renew`, with the new end date | D, confirm. Agents never | An active or paused one keeps its scope until the new date: 28 days on by default, 90 at most |
| End | `standing.end` | W, none | `ended`, for good. Items it released that have not left yet, such as those in their hold, are cancelled |
| Leave it until, on a paused one or one that ends soon | `notification.snooze`, with a date | W, none | Its notices stop nudging until that date. It stays as it is, and says who left it and until when |
| Open, on an example or an item that left | | | `Draft`, `Placements` |
| Show work | | | `RunDetail`, for the run that proposed it |

**States:** `proposed`: as above. It never becomes `active` by itself and is never given by
default. Give is refused with `state` when the fingerprint the page showed is not the stored
one, when an example draft no longer passes its checks, and while the account or the mailbox is
paused. The page then shows the record as it is now. `active`: the give button gives way to who
gave it and when, and part 4 shows the use against each cap. `paused`: the trip is at the top in
one sentence, with the item that caused it, or the person who paused it, and who left it until
when. `ended`: read-only, with how it ended: its date, a person, or a newer one for the same
scope. What left under it stays listed. `declined`: read-only, with who and when. A scope that
is no longer possible: the page names what changed (the place's switch "Let the platform post
here as me" turned off, a text tier that is no longer Draft ok, a changed route, a removed
account, a disconnected mailbox), and Give and Resume are refused with `state`. A proposal with
a cap above the place's pacing, the mailbox's cap or the sequence caps is refused, and the page
names the rule that sets the limit. Resume is refused while the cause of the trip still holds,
such as a mailbox that is still paused or a changed rule that nobody has read, and after
`ends_at` has passed. Kind `browser_post`: above the scope the page repeats what the place's own
rule says about automated or generated posts and what the account risks, a removed post or a
restricted or banned account, as `VenueDetail` shows it. Its pacing is half the rulebook's pace
and never more than one post a day for each account and place ([28](28-running-alone.md) §3,
**Decided**, D60). "Pause all outbound work" is on: the page says so, and nothing leaves. A
person the approver rule leaves out sees Give, Decline, Renew and Resume disabled, with the rule
in words.

**Agent in the page:** Screen `StandingApprovalDetail`, parameters `standing`, `approval`.
It is the screen that `standing.propose` names in `show` for its result. Marks: `scope`,
`preview`, `example-<n>`, `caps`, `trip-<name>`, `asked-by`, `fingerprint`, `release-<id>`.
The bar says "a standing approval that waits for your yes", or "what goes out by itself
here" once it is given. An agent may propose a standing approval, make it stricter, pause
it and end it. It can never give, decline, renew or resume one. A mark never presses a
button, and while a dialog is open a `show` is `held`.

**Opens:** `StandingApprovals`, `ApprovalDetail`, `Approvals`, `Draft`, `Placements`,
`RunDetail`, `VenueDetail`, `Mailboxes`, `Accounts`, `Control`, `WeeklyReview`.

**Phone:** Single column, not drawn. A standing approval is given only on this page, never
from a notice and never on `PhoneApproval`.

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
| Runs alone until | The horizon of §5 for this product: its date, the first stop and why, and what a person can do now to move it | `queue.runway_get` |
| The funnel of the type | The steps from being seen to the type's main outcome. A step with no source is a gap | `metric.query` |
| Pipeline | Leads by stage, where the type has leads | `lead.list` |
| What changed in this window | The largest changes against the window before, each with its surface and how sure it is | `insight.list`, `metric.query` |
| Campaigns | Each campaign with its state and its next dated step | `campaign.list` |
| This week's tasks | Task, day, route, whether it goes out by itself, and how many would move faster with the person | `task.list` |
| The plan | Items by state, and the next gate | `plan.get` |
| The supervisor | What it does now, its runs and cost in the window | `agent.get`, `budget.get` |
| Open questions | What the Learner or the supervisor still asks. No draft waits on one: drafts go without the claim until it is answered | `product.profile_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| A window button | | | The same screen for that window |
| A petal, or Open on a change | | | The surface's tab |
| The first stop | | | The screen where it is moved, such as `StandingApprovalDetail` or `Connections` |
| Where each figure comes from | | | `NumberLineage` |
| Answer | `product.question_answer` | W, none | The question closes |
| Pause, Resume | `product.pause`, `product.resume` | D, confirm, Admin | The header says "Paused". Runs and outbound work of this product stop |

**States:** No full window yet: the figures read "First reading on *date*", and the tasks
and the plan show. A source not connected: its petal and its funnel step say so and link to
`Connections`. Under 30 in a window: a count and its difference, with no percentage. Paused:
the line of §5.

**Agent in the page:** Screen `ProductOverview`, parameters `product`, `window`. Marks:
`rose`, `petal-<surface>`, `runs-alone`, `funnel-<step>`, `change-<id>`, `task-<id>`. The
bar says "where *product* stands".

**Opens:** Every tab of the product, `NumberLineage`, `Numbers`, `Insights`, `Leads`,
`SequenceDetail`, `Calendar`, `Main`, `Runs`, `Chats`, `Control`, `StandingApprovals`.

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
| Fact sheet | Each fact with its state, its source, who confirmed it and when. A fact whose source changed is marked. A fact that the drafts of a standing approval rest on says so | `fact.list`, `standing.list` |
| Never say | The organization's entries and the product's, each with its reason | `fact.never_say_list` |
| Names and trademarks | How names are written, and which other products may be named | `fact.names_get` |
| Audiences | Each audience with its traits, its signals and the campaigns that use it | `audience.list`, `campaign.list` |
| Sources | Each link, how and when it was last read | `source.list` |
| Open questions | What the Learner still asks. A question never holds a draft: drafts are written without the claim until it is answered, and no fact is ever confirmed because nobody answered ([28](28-running-alone.md) §4) | `product.profile_get` |
| Notes saved from chats | What agents keep from talks, with the thread and who reads it | `agent.note_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Edit the profile | `product.profile_save`, then `product.profile_confirm` | W, none, then D, confirm | A new version. The dialog names the counts, and the person confirms it |
| Add a fact, Change the wording | `fact.propose` | W, none | A proposed fact |
| Confirm as written | `fact.confirm` | D, confirm | The fact is `confirmed`. Waiting drafts are checked again |
| Reject, Retire | `fact.reject`, `fact.retire` | W, none. Retire is D, confirm | The fact leaves the sheet. Drafts that state it are checked again. A standing approval whose drafts rest on it pauses itself and tells a person (trip `fact_changed`) |
| Add a phrase | `fact.never_say_add` | W, none | The entry. Waiting drafts are checked again |
| Remove a phrase | `fact.never_say_remove`, with a typed reason | D, confirm, Admin | The entry leaves, and the audit log has the reason |
| An audience: save, confirm, remove | `audience.save`, `audience.confirm`, `audience.remove` | W, none. Remove is D, confirm | The audience's new state. A proposed audience that nobody answers by its `answer_by` is confirmed by the platform, if it is inside the budget and needs no new connection or account ([28](28-running-alone.md) §4) |
| Add or remove a source | `source.add`, `source.remove` | W, none. Remove is D, confirm | What was learned from a removed source is marked |
| Read the sources again | `product.learn` | W, none | The run, on `Onboard2Learning` |
| Answer a question | `product.question_answer` | W, none | The question closes. Drafts written from now on may make the claim |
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
| Items | Grouped by surface, state or gate. Each with its route, text tier, gate, state and how it runs: alone, with a yes for each item, or as optional by-hand work (§7.5). An open item says when it is decided without the person, or "Waits for you" | `plan.get`, `decision.list` |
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
| Undo, on an item decided without you | `decision.undo` | W, none | The item is `proposed` again, and now waits for a person |
| Plan again | `plan.replan` | W, none | The Planner's run, then new proposals |

**States:** By item state: `proposed`, `accepted`, `running`, `done`, `disputed`, `withdrawn`.
An item still `proposed` at its `answer_by` time is accepted by the platform, if it is inside
the budget and needs no new connection (**Decided**, D61). It then reads "Decided without you",
with the time and Undo. An item that costs beyond the budget or needs a new connection keeps
waiting ([28](28-running-alone.md) §4). At the next reading it is proposed again or withdrawn,
and the page says which. Closing is refused while a task is open. A proposal is refused when it
rests on a knowledge item the organization vetoed. No plan yet: the Planner's run, or why it has
not started.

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
| Venues | Each place with the account used, its route, text tier, pacing rule and the count of placements. The standing approval in force there, if any, with its end date | `campaign.get`, `venue.get`, `account.list`, `standing.list` |
| Tasks | Each task with its state, day and route, and whether it goes out by itself, waits for a yes, or is optional by-hand work | `task.list` |
| The audience | Who it is for | `audience.get` |
| Revisions proposed | Each with its expected effect and its evidence, and when it is accepted without the person. One that discards the campaign reads "Waits for you" | `revision.list`, `decision.list` |
| Who works on it | The agents and their last runs | `run.list` |
| The next four weeks | Dated steps | `queue.calendar` |
| What went out, and what it brought | Each placement with its clicks and conversations, with source and date | `placement.list`, `link.stats` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Confirm, on a proposed campaign | `campaign.confirm` | W, none | `active`. Its tasks can be made. If nobody answers by its `answer_by`, a campaign inside the budget that needs no new connection or account is confirmed by the platform, with its audience, and reads "Decided without you", with Undo until its first item has left ([28](28-running-alone.md) §4) |
| Pause, Resume | `campaign.pause`, `campaign.resume` | W, none | Its tasks and sequences wait, or go on |
| Finish | `campaign.finish` | W, none | `finished`. Its results stay |
| Discard | `campaign.discard` | D, confirm | Its open tasks are cancelled |
| Edit | `campaign.save` | W, none | The change, as proposed |
| Accept or Reject, on a revision | `revision.accept`, `revision.reject` | W, none | The supervisor applies the diff, or the reason is kept |
| Evidence | | | `Revision` |

**States:** By campaign state: `proposed`, `active`, `paused`, `finished`, `discarded`. A
proposed campaign says when it is confirmed if nobody answers, or "Waits for you" with the
reason: it is outside the budget, or needs a new connection or account (§5). No
campaign: one sentence and "New campaign". No placement yet: the tasks show and the results
part says when the first one is due. A venue whose rules changed is marked.

**Agent in the page:** Screen `Campaign`, parameters `product`, `campaign`. Marks:
`venue-<id>`, `task-<id>`, `revision-<id>`, `results`. The bar says "the campaign *name*".

**Opens:** `SequenceDetail`, `Chats`, `Runs`, `Revision`, `Rulebook`, `VenueDetail`, `Draft`,
`Brief`, `BrowserSession`, `Opportunities`, `Main`, `ProductProfile`, `Calendar`,
`Placements`, `StandingApprovalDetail`.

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
drawn as a gap. A collector that stopped at a step only a person can do, such as a code by
SMS, a CAPTCHA or a device approval, links to the hand-off. A code from an authenticator or
from the connected mailbox is entered by the broker, where an admin set that for the
account, and stops no collector ([28](28-running-alone.md) §5). A store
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
| Every fix is a pull request | The pull requests, each with its task and its state. The supervisor opens them by itself, unless an admin tightened that row of the autonomy table. Merging stays with the customer, and no standing approval is needed or possible for it | `source.pull_request_list` |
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
| Release the next version | `sample.set_release` | D, person | A request on `Approvals`. The new set starts with the round after the yes. If nobody answers by its `answer_by` time, a later version that follows a released one, or the renewal of a set that ends, is released by the platform for the next round, if it fits the sampling budget. The first set of a product always waits for a person, and so does a version written by a person's coding agent ([28](28-running-alone.md) §4) |
| Undo, on a version released without you | `decision.undo` | W, none | The earlier version is the set again from the next round. Rounds already run keep their answers |

**States:** A prompt that is only in the draft version has no runs and says when it joins.
A retired prompt keeps its runs. A run that failed is an empty cell with the reason. An
answer whose capture is missing says so. A draft version waits for release: a line with what
it adds and retires, and when it is released without the person. One released that way reads
"Decided without you", with Undo. The first version of a set, and a version that would pass
the sampling budget, keep waiting for a person.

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

**Who:** Viewer reads. Changes need a Member. A reply or a listing change is released by a
person under the approver rule, or leaves under a standing approval that covers it.

| Part | What it shows | Fed by |
|---|---|---|
| Page views to installs | The rate for each store, with source and date | `metric.query` |
| The listings, side by side | Each field with its length against the store's limit, and when it was last read. A field that a standing approval of kind `listing_change` names is marked: a change to it that passes goes out by itself. A change to any other field waits for a yes | `store.listing_get`, `store.listing_history`, `standing.list` |
| What people search | The tracked terms with their dated readings | `store.keyword_list` |
| The experiment | What is tested, on what share of visitors, since when and until when. No result before its read date | `store.experiment_list`, `store.experiment_get` |
| Next experiment | The planned one and the request it waits on. The start of an experiment always needs a yes for the item: no standing approval covers it | `store.experiment_list`, `approval.list` |
| Replies | The standing approval for replies, if one is given: its star range (at Codonic, 4 and 5 stars on Google Play), its cap and its end date, and the replies that went out under it. Then the replies that wait: each review as text from outside, with the drafted reply, its checks and why it waits, such as a star rating outside the range | `store.review_list`, `draft.get`, `standing.list`, `standing.release_list` |
| Ratings | As the stores show them | `metric.query` |
| What the collectors keep | Each source with its route and its last day | `metric.source_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Read the listing now | `store.listing_refresh` | W, none | The fields as just read |
| Track or drop a term | `store.keyword_save` | W, none | The term's row |
| Plan an experiment | `store.experiment_save` | W, none | A planned experiment |
| Start, Stop | `store.experiment_start`, `store.experiment_stop` | D, person | A request on `Approvals`, or the by-hand task that does it. Always a yes for the item, never under a standing approval ([28](28-running-alone.md) §2.2) |
| Record the result | `store.experiment_record` | W, none | The result. Refused before the read date |
| Edit, on a reply | `draft.save` | W, none | A new version, checked |
| Approve, on a reply | `approval.give` | D, confirm. Agents never | The reply is sent by the store's route |
| Propose a standing approval: replies by star range, or changes to named fields | `standing.propose` | W, none | `StandingApprovalDetail`, where a person gives it |
| Enter the code, where only the person can read it | | | `BrowserSession` |

**States:** A store not connected: its column says so. A listing is frozen while an
experiment runs on it. A reading that stopped at a code only the person can read, such as
one by SMS, is a hand-off: it says until when it waits, and that the task is then tried
again later, at most 3 times. A code from an authenticator or from the connected mailbox is
entered by the broker and stops nothing ([28](28-running-alone.md) §5). A standing approval
for replies that paused itself says so above the replies, with its trip: a reply that was
removed (`removed`), or an answer the Sorter marks as a complaint or as hostile
(`complaint`). A day not in yet. A value the store withholds reads "under 5".

**Agent in the page:** Screen `ProductStores`, parameters `product`, `store`. Marks:
`listing-<store>`, `field-<name>`, `term-<id>`, `experiment-<id>`, `review-<id>`,
`standing-<id>`. The bar says "the store listings of *product*".

**Opens:** `ProductAssets`, `Approvals`, `ApprovalDetail`, `StandingApprovals`,
`StandingApprovalDetail`, `Insights`, `BrowserSession`, `ProductProfile`, `NumberLineage`.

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
| Issues and discussions | Those that need an answer, each with its text tier and its draft, and whether the answer goes out by itself under a standing approval of kind `reply_api` or waits for a yes | `task.list`, `draft.list`, `standing.list` |
| Curated lists and package managers | Each with its rule, its gate and its state | `venue.listing_list`, `source.install_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Open on GitHub | | | The outside page in a new tab |
| Review | | | `Draft`, or `Brief` |
| Save release notes | `source.release_draft_save` | W, none | A draft release on the repository. Publishing stays with the maintainer |
| Set labels | `source.label_set` | D, confirm | The labels, from the accepted list |
| Open a pull request | `source.pull_request_open` | D, confirm | Its number and state. The supervisor opens pull requests by itself, unless an admin tightened that row of the autonomy table. Merging stays with the maintainer |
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
| Where the product takes part | Each place with the account, route, text tier, pacing rule, and the last placement. And how it runs: by itself under a standing approval, named with its end date. With a yes for each item. Or by hand, as optional work that blocks nothing. A by-hand place says whether "Posts as you" is on | `venue.list`, `placement.list`, `standing.list` |
| Where it stays out, and why | Places with the rule that closes them | `venue.list` |
| Conversations found this week | The newest ones | `venue.opportunity_list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Set a place to watching, active, paused or closed, and choose the account | `venue.product_set` | W, none | The row moves |
| Set what is listened for | `venue.listen_get`, then `venue.listen_set` | READ, none, then W, none | The terms, on the row |
| Tighten for the organization | `venue.override_set` | W, none, Admin | A stricter tier, lower pacing or a pause |
| Let the platform post here as me, on Reddit, Hacker News, X replies or Product Hunt | | | `VenueDetail`, where an admin sets the switch (`venue.autopost_set`: D, confirm, Admin, agents never) after reading what the place's own rule says and what the account risks |
| Propose a standing approval, on a place | `standing.propose` | W, none | `StandingApprovalDetail`, where a person gives it |
| This rule looks wrong | `venue.report` | W, none | A report to the platform |
| Ask for a place | `venue.request_add` | W, none | A request to the platform |
| Check an account's standing | `account.standing_check` | W, none | A fresh reading |

**States:** A young account is paced lower, and the row says until when. An account with a
warning is paused and says why, and the standing approvals that use it paused themselves
(trip `account_warning`). A rulebook entry that is `due` or `unverified` is marked
with the date it was last verified. An entry that was tightened pauses the place's standing
approvals until a person has read the change (trip `rule_changed`). A by-hand place with
the switch off is optional work: the platform prepares it and offers it, nothing waits on
it, and the supervisor plans the unattended effort elsewhere ([28](28-running-alone.md)
§3). With the switch on, the place reads Browser and Draft ok for this organization, each
post still waits for a yes until a standing approval of kind `browser_post` is given, and
its pacing is half the rulebook's pace and never more than one post a day for each account.
No account at a place: "Add your account", on `Accounts`.

**Agent in the page:** Screen `ProductCommunities`, parameter `product`. Marks: `map`,
`venue-<id>`, `account-<id>`, `opportunity-<id>`. The bar says "where *product* takes part".

**Opens:** `Rulebook`, `VenueDetail`, `Accounts`, `Opportunities`, `Placements`,
`StandingApprovals`, `StandingApprovalDetail`.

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
| Queue the task | `venue.opportunity_queue` | W, none | The conversation is `queued`, and its task is on `Main`. At a place with an API route and an active standing approval of kind `reply_api`, the answer goes out by itself once its draft passes. At a by-hand place the task is optional and blocks nothing |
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
| What went out | Each placement with its place, product, route, state, date and clicks, and how it was released: by a person's yes for the item, by itself under a standing approval, or posted by hand | `placement.list`, `link.stats` |
| The open placement | Its address, the approved text, the approval it left under (a person's, or the standing approval, with a link), the live checks, the replies as text from outside, its tagged link and its campaign | `placement.get`, `placement.reply_list`, `link.get`, `approval.get` |
| Record something you posted by hand | The by-hand tasks whose time has passed, each with three answers. This work was optional: a task nobody answers ends as `not_posted`, and the supervisor plans around it | `task.list` |
| How we know something is live | The checks and when they run | Fixed |
| Removed | What was removed, by whom if known, and the rule it met | `placement.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Yes, I posted it; Record the placement | `placement.record`, with the address | W, none | The placement is `recorded`, and a live check follows |
| Not yet, Remind me | `task.snooze` | W, none | The task returns at the time chosen |
| I decided not to | `task.skip`, with a reason | W, none | The task closes |
| Check now | `placement.check` | W, none | A fresh live check |
| I saw it live | `placement.verify`, with the evidence | W, none | `live` |
| It was removed | `placement.removal_record` | W, none | `removed`, with the reason. If it left under a standing approval, that one pauses itself (trip `removed`) and a `stop` notice goes out |
| Try sending again | `placement.send_retry` | D, confirm | The approved payload is sent again. The hash is checked first |
| Export | `placement.export` | READ, none. Member | A file |

**States:** By state: `recorded`, `live`, `not_found`, `removed`. A placement the Listener finds
removed does the same to its standing approval as one a person reports. A send that the provider
refused shows the reason and "Try sending again". A placement with no tagged link has no clicks
and says why. Nothing went out yet: one sentence and a link to `Main`.

**Agent in the page:** Screen `Placements`, parameter `placement`. It is the screen a
send names in `show` for its result. Marks: `placement-<id>`, `checks`, `replies`, `link`. The bar says "what went
out".

**Opens:** `Draft`, `RunDetail`, `Campaign`, `VenueDetail`, `ApprovalDetail`,
`StandingApprovalDetail`.

**Phone:** Single column, not drawn. `PhonePostByHand` records a post made by hand.

### 11.3 Leads — `Leads`

**Path:** `/leads`. Query: `product`, `stage`, `kind`, `sequence`, `country`.

**For:** A person sees every organization that could become a customer, and where each
stands.

**Who:** Viewer reads. Changes need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| Where the leads stand | The count at each stage | `lead.list` |
| Leads | Each with its place and size, its people, kind, stage, sequence, next step and owner. A lead with a reply or a step that waits for the person comes first | `lead.list` |
| How leads are found | The audience's traits, and that only public pages are read. Under a standing approval of kind `email_first` this audience rule is what the yes was given to: a new lead who matches it enters the sequence with no new yes | `audience.get`, `standing.list` |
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
| Suggested next step | The drafted reply or step, with what it rests on, and whether it goes out by itself under a standing approval or waits for a yes | `lead.get`, `thread.get` |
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
| What needs a decision | A sequence that waits for a yes, one that paused itself, and a standing approval proposed for an audience | `outreach.sequence_list`, `standing.list` |
| All sequences | Each with its audience, mailbox, state, people, steps, what was sent and answered, and its caps. And how it is released: once, by a person, or under a standing approval, named with its end date | `outreach.sequence_list`, `standing.list` |
| The rule: two ways to release | A yes for one sequence covers its texts, its people, the mailbox, the caps and the dates. A standing approval of kind `email_first` (**Decided**, D59) covers an audience rule in place of a list of people: first emails and their follow-ups go to new people who match the rule, inside the sequence caps and the mailbox's cap, until its end date, with no new yes. The breakpoint "pause before contacting a new person" still wins: where it is set, each new person waits for a yes | Fixed, from [28](28-running-alone.md) §2 and [14](14-engine-outreach.md) §6 |
| Where each kind of person starts | Which sequence a kind of lead enters | `outreach.sequence_list` |
| Mailbox health | Each mailbox's state. A mailbox that paused itself pauses the standing approvals that send from it (trip `mail_health`). Neither starts again by itself | `outreach.mailbox_list` |
| What came back | Replies by kind, and what was not a reply | `thread.list` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| New sequence | `outreach.sequence_create` | W, none | `SequenceDetail`, in Draft |
| Read the exact text | | | `ApprovalDetail` |
| Read and give, on a proposed standing approval | | | `StandingApprovalDetail` |
| Propose a standing approval for an audience | `standing.propose` | W, none | `StandingApprovalDetail`, where a person gives it |
| See why, and decide | | | `Mailboxes` |
| Delete, on a draft | `outreach.sequence_delete` | D, confirm | The row leaves. Refused once it was released |

**States:** By sequence state: Draft, Waiting for approval, Running, Paused itself, Paused,
Finished, Stopped. No mailbox connected: creating is allowed, and release is refused until
one is. No sequence: one sentence and "New sequence". A sequence under a standing approval
that is paused sends nothing until a person resumes it. After the standing approval ended,
nothing more leaves under it: the steps not yet sent wait for a person.

**Agent in the page:** Screen `Sequences`. Marks: `sequence-<id>`, `mailbox-<id>`,
`standing-<id>`. The bar says "the email sequences".

**Opens:** `SequenceDetail`, `ApprovalDetail`, `StandingApprovals`, `StandingApprovalDetail`,
`Mailboxes`, `Inbox`, `FlowOutreach`.

**Phone:** Single column, not drawn.

### 11.6 One sequence — `SequenceDetail`

**Path:** `/sequences/:sequence`.

**For:** A person sees one sequence: what was released, what was sent to whom, what stops it
and what came back.

**Who:** Viewer reads. Changes need a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The sending plan | Emails a day, sent and planned, against the cap | `outreach.sequence_preview`, `outreach.sequence_get` |
| How it was released | By one yes: who approved, when, under which fingerprint, and the cost to prepare. Or under a standing approval of kind `email_first`: its scope in one sentence, who gave it, its caps, its end date, and how many people entered under it | `outreach.sequence_get`, `approval.get`, `standing.get` |
| The guards | The caps, the stops, the do-not-contact check, and the hash checked before each send. Under a standing approval also its own caps, which are never above the sequence caps or the mailbox's cap, the second reader, and its trips | `outreach.sequence_get` |
| What came back | Replies and outcomes. Opens are not measured | `outreach.sequence_get`, `thread.list` |
| The steps | Each text, with its wait | `outreach.sequence_get` |
| The people | Grouped by start day, each with a state. Those held before their first send, with the reason. A person who entered under the standing approval is marked, with the public facts by which they matched the audience rule | `outreach.sequence_get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Edit steps, waits, caps, dates or mailbox, in Draft | `outreach.sequence_update` | W, none | The plan again |
| Add people, in Draft | `outreach.sequence_enroll` | W, none | The people, each checked against the do-not-contact list |
| Ask for release | `outreach.sequence_start` | D, person | A request on `ApprovalDetail`, bound to the previewed payload. The answer is `released` with `released_under`, and no request, when every person in it matches the audience rule of an active standing approval of kind `email_first` and its caps fit |
| Pause | `outreach.sequence_pause` | W, none | Paused. Nothing is sent |
| Resume | `outreach.sequence_resume` | D, confirm | Running, inside the same release. Refused if the dates no longer fit |
| Stop for everyone | `outreach.sequence_stop` | D, confirm | Stopped. Unsent steps are cancelled for good |
| Remove, on a person | `outreach.sequence_remove` | W, none | That person gets nothing more |

**States:** Draft: the editor. Waiting for approval: read-only, and a change cancels the
request. Running, Paused, Finished, Stopped. Paused itself: the reason, and a link to
`Mailboxes`. Its standing approval paused itself or ended: the page says which and why, and
nothing more leaves until a person resumes or renews it. A person's state: Scheduled,
Waiting, Held, Replied, Stopped, Done.

**Agent in the page:** Screen `SequenceDetail`, parameter `sequence`. A released sequence
names it in `show` for the running work. Marks: `plan`, `step-<n>`, `person-<id>`, `guards`,
`release`. The bar says "the sequence *name*".

**Opens:** `ApprovalDetail`, `StandingApprovalDetail`, `RunDetail`, `LeadDetail`, `Leads`,
`Inbox`, `Mailboxes`.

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
| Each mailbox | Its state, whose mailbox it is, its cap today and its step on the ramp (5, 8, 10, 12, 14, 16, 18 and 20 emails a day, one step for each clean week of real sending), the sending checks, the sequences it carries, and the standing approvals that send from it | `outreach.mailbox_list`, `outreach.mailbox_get`, `standing.list` |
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
and names the record to fix. `paused_itself` never starts again by itself, and no default
resumes it ([28](28-running-alone.md) §4). Its owner gets a `stop` notice at once, whatever
their quiet hours. It pauses every standing approval that sends from it (trip `mail_health`),
and resuming the mailbox does not resume them: a person resumes each. After Gmail's
own daily limit Resume is refused for 24 hours. For anyone else Resume is shown disabled,
with who may use it. `reconnect_needed` links to `Connections`. No mailbox: one
sentence and "Connect a mailbox".

**Agent in the page:** Screen `Mailboxes`, parameter `mailbox`. Marks: `mailbox-<id>`,
`checks`, `limits`, `pause-<id>`, `entry-<id>`. The bar says "the mailbox *address*".
No agent can resume a mailbox or lift an entry (20 §6). An agent may pause a mailbox and add
an entry.

**Opens:** `Sequences`, `SequenceDetail`, `Connections`, `Chats`, `Leads`, `Approvals`,
`StandingApprovals`.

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
| Connect, Enter a code only you can read | | | `Connections`, `BrowserSession` |

**States:** No full window: counts so far, marked "partial". Under 30 in either window: a count
beside what it was, with no percentage and no line. A collector that waits for a person names
the hand-off. A sign-in code from an authenticator or from the connected mailbox is entered by
the broker and stops no collector ([28](28-running-alone.md) §5). A paid collector is never run
from here without its own confirm.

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

**States:** A value a person entered has no collector: it shows who entered it, when, and the
note. A value the source withholds shows the threshold and no rows. A run that waits at a step
only a person can do, such as a code by SMS, links to the hand-off. A value from a sample opens
the rounds and answers behind it instead of rows. Unknown `metric`: the list of metrics.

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
| What it proposes | The revision, if there is one, and when it is accepted without the person | `revision.list` |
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
accepts or rejects it. If nobody answers, the platform accepts it after the wait, unless it
discards the campaign.

**Who:** Viewer reads. The answer needs a Member.

| Part | What it shows | Fed by |
|---|---|---|
| The reasoning | The insights behind it, each with how sure it is | `revision.get`, `insight.get` |
| What changes in the campaign | The diff: what is added, moved and dropped | `revision.get` |
| The expected effect, the risk | What should change, by when, and what could go wrong | `revision.get` |
| Checked before it reached you | The fact sheet, the rulebook and the budget, each passed or not | `revision.get` |
| Said about it so far | The thread on it | `chat.thread_get` |
| What changes in your queue | Tasks that appear and tasks that go | `revision.get` |
| If nobody answers | When it is accepted without the person, from its `answer_by` and `default_action`, and that it can be undone afterwards. A revision that discards a campaign reads "Waits for you": it is never accepted by default | `revision.get` |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Accept the revision | `revision.accept` | W, none | `accepted`, then `applied` when the supervisor has changed the campaign |
| Accept, when it discards the campaign | `campaign.discard`, with the revision's id | D, confirm | The campaign is discarded and the revision accepted. Only a person does this |
| Undo, on one accepted without you | `decision.undo` | W, none | The campaign is as it was before. The revision is `proposed` again and waits for a person |
| Reject | `revision.reject`, with a reason | W, none | `rejected`. The reason can become a lesson |
| Discuss | `revision.discuss` | W, none | `in_discussion`, and the thread in `Chats` |

**States:** By state: `proposed`, `in_discussion`, `accepted`, `applied`, `rejected`,
`expired`. One that the supervisor could not apply stays `accepted` with the reason, and a
task is queued. A check that did not pass names what is missing, such as a fact to confirm.
One still `proposed` at its `answer_by` time is accepted by the platform and then applied
like any other (**Decided**, D61). It reads "Decided without you", with the time and Undo for
as long as it can be undone ([28](28-running-alone.md) §4).

**Agent in the page:** Screen `Revision`, parameter `revision`. `revision.propose` names it in
`show` for its result. Marks: `diff`, `change-<n>`, `effect`, `risk`, `checks`, `default`. The
bar says "a change proposed for *campaign*". An agent with Operate may accept it: it changes a
plan and sends nothing.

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
| The ledger | Each lesson with its date, evidence, scope, state and what it changed, and how it was applied: by a member, or by the platform after the wait | `lesson.list` |
| The open lesson | The evidence, the one-line change as a diff, and the runs and results since. On a proposed one: when it is applied without the person, or "Waits for you" where it rests on text from outside | `lesson.get` |
| What leaves the organization | For a shared lesson, the exact record that left or would leave | `lesson.shared_get` |
| How a lesson becomes a rule | The steps, and who decides at each | Fixed, from [16](16-knowledge-and-learning.md) |

| Control | Operation | Effect, release | What the person sees next |
|---|---|---|---|
| Accept | `lesson.accept` | W, none | `applied`. A new instruction version exists |
| Reject | `lesson.reject`, with a reason | W, none | `rejected` |
| Roll back | `lesson.rollback` | D, confirm | `rolled_back`. Its change is out of the instructions |
| Undo, on a lesson applied without you | `decision.undo` | W, none | Its change is out of the instructions. The lesson is `proposed` again and waits for a person |
| Review | | | `Instructions`, at the version it made |
| Propose a lesson | `lesson.propose`, with evidence | W, none | `proposed` |

**States:** By state: `proposed`, `applied`, `waiting_review`, `rejected`, `rolled_back`,
`expired`. A lesson still `proposed` at its `answer_by` time is applied by the platform
(**Decided**, D61), and reads "Decided without you", with the time and Undo. A lesson that
rests on text from outside is never applied that way: it would change instructions from
untrusted text, so it waits for a person ([28](28-running-alone.md) §4). No fact is ever
confirmed by a lesson or by a default. A lesson that failed its check twice is marked for
rollback, with a task. A
proposal is refused when its evidence is too thin or when it would change the fact sheet,
the never-say list or the autonomy table. Lessons of the platform are a placeholder for
`platform_learning` below the level that shows them.

**Agent in the page:** Screen `Lessons`, parameter `lesson`. Marks: `lesson-<id>`, `diff`,
`evidence`, `default`, `shared-record`. The bar says "what was learned here".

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
| 10 | Give a scope a yes once, and then see it, stop it and renew it: list and read standing approvals, see what would leave under a scope, propose, give, decline, renew, make stricter, pause, resume and end one, and list what left under it | `StandingApprovals`, `StandingApprovalDetail`, `Approvals`, `ApprovalDetail`, `WeeklyReview`, `Onboard5Connect` | `approval.give` approves one item. `settings.autonomy_set` can only tighten a row and is refused if it would loosen the release rule. No line held a yes for a scope | `standing.list`, `standing.get`, `standing.preview`, `standing.propose`, `standing.give`, `standing.decline`, `standing.renew`, `standing.tighten`, `standing.pause`, `standing.resume`, `standing.end` and `standing.release_list` ([28-running-alone.md](28-running-alone.md) §2.5, [20](20-operation-catalog.md)). Giving, renewing and resuming are `DANGER` with `confirm`. With declining they are never an agent's (**Decided**, D59) |
| 11 | Read until when the platform can go on alone: the streams with their dates, each product's date, and for the organization its first stop and the date it runs alone until, with what stops first, why, and what a person can do now | `Main`, `Calendar`, `ProductOverview`, `Products`, `WeeklyReview`, `StandingApprovals`, `Onboard5Connect` | `queue.get` returns today's tasks and `queue.calendar` the dated ones. Neither joins the ends of standing approvals, budgets, connections and waiting decisions into one date | `queue.runway_get`, `READ`, for a Viewer ([28](28-running-alone.md) §6) |
| 12 | Read one week as a whole, and close the person's review of it | `WeeklyReview` | No line returned a week: what went out by itself, how it did, what was decided, what ends soon | `weekly.get`, `READ`, and `weekly.close`, `WRITE`. Closing decides nothing ([28](28-running-alone.md) §7) |
| 13 | List what waits for a person's decision with the time at which the platform decides instead, list what was decided that way, and undo one | `Main`, `WeeklyReview`, `Calendar`, `Onboard4Plan`, `ProductPlan`, `Campaign`, `Revision`, `Lessons`, `AnswerPrompt` | `plan.item_revise`, `revision.reject` and `lesson.rollback` each change one kind of record. None says what was decided with nobody there, or takes it back in one act | `decision.list`, `READ`, and `decision.undo`, `WRITE`, for a Member. The records carry `answer_by`, `default_action` and `defaulted_at` ([28](28-running-alone.md) §4, **Decided**, D61) |
| 14 | Stop the nudges for one thing until a date, and show on every screen who left it | The bell, `Main`, `Approvals`, `ApprovalDetail`, `WeeklyReview`, `StandingApprovals`, `StandingApprovalDetail` | `task.snooze` moves a task in the queue. It does not quiet a notice, and not every notice is a task | `notification.snooze`, `WRITE`, for a Member. With no date it ends the snooze ([28](28-running-alone.md) §8.2) |
| 15 | Say where the platform may take a sign-in code for one account | `Onboard5Connect` | `settings.signin_switch_set` turns sign-in from the vault on or off for the organization. Nothing said where a code comes from: every code was a hand-off | `account.code_source_set`, `DANGER` with `confirm`, for an Admin, never an agent. Its home is `Accounts` (18b) ([28](28-running-alone.md) §5, **Decided**, D62) |

Two more needs were not operations. The address scheme needed a `key` field on `products`
(§4). It is now `products.key`, in [02-data-model.md](02-data-model.md) §4 and
[27-data-model-full.md](27-data-model-full.md) §3. And every screen's entry in the screen list
needs the test ids named under "Agent in the page", so that `gui.manifest` can return them.
That one is a rule for the screen list ([01](01-operations-and-mcp.md) §11), and it stands.

Rows 10 to 15 came with [28-running-alone.md](28-running-alone.md). One more need of that
chapter was a field and not an operation: the person's own day for the weekly review. It is
`notification_schedules.review_day`, Monday by default, set with the existing
`notification.schedule_set` beside the quiet hours and the time of the digest (18b §3.6).

## 14. Differences between the mockups and the design  (settled)

Each row is a place where a mockup and a design chapter disagreed. Every row is settled, and
the last column says how. The sections above follow it.

| Settled as | Meaning |
|---|---|
| Design changed | A chapter or the catalog changed, and the column says where |
| Mockup changes | The design stands, and the mockup is brought to it |
| Kept, as a shortcut of the mockups | The mockups draw less than the design says, and that is accepted. The design is the rule |

The column "Which should change" is kept as it was first written: "Mockup", "Design", or
"Decide" where the owner was to choose. What a design change adds is **Proposed**, and
rows 1 and 16 were confirmed by the owner ([06-phases.md](06-phases.md) §3, D63 and D64).

| # | Screen | What differed | Which should change, as first written | Settled |
|---|---|---|---|---|
| 1 | `Mailboxes`, `LeadDetail` | The mockups say that no agent can resume a mailbox, that resuming is for the mailbox's owner or an organization owner, and that no agent can lift a do-not-contact entry. The catalog lets an agent call `outreach.mailbox_resume` (a `person` request after a self-pause, lowest role Member) and `suppression.remove` (with `confirm`, Admin) | Decide. If the mockup's rule is wanted, both lines become `never` for agents and the role rises | Design changed. `outreach.mailbox_resume` and `suppression.remove` are `agents: never` (20 §6, [14](14-engine-outreach.md) §4.4 and §7, 23 §12 and §17, 24 §6). A mailbox that paused itself is resumed only by the person whose mailbox it is or by an organization owner. An entry is lifted only by an Admin. Confirmed by the owner (D63, [06](06-phases.md) §3) |
| 2 | `Onboard3Profile` | One button writes all kept facts, never-say entries and audiences. In the catalog `product.profile_confirm` is `WRITE` with no release and does not mention facts, and `fact.confirm` is `DANGER` with `confirm`, one fact at a time | Design. Chapters 20 and 21 should say what confirming a profile does to its facts (§13, row 6) | Design changed. `product.profile_confirm` is `DANGER` with `confirm`, and confirms the type, the audiences and every fact and never-say entry kept, as one act that names the counts (20 §3, 21 §2, 23 §4) |
| 3 | `Onboard5Connect` | "Start the plan" is drawn as the act that starts the accepted items. The design has no such operation and no such state: a product is `planned` at the first accepted item, and an accepted item may get tasks at once | Decide. Either the button only opens the product, or chapter 21 gains a start step | Mockup changes. The button only finishes onboarding and opens the product. Accepted items start at once |
| 4 | `Chats` | The supervisor is shown adding a fact as "confirmed by you, here" and adding a never-say entry, with lines named "fact.add" and "never_say.add". No platform agent holds `fact.confirm`, and the lines are `fact.propose`, `fact.confirm` and `fact.never_say_add` | Mockup. The agent proposes, and the thread shows a Confirm button for the person | Mockup changes |
| 5 | `Inbox`, `ProductOverview`, `Leads` | Three different sets of lead stages, none of them the stages of [21](21-state-machines.md) §10: Found, Qualified, In sequence, Replied, In conversation, Won, Closed. `Leads` uses "Ready" and "Not now" as stages and has no "Replied" | Mockup. If a booked demo must be a stage, chapter 21 changes instead | Mockup changes. The stages of 21 §10 stand. A booked conversation is a dated fact on the lead, not a stage |
| 6 | `Inbox` | No group for a reply the Sorter was not sure about. Chapter 21 §11 requires `needs_reading`, with no drafted answer until a person names the kind | Mockup | Mockup changes |
| 7 | `Opportunities` | A score from 0 to 100 built from five weighted parts, one of them freshness. Chapter 13 has `fit` from 0 to 1, with freshness and risks kept apart | Mockup | Design changed, and the mockup changes. `fit` is stored from 0 to 1 and shown as a whole number from 0 to 100 ([13](13-engine-communities.md) §5.1). It is the only score, and the mockup shows freshness and risks apart from it |
| 8 | `Opportunities` | "Queued by a person, never by an agent." Chapter 13 has the supervisor queue a conversation at a fit of 0.7 or more | Decide | Mockup changes. The supervisor queues a conversation at a fit of 70 or more, or a person does |
| 9 | `Opportunities` | The reasons offered for a dismissal are not the six of chapter 13 | Mockup | Mockup changes |
| 10 | `AnswerPrompt`, `ProductAIAnswers` | "Add: it joins the next sample", and "Edit" on the prompt set. In the design a prompt is added to or retired in the draft of the next version, a wording is never edited, and a person releases the version (`sample.set_release`) | Mockup | Mockup changes. Since D61, a later version that follows a released one, or the renewal of a set that ends, is released by the platform when nobody answers by its `answer_by`, if it fits the sampling budget (§10.3) |
| 11 | `Numbers`, `Insights` | The small-number rule is drawn as "50 a day", and the confidence words as Counted, Direction, Holds. Chapter 15 has 30 in a window and 100 in a base (§11.1), and Fact, Measured, Likely, Possible, Too few to tell (§12.2) | Mockup | Mockup changes for the thresholds: 15 §11.1 stands. Design changed for the words: the five stored levels are shown as a ladder of three rungs, Counted, Direction, Holds (15 §12.2) |
| 12 | `Insights` | Filters for New, Acted on and Set aside only. The states are `new`, `disputed`, `dismissed`, `acted`, `superseded` | Mockup: add Disputed | Mockup changes |
| 13 | `NumberLineage` | A member is shown to have changed a counting rule for one store. Metric definitions belong to the platform, and no operation changes one | Mockup | Mockup changes |
| 14 | `Lessons` | One lesson is shown changing the organization's own rule for a place. Chapter 21 §20 refuses a lesson that would change a rulebook override | Mockup | Mockup changes |
| 15 | `ApprovalDetail` | No place for an overridden flag. Chapter 23 §11 requires it above Approve, with who overrode it and why | Mockup | Mockup changes |
| 16 | `Draft` | Version 2 still waits in `Approvals` while version 3 exists, and "version 3 needs its own request". In [21](21-state-machines.md) §6, saving a new version cancels the open request | Decide. The mockup's rule lets a person approve the older text while a newer one exists | Design changed. Saving a newer version does not cancel an open request, which stays bound to its exact version and fingerprint (21 §6 and §8, 01 §3, 24 §7, 26 §6). The mockup adds the line that says a newer version exists. Confirmed by the owner (D64, 06 §3) |
| 17 | `Approvals` | The approver rule is three buttons on the page. `settings.approver_rule_set` is `DANGER` with `confirm`, for an Admin, on `Settings` | Mockup: show the rule and a link | Mockup changes |
| 18 | `Approvals` | "Show the call" opens `AccessLog` | Mockup: it opens `ShowTheCall` | Mockup changes |
| 19 | `Main` | "Take over" on a hand-off opens `Accounts`. The hand-off is taken on `BrowserSession` | Mockup | Mockup changes |
| 20 | The side menu | The menu item of two products opens their main surface tab, and only one product has a drawn `ProductOverview`. In §2 every product opens Overview | Mockup | Kept, as a shortcut of the mockups: the menu's product items open the surface that is drawn. In the app every product opens Overview (§2) |
| 21 | The side menu, `Knowledge`, `Lessons` | The menu is the same in both modes and always shows Agents, Runs and Knowledge, though [05](05-apps.md) §2 and the mockups' own `mode: power` mark them as Power | Mockup | Mockup changes, and it is done. The Agents group of the side menu shows in Power mode only, and Rulebook sits under Reach in both modes (§2.1) |
| 22 | The Campaigns tab | It opens one campaign. There is no drawn list, though `campaign.list` exists and a product has several | Mockup: add the switcher of §9.4, or a list | Kept, as a shortcut of the mockups: the campaign switcher that is already drawn stands for the list |
| 23 | The product tabs | Three of the six types are not drawn: browser extension, desktop software or plugin, appliance. The rule of §2.2 for them is derived from chapter 08 alone | Mockup: draw one, to test the rule | Kept, as a shortcut of the mockups: three product types are not drawn. The rule of §2.2 holds for them |
| 24 | `SignIn` | "30 days on a device you have used before, 12 hours on a new one." Chapter 24 §4 has 30 days, or 14 days unused | Mockup | Mockup changes |
| 25 | `SignIn` | The catalog places `org.create` on this screen. The mockup offers no such control and says an owner invites | Decide | Design changed. `org.create` lives on `Products` via the organizations card (20 §3), not on `SignIn` |
| 26 | `Onboard1Register` | Each pasted link shows whether it was reached, before the product exists. No operation can do that (§13, row 2) | Design, or the mockup shows the rows after registering | Design changed. `product.links_check` checks the links before the product exists (§13, row 2) |
| 27 | `Onboard5Connect` | Drawn for a person who may connect. `connection.connect` and `runner.enroll_start` need an Admin, and the Member's view is not drawn | Mockup | Kept, as a shortcut of the mockups: the Member's view of the connect step is not drawn. §7.6 says what it shows |
| 28 | `Mailboxes` | "Resume at 5 a day." The design resumes at half the cap after a self-pause | Mockup | Design changed. After a self-pause a mailbox comes back one step lower on its ramp, so 8 a day becomes 5, as the mockup shows (14 §4.3, 21 §13) |
| 29 | `ProductSearch`, `Numbers` | "Run the audit" shows a cost on the button. `source.audit_start` is `WRITE` with no release, so nothing asks before the money is spent | Decide | Design changed. `source.audit_start` stays `WRITE` with no release, and [09](09-engine-search.md) §5.1 says why: the cost is an estimate taken from the product's budget, and a run that would pass its budget stops and says so |
| 30 | `ProductProfile`, `ProductAssets` | "Edit" on names and trademarks, and "Edit the script" on the capture plan, have no operation (§13, rows 8 and 3) | Design | Design changed. `fact.names_get` and `fact.names_set` for the names, `asset.capture_plan_get` and `asset.capture_plan_save` for the script (§13, rows 8 and 3) |
| 31 | `Main`, `Approvals`, `ProductStores`, `ProductAssets`, `ProductNumbers`, `Insights` | The store listing experiment is described in different ways: what the variants change, and a route chip that names an API where the kit's own world file says Browser | Mockup | Mockup changes, and it is done |
| 32 | `Approvals`, `ApprovalDetail`, `Calendar`, `Sequences`, `SequenceDetail`, `Mailboxes` | The email waves disagree across screens: the size of the first wave, which sequence waits and who asked for it, and one fingerprint shown for two different releases | Mockup | Mockup changes, and it is done |
| 33 | Phone | Eight phone screens are drawn. [05](05-apps.md) §1 has one route tree with three widths, so every address opens on a phone. The reduced "desktop only" form of §5 is this chapter's proposal and is not drawn | Decide | Design changed. Every address opens on a phone. A "Phone" line names the phone screen that is drawn, or says "single column, not drawn" (§5, [05](05-apps.md) §1) |
| 34 | `Main` | The headline is a count of the things that need the person, with their minutes. The third group of the queue is "Unblock an agent", as if the agents stood still. Nothing says how long the platform goes on alone or what went out by itself | Mockup | Design changed, and the mockup changes. The screen leads with "Runs alone until" and the first stop, then "Went out by itself", then the queue, whose groups read "Approve", "Post by hand (optional)" and "Would move faster with you". The group ids stay (§8.1, [28](28-running-alone.md) §7, [17](17-design-language.md) §4.1) |
| 35 | `Approvals`, `ApprovalDetail` | No Standing tab. Nothing on a card says why the request still waits. A reminder mark after 2 and 5 days | Mockup | Design changed, and the mockup changes. The tab opens `StandingApprovals`, each card says why it waits, and a request is in every digest and is nudged once, 24 hours before it expires (§8.2, §8.3, [28](28-running-alone.md) §2 and §8.1) |
| 36 | `WeeklyReview`, `StandingApprovals`, `StandingApprovalDetail` | The three screens were not drawn, and no chapter described them | Design, and the mockups draw them | Design changed: §8.9 to §8.11, from [28](28-running-alone.md) §2 and §7. The mockups draw the three screens in the group `daily` |
| 37 | The side menu | Work ended at Chats | Mockup | Mockup changes, and it is done: `APP_NAV` has "Weekly review" after Chats (§2.1) |
| 38 | `Onboard4Plan`, `Onboard5Connect` | Onboarding ended at "Start the plan". Nothing said which items the platform carries out alone, and no standing approval was offered | Mockup | Design changed, and the mockup changes. Step 4 says for each item how it runs. Step 5 ends by asking how much the platform should do alone and offers starter standing approvals, each with three examples (§7.5, §7.6, [28](28-running-alone.md) §7) |
| 39 | `Sequences`, `SequenceDetail`, `ProductStores`, `Lessons`, `Revision`, `Calendar` | "Released once" is the only way a sequence is released. A reply to a review always waits for a yes. A lesson and a revision wait without end. The calendar does not tell what goes out by itself from what waits | Mockup | Design changed, and the mockup changes: `email_first` by audience rule, `review_reply` by star range, lessons and revisions decided after the wait with Undo, and the horizon on the calendar (§8.7, §10.6, §11.5, §11.6, §12.4, §12.6, [28](28-running-alone.md) §2 and §4) |
