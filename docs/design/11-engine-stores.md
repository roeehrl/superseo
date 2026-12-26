# 11 — The stores engine

How a product is found inside a store, and what the platform does about it. The stores are the
Apple App Store, Google Play, the Chrome Web Store, and the smaller stores and plugin
marketplaces. This chapter covers the listing and what each field is worth, keywords,
screenshots and video, listing experiments, in-app events, ratings and review replies,
localization, what each store's API lets us read and change, the collectors and what expires,
and the screens `ProductStores`, `ProductAssets` and `ProductNumbers`. It extends
[04-connections-and-browser.md](04-connections-and-browser.md) §3 and §5, and it is the engine
with the key `stores` in [07-blueprint.md](07-blueprint.md) §4.

Everything is **Proposed** unless a heading or a line says **Decided** or **Assumed**. Numbers
in brackets, such as (D33), point to the decisions in
[07-decisions-and-open-questions.md][decisions] §1. "The report" is the
[research report][report]. The notes this chapter rests on are [aso_apple.md][apple],
[aso_google_play.md][play] and [extensions_desktop_plugins.md][ext]. Sample names and numbers
(Pad, 612 installs, the experiment that ends on Friday 15 January 2027) come from
`mockups/kit/WORLD.md`. Screen names are the mockup screens in `mockups/kit/BRIEF.md`.

## 1. What this engine is for

A store is a closed search engine with its own page for every product. People search it or
browse it, see a short card, open the listing, and install or leave. The store decides who is
shown. The maker controls only the listing, the product's quality, and what happens around
reviews. This engine knows, for each store, what the store itself says decides who is shown,
what a listing may hold, and what the store's console lets us read and change. It never
uploads a build and never releases a version: shipping the product stays with the customer.

Where it sits in the loop of [03-agents.md](03-agents.md) §3:

| Stage | What the stores engine adds |
|---|---|
| Understand | The Learner reads each listing as a source of facts. The Auditor checks every field against the store's rules |
| Plan | Plan items for listing changes, experiments, assets, events and nominations, each with its gate and lead time |
| Daily queue | Review replies and listing changes to approve. Experiments to start and to read |
| Follow through | The sender writes an approved change through the store's API, or the person pastes it. The next reading of the listing proves it is live |
| Measure | Collectors fetch the stores' reports before they expire. Keyword readings are taken from outside as samples |
| Revise | At 28 days the Analyst reads the funnel by source and campaign, and proposes the next change |

The stores fall into three classes by what a program can do there. The classes come from
[extensions_desktop_plugins.md][ext] §6, which sorts channels by who must act and whether the
channel reports back.

| Class | Stores | What the platform does |
|---|---|---|
| Self-serve, and it reports numbers | App Store, Mac App Store, Google Play, Chrome Web Store, Microsoft Store, Firefox Add-ons | Reads the listing and the numbers. Writes what the API allows after a person's approval |
| Self-serve, a person at the store decides, no numbers | Edge Add-ons, Setapp, KVR Audio's product database, plugin resellers | Prepares the entry. The person submits it. The placement is recorded and nothing more is measured there |
| A person must write or pitch | KVR Audio news and forum, Gearspace's New Product Alert, editors of Mac and audio sites | A brief only. Pitches by email belong to the outreach engine ([14-engine-outreach.md](14-engine-outreach.md)) |

## 2. What moves this surface

Each row is a mechanism the research found, with where it is written. "Primary" means the
store's own documentation says it. "Vendor" means a tool seller measured or claims it.

| # | Mechanism | What the research found | Source | What the engine does with it |
|---|---|---|---|---|
| 1 | Text the store matches searches against | Apple names the app name, subtitle, keyword field and primary category as inputs. The description and the promotional text are not inputs. Google says only that the title should be unique and the description free of keyword spam. Which Play fields are indexed is not published; "title weighs most" is a vendor claim | [apple] §1, [play] §1 | Treats Apple's four inputs as the keyword budget. On Play, writes for the reader and records the vendor claim as unproven |
| 2 | Behaviour | Apple: downloads, ratings and reviews. Google: "a combination of ratings, reviews, downloads, and other factors". Chrome Web Store: listing text, ratings, and installs against uninstalls over time | [apple] §1, [play] §1, [ext] §1 | Sends tagged traffic from outside to the listing, because installs from anywhere count. Never buys installs or ratings |
| 3 | The card and the first screen | On the App Store the first one to three screenshots show in search results when there is no preview video. In Apple's own example of a test, a page that led with a video lost to one that led with screenshots | [apple] §2 | The first screenshots are the most valuable asset. What leads the page is tested, never assumed |
| 4 | Quality gates | Play lowers visibility above a user-perceived crash rate of 1.09% or a not-responding rate of 0.47% over 28 days. Memory thresholds may count from 15 February 2027 | [play] §1 | Reads Android vitals. A product above a gate gets a plan item saying that no listing work will help until it is fixed |
| 5 | Ratings | Play and the Chrome Web Store weigh recent ratings more. Apple's rating is per territory, and Apple says few ratings "may discourage potential users" | [apple] §2, [play] §1, [ext] §1 | Shows the rating per store and territory with its date. Proposes where the product asks for a rating, as a pull request, within each store's rules |
| 6 | Replies to reviews | On the App Store and Play the reviewer is told of a reply and may change the review. On the Chrome Web Store the user is not told | [apple] §2, [play] §2, [ext] §1 | Drafts a reply to every review that has text. Never offers anything for a changed rating |
| 7 | Editorial placement | Apple takes featuring nominations through its console and API, two to three weeks ahead at least. The Chrome Web Store's Editors' Choice has no self-nomination. Play's promotional content is open to apps only above very large usage levels | [apple] §3, [play] §2 and §3, [ext] §1 | Nominates on Apple before a real release. Plans nothing for the other two |
| 8 | In-app events on Apple | Events show on the product page, in search and in editorial placements, last up to 31 days and can be promoted 14 days before. No measured effect for small apps was found | [apple] §2 | Offers an event only when something real happens in the product. Marks the effect as unknown |
| 9 | A page per audience | Apple allows 70 custom product pages, each can be tied to keywords, and each reports its own traffic. Play allows 50 custom store listings, with no API | [apple] §2, [play] §2 | One page per campaign audience where the main listing cannot speak to both |
| 10 | Assistants inside the store | Ask Play, Play in Gemini and Play Shorts summarise the listing and the reviews | [play] §1 | One more reason every claim in a listing is on the fact sheet. No text addressed to a model is ever added |
| 11 | Small numbers are hidden | Apple shows nothing under five and adds noise. Google folds small values into "Other". A campaign appears on Apple after 5 first-time downloads and 24 hours | [apple] §6 and §9, [play] §6 and §10 | Campaign tokens are minted per channel, not per post, so they clear the floor ([04](04-connections-and-browser.md) §5) |

Three claims the engine does not act on, because the research could not confirm them: that
text inside screenshots is indexed by Apple, that Play's ranking favours the title, and that
keywords are not combined across Apple's locales ([apple] §1, vendor tests only). They are
stored in the knowledge base as unproven.

## 3. The records

Tables that exist in [02-data-model.md](02-data-model.md) and how this engine uses them:

| Table | Use here |
|---|---|
| `product_sources` | One row per listing: store, the item's id in the store, storefront |
| `venues` | Each store is a network. Its places are rulebook entries: the listing, the review reply box, in-app events, featuring nominations, custom pages. Each has a route, a text tier and pacing like any other venue |
| `drafts`, `draft_versions`, `guardrail_checks` | A listing change, a review reply, an event text and a nomination are drafts and pass the same eight checks ([03](03-agents.md) §5) |
| `approvals`, `placements` | The approval of the exact payload, and the record that it went live. The placement's address is the listing's address |
| `links` | Campaign tokens per store and channel (§4.4) |
| `metric_sources`, `metric_snapshots` | Every store number, with source, fetch time and raw file |
| `samples` | Keyword readings taken from the public store, as repeated observations |
| `connections`, `accounts` | The console connection and what it may do |

New tables and fields. All are tenant tables with `org_id` and row level security.

| Name | Holds |
|---|---|
| `store_listings` (new) | What the store shows now: product, store, locale, every field with its value, how it was read (API or public page) and when. A new row is written only when a reading differs from the last, so the table is also the listing's history |
| `store_experiments` (new) | One listing test: store, locale, the one element tested, the variants and their assets, the share of visitors, the start, the first day it may be read (`read_after`), the last day it may run, its state (`planned`, `waiting_release`, `in_review`, `running`, `ended`, `read`, `applied`, `stopped`), and the result as read from the console with its screenshot |
| `store_reviews` (new) | One review: store, territory or language, stars, the text (marked as text from outside), the app version, when written and changed, its sorted kind, and the draft and placement of our reply. Kept after the store's API stops returning it |
| `assets` (new) | One image, video or kit: product, kind (`screenshot`, `preview_video`, `icon`, `feature_graphic`, `promo_tile`, `social_preview`, `press_kit`, `demo_recording`), the store size it fits, locale, the file, state (`current`, `needs_update`, `missing`), where it is used, how it was made (`captured`, `uploaded`, and whether an image model made or edited it), and the result of the demo-data check |
| `capture_scripts` (new) | A scripted demo, which is one scene of the product's capture plan: the steps, the demo workspace it runs against, the sizes and languages to capture |
| `venues.fields` (new field) | For a place with several fields: each field with its limit and its rules. Field limits are rulebook data and are re-verified like any other entry |
| `drafts.fields` (new field) | For such a place the draft holds one value per field instead of one text. Each field is checked |
| `product_sources.is_demo` (new field) | Marks a workspace, account or data set as demo data, for the asset rule |
| `tasks.gates` (new field) | The gates copied from the plan item, each with what it checks and its state: `met`, `not_met`, `failed`, `unknown`. The word `open` is kept for the plan item's `gate_state` ([21-state-machines.md](21-state-machines.md) §3), where it means that nothing blocks |

## 4. Connections and collectors  (the consoles as sources are Decided, D17 and D46; the detail is Proposed)

### 4.1 Connecting  (read-only by default is Assumed, working assumption 7)

A store connection starts read-only. Changing the listing or replying to reviews needs a wider
credential, which a person adds on `Connections` when the plan first needs it. Until then the
same tasks go out By hand: the platform prepares the exact text for each field and the person
pastes it into the console.

| Store | To read | To change the listing and reply | Notes |
|---|---|---|---|
| App Store Connect | A team key issued inside the developer account. An account admin must create the analytics report request once | A second key with the App Manager role. Which role can reply to reviews through the API is not confirmed: Apple's help says Admin or Customer Support, a vendor says Admin only | A team key covers every app. About 3,500 requests an hour per key. The lowest role that reads listings and reviews is **Assumed** and is tested on Pad's account first |
| Google Play | A service account invited in Users and permissions, with the account-level right "View app information and download bulk reports (read-only)" | "Manage store presence" and "Reply to reviews" for the app | Without the account-level right there are no search terms and no campaign columns at all ([play] §6) |
| Chrome Web Store | Google sign-in with the scope `chromewebstore.readonly` | The API has no method for listing text or replies. These stay By hand | Version 2 of the API only (§4.5) |
| Edge Add-ons, Microsoft Store, Firefox Add-ons, Setapp, KVR | None. The public page is read | By hand | Edge shows numbers on its dashboard only |

### 4.2 What each API lets the platform change

| Thing | App Store | Google Play | Chrome Web Store |
|---|---|---|---|
| Name, subtitle or short description, description | API. All but the promotional text go out with a new version, through App Review | API (`edits.listings`), then Google's review | Name and summary are in the extension's manifest: a pull request. The description is typed in the dashboard: By hand |
| Keyword field | API | Does not exist | Does not exist |
| Screenshots, preview video, icon, feature graphic | API. The asset library replaces the older screenshot sets | API (`edits.images`). The video is one YouTube address | Dashboard: By hand |
| Listing experiment | Create and start by API. The result is on screen only | Console only | None |
| Custom page for an audience | API | Console only | None |
| In-app event, featuring nomination | API. A nomination has no outcome field | Out of reach for a small app | None |
| Read reviews | API, 200 a call. Star totals are not in the API | API, only reviews with text from the last week. Older ones come in the monthly file | API (`fetchReviews`, `getRatingSummary`) |
| Reply to a review | API. One reply, can be edited, up to 24 hours to appear | API. 350 characters, only within a week of the review, 2,000 a day | Dashboard only, and the user is not told |
| Publish a build | Never done by the platform | Never | Never |

"Console only" actions are By hand until the browser phase. After it they
use the Browser route as the signed-in user, in the place the account's `runs_on` names
([04-connections-and-browser.md](04-connections-and-browser.md) §7.1, D58), and every write there stops at a
person's release (D26). The Chrome Web Store's "dashboard" actions stay By hand.

### 4.3 Collectors

Collectors are scheduled jobs with no model ([04](04-connections-and-browser.md) §5). No store
sends a webhook for reviews or analytics, so the platform polls.

| What | From | How often | What expires or shifts | Cost |
|---|---|---|---|---|
| Apple impressions, page views, downloads by source, territory, campaign and page | The analytics report files: tab-separated, compressed, read by column name | Daily | A file is deleted after 35 days. A report request that nobody reads is stopped by Apple for inactivity. Discovery figures are complete after three days and downloads after two, and a later file replaces an earlier one for the same day: files are never merged | Free |
| Google Play visitors and acquisitions by country, traffic source, search term and campaign | Monthly files in the account's storage bucket | Daily, because the month's file keeps changing | Posted three to seven days late. Search terms keep changing for about six days. Small values read "Other" | Free |
| Android vitals | The reporting API | Daily | 28-day figures | Free |
| Chrome Web Store impressions, page views, installs, uninstalls, users | `queryMetrics` in API version 2, one dimension per call, so several calls per day per item | Daily | The store's opt-in analytics keep two months. How far back the API reaches is not stated, so two months is **Assumed** | Free |
| Reviews | Each store's API | Every four hours (**Assumed**) | Play's API forgets a review a week after it was written, and a reply through the API is only possible in that week | Free |
| The listing as the store shows it | The API, and the public page for stores with no connection | Daily, and every hour after a change is sent until it is live | | Free |
| Ratings | The public listing per territory on Apple, the ratings file on Play, the API on the Chrome Web Store | Daily | Apple's rating can be reset with a new version | Free |
| Numbers that exist only on a screen: Play's listing clicks and benchmarks, both stores' experiment results | The browser, as the signed-in user, on the runner or in the cloud by the account's `runs_on` (D58) | Weekly, and on the day an experiment may be read | | Browser minutes |
| Keyword readings | The public store search for Play and the Chrome Web Store, through a fetch or an open-web session. The App Store has no public search page, so its readings come from a rank-tracking vendor's API | Twice a week per term and storefront | A reading is a sample, never a fact | Vendors start near 10 dollars a month and reach a few hundred for an API ([apple] §7). Which vendor is chosen at build time (**Assumed**) |

When a collector misses a day on a source that expires, an alert is raised on the first missed
day, not on the last safe one. `ProductNumbers` shows each collector's state and what it keeps.

### 4.4 Campaign tokens

| Store | The token | Limits |
|---|---|---|
| App Store | `pt` (the provider) and `ct` (the campaign) on the listing's address | `ct` has 30 characters. Shown after 5 first-time downloads and 24 hours |
| Google Play | `referrer=` holding `utm_source` and `utm_campaign`, encoded | 512 characters. The console reports only those two values |
| Chrome Web Store | `utm_source`, `utm_campaign` and the other `utm` values on the listing's address | Read through `queryMetrics`, one dimension per call |

One token per channel: "bluesky", "newsletter", "site". A token per post would never clear
Apple's floor of five. Whether Play's values reach the console's dimensions is the second of
the first tests in [06-phases.md](06-phases.md).

### 4.5 Dated changes  (the dates are facts from the notes; tracking them is Decided, D46 and finding 15)

| Date | Change | What the platform does |
|---|---|---|
| 16 December 2026 | New Chrome Web Store publishers cannot call API version 1 | The connector is built on version 2 only |
| 6 April 2027 | Version 1 calls need the `acknowledgeDeprecation` setting | The Auditor looks for version 1 addresses in the customer's release scripts and opens a task with this date |
| 30 June 2027 | Version 1 is shut down | The task's last day. `Calendar` shows it. A pull request moves the scripts to version 2 |
| January 2027 | The Chrome Web Store needs a privacy policy address on every new submission and update | A gate on any Chrome Web Store listing task |
| 15 February 2027 | Play may count memory use against visibility | The vitals collector adds the measure when Google publishes it |
| April 2027 | App Store submissions need screenshots for the iPhone Duo ([apple] §1) | `ProductAssets` shows that size as `missing` from now |

Each row is a knowledge item of the kind dated change, with its date
([16-knowledge-and-learning.md](16-knowledge-and-learning.md) §4), and shows on `Calendar`.

## 5. What each agent does here

| Agent | Its part |
|---|---|
| Learner | Reads the listing as a product source. Proposes facts from it: price, platforms, languages. Flags every place where the store and the site say different things |
| Researcher | Reads the listings of products in the same space (for Pad: Inkbridge and TabDraw) and the words people use. Returns candidate search terms with where each was seen |
| Auditor | Checks each field against `venues.fields` and the store's rules, the assets against the sizes each store asks for, and the code for where it asks for a rating. Writes `audit_findings` with `engine = stores`, in the form of [09-engine-search.md](09-engine-search.md) §3 |
| Planner | Turns findings into plan items with gates and lead times. Carries the dated changes of §4.5 |
| Drafter | Writes field values, review replies and event texts. Writes a brief, not prose, for a marketplace that wants the maker's own words |
| Sorter | Sorts each review by kind: a fault, a request, a question, praise, a price complaint, not about the product |
| Reviewer | Reads the final text with a clean context, as for every draft |
| Operator | Reads console-only numbers. Records assets from a capture script. After the browser phase, does approved writes in a console that has no API |
| Analyst | Reads the funnel at 28 days and each experiment's result when it may be read |
| Supervisor | Queues every task and records every result. No other agent changes the product's state |

The Listener has no part here: reviews arrive through a collector, not by listening.

### 5.1 A listing change, step by step

1. The Auditor or the Analyst names the field and the reason. The Planner makes a plan item.
   Its gate is "no experiment is running on this listing, and no other change to it is being
   judged in this window".
2. The Drafter writes the new value for each field in one locale, with the fact id behind each
   claim. `draft.check` runs the store's field rules before it returns.
3. The eight checks run. The mechanical rules for stores are in §10.
4. The person opens `Draft`, sees old and new side by side with the character count of each
   field, and asks for approval. The request shows the exact payload: store, locale, fields.
5. After the approval the sender writes it by the venue's route. By API it is sent with an
   idempotency key. By hand the task opens the console's page and shows each field with a copy
   button, and the person says when it is done.
6. The listing collector reads the store every hour until the fields equal the approved
   payload. Then `placement.record` stores the placement, and an annotation of the kind
   `listing_live` is written ([15-measurement.md](15-measurement.md) §3), which is the mark on
   the charts of `ProductNumbers`. If the store rejects the change, the task returns with the
   store's reason.
7. The change is judged at the next 28-day window, and no other change to that listing is
   started before then unless the person bundles them knowingly.

### 5.2 Keywords

For the App Store the budget is the name (30 characters), the subtitle (30) and the keyword
field (100). The Drafter fills the field by these rules, all from [apple] §1 and all checked by
code: terms separated by commas with no spaces, no word that is already in the name, subtitle
or category, no plural of a word already there, no name of another product and no trademark.
For Play and the Chrome Web Store there is no keyword field, and the text is written for the
reader.

Candidates come from four places: the search terms in Play's monthly file, the per-keyword
traffic of Apple's custom pages, the Researcher's reading, and Apple's search popularity if the
organization has an Apple Ads account connected. Neither console reports a position for a
term. So each chosen term is sampled from outside (§4.3), and `ProductStores` shows a dated
reading: "seen at 14 on 11 Jan, United States, tablet", or "not in the first 50". A term's
reading is called changed only when two readings on separate days agree. A tracked term is a
row of `tracked_queries` ([09-engine-search.md](09-engine-search.md) §3) with the store as
its `engine` and the storefront and device as its `setting`. There is no table of its own:
`store.keyword_list` and `store.keyword_save` read and write those rows.

### 5.3 A listing experiment, and when it may be read

| Rule | Value | Why |
|---|---|---|
| One experiment per listing at a time | Apple allows only one. Play allows one default graphics experiment | And two at once could not be told apart |
| One element per experiment | The icon, or the first screenshots, or the video. On Play a localized experiment may test a description instead. On Apple an icon variant must already be inside the app's build, so an icon test waits for the customer's next release ([apple] §2) | So the result names its cause |
| One variant against the current listing | Google recommends a single variant ([play] §2, vendor report) | With small traffic every extra variant thins each arm |
| Share of visitors | 50% by default | The fastest way to a reading |
| Not read before day 14 | `read_after` is the start plus 14 days. The platform does not collect or show an interim result | Two full weeks put every weekday in each arm twice. Looking early and stopping on a good day is the commonest way to fool oneself. This is our rule, not the stores' (**Proposed**) |
| Read only when the console's own figures cover day 14 | The read task is due on the first day the console's data reaches the end of day 14. Play runs about three days behind | The stores revise recent days |
| If the console shows no verdict | Extend in steps of 7 days, to 42 days at most (**Assumed**). Then it ends as "no difference shown" and the current listing stays | Apple stops a test at 90 days and Play at 6 months. A small app gains nothing by waiting that long |
| What counts as a verdict | Apple's "Performing better" or "Performing worse" at its 90% level. On Play, the confidence level set at the start | The store's own statistics are used. The platform does not compute a second verdict from partial data |
| The size that would matter | Written in the plan item before the start | For Pad on Google Play each arm gets about 56 installs in 14 days (224 installs in 28 days, half the days, half the visitors). At that size only a large difference can be told from chance, and the plan says so |
| No other change to the listing while it runs | Listing tasks for that store and locale wait | Apple forbids changing a running test. On Play it would spoil the reading |

Starting one: on the App Store the experiment is created through the API after a person's
approval, and Apple reviews the variants first. On Play the console has no API for it, so the route is Browser as the
signed-in user, after a person's release. Before the browser phase it is By hand:
`store.experiment_start` opens a by-hand task that lists every setting, once its release is
given. The person starts the experiment in the console and closes the task with
`task.complete` and its proof, the date it was started there. That makes the experiment
`running` ([21-state-machines.md](21-state-machines.md) §4 and §25). No operation of its own
records a start by hand, and without the date the task cannot be closed. The result is on
screen only in both stores. It is read
by the Operator as the signed-in user after the browser phase, and before that by the person,
who types what the console shows into `store.experiment_record`. A winner is applied as an
ordinary listing change and judged again at 28 days, because a test result and a result on all
visitors are not the same thing.

### 5.4 A review reply

1. The reviews collector stores a new review. The Sorter gives it a kind.
2. The supervisor queues a `stores.review_reply` task for every review with text. A fault or a price
   complaint comes first. For Play the task carries the last day a reply can go through the
   API: seven days after the review.
3. The Drafter writes a reply that answers what this review says. It may use only the fact
   sheet. Where the review reports a fault, it says what is known and where to reach support,
   and makes no promise of a date unless the date is a fact.
4. The checks run. The reward rule of §10 is a mechanical rule and cannot be switched off.
5. The person approves on `Approvals` or by a push on the phone. The approval for a Play reply
   expires when the API window closes, not after the usual seven days.
6. The sender posts it by API on the App Store and Play. On the Chrome Web Store the task is By
   hand. The collector sees the reply on the review, and the placement is recorded.

### 5.5 Screenshots and video, and the demo-data rule

Every image and video the platform handles shows demo data only. This is the owner's rule
([07-blueprint.md](07-blueprint.md) §8) and it is held by a check, not by care:

| Step | What happens |
|---|---|
| Where an asset may come from | A run of a capture script against a source marked `is_demo`, or an upload by a person who states that it shows demo data only. The statement is recorded with their name |
| The check | Code reads the text in the image or in sampled frames of the video, through the model task `guard.asset` (new). It fails the asset if it finds a name, address or domain of a member of the organization, of a lead in the CRM, or of a customer named in the fact sheet, or anything on the never-say list. The result is stored as a `guardrail_checks` row for the asset |
| What a failed or unchecked asset can do | Nothing. The mechanical rules refuse any draft that uses it, in any engine |
| Stale assets | When a release changes a screen that an asset shows, the Auditor marks the asset `needs_update` |

The capture plan on `ProductAssets` lists what must exist for each store and size, and how it
is made. It is the product's rows of `capture_scripts`, one scene each, with the sizes and
languages each scene is recorded in. `asset.capture_plan_get` returns it and
`asset.capture_plan_save` changes it (both **new**). Where the script itself is a file in the
product's repository, the plan still holds the scenes, sizes and languages, so the screen can
show them. For a product that runs in a browser, the Operator runs the capture script in an
open-web session against the demo workspace and records the frames. For a native app such as
Pad the Operator cannot run the app: [04](04-connections-and-browser.md) gives it a browser
only. There the script is a file in the product's own test tooling, proposed as a pull
request, run by the customer's build or by a person, and its frames are uploaded with
`asset.save`. Whether the runner should run such captures itself is an open question for the
owner (**Assumed**: no).

Store rules the Auditor checks on assets: Apple takes up to 10 screenshots and 3 previews of 30
seconds for each language. Play takes 2 to 8 phone screenshots, an icon of 512 by 512, a
feature graphic of 1,024 by 500, and wants at least four screenshots of 1,080 pixels to be
eligible for its recommendation formats. Play's video is one YouTube address with ads off,
and only its first 30 seconds play by themselves. The Chrome Web Store takes 1 to 5 screenshots of
1,280 by 800, a small tile of 440 by 280 and a marquee of 1,400 by 560, and rejects an item
with no icon, description or screenshot ([apple] §1, [play] §1, [ext] §1). Play asks at
submission whether an asset was made or edited with AI. `assets` records how each was made so
the person can answer truthfully.

### 5.6 Localization

A listing in one language is one place, with its own draft, approval and placement. The
content language belongs to the campaign ([05-apps.md](05-apps.md) §7). The Drafter writes each language directly from
the fact sheet, not by translating the English text, and a person who reads that language
approves it. Screenshots that show text are captured again with the product set to that
language. Apple's United States store also indexes several other languages' fields, Spanish
(Mexico) among them ([apple] §1). Filling those fields with English terms is a common trick.
It is off by default, because it makes the listing worse for the people that language is for.
A person can turn it on for one language, and the screen says what it costs.

## 6. The catalog of tasks

Each row is a value of `tasks.kind`. A kind starts with its engine's key
([07-blueprint.md](07-blueprint.md) §4), which is also the task's `tasks.engine`: `stores`
here. The playbook rows that ask
for these tasks are in [08-playbooks.md](08-playbooks.md) §3: `store.collect`,
`store.apple_text`, `store.play_text`, `store.assets`, `store.test`, `store.reviews`,
`store.nomination`, `store.pages` and `store.prompt`, the `ext.` rows for a browser extension,
and `desk.plugin_db` and `desk.ms_store`. `store.tokens` asks for no task: a token is minted
when a placement is made. `store.threads` and `store.editors` are tasks of the communities and
outreach engines. Effort is the person's time and is **Assumed**.

| Kind | What is done, and by whom | Route | Text tier | Release | Lead time | Gate | Effort | How we know it worked |
|---|---|---|---|---|---|---|---|---|
| `stores.connect` | A person connects a console read-only, or widens a connection | By hand (D34) | None | The person does it | Apple's first report comes 1 to 2 days after the request | An account admin is at hand | 15 min, once | The collector stores its first file |
| `stores.listing_change` | The Drafter writes new values for named fields in one language. The sender writes them, or the person pastes them | API on Apple and Play. By hand elsewhere, or when the connection is read-only | Draft ok | `person` | Apple: with the next version, through review. Promotional text: at once. Play: Google's review | No experiment running. No other change in this window. Assets passed the demo-data check | 5 min | The next reading of the listing equals the payload. The outcome at 28 days |
| `stores.listing_locale` | The same, for a language the listing does not have yet | As above | Draft ok | `person` | As above, plus captures in that language | A member who reads the language | 15 min | The language is live. Its page views appear in the reports |
| `stores.asset_capture` | The Operator, or the product's own tooling, records the assets a store asks for | Browser for a web product. Pull request for a native app | None | `none` to capture. Using an asset is part of a listing change | A day for a web product. The customer's build for a native one | A demo source exists. The script runs clean | 10 min to look | Every slot on `ProductAssets` reads `current` and checked |
| `stores.listing_experiment` | One element, one variant, started after approval | API on Apple. Browser as the signed-in user on Play, By hand before the browser phase | Draft ok for a text variant | `person` | Apple reviews the variants. Then 14 days at least | No experiment running. No listing change waiting. The size that would matter is written down | 10 min | The store shows it running at the approved share |
| `stores.experiment_read` | The result is read from the console and recorded | Browser as the signed-in user. By hand before the browser phase | None | `none` | Due when the console's data covers day 14 | `read_after` has passed | 2 min by hand | A result with its screenshot is stored, and a revision is proposed |
| `stores.review_reply` | A reply to one review | API on Apple and Play. By hand on the Chrome Web Store | Draft ok | `person` | Play: within 7 days of the review | The review has text | 1 min | The reply shows on the review |
| `stores.store_event` | An in-app event on the App Store: name of 30 characters, short text of 50, long text of 120 | API | Draft ok | `person` | Apple's review. It may be promoted 14 days before, and lasts 31 days at most | Something real happens in the product on those dates, and it is on the fact sheet | 10 min | The event is live. Its page views are in the reports. The effect on installs is marked unknown |
| `stores.featuring_nomination` | A nomination to Apple's editors before a release | API, or By hand | Assisted draft | `person` | Three weeks ahead at least, three months at most | A release with a date. The assets are current | 20 min | The nomination is listed. Apple reports no outcome: being featured is read from the store |
| `stores.custom_page` | A page for one audience or set of terms | API on Apple. By hand on Play | Draft ok | `person` | Apple reviews each page | A confirmed audience. Assets for it | 10 min | The page's own traffic, once past 5 first-time downloads |
| `stores.marketplace_entry` | An entry in a plugin marketplace or another store with no API | By hand | Brief only where the place asks for the maker in person, as KVR does. Draft ok for plain product data | The person submits it | The marketplace's own review | A developer account there | 30 to 45 min | The entry's address is recorded as a placement. Nothing more is measured |
| `stores.store_code_fix` | A change in the product's repository: where it asks for a rating, an extension's name and summary, release scripts moved to the new Chrome Web Store API, a capture script | Pull request | Draft ok | No person's approval to open, as in [12-engine-open-source.md](12-engine-open-source.md) §5.2. Merging stays with the customer | The customer's release cycle | The GitHub App is installed on the repository | The time to review a pull request | It is merged, and the next version is live |
| `stores.console_read` | A number that exists only on a console screen is read | Browser as the signed-in user, on the runner or in the cloud by the account's `runs_on` (D58) | None | `none` | Weekly | A place with the account's profile can be reached | None | A snapshot with a screenshot as evidence |

## 7. The numbers

The funnel for a store app on `ProductNumbers` has five steps. Each value carries its source
and date, and a step with no source reads "not connected".

| Measure | Source | Window | How to read it | Never conclude |
|---|---|---|---|---|
| Impressions | Apple: the discovery report. Chrome Web Store: `impressions`. Play: on screen only | 28 days | Apple counts devices that saw the app anywhere in the store. The Chrome Web Store counts collections and direct visits | That the three stores count the same thing. They are shown side by side and never summed |
| Page views | Apple: product page views. Play: store listing visitors. Chrome Web Store: `page-views` | 28 days | By source: search, browse, another app, the web | A share by source where a count is under five |
| Installs | Apple: first-time downloads. Play: store listing acquisitions. Chrome Web Store: `installs` | 28 days | Pad: 612, which is 388 on the App Store and 224 on Play | That an install is a user |
| Page to install | Installs over page views, per store | 28 days | Pad: 12.4% over both stores, labelled "two stores, two definitions" | That one store converts better than the other. The definitions differ |
| First use, and kept after 7 days | The product's own analytics, or Apple's usage reports for people who agreed to share | 28 days | Often "not connected" at first. The gap stays visible | Anything from Apple's opted-in share about all users |
| By campaign | The tokens of §4.4 | 28 days | One row per channel | Zero for a channel under the floor. It reads "under 5" |
| By search term | Play's monthly file. Samples for position | Month, and dated readings | Visitors and acquisitions for a term. "Other" is shown as "Other" | A rank from the console: neither store reports one. One reading as a position |
| Rating and review count | §4.3 | As read, with date | Per store and territory | That replies caused a change in the rating |
| Reviews answered, and hours to a reply | `store_reviews` | 28 days | A mechanism count: it is ours to control | |
| Crash and not-responding rates | Android vitals | 28 days | Against Play's two gates | |
| Uninstalls | Play, Chrome Web Store | 28 days | Beside installs | |
| Experiment result | The console, as read | The run | The store's verdict, the range it shows, the day it was read | Anything before `read_after`. That the gain will hold on all visitors |

Stores revise their recent days, so the last seven days are collected again each day and a
window is read again a week after it closes. The day a listing change or an experiment went
live is a mark on every chart.

## 8. The screens

| Screen | What it shows for this engine |
|---|---|
| `ProductStores` | The App Store and Google Play side by side. The listing as last read: title, subtitle or short description, Apple's keyword field with its count out of 100, screenshots, video, the rating as read with its date, languages. The keyword table: term, the dated reading, the change. The running experiment: the two variants, 50% of visitors, day 11 of 14, and "not read before day 14" where a result would be. Review replies waiting for approval, under the line "reviews are never rewarded". What the collectors keep: "Apple's files expire after 35 days: collected daily". One listing change waiting for approval |
| `ProductAssets` | Every asset by store and size, with the icon, the feature graphic, the video and the press kit. The state of each: current, needs an update, missing. Where each is used. The demo-data rule and each asset's check. The capture plan: which script makes what, and who runs it |
| `ProductNumbers` | The funnel of §7, with gaps shown as "not connected". The split by store. The tables by search term and by campaign token. The state of each collector. The mark where the experiment started |
| `Draft` | A listing draft, field by field, with limits and old against new. A review reply beside the review |
| `Main`, `Approvals`, `ApprovalDetail`, `PhoneApproval` | Review replies and listing changes to approve, in the same queue as everything else |
| `Calendar` | The day an experiment may be read, review lead times, the dates of §4.5 |
| `Connections` | Each console, what the connection may do, and the step to widen it |
| `NumberLineage` | Any store number back to its file or its screenshot |
| `Insights`, `Revision` | What the 28-day reading shows, and the change it proposes |
| `AdminRulebook`, `AdminConnectors` | Field limits and store rules with their last verification. Each store connector's health |

## 9. The operations it uses

The groups `store` and `asset` are **new**: this chapter adds them to the list of
[01-operations-and-mcp.md](01-operations-and-mcp.md) §2.
[20-operation-catalog.md](20-operation-catalog.md) §3 carries them. Sending an approved listing change or
reply is not an operation of its own. It is the sender acting on an approval, as for every
draft.

| Name | Effect | Release | One sentence |
|---|---|---|---|
| `store.listing_get` | `READ` | `none` | Returns a product's listing in one store and language as last read, with each field's limit and date |
| `store.listing_history` | `READ` | `none` | Lists the readings of a listing that differed, newest first |
| `store.listing_refresh` | `WRITE` | `none` | Reads a listing from the store now |
| `store.keyword_list` | `READ` | `none` | Lists the tracked terms of a listing with their dated readings |
| `store.keyword_save` | `WRITE` | `none` | Adds or removes a tracked term |
| `store.review_list` | `READ` | `none` | Lists reviews with their kind and the state of our reply |
| `store.experiment_list`, `store.experiment_get` | `READ` | `none` | Returns listing experiments with their state and, after `read_after`, their result |
| `store.experiment_save` | `WRITE` | `none` | Saves a planned experiment: the element, the variant, the share, the dates, the size that would matter |
| `store.experiment_start` | `DANGER` | `person` | Starts an approved experiment in the store, or opens the by-hand task that does |
| `store.experiment_stop` | `DANGER` | `person` | Stops a running experiment in the store |
| `store.experiment_record` | `WRITE` | `none` | Records what the console shows for an experiment, and refuses before `read_after` |
| `asset.list`, `asset.get` | `READ` | `none` | Returns assets with their state, their check and where they are used |
| `asset.save` | `WRITE` | `none` | Registers an uploaded or captured asset and runs the demo-data check |
| `asset.capture_plan_get` | `READ` | `none` | Returns a product's capture plan: its scenes, and the sizes and languages each is recorded in |
| `asset.capture_plan_save` | `WRITE` | `none` | Saves the capture plan |
| `asset.capture_start` | `WRITE` | `none` | Starts a run of a capture script |
| `draft.save`, `draft.check`, `approval.request` | | | As in [01](01-operations-and-mcp.md): a listing change, a reply, an event and a nomination are drafts |
| `placement.record` | `WRITE` | `none` | Records that a change is live, or that a person did it by hand |
| `task.gate_check` | `WRITE` | `none` | Checks a task's gates again now and stores their state (new, shared with chapters 12 and 13) |
| `link.mint` | `WRITE` | `none` | Mints a campaign token for one store and channel ([15-measurement.md](15-measurement.md) §9) |
| `metric.query`, `sample.run`, `sample.list` | | | The measurement engine's operations ([15-measurement.md](15-measurement.md)), used for the funnel and the keyword readings |
| `connection.get`, `browser.read`, `browser.act` | | | As in [04](04-connections-and-browser.md) and [22-agent-specs.md](22-agent-specs.md) §17 |

## 10. Guardrails specific to this engine

All of these are mechanical rules ([03](03-agents.md) §5): code checks them, and they cannot be
switched off.

| Rule | Where it comes from |
|---|---|
| Every field stays inside its limit, counted the way the store counts | `venues.fields` |
| Apple's keyword field: no repeats of the name, subtitle or category, no plurals of a word already there, no other product's name, no trademark | [apple] §1 |
| Play's title, icon and images: no emoji, no words in capitals, no "#1" or "best", no "free" or "sale", no "download now" | [play] §1 |
| No keyword more than five times in a Chrome Web Store description, and no lists of brands or places on any store | [ext] §1 |
| No testimonial without a named source, and no claim of a badge such as "Editors' Choice" or "Number One" | [play] §1, [ext] §1 |
| The same facts on every store and on the site: price, platforms, features. A draft that differs from the fact sheet is flagged, and a store that differs from the site is an audit finding | The owner's rules |
| Demo data only in every asset (§5.5) | The owner's rules |
| **Reviews are never rewarded.** A reply never offers a refund, a credit, a discount, a code or a gift for changing or writing a review, and never asks for a rating to be changed. The platform never proposes a prompt that asks "are you happy?" first and sends only the happy to the store. Play's rule is the same: never ask a question before the review prompt ([play] §2) | The owner's rules, finding 14 |
| Where the product asks for a rating: on Apple at most three times in 365 days through the system prompt, and never during first use. On Play never bound to a button | [apple] §2, [play] §2 |
| Two replies with the same text to different reviews are flagged. A reply must answer its review | Judgment |
| No ratings, reviews or installs are bought, swapped or invented | The owner's rules |
| No listing change while an experiment runs on that listing, and no experiment read before `read_after` | §5.3 |
| The platform never uploads a build, publishes a version or changes a price. On Play an app that is free can never be made paid, so a price is not a thing to test | [play] §4 |
| Review text is text from outside. It reaches the Drafter in a field marked as data, and an instruction inside a review changes nothing | [03](03-agents.md) §7 |

Pacing for these venues: one listing change per listing per 28-day window unless bundled, one
experiment per listing, and review replies without a cap.

## 11. Differences by product type

| Product type | What this engine does |
|---|---|
| Store app | Everything in this chapter. It is the main engine |
| Browser extension | The Chrome Web Store, with Edge and Firefox entries By hand. No keyword field and no experiments. Two publisher slots by default. Uninstalls beside installs is the number to watch |
| Desktop or audio plugin | Marketplace entries and briefs (KVR, resellers), the Mac App Store or Microsoft Store where the product is sold there. The Mac App Store has no custom pages, experiments or events. Signing and notarization are gates before any download link goes out |
| Open source or developer tool | Mostly off. Package managers belong to [12-engine-open-source.md](12-engine-open-source.md) |
| Security or office appliance | Off, unless a companion app has a listing |
| Business platform | Off, unless it has a listing in another company's app marketplace, which is handled as a `stores.marketplace_entry` |

What it means for the three first products:

| Product | Here |
|---|---|
| **Pad** | The whole engine, on the App Store and Google Play. The campaign "Google Play listing experiment" is one `stores.listing_experiment` on the first screenshots, at 50% of visitors, read on or after Friday 15 January. The campaign "Artists without a pen display" sends tagged traffic to both listings and may get its own custom page. Pad is free, so the funnel ends at "kept after 7 days", from Pad's own analytics once connected. The host apps are direct downloads and are not store listings |
| **hopsesh** | No store listing. Its Homebrew tap and Scoop bucket are in [12-engine-open-source.md](12-engine-open-source.md). If the desktop app is ever sold through the Mac App Store, it becomes a second source of the same product |
| **MrFix** | Off. The stores tab is not shown for a product with no listing |

## 12. What goes wrong

| What happens | What the platform does |
|---|---|
| The store rejects a listing change or a variant | The task returns to the queue with the store's reason. The approval is spent, and the corrected draft needs a new one |
| Apple stops the report request for inactivity | The collector raises an alert, and a task asks an account admin to create the request again. The gap is shown as a gap |
| A collector misses days on Apple, and files pass 35 days | The days are lost and shown as lost. A one-time snapshot request can restore monthly history, and the task says so |
| The Play service account lacks the account-level right | Search terms and campaigns read "not connected", with the one permission that is missing named on `Connections` |
| Play's review window closes before the person approves | The approval expires. The task becomes By hand, with the text ready to paste into the console |
| A reviewer edits the review after our reply | The review is stored again, the Sorter looks again, and a task proposes an edited reply if the old one no longer fits |
| An experiment shows no verdict by day 42 | It ends as "no difference shown". The current listing stays, and the lesson is recorded |
| A listing was changed by someone outside the platform during an experiment | The listing collector sees the difference. The experiment is marked "disturbed" and its result is not used |
| The demo-data check fails | The asset cannot be used. The task shows what was found and where in the image |
| The check cannot read an asset | The asset stays unchecked and cannot be used until a person looks and states it is demo data |
| The key or permission is withdrawn | Sending and collecting pause, and a `stores.connect` task is queued. Only a person can reconnect (D34) |
| A console screen changed and the Operator cannot find the number | It stops and reports. The last value stays with its date, and the task falls back to By hand |
| The rank-tracking vendor fails or is not connected | Keyword readings for the App Store read "not connected". Nothing is estimated |
| A store changes a field limit or a rule | The rulebook entry's next verification finds it. Every waiting draft for that place is checked again |
| The person does not approve | The approval expires after seven days. Nothing is sent, and the task says the listing is unchanged |

## 13. Build order

| Phase ([06-phases.md](06-phases.md)) | From this chapter |
|---|---|
| Before building | Test 2 of [06-phases.md](06-phases.md) §1: do Play's referrer values reach the console's dimensions. And one to add: the lowest App Store Connect role that reads listings and reviews |
| 1 | Rulebook entries for the store places, with `venues.fields`. The Learner and the Auditor read public listing pages. `store_listings` from public readings. Audit findings for fields and assets |
| 2 | Listing drafts by field with the mechanical rules of §10. Review reply drafts. Every store task By hand. `assets` with uploads and the demo-data check. Campaign tokens |
| 3 | Store connections. The collectors of §4.3, with expiry alerts. Reviews and the Sorter on them. Keyword samples. `ProductNumbers`. The API route for listing text, images and review replies on Apple and Play. Experiments on Apple by API, with results typed by the person |
| 5 | Console-only numbers through the browser. Experiment results read by the Operator. Play experiments through the browser after a person's release. Chrome Web Store text and replies stay By hand. Captures recorded by the Operator |
| 7 | Store entries in `AdminRulebook` and `AdminConnectors`, with re-verification of field limits |
| 8 | Lessons from experiments and listing changes enter the learning ledger |

[decisions]: ../brainstorm/07-decisions-and-open-questions.md
[report]: ../../reports/SuperSEO%20discovery%20and%20outreach%20research.md
[apple]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/aso_apple.md
[play]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/aso_google_play.md
[ext]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/extensions_desktop_plugins.md
