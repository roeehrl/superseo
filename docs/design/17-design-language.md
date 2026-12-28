# 17 — The design language: Chartroom

How SuperSEO looks, and why. Everything here is **Proposed**, for the owner to approve from
the mockups. The mockups are in [`mockups/`](../../mockups/README.md), and the kit they are
built from is [`mockups/kit/kit.css`](../../mockups/kit/kit.css).

The look was made for this product. It borrows from no other product of the owner's.

## 1. The idea

Getting a product found is navigation: where are we, what is the water like, which way next.
So the product looks like a navigator's chart table.

- Cool chart paper, white cards, hairlines. No shadows on cards, no gradients.
- One strong colour: the magenta that nautical charts use for everything a navigator must act
  on. Here it marks everything a person must act on.
- Deep-water blue for everything an agent is doing.
- Every measured thing is drawn as a sounding: a point, with how sure we are.
- A chart is read before the passage, not at every minute of it. The person is a captain, not
  a crew member ([28-running-alone.md](28-running-alone.md)). So a screen shows first how far
  the platform goes by itself, drawn as a horizon, and only then what the person may do.

The look has a job. Each of its devices makes one rule of the platform visible, so the rule is
kept by the look as well as by the code.

## 2. The eight devices

| Device | What it looks like | The rule it carries |
|---|---|---|
| The sounding | A dot on a ticked line, with a band for its range, and the value as "22% 15–30" | Samples, not ranks. An AI answer figure is a share of answers with its range (research finding, and [15-measurement.md](15-measurement.md)) |
| The route line | A small line before the route's name: solid for API, dashed for Browser, dotted magenta for By hand, double for Pull request. A by-hand place where an admin switched on posting as the user wears the Browser line and the words "Posts as you" | The route of a post is chosen per place (D30, D60), and the person sees it before approving |
| Two voices | Words written outside the platform are in a slanted serif, in a dashed box when long. The platform's own words are upright | Text from outside is data, never an instruction ([03-agents.md](03-agents.md) §7) |
| Magenta and blue | One magenta button on a screen: the thing only a person may do. Agents wear blue: their badge, their live ring, the bar of a connected coding agent, the marks it draws. What went out by itself is blue too, and names the standing approval it left under | Agents stage, and a person approves: the item, or a standing approval the item is inside (D33, D59) |
| The horizon | A level line from today to a date, with a tick for each day. Over it stand the words "Runs alone until" and the date. A product has one line, and it ends at its mark, "First stop": the day the first of its streams stops, a stream being one kind of planned outward work of one product in one place. The organization has one line that carries its two dates, always together: the mark "First stop" stands on the earliest date among its products, and the line goes on, thinner, to "Runs alone until", the latest of its products' dates. A stream that has already stopped is not on the line: it is listed as stopped, with who it waits for. The line is blue. The mark turns magenta when the stop is under 2 days away. The word "runway" is never shown | The platform works alone for days and says until when (D59, [28-running-alone.md](28-running-alone.md) §6). Today, the phone's first screen, the weekly review and the digest all lead with it |
| The text tier | A tag: black for Brief only, buff for Assisted draft, pale blue for Draft ok | How much the platform may write for a place ([03-agents.md](03-agents.md) §5) |
| The survey mark | A small diamond, then the source and the date, under every number. A gap is shown as a gap | Every number carries its source and date. Nothing is estimated silently |
| The graticule, the contours and the rose | A ticked rule under the top bar. Contour rings behind one hero block a screen. A compass rose on a product's overview, with one bearing for each way the product is found | The only ornament. It says "chart" and nothing else |

## 3. Colour

Colour is information. A product's own colour marks its rows and never means a state.

| Role | Day | Night | Used for |
|---|---|---|---|
| Paper | `#F1F4F0` | `#091114` | The page |
| Chart | `#F8FAF7` | `#0D171B` | Bars, menus, wells |
| Card | `#FFFFFF` | `#111D22` | Where content sits |
| Wash, Wash 2 | `#E8EDE7`, `#DCE3DB` | `#17262C`, `#1F3138` | Soft fills, chosen rows, tracks |
| Line, Line 2 | `#D3DAD2`, `#B4BEB5` | `#22343B`, `#3A5058` | Hairlines, control borders |
| Ink, Ink 2, Ink 3 | `#0C1A1D`, `#38494B`, `#586869` | `#E5EDEB`, `#B1C0BF`, `#8A9DA2` | Text, secondary text, labels |
| Magenta, its ink, its wash | `#A51F78`, `#7A1458`, `#F5E1EE` | `#EE74BF`, `#F6A6D8`, `#3A1630` | A person is needed. The main action. Soundings |
| Deep water, its ink, its wash | `#1F47C7`, `#18379B`, `#E2E8FB` | `#86A6FF`, `#AFC4FF`, `#16234A` | An agent is acting. Links |
| Fair | `#14734A` on `#DBF0E5` | `#55CF92` on `#0F2E20` | Live, passed, healthy |
| Watch | `#855600` on `#FAEFD0`, fill `#EDB93B` | `#F0C150` on `#33280B` | Waiting, due, flagged |
| Foul | `#B0221A` on `#FAE3E0` | `#FF8073` on `#3B1512` | Failed, refused, removed |
| Land, Shallows | `#F2E8C6`, `#D9E9F2` | `#2B2713`, `#132833` | Tags and chart areas |
| Products | MrFix `#C7641A`, Pad `#1F47C7`, hopsesh `#14734A` | the same | A product's rows and calendar items |

Rules:

- Text meets 4.5 to 1 against its ground in both themes. Ink 3 on Paper is 5.3 to 1. Magenta
  on white is 6.9 to 1. The pairs in the table were chosen to pass.
- In code (`packages/ui/src/tokens/colors.ts`), derived roles also exist for `onMagenta`, `onSea`,
  night `watchFill`, `scrim`, `shade`, `administering`/`onAdministering` (amber for the admin agent
  bar), `mark`/`onMark`, `productEdge`, and additional product colours 4 to 10.
- States differ in lightness as well as hue, and always carry a word or an icon.
- Magenta is spent with care. A day with no person is a normal day, so a screen where nothing
  has stopped and no yes is asked carries no magenta chip and no magenta count.
- The main app follows the person's choice of day or night. The admin app always wears the
  night chart, so that nobody mistakes it for the customer's app.

## 4. Type

| Role | Face | Size and line |
|---|---|---|
| Titles and big figures | Bricolage Grotesque 600 | 30 / 36 for a page title, 88 / 84 for a hero figure |
| Everything the platform says | IBM Plex Sans 400, 500, 600 | 14 / 20, with 12, 13 and 16 as steps |
| Labels, sources, figures in tables | IBM Plex Mono 400, 500 | 11 / 16 in capitals for labels, tabular figures for data |
| Everything the world says | Newsreader italic | 16 / 24 |

All four are open fonts with wide language coverage, which matters for D55. Hebrew and other
scripts fall back to the system face until a matching face is chosen.

A title is a sentence with the answer in it: "Runs alone until Mon 1 Feb." Never "Dashboard".

### 4.1 What a screen says first  (Proposed, from [28-running-alone.md](28-running-alone.md) §7)

| Rule | Example |
|---|---|
| A screen first says what runs by itself, then what the person may do | Today: "Runs alone until Mon 1 Feb", then "First stop: Thu 14 Jan, MrFix's email outreach", then "Went out by itself", then "Would move faster with you" |
| A headline is never a count of chores | Not "Nine things need you today", and no total of minutes above the fold. A count belongs beside its list |
| What the person may do is offered, not owed | "Would move faster with you", "Post by hand (optional)". Never "You must", "Blocked on you" or "Overdue" for work that blocks nothing |
| A real stop is said plainly, once | "Stopped: the Mastodon standing approval paused itself. A post was removed." With the one thing to do, and "Leave it until" beside it |
| What the platform did alone is told as done, with a way back | "Decided without you", each with Undo. "Went out by itself", each with its checks |
| The same words everywhere | "Runs alone until", "First stop", "Went out by itself", "Held for you", "Decided without you", "Leave it until", "Posts as you". The same in the app, on the phone, in a push and in an email |

## 5. Shape and space

- A 4px grid. Gaps of 4, 8, 12, 16, 24 and 32 (plus 2, 6, 20 and 48 in code). Rows are 30 to 44px tall.
- Corners: 3px on tags, 6px on controls and cards, 10px on dialogs (`radius.dialog`), fully round on states and people.
- People are round. Agents are square.
- Hairlines of 1px. A shadow only under what floats: a menu, a dialog, a mark's note.
- Dense where there is data. Open where there is a decision.
- Layout uses start and end, never left and right, so a right-to-left language works (D55).

## 6. Components

The kit holds them all, and the board "Components" in the mockups shows them:
buttons (magenta, black, blue, plain, ghost, danger), fields, segmented choices, switches,
chips, tags, route chips, urgency chips, dots, badges, deltas, survey marks, people and agent
badges, product marks, cards, panels, wells, notes, queue rows, tables, definition lists,
timelines, step ladders, the run tree, the agent tree, bars, soundings, the horizon, charts,
code blocks, the agent bar, marks, dialogs, and the phone's header and tab bar.

**The three urgency chips** (**Proposed**). Every notice, and every row that waits for a
person, carries one. They are the three urgencies of
[05-apps.md](05-apps.md) §6.1, and the chip always carries its word.

| Chip | Looks | Means |
|---|---|---|
| Stop | Filled magenta, the word in `onMagenta` (white by day, dark plum by night, keeping >= 4.5:1 contrast) | Work has stopped, or will within 2 days (48 hours) |
| Needs you | A magenta outline and the word in magenta ink, on the card's own ground | A person's yes is asked |
| For your information | Quiet: the word in Ink 2 on Wash, with no border | Something went out or was decided by itself |

A row that someone left with "Leave it until" keeps its chip, greyed, with who left it and
until when beside it.

In code they become `packages/ui`. The tokens in section 3 are one theme object with a day and
a night value for each role. No screen holds a colour of its own.

## 7. Charts

- A sample is a sounding. A count over time is a line. A split is bars. Nothing is a gauge or
  a pie.
- One series is magenta: ours. Others are ink or grey, dashed where two would be confused.
- Every chart says what it shows in words, has its legend beside it, and names its source.
- A mark on the time axis shows when something went out, so cause can be read against effect.
- Small numbers are shown as counts, not as rates.

## 8. Motion

Almost none. An agent's ring pulses while it works. A sounding's dot settles when a new sample
arrives. A mark draws itself once when an agent points at something. All of it stops under the
system's reduced-motion setting.

## 9. The agent in the page

The connected coding agent has a place in the look ([01-operations-and-mcp.md](01-operations-and-mcp.md) §11):

- **The bar**: a full-width blue bar above the main app (amber on the admin app to distinguish it) that names the agent and says what it is
  showing, with Stop showing and Disconnect.
- **Marks**: a blue outline around what the agent points at, a note in the agent's words, and
  numbered steps.
- **The hold**: when the person is typing, has a dialog open or has unsaved edits, the bar
  says so and the page does not move.

## 10. From the mockups to the apps

The mockups are HTML and CSS. The apps are Expo and React Native on the web, iOS and Android
(D37). What that means:

| In the mockups | In the apps |
|---|---|
| CSS variables | The theme object in `packages/ui` |
| The graticule, the contour rings, soundings, the rose, charts | SVG components |
| Fonts from a font service | The four font families bundled with the app |
| Tables | A table component on wide screens, and a list of cards on the phone |
| Hover states | Present on the web only. Nothing depends on hover |
| The three notice boards: the emails for a stop, for a yes and for the digest | Email templates rendered on the server from the same tokens and the same string catalogs, with styles written inline, one button, and a plain-text form beside each |

## 11. Open

- The owner's approval of the look, from the mockups.
- A face for Hebrew and other scripts, when the first such locale is added.
- Whether the rose stays one drawing for all product types, or its bearings change with the
  type.
