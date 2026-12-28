# 04 — Connections and the browser

What the platform connects to, how numbers are collected, how a post leaves, how a sign-in
code is entered, and how the browser runs. The facts about providers come from the
[research report](../../reports/SuperSEO%20discovery%20and%20outreach%20research.md), dated
2026-12-25. Everything is **Proposed** unless marked. The rules by which connections and
sessions hold for days with no person are restated here from
[28-running-alone.md](28-running-alone.md) (**Decided**, D60 and D62).

## 1. One connector interface

Each provider is an adapter in `packages/connectors` with the same four parts, so the rest of
the system does not know providers by name. A connector is code and arrives with a release.
No operation adds one: only the platform's key for it is set by an operation, in the admin
app.

| Part | Meaning |
|---|---|
| Connect | The provider-specific steps a person takes in the app, and what is stored where |
| Capabilities | What this connection can do: listen, read numbers, post, reply, read back |
| Limits | Quotas, costs per call, small-number thresholds, how long the provider keeps data |
| Health | A live check, the date of any announced change, and the date on which the credential or the sign-in will lapse, where it has one |

A connection asks for the least access that does the job. Credentials are write-only. A
connection screen is specific to its provider, because the steps differ too much to share.

**A connection that will lapse** (**Proposed**, [28-running-alone.md](28-running-alone.md)
§6). The platform works for days alone only while its connections hold, so their end is
counted and told early.

| Case | What happens |
|---|---|
| A token the platform can renew by itself | It is renewed before it ends. Nobody is told |
| A credential or a sign-in with a known end that only a person can renew: a key with a date, a consent that must be given again, a site that ends a session after a set time | The date is on the connection's health. It is counted in the date of every stream that needs the connection, and so in "Runs alone until" for each product that uses it ([28](28-running-alone.md) §6). Today and the digest name it as the first stop when it is the earliest. When it is under 2 days away, the event `runway.low` sends a `stop` notice that names the stream ([05-apps.md](05-apps.md) §6) |
| A connection or a sign-in that was lost without warning | Sending and collecting on it pause, a "reconnect" task is queued, and a `stop` notice goes out at once. Only a person can reconnect (D34). The other connections go on |

## 2. Product sources  (Owner, D5)

| Source | How |
|---|---|
| A link to a landing page, a store page or a public repository | Fetched, and read through the browser where fetching is not enough |
| A private repository | The SuperSEO GitHub App, installed by the user on chosen repositories with read access. The same app opens pull requests with fixes. Reading traffic needs the Administration permission, which the connection screen has to explain |

Every file an agent reads is written to the customer's access log.

## 3. Connections for numbers

| Provider | Connect | Gives | Gaps |
|---|---|---|---|
| Google Search Console | Google sign-in and consent | Clicks, impressions and position by query, page, country and device | Grouped AI queries are on screen only |
| Google Analytics | Google sign-in and consent | All report data, including the AI assistant channel | Visits with no referrer |
| Bing Webmaster Tools | An API key | Query, page and crawl data | AI citations are on screen only |
| App Store Connect | A key issued inside the developer account, with one step by an account admin to switch on the analytics reports. A team key covers every app | Impressions, page views and downloads by source, territory and campaign. Reviews | Search terms and rank. Values under five |
| Google Play | A service account invited into Play Console, with an account-level permission for the bulk reports | Listings, reviews, monthly report files by search term and campaign | Listing clicks, benchmarks and experiment results are on screen only |
| Chrome Web Store | Google sign-in | Impressions, page views, installs, uninstalls by campaign and source | No API for listing text or for replying to reviews: both go by hand |
| GitHub | The GitHub App | Views and clones for 14 days, top referrers, stars, release downloads | Older traffic |
| Package managers | None, public | Download counts from npm, PyPI, crates.io and Homebrew | |

A store connection is read-only by default. Changing a listing or replying to a review needs
a wider credential, which a person adds ([11-engine-stores.md](11-engine-stores.md) §4.1).

## 4. Networks: listening and the route of a post  (Decided, D30)

There are four routes: official API, browser, by hand, and pull request. A pull request is
the route for a change to a repository or a site
([09-engine-search.md](09-engine-search.md) §5.3). A community place has the first three, and
the rulebook holds one of them for each network and each action. It also holds the text tier
and the pacing. The platform fills it from the research and re-verifies each entry on a
schedule. An organization's admin can override a route per site. For four sites an admin has
one switch more, which also lets the platform's own text go out (D60, below).

| Network | Listening | An approved original post | An approved reply | Default |
|---|---|---|---|---|
| X | Official API, paid per read | Official API | By hand | API for posts, hand for replies |
| Reddit | Reddit's own keyword monitor read through the browser, or a paid alert service. No API for new apps | By hand | By hand | Hand |
| Hacker News | Official API and search, free | By hand, in the maker's words | By hand | Hand, brief only |
| Product Hunt | Official API, read-only | By hand | By hand | Hand |
| LinkedIn | None | Official API | Official API for a known post | API |
| Bluesky, Mastodon | Official API | Official API | Official API | API |
| YouTube | Official API, within quota | Official API | Official API | API |
| GitHub issues and discussions | Official API | Official API, as the member | Official API, with the maintainer's own connection, never the platform's app | API |
| dev.to | Official API | Official API | By hand | API for articles |
| Stack Overflow, Lobsters and similar | Feeds or the browser | By hand | By hand | Hand |
| Discord, Slack, Telegram | None in other people's communities | By hand | By hand | Hand |
| Directories and forms with no sign-in | | Browser, within guardrails | | Browser |

"Approved" in the two column heads means approved by a person: that exact text, or a standing
approval whose scope the text is inside (D59,
[28-running-alone.md](28-running-alone.md) §2). On a network whose route is the official API
and whose text tier is Draft ok, a standing approval of kind `post_api` or `reply_api` lets a
post or a reply go out with no person, inside its caps.

For a task that goes out by hand, the platform prepares the text or the brief, opens the right
page, and records the placement when the person reports it or when the listener sees it live.

**By-hand work is optional work** (**Decided**, D60). The platform prepares it and offers it,
and plans the effort that needs no person elsewhere: search, AI answers, stores, email,
directories and the API networks. The person is reminded once, as an `fyi` notice in the app
and in the digest, never by push. A by-hand task that nobody does never blocks anything. It
ends as `not_posted`, and the supervisor plans around it.

**"Let the platform post here as me"** (**Decided**, D60; the detail is **Proposed**,
[28-running-alone.md](28-running-alone.md) §3). Reddit, Hacker News, X replies and Product
Hunt stay By hand by default. The rulebook entry of each of the four has one switch for the
organization, for an admin: `venue.autopost_set` (`DANGER`, `confirm`, Admin, agents never),
stored on `org_venue_overrides.autopost`.

| Topic | Rule |
|---|---|
| What it does, for that place and that account | The route becomes Browser, signed in as the user. The platform's own draft may go out: the place is treated as Draft ok for this organization. A standing approval of kind `browser_post` becomes possible |
| What it does not do | It releases nothing by itself. Without a standing approval each post still waits for a person's yes |
| Pacing | Half the rulebook's pace, and never more than one post a day per account per place |
| What the person sees before confirming | What the place's own rule says about automated or generated posts, and what the account risks: a removed post, a restricted or banned account. In plain words, as a product fact |
| It stops itself | A removed post, or a warning, a restriction or a new challenge on the account, pauses the standing approval and tells a person (trips `removed` and `account_warning`) |
| The earlier rule it amends | An organization's override could change only the route. This one switch also lets the platform's text go out |

**Dated changes the planner tracks:** Reddit's public API closing in March 2027, the Chrome
Web Store API v1 ending on 30 June 2027, the next MCP revision on 30 March 2027.

## 5. Collectors

Scheduled jobs, with no model involved, except that screen-only numbers are read by the Operator. Nothing arrives by webhook for store reviews or
analytics, so the platform polls.

| Source | Why a schedule matters |
|---|---|
| GitHub traffic | Kept for 14 days. Collected daily, from phase 1 |
| Apple report files | Deleted after 35 days, and the report request stops if left unread |
| Chrome Web Store statistics | Kept for 2 months |
| Package download counters | Rolling windows |
| Search Console, Analytics, store numbers | Recent days are revised, so the last days are collected again |
| Console numbers that exist only on screen | Read through the browser as the signed-in user, weekly and on reading days |
| Samples of search results and AI answers | Each question is asked twice a week per engine, from the consumer interface through the browser. Until the signed-in browser is built, an engine that needs a sign-in is read through its API as a separate series. Stored as a share with a range, dated and tagged with the setting |

Every value keeps its source, its fetch time and the raw response. Small numbers are shown as
counts and ranges. Campaign tokens for stores are minted per channel, so they clear the
stores' thresholds, and tagged links for the web are minted per placement.

## 6. Email through Gmail  (Owner, D15)

| Topic | Design |
|---|---|
| Mailbox | The platform recommends a mailbox kept for outreach, on a domain separate from the organization's newsletters, and the user connects that one |
| Access | Sending needs only a light scope. Reading replies needs a restricted scope, which for a public service brings Google's verification and a yearly assessment. While the owner is the only user, the Google app is a personal or internal one. A self-hosted installation with the customer's own Google client avoids the assessment later |
| Check before the first send | That the domain's mail authentication is set up |
| Ramp | No warm-up tools. A slow ramp of real mail, from 5 a day to a ceiling of 20 a day, which an admin may raise to 50 at most ([14-engine-outreach.md](14-engine-outreach.md) §4.3) |
| What a message carries | No tracking pixel and no rewritten links. An opt-out in every message |
| Who is written to | Small lists. A person approves a list with its sequence, or gives a standing approval of kind `email_first` for an audience rule: then new people who match the rule get the first email and its follow-ups inside the sequence caps and the mailbox's cap, with no yes for each list (D59, [14-engine-outreach.md](14-engine-outreach.md) §6). Defaults per kind of lead, from the research: one short message and one follow-up for journalists, two or three short messages over two weeks for buyers. Open-source maintainers are reached through their project's own channels, never by harvested email |
| Replies | Sorted by the sorter, attached to the lead, answered with a draft. A person approves the answer, or it goes out under a standing approval of kind `email_answer` for the kinds of reply the scope names, such as "not now", or a question the fact sheet answers. An out-of-office reply needs no answer. An answer to an "interested" reply, a complaint or a hostile message always waits for a person |
| Counting | Bounces and complaints are counted, not only rated, because one complaint at 30 messages a day is over the limit. Sending pauses itself at a threshold. A mailbox that paused itself pauses every standing approval that sends from it (trip `mail_health`). Its owner and the organization's owners are told at once, as a `stop` notice, since any of them may resume it ([28](28-running-alone.md) §8.2). It is never resumed by default: it waits for one of them |
| Suppression | One list per organization, applied to every campaign |
| Sign-in codes | **Decided** (D62, which replaces the last sentence of D48). A fixed rule with no model may read a sign-in code that a site sends to this mailbox, when an admin set that account's code source to `mailbox_rule` (§7). The rule reads the newest message from the site's known sender that arrived within 10 minutes after the site asked, takes the code, and hands it to the browser broker to type. The message is not stored, not shown to any agent and not used for anything else. The access log gets a row: "a sign-in code was read by rule from <sender>". With no code source set, a code sent here goes to the user as a hand-off, as before |

## 7. The browser  (Owner, D24 to D26)

The broker follows NimerPAM, with an automation channel added so an agent can read the
rendered page and act in it.

| Topic | Design |
|---|---|
| Browser | Headful Chromium, undisguised, driven over its internal debugging channel. A CAPTCHA or bot check goes to the user as a hand-off |
| What the agent sees | The page's accessibility tree with element identifiers. Screenshots only for visual content and as evidence |
| Two kinds of session | Open-web sessions carry no sign-in and hold no private data. Signed-in sessions carry one account's profile. They are never mixed |
| One session per account | A lock per account, across both places (D58). Parallel work is tabs in that one browser. Rotated cookies are written back before the next session starts, and a session that crashed after a rotation has a recovery step: a fresh sign-in |
| Where a profile lives | In the place where it was made: the cloud broker or one runner. An account may have one in each (§7.1, D58). A profile is never copied or moved. Another place means a fresh sign-in there, because session cookies are becoming bound to the device |
| Signing in | The first sign-in of a profile is done by a person in the live view, in the place where the profile will live (§7.1). Later sign-ins are typed from the vault as real key presses, after checking that the page's origin matches the vault entry. Google sign-in is a person's hand-off by default. The organization's admin can switch platform sign-in off, and then the user signs in through the live view every time (D25) |
| A sign-in code | **Decided** (D62): the platform may enter a sign-in code itself, and no agent sees a code. The three cases and the setting are in §7.2. A code by SMS, a CAPTCHA, a device approval and a passkey prompt still go to a person as a hand-off |
| Keeping a session alive | A short visit to the site before its sign-in would lapse, so that the site asks for a sign-in and a code less often (**Proposed**). The visit is a read inside the account's allow-list and under the account's lock. A sign-in that will lapse all the same is counted in "Runs alone until" (§1) |
| Allow-list | Per task. A session cannot open an address outside it |
| Writing | A flag on the session says whether it is signed in for the site being written to. If it is, a state-changing action stops at a `person` release. That release is met by a person's approval of the item, or by a standing approval the item is inside: `review_reply`, `listing_change`, `directory_form`, or `browser_post` on a site where an admin switched on "Let the platform post here as me" (§4, D59, D60). If the session is not signed in for the site, the text was approved once by a person, and each submission is `browser.act` with `confirm`: it passes the guardrails and is recorded (D26) |
| Hand-off | The session is held. The user gets a `stop` notice in the app, by push and by email at once, which quiet hours never hold ([05-apps.md](05-apps.md) §6). They open the live view, complete the step and hand it back. An input gate gives the browser to one of them at a time. A member can give a waiting hand-off to a named person with `browser.handoff_assign`. Nobody is waited for without end: the person is nudged at 5 and at 20 minutes, and a hand-off that nobody takes lapses after 60 minutes. The session is then closed, and the task is tried again later, at most 3 times. After the third lapse the task waits for a person, and its notice nudges like any `stop` (D61, [28-running-alone.md](28-running-alone.md) §4, [21-state-machines.md](21-state-machines.md) §14). The other tasks of the account's product go on meanwhile where they need no such step |
| A code, on a phone | The live view is small on a phone, so a hand-off may show a field for a code beside it. It is for a code that only the person can read, such as one sent by SMS to their phone. What the person types there goes straight to the focused field of the session. It is kept nowhere: not stored, not logged, not in a trace. This is the person typing, and no agent sees the code ([24-security.md](24-security.md) §10) |
| Record | Every session is recorded with an action log. The customer can watch live and replay |
| Measured, not assumed | The challenge rate per site and per profile, from the cloud and from a runner, and false completions as well as successes. Also, per account: how many codes the broker entered with nobody there (event `browser.code_entered`) and how many hand-offs still went to a person |

Order of preference stays: an official API, then plain fetching, then the browser. Agents
find pages with a web search operation, `browser.search`
([22-agent-specs.md](22-agent-specs.md) §17). A browser
operation is a registered operation like any other, so a coding agent reaches it over MCP
under the same rules.

One gap is known: a read may follow a plain link that changes state on a badly built site
([24-security.md](24-security.md) §10).

### 7.1 Two places, and how a session is placed  (Decided, D58, with proposed detail)

**Decided** (D58): signed-in sessions run in the cloud as well as on the owner's runner,
already in the internal phase, so that the work goes on when the local machine is off. The
rest of this section is **Proposed**.

| Topic | Design |
|---|---|
| Two places, two profiles | An account can be signed in on a runner, in the cloud, or both. Each place has its own row in `browser_profiles` and its own profile, made by its own sign-in. Nothing is copied between them |
| Making a profile | A member starts a sign-in session in one place: `browser.session_open` with `sign_in_at`, which is `cloud` or a runner's id. Its allow-list is the site's sign-in pages. The session opens as a hand-off, and a person signs in through the live view. When they hand it back the profile is saved in that place. A profile is made this way and no other |
| One live session per account | The lock is on the account, not on a profile. A session in the cloud and a session on the runner for one account never run together |
| The setting | `accounts.runs_on` (new), changed with `account.update`: `runner_first` ("Runner first, cloud when it is off"), `cloud_only` ("Cloud only") or `runner_only` ("Runner only"). The default is `runner_first`. A place with no profile is skipped, so an account with one profile runs where that profile is |
| Runner first | A session goes to the runner while the runner is online, or has been offline for less than 5 minutes (**Assumed**). After 5 minutes offline, a session that is still `queued` and every new one go to the cloud profile. The first session opened after the runner is back goes to the runner again |
| Never moved | A session that has started stays where it started. If its place is lost in the middle, the session fails and its task is tried again, in the place the rule then gives |
| The two profiles drift | Each has its own cookies. A site may sign one out and not the other. A profile that needs a sign-in (`browser_profiles.state`, new: `signing_in`, `ready`, `needs_sign_in`) is skipped like a missing one, and a task for a fresh sign-in is queued for a person |
| A site may trust the cloud less | A CAPTCHA or a device approval is a hand-off, as everywhere, and a code is entered by the broker where the account has a code source (§7.2). Challenges are counted per profile over the last 28 days. When a cloud profile was challenged in more than 30% of its sessions (**Assumed**), `Accounts` suggests "Runner only" for that account. The person decides |
| Room | The cloud broker runs at most 2 sessions at once in the internal phase, signed-in and open-web together. More wait in the queue ([25-running-it.md](25-running-it.md) §2) |
| The platform's switch | "Signed-in sessions in the cloud" is a feature switch per organization, `cloud_signed_in`, set in the admin app with `switch.set`. It is on for the internal organization (D58). While it is off, a cloud sign-in is refused and every account behaves as `runner_only` |
| Keeping a cloud profile | Encrypted on the server under the organization's own key, and opened only inside the session's container. Its sign-in secrets are in `vault_entries`, write-only. No agent and no admin screen reads either. Recordings of cloud sessions go to file storage for 30 days ([24-security.md](24-security.md) §10) |

### 7.2 Sign-in codes  (Decided, D62, with proposed detail)

**Decided** (D62, which replaces the last sentence of D48): the platform may enter a sign-in
code itself. No agent sees a code. Codes by SMS, CAPTCHAs and device approvals still go to the
person. The rest of this section is **Proposed**, from
[28-running-alone.md](28-running-alone.md) §5.

| Source of the code | What happens |
|---|---|
| An authenticator app | The account's authenticator secret may be stored in the vault: a vault entry of kind `totp_seed`, write-only. The browser broker computes the code and types it as key presses. No agent, and no screen, ever sees the secret or a code |
| An email to the connected mailbox | A fixed rule, with no model, reads the newest message from the site's known sender that arrived within 10 minutes after the site asked, takes the code, and hands it to the broker to type. The message is not stored, not shown to any agent and not used for anything else. The access log gets a row: "a sign-in code was read by rule from <sender>" (§6) |
| SMS, a CAPTCHA, a device approval, a passkey prompt | A hand-off to the person, as before (§7) |

| Topic | Design |
|---|---|
| The setting | Per account, by an admin: `account.code_source_set` (`DANGER`, `confirm`, Admin, agents never). Values: `none`, `authenticator`, `mailbox_rule` or `both`. `none` is the default, so nothing changes until an admin asks for it |
| Who types | The broker that holds the session, in the cloud or on a runner. It types only into the page whose origin matches the vault entry, as for a password. The Operator sees that a code step was passed, never the code: "the Operator never reads a code" stays true |
| Where the secret is kept | In the vault of the place where the account's profile lives: `vault_entries` for a cloud profile, the runner's own vault for a profile on a runner (§8). An account with a profile in both places needs the secret in both |
| What is recorded | The event `browser.code_entered`, with the account, the site, the source and the time, and a row in the session's action log. Never the code, the secret or the message |
| When it fails | Nothing is tried a second time from the same source ([19-workflows.md](19-workflows.md) §10). When `code_source` is `both`, the untried second source may be tried once; otherwise the step becomes a hand-off, like any other |
| What it is not | It is not a way around a site's check that a person is present: a CAPTCHA, a device approval and a passkey prompt always go to a person |

## 8. The runner  (Owner, D27)

| Topic | Design |
|---|---|
| What it is | The same broker and browser, as a container image and a VM image |
| Connection | One outbound connection to the platform, signed with the runner's own key. It carries job assignment, the automation channel and the relayed live view. No inbound port |
| Sessions | Each is opened with a short-lived, single-use signed pass |
| What stays on the machine | The runner's own profiles and cookies, its vault, its recordings. An authenticator secret for a profile on the runner is in the runner's vault, and the runner's broker types the code (§7.2). The platform holds labels and health only. An account's cloud profile is a different profile, made by its own sign-in, and is kept on the server (§7.1) |
| What the platform can ask | Browser operations within the allow-list. Never a command on the machine |
| When it is the default | Whenever an account has a profile on it and is not set to "Cloud only" (§7.1), since sites then see the user's own address |
| Availability | While the machine is off, an account that also has a cloud profile works in the cloud after 5 minutes (§7.1, D58). An account set to "Runner only", or with no cloud profile, waits in a queue. The app shows the runner's state |
| Updates | Signed releases that install themselves and roll back after a failed check. A runner too far behind is refused work |
| Enrolment | A one-time code from the app. It is one of the named exceptions to parity |

No vendor documents a runner of this kind on a customer's machine, so this part has no
reference outside NimerPAM's own design and needs an early prototype.
