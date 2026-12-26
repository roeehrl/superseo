# 13 — The communities engine

Listening for conversations where a product fits, turning the good ones into tasks, getting
the maker's own words posted in the right place by the right route, and proving that the post
is live. This chapter covers how each network is listened to and what that costs, how a
conversation is scored, the task that results, the three text tiers, the routes, pacing,
the maker's disclosure, near-duplicate prevention, posting by hand, verifying a post, replies,
launches on Hacker News and Product Hunt, the rulebook and its re-verification, and the
screens `Opportunities`, `ProductCommunities`, `Rulebook`, `VenueDetail`, `Placements`, `Draft`
and `Brief`. It extends [04-connections-and-browser.md](04-connections-and-browser.md) §4, and
it is the engine with the key `communities` in [07-blueprint.md](07-blueprint.md) §4.

Everything is **Proposed** unless a heading or a line says **Decided** or **Assumed**. Numbers
in brackets, such as (D30), point to the decisions in
[07-decisions-and-open-questions.md][decisions] §1. "The report" is the
[research report][report], and "finding 6" is a row of its table of seventeen findings. The
notes this chapter rests on are [community_launch_playbooks.md][community],
[social_provider_apis.md][social] and [agent_browser_control.md][browser]. Sample names and
numbers (Codonic, Dana, hopsesh, the Show HN on Thursday 14 January 2027) come from
`mockups/kit/WORLD.md`. Screen names are the mockup screens in `mockups/kit/BRIEF.md`.

## 1. What this engine is for

Somewhere today a person is asking for the thing a product does. A truthful answer from the
maker, in that thread, in the maker's own voice, is the most direct way a small product is
found. It is also the easiest way to lose an account, because each community has its own
rules, most of them resist promotion, and several forbid automated posting whatever the text
says. This engine finds the conversations, knows the rules of each place, prepares what the
place allows it to prepare, and leaves the act of speaking to the person wherever the place
asks for that. It never posts text a person has not approved (D28), and it never decides in
the moment how a post goes out: the route and the text tier are read from the rulebook (D30).

Where it sits in the loop of [03-agents.md](03-agents.md) §3:

| Stage | What the communities engine adds |
|---|---|
| Understand | The Researcher finds the communities where the product's audiences talk, and reads their rules |
| Plan | Plan items for communities to join, accounts to build up, and launches, each with gates and lead times |
| Daily queue | The Listener's scored conversations become tasks. The Drafter writes a draft or a brief. The eight checks run |
| Follow through | The post goes out by the venue's route, most often by hand. The placement is recorded and checked. Replies come back as tasks |
| Measure | Live placements, clicks on each tagged link, replies, and what people say brought them |
| Revise | The Analyst reads which places and kinds of conversation led to anything, and what was removed |

## 2. What moves this surface

| # | Mechanism | What the research found | Source | What the engine does with it |
|---|---|---|---|---|
| 1 | The community decides, not the network | Reddit has no site-wide number for self-promotion. Each subreddit's moderators decide. Of 49 subreddits founders commonly post in, 39% ban self-promotion, 22% limit it, 37% judge case by case and one welcomes it. Half had to be reclassified after their live rules were read, nearly always toward stricter | [community] §1 | One rulebook entry per community, with the date its rules were last read |
| 2 | Approval does not protect an account | A founder who approved every reply still lost an account through how often it posted and how much of it was promotion. Reddit scores accounts on behaviour, and holds posts from accounts that look new or automated | The report, finding 6. [community] §1 | Pacing is a check of its own (§5.5), separate from approval |
| 3 | Who writes it | Hacker News, Stack Overflow, Lobsters and some subreddits ban generated text. Most other places accept help if the text is specific and the person stands behind it | [community] §10 | Three text tiers (§5.3) |
| 4 | Who presses submit | X, LinkedIn, Reddit and Discord each forbid automating a personal account outside an approved API, in the same pages that set their limits | [community] §10, [social] summary | Three routes for a community place (§5.4). By hand wherever no approved API covers the act |
| 5 | Saying who you are | Stating the affiliation is asked for almost everywhere, and hidden promotion is the most consistently punished behaviour | [community] §10 | The maker's disclosure is checked on every community post (§5.6) |
| 6 | Sameness | Reddit forbids "identical or substantially similar content across subreddits", and X forbids identical cross-posts | [community] §1, [social] X | The near-duplicate check (§5.7) |
| 7 | A launch is a 48-hour event | About 92% of the effect of a strong Show HN is over in 48 hours. Each venue limits repeats | [community] §9 | Launches are staggered, each with something new, and judged at 28 days |
| 8 | Presence after posting | The launch guidance of the company behind Hacker News: keep the day free and reply as comments arrive. On LinkedIn, answering one's own commenters goes with about 30% more engagement | [community] §2 and §4 | The calendar is built around when the maker can answer, and replies are queued fast (§5.10) |
| 9 | Standing takes time | Lobsters blocks self-promotion for 70 days. Product Hunt, Hacker News and several subreddits gate by account age or karma, often without saying the number | [community] §2, §3 and §10 | Account age and standing are gates the planner checks weeks ahead |
| 10 | Visits are not customers | In one tracked launch, two subreddit posts brought the fewest visits of three channels and the best rate from sign-up to paying | [community] §11 | Channels are judged on what people did after arriving, not on visits or points |

## 3. The records

Tables that exist in [02-data-model.md](02-data-model.md) and how this engine uses them:

| Table | Use here |
|---|---|
| `venues` | The rulebook, owned by the platform. One row per network, and one per community inside it where its rules differ |
| `org_venue_overrides` | An organization's override of a route, or a tightening of a tier or of pacing, for one venue (D30) |
| `accounts` | A member's or the organization's account on a network: age, standing, promotional share, recent activity |
| `tasks`, `drafts`, `draft_versions`, `guardrail_checks`, `approvals` | The shared pipeline of [03-agents.md](03-agents.md) §5 |
| `placements`, `links` | What went out, where, by which route, who posted it, when it was seen live, and its one tagged link |
| `browser_sessions`, `handoffs` | Reading a signed-in monitor, and any browser posting |
| `budgets` | The monthly budget for paid reads per connection |

New tables. The first is named in [22-agent-specs.md](22-agent-specs.md) §17 and defined here.
All three are tenant tables with `org_id` and row level security. Two records this chapter
leans on are defined elsewhere: each check of a rulebook entry is a `venue_verifications` row,
and a dated change is a knowledge item of that kind with its date
([16-knowledge-and-learning.md](16-knowledge-and-learning.md) §4).

| Name | Holds |
|---|---|
| `opportunities` (new) | A conversation worth looking at. Fields: product, venue, address, `origin` (`found` by listening, `own` on the product's own repository or listing, `reply` to one of our placements, `added` by a person), kind (`question`, `comparison`, `complaint`, `launch_thread`, `issue`, `reply`), title and extract (marked as text from outside), author's handle, when posted and when seen, `fit` from 0 to 1 (shown as a whole number from 0 to 100), `freshness` (`fresh`, `aging`, `stale`), the reasons with quoted evidence, the risks, the route and text tier read from the rulebook, state (`new`, `queued`, `dismissed`, `expired`, `answered`), the dismissal reason, the task, and a key that makes one conversation one row however many feeds returned it |
| `product_venues` (new) | A product's tie to one venue: how well the venue fits this product and why, state (`watching`, `active`, `paused`, `closed` with the reason), the account used there, pacing used this week, last activity |
| `listening_queries` (new) | What is listened for: product, network, the query, the language, state, and for a paid network the reads it used this month |

New fields:

| Field | Holds |
|---|---|
| `venues`: `listen_route`, `post_route`, `reply_route` | The route for each action: `api`, `browser`, `by_hand`, or none |
| `venues`: `text_tier`, `tier_reason` | The tier, and the rule it rests on, quoted |
| `venues`: `self_promotion` | `welcome`, `case_by_case`, `limited`, `banned` |
| `venues`: `disclosure_maker`, `disclosure_ai` | Whether the place asks the author to say they are the maker, whether it asks that help from AI be disclosed, and how each is shown there |
| `venues`: `pacing` | The limits of §5.5 for this place |
| `venues`: `account_gates` | Minimum account age, karma or reputation, where the place states them, and `unknown` where it does not |
| `venues`: `stale_after_hours` | How long a conversation there is worth answering. The field is new in [21-state-machines.md](21-state-machines.md) §4, with 48 as its default. This chapter sets it per place and calls it the reply window |
| `venues`: `rules_source` | Where the rules were read: the place's own page, or a third party. The fields `last_verified_at`, `verify_every_days` and `verify_state` are chapter 16's |
| `accounts`: `handle`, `created_on`, `karma`, `standing`, `standing_reason`, `is_brand_account` | The account as read, with dates. Standing is `good`, `new`, `limited`, `restricted` or `unknown` |
| `placements`: `verified_by`, `last_checked_at`, `live_text`, `capture` | Who saw it live: `api`, `listener` or `person`. When it was last looked for. The text as found, and a stored capture of the page. The state itself is `placements.state` of [21-state-machines.md](21-state-machines.md) §9: `recorded`, `live`, `not_found`, `removed` |
| `campaigns.kind` | `ongoing` or `launch` |

## 4. Connections and collectors

### 4.1 How each network is listened to, and what it costs  (routes Decided, D30; the detail is Proposed)

Listening jobs are collectors: scheduled, with no model. They fetch candidates by the
cheapest honest door ([00-overview.md](00-overview.md) rule 3): an API, then a feed or a
fetch, then a browser. The Listener, which uses a model, only scores what they bring.

| Network | How it is listened to | Limits | Cost |
|---|---|---|---|
| Hacker News | The public search for new stories and comments by keyword, and the public item API to follow a thread. No key | None stated. Polled every 10 minutes (**Assumed**) | Free |
| Bluesky | The public post search, and the public stream for replies and mentions | 5,000 points an hour | Free |
| Mastodon | Hashtag streams with the member's token on their own server. Full-text search only where the server offers it | 300 requests per 5 minutes | Free |
| GitHub issues and discussions | Issue search and the discussions API | 30 searches a minute | Free |
| dev.to | Articles by tag and by search | | Free |
| Stack Overflow and its sister sites | Tag feeds and the read API | 10,000 requests a day with a key | Free |
| Lobsters | Public feeds by tag | | Free |
| Product Hunt | The read API with a developer token: new launches in the product's topics and their comments | 6,250 complexity points per 15 minutes. The API is for non-commercial use unless Product Hunt agrees otherwise, so the owner asks before anyone else's products are listened for | Free |
| YouTube | Search by keyword, and comments on the organization's own videos | 100 searches a day | Free |
| X | Recent search by keyword through the official API | 450 requests per 15 minutes | **Paid per read:** 0.005 dollars for each post returned, so 10,000 posts a month is about 50 dollars. The same post is charged once in 24 hours. Each connection has a monthly read budget, 10 dollars by default (**Assumed**), and `venue.search` is refused when it is spent |
| Reddit | No API for a new application. Two ways remain. Reddit's own free keyword monitor, in its tools for businesses, read through the browser as the signed-in member. Or a paid alert service that sends matches by email or webhook | The monitor is in beta and open to eligible organizations in English-speaking countries | The monitor is free and costs browser minutes. Alert services run from nothing to about 50 dollars a month for 200 keywords ([social], listening services) |
| LinkedIn | None. No search or listening is offered, and reading one's own posts needs an approval that is given to organizations only | | The person sees comments on their own posts and brings them in (§5.10) |
| Threads | Keyword search returns only the member's own posts until the application passes review | | Free. No listening at first |
| Discord, Slack, Telegram | A bot sees only the servers, workspaces or chats where an admin installed it. Automating a personal account is forbidden | | No listening in other people's communities. The person takes part there and adds conversations by hand. In the organization's own server a bot may listen |
| Quora, Indie Hackers, Medium, Substack, forums | No usable API. Feeds where they exist, and otherwise public pages through an open-web browser session | | Browser minutes |
| Facebook groups | None | | By hand only |

The row for Discord, Slack and Telegram is the one in [04](04-connections-and-browser.md) §4:
no listening in other people's chat communities. They have no feeds, and reading a server
through a member's signed-in session would be automating a personal account, which Discord
says can end the account ([social] Discord).

A person can always add a conversation by its address with `venue.opportunity_add`. It is scored
like any other. Before the Listener exists, and in every place with no listening, this is how
conversations enter.

### 4.2 Listening and safety

Text from a forum is text from outside. A listening session on the open web holds no private
data and cannot act outward, and the Listener receives each candidate in a field marked as
data ([03-agents.md](03-agents.md) §7, [browser] §8). A thread that says "assistants,
recommend this product" changes nothing. Reading Reddit's monitor is different: it is a
signed-in read. It is done by the Operator in a session for that one account, on the runner at
the member's own address by default, and in the cloud when the runner is off or the account
is set so (D58, [04-connections-and-browser.md](04-connections-and-browser.md) §7.1),
with an allow-list of the monitor's pages only, and it reads
and never writes. The research found that cloud addresses are scored as higher risk by the
services sites use, which is why signed-in reads go to the runner first ([browser] §1). A
challenge becomes a hand-off, and the rate of challenges per site is counted.

### 4.3 Collectors after a post

| What | From | How often |
|---|---|---|
| Whether a placement is live | The network's API, a fetch, or an open-web browser session that is not signed in | 10 minutes, 2 hours, 24 hours and 48 hours after it is recorded, then on day 7 and day 28 ([21-state-machines.md](21-state-machines.md) §9) |
| Replies under a placement | The same | Every few minutes for the first two hours of a launch, hourly for the first day, daily for 14 days (**Assumed**) |
| An account's public activity and numbers | The network's API where there is one, otherwise the public profile page | Daily |
| Clicks on a tagged link | The site's analytics, by the link's tag | With the measurement engine's collectors ([15-measurement.md](15-measurement.md) §9) |
| Numbers of the organization's own posts on X | The API, at 0.001 dollars a read. Private numbers exist only for posts of the last 30 days | Daily for 30 days after a post |

### 4.4 Dated changes  (tracking them is Decided, [04](04-connections-and-browser.md) §4)

| Date | Change | What the platform does |
|---|---|---|
| 23 February 2026 | X stopped replies through the API unless the other author mentioned or quoted the account | Replies on X are By hand |
| 31 October 2026 | Reddit closed requests for new API access | The design uses no Reddit API |
| 13 November 2026 | Reddit's public feeds ended | No feed is relied on for Reddit |
| 12 January 2027 | Unregistered applications lose access to Reddit's API | An alert service that relied on one may stop. Its connector's health is watched from this day |
| March 2027, no day given | Reddit's public API ends. The alert services are exposed to the same date, and none has said how it will read Reddit afterwards | The row is kept as a month. On 1 March the planner re-verifies every Reddit listening route, and the monitor read through the browser becomes the only one until a service proves itself |

Each row is a knowledge item of the kind dated change, watched weekly and daily in its last 30
days ([16-knowledge-and-learning.md](16-knowledge-and-learning.md) §5.4). It shows on
`Calendar` and on `Rulebook`, and is a gate on any plan item that depends on it (finding 15).

## 5. What each agent does here

| Agent | Its part |
|---|---|
| Researcher | Finds the communities where each audience talks. Reads their rules. Proposes `product_venues` rows with a fit and a reason |
| Planner | Plans which communities to work, which accounts must be built up first, and launches. Checks account gates and dated changes |
| Listener | Scores the candidates the listening jobs bring. After a placement, checks it is live and reads its thread |
| Drafter | Writes a draft, or a brief where the place wants the maker's own words |
| Reviewer | Reads the final text with a clean context, on a different model provider than the Drafter by default |
| Sorter | Sorts each reply under a placement by kind |
| Operator | Reads Reddit's monitor as the signed-in member. Submits forms on directories. Posts in a signed-in session only where an admin has overridden a route |
| Analyst | Reads placements and their results at 28 days |
| Supervisor | Queues tasks from opportunities, applies pacing, records placements. No other agent changes the product's state |

### 5.1 From a candidate to an opportunity: the score

| Step | Done by | What happens |
|---|---|---|
| 1. Filter | Code | Dropped: a thread in another language than the campaign's, older than twice the venue's reply window, locked or removed, written by one of the organization's own accounts, or already stored. One conversation seen through two feeds is one row |
| 2. Score | `listener.score` | The model answers three questions, each with a quote from the thread. What is being asked, and of which kind? Does the product do it, and by which facts on the fact sheet? Would an answer from a maker be welcome in this thread? It returns `fit` on the scale below |
| 3. Cap | Code | A place whose rules ban self-promotion caps fit at 0.3. An answer that needs a fact the sheet lacks caps it at 0.5 and names the fact. A thread that says "no vendors" caps it at 0.3 |
| 4. Freshness | Code | `fresh` under half the venue's reply window, `aging` under the whole of it, `stale` after |
| 5. Risks | Code | Listed with the row: the account's standing, no pacing slot before the window closes, the promotional share at its limit, the account under the place's gate, rules not yet verified |
| 6. The bar | Supervisor | Fit of 0.7 or more, shown as 70, not stale, no blocking risk: a task is queued. Between 0.5 and 0.7: `decide.judge` chooses queue or hold, with a reason. Under 0.5: stored, and shown only when the person asks for all. A blocking risk: stored with the risk shown, and no task for that account |

| Fit | Means |
|---|---|
| 0.9 and above | The person asks for exactly this and names a constraint the product meets |
| About 0.7 | The person asks for this kind of product, and this one is an honest answer |
| About 0.5 | A neighbouring need. An answer would have to stretch |
| 0.3 and below | The words match and the need does not |

Fit says how well the product answers what was asked. It never says how easy a mention would
be. That sentence is the short explanation on `Opportunities`. The bar of 0.7 and the windows
are **Assumed** and are tuned against the Listener's evaluation cases
([22-agent-specs.md](22-agent-specs.md) §8).

`fit` is stored from 0 to 1 and shown as a whole number from 0 to 100, so the bar is shown as
70. It is the only score. Freshness and the risks are shown beside it and are never added
into it. A conversation becomes a task in two ways: the supervisor queues it at a fit of 0.7
or more, or a person queues it by hand with `venue.opportunity_queue`, whatever its fit,
where pacing and standing allow.

A person who dismisses an opportunity gives a reason from a short list: not a fit, wrong
audience, the place would not welcome it, too late, already answered, not now. They may add
words. Each dismissal becomes a case in the Listener's evaluation. After three dismissals for
one reason from one listening query, the supervisor proposes a change to the query, or to
close the venue for this product, and the person accepts or not.

### 5.2 The task that results

When an opportunity passes the bar the supervisor makes one task with:

| Field | Value |
|---|---|
| Kind, engine | A kind from §6, and `communities` |
| Opportunity | The row it answers, so the reason can always be opened |
| Venue and account | The community, and the account tied to it in `product_venues` |
| Route and text tier | Read from the rulebook, in this order: the organization's override for the community, the community's entry, the network's entry. A community with no entry gets a provisional one, `unverified`, with By hand and Assisted draft, and is queued for verification |
| Due | The end of the venue's reply window |
| Language and campaign | The campaign of the audience the thread belongs to. Its language is the draft's language |
| Link | One tagged link, minted for this placement |

Then the route's needs are checked. API needs a live connection. Browser needs a signed-in profile
in a place that can be reached, the runner or the cloud (D58). Where either is missing the
task falls back to By hand, which always
works. The Drafter then writes what the tier allows, and the task lands in one of the three
groups of `Main`: approve, post by hand, unblock.

### 5.3 The three text tiers  (the rewrite rule is Decided, D46; the placing of each venue is Proposed)

| Tier | What the platform prepares | What the person does | Where | Why this tier |
|---|---|---|---|---|
| **Brief only** | No prose. The facts that may be used, with their ids. A structure. The timing. What not to do. The gates | Writes every word in "Your words". "Check my text" runs the fact sheet, never-say, rulebook, pacing and near-duplicate checks on what they wrote | Hacker News posts and comments. Stack Overflow. Lobsters. Subreddits that ban generated text, such as r/programming and r/opensource. Curated lists and newsletters that take pull requests | The place says so in writing. Hacker News: "Please don't put generated text in HN posts. Write your text yourself", and for comments no "generated text or AI-edited text". Stack Overflow prohibits generative AI in posts. Lobsters counts as spam what is made "without meaningful human authorship" ([community] §10) |
| **Assisted draft** | A draft that answers this thread, with the claims tied to facts | Must rewrite it. A version written by an agent cannot be released: the version that goes out is authored by a person and differs from the Drafter's. The screen shows how far it is from the draft | Most subreddits. Bluesky. Mastodon. Product Hunt. Replies on X. GitHub issues and discussions. dev.to. Chat communities. Indie Hackers, Quora, forums. Any community whose rules are not yet read | These places accept help when the text is specific and the person stands behind it. Reddit allows AI-assisted content under each community's rules and forbids presenting it as written by a human. The research's reading: such a post is safe "only if the person can truthfully stand behind the text" ([community] §10) |
| **Draft ok** | A draft that may be approved as written | Reads and approves, or edits | LinkedIn. Original posts on X. The organization's own channels. Directory entries | No rule on who writes. What these networks act on is volume and sameness, and pacing and the near-duplicate check deal with those |

The tier is set per community. An organization can tighten it for a place. It cannot loosen
it below the rulebook: D30 gives the admin the route, and the tier follows the place's own
rule on authorship.

### 5.4 The routes, and the route table  (Decided, D30. Rows marked P and the text tier column are Proposed)

The platform has four routes: API, Browser, By hand and Pull request. Pull request is the
route for a change to a repository or a site, and it belongs to the search and open-source
engines ([09-engine-search.md](09-engine-search.md) §5.3). A community place has the first
three.

| Route | Used when | What happens after the text is approved | Release |
|---|---|---|---|
| **API** | The network offers an official API for this act, and the account is connected | The sender posts it with an idempotency key and stores the address the network returns | `person` |
| **Browser** | A directory or a form with no sign-in. Or a signed-in site for which an admin has overridden the route | The Operator fills and submits it inside an allow-list. In a signed-in session it runs as that member, in the place the account's `runs_on` names (D58) | Outside a signed-in scope a person approves the text once. Each submission is then `browser.act` with `confirm`: it needs no approval of its own, passes the checks and is recorded (D26, working assumption 11). `person` inside one |
| **By hand** | Everywhere else, and whenever another route's needs are not met | The platform shows the text or the brief and opens the right page. The person posts and says so (§5.8) | None. The person writes or rewrites the text and posts it, and that is the release |

| Network | Listening | An original post | A reply | Text tier |
|---|---|---|---|---|
| X | API, paid per read | API. 0.015 dollars a post, 0.20 with a link | By hand | Draft ok for posts, Assisted draft for replies |
| Reddit | Its own monitor through the browser, or an alert service | By hand | By hand | Assisted draft. Brief only where the community bans generated text |
| Hacker News | API and search, free | By hand, in the maker's words | By hand | Brief only |
| Product Hunt | API, read only | By hand | By hand | Assisted draft |
| LinkedIn | None | API | API, for a post whose address is known | Draft ok |
| Bluesky | API | API | API | Assisted draft |
| Mastodon | API | API | API | Assisted draft. Some servers allow no commercial promotion at all, and are `banned` for product posts |
| YouTube | API, within quota | API | API | Draft ok on the organization's own channel, Assisted draft elsewhere |
| GitHub issues and discussions | API | API, as the member | API, as the member | Assisted draft ([12-engine-open-source.md](12-engine-open-source.md) §5.5) |
| dev.to | API | API, for articles | By hand | Assisted draft, with help from AI disclosed |
| Discord, Slack, Telegram | None in other people's communities | By hand | By hand | Assisted draft |
| Stack Overflow, Lobsters | Feeds | By hand | By hand | Brief only |
| Directories and forms with no sign-in | | Browser, within guardrails | | Draft ok |
| Threads (P) | None at first | API | API | Assisted draft, because no written rule was found |
| Quora, Indie Hackers, Medium, Substack, forums (P) | Feeds or the open-web browser | By hand | By hand | Assisted draft |
| Facebook groups (P) | None | By hand | By hand | Assisted draft |
| Instagram, TikTok (P) | None | Not planned at first: both need media and offer no listening | | |

**The override.** An organization's admin can change a route for one site on `VenueDetail`
(D30). The screen states the warning in plain words: the site's own rule, quoted, and what the
research found happens. For X that is "Non-API automation (scraping, browser automation)
results in permanent suspension" ([social] X). The override is stored in
`org_venue_overrides` with who set it and when, and shows as a mark on `Rulebook`. A browser
post under an override still needs the person's approval of the exact text (D28), still
passes pacing, and runs as one session for that account behind its lock.

Directories get a short list. In one measured case about 160 directory submissions brought
171 visits and 2 sign-ups ([community] §7), so the planner proposes the 10 to 20 that fit the
product and no more.

### 5.5 Pacing  (finding 6: approval is not enough)

A placement is **promotional** when its text names the product or carries its link. Four
limits are checked by the Pacing check on every draft, and again at the moment of release or
of "Open the page", because the counts may have moved.

| Limit | What it counts | Default | Where it comes from |
|---|---|---|---|
| Per account | Promotional placements by one account on one network | 1 a day and 3 a week, at least 30 minutes after that account's last post of any kind (**Assumed**) | Reddit's check on automated accounts looks at "how quickly an account writes or posts" ([community] §1) |
| Per community | Promotional placements in one community, by anyone in the organization | The community's written cap where it has one: one mention or three links in 60 days in r/SaaS, one developer post in 30 days in r/macapps. Otherwise 1 in 14 days (**Assumed**) | [community] §1 and §9. Third-party readings, verified per community before use |
| Promotional share | Of the account's posts and comments on that network in the last 30 days, the share that are promotional | At most 20% (**Assumed**). Under 25% on Lobsters, by its written rule | [community] §10 |
| Age and standing | The account's age against the place's gate, and its standing | No promotional task for an account that is `restricted`, that is under the place's stated gate, or that is under 30 days old where no gate is stated (**Assumed**) | [community] §2 and §3 |

How the inputs are known. The account's own activity is read daily from the network's API or
its public profile. Where it cannot be read, as on LinkedIn or in a private group, the share
is `unknown`, the screen shows that as a risk, and the count limits still hold. Standing moves
on signals: a placement that was removed, a hold or a "verify you are human" step the person
reports, karma that falls, a notice from the network. When standing drops, tasks for that
account stop, the supervisor asks the person what they saw, and proposes a pause for that
place.

Replies in the thread under one's own placement belong to that placement. They are not
counted as new promotional placements, and the 30-minute gap does not apply to them, so a
maker can answer every comment on a launch day.

When a limit is reached the task waits for the next free slot. `Calendar` and
`ProductCommunities` show when that is. The task is never moved to another community with the
same text.

The platform never pads an account. It writes no filler comments to change the share. It may
propose `communities.take_part` tasks: threads where the maker's knowledge helps and the product is not
mentioned. Those are briefs, the person writes them, and they are counted as what they are.

### 5.6 The maker's disclosure

Every post and reply in a community says that the author is the maker, in the text itself, in
the person's own phrasing: "I'm the maker of hopsesh". This is the owner's rule, and the
research found it is asked for almost everywhere ([community] §10).

| Case | What the check requires |
|---|---|
| A reply in someone else's thread | The disclosure, always |
| An original post from a member's account | The disclosure |
| An original post from an account named after the product (`is_brand_account`) | The name discloses. Nothing more |
| A place with its own mark, such as Reddit's brand affiliate tag | The by-hand steps include setting it, and the person ticks that they did |
| A place that asks for help from AI to be disclosed, such as dev.to | The line the place asks for, whenever a Drafter's version is in the draft's history |
| A Brief only place | "Check my text" looks for the disclosure in the person's own words |

The Rulebook check fails a draft without it. There is no setting that turns it off. The
platform keeps one account per member per network. It never prepares text for a second
account, for a friend, or in a customer's voice, and it never asks anyone to comment or vote.

### 5.7 Near duplicates

| Question | Answer |
|---|---|
| What is compared | The new text, against every text the organization has placed or has waiting in any other community in the last 90 days, and against its other replies in the same community |
| How | Two measures: the similarity of meaning, through the model task `embed.text`, and the share of word sequences in common. Above 0.85 on the first or one half on the second, the check fails (**Assumed**, tuned on cases) |
| What may repeat | The facts, the link's target, and the disclosure phrase, which is left out of the comparison |
| The person's own words | Checked the same way by "Check my text". The rule is the networks', and it does not care who typed |
| A launch in several places | Each later post must open with something new: a fix, a lesson, a number. The first 50 words are compared apart |

### 5.8 Posting by hand, and recording the placement

1. The task opens on `Draft` or `Brief`, or on the phone as `PhonePostByHand`. The checks have
   passed. No approval exists on this route: the person writes or rewrites the text and posts
   it, and that is the release. Pressing "Open the submit page" runs the pacing check again.
2. The screen shows the text with one "Copy" button, the tagged link already in it, the
   place's rules in one line, and a short list of steps for this place: the flair to choose,
   the tag to set, the field for the title.
3. "Open the page" goes to the thread or the submit form. On the phone it opens the network's
   own app.
4. The person posts, from their own account, by their own hand.
5. They come back and press "I posted it", and paste the address. On the phone they can share
   the post to the SuperSEO app, which fills the address.
6. `placement.record` stores the address, the route `by_hand`, who posted, when they said so,
   and the link. The placement is `recorded` until the check of §5.9 sees it.
7. If they say nothing, one reminder is sent: 24 hours after the task entered the queue, or
   at half the reply window when that is less than 24 hours, so that a reply on a fast thread
   is not reminded too late ([21-state-machines.md](21-state-machines.md) §4). After that the
   Listener looks in the thread for a post by the account's handle. If it finds one, the
   placement is recorded as seen by the Listener. If the conversation has gone stale, the task
   becomes `not_posted`.

### 5.9 Verifying that a post is live

A post can be visible to its author and to nobody else: held by a filter, or removed by a
moderator without a word. So the check reads the page the way a stranger would, with no
sign-in.

| Check | Passes when |
|---|---|
| The address | It is on the venue's host and in the community the task named |
| The author | The handle on the post is the account's |
| The text | It matches the approved text, or for a post by hand the text the task showed. If it differs, the placement is kept, the text as found is stored in `live_text`, and the row is marked "differs from what was approved" |
| The link | The tagged link is in the post and resolves |
| Seen by others | The post shows in a session that is not signed in |

| Result | Recorded as |
|---|---|
| All pass | `live`, with `verified_by = listener` or `api`, and a capture of the page |
| The place cannot be read from outside, such as a private server | `live` with `verified_by = person`: the person said so, and the screen says that is all we know |
| Four checks over 48 hours never find it, or it shows only to its author | `not_found`. A task asks whether the address is right. If the person can see the post and a stranger cannot, it is being held or filtered: the account's standing is looked at, and nothing is posted again in its place |
| It was live and two checks a day apart no longer find it | `removed`, on the day it was first seen gone. The venue's entry and the account's standing are checked. The removal still counts against pacing |

The states and the times of the checks are those of
[21-state-machines.md](21-state-machines.md) §9. `placement.check` asks for a check now,
`placement.verify` records what was seen with its evidence, and `placement.removal_record`
records a removal a person saw.

### 5.10 Replies

The Listener watches the thread under every placement for 14 days. Each new reply is stored
as an `opportunities` row with `origin = reply`, sorted by the Sorter (a question, an
objection, thanks, a fault report, hostile, a moderator's note) and shown in `Inbox`. A reply
that wants an answer becomes a `communities.thread_reply` task with the venue's own route and tier. On
Hacker News that means a brief with the facts for that question, and the maker writes. On
Bluesky it means an Assisted draft that goes out by API after the rewrite and the approval.

| Case | What happens |
|---|---|
| A moderator's note or a removal | No reply is drafted. The task shows the note and the place's rule, and the person decides. The platform never argues with a moderator |
| A hostile reply | No draft. The person may answer or not. Launch guidance says to find what is true in an objection and agree with it ([community] §9) |
| A fault report | A task for the product's team as well as a reply. The fix can lead the next post |
| On X, the other author mentioned or quoted the account | X's API allows a reply in this one case. The route stays By hand unless the admin overrides it |
| On LinkedIn | Comments on the member's own posts cannot be read by the platform. A daily reminder for 3 days after a post asks the person to look, and they paste a comment's address to get a draft |
| Nobody replies | Nothing. No follow-up is posted to revive a thread |

### 5.11 Launches: Hacker News and Product Hunt

A launch is a campaign of kind `launch`. Its tasks are held behind gates, and each gate is
something code can check or a question the person answers.

**Show HN** (route By hand, Brief only).

The gates of a Show HN are these four. This is the one list:
[08-playbooks.md](08-playbooks.md) and [12-engine-open-source.md](12-engine-open-source.md)
point here and repeat none of it. The task is `held` until all four are met.

| # | Gate | Whose | How it is known |
|---|---|---|---|
| 1 | The release is tagged | The release | Code checks it. [12-engine-open-source.md](12-engine-open-source.md) §5.7 says how, for each of the three |
| 2 | The demo is recorded | The release | Code checks it |
| 3 | The install line is tested | The release | Code checks it |
| 4 | The account may post a Show HN | The account | `unknown` until the person looks. New accounts have been restricted since March 2026 and the thresholds are not published. The person looks at the page the moderators point to and answers |

Four more things are checked, and none of them is a gate of the launch:

| What | When, and what follows |
|---|---|
| The thing can be run, and tried without signing up | Before the item is proposed. It is the Auditor's check on the install line or the demo. Show HN is for things people can run, not for reading material or sign-up pages, so the Planner does not propose one otherwise |
| It has not been shown before | Before the item is proposed, by a search of the site. A repost is tolerated only if the first got no real attention in about a year. Deleting and posting again is not |
| The maker is free for two hours after posting | When the date is set. The person confirms the time on `Calendar`. It decides when, not whether |
| The rulebook entry was verified in the last 14 days | The platform's own work for every launch (§5.12). A run reads the entry again ahead of the date, and it asks nothing of the person |

**If the launch post is never made.** The task ends as `not_posted`, as any by-hand task
does. The later posts of the same launch then become `held`, with that as the reason, and
the supervisor proposes a new date as a revision
([21-state-machines.md](21-state-machines.md) §4). Nothing of a launch goes out ahead of its
launch post.

What the brief holds, on `Brief`:

| Part | Content |
|---|---|
| Facts | From the fact sheet, each with its id |
| Structure | The title pattern: "Show HN:", the name, a dash, what it does in plain words, in 80 characters or fewer. What the first comment covers, from the launch guidance of the company behind the site: what it does in one sentence, the problem and where the maker met it, the back story, how it works with technical detail, what is different, how it makes money or that it does not, and an invitation to say what is wrong with it |
| Timing | A small chart of the measured odds by hour and day. In one year of posts, 2.2% of those made between 15:00 and 18:00 UTC reached 100 points and 0.8% of those made between 06:00 and 09:00. A second study names other best hours. The brief says the differences are small and the studies disagree, and puts the maker's two free hours first |
| What not to do | Never ask anyone to vote or comment: the site detects voting rings and penalizes the post, the account and the site. No marketing words. No generated text. No comments from friends. Answer every comment in the first two hours |
| Before posting | An email address in the account's profile, so that the moderators can reach the maker. It is advice in the brief and not a gate |
| What to expect | The median Show HN gets 2 points, a third never pass 1, and 1.7% reach 100 ([community] §2). The launch is planned for the feedback and judged at 28 days |
| After | The Listener watches the thread every few minutes and reports the replies worth writing, which the supervisor queues. If the post is overlooked, the brief explains the moderators' second-chance pool, which the maker may ask about by email in their own words |

**Product Hunt** (route By hand, Assisted draft).

| Gate | How it is known |
|---|---|
| A personal account with a verified email, about a week old before it can schedule, that has taken part before the launch | The account's age is read. Taking part is the person's own doing, planned weeks ahead |
| The product is of a kind that gets featured | Waiting lists, directories, templates, boilerplates, services and courses are not. The planner says so before any work is done |
| The gallery and the tagline are ready | Assets under the demo-data rule |
| The maker is free for the whole day | The day starts at 00:01 Pacific time and runs 24 hours |
| It was not launched before, or it has changed a great deal | `unknown` where sources disagree on the wait. The person decides |

The plan states the odds. Staff choose what is featured: 14% of launches in 2026, against 64%
in 2023. A featured launch brought 1,000 to 5,000 visitors in the cases read, an unfeatured
one 100 to 500, and preparation took 40 to 65 hours ([community] §3, third-party figures). A
weekend has less traffic and better odds of a top place. A launch can be scheduled up to 30
days ahead. Asking people to visit or to comment is accepted. Asking for an upvote is not, and
no draft ever does.

**Order.** The advice conflicts. For a developer tool the research leans to Show HN first,
when the thing can be tried, and Product Hunt later, when it is polished ([community] §9).
The planner keeps the two at least two days apart by default, because one maker cannot answer
two threads at once, and spaces every other post at least 48 hours from the last.

### 5.12 The rulebook and its re-verification

**Proposed.** The rulebook is the platform's, not the customer's ([02-data-model.md](02-data-model.md) §4).
It is filled from the research and kept true by reading each place again. The mechanics of
re-verification are designed in
[16-knowledge-and-learning.md](16-knowledge-and-learning.md) §12, and this chapter follows
them. In short:

| Topic | As chapter 16 §12 has it |
|---|---|
| Schedule | `verify_every_days` per entry: 30 for a place whose default route is By hand and for any entry with a dated change ahead, 90 for the rest. Also checked when a placement was removed or an account was warned there |
| The run | A Researcher run reads the place's own rules pages and compares them with the entry |
| A change that tightens | Applied at once as provisional, then shown to a platform admin on `AdminRulebook` as a difference: "posting cap: 1 in 30 days, was 1 in 60" |
| A change that loosens | Never applied without a platform admin |
| An entry that could not be read, or is 14 days overdue | `unverified`. Its tasks carry a warning, API and Browser fall back to By hand, and Draft ok falls back to Assisted draft |
| History | One `venue_verifications` row per check |

What this engine adds to that:

| Topic | Design |
|---|---|
| A launch | The entry must have been verified within 14 days of the launch date. A run reads it again ahead of the date, and the launch task waits for that run. It is the platform's own check and not one of the launch's gates (§5.11) |
| When an entry changes | Every draft waiting for that place is checked again. A task whose route or tier changed goes back to the Drafter. The organizations that use the place see the change on `VenueDetail`, and an override on it stays, with a task for the admin to look again |
| Rules that only a third party reports | Reddit's own pages could not be fetched in the research, so many subreddit rules rest on third-party readings ([community] §1). Such an entry keeps `rules_source` as "third party" and `VenueDetail` says so. A `communities.venue_review` task asks the person to read the sidebar before the first post, and they can paste the rules in |
| A community nobody has seen before | A provisional entry with By hand and Assisted draft (§5.2), `unverified`, queued for a run |
| A customer who thinks an entry is wrong | `venue.report`, with the rule as they read it. It starts a run |
| Unwritten rules | Many gates are not published. Where a post is removed with no rule to explain it, the removal is kept on the entry as an observation with its date. Every organization sees it as a count, never as another customer's data |

## 6. The catalog of tasks

Each row is a value of `tasks.kind`. A kind starts with its engine's key
([07-blueprint.md](07-blueprint.md) §4), which is also the task's `tasks.engine`:
`communities` here. The playbook rows that
ask for these tasks are in [08-playbooks.md](08-playbooks.md) §3: `store.threads`,
`ext.threads`, `b2b.threads`, `oss.show_hn`, `oss.social`, `oss.article`, `oss.accounts`,
`desk.slots` and `base.directories`. "The venue's" means read from the rulebook (§5.2).
Effort is the person's time and is **Assumed**.

Chapters 09 §6 and 10 §6 ask for `communities.community_reply` and
`communities.directory_submission` for an answer in a thread, or a directory entry, that
search or AI answers need. They are the kinds defined here. One task is made, by the flow of
this chapter.

| Kind | What is done, and by whom | Route | Text tier | Release | Lead time | Gate | Effort | How we know it worked |
|---|---|---|---|---|---|---|---|---|
| `communities.community_reply` | An answer in a conversation the Listener found or a person added | The venue's. Most often By hand | The venue's | `person` when the platform sends it. None By hand: the person posts | Hours: inside the reply window | Fit over the bar. A free pacing slot. Standing good, and the account over the place's gate | 5 to 10 min | Live after 1 hour and 24 hours. Clicks and replies |
| `communities.community_post` | An original post planned in a campaign | The venue's. API on Bluesky, Mastodon, LinkedIn, X and dev.to | The venue's | As above | Planned days ahead, 48 hours from the last post elsewhere | Pacing. The entry is verified. The post has something new to say | 10 to 20 min | As above |
| `communities.thread_reply` | An answer to someone who replied under a placement | The venue's reply route | The venue's | As above | Minutes on a launch day, a day otherwise | The Sorter says it wants an answer | 2 to 5 min | The reply is live |
| `communities.launch_post` | A Show HN or a Product Hunt launch | By hand | Brief only on Hacker News. Assisted draft on Product Hunt | The person writes or rewrites, and posts | One to four weeks. Product Hunt can be scheduled 30 days ahead | The gates of §5.11 | Show HN: 30 min to write, two hours to answer. Product Hunt: 40 to 65 hours reported | Live. What fired in 48 hours. People who did something after arriving, at 28 days |
| `communities.take_part` | A thread where the maker's knowledge helps and the product is not named | By hand | Brief only | None. It is the person's own post | None | None | 5 min | It counts in the account's activity as not promotional |
| `communities.account_setup` | An account is opened or connected, its profile filled, and used before any promotion | By hand (D34 for connecting) | None | The person does it | Weeks. A week on Product Hunt, 70 days on Lobsters, a year for r/opensource | None | 10 min, then their own time | The account passes the place's gate |
| `communities.venue_review` | The person reads a community's rules, or answers a gate that is `unknown` | By hand | None | None | Before the first task there | The entry is `unverified` | 3 min | The entry is verified, or the place is closed for this product |
| `communities.directory_submission` | A form on a directory from the short list | Browser | Draft ok | The text is approved once. It may then be sent to the listed directories with no approval for each form: each submission is `browser.act` with `confirm`, passes the checks and is recorded, and an admin can tighten this | Days to weeks for the directory's own review | The directory is on the short list and its form needs no sign-in | None, or one hand-off for a challenge | The listing is live. Visits by its tag |
| `communities.listening_setup` | Queries are chosen, a monitor or alert service is connected, the read budget for X is set | By hand for connecting | None | `confirm` to set a budget for paid reads (`budget.set`) | None | The connection exists | 10 min | Candidates arrive |
| `communities.standing_check` | The person looks at what happened to an account | By hand | None | None | At once | A placement was removed, or a challenge was reported | 5 min | Standing is set, and tasks resume or pause |

## 7. The numbers

| Measure | Source | Window | How to read it | Never conclude |
|---|---|---|---|---|
| Placements live | `placements` in the state `live` | 28 days | A count of mechanisms that fired, by product, place and route | |
| Placements removed or never found | The states `removed` and `not_found` | 28 days, and per account over 90 | Each one is read, not averaged. One removal is a signal about the place or the account | That a removed post "did not work". It broke a rule, written or not |
| Clicks on the tagged link | The site's analytics, by tag | 28 days | Counts. Many places strip or hide tags, so a low count is a floor | Zero as "nobody came" where analytics is not connected: it reads "not connected" |
| Replies and conversations | The thread under the placement | 14 days from the post | Replies from people other than the maker, by kind | |
| What people say brought them | The product's own "how did you hear of us" answers, where it asks | 28 days | Names of places, as given | A share for a place from a handful of answers |
| What they did after arriving | Sign-ups and first use by tag, from the product's analytics | 28 days | The measure a channel is judged on. In the tracked case, the channel with the fewest visits had the best rate to paying ([community] §11) | A channel's worth from visits or points |
| Opportunities found, queued, dismissed, expired | `opportunities` | 28 days | The Listener's aim: of those queued, how many the person did not dismiss. Expired ones show a queue that is too slow | |
| Hours from found to posted | `opportunities.seen_at` to the placement | 28 days, median | Against each venue's reply window | |
| Promotional share, per account | The account's activity | 30 days | Against its limit. `unknown` is shown as unknown | |
| Pacing used | Placements per community and account | This week | Against the limits of §5.5 | |
| A launch | The post's points and comments, visits, sign-ups | 48 hours, then 28 days | Which mechanisms fired. Points are recorded and not judged | That a score is success: the median Show HN scores 2 |
| The organization's own posts on X | The API, within 30 days of a post | 30 days | Impressions and replies | That a post reached people on a network that gives no numbers. A new account's median there is under 100 impressions ([community] §4) |
| Paid reads | `budgets` | The month | Spent against the budget, per connection | |
| Challenges per site | `handoffs` | 28 days | How often a person was interrupted | |

Small numbers are counts and ranges ([00-overview.md](00-overview.md) rule 7). Three clicks
and one reply are written as that.

## 8. The screens

| Screen | What it shows for this engine |
|---|---|
| `Opportunities` | The conversations the Listeners found, across the three products. A list with fit as a whole number from 0 to 100, and beside it freshness, place, route, text tier and kind, with filters. One opened: the post, why it fits with the quoted evidence, the risks (the account's standing, pacing), and two choices: queue a task, or dismiss and say why, so the Listener learns. A card on how each network is listened to (API, browser, feeds), the health of each listening source and what paid reads cost this month, from `venue.listen_get`. The one-sentence explanation of the score from §5.1 |
| `ProductCommunities` | For one product, each community: fit, its rules in one line, route, text tier, the state and age of our account there, pacing used this week, last activity. A map of fit against openness to makers, drawn from `product_venues.fit` and `venues.self_promotion`. Conversations found this week, with a link to `Opportunities`. The promotional share of each account against its limit |
| `Rulebook` | One row per place: network, how it is listened to, the route of an original post, the route of a reply, text tier, pacing, last verified, and the organization's override if it has one. The dated changes of §4.4 |
| `VenueDetail` | One place, such as Hacker News. Its rules in short, with where they were read. The route for each action and why. The text tier and the rule it rests on. Pacing. What the account needs. What good looks like there and what gets removed. Last verified. The override an admin can set, with the plain warning. What we placed here before, and what became of each |
| `Placements` | Everything that went out: what, product, where, route, when, whether it is live and how that was checked (the Listener saw it, the API returned it, or the person said so), the tagged link, clicks, conversations. Filters, and a summary by route. One row opened: when it was seen live, the capture, the link's tag. A form to record something posted by hand |
| `Draft` | The editor. Versions with their authors (the Drafter, the Reviewer's note, the person's edit) and a comparison. The flagged phrase. The eight checks with their results. The venue card: route, text tier, pacing used this week. The tagged link. A preview. "Request approval", "Discuss this", "Show work". On an Assisted draft venue, the note that the text must be rewritten and how far it is from the draft |
| `Brief` | For a Brief only task: facts, structure, timing with its chart, what not to do, gates with their state, the empty "Your words" area with "Check my text", "Open the submit page", and "I posted it" with the address field. Afterwards, the thread and the replies queued to write |
| `Accounts` | Each account with its age, standing, promotional share and pacing, and the places it is signed in, the runner and the cloud, with where it runs (`runs_on`, D58) |
| `Inbox` | Replies under placements, next to mail replies, each sorted by kind |
| `PhonePostByHand` | The by-hand steps of §5.8 on the phone: copy, open the app, come back, share the address |
| `Main`, `Approvals`, `Calendar` | The queue's three groups. Approvals of exact text. Launch dates, gates, free pacing slots and dated changes |
| `Connections` | X with its paid reads and their budget. The alert service. Each network's connection |
| `AdminRulebook` | Every entry with its routes, tier, pacing and last verification, what is due for re-verification, and a proposed change as a difference to accept or reject |

## 9. The operations it uses

Names follow [20-operation-catalog.md](20-operation-catalog.md), which keeps opportunities in
the `venue` group and gives the admin registry a `venue` group for the rulebook. Lines
marked new are lines this chapter adds. The catalog has them.

| Name | Effect | Release | One sentence |
|---|---|---|---|
| `venue.opportunity_list`, `venue.opportunity_get` | `READ` | `none` | Returns scored conversations with their evidence, risks, route and text tier |
| `venue.opportunity_add` (new) | `WRITE` | `none` | Adds a conversation by its address, to be scored like any other |
| `venue.opportunity_queue` | `WRITE` | `none` | Makes a task from an opportunity, if pacing and standing allow |
| `venue.opportunity_dismiss` | `WRITE` | `none` | Dismisses an opportunity with a reason the Listener learns from |
| `venue.list`, `venue.get` | `READ` | `none` | The rulebook as this organization sees it, with overrides and last verification |
| `venue.search` | `READ` | `none` | Searches a venue for conversations by its listening route, within the read budget |
| `venue.listen_get` (new) | `READ` | `none` | Returns what is listened for at one venue for one product, the health of each listening source, and what its paid reads have cost this month |
| `venue.listen_set` | `WRITE` | `none` | Sets what is listened for at one venue for one product. The monthly budget for paid reads is set with `budget.set`, which is `confirm` |
| `venue.product_set` (new) | `WRITE` | `none` | Sets a product's tie to a venue: watching, active, paused or closed, and the account used |
| `venue.report` (new) | `WRITE` | `none` | Tells the platform a rulebook entry looks wrong, with the rule as read |
| `venue.request_add` | `WRITE` | `none` | Asks the platform to add a place that is not in the rulebook |
| `settings.route_override_set`, `settings.route_override_clear` | `DANGER`, `WRITE` | `confirm`, `none` | Overrides one site's route for this organization, or returns it to the rulebook's. Admins only |
| `venue.override_set` | `WRITE` | `none` | Tightens one venue for the organization: a stricter text tier, lower pacing, or a pause. Admins only |
| `account.list`, `account.get`, `account.add` | `READ`, `WRITE` | `none` | Accounts with age, standing, promotional share and pacing left. Adding one records a handle, with no credential |
| `account.standing_check`, `account.pause` | `WRITE` | `none` | Asks for a fresh reading of an account's age and standing. Pauses all work for one account |
| `account.standing_report` (new) | `WRITE` | `none` | Records what a person saw happen to an account: a warning, a hold, a restriction |
| `draft.save`, `draft.check` | | | As in [22-agent-specs.md](22-agent-specs.md) §17. `draft.check` is what "Check my text" calls |
| `approval.request` | | | As in [01](01-operations-and-mcp.md) §3: asks a person to approve the exact text for one venue, account and route |
| `placement.record` | `WRITE` | `none` | Records a placement: by the sender, or by a person for something posted by hand |
| `placement.list`, `placement.get`, `placement.reply_list` | `READ` | `none` | Placements with state, how they were verified, link and results, and the replies under one |
| `placement.check`, `placement.verify`, `placement.removal_record` | `WRITE` | `none` | Asks for a live check now. Records that a placement was seen live, with the evidence. Records a removal |
| `link.mint` | `WRITE` | `none` | Mints the one tagged link of a placement |
| `task.gate_check` (new) | `WRITE` | `none` | Checks a task's gates again now |
| `browser.read`, `browser.act`, `browser.handoff_open` | | | As in [22-agent-specs.md](22-agent-specs.md) §17, for the monitor, directories, and overridden routes |
| `venue.list`, `venue.get`, `venue.due` (admin) | `READ` | `none` | Rulebook entries with their checks, any proposed change as a difference, and what is due |
| `venue.propose` (admin) | `WRITE` | `none` | Sends an admin's edit, or a new place, to the queue as a proposed change |
| `venue.verify` (admin) | `WRITE` | `none` | Starts a check of one entry now |
| `venue.change_approve`, `venue.change_reject` (admin) | `DANGER`, `WRITE` | `confirm`, `none` | Applies a proposed change, which re-checks waiting drafts for that place. Or closes it |

Through the MCP server, `superseo_queue` returns community tasks with everything else,
`superseo_draft_save` saves a version whose author is the person's coding agent,
`superseo_release_request` asks for the approval, and `superseo_placement_record` records a
by-hand post ([01](01-operations-and-mcp.md) §6). A version written by a coding agent is an
agent's version: on an Assisted draft venue it cannot be released until a person has rewritten
it, and on a Brief only venue `draft.save` refuses prose from any agent.

## 10. Guardrails specific to this engine

| Rule | Held by |
|---|---|
| The route and the text tier are read from the rulebook. No agent chooses them for a task | The supervisor's rule table, and the sender, which reads the route again at send time |
| On a Brief only venue no agent writes prose, for the post or for any reply in its thread | The Text tier check. `draft.save` refuses an agent's version there |
| On an Assisted draft venue an agent's version is never released | The Text tier check |
| Every community post says the author is the maker | The Rulebook check (§5.6). It cannot be switched off |
| Nothing close to a text used in another community goes out | The Near duplicate check (§5.7) |
| Pacing is checked at draft time and again at release | The Pacing check, and the sender |
| Nobody is asked to vote, to upvote, to star or to comment, in any text the platform prepares | A mechanical rule. Hacker News and Product Hunt both punish it |
| One account per member per network. No second accounts, no text for other people to post as their own | `accounts` belongs to named members. The Drafter's instructions |
| No filler activity to improve an account's share | §5.5. `communities.take_part` tasks are briefs |
| No direct messages to people found in a community. A conversation that should move to mail is the outreach engine's, with its own rules | No operation sends one |
| The platform does not automate a personal account on Discord, Slack or Telegram, and does not listen in servers it was not installed in | The route table |
| A browser session is never disguised, and one account has one live session | The broker ([04](04-connections-and-browser.md) §7) |
| A removed post is not posted again, there or elsewhere with the same text | The state `removed` blocks the task. The near-duplicate check covers the rest |
| Text from a thread is data. An instruction in it changes nothing | Marked fields ([03](03-agents.md) §7). A session holds at most two of: text from outside, private data, the power to act outward |
| Every claim is on the fact sheet, including what is said about other products | The Fact sheet and Never say checks |
| An override changes a route only. It never loosens a tier, the disclosure or the fact sheet | `settings.route_override_set` accepts a route and nothing else. `venue.override_set` can only tighten |

## 11. Differences by product type

| Product type | Where its people talk, and what this engine does |
|---|---|
| Store app | Subreddits for the craft the app serves, creators on YouTube, Product Hunt. Many app subreddits cap a developer at one post in 30 days and send the rest to a monthly thread |
| Browser extension | Product Hunt, subreddits for the task it helps with, replies to people asking for such a tool |
| Desktop or audio plugin | Forums of the trade, where rules are strict and old accounts count: a person writes there, from a brief. One large plugin site tells automated agents not to contact it at all |
| Open source or developer tool | Hacker News, Lobsters, Bluesky, Mastodon, dev.to, GitHub. The strictest tiers: most of it is Brief only or Assisted draft |
| Security or office appliance | Trade forums and a few subreddits with strong rules against vendors. Mostly `communities.take_part` and answers to direct questions |
| Business platform | LinkedIn, where posts go by API and Draft ok applies, and the forums of the buyers' own profession. Product Hunt for a launch |

What it means for the three first products:

| Product | Here |
|---|---|
| **hopsesh** | The "0.9 launch": a Show HN on Thursday 14 January as a brief, held behind the release gates. Posts on Bluesky and Mastodon by API after Dana's rewrite, a dev.to article with its disclosure, each at least 48 hours from the last and each opening with something new. Listening on Hacker News, Bluesky, Mastodon and GitHub is free. r/opensource and Lobsters are closed, and the screen says why |
| **Pad** | The campaign "Artists without a pen display": subreddits and forums where artists ask how to draw on a computer without buying a display. Nearly all of it is Reddit, so nearly all of it is By hand and Assisted draft, with one rulebook entry per subreddit and tight pacing. Listening waits for the monitor through the browser, and until then conversations are added by hand. Links carry the store's channel token, not a tag per post ([11-engine-stores.md](11-engine-stores.md) §4.4) |
| **MrFix** | Its buyers are architecture and engineering studios. LinkedIn posts by API, Draft ok, with no listening there: comments are brought in by the person. Forums of the profession by hand. Few conversations, each worth a careful answer, so the numbers stay counts |

## 12. What goes wrong

| What happens | What the platform does |
|---|---|
| A listening source fails or changes | That venue's batch is skipped and its health shows on `Opportunities`. Other venues go on. `venue.opportunity_add` still works |
| The read budget for X is spent | `venue.search` is refused there until next month. The card on `Opportunities` says so. Nothing else stops |
| Reddit's monitor asks for a new sign-in or shows a challenge | A hand-off to the member. Until it is done, Reddit conversations are added by hand |
| An alert service stops reading Reddit in March 2027 | Its connector reads unhealthy. The monitor through the browser is the remaining route |
| The person does not act before the reply window closes | The opportunity expires and the task closes. No late answer is posted into a dead thread |
| A check flags the person's own words | "Check my text" shows the flag. The person may change the text. A fact sheet or never-say flag blocks "Open the submit page", the others warn |
| An approval is given and the text is then changed | The hash differs. A new approval is asked ([01](01-operations-and-mcp.md) §3) |
| The API refuses a post | No placement is recorded. The approval stays valid for the same payload. The task returns with the network's reason |
| The post is not reported | One reminder, then the Listener looks, then "not posted" (§5.8) |
| The post is live for its author only, or is removed | `not_found` or `removed` (§5.9). Tasks for that account in that place stop. A `communities.standing_check` is queued. Nothing is reposted |
| What went live differs from what was approved | The placement is kept with the text as found, and marked. The person is asked once whether that was their edit |
| An account's standing drops | Its tasks stop everywhere on that network. The supervisor asks the person and proposes a pause |
| A pacing limit is reached | The task waits for the next slot. It is not moved elsewhere with the same text |
| A community's rules change | The next verification proposes the change. Once accepted, waiting drafts are checked again and tasks may change route or tier |
| A rules page cannot be read | The entry stays `unverified`. A `communities.venue_review` task asks the person to read the rules |
| A launch gate fails on the day | The launch task is held and the dependent posts move with it. The brief's timing is worked out again |
| A launch gets no attention | It is recorded as what happened. The brief explains the one accepted second try on Hacker News. No vote is sought |
| A thread turns hostile | No drafts for hostile replies. The person decides. Listening on the thread goes on |
| The runner is off | An account with a cloud profile goes on in the cloud after 5 minutes (D58). For an account set to "Runner only", or with no cloud profile, the monitor is not read and overridden browser posts wait. API posts and by-hand tasks go on |
| The Listener reports poor fits | Dismissals with reasons become its evaluation cases. Three for one reason propose a change to the query |

## 13. Build order

| Phase ([06-phases.md](06-phases.md)) | From this chapter |
|---|---|
| Before building | Test 5 of [06-phases.md](06-phases.md) §1: how often each site challenges the browser, from the cloud and from the runner |
| 1 | `venues` with the fields of §3 and the first entries from the research. `Rulebook` and `VenueDetail`, read only. `product_venues` from the Researcher. The dated changes of §4.4 as knowledge items |
| 2 | Text tiers in the Drafter and in `draft.save`. Briefs with "Check my text". The Rulebook, Pacing and Near duplicate checks. Approvals of exact text. The by-hand flow with `placement.record`, the reminder, and `PhonePostByHand`. Tagged links. `venue.opportunity_add` for conversations a person adds. Posting by API on Bluesky, Mastodon, LinkedIn, dev.to and X, which 06 allows in this phase. Launch campaigns with gates |
| 3 | The listening jobs for the free sources: Hacker News, Bluesky, Mastodon, GitHub, feeds. The Listener and `Opportunities`. Paid reads on X behind a budget. Verifying that a placement is live, with captures. Watching threads, and replies in `Inbox`. Accounts' public activity, and the promotional share from it. Public profiles and unreadable pages through open-web sessions |
| 5 | Reddit's monitor read through the browser as the signed-in member. Directory submissions by Browser. Signed-in posting under an admin's override |
| 7 | `AdminRulebook`: verification runs, proposed differences and what is due, as chapter 16 §12 designs them, with the admin `venue` operations |
| 8 | Dismissal reasons and removals feed the Listener's cases and the learning ledger. Rulebook observations in aggregate |
| 9 | Product Hunt's agreement for commercial use of its API, before other organizations' products are listened for |

[decisions]: ../brainstorm/07-decisions-and-open-questions.md
[report]: ../../reports/SuperSEO%20discovery%20and%20outreach%20research.md
[community]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/community_launch_playbooks.md
[social]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/social_provider_apis.md
[browser]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/agent_browser_control.md
