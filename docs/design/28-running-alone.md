# 28 — Running alone

How the platform works for days with no person, and how it reaches a person when it needs
one. Four things make it possible: a standing approval, which a person gives once for a scope;
decisions that are taken after a wait when nobody answers and they can be undone; sign-in codes
that the platform enters itself; and notices that reach the right person at the right
strength. One number ties them together: until when the platform can go on alone.

This chapter is the home of these rules. Where an earlier chapter says that a person releases
every item, this chapter and decisions 59 to 62 are what holds, and that chapter points here.

The four decisions are **Decided**. Everything else is **Proposed** unless a line says
otherwise. Numbers in brackets, such as (D59), point to the owner's decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.

The goal every chapter and every screen now serves: **the person is a captain, not a crew
member.** They set the course once a week. The platform works for days, stops itself when
something is wrong, and reaches the person when it needs them. A day with no person is a
normal day.

## 0. The decisions  (Decided, D59 to D62)

| # | Decision |
|---|---|
| D59 | A person may give a **standing approval**: a scope approved once. Inside it the platform releases posts, emails and listing changes by itself when every check passes. Outside it, or when a check flags, the item waits for a person. Amends D28 and D33 |
| D60 | Reddit, Hacker News, X replies and Product Hunt stay by hand by default. For each site an admin may switch on posting through the browser signed in as the user, under a standing approval with strict pacing. The screen shows what the account risks. Builds on D30 |
| D61 | When a decision waits and nobody answers, after a wait the person sets (24 hours by default) the platform takes its own recommended option if the decision can be undone, records it, and works around a missing fact. What cannot be undone, or costs money beyond the budget, keeps waiting |
| D62 | The platform may enter a sign-in code itself: an authenticator secret kept in the vault and typed by the browser broker, and a fixed rule with no model that reads a sign-in code from the connected mailbox. No agent sees a code. SMS codes, CAPTCHAs and device approvals still go to a person. Replaces the last sentence of D48 |

## 1. The principle, restated

Before: "nothing leaves in a person's name without a person's yes for that item". Now:

> Nothing leaves in a person's name unless a person approved it: **either that exact item,
> or a standing approval whose scope the item is inside.**

Everything else about the release rule stands. No agent can give an approval of either
kind. The checks run on every version. The sender still refuses anything whose fingerprint
is not part of an approval. A person, the kill switches and the breakpoints always win.

## 2. Standing approvals (D59)

### 2.1 What one is

A standing approval is a record a person gives once. It says: for this product, in this
place, from this account, this kind of text may go out by itself, inside these caps, until
this date.

| Field | Meaning |
|---|---|
| `product_id` | One product |
| `kind` | One of the closed list in §2.2 |
| `venue_id`, `account_id`, `route` | One place, one connected account, one route. For email: the mailbox, and the audience rule (how leads qualify), not a list of people |
| `scope` | What the text may be: its text kinds (a reply, a weekly note), the campaign it serves, and for a listing the fields that may change |
| `caps` | At most N a day and N a week. Never above the place's pacing in the rulebook, the mailbox's cap, or the sequence caps |
| `budget_cents` | What may be spent under it (models and paid sources) for its period |
| `starts_at`, `ends_at` | It always ends. 28 days by default, 90 at most. Renewing is a person's act |
| `hold_minutes` | Optional: each item waits this long, visible, before it leaves. 0 by default |
| `examples` | Three real drafts, made under the scope, that the person saw when giving it |
| `fingerprint` | A hash of the scope. A changed scope is a new standing approval |
| `state` | `proposed`, `active`, `paused`, `ended`, `declined` |
| `given_by`, `given_at` | The person, under their signed-in session |

Table: `standing_approvals` (organization wall). Every item that leaves under one still gets
its own row in `approvals`, with `kind = standing`, `standing_approval_id`, the item's own
fingerprint and no `decided_by`. So the sender's rule does not change: one approval row for
every item that leaves, and a hash that must match.

### 2.2 What a standing approval can cover (a closed list)

| `kind` | Covers |
|---|---|
| `post_api` | Posts through an official API in a place whose text tier is Draft ok |
| `reply_api` | Replies in threads through an official API, same tier |
| `review_reply` | Replies to store reviews, by star range |
| `email_first` | First emails and their follow-ups to new people who match an audience rule, inside the sequence caps |
| `email_answer` | Answers to replies, by the kind of reply (for example "not now", or a question the fact sheet answers; never "interested", a complaint or a hostile message). An out-of-office reply needs no answer |
| `listing_change` | Changes to named fields of a store listing or a directory listing |
| `directory_form` | Submitting an approved listing text to directories of a named kind |
| `browser_post` | Posts and replies through the browser signed in as the user, on a site where the admin switched that on (D60, §3) |

Never under a standing approval, always a yes for the item: billing changes, deleting data,
a store listing experiment's start, an answer to a complaint or a hostile message, the first
use of a newly connected account, anything a breakpoint catches, and **any text supplied by
a person's coding agent** (**Decided**, D63) (it was not written under the platform's own brief, and a
compromised agent must not be able to push text out).

### 2.3 When an item leaves by itself

All of these, checked in the pipeline's release step, by code:

1. A standing approval is `active` and the item is inside its scope: product, kind, place,
   account, route, text kind, dates.
2. All eight checks pass, and none was overridden.
3. **A second reader agrees.** A model from the other provider than the one that wrote the
   text reads it with a clean context (model task `reviewer.second`). It is not a ninth
   check: the count on screens stays "8 of 8". A standing release needs "8 of 8, and the
   second reader agreed". If the two disagree, the item waits for a person.
4. The caps and the budget have room. A full cap makes the item wait for tomorrow, not for
   a person.
5. No breakpoint matches, and no pause is on.
6. The text was written by a platform writing agent or by a member.

An item that fails 2, 3 or 6 becomes an ordinary approval request and says why. The
standing approval goes on for the next item.

A standing approval can be proposed and given for an account that was never used. The
starter standing approvals of onboarding are that (§7). The first item on a never-used
account is never inside a standing approval (§2.2), so that first item waits for a yes.
From the second item on, the standing approval applies.

When a standing approval becomes `active`, given or resumed, the release step checks again
each request that waits inside its scope because no standing approval was active for it
(`waits_because` of `no_standing` or `standing_paused`). One that passes all six is
released, and its request closes as `cancelled`. One that does not pass stays a request
([21-state-machines.md](21-state-machines.md) §8.1).

### 2.4 It stops itself (trips)

A standing approval pauses itself and tells a person when one of these happens. Only a
person resumes it. No agent can.

| Trip | Level |
|---|---|
| `removed` | A post it released was removed by the place or its moderators |
| `account_warning` | The account got a warning, a restriction, or a new challenge at sign-in |
| `complaint` | A reply the Sorter marks as a complaint or as hostile, to something it released |
| `mail_health` | The mailbox it sends from paused itself |
| `sent_back` | Three items in a row failed a check or were refused by the second reader |
| `fact_changed` | A fact its drafts rest on was withdrawn or changed |
| `rule_changed` | The rulebook entry of its place was tightened. It waits until a person has read the change |
| `budget` | Its budget is spent |

One more thing pauses it, and it is not a trip. When the person who gave it leaves the
organization, or may no longer approve by the approver rule (D45), the standing approval is
paused as if a person had paused it. Its `trip` stays empty, and the `stop` notice says why.
Whoever may approve today resumes it or ends it (21 §8.1). So the trips stay eight.

### 2.5 Who may do what

| Act | Operation | Effect, release | Who |
|---|---|---|---|
| List, read | `standing.list`, `standing.get` | READ | Viewer. Agents: yes |
| See what would leave under a scope in the next 14 days, with three example drafts | `standing.preview` | READ | Member. Agents: yes |
| Propose one | `standing.propose` | WRITE, `none` | Member. Agents: yes. The supervisor proposes one when a person has approved 5 items (or 2 sequences, `enoughSequences = 2`) of the same scope as written inside 28 days |
| Give it | `standing.give` | DANGER, `confirm`, agents **never** | Whoever may approve by the approver rule (D45) |
| Decline a proposal | `standing.decline` | WRITE, agents never | The same |
| Renew: same scope, new end date | `standing.renew` | DANGER, `confirm`, agents never | The same |
| Make it stricter: lower caps, earlier end, add a hold | `standing.tighten` | WRITE, `none` | Member. Agents: yes |
| Pause | `standing.pause` | WRITE, `none` | Member. Agents: yes |
| Resume | `standing.resume` | DANGER, `confirm`, agents never | Whoever may approve |
| End | `standing.end` | WRITE, `none` | Member. Agents: yes |
| What left under it | `standing.release_list` | READ | Viewer. Agents: yes |

Rule of thumb for the catalog: any caller may make a standing approval stricter or stop it.
Only a person may give, widen (which is a new one), renew or resume one.

States: `proposed` to `active` (given) or `declined`. `active` to `paused` (a trip, or a
person) and back (a person). `active` or `paused` to `ended` (its date, anyone ending it, or
a newer one for the same scope). Events: `standing.proposed`, `standing.declined`, `standing.given`,
`standing.released` (an item left under it), `standing.tightened`, `standing.renewed`, `standing.paused`, `standing.resumed`,
`standing.ending_soon` (3 days before the end), `standing.ended`.

A coding agent that asks for a release gets `released` with `released_under` when the item
is inside an active standing approval and the text is the platform's or a member's. It gets
`pending_approval` otherwise, as before.

### 2.6 The page where one is given (screen `StandingApprovalDetail`)

It shows, in this order: the scope in one plain sentence; what it would have done in the
last 28 days and what it will do in the next 14 (from `standing.preview`); three real
example drafts with their checks; the caps, the budget and the end date, each editable only
towards stricter; the eight trips; who is asking and why; the fingerprint. Then one magenta
button: "Give this standing approval, until <date>". Beside it: "Approve only this one" when
the page was reached from a single request, and "Decline".

## 3. By-hand sites (D60)

Reddit, Hacker News, X replies and Product Hunt stay By hand by default. The rulebook entry
of each such place gains one switch for the organization, for an admin:

**"Let the platform post here as me"** (`venue.autopost_set`, DANGER, `confirm`, Admin,
agents never; stored on `org_venue_overrides.autopost`).

Switched on, it does three things for that place and that account: the route becomes
Browser (signed in as the user); the platform's own draft may go out (the place is treated
as Draft ok for this organization); and a standing approval of kind `browser_post` becomes
possible. It does nothing by itself: without a standing approval each post still waits for
a yes. Its pacing is strict: half the rulebook's pace, and never more than one post a day
per account per place. The switch shows, before it is confirmed, what the place's own rule
says about automated or generated posts and what the account risks (a removed post, a
restricted or banned account), in plain words, as a product fact. Write nothing about law
or terms. This amends the earlier rule that an organization's override may change only the
route: this one switch also lets the platform's text go out.

When the switch is off, by-hand work is **optional work**: the platform prepares it, offers
it, and plans the unattended effort elsewhere (search, AI answers, stores, email,
directories, API networks). A by-hand task that nobody does never blocks anything. It ends
as `not_posted` and the supervisor plans around it.

## 4. Decisions that do not wait for ever (D61)

Each thing that waits for a person's decision has an `answer_by` time and a `default_action`.
The wait is an organization setting, `default_wait_hours` (24 by default, 0 to 168;
`settings.default_wait_set`, DANGER, `confirm`, Admin). When it passes with no answer:

| Waiting decision | Can it be undone? | What the platform does |
|---|---|---|
| A proposed plan item | Yes | Accepts it, if it is inside the budget and needs no new connection |
| A proposed campaign, or a proposed audience, inside the budget and needing no new connection or account | Yes, until its first item has left | Accepts it |
| A proposed revision of a campaign | Yes, except discarding a campaign | Accepts it. A discard keeps waiting |
| A lesson that does not rest on text from outside | Yes | Applies it |
| A lesson that rests on text from outside | No (it changes instructions from untrusted text) | Keeps waiting |
| A question about a fact | Never decided | The draft is written **without** the claim. The question stays open. No fact is ever confirmed by default |
| A later version of a prompt set, or the renewal of a set that ends, inside the sampling budget | Yes | Releases it for the next round, after the organization's wait. The first prompt set of a product always waits for a person. A version written by a person's coding agent is never released by default |
| A paid collection above the budget | Costs money | Keeps waiting |
| A by-hand task nobody did | | Ends as `not_posted`. The supervisor plans around it |
| A hand-off nobody took in 60 minutes | | The session closes, the task is tried again later, at most 3 times, then it waits |
| An approval request for one item | Never defaulted | Expires after 7 days, as before |
| A standing approval that ends | Never renewed by default | It ends. The person was told 3 days before |
| A mailbox that paused itself | Never resumed by default | Waits for its owner or an organization owner (§8.2) |

Each decision taken this way is marked: fields `answer_by`, `default_action`, `defaulted_at`
on the record, event `decision.defaulted`. Operations: `decision.list` (READ: what waits,
and what will be decided without a person, and when), `decision.undo` (WRITE, Member: undoes
one that was taken by default, for as long as it can still be undone). The weekly review
lists them under "Decided without you", each with Undo.

Nothing blocks the rest. When one item waits for a person, the agents go on with every
other item. The supervisor never idles a product because one answer is missing.

## 5. Sign-in codes (D62)

| Source of the code | What happens |
|---|---|
| An authenticator app | The account's authenticator secret may be stored in the vault (a vault entry of kind `totp_seed`, write-only). The browser broker computes the code and types it as key presses. No agent, and no screen, ever sees the secret or a code |
| An email to the connected mailbox | A fixed rule, with no model, reads the newest message from the site's known sender that arrived within 10 minutes after the site asked, takes the code, and hands it to the broker to type. The message is not stored, not shown to any agent and not used for anything else. The access log gets a row: "a sign-in code was read by rule from <sender>" |
| SMS, a CAPTCHA, a device approval, a passkey prompt | A hand-off to the person, as before |

Set per account, by an admin: `account.code_source_set` (DANGER, `confirm`, Admin, agents
never), values `none`, `authenticator`, `mailbox_rule`, or both. Event
`browser.code_entered`. The sentence "the Operator never reads a code" stays true: the
broker types, the Operator does not see. Sessions are also kept alive (a short visit before
a sign-in would lapse), so that sites ask less often.

## 6. How long it can run alone

The platform works out **until when it can go on with its planned outward work if no person
does anything.** It works this out for each stream, for each product and for the
organization.

- A **stream** is one kind of planned outward work of one product in one place: MrFix's
  email outreach, Pad's replies to Play reviews, hopsesh on Bluesky. A stream's date is the
  earliest of: the end of the standing approval it runs under; the day its planned items
  run out of approvals (items outside every standing approval, or the last email of an
  approved sequence); the day its budget runs out; the day a connection or sign-in it needs
  will lapse; a decision that will keep waiting and blocks it. A stream that has already
  stopped (a paused standing approval, a paused mailbox) has no date: it is listed as
  stopped, with who it waits for.
- A **product's** "Runs alone until" is the earliest date among its running streams: the
  first day on which some of its planned work stops for want of a person.
- The **organization** shows two things, always together. "**First stop**": the earliest
  date among all its products, with what stops and the one thing a person can do to move
  it. "**Runs alone until**": the latest of its products' dates, the day from which every
  product has something stopped. In the sample: MrFix Thu 14 Jan, Pad Mon 1 Feb, hopsesh
  Mon 1 Feb, so Codonic runs alone until Mon 1 Feb and its first stop is Thu 14 Jan.
- Operation `queue.runway_get` (READ, Viewer) returns the streams, each product's date and
  the organization's two dates.
- Metric `ops.runway_days` is kept for each product and for the organization. Event
  `runway.low` fires for a stream whose date is less than 2 days away, once, and its `stop`
  notice names that stream.
- On screens the words are plain: "**Runs alone until Mon 1 Feb**" and "**First stop: Thu
  14 Jan**". Never "runway" on a screen.

## 7. The week, not the day

- **The weekly review** (screen `WeeklyReview`, operations `weekly.get` READ and
  `weekly.close` WRITE). One sitting of about 15 minutes on the day the person chose. In
  order: what went out by itself (every item listed, three opened for a closer look); how
  it did; "Decided without you", each with Undo; standing approvals that end soon (Renew)
  and new ones proposed (Give, Decline); open questions; optional things only the person
  can do (by-hand posts, with their briefs); then "Runs alone until <date>" after the
  review.
- **Today** (screen `Main`) leads with how long it runs alone and what stops first, then
  what went out by itself, then what would move faster with the person. It no longer
  reads as a list of chores.
- **Onboarding** ends by asking how much the platform should do alone, and offers starter
  standing approvals for the places the plan uses, each with its three examples. Nothing is
  switched on without the person's yes. A starter may be for an account that was never
  used: its first item still waits for a yes (§2.3).

## 8. Reaching the person: notices and nudges

One notifier sends in-app notices, push and email from the event hub. It needs a mail
service for the platform's own email (Brevo), the phone app's own push service,
and web push in a desktop browser where the person allowed it.

### 8.1 Three urgencies

| Urgency | When | Channels and timing |
|---|---|---|
| `stop` | Work has stopped, or will within 2 days (48 hours): a standing approval tripped, a mailbox paused itself, a hand-off waits, a connection or sign-in was lost, all outbound work was paused, a stream's date is less than 2 days away (`runway.low`, §6) | In-app, push and email at once. Never held by quiet hours. A nudge after 1 hour and after 4 hours, then once a day, until someone acts |
| `needs_you` | A person's yes is asked: an approval request, a standing approval proposed or ending in 3 days, a question, a reply to answer | In-app at once. Push at once outside quiet hours. Email at once if it expires or defaults within 48 hours, otherwise in the digest. One nudge 24 hours before it expires or is decided without the person |
| `fyi` | Something went out by itself, something was decided without the person, a result came in | In-app, and the digest. Never a push |

A hand-off is a `stop` with nudge times of its own, 5 and 20 minutes, because its session
closes after 60 ([05-apps.md](05-apps.md) §6). The times of every event are rows of
`notification_rules` (§8.4).

### 8.2 Who is reached

The notice goes first to the person it belongs to: the owner of the account or mailbox, the
person who was asked, or otherwise whoever may approve by the approver rule. A mailbox that
paused itself is told to more than one person: its owner and the organization's owners are
told at once, since any of them may resume it. If a `stop` is not acted on in 4 hours it
also goes to the **backup person** of the organization (`settings.backup_person_set`, WRITE,
Admin). After 24 hours it goes to every owner. That holds for the mailbox as for any
`stop`. A notice stops nudging the moment anyone acts on it, and says who did.

**Leave it until.** A notice that nudges for ever would itself be babysitting. Whoever may
act on a `stop` or a `needs_you` notice can answer "Leave it until <date>"
(`notification.snooze`, WRITE, Member), for 28 days at most. The nudges stop until then,
the thing stays as it is, and every screen that shows it says who left it and until when.
On that date the nudges start again.

### 8.3 What a notice holds

- **Email.** Subject: what is needed and by when ("Approve by Thu: 38 first emails for
  MrFix"). Body: one sentence of what and why, the exact text that would leave (or the
  scope, for a standing approval), what happens if nobody answers and when, and one button
  that opens the platform's own page for it. **Nothing is approved inside an email or by a
  link alone**: the button opens the approval page under the person's sign-in. A `stop`
  email says what stopped, what still runs, and the one thing to do.
- **Push.** One line and the same deep link. From a phone notice an approval may be given
  after the phone's own unlock, showing the exact text first (as already designed).
- **In-app.** The bell, and the row on Today.
- **The digest.** One email on the person's schedule: what needs them, what went out by
  itself, what was decided without them, and "Runs alone until <date>". The weekly review's
  email is the digest of its day, with one button: "Start the review, about 15 minutes".

### 8.4 Records and operations

Platform defaults per event are rows of `notification_rules` (event, urgency, channels,
nudge times, who is reached). A person's own switches stay in `notification_prefs`, and may
turn a channel off for `needs_you` and `fyi` but not the last remaining channel of a `stop`.
Every notice sent is a row of `notification_deliveries` (channel, sent, opened, acted on,
by whom). New operations: `notification.rule_list` (READ), `notification.delivery_list`
(READ: what was sent to whom, when, and whether it was acted on), `notification.snooze`,
`settings.backup_person_set`. Events: `notice.sent`, `notice.nudged`, `notice.escalated`,
`notice.snoozed`, `notice.acted`, `notice.closed`. Job kinds: `notify.send`, `notify.nudge`, `notify.digest`, `notify.settle`, `notify.system_mail`. The full lists
of events, jobs, fields and tables that this chapter adds are in chapters
[21](21-state-machines.md) (§28) and [27](27-data-model-full.md).

## 9. What does not change

- Billing, deleting data, credentials, tokens, enrolling a runner, members and roles, and
  giving any approval stay out of every agent's reach (D34).
- "Pause all outbound work" stops standing releases too. Budgets, caps, pacing, the mailbox
  ramp and its self-pauses, the do-not-contact list, the eight checks, the text tiers and
  the rulebook all stand, and a standing approval never overrides one of them.
- A person can still approve item by item for anything. An organization that gives no
  standing approval works exactly as the design did before.
- Legal questions stay out of the design.
