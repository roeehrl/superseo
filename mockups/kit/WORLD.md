# The sample world

Every screen shows the same organization, people, products and numbers, so that the screens
agree with each other. All of it is sample data for a design review. Keep to it. Where you need
a number that is not here, make a modest one and keep it consistent inside your own screens.

Never invent a real person, a real customer, a testimonial or a rating. Competitor and community
names that are not listed here must be clearly generic ("a software review directory",
"a drawing forum").

## When

Today is **Tuesday 12 January 2027**, week 2. The current 28-day window is 15 December 2026 to
11 January 2027. Times are UTC unless the screen is about the person's own day.

## The organization

**Codonic**, 3 products. Internal use, no billing plan shown beyond "Internal".

| Person | Role | Initials |
|---|---|---|
| Dana Reyes | Owner, the signed-in person on every screen | DR |
| Omar Haddad | Admin | OH |
| Lin Wei | Member | LW |
| Sam Okafor | Viewer | SO |

Dana also has one agent login: **Dana's coding agent**, level Operate, renewed every 30 days.

## The products

| | MrFix | Pad | hopsesh |
|---|---|---|---|
| Type | Business platform | Store app | Open source |
| One line | Plan reviews for architecture and engineering studios | Turns an iPad or Android tablet into a pressure-sensitive pen tablet for a Mac or PC | Continue a coding-agent session on another machine or in another agent |
| Class for its colour | `mrfix` (orange) | `pad` (blue) | `hopsesh` (green) |
| Where it lives | Its own site | App Store and Google Play. Host apps are direct downloads. Free | GitHub. A Homebrew tap and a Scoop bucket. CLI, TUI and desktop app |
| Audiences | Small studios of 3 to 20 people, QA leads, engineering consultancies | Hobby and student artists with a tablet and no pen display | Developers who use coding agents on more than one machine |
| Main surfaces | Search, AI answers, communities, email outreach | Stores, search, AI answers, communities, creators | Open source, communities, AI answers, search |
| Supervisor | MrFix supervisor `Mf` | Pad supervisor `Pd` | hopsesh supervisor `hs` |

Sample numbers for the current window:

| Product | Numbers |
|---|---|
| MrFix | Named in 22% of AI answers, range 15 to 30 (56 prompts, 8 runs each, 4 engines). Search clicks 940, impressions 31,200. 126 leads in the CRM. Sequence "Nordic studios, first touch": 38 studios, 3 steps over 9 days for each, at most 12 new people a day, released 4 Jan. 9 replies, 3 demos booked. A second wave to 38 more studios waits for approval today (see Continuity). Other products named in answers (sample names): Sheetwise 43%, Draftline 29%, Clashboard 17% |
| Pad | Installs 612 (App Store 388, Google Play 224). Store page views 4,950. Page to install 12.4%. A Google Play listing experiment runs to Fri 15 Jan on 50% of visitors. Search clicks 610. Sample competitor names: Inkbridge, TabDraw |
| hopsesh | Stars 17 a week ago, 23 now. Unique cloners in 14 days: 212. Homebrew installs in 30 days: 64. Release 0.9 on Thu 14 Jan, then a Show HN the same day. Search clicks 290 |

Whole organization: named in 27% of AI answers (range 21 to 34, 392 answers), search clicks
1,840, store installs 612, 23 conversations started. Budget for model calls: $6.00 a day, $1.84
spent so far today.

Campaigns:

- MrFix: "Small studios: QA before submission" (search, AI answers, communities) and
  "Nordic studios, first touch" (email).
- Pad: "Artists without a pen display" (stores, communities, creators) and
  "Google Play listing experiment".
- hopsesh: "0.9 launch" (GitHub release, Show HN brief, Bluesky and Mastodon posts, a dev.to
  article, pull requests to curated lists).

## The agents

Three levels. One **Orchestrator** `Or` for the organization. One **supervisor** for each
product. Subagents that a supervisor starts for one job:

| Subagent | Short | Does |
|---|---|---|
| Learner | Le | Reads a product's links and code, proposes its profile, asks questions |
| Researcher | Re | Web research for a product, an audience or a market |
| Auditor | Au | Checks the product's own site, repository and store listing |
| Planner | Pl | Proposes plan items with reasons, gates and lead times |
| Listener | Li | Finds conversations where the product fits and scores them |
| Drafter | Dr | Writes a draft, or for a brief-only place the facts and structure for the person |
| Reviewer | Rv | Checks one outgoing text with a clean context |
| Outreach | Ou | Finds and qualifies leads, drafts emails |
| Sorter | So | Classifies a reply: interested, not now, unsubscribe, bounce, out of office |
| Analyst | An | Turns numbers into insights and proposed revisions |
| Operator | Op | Drives one browser session for one task |

Collectors are plain scheduled jobs, not agents.

## Words the product uses

Use these exact words. They are the product's vocabulary.

| Thing | Values |
|---|---|
| Route of a post | **API**, **Browser**, **By hand**. A change to the product's own site or repository goes as a **Pull request** |
| Text tier of a place | **Brief only** (the person writes it, we give facts, structure and timing), **Assisted draft** (we suggest, the person must rewrite), **Draft ok** |
| Checks on a draft, in order | Text tier, Fact sheet, Never say, Mechanical rules, Rulebook, Pacing, Near duplicate, Reviewer |
| Release of an operation | `none`, `confirm`, `person`. `person` means a person approves it in the app, and a coding agent gets `pending_approval` |
| Effect of an operation | `READ`, `WRITE`, `DANGER` |
| Level of an agent login | Read only, Operate, Administer (8 hours) |
| How much an agent shows in the page | off, result, checkpoints (the default), steps |
| How much of the platform's own material an organization sees | Outcomes, Summaries, Read, Full |
| Mode of the app | Simple, Power |
| Reply kinds | Interested, Not now, Unsubscribe, Bounce, Out of office |
| Measurement | 28-day windows. An AI answer figure is a share of answers with its range, never a rank. Every number carries its source and its date |

Default routes: X posts by API and replies by hand. Reddit, Hacker News, Product Hunt, Discord,
Slack, Stack Overflow, Lobsters: by hand. LinkedIn, Bluesky, Mastodon, YouTube, GitHub issues
and discussions, dev.to articles: API. Directories and forms with no sign-in: Browser. Email
goes through the Gmail API after a person releases the sequence once.

MCP tools a coding agent holds (prefix `superseo_`): `operations`, `read`, `write`, `act`,
`overview`, `queue`, `product_register`, `guide`, `draft_save`, `release_request`,
`placement_record`, `ask`, `trace`, `wait`, `watch`, `file`, `gui`, `gui_show`, `gui_state`,
`gui_mark`, `open_gui`. The admin app's server uses the prefix `superseoadmin_`. Operations are
named `group.verb`, such as `draft.save`, `approval.request`, `outreach.sequence_start`,
`placement.record`, `sample.run`.

AI engines that are sampled: ChatGPT, Perplexity, Gemini, Claude, and Google AI Overviews read
from search results.

Model providers in the admin app: Anthropic and Google Gemini. Do not show model version names.
Call models by tier: "most capable", "balanced", "fast". Which model does which task is tuned
over time, so show it as editable routes, not as fixed truth.

Addresses: `superseo.codonic.dev` for the app, `admin.superseo.codonic.dev` for the admin app.
One runner: "Mac mini, office".

## Rules the platform keeps, which the screens should show being kept

- Nothing goes out in a person's name without that person's approval of the exact text.
- Every claim in a draft is on the fact sheet. Nothing is invented.
- The maker says they are the maker in every community post.
- No text addressed to AI models. No bought links. No incentive for reviews. No identical
  cross-posts.
- A browser session never reads a sign-in code. It hands off to the person.

## Continuity: the one story every screen tells

These points settle places where screens could disagree. They win over anything above.

1. **The MrFix sequences, in this order.** All go from `dana@reach.codonic.dev`.
   - *"Danish studios, pilot"*: 16 studios, finished Thu 10 Dec 2026. This is the only thing
     ever called a pilot. Nothing in January is a pilot.
   - *Wave one*, **"Nordic studios, first touch"**: 38 architecture studios. Dana approved it
     once on Mon 4 Jan at 06:48 UTC, fingerprint `e6f1…8b3d`. It is **running**: 69 emails
     sent so far, 9 replies (5 interested, 2 not now, 1 out of office, 1 unsubscribe),
     3 demos booked, 1 bounce, 0 complaints. Its last emails leave by Thu 14 Jan.
   - *Wave two*, **"Nordic studios, second wave"**: 38 **more** studios (the Outreach agent
     found 61 and kept 38). The same three short emails. Asked for by the Outreach agent
     under the MrFix supervisor on Mon 11 Jan at 22:14 UTC. This is the email request that
     **waits for approval today**, fingerprint `4c1e 77b0 a3d5 02c9 … 61f8 9a02` (short
     `4c1e…9a02`), expires Mon 18 Jan. It would start Wed 13 Jan, at most 12 new people a
     day, window to 28 Jan. The mailbox's daily ceiling is shared: on 13 and 14 Jan wave one's
     last emails go first and wave two takes the room that is left.
   - *Later*, **"Engineering consultancies, first touch"**: 24 people from the 31 leads of
     that audience. Accepted on the plan, in draft, held until the reading of wave one on
     Mon 1 Feb. It is **not** waiting for approval and nobody has asked for its release.
     (Some screens call it "QA leads at consultancies": use the name here.)
   Where a January screen says "pilot" or "12 studios", it means wave one and its 38 studios.
2. **Caps.** A sequence has 3 steps over 9 days for each person, and starts at most 12 new
   people a day. The mailbox cap today is 14 emails a day, all steps together (a step of the ramp in point 20, not a ceiling).
3. **Who writes what.** The Outreach agent finds leads and writes emails and answers to
   replies. The Drafter writes posts, comments and briefs. The Sorter only classifies replies.
   The Listener reads threads and reports; the supervisor queues the task.
4. **The Play listing experiments, one element at a time.** Experiment A tests the
   first two screenshots, as one element (the new first one shows a pen drawing on the PC
   screen, where the current one shows the settings). It
   has run since Fri 1 Jan and ends Fri 15 Jan; so far 13.8% against 10.5% installed, and it
   is read on Friday, not before. What waits for approval today is experiment B: a new
   **short description only** ("Turn your tablet into a pressure-sensitive pen tablet for
   Mac or PC. Free."), starting Mon 18 Jan, 50% of visitors, 14 days. B changes no
   screenshot. A listing experiment is set up in Play Console, which has no API for it, so
   its route is **Browser** (signed in, so a person releases it). Never label it "Play API".
   Uploading listing text and images outside an experiment can go by the store's API.
5. **Signing in to SuperSEO**, the main app and the admin app, is with Google or a link sent
   by email. A fresh sign-in means signing in with Google again. Passkeys and codes appear
   only as things *other sites* ask of a browser session.
6. **AI answers are sampled in weekly rounds**: 2 runs of each prompt on each engine a week,
   so 8 runs in a 28-day window. For MrFix one round is 56 prompts on 4 engines, 448 answers,
   about $3.10. The prompt set is released once by a person, not at every round.
7. **The LinkedIn post** waiting today is the Drafter's version 2 (8 of 8 checks). Dana's own
   edit this morning made version 3, which stops at the Fact sheet check on one phrase until
   she removes it or confirms the fact. The request in Approvals is for version 2.
8. **Today's four approvals**: (1) wave two of the Nordic sequence, MrFix; (2) the LinkedIn
   post, MrFix; (3) Play listing experiment B, Pad; (4) the Bluesky and Mastodon posts for
   hopsesh 0.9, asked through Dana's coding agent.
9. **Times.** All clock times are UTC unless a line says otherwise. "Now" on desktop screens
   is between 09:20 and 10:50 on Tue 12 Jan 2027; onboarding screens are dated Mon 14 Dec 2026.
10. **hopsesh.** The newest tag is v0.8.2, of Thu 3 Dec 2026. Release 0.9 is planned for
    Thu 14 Jan. Show HN is the same day, 15:00 to 17:00 UTC, written and posted by Dana.
    23 stars today, 17 a week ago. 212 people cloned it in the last 14 days.
11. **Dana's own accounts.** Reddit: 6 years old. Hacker News: 6 years old, in good standing.
    The architecture community forum: 14 months. LinkedIn: her personal profile.
12. **Engines and names.** The engines sampled are ChatGPT, Perplexity, Gemini, Claude and
    Google AI Overviews; MrFix is sampled on 4 of them. Model providers are named only as
    providers (Anthropic, Google Gemini) and models only by tier. Coding agents may be named
    as products (Claude Code, Codex, OpenCode).
13. **Mailboxes.** Outreach leaves from two Gmail mailboxes on `reach.codonic.dev`.
    `dana@reach.codonic.dev` is sending: it carries wave one, would carry wave two, and Dana's
    own replies. Its ceiling today is 14 emails a day; it has 1 bounce in 28 days and no
    complaint since December. `omar@reach.codonic.dev` (connected Mon 14 Dec 2026) **paused
    itself on Fri 8 Jan at 10:12 UTC** after 2 bounces in one day; it carried the sequence
    "Trade press, first note", which is paused with it, and it waits for Omar or an owner.
    A mailbox has paused itself three times in all: Wed 2 Dec 2026 (one complaint in the
    Danish pilot, `dana@`), Thu 17 Dec 2026 (a sending check failed after a DNS change, both),
    and Fri 8 Jan 2027 (`omar@`). So the sequences today are: wave one running, wave two
    waiting for approval, "Trade press, first note" paused, "Engineering consultancies, first
    touch" in draft and held, the Danish pilot finished.
14. **The clock.** Screens may show different moments of the same morning. A screen that shows
    the browser hand-off for Play Console is at about 09:52; it has waited since 09:40.
15. **MrFix's fact sheet** has 13 facts, F01 to F13: 12 confirmed and one (F13, clash
    detection between structural and MEP sheets) waiting for Dana. Its never-say list has
    7 phrases. A first review of a 40-sheet set takes about 12 minutes (fact F05). hopsesh's
    fact sheet has 33 facts.
16. **Today's queue is nine things**: 3 to approve, 3 to post by hand, 3 to unblock an agent.
    Approvals holds four requests: the fourth (the Bluesky and Mastodon posts for hopsesh 0.9)
    is not due today, because it goes out on Thursday after the tag.
17. **Times and ids of this morning's events** (UTC, Tue 12 Jan unless a day is given).
    Play experiment B was asked for at 04:52 by the Pad supervisor. The LinkedIn post
    (version 2) was asked for at 05:10 by the Drafter under the MrFix supervisor. The Bluesky
    and Mastodon posts were asked for at 07:26 through Dana's coding agent. Wave two was
    asked for on Mon 11 Jan at 22:14; the run that prepared it is `7f3a`. An unsubscribe was
    applied at 07:02. Marit S. of Vindfang Arkitekter replied (interested) at 08:12. The MrFix
    supervisor asked "Is the price per seat public?" at 09:37 and Dana answered at 10:44.
    Play Console asked for a sign-in code at 09:40. Dana edited the LinkedIn post into
    version 3 at 09:42.
18. **Dana's Hacker News account** is from 2021 (6 years old in January 2027), 412 karma.
19. **More of this morning.** Dana's coding agent saved version 4 of the LinkedIn post at
    10:28 (the premise of `AgentShowing`); the open request is still for version 2. The
    support session of the platform admin was on Tue at 09:30, viewing as Lin Wei, the fifth
    in 28 days. Lin Wei's reply approval was at 10:15.
20. **The mailbox cap is a ramp, not a ceiling.** The cap goes 5, 8, 10, 12, 14, 16, 18, 20
    emails a day, one step up after each clean week in which the mailbox really sent mail.
    20 is the default ceiling. `dana@` is at the step of 14 a day today, with the next step
    (16) on Mon 18 Jan if this week stays clean. A mailbox that paused itself is resumed by
    its owner or an organization owner, never by an agent, one step lower than it was.
    `omar@` was at 8 a day when it paused, so it resumes at 5.
21. **An out-of-office reply holds that person's steps.** Wave one's last planned emails go
    on Thu 14 Jan; one person's step 2 is held until Tue 19 Jan by an out-of-office reply.
22. **What waits and what does not.** Only the four requests of point 8 wait for approval.
    Three drafted replies to Pad's store reviews are drafts nobody has asked approval for
    yet. The hopsesh supervisor opened three pull requests for hopsesh by itself on Mon 11
    Jan (#88, #89, #90): they are open, merging them stays with Dana, and none is an
    approval request.
23. **After 10:45.** In `Chats`, Dana confirmed a fourteenth MrFix fact at 10:45 (F14: "Pricing is
    on request") and an eighth never-say phrase is proposed and waits for her.
    Screens whose clock is earlier keep 13 facts and 7 phrases.
24. **MrFix's leads by stage** (the seven stages of design chapter 21): Found 7, Qualified
    57, In sequence 33, Replied 4, In conversation 5, Won 2, Closed 18. That is 126 leads.
    A booked demo is a dated fact on a lead, not a stage.
25. **Rounds of AI answers** start on Mondays at 14:00 UTC and drain in about three hours.
    The newest round ran Mon 11 Jan; the next is Mon 18 Jan. Readings of AI answers are "to
    11 Jan".
26. **The do-not-contact list** is called that on every screen. It holds 23 addresses.
    `dana@`'s one hard bounce in the last 28 days was on Thu 7 Jan at 09:13. Pause levels: a
    mailbox pauses itself at 2 hard bounces in a day, 3 in 7 days, or 2 complaints in 30
    days; one complaint pauses the sequence it came from.
27. **Signed-in browser sessions run in two places.** Codonic has two signed-in accounts,
    `play@codonic.dev` (Play Console) and `dana@codonic.dev` (Search Console). Each is signed
    in at two places, with its own profile in each: on the runner "Mac mini, office" and in
    the cloud. Dana did the cloud sign-ins on Mon 4 Jan 2027. A profile is never moved. Both
    accounts are set to "Runner first, cloud when it is off". The runner is online today, so
    today's Play Console session (waiting for a sign-in code since 09:40) runs on the Mac
    mini. The cloud last took over on Sat 9 Jan, 02:10 to 07:45 UTC, when the Mac mini was
    off for an update: 3 sessions. That is the runner's only time offline in the last 7 days
    (96.7% online); no screen says it slept on Saturday night or that work waited. The cloud
    profiles were challenged once in the last 28 days (`play@`; its runner profile twice,
    `dana@` never). The internal server runs at most 2 cloud sessions at once. The platform
    switch "Signed-in sessions in the cloud" is on for Codonic.
28. **The platform runs alone for days** (design chapter 28). A person may give a standing
    approval for a scope; inside it, what passes every check and the second reader goes out
    by itself. A decision nobody answers in 24 hours is taken if it can be undone. Three
    urgencies of notice reach the person: stop, needs you, for your information. Screens
    say "Runs alone until <date>" and "First stop". Where an earlier point says that only a
    person's yes lets something leave, read it with this point: the yes is for the item or
    for a standing approval the item is inside. Point 16's three "to unblock an agent" are
    now three that "would move faster with you": none of the nine stops the rest. Point
    22's three drafted replies to Pad's store reviews are the low-star ones.

    - **Standing approvals at Codonic today: 3 active, 1 paused, 1 proposed.** Each is for one
      place and one account.
      1. *hopsesh on Bluesky: replies and weekly notes.* `@hopsesh.codonic.dev`, API, at most 4
         a week. Given by Dana on Mon 4 Jan, ends Mon 1 Feb. 4 went out. Active.
      2. *hopsesh on Mastodon: replies and weekly notes.* `@hopsesh@mastodon.example`, API, at
         most 4 a week (a young account, already paced at half). Given by Dana on Mon 4 Jan, ends Mon 1
         Feb. 3 went out. **It paused itself on Sat 9 Jan at 16:40 UTC** (`removed`): the
         instance's moderators removed that day's weekly note as advertising. On Mon 11 Jan at
         08:21, in the weekly review, Dana chose "Leave it until Thu 14 Jan". It is still
         paused, and nothing nudges until Thursday.
      3. *Pad on Google Play: replies to reviews of 4 and 5 stars.* API, at most 5 a day. Given
         by Dana on Mon 4 Jan, ends Mon 1 Feb. 11 went out. Active. The three drafted replies to
         low-star reviews are outside it, which is why they are still drafts.
      4. *Pad on X: posts from `@codonic`.* API, at most 3 a week. Given by Omar on Thu 7 Jan,
         ends Thu 4 Feb. 2 went out. Active, but since Sat 9 Jan the pacing check holds its
         promotional posts (promotion is 46% of the account's last posts, the cap is 40%). Plain
         posts still go under it, which is how the account comes back under its cap. A standing
         approval never overrides a check.
      5. **Proposed:** *MrFix, first emails to new Nordic studios.* By the MrFix supervisor on
         Mon 11 Jan 22:14, with the request for wave two. Studios of 3 to 20 people in Norway,
         Sweden, Denmark and Finland found by the same rule as waves one and two; at most 12 new
         people a day; 3 steps over 9 days; from `dana@reach.codonic.dev`; until Mon 8 Feb;
         budget $12. Dana can approve only wave two, or give the standing approval.
    - **By-hand places.** Reddit, Hacker News, X replies and Product Hunt are all still by hand
      at Codonic: "Posts as you" is off for each. By-hand work is optional and blocks nothing.
    - **Why today's four requests still wait**, each for its own reason, shown on its card:
      wave two has no standing approval yet (one is proposed); the LinkedIn post is on Dana's
      personal profile, where she keeps a yes for each post; a listing experiment's start is
      never under a standing approval; the Bluesky and Mastodon launch posts were written by a
      coding agent, so no standing approval covers them.
    - **Runs alone.** Codonic as a whole: until Mon 1 Feb, when three standing approvals end.
      The first stop is sooner and smaller: MrFix's email outreach stops on Thu 14 Jan, when
      wave one's last emails go, unless wave two is approved or the proposed standing approval
      is given. Pad: until Mon 1 Feb. hopsesh: until Mon 1 Feb on Bluesky; the Show HN on Thu
      14 Jan is Dana's own, by hand, and blocks nothing.
    - **Went out by itself since Mon 4 Jan: 20** (4 Bluesky, 3 Mastodon, 11 review replies, 2 X
      posts). Up to Sun 10 Jan: 16. Yesterday, Mon 11 Jan: 4 (3 review replies, 1 Bluesky
      reply). 5 items were held for a person in that time: 3 by a check, 2 by the second
      reader. So the second reader read 22 texts.
    - **Decided without you, last 7 days: 4.** Two plan items for Pad accepted on Sat 9 Jan; a
      revision of the hopsesh launch campaign accepted on Sun 10 Jan; one lesson applied on Sun
      10 Jan. Each can still be undone; Dana undid none in Monday's review.
      `default_wait_hours` is 24.
    - **Today's nine things** stay nine, and none of them stops the rest: 3 approvals
      recommended today (a fourth request is for Thursday), 3 by hand (optional), and 3 that
      would move faster with Dana: the Play Console hand-off, the price question, and the pull
      request for the comparison page, which the supervisor opened by itself and whose merge
      stays with her. The headline is no longer the count.
    - **The Play Console hand-off** at 09:40 stays: Google sent the code by **SMS** to Dana's
      phone, which only she can read. `dana@codonic.dev` has its authenticator secret in the
      vault since Mon 4 Jan: 6 codes were entered without anyone in 28 days. One code was read
      from the mailbox by rule (a directory's sign-in, Fri 8 Jan).
    - **The price question** (asked 09:37): two MrFix drafts went on without a price. Answering
      lets later drafts say it.
    - **The weekly review** is on Mondays. Dana opened the last one on Mon 11 Jan at 08:16 and
      closed it at 08:30: 14 minutes. It covered the week of 4 to 10 Jan. The next is Mon 18
      Jan. Omar Haddad is the backup person.
    - **Notices in the last 7 days:** 5 `stop`, 11 `needs_you`, 31 `fyi` in digests. The stops:
      (a) `omar@`'s mailbox paused itself on Fri 8 Jan 10:12; Omar and Dana were told at once;
      Omar opened it at 10:31 and chose "Keep it paused", so nothing nudged after that. (b) The
      Mastodon standing approval paused itself on Sat 9 Jan 16:40; email and push to Dana at
      once, a nudge at 17:40, a nudge at 20:40 that also went to Omar as backup, one more on
      Sun 16:40, then Dana's "Leave it until Thu 14 Jan" on Mon 08:21. (c) Three hand-offs,
      which nudge after 5 and 20 minutes: a CAPTCHA at a directory on Mon 11 Jan 16:20, which
      nobody took, so the session closed after 60 minutes and the task went back to the
      queue; a bot check today at 08:02, which a person solved; and today's Play Console
      code at 09:40, pushed and mailed to Dana at once and nudged at 09:45.
