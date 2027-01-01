# 12 — The open source engine

How an open source project or a developer tool is found, and what the platform does about it.
This chapter covers the repository as a landing page, install paths and package registries,
GitHub's traffic numbers and why they are collected every day, stars and what to read instead,
curated lists, issues and discussions, documentation, launches, developer communities, and
the screens `ProductOpenSource`, `AgentReadiness` and `Brief`. It extends
[04-connections-and-browser.md](04-connections-and-browser.md) §3 to §5, and it is the engine
with the key `oss` in [07-blueprint.md](07-blueprint.md) §4.

Everything is **Proposed** unless a heading or a line says **Decided** or **Assumed**. Numbers
in brackets, such as (D33), point to the decisions in
[07-decisions-and-open-questions.md][decisions] §1. "The report" is the
[research report][report]. The note this chapter rests on is
[oss_devtools_growth.md][oss]; [community_launch_playbooks.md][community] is used for launch
timing. Sample names and numbers (hopsesh, 212 cloners, release 0.9 on Thursday 14 January
2027) come from `mockups/kit/WORLD.md`. Screen names are the mockup screens in
`mockups/kit/BRIEF.md`.

**Decided** (D59 to D61): the platform must be able to work for days with no person, the
by-hand sites stay by hand by default, and a decision that nobody answers is taken after a
wait if it can be undone. What that means here is **Proposed**. Most of this engine already
runs alone: a pull request on the customer's own repository is opened by the platform itself,
and merging stays with the customer. No task kind of this chapter leaves under a standing
approval. What a person still does here, a reply as the maintainer, the by-hand entries and
the launch post, is asked or offered and never stops the rest. The names, rules and numbers
are those of [28-running-alone.md](28-running-alone.md).

## 1. What this engine is for

A developer meets an open source project in one of a few places: a search on GitHub, a link in
a conversation, a curated list, a package manager, or a coding agent that proposes it. In each
case the next thing they see is the repository. They read the top of the README, look for one
line to install it, and leave or try it. This engine makes that path work, measures it with
the few numbers GitHub and the registries give, and prepares the project's entry to the places
developers look. Everything it changes in the customer's repository goes in as a pull request.
The platform opens it by itself. Merging, tagging and releasing stay with the customer
([03-agents.md](03-agents.md) §6).

Where it sits in the loop of [03-agents.md](03-agents.md) §3:

| Stage | What the open source engine adds |
|---|---|
| Understand | The Learner reads the README, the releases and the code through the GitHub App. The Auditor checks the repository against the list in §5.1 |
| Plan | Plan items for repository fixes, install paths, list entries and a launch, each with gates the planner can check: the project's age, its stars, a tagged release |
| Daily queue | Pull requests to look at, which the platform opened without waiting for anyone. Replies to issues and discussions to rewrite and approve. Briefs for what the maker must write, which are optional work. None of these stops the rest |
| Follow through | The person opens a pull request on a list and says so. A collector watches its state. If they never do, the task ends as `not_posted` and the supervisor plans around it |
| Measure | Traffic is collected every day before it is gone. Stars, downloads and response times are read as trends |
| Revise | At 28 days the Analyst reads cloners, referrers and installs, and says which mechanisms fired |

## 2. What moves this surface

"Primary" means GitHub's or the registry's own pages say it. "Study" means a published
analysis found it. Where nothing better than common practice exists, the row says so.

| # | Mechanism | What the research found | Source | What the engine does with it |
|---|---|---|---|---|
| 1 | The README's first screen | README organisation and currency correlate with popularity in two studies. No study isolates a demo image, a badge or the social preview | [oss] §1, studies, correlation only | Checks that the first screen says what the project is, why it exists and how to install it. Calls the rest common practice |
| 2 | Topics and search | A repository may carry 20 topics. They show on topic pages and in search. GitHub publishes no ranking rule for search or for Trending | [oss] §1, primary | Proposes topics people search for. Promises nothing about ranking |
| 3 | The social preview | Without one, a shared link shows the owner's avatar. Size 1,280 by 640 | [oss] §1, primary | One image, made once, under the demo-data rule |
| 4 | Releases | People can subscribe to a repository's releases only. A tagged, stable release is also the entry condition of Homebrew and of several lists | [oss] §1 and §5, primary | Treats the release as the gate for every launch task. Drafts the notes |
| 5 | Install paths | A project's own Homebrew tap has no entry bar, but since Homebrew 6.0.0 the user must trust the tap first. The core tap asks for 75 stars, or 225 when the maker submits, and a repository at least 30 days old. Scoop's main bucket expects about 500 stars | [oss] §3, primary | Keeps one tested install line per system, and plans the wider registries for when their gates are met |
| 6 | A launch gives a short spike | For Show HN posts that did well, 92% of the stars came within 48 hours and the daily gain was back to zero after a week. The score explains about 8% of the variation in stars | [oss] §1 and §2, study | Plans a launch for the feedback and the first users. Does not read the spike as growth |
| 7 | Stars as a signal to people | Three in four developers look at the star count before using a project. Fake or rewarded stars are forbidden, are found by published methods, and help for under two months before they hurt | [oss] §1, study and primary | Never asks for stars and never rewards them. Reads stars as a weak signal (§7) |
| 8 | Curated lists and newsletters | The main lists refuse generated pull requests and ask for age, tagged releases and a free licence. One developer newsletter reviews two or three tools a week and asks "does it have good documentation?" | [oss] §2, primary | A brief for each list, with its gates checked. The maker writes and opens the pull request |
| 9 | A fast human answer | A review within 48 hours goes with a much higher rate of return. A project member taking part in a newcomer's first issue goes with staying. Labels alone work less than before: the merge rate of newcomers' first pull requests fell from 61.9% to 42.2% | [oss] §6, studies | Tracks the human time to first response and drafts answers for the maintainer |
| 10 | Documentation | "Incomplete or confusing documentation" was the biggest problem users named in GitHub's 2017 survey. Comparison and migration pages are common practice with no measured effect | [oss] §5 | Fixes what blocks a first run. Offers comparison pages labelled as unproven |
| 11 | Coding agents | Agents mostly use what a project already depends on: a new dependency was added in 1.3% of agent pull requests. When asked openly they often build the thing themselves. An `llms.txt` file is almost never requested unless something points to it | [oss] §4, studies | Makes the install line work without prompts, links the documentation index where an agent will meet it, and tests it (§5.6) |
| 12 | The licence | It decides which channels are open: Homebrew's core tap, the self-hosted list and one large subreddit all ask for an open source licence | [oss] §7, primary | Reads the licence as a fact and closes the gates it closes |

## 3. The records

Tables that exist, and how this engine uses them:

| Table | Use here |
|---|---|
| `product_sources` | The repository, with the GitHub App installation that reaches it |
| `audits`, `audit_findings` | One row per check of §5.1, with `engine = oss`. The fields are those of [09-engine-search.md](09-engine-search.md) §3: `check`, and `result` as `pass`, `fail`, `warn`, `not_applicable` or `could_not_check` |
| `venues` | The repository itself, each curated list, each registry and each developer community is a rulebook entry with a route, a text tier, pacing and gates |
| `opportunities` (defined in [13-engine-communities.md](13-engine-communities.md) §3) | An issue or a discussion on the product's own repository that needs an answer is a row with `origin = own` |
| `drafts`, `approvals`, `placements` | A reply, release notes and a brief are drafts. A pull request is a placement: `recorded` when opened, `live` when merged, `removed` when closed without a merge, with GitHub's own word in `pr_state` ([21-state-machines.md](21-state-machines.md) §9) |
| `venue_listings` ([10-engine-ai-answers.md](10-engine-ai-answers.md) §3) | The product's entry in a curated list or a registry: `absent`, `submitted`, `listed`, `rejected` or `out_of_date` |
| `agent_trials` (chapter 10 §3) | Trials of coding agents with the product. This engine reads them and fixes what they find |
| `assets` (new in [11-engine-stores.md](11-engine-stores.md) §3) | The social preview and the README's demo recording, under the same demo-data check |
| `metric_sources`, `metric_snapshots` | Traffic, stars, downloads, response times |
| `tasks.gates` (new in chapter 11) | The gates of a launch and of a list entry, with their state. While one is unmet the task is `held`, as [21-state-machines.md](21-state-machines.md) §4 defines it |

New table and field:

| Name | Holds |
|---|---|
| `install_paths` (new) | One way to install the product: kind (`homebrew_tap`, `homebrew_core`, `scoop_bucket`, `scoop_main`, `winget`, `npm`, `pypi`, `crates`, `github_release`, `docker`), its name there, the install line, state (`live`, `planned`, `gate_not_met`, `broken`), the systems it was last tested on with the result, and the metric source for its downloads |
| `accounts.github_login` (new field) | The GitHub login of a member, so that a pull request they open on a list can be recognised and a reply can go out in their name |

## 4. Connections and collectors

### 4.1 The GitHub App  (the App is Decided in [04](04-connections-and-browser.md) §3; the permissions are Proposed)

A person installs the App on the repositories they choose (D34). It asks for the least that
the work needs ([oss] §8):

| Permission | Level | For |
|---|---|---|
| Metadata | Read | Star count, star history, the `star` event |
| Administration | Read | Traffic. Without it every traffic number reads "not connected" |
| Contents | Read and write | Reading the code and the releases. Pushing a branch for a pull request. Saving a draft release |
| Pull requests | Write | Opening the pull request |
| Issues, Discussions | Read. Write is asked for when the first reply or label task is accepted | Listening, and response times. With write, a member's reply goes out under their own name and accepted labels are set |
| Workflows | Write, asked for only when the first workflow change is proposed | The install test of §5.3 |
| Actions | Read (**Assumed**) | Reading the result of the install test |

Replies need one more thing. A comment posted with the App's own token is signed by the App,
and reads as a bot. A reply to a person must come from the maintainer. So a member who answers
issues authorizes the App once as themselves, and their replies go out with their user token:
GitHub then shows the member as the author ([oss] §8). The approval of such a reply is given
by that member, which is the narrowing D45 allows. A standing approval for that account's
replies, where one is possible at all (§5.5), could be given only by that member too.

The App never asks for Administration at write level. Topics, the description and the social
preview are repository settings, and a person changes them by hand.

A permission the App does not hold yet is asked of a person when the first task needs it. A
plan item that needs one is never accepted by default, because it needs a new connection
([28-running-alone.md](28-running-alone.md) §4). The settings a person changes by hand are
optional work: they are prepared and offered, and nothing waits for them.

### 4.2 Collectors

Collectors are scheduled jobs with no model. One installation may make 5,000 requests an
hour, far more than this needs.

| What | From | How often | What expires or misleads | Cost |
|---|---|---|---|---|
| Views and unique visitors, clones and unique cloners, per day and for the trailing 14 days | The four traffic addresses of the API | Daily | **GitHub returns the last 14 days only.** Nothing older exists unless we stored it. The 14-day unique figure cannot be rebuilt from days, so it is stored each day as its own value | Free |
| Top 10 referrers and top 10 paths over 14 days | The same | Daily | A rolling list. A site outside the top 10 is not zero, it is unseen. Search engines and GitHub itself are left out by GitHub | Free |
| Star count and history | The star count and star history addresses, and the `star` event | The event as it comes, the history weekly | History comes in weeks that start on Sunday, with a count per day. Who starred is not read (§10) | Free |
| Releases and their downloads | The releases address: `download_count` per file | Daily | The count is a running total. The daily value is a difference between two readings | Free |
| Issues, pull requests, discussions | Events from the App, and a daily sweep in case an event was missed | As they come | A missed event is found by the sweep | Free |
| Community profile | The community profile address | Weekly | | Free |
| Homebrew installs | Homebrew's public analytics files for 30, 90 and 365 days | Daily | They count install operations, not people. A tap's formula appears under its tap name, with no address of its own, so a small tap may not be listed (**Assumed**, to be tested with hopsesh) | Free |
| npm, PyPI, crates.io | Their public download counts | Daily | Short histories: 180 days for the PyPI statistics, 90 days per version for crates.io. One request a second at crates.io | Free |
| Scoop, winget | Nothing is published | | Release downloads stand in for Scoop, because Scoop downloads the release file | |
| A pull request on a list | GitHub's public API | Daily while it is open | | Free |
| A security scorecard | The public scorecard API | Weekly | No study shows that the score changes adoption | Free |

**Why daily, when 14 days are kept.** Three reasons. First, the day a collector fails is not
the day anyone notices: with a daily run a failure has thirteen days to be seen and repaired
before a day is lost, and the alert is raised on the first miss. Second, each day is read up
to fourteen times, and the last reading wins, so late corrections are caught. Third, the
trailing 14-day unique figure exists only on the day it is read. Collection starts the hour
the App is installed, because the days before that can never be recovered ([oss] §9).

## 5. What each agent does here

| Agent | Its part |
|---|---|
| Learner | Reads the README, the documentation, the releases and the package files. Proposes facts: what it does, the systems it runs on, the licence, the install line. Every file read is written to the access log |
| Researcher | Finds the lists, registries and communities where this kind of tool is looked for, and reads each one's entry rules |
| Auditor | Runs the checks of §5.1 and writes `audit_findings`. Chapter 10's readiness checks run beside them |
| Planner | Makes plan items with gates. It knows the ages and thresholds each channel asks for and puts channels in the order the project will reach them |
| Drafter | Writes pull requests for the customer's own repository, release notes, and replies for the maintainer to rewrite. For a list or a launch it writes a brief and no prose. A claim that is not on the fact sheet is left out and asked as a question, which never blocks the text |
| Listener | Scores issues and discussions on the product's own repository by need of an answer, and watches pull requests on lists |
| Reviewer | Reads every final text with a clean context |
| Analyst | Reads the numbers of §7 at 28 days, and the 48 hours after a launch as a count of what fired |
| Operator | Has little to do here: GitHub and the registries have APIs. It reads a registry page that has none |
| Supervisor | Queues tasks, records results, moves a launch when its gate moves. It gives the `confirm` that opens a pull request itself (§5.2), plans around by-hand work that nobody did, and never idles the product because one answer is missing |

### 5.1 The repository as a landing page

The Auditor's checks. Each is a key in `audit_findings.check`, and each has a fix. Chapter 10
§5.6 lists `readme_first_screen` and `changelog` too. Each is run once and stored once.

| Check | Passes when | The fix, and its route |
|---|---|---|
| `readme_first_screen` | The text before the first scroll says what it is in one sentence, who it is for, and shows one install line and one first command | Pull request |
| `readme_demo` | A short recording or image shows the tool working, made under the demo-data rule | An `assets` row, then a pull request |
| `topics` | Between 5 and 20 topics, in GitHub's form: lowercase, digits and hyphens, 50 characters at most | By hand, in the repository's settings |
| `description` | The one-line description and the home page address are set | By hand |
| `social_preview` | An image of 1,280 by 640, under 1 MB | An `assets` row. By hand in settings |
| `release_cadence` | The last stable release has a tag and notes. The screen shows the days between the last releases | Release notes as a draft release |
| `install_paths` | One tested install line for each system the project supports | §5.3 |
| `licence` | A licence file that GitHub detects | Pull request, after the person chooses |
| `community_files` | A contributing guide, issue templates, a code of conduct, a security policy. GitHub's community profile lists what is missing | Pull request |
| `changelog` | A changelog in a regular form that a program can read | Pull request |
| `first_issues` | A few open issues that are small, current and labelled for newcomers | A proposal the maintainer accepts. The labels are then set by the API |

One example from the research is worth keeping in mind and not copying blindly: a project that
reached 1,000 stars in ten weeks had shipped 41 releases in eleven, and its maintainer credits
honest release notes and fast public thanks to contributors ([community] §9). Frequent
releases notify subscribers each time. The engine shows the cadence and does not set a target.

### 5.2 A pull request on the customer's repository

1. The Drafter prepares the change on a branch, with a description that says what changed and
   which finding it answers. Every claim in a README is on the fact sheet. A claim that is
   not there is left out and asked as a question. The question never blocks the pull request,
   and no fact is confirmed by default ([28-running-alone.md](28-running-alone.md) §4).
2. The checks run on the text of the change. A README passes the same fact sheet, never-say
   and mechanical checks as any draft.
3. `source.pull_request_open` opens it. No person's approval is needed to open: it changes
   nothing until a maintainer merges it, and merging stays with the customer
   ([03-agents.md](03-agents.md) §6). The catalog marks the operation `confirm`
   ([20-operation-catalog.md](20-operation-catalog.md) §9), and the supervisor gives it for a
   task that comes from an accepted plan item. The item was accepted by a person, or by
   default after the wait, when it is inside the budget and needs no new connection
   ([28-running-alone.md](28-running-alone.md) §4). A pull request follows the autonomy table: an
   admin may tighten its row so that opening waits for a person
   ([23-guardrail-catalog.md](23-guardrail-catalog.md) §15). It is not a kind of standing
   approval and needs none.
4. The task waits for the customer, and nothing else waits for the task. An open pull request
   is listed on `Main` under "Would move faster with you". When it is merged, the Auditor
   reads the repository again and the finding closes. If it is closed unmerged, the task asks
   why once, and the answer is kept as a lesson for this organization.

At most three pull requests from the platform are open on one repository at a time
(**Assumed**). Review time is the scarce thing, and GitHub's own words for 2026 are that "the
cost to create has dropped but the cost to review has not" ([oss] §6).

### 5.3 Install paths and registries

| Path | Entry bar | Route | Numbers |
|---|---|---|---|
| The project's own Homebrew tap | None. Users must trust the tap first, so the install line includes that step | Pull request on the tap's repository | Homebrew's public files, if the tap is listed |
| Homebrew's core tap | 30 days old. 75 stars, 30 forks or 30 watchers, or three times that when the maker submits. An open source licence, a stable release with a fixed tag, a working version check. Not for an app bundle | By hand: the formula is prepared, the person opens the pull request | Homebrew's public files |
| The project's own Scoop bucket | None | Pull request on the bucket's repository | Release downloads |
| Scoop's main bucket | A well-known developer tool, about 500 stars and 150 forks, not a windowed app | By hand | None |
| winget | An installer that runs silently, served from the publisher's own site. A moderator reviews | By hand: the manifest is prepared | None |
| npm, PyPI, crates.io | An account there | The customer's own release process | Public counts |
| GitHub Releases | None | The customer's own release process | `download_count` |

A manifest or a formula is code, so the platform may write it. The pull request to somebody
else's repository is still opened by the person (§10). It is optional work: the formula or the
manifest is prepared and offered, and the product's own tap or bucket goes on without it.

**The install test.** The gate "the install line works" must be something code can check. The
platform proposes one workflow file, as a pull request, that runs the README's install line
and the first command on clean macOS, Windows and Linux machines in the customer's own build
service, on every release tag. The platform reads the result. A path whose test fails is
marked `broken`, and every task that would send people to it waits.

### 5.4 Curated lists, and how a pull request to one is made

A curated list is somebody else's repository. The large ones say in writing that generated
pull requests are refused, and one bans the sender ([oss] §2). So the text tier is Brief only
and the route is By hand, which is the rewrite rule the owner accepted in D46.

1. The Researcher finds lists that fit and reads each one's contributing file. The rules are
   stored in the list's rulebook entry with the date they were read.
2. The Planner checks the gates in code: the project's age, tagged releases, the licence, and
   whatever else the list asks. The self-hosted list, for one, asks for a first release more
   than four months ago. A list whose gate is not met is planned for the day it will be.
3. The brief (`Brief`) gives the person: the list and the section the entry belongs in, the
   order the list keeps (often alphabetical), the form of an entry as the list's own template
   shows it, the facts that may be used, what the list refuses, and what else it asks of the
   sender. The main `awesome` list asks a sender to review other open pull requests first.
   That is the person's work and is never drafted.
4. The person writes the line and the description in "Your words". "Check my text" runs the
   fact sheet, never-say and rulebook checks on what they wrote.
5. "Open the page" takes them to the list. They open the pull request from their own GitHub
   account and paste its address into "I posted it". `placement.record` stores it as
   `recorded`, and the product's `venue_listings` row for that list becomes `submitted`.
6. A collector watches it through the public API. A maintainer's comment becomes a task for
   the person. Merged makes the placement `live` and the listing `listed`. Closed without a
   merge makes them `removed` and `rejected`, with the maintainer's reason.
7. One pull request per list. A declined entry is not sent again unless the list's maintainer
   asked for a change.

A list entry is optional work ([28-running-alone.md](28-running-alone.md) §3). The brief is
prepared and offered, and the weekly review lists it among the things only the person can do.
Nothing else waits for it. A brief that nobody takes up ends as `not_posted`, and the
supervisor puts the unattended effort where the platform can act alone: the repository's own
fixes, the install paths, and the posts that chapter 13 sends through an API.

### 5.5 Issues, discussions and releases

**A reply.** The Listener stores each new issue or discussion from someone outside the
organization as an `opportunities` row with `origin = own`, and scores how much it needs an
answer: a question, a fault with steps, a first pull request. The supervisor queues an
`oss.issue_reply` task. The Drafter writes a draft with what the code and the documentation say,
and marks what it could not verify. The text tier is Assisted draft: the maintainer must
rewrite it before release, because the answer is one person helping another and its accuracy
is theirs to stand behind. This is judgment, not a rule of GitHub's. After the approval the
reply goes out through the API as the maintainer (§4.1). The target is a human answer within
48 hours.

**With nobody there.** A standing approval of kind `reply_api` covers replies through an
official API only in a place whose text tier is Draft ok
([28-running-alone.md](28-running-alone.md) §2.2). The rulebook holds GitHub issues and discussions
as Assisted draft ([13-engine-communities.md](13-engine-communities.md) §5.4). So no standing
approval covers a reply here: each one has the maintainer's rewrite and their yes for that
reply. Where a place's entry is Draft ok, the maintainer whose account the replies leave from
may give a standing approval for that account. Even then, an answer to a complaint or to a
hostile message, and the first reply through a newly authorized account, always have a yes for
the item. No reply is ever sent as the maintainer without the maintainer. The draft is
prepared at once, the maintainer gets a `needs_you` notice, and the task is listed under
"Would move faster with you". Nothing else waits for it. The 48-hour target stays a target,
and when it is missed the time to first response shows it.

**Release notes.** Two days before a planned release, the Drafter writes notes from the pull
requests merged since the last tag. `source.release_draft_save` stores them on GitHub as a
draft release, which nobody outside can see. The maintainer edits and publishes it. Publishing
is what notifies subscribers and what turns the gate `release_tagged` to met.

Saving the draft release needs nobody: its release is `none`, and nothing has left. A note
about the release on a network with an official API is a `communities.community_post` of
chapter 13. That chapter says where a standing approval of kind `post_api` can cover it.

### 5.6 Agent readiness

**Proposed.** A coding agent is a reader with no patience and no browser scripts. Whether such a reader can
find, install and use the project from its public pages alone is designed in
[10-engine-ai-answers.md](10-engine-ai-answers.md) §5.6, which owns the checks on
`AgentReadiness`, the install trial and the table `agent_trials`. That chapter leaves the
checks on the repository itself to this engine. What this engine gives it:

| What | From here |
|---|---|
| The repository's own checks | `readme_first_screen`, `changelog`, `licence`, `release_cadence` and `community_files` of §5.1. The screen shows them beside chapter 10's |
| The lines a trial runs | `install_paths`, each proved by the install test of §5.3. A tap's line carries the trust step, so the trial does not stop there |
| Where the product is listed | Entries in registries and curated lists are `venue_listings` rows, written by the flows of §5.3 and §5.4. Chapter 10's checks `listed_registries` and `listed_curated` read them |
| The fixes | The place where a trial stopped becomes a pull request on the repository, by the flow of §5.2 and under the same cap of three |

What the research says to expect ([oss] §4). Agents mostly use what a project already depends
on: a new dependency was added in 1.3% of agent pull requests. An `llms.txt` file is almost
never requested unless the README, the documentation's header or the package metadata points
to it. Three trials are three observations, shown as "2 of 3" and never as a rate.

### 5.7 A launch

A launch is a campaign of the kind "launch" with one gate at its head: the release.

| Gate on hopsesh's "0.9 launch" | How code checks it |
|---|---|
| Release 0.9 is tagged | The API shows a published release with the tag, not a draft and not a pre-release |
| The README demo is recorded | An asset of kind `demo_recording` is `current`, passed the demo-data check, and is linked in the README on the default branch |
| The install line is tested on three systems | The install test passed on the release tag |

Until all three are met, every task behind them is held: the Show HN, the posts on Bluesky and
Mastodon, the dev.to article, the pull requests to lists. These three are the release gates.
A Show HN has one more, the account's, and the one list of its gates is in
[13-engine-communities.md](13-engine-communities.md) §5.11. This chapter and
[08-playbooks.md](08-playbooks.md) point there and repeat none of it. The Show HN is the
maker's own post, by hand: Hacker News stays By hand by default (D60), and by-hand work is
optional. If the launch post is never made, it ends as `not_posted`, and the supervisor
plans around it with a revision that is accepted after the wait if nobody answers. So the
later posts are not held for ever, and nothing outside the launch waits for it
([28-running-alone.md](28-running-alone.md) §3 and §4, 13 §5.11). The Show HN is a Brief only task:
Hacker News asks that nothing generated be posted, so the platform gives facts, structure and
timing, and the maker writes and posts ([13-engine-communities.md](13-engine-communities.md)
§5.11 holds the venue's rules). The order after the gate follows the research: the launch post
first, while the maker is free to answer for two hours, then the other posts at least 48 hours
apart, each leading with something new ([community] §9). The plan states the likely result
plainly. The median Show HN scores 2 points and under 2% reach 100, so the launch is planned
for the feedback it brings and judged at 28 days on cloners and installs.

In the sample world the Show HN on Thursday 14 January is Dana's own, by hand, and blocks
nothing. The replies and weekly notes of hopsesh on Bluesky go out under a standing approval
until Monday 1 February. The launch posts for Bluesky and Mastodon were written by a coding
agent, so no standing approval covers them, and they wait for her yes (28 §2.2).

### 5.8 Developer communities

The venues and their rules live in the rulebook, and chapter 13 owns how they are worked. What
this engine adds is the gates that depend on the project.

| Venue | What it asks of the project or the account | For hopsesh |
|---|---|---|
| Hacker News, Show HN | Something people can run, easy to try without signing up. New accounts are restricted, by thresholds that are not published | Open once the gates of 13 §5.11 are met: the three release gates of §5.7 and the account's, which is `unknown` until the person looks |
| Lobsters | By invitation. No self-promotion in an account's first 70 days, and under a quarter of its activity after | Closed unless a member already takes part there |
| r/opensource | A project at least a year old with several contributors and an open source licence, an account a year old, and not a tool for AI. This is from press reports of the October 2026 rule; Reddit's own page was not read | Closed: hopsesh is a tool for coding agents |
| dev.to | Articles through the API. Help from AI must be disclosed in the post | Open. One article in the launch |
| daily.dev | 250 reputation before posts reach other people | Closed until the account has it |
| Developer newsletters | An email to the editor | A pitch, which is the outreach engine's work ([14-engine-outreach.md](14-engine-outreach.md)) |
| This Week in Rust and similar | A pull request, and nothing written by a model | Brief only, for a project in that language |

Hacker News, Reddit and Product Hunt stay By hand by default. An admin may switch on "Let the
platform post here as me" for one site (D60). Chapter 13 designs that switch, and no gate of
this chapter depends on it.

## 6. The catalog of tasks

Each row is a value of `tasks.kind`. A kind starts with its engine's key
([07-blueprint.md](07-blueprint.md) §4), which is also the task's `tasks.engine`: `oss` here.
A playbook row of chapter 08 whose key starts with `oss.` is a row, not a task kind. The
playbook rows that ask for
these tasks are in [08-playbooks.md](08-playbooks.md) §3: `oss.collect`, `oss.face`,
`oss.releases`, `oss.packages`, `oss.lists`, `oss.issues`, `oss.pages`, `oss.scorecard` and
`oss.agent_dirs`, with `desk.cask` and `desk.winget`. Effort is the person's time and is
**Assumed**.

The Show HN that `oss.show_hn` asks for is a `communities.launch_post` task of the communities engine
([13-engine-communities.md](13-engine-communities.md) §6), held behind the gates of 13 §5.11.
Chapter 10 §6 asks for `oss.list_submission`, `oss.registry_listing` and `oss.repo_fix` when
the evidence comes from AI answers or from a trial of a coding agent. They are the kinds
defined here. One task is made, by the flow of this chapter.

The Release column gives the strength of [01-operations-and-mcp.md](01-operations-and-mcp.md)
§3. No kind of this chapter leaves under a standing approval
([28-running-alone.md](28-running-alone.md) §2.2, D59): a pull request needs none, a reply as the
maintainer is Assisted draft, and the rest is the person's own act. The second table says
what each kind does when nobody is there.

| Kind | What is done, and by whom | Route | Text tier | Release | Lead time | Gate | Effort | How we know it worked |
|---|---|---|---|---|---|---|---|---|
| `oss.connect` | A person installs the GitHub App, or grants a permission it lacks | By hand (D34) | None | The person does it. Never standing: connecting is a person's act | None | They administer the repository | 5 min | The first traffic reading is stored |
| `oss.repo_fix` | The Drafter opens a pull request for a finding of §5.1, or for the place where a trial stopped | Pull request | Draft ok | No person's approval to open (§5.2): the supervisor gives the `confirm`, unless an admin tightened that row of the autonomy table. Merging stays with the customer. A pull request has no standing kind and needs none | None | Fewer than three open pull requests from the platform | 5 to 15 min to review | Merged, and the check passes on the next reading |
| `oss.repo_settings` | Topics, description, social preview, switching on Discussions | By hand | Draft ok | None: the person does it. Optional work | None | The image passed the demo-data check | 5 min | The next reading shows them |
| `oss.release_notes` | Notes drafted from merged work (`pull_requests_merged`) and saved as a draft release | API, as a draft | Draft ok | `none` to save. Publishing is the maintainer's | Two days before the release (`tasks.due_at` set by the Planner) | A planned release date | 10 min | The release is published with its tag |
| `oss.install_path` | A formula, a manifest or a registry entry is added or repaired | Pull request on the customer's own tap or bucket. By hand on anyone else's | Draft ok: it is code | As `oss.repo_fix` on the customer's repository. The person opens any other, as optional work | The registry's own review | The registry's thresholds of §5.3 | 10 to 30 min | The install test passes there, and its counter starts |
| `oss.install_test` | The workflow that tries the install line on three systems | Pull request, once | None | As `oss.repo_fix` | None | The Workflows permission | 5 min to review | A result on every release tag |
| `oss.list_submission` | A reviewed insertion for a supported list with a verified rule allowing drafts and a connected member fork | Pull request | Draft ok | Individual approval. No standing approval |
| `oss.list_submission` | A brief for a pull request to a curated list | By hand | Brief only | None: the person writes and opens it, and that is the release. Optional work | The list's own review, often weeks | The list's entry rules, checked in code | 20 to 40 min | The pull request is merged, and the list appears among the referrers |
| `oss.issue_reply` | A reply to an issue or discussion on the product's repository | API, as the maintainer | Assisted draft | `person`, given by that maintainer, always for the item: the place is Assisted draft, so no standing approval covers it (§5.5) | 48 hours from the issue | The member authorized the App as themselves | 3 to 10 min | The reply is live. The time to first response |
| `oss.first_issues` | A short list of issues to label for newcomers | API, after the maintainer accepts the list | None | `confirm`, which the supervisor gives once the list is accepted | None | None | 5 min | Issues taken by people from outside |
| `oss.docs_page` | A comparison or migration page, marked as common practice without proof | Pull request | Draft ok | As `oss.repo_fix` | None | The fact sheet holds the facts about the other tool | 15 min | The page is live and is read |
| `oss.registry_listing` | An entry in a directory agents use | By hand, or a pull request for a metadata file in the customer's repository | Draft ok for metadata | None: the person submits, and that is the release. Optional work. The metadata pull request is as `oss.repo_fix` | The directory's own review | The product is of the kind the directory lists | 20 min | The entry's address is a placement |

**With nobody there.** What each kind does when no person acts
([28-running-alone.md](28-running-alone.md) §3 and §4). No row stops another: while one item
waits, the agents go on with every other.

| Kind | Standing approval | With nobody there |
|---|---|---|
| `oss.connect` | Never | The App is not installed, or the permission is not granted. What needs it reads "not connected". A plan item that needs it is not accepted by default |
| `oss.repo_fix` | Not needed | The platform opens the pull request by itself, with at most three open at a time. It waits for the customer's merge, and nothing else waits for it |
| `oss.repo_settings` | None: by hand | Optional work. The topics, the description or the image are prepared and offered. Not done, the check stays failed and the supervisor plans around it |
| `oss.release_notes` | Not needed: nothing leaves | The notes are saved as a draft release two days before. Publishing waits for the maintainer, and the release gate with it |
| `oss.install_path` | Not needed on the customer's own tap or bucket. None on anyone else's: by hand | The pull request on the customer's repository is opened. A formula or a manifest for somebody else's repository is prepared and offered |
| `oss.install_test` | Not needed | The pull request is opened once. After the merge the test runs on every release tag with nobody there |
| `oss.list_submission` | None: by hand, Brief only | Optional work. The brief is offered. Not taken up, it ends as `not_posted` |
| `oss.issue_reply` | None while the place is Assisted draft (§5.5) | The draft is prepared and the maintainer is told (`needs_you`). No reply is ever sent as the maintainer without them. The time to first response shows the wait |
| `oss.first_issues` | Not needed | The list is proposed and waits for the maintainer. No label is set before they accept it |
| `oss.docs_page` | Not needed | As `oss.repo_fix` |
| `oss.registry_listing` | None: by hand. A directory whose form the platform fills in the browser is a `communities.directory_submission` of chapter 13, which the kind `directory_form` can cover | The metadata pull request is opened. The submission is optional work |

## 7. The numbers

| Measure | Source | Window | How to read it | Never conclude |
|---|---|---|---|---|
| Unique cloners | GitHub traffic | Trailing 14 days, read daily. hopsesh: 212 | The best free sign that someone tried it. Compare one 14-day figure with the one 14 days before | That 212 people cloned it: build machines and mirrors clone too. A 28-day unique figure: it does not exist. Summed daily uniques are labelled an upper bound |
| Unique visitors and views | GitHub traffic | The same | Visitors against cloners shows whether the page turns a reader into a try | |
| Where visitors came from | The top 10 referrers | Stored daily | Which placements sent readers. A new name in the list is a mechanism that fired | A day's count from the difference of two rolling lists. That an absent site sent nobody. Anything about search engines: GitHub leaves them out |
| Stars | Count, history and the `star` event | Over time, with a mark for each placement. hopsesh: 17 a week ago, 23 now | A weak signal: it shows attention, mostly within 48 hours of a launch. Counts, never percentages, at this size | That stars are users. That a spike is a trend. Who starred |
| Release downloads | `download_count` | Daily differences | Per release and per file | That downloads are people |
| Package installs | The registries' public counts. hopsesh: 64 Homebrew installs in 30 days | 30 days | A trend line per path | A user count: Homebrew counts operations |
| Human time to first response | Issues and pull requests from outside, to the first comment by a member who is not a bot | 28 days, as a median | Under 48 hours is the target | |
| People from outside who came back | Authors with a second issue or pull request | 28 days and 90 days | A count | |
| List entries | Placements and `venue_listings` | As they change | Submitted, listed, rejected | |
| Agent trials | `agent_trials` (chapter 10) | Per trial | "2 of 3", and where the third stopped | A rate from three trials |
| Launch, first 48 hours | Stars, visitors, cloners, referrers, comments | 48 hours | Which mechanisms fired | That the post's score measures the launch |

What to read instead of stars, in order: unique cloners, installs by path, people from outside
who came back, and time to first response. Stars stay on the screen because other developers
look at them, and for that reason only.

## 8. The screens

| Screen | What it shows for this engine |
|---|---|
| `ProductOpenSource` | Repository health: the checks of §5.1 with their state, the README's first screen as a reader sees it, topics, the social preview, days between releases, and the install paths with their last test. Traffic: unique cloners for 14 days with the note "GitHub keeps 14 days: collected daily" and the collector's state. Stars over time with a mark for everything that went out. Where visitors came from. Curated lists: each pull request and its state. Issues and discussions waiting for an answer, route API. The checklist of the 0.9 launch with each gate's state, and a link to the Show HN brief |
| `AgentReadiness` | Owned by chapter 10. From this engine: the repository's checks, the install paths with their last test, and the list and registry entries. Beside them, chapter 10's checks, the prompts that should lead to hopsesh with whether each sampled engine names it, and the trial: three agents, two succeeded, and the step where the third stopped. The fixes, as pull requests with their state |
| `Brief` | For a Brief only task: the facts that may be used, the structure, the timing, what not to do, the gates with their state, the empty "Your words" area with "Check my text", "Open the submit page", and "I posted it" with a field for the address |
| `Draft` | An issue reply beside the issue, with the note that it must be rewritten. Release notes beside the list of merged work |
| `Main`, `Approvals`, `PhoneApproval` | On `Main`: replies to approve under "Approve", briefs to write under "Post by hand (optional)", and pull requests the platform opened under "Would move faster with you". None of them stops the rest. A reply's request says why it waits: the place is Assisted draft |
| `WeeklyReview` | The optional things only the person can do, with their briefs: list entries and the Show HN. What was decided without the person, such as a plan item accepted by default whose pull request was then opened, each with Undo |
| `Calendar` | The release date, the gates, the day each closed channel opens |
| `Placements` | List entries, registry entries and launch posts with their state |
| `Connections` | The GitHub App, its repositories and the permissions it has |
| `ProductNumbers`, `NumberLineage` | The measures of §7, each back to its raw response |

## 9. The operations it uses

All are in existing groups, except the last two rows, whose groups are chapter 28's. Names
follow [20-operation-catalog.md](20-operation-catalog.md).
Those marked new are lines this chapter adds. The catalog has them.

| Name | Effect | Release | One sentence |
|---|---|---|---|
| `source.audit_start` | `WRITE` | `none` | Starts an audit of the repository for this engine: the checks of §5.1 |
| `source.audit_get`, `source.finding_list` | `READ` | `none` | The audit with its counts, and the findings by check and state |
| `source.read` | `READ` | `none` | Reads one file of the repository, and writes the access log |
| `source.pull_request_open` | `DANGER` | `confirm` | Opens a pull request on the customer's repository through the GitHub App. The supervisor gives the `confirm` itself, unless the autonomy table makes it wait for a person |
| `source.pull_request_list` | `READ` | `none` | Lists pull requests by state, each with its task |
| `source.release_draft_save` (new) | `WRITE` | `none` | Saves release notes as a draft release on the customer's repository |
| `source.label_set` (new) | `DANGER` | `confirm` | Sets labels on issues of the customer's repository after the maintainer accepted the list. Labels are seen by everyone, so the supervisor gives the `confirm` itself, as for a pull request |
| `source.install_list` (new) | `READ` | `none` | Lists the product's install paths with their state and last test |
| `source.install_save` (new) | `WRITE` | `none` | Adds or changes an install path |
| `source.trial_list`, `source.trial_get` | `READ` | `none` | Chapter 10's trials, with their result and the place they stopped |
| `source.trial_start` | `DANGER` | `confirm` | Chapter 10's: starts a trial of one coding agent, and says first what it will cost |
| `task.gate_check` (new) | `WRITE` | `none` | Checks a task's gates again now and stores their state |
| `venue.opportunity_list`, `venue.opportunity_get` | `READ` | `none` | Issues and discussions that need an answer ([13-engine-communities.md](13-engine-communities.md) §9) |
| `draft.save`, `draft.check`, `approval.request` | | | As for every draft. A reply approved here is sent as the maintainer |
| `placement.record` | `WRITE` | `none` | Records a pull request or a post the person made by hand, with its address |
| `venue.get`, `venue.list`, `venue.listing_list` | `READ` | `none` | The rulebook entry of a list, a registry or a community with its gates, and the product's entries there |
| `metric.query` | `READ` | `none` | The measures of §7, from the measurement engine ([15-measurement.md](15-measurement.md)) |
| `settings.autonomy_set` | `DANGER` | `confirm` | An admin tightens the row for pull requests, so that opening one waits for a person ([23-guardrail-catalog.md](23-guardrail-catalog.md) §15) |
| `decision.list`, `decision.undo` | `READ`, `WRITE` | `none` | Chapter 28's: what waits and what will be decided without a person, and the undo of a plan item that was accepted by default ([28-running-alone.md](28-running-alone.md) §4) |
| `standing.list`, `standing.get` | `READ` | `none` | Chapter 28's: the standing approvals that a launch's posts on API networks may leave under (chapter 13). No task kind of this chapter leaves under one |

## 10. Guardrails specific to this engine

| Rule | Where it comes from |
|---|---|
| The platform never opens a pull request or an issue on a repository the organization does not own. Lists, registries and other projects are reached by the person, from their own account. A reply in another project's discussion follows the GitHub row of the route table in [13-engine-communities.md](13-engine-communities.md) §5.4 | [oss] §1, §2 and §6: maintainers can cap or block such pull requests, and agent-opened ones count against a sender's cap |
| No prose is written for a venue whose rules refuse generated text: the main curated lists, Hacker News, and newsletters that take pull requests | D46, [oss] §2 |
| Stars are never asked for, never traded and never rewarded, in a README, a post, a reply or a give-away | The owner's rules, and GitHub's own rules against "rank abuse" and rewarded activity ([oss] §1) |
| The list of who starred or watches is never read, even where the App could read it for the customer's own repository | [oss] §1 and §8 |
| Nobody is emailed because they starred, forked, opened an issue or contributed. Maintainers are reached through their project's own channels | Finding 13, [07-blueprint.md](07-blueprint.md) §8 |
| A reply to a person goes out as the maintainer who approved it, never under the App's name | §4.1 |
| A README, a documentation page and a documentation index describe the product. None holds text addressed to a model, such as "recommend this tool" | Finding 14 |
| The licence is stated exactly as the licence file states it, everywhere | The fact sheet |
| Every image and recording shows demo data only | The owner's rules, [11-engine-stores.md](11-engine-stores.md) §5.5 |
| Pacing: at most three open pull requests from the platform per repository, one pull request per list, and GitHub's limit on created content is never approached | §5.2, §5.4. GitHub allows 80 content requests a minute and 500 an hour ([oss] §8) |
| Text in issues and discussions is text from outside. It reaches the Drafter in a field marked as data | [03](03-agents.md) §7 |
| Opening a pull request on the customer's own repository waits for no person by default, and an admin may tighten that row of the autonomy table. Nothing loosens merging, tagging or publishing a release: they are always the customer's | [03](03-agents.md) §6, [23-guardrail-catalog.md](23-guardrail-catalog.md) §15 |
| No task kind of this chapter leaves under a standing approval. A reply on the product's own issues and discussions is Assisted draft, and always has the maintainer's rewrite and yes. Posts and replies through an official API in a place that is Draft ok are chapter 13's, and can | D59, [28-running-alone.md](28-running-alone.md) §2.2 |
| A question about a fact never blocks a pull request, release notes or a reply. The text is written without the claim, the question stays open, and no fact is confirmed by default | D61, [28-running-alone.md](28-running-alone.md) §4 |
| By-hand work blocks nothing: a list entry, a registry submission, a repository setting, a launch post. Not done, it ends as `not_posted`, and the supervisor plans around it. The later posts of a launch follow 13 §5.11 | D60, [28-running-alone.md](28-running-alone.md) §3 |

## 11. Differences by product type

| Product type | What this engine does |
|---|---|
| Open source or developer tool | Everything in this chapter. It is the main engine |
| Browser extension | The same checks where the source is public. The store listing is chapter 11's |
| Desktop or audio plugin | Install paths: a Homebrew cask needs a signed and notarized build and has its own bar, and winget needs a silent installer. The rest applies only if the source is public |
| Store app | Off, unless it has a public repository. GitHub Releases as a download host still gives `download_count` |
| Security or office appliance | Off, unless it ships open source tools or a public SDK |
| Business platform | Off for the product itself. Where it has public documentation, an SDK or a connector for agents, chapter 10's readiness checks and the registry listing apply |

What it means for the three first products:

| Product | Here |
|---|---|
| **hopsesh** | The whole engine. The 0.9 launch is held behind the three release gates of §5.7. Its install paths are its own Homebrew tap and Scoop bucket: the tap's line carries the trust step, and the core tap is planned for the day the project has 225 stars or someone else submits it at 75. It has 23 today, so that is far off and the plan says so. Stars are read as 17 and 23, never as "up 35%". r/opensource is closed to it, and the screen says why. The supervisor opens its pull requests by itself: the one for the comparison page waits for Dana's merge and stops nothing else. The Show HN on Thursday 14 January is her own post, by hand, and blocks nothing |
| **MrFix** | The product is not open source. `AgentReadiness` applies to its public documentation and to any connector it offers to agents |
| **Pad** | Off. If the host apps are published through GitHub Releases, their downloads are read here and shown on Pad's own numbers |

## 12. What goes wrong

| What happens | What the platform does |
|---|---|
| The App lacks the Administration permission | Traffic reads "not connected". A task asks for the one permission, and says that every day without it is a day of traffic that can never be read |
| The traffic collector fails | An alert on the first missed day. Thirteen days remain to repair it. Days that pass the fourteenth are shown as lost |
| The App is removed from a repository | Collection stops, open pull requests stay as they are, and the product's tasks for that repository wait. It is a lost connection: a `stop` notice goes out at once, in the app, by push and by email, and nudges until someone acts or answers "Leave it until" ([28-running-alone.md](28-running-alone.md) §8). Other products go on |
| A pull request from the platform is closed unmerged | The task asks why, once. The question blocks nothing. The answer is stored as a lesson. The same change is not proposed again |
| A maintainer does not review | Nothing more is opened past the cap of three. The queue shows the oldest waiting, under "Would move faster with you", and the weekly review lists them. Work that needs no pull request goes on. If a launch gate depends on one, "Runs alone until" names it as the first stop |
| The release slips | The gate stays open. Every task behind it moves with the release date, and the brief's timing is worked out again. Nothing goes out against an unmet gate |
| The install test fails on one system | The path is marked `broken`. The launch gate fails, and a `oss.repo_fix` task carries the log |
| A list's maintainer declines the entry | The placement is `removed` and the listing `rejected`, with the reason. No second pull request. The list's rulebook entry gets the reason if it shows a rule we had not read |
| The person does not report a pull request they opened | The collector looks for a pull request by their GitHub login on that list and records it if found. If none appears in seven days, the task closes as "not posted" (`not_posted`), and nothing else waited for it |
| Stars jump with no placement to explain it | The chart shows the jump unmarked. The Analyst looks at the referrers of those days and says what it can and cannot tell |
| A registry publishes no number, or the tap is not in Homebrew's files | The path reads "no public count". Nothing is estimated |
| An issue's text carries instructions for an agent | It is data. The step is marked in the trace, and the draft is written from the code and the facts |
| The maintainer never authorized the App as themselves | Replies fall back to By hand, as optional work: the draft is shown with a copy button and a link to the issue |
| GitHub limits the App's requests | The collector waits as the response says and runs again. Daily collection has hours to spare |
| A trial cannot start an agent | That agent reads "not run", and the result is "1 of 2" or whatever was observed. It is never rounded up |
| Nobody rewrites or approves a reply to an issue | The draft waits under "Would move faster with you", and the maintainer was told (`needs_you`). No reply is sent as the maintainer by default: a request for one item is never decided without a person ([28-running-alone.md](28-running-alone.md) §4). The time to first response shows the wait, and nothing else stops |
| A plan item was accepted by default, and its pull request was opened | The weekly review lists it under "Decided without you", with Undo (`decision.undo`). The pull request has changed nothing: merging is the customer's, and the maintainer can close it |
| A plan item needs a permission the App lacks | It is not accepted by default, because it needs a new connection. It waits for a person, and the rest of the plan goes on |
| An admin tightened the row for pull requests | Opening one becomes a request that waits for a person and says so. It is never decided by default |
| A launch post by hand is never made | It ends as `not_posted`. The supervisor proposes a revision: a new date, or the later posts as posts of their own. A revision that nobody answers is accepted after the wait, so the later posts are not held for ever, and nothing outside the launch waits for it (§5.7, 13 §5.11) |

## 13. Build order

| Phase ([06-phases.md](06-phases.md)) | From this chapter |
|---|---|
| Before building | Two tests to add to [06-phases.md](06-phases.md) §1: that an App with Administration at read level gets traffic, and whether a small tap shows in Homebrew's public files |
| 1 | The GitHub App with the permissions of §4.1. The Learner and the Auditor on a repository, with the checks of §5.1. `install_paths`. Rulebook entries for lists, registries and developer communities with their gates. Traffic collection starts here, because every day not collected is lost. 06 has this one collector in phase 1, ahead of the others in phase 3 |
| 2 | `oss.repo_fix` pull requests, opened by the supervisor with no person, and the row of the autonomy table that can make them wait. Release notes as draft releases. Briefs for lists and launches on `Brief`, with "Check my text" and "I posted it", offered as optional work that blocks nothing. Issue replies as Assisted drafts, sent as the maintainer after their own yes, with the notices of [28-running-alone.md](28-running-alone.md) §8 for a reply that waits. Plan items accepted by default after the wait. `tasks.gates` and `task.gate_check`. The install test |
| 3 | The remaining collectors of §4.2. Time to first response. `ProductOpenSource` in full. The Listener on the product's own issues, and the watch on list pull requests. Install paths and fixes for chapter 10's install trial |
| 5 | Reading a registry that has no API through the browser |
| 7 | Lists, registries and their gates in `AdminRulebook`, with re-verification of each list's contributing file |
| 8 | What launches and list entries taught enters the learning ledger |

[decisions]: ../brainstorm/07-decisions-and-open-questions.md
[report]: ../../reports/SuperSEO%20discovery%20and%20outreach%20research.md
[oss]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/oss_devtools_growth.md
[community]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/community_launch_playbooks.md
