# 14 — Engine: email outreach and the CRM

How the platform finds people worth writing to, sends them mail from the organization's own
mailbox once a person has approved it, and handles what comes back. The approval is for that
exact sequence, or it is a standing approval the email is inside (D59). This chapter extends
[04-connections-and-browser.md](04-connections-and-browser.md) §6 and the CRM tables in
[02-data-model.md](02-data-model.md) §4.

Everything is **Proposed** unless a line says **Decided**. Numbers in brackets, such as (D33),
point to the owner's decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.

**Running alone** (**Decided**, D59, D61 and D62; the home of the rules is
[28-running-alone.md](28-running-alone.md)). Three things follow on this surface. First
emails to new people who match an audience rule, with their follow-ups, may leave under a
standing approval of kind `email_first` (§6.7). Answers to named kinds of reply may leave
under one of kind `email_answer` (§8.5). And a sign-in code that a site mails to the
connected mailbox may be read by a fixed rule with no model (§4.5). Everything that protects
a mailbox and a recipient stays as it was: the caps, the ramp, the self-pauses, the
do-not-contact list. A standing approval never overrides one of them.

The evidence is in three research notes, called by short names below.

| Short name | File |
|---|---|
| The email note | [email_outreach.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/email_outreach.md) |
| The business note | [b2b_security_gtm.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/b2b_security_gtm.md) |
| The launch note | [community_launch_playbooks.md](../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/community_launch_playbooks.md) |

Law is left out (D29). This chapter designs what the product does. A mailbox provider's
published limits and a site's published rules are product facts, and they are used as such.

## 1. What this engine is for

Most discovery work makes a product easier to find. Email is for the few people who will not
come looking and whose answer matters: a buyer at a studio that fits, a reviewer who covers
this kind of app, the editor of a newsletter the audience reads. It is the one surface where
the platform itself sends in a person's name (D15), so it is where the release rule is felt
most (D33), and where a standing approval saves a person the most reading (D59).

The engine also keeps the CRM (D9): every lead, every person, every thread and every change
of stage, whichever surface the lead came from.

| Stage of the loop ([03-agents.md](03-agents.md) §3) | What this engine adds |
|---|---|
| Plan | A plan item "write to this audience", with its gates: a mailbox that passes its checks, facts to write from, a list small enough to read |
| Campaigns | An email campaign for one audience (D7), holding one or more sequences |
| Daily queue | A list to review, a sequence to release, answers to approve. Under a standing approval none of the three: the next wave of first emails goes by itself, and so do the answers its scope names (§6.7, §8.5) |
| Follow through | Sending within the caps, stopping on a reply, sorting what comes back |
| Measure | Replies by kind, conversations and outcomes, as counts |
| Revise | A changed audience, a changed first message, or stopping |

## 2. What moves this surface

Mailbox providers document little. The rest is vendor data that agrees in direction and not
in size. The last column is what the product does about each finding.

| Mechanism | Finding | Source | In the product |
|---|---|---|---|
| Reputation is the limit, not quota | Documented limits are 500 messages a day for consumer Gmail and 2,000 for paid Workspace. Three vendor datasets put the working ceiling at 20 to 50 a day per mailbox, starting at 5 to 10 | Email note §2, §4 | A ramp and a daily cap per mailbox (§4.3) |
| Complaints | Every sender must stay under a 0.3% user-reported spam rate, and Google asks for under 0.1%. At 30 messages a day one complaint is 3.3% | Email note §3 | Complaints are counted, and one is enough to stop a sequence (§4.4) |
| Authentication | SPF or DKIM is required of all senders. Bulk status is counted per registered domain, for good | Email note §3 | Sending checks gate the first send. Outreach uses a domain apart from newsletters (§4.2) |
| Warm-up pools | Google made vendors shut them down | Email note §4 | None. Warm-up means a slow ramp of real mail (D46) |
| Small lists | Lists of 21 to 50 people replied at 6.2%, lists over 500 at 2.4% | Email note §5 | At most 50 people in a sequence. Under a standing approval new people come in waves of that size (§6.7) |
| The first message | 58% of replies come from the first message. About 6% come after the third | Email note §5, business note §8 | Three messages at most, fewer for most kinds of lead (§6.2) |
| Short | Best results under 80 words for buyers. 69% of journalists want under 200 | Email note §5 | A word limit per kind of lead, checked as a mechanical rule |
| One true observation | 67% of decision makers say a detail from public information makes a reply more likely. Two custom details: 5.6% against 3.6% | Email note §5 | Each first message carries one line that rests on a recorded public fact (§5) |
| Few people per company | One or two people per company: 5.1%. Three or more: 3.5% | Email note §4 | At most two people per lead |
| A person's hand | Edited messages: 5.2% against 4.4%. 69% of decision makers dislike mail that reads as written by AI. 53% of journalists oppose AI-written pitches | Email note §6 | The person approves the exact text, or a scope with three real examples of it (§6.7). For editors and creators the rewrite is required, so their mail never leaves by itself |
| No tracking | Sequences with no open or link tracking: 7.4% against 4.4% | Email note §4 | No pixel, no rewritten links. Opens are not measured at all |
| Bounces | Consumer Gmail blocks sending for a day when many messages bounce. One vendor's danger line is 2% | Email note §2, §4 | Addresses are checked first, and bounces pause the mailbox (§4.4) |
| Who replies | Founders, owners and companies under 50 people reply most | Business note §8 | The Planner prefers such audiences for a first sequence |
| Maintainers | GitHub's published rules bar using information from the service to send unsolicited email, and its staff act on it | Email note §5 | Maintainers are never put in a sequence (§5.3) |
| Creators | Small, active channels answered a researched pitch at about 25%, large ones at 0.5% (indie games, a proxy) | Launch note §6 | Creator lists favour small, active channels (§11) |

All the reply figures are vendor-published and are not comparable with each other: the same
year gives 0.45% from one source and 3.43% from another. The product never shows them as a
target (§12).

## 3. The records

### 3.1 Tables

A **lead** is one target of outreach: an organization with one or more people in it, or one
person who acts alone, such as a creator. "The lead's organization" below never means the
customer organization that uses SuperSEO.

| Table | New? | Holds |
|---|---|---|
| `leads` | Existing | One row per lead: `product_id`, `campaign_id`, `kind`, `name`, `domain`, `country`, `stage`, `stage_changed_at`, `fit_score`, `fit_summary`, `owner_member_id`, `next_step`, `next_step_due`, `snoozed_until`, `closed_reason`, `reference_permission` |
| `lead_people` | New | The people of a lead: `name`, `role`, `email`, `email_source_url`, `email_read_at`, `email_check` (unchecked, ok, risky, bad), `timezone`, `is_primary` |
| `lead_facts` | New | The evidence. One public fact per row: `claim`, `source_url`, `read_at`, a short quote kept as data, a capture in R2, and what it is used for: a trait, a disqualifier, a signal, or the observation in a message |
| `lead_events` | Existing | The history: found, qualified, list reviewed (the review task `outreach.list_review` was closed, with who closed it), message sent, reply received with its kind, stage changed, outcome recorded, note, added to do-not-contact |
| `audiences` | Existing, new fields | For outreach an audience also holds `traits`, `roles`, `disqualifiers` and `signals`, written so that each can be checked against a public fact. The traits, roles and disqualifiers together are the audience rule that an `email_first` standing approval names (§5.4) |
| `mailboxes` | New | One per connected mailbox: the `connections` row it uses, `owner_member_id` (the member who connected it, whose mailbox it is), `address`, `domain`, `sender_name`, `state`, `state_reason`, `ramp_started_at`, `ramp_step`, `cap_today`, `cap_ceiling`, `sending_hours`, `opt_out_host`, `header_unsubscribe`, the result of each sending check with its time |
| `mail_health` | Existing | Per mailbox and day: planned, sent, hard bounces, soft bounces, policy blocks, complaints, unsubscribes, replies from people, automatic replies |
| `sequences` | Existing | `name`, `product_id`, `campaign_id`, `mailbox_id`, `lead_kind`, `state`, `cap_per_day`, `not_before`, `not_after`, `stop_rules`, `approval_id`, `payload_hash`. `approval_id` is the approval row of its release: one a person gave for this sequence, or one written under a standing approval, with `kind = standing` |
| `sequence_steps` | Existing | `position`, `subject` (first step only), `body`, `wait_days` |
| `sequence_enrollments` | New | One per person in a sequence: `state`, `step_sent`, `next_send_at`, `stopped_reason`, `thread_id` |
| `sequence_messages` | New | The exact text of each step for each person, frozen at release, with the `lead_facts` row its observation rests on and its own hash |
| `mail_threads`, `mail_messages` | Existing | The Gmail thread and message ids, direction, the headers the Sorter needs, the body as a file, `reply_kind`, `reply_detail`, `sort_confidence`, `sorted_by` (header rule, model, or a person) |
| `suppression` | Existing | The do-not-contact list: `kind` (address or domain), `value`, `reason`, `source`, `maybe_automatic`, `added_at`, `added_by` |
| `drafts`, `guardrail_checks`, `approvals` | Existing | An answer to a reply is a draft like any other, and so is a single note (§6.6). A sequence, an answer and a note each have one approval: given by a person for that item, or, for a sequence and an answer, written by code under a standing approval |
| `standing_approvals` | From chapter 28 | A scope a person approved once ([28-running-alone.md](28-running-alone.md) §2.1). This engine uses the kinds `email_first` and `email_answer`. The place is the rulebook entry of the kind of lead under the network `email`, the account is the mailbox, the route is API, and the scope names the audience rule, never a list of people |
| `venues` | Existing, new rows | One rulebook entry per kind of lead under the network `email`, holding the defaults of §6.2 |

Mail content is walled ([02-data-model.md](02-data-model.md) §3): no admin route reads
`mail_messages`, `sequence_messages` or `lead_people`. The platform team sees counts only.

### 3.2 Kinds of lead

| Kind | Who | Reached by |
|---|---|---|
| `buyer` | A person who could buy or decide | Email sequence |
| `partner` | A reseller or service provider that would carry the product | Email sequence, tracked apart from buyers |
| `editor` | A journalist, blogger or newsletter writer | One pitch and its follow-ups |
| `creator` | A person who makes videos or streams | One pitch and one follow-up |
| `reviewer` | A person who writes a recurring app or tool column, or reviews in a directory | One pitch and one follow-up |
| `curator` | The keeper of a directory or a curated list | Their stated submission route. Email only where they invite it |
| `maintainer`, `contributor` | People of an open-source project | The project's own channels. Never a sequence |

### 3.3 Stages

One list for every kind. A lead enters a stage because something happened, never because an
agent felt it had (the business note §12 gives this test for a stage).

| Stage | Entered when | Left when |
|---|---|---|
| Found | The Outreach agent recorded it with at least one source | It is qualified, or closed as "does not fit" |
| Qualified | Every required trait has a dated fact, no disqualifier holds, and a named person has an address published for contact | The sequence it is in is released: by a person's approval of that sequence, or under a standing approval of kind `email_first` (§6.7). Before a person's approval a person reviews the list: the task `outreach.list_review`, which moves no lead |
| In sequence | Its sequence was released | A person replies, a message bounces, or the last step is 14 days old |
| Replied | A person replied. The kind of reply is recorded | An answer goes out, or the lead is closed or snoozed |
| In conversation | They wrote again after our answer, or a meeting is booked | An outcome is recorded |
| Won | The campaign's goal outcome was recorded by a person | |
| Closed | No reply, declined, wrong person, or no decision. The reason is kept | A person reopens it |

A person reviews the list of leads and does not approve it. The review is a task of the kind
`outreach.list_review`: the person reads who qualified and why, removes anyone with
`lead.close` or `lead.person_remove`, and closes the task with `task.complete`. The names
are approved where the sequence is released, because its one release covers every text and
every person in it (§6.4, [21-state-machines.md](21-state-machines.md) §10).

Under a standing approval of kind `email_first` no review task is queued. The person
approved the audience rule in place of the names (§5.4). The list of each wave stays
readable, and anyone can be removed from it at any time.

Two side states can hold a lead at any stage.

| Side state | Meaning |
|---|---|
| Snoozed | "Not now", until a date. Without a date, 90 days. On the date the lead returns to Qualified and a task is queued |
| Do not contact | An address or the domain is on the do-not-contact list. It holds for every product and campaign of the organization, and only `suppression.remove` ends it |

For a `buyer`, In conversation has steps taken from the business note §12: discovery held,
evaluation, pilot, security and commercial review. Closed then has three reasons: lost, no
decision, does not fit. For a `partner` the steps are: in conversation, own use, first client,
active.

Outcomes are events and each has a type: demo booked, trial started, customer, coverage
published, review published, video published, listing placed, sponsorship booked, partner
active. A customer's `reference_permission` (none, may be named in mail, logo, full case
study) is recorded with its date, because it decides what later messages may say.

### 3.4 States of a sequence and of a person in it

| Sequence | Meaning |
|---|---|
| Draft | Being written. Text and people can change |
| Waiting for approval | A request is open. Nothing can change without withdrawing it |
| Running | Released, and sending inside its dates |
| Paused itself | A guard stopped it (§4.4). It names the guard |
| Paused | A person paused it |
| Finished | Every person reached an end, or `not_after` passed |
| Stopped | A person ended it. Unsent steps are cancelled for good |

A wave released under a standing approval goes from Draft to Running with no request in
between (§6.7). Every other state means the same for it.

| Person in a sequence | Meaning |
|---|---|
| Scheduled | The next step has a time |
| Waiting | A step went out and the wait is running |
| Held | Out of office, or the mailbox is paused |
| Replied | A person replied. No further step |
| Stopped | Bounce, unsubscribe, a colleague replied, removed by a person, or on the do-not-contact list |
| Done | The last step went out and nothing came back |

## 4. The mailbox

### 4.1 Connecting

**Decided** (D15): the platform recommends a mailbox kept for outreach, and the user connects
that one. **Decided** (D34): connecting is done by a person, on the Connections screen.

| Topic | Design |
|---|---|
| Which mailbox | A Google Workspace mailbox on a registered domain that the organization does not use for newsletters or product mail. A free address is accepted and flagged: the email note §4 reports 5.2% replies from custom domains against 2.5% |
| How many | One per sender. A second mailbox is for a second person or product, never for more volume to the same people. A person is only ever written to from one mailbox |
| Access asked for | Sending (`gmail.send`) and reading (`gmail.readonly`). Changing mail (`gmail.modify`) only if the organization turns on labels in Gmail |
| The Google app | In the internal phase, a personal or internal app, which needs no review. Whether such an app may hold the reading scope is test 1 in [06-phases.md](06-phases.md) §1 |
| If that test fails | An app in testing status works, and its consent ends every 7 days. Mailboxes then shows the days left, and a task is queued two days before. The end of the consent is counted in "Runs alone until" ([28-running-alone.md](28-running-alone.md) §6), and with under 2 days left it is a `stop` notice |
| What is read | Only threads the platform started, messages that answer one of its messages, and delivery reports about them |
| Everything else | For a message in an unknown thread the connector asks Gmail for three headers only (`In-Reply-To`, `References`, `Auto-Submitted`), drops the preview text Gmail attaches, and fetches nothing more. No agent ever reads such a message. One fixed rule, with no model, may read a sign-in code that a site sends to this mailbox, where an admin set that for the account (§4.5). That is D62, which replaces the sentence of D48 that kept every such code away from the platform. Without the setting, a browser session that waits for a code raises a hand-off |
| New mail | Gmail's push notice, renewed every day, then a read of the changes since the last stored point. A poll every 10 minutes as well, since Google says a push can be late or lost. A full check of open threads each night |
| Losing access | Google ends the grant when the account's password changes. The mailbox becomes "Reconnect needed", sending stops, every sequence keeps its place, a task is queued, and the member whose mailbox it is gets a `stop` notice |

### 4.2 The sending checks

They run when the mailbox is connected, every day, and again just before a release. Sending
is gated on the first three.

| Check | Passes when |
|---|---|
| SPF | The domain's record exists and allows Google's servers |
| DKIM | A test message the platform sends from the mailbox to itself arrives signed for the domain, with a key of 2048 bits |
| DMARC | A record exists, at least in monitoring mode, with an address for reports |
| Alignment | The From domain is the domain that SPF or DKIM passed for |
| Replies | The domain accepts mail, so a reply can arrive |
| Sender name | The name shown is a person's name, as on the organization's members list |
| Separate domain | No newsletter or product mail is known to leave from this registered domain. A warning, not a gate |
| Account limit | Consumer, trial or paid, with Google's documented daily limit for each. Shown as status |

A failed check names the exact DNS record to add and where. The person adds it. The platform
never edits DNS.

### 4.3 Warm-up and daily caps

The screen calls it warm-up. It is only a slow ramp of real, released mail (D46).

| Step of the ramp (`ramp_step`) | Cap per day |
|---|---|
| 1 | 5 |
| 2 | 8 |
| 3 | 10 |
| 4 | 12 |
| 5 | 14 |
| 6 | 16 |
| 7 | 18 |
| 8 | 20, the default ceiling |

- The cap goes one step up after each clean week: a week in which the mailbox really sent
  mail and did not pause itself. A week in which it paused itself, or sent nothing, does not
  advance it.
- So the ramp starts with the first email, not with the connection, and takes about eight
  weeks from the first email to the ceiling.
- 20 a day is the default ceiling. An admin may raise it, to 50 at most, after four clean
  weeks at the ceiling. Nobody can set it above 50. A raised ceiling is reached by the same
  rule: 2 more a day after each clean week.
- After the mailbox paused itself, it comes back one step lower, never at half: 8 a day
  becomes 5 (§4.4). At step 1 it stays at 5.
- The cap counts every first message and follow-up the mailbox sends, across all sequences.
  Follow-ups that are due go first, then new first messages.
- An approved answer to someone who wrote to us is not held back by the cap. It is counted in
  `mail_health`.
- Sends are spread over the sending hours with uneven gaps of several minutes. There is no
  burst, and no catching up after a day off.
- Default sending hours: Monday to Friday, 08:00 to 12:00 in the recipient's own time zone,
  taken from the lead's country. Unknown means the organization's zone.

### 4.4 Levels that pause a mailbox by itself

Rates mislead at 12 messages a day, so every level is first a count
([04-connections-and-browser.md](04-connections-and-browser.md) §6). The counts are judgment.
The 2% and 0.3% lines are from the email note §3 and §4.

| Signal | Warns | Pauses |
|---|---|---|
| Hard bounce: the address or domain does not exist | 1 in a day | 2 in a day, or 3 in 7 days, or over 2% of the last 7 days once 100 were sent |
| Policy block: the receiving server refused the message as unwanted or unsigned | | The first one, at once |
| Complaint: a reply the Sorter marks as a complaint, a feedback report from a provider, or a refusal that names spam | | 1 pauses the sequence it came from. 2 in 30 days pause the mailbox |
| Google's own reported spam rate, where the volume lets Google report one | 0.1% | 0.3% |
| Unsubscribes in one sequence | 2 | 3 pause that sequence, since the text is wearing on people |
| A sending check fails | | Until it passes |
| Gmail refuses a send as over its limit | | At once. It cannot be resumed for 24 hours |
| Access lost | | Until reconnected |

What a pause does:

- Nothing more leaves that mailbox. People in its sequences become Held and keep their place.
- A `stop` notice goes out at once: in the app, by push and by email, and quiet hours never
  hold it ([05-apps.md](05-apps.md) §6, [28-running-alone.md](28-running-alone.md) §8). It
  goes to the people who may resume the mailbox: the member whose mailbox it is, and each
  organization owner ([05-apps.md](05-apps.md) §6.2, **Proposed**). If nobody acts in 4 hours
  it also goes to the organization's backup person. It nudges after 1 hour, after 4 hours and
  then once a day, until someone acts or answers "Leave it until" a date.
- A task is queued, and the event shows on Mailboxes with its cause and the messages behind
  it.
- Every standing approval that sends from the mailbox pauses itself: the trip `mail_health`
  ([28-running-alone.md](28-running-alone.md) §2.4). Resuming the mailbox does not resume
  it. That is its own act, `standing.resume`, by whoever may approve.
- A pause for a failed sending check ends when the check passes, and lost access ends at the
  reconnect. Every other pause is ended only by a person, with `outreach.mailbox_resume`. It
  will not start again by itself. A mailbox that paused itself is never resumed by default,
  however long nobody answers (D61, [28-running-alone.md](28-running-alone.md) §4): it waits
  for its owner or an organization owner, who are told at once (28 §8.2).
- No agent can resume a mailbox: the line is `agents: never`
  ([20-operation-catalog.md](20-operation-catalog.md) §6). After the mailbox paused itself,
  only the person whose mailbox it is, which is the member who connected it, or an
  organization owner may resume it. A mailbox that a person paused by hand is resumed by any
  member.
- After a self-pause the cap comes back one step lower than it was, and the ramp goes on from
  there (§4.3).
- A soft bounce (a full mailbox, a busy server) is tried again up to three times in 72 hours.
  Then that person is stopped and the address is marked risky. It is not put on the
  do-not-contact list.

In the sample world `omar@`'s mailbox paused itself on Friday 8 January at 10:12. The `stop`
notice went out at once, to Omar and to Dana, who is an owner. Omar opened it at 10:31 and
chose "Keep it paused". Someone had acted, so nothing nudged after that.

### 4.5 Sign-in codes sent to this mailbox  (Decided, D62; the detail is Proposed)

**Decided** (D62): the platform may enter a sign-in code itself. One of its two ways is a
fixed rule, with no model, that reads a sign-in code from the connected mailbox. No agent
sees a code. This replaces the last sentence of D48, under which a code in the mailbox was
never read and always went to a person. The home of the rule is
[28-running-alone.md](28-running-alone.md) §5. An authenticator secret in the vault is the
other way, and it belongs to the browser
([04-connections-and-browser.md](04-connections-and-browser.md) §7).

| Topic | Design |
|---|---|
| When the rule runs | Only while a browser session of an account waits at a site's code step, and only when an admin set that account's code source to `mailbox_rule` |
| What it reads | The newest message from the site's known sender that arrived within 10 minutes after the site asked. No other message, and no other thread |
| What it does with it | It takes the code and hands it to the browser broker, which types it as key presses. No model reads the message. No agent, and no screen, sees the message or the code |
| What is kept | Nothing. The message is not stored, not shown to any agent and not used for anything else. It never becomes a thread, a lead or a reply |
| What is logged | One row in the access log: "a sign-in code was read by rule from <sender>". And the event `browser.code_entered` |
| Who sets it | An admin, for each account: `account.code_source_set` (`DANGER`, `confirm`, agents never), with the values `none`, `authenticator`, `mailbox_rule`, or both |
| When no code is found | No matching message in 10 minutes: the session raises a hand-off, as before |
| What stays a hand-off | A code by SMS, a CAPTCHA, a device approval, a passkey prompt. And every code for an account whose code source is `none` |
| The rest of §4.1 holds | For every other message in an unknown thread the connector still asks for three headers and nothing more |

In the sample world one code was read from the mailbox by rule in the last 28 days: a
directory's sign-in, on Friday 8 January.

## 5. Finding and qualifying leads

### 5.1 Where leads come from

Only public information, read in open-web sessions that hold no sign-in
([03-agents.md](03-agents.md) §7).

| Source | Example |
|---|---|
| The lead's own site | The team page, the contact page, the press page |
| Public directories | A trade association's member list, a software directory's reviewer pages |
| A publication's own pages | A masthead, an author page, "how to pitch us", a sponsorship page |
| A creator's channel | The business address shown on the channel |
| Lists of events | Speakers and exhibitors |
| The organization's own knowledge | A person adds a lead by hand, or imports up to 50 rows |
| Conversations | Someone who answered a post and asked to hear more |

### 5.2 Qualifying, with evidence

The audience says who fits, as traits, roles, disqualifiers and signals. The business note §8
recommends exactly this form, because each line can be checked.

1. For each trait the Outreach agent looks for a public fact and stores it in `lead_facts`
   with its address and the date it was read. A trait is met, not met or unknown.
2. A disqualifier that holds closes the lead as "does not fit", with the fact.
3. A signal is a dated reason to write now: a new office, a job advert, a public question.
   It raises the score and is the best material for the first line.
4. `fit_score` is the weighted share of traits met, from 0 to 100. `fit_summary` is one
   sentence, and every clause in it points to a fact.
5. A lead is Qualified only if a named person in a wanted role has an address that its owner
   published for contact. The page is stored in `email_source_url`.
6. A fact older than 90 days is read again before a sequence is released.

Before a person sees a list, and before a wave is formed under a standing approval, each
address is checked: its form, that its domain accepts mail, that it is not a shared catch-all
such as `info@` where a named person was wanted, and that it is not on the do-not-contact
list. A paid checking service can sit behind the connector interface later. None is needed
for lists of 50.

### 5.3 What is never done

- No address is guessed from a pattern, bought, or taken from a list of unknown origin.
- No address is taken from commits, profiles or any other part of GitHub. A `maintainer` or
  `contributor` is reached through an issue, a discussion or a pull request, which are tasks of
  the open-source engine. The CRM only records them.
- A lead with no published address stays Qualified with the next step "no public address", and
  the Planner offers another route: a contact form by hand, or a message by hand on a network.
- An imported row with no source cannot be put in a sequence until a person records the source
  or marks it "known contact".
- A person is in one sequence at a time across all products, and is not written to again for 90
  days after a sequence ends. The orchestrator enforces this, since it sees every product.

### 5.4 The audience rule, and the list under a standing approval  (Proposed)

The audience rule is how leads qualify: the audience's traits, roles and disqualifiers
(§3.1), each of which a public fact can settle. Signals raise the score and are not part of
the rule. The rule is what a standing approval of kind `email_first` names in place of a list
of people ([28-running-alone.md](28-running-alone.md) §2.1).

| Topic | Design |
|---|---|
| Who is inside the rule | A lead that is Qualified by §5.2 under that audience: every required trait has a dated fact, no disqualifier holds, a named person in a wanted role has a published address, and the address passed its checks |
| Who is never inside | Anyone on the do-not-contact list. Anyone who is in another sequence, or was written to in the last 90 days (§5.3). An imported row with no recorded source. A kind of lead whose mail is not Draft ok (§6.2) |
| The list review | Not queued. `outreach.list_review` exists so that a person reads the names before approving them. Here the person approved the rule in place of the names, after seeing three real people it finds, each with their email |
| The list stays readable | SequenceDetail and Leads show every person of a wave with the facts that qualified them, before the first email goes and after. `standing.release_list` lists who was written to |
| Anyone can be removed | `lead.person_remove`, `lead.close` or `outreach.sequence_remove`, by a member or an agent, at any time. Removing needs no approval |
| A changed rule | A trait, a role or a disqualifier that changes is a changed scope. Its fingerprint differs, so it is a new standing approval for a person to give, and the old one ends |

## 6. Sequences and their release

### 6.1 What a sequence is

| Part | Design |
|---|---|
| Steps | One to three messages. Step 1 opens a thread. Each later step is a real reply in that thread |
| Waits | Days between steps, counted from the send |
| The variable line | Step 1 holds one sentence written for each person from one `lead_facts` row. The rest of the text is the same for everyone |
| What a message carries | Plain text. At most one link, to the organization's own site, with its tag in the address and no redirect. No image, no attachment in step 1, no pixel. The opt-out line (§7) |
| Stop rules | A person stops on any reply from them, on a reply from a colleague at the same lead, on a bounce, on an unsubscribe, when a member changes the lead's stage, and at `not_after`. An out-of-office reply holds them until the return date, or 7 days. An automatic acknowledgement changes nothing |
| Caps | `cap_per_day` for the sequence: how many new people it starts a day. Its sends never pass the mailbox's cap for the day, which counts every message |
| Dates | `not_before` and `not_after`. Nothing is sent outside them. `not_after` defaults to the planned last send plus 7 days |

### 6.2 Defaults by kind of lead

Stored as rulebook entries, so the Rulebook check applies them and an admin can only tighten
them. They come from the email note §5.

| Kind | Messages | Length | Gaps | Text tier |
|---|---|---|---|---|
| `buyer`, `partner` | Up to 3 | 50 to 80 words | 3 to 7 days, all inside about two weeks | Draft ok |
| `editor`: journalist or blogger | 2 | Under 200 words | One follow-up after 3 to 7 days | Assisted draft |
| `editor`: newsletter writer | Up to 3 | Under 150 words | A week apart | Assisted draft |
| `creator` | 2 | About three sentences and the terms | One follow-up after 5 to 7 days | Assisted draft |
| `reviewer` | 2 | Under 150 words | One follow-up after 3 to 7 days | Assisted draft |
| `curator` | 1, only where email is invited | Short | None | Brief only |
| `maintainer`, `contributor` | None | | | Brief only, in the project's channel |

For every kind: at most 50 people in a sequence and at most two people per lead.

### 6.3 The sending plan

`outreach.sequence_preview` builds the plan before any release.

- It lays every step of every person on the calendar, inside the sending hours, the mailbox's
  cap for each day and the sequence's own cap.
- It assumes nobody replies, so the plan is the most that can be sent. Each reply shortens it.
- It returns sends per day, the first and last date, every message as it will be sent, and
  the checks.
- It also returns what to expect, as counts. The email note §5 gives 5 to 15 replies per 100
  people for small lists that a person reviewed by hand, and the business note §8 says about one reply in five
  is a yes. Both are vendor figures and are labelled so. After three finished sequences the
  organization's own counts replace them.

### 6.4 The release  (mixed)

**Decided** (D33, as amended by D59): a sequence is released by a person's approval, given
under their own signed-in session. The approval is for that sequence, or it is a standing
approval of kind `email_first` that the sequence is inside (§6.7). With no such standing
approval, `outreach.sequence_start` stores an approval request and answers
`pending_approval`, for the page, a platform agent and a coding agent alike. **Decided**
(D45): any member may approve, unless the organization narrowed it to admins or to the
member who connected the mailbox.

The rest is the proposed detail of the release of one sequence by a person.

| Topic | Design |
|---|---|
| What is approved | One payload: the mailbox, the text of every step, every person with their address and their variable line, the caps, the dates, the sending hours, the stop rules and the opt-out line |
| What the person sees | That payload itself on ApprovalDetail, never a summary: step 1 set as a real email, every person with the public reason they were chosen, the plan |
| The fingerprint | A SHA-256 hash of the payload in a fixed order, stored on the approval and on the sequence. Screens show its first 12 characters, grouped in fours (per [24-security.md](24-security.md) §7.1) |
| What the sender checks | Before each send the job rebuilds the message from `sequence_messages` and refuses it unless its hash is part of the approved payload |
| Changes that need no new approval | Only less: removing a person, stopping, pausing, ending early |
| Changes that need a new approval | Any text, any added person, a higher cap, a later date, another mailbox. The sequence goes back to Draft and unsent steps wait |
| Expiry | A request not answered in 7 days expires. It is never approved by default ([28-running-alone.md](28-running-alone.md) §4). While it waits it is in every digest, with one nudge 24 hours before it expires. An approved sequence is good until `not_after` |
| Beside the request | When the supervisor proposed a standing approval with the request, the page links to it. The person can approve only this sequence, or give the standing approval on StandingApprovalDetail (§6.7) |
| Sending back | "Send back with a note" returns the sequence to Draft and gives the note to the supervisor |
| A breakpoint | With "pause before contacting a new person" set in the autonomy table (`new_person`), the approval page asks for a tick against each person, and people left unticked are removed. The breakpoint also wins over a standing approval (§6.7) |

### 6.5 Sending through the Gmail API

Sending is a plain job in the worker. No agent takes part in it.

1. The job takes the enrollments that are due, oldest first, up to today's cap.
2. For each it checks, in this order: the sequence is Running, the mailbox is sending, the
   date is inside the release, the thread has no new message, the address and its domain are
   not on the do-not-contact list, the hash matches.
3. It builds one plain-text message. Step 1 gets its subject. A later step uses the same
   thread id, `In-Reply-To` and `References` pointing at step 1, and the same subject with
   "Re:", which is true because it is a reply. A first message never starts with "Re:".
4. It sends with `messages.send`, with an idempotency key made from the enrollment and the
   step, and stores Gmail's message id. A retry can then never send twice.
5. It writes the `lead_events` row, adds to `mail_health`, and publishes the event.

A send costs 100 of the 6,000 quota units Gmail allows a user each minute (email note §1), so
quota never limits outreach. Reputation does.

### 6.6 A single note

Some work needs one email and no sequence: a question to the author of a comparison, a request
to a customer, a request to turn a mention into a link, the pitch of a data study. A single
note is that email. Four task kinds of other engines use it: `answers.author_ask` and
`answers.review_request` ([10-engine-ai-answers.md](10-engine-ai-answers.md) §6), and
`search.mention_reclaim` and `search.data_study`
([09-engine-search.md](09-engine-search.md) §6).

| Topic | Design |
|---|---|
| What it is | One email, to one person, from one mailbox. No second step is planned. A follow-up is written only when a person asks for one, and it is then a second note with its own release |
| Who it goes to | A lead in the CRM, of a kind that may be written to (§3.2), with an address that its owner published for contact (§5.2), or a customer the organization already knows. The rules of §5.3 hold |
| Who writes it | The Outreach agent in its writing mode, with the model task `outreach.write`, from the fact sheet, the never-say list and the lead's record. In this mode it has no search, no fetch and no browser (§8.3) |
| The record | A draft like any other, in `drafts` and `draft_versions`, with its checks in `guardrail_checks` and one row in `approvals`. It has no row in `sequences`. Once sent it is a thread in `mail_threads` and an event on the lead |
| The checks | The same eight checks as a step of a sequence (§15), with the text tier, the length and the mechanical rules of the lead's kind (§6.2). The opt-out line is part of the text |
| The limits | The same do-not-contact list, checked when the note is drafted, at the release and at the send (§7). The same mailbox cap: a note counts as one first message in the cap for the day (§4.3). One sequence or note at a time for one person, and 90 days before writing to them again |
| The release | `outreach.note_send`, `DANGER` with release `person`, a **new** line. It stores an approval request bound to the exact text, the mailbox and the address, and answers `pending_approval` to the page, a platform agent and a coding agent alike (D33). The person sees the email itself on ApprovalDetail, set as a real email. It answers `released` with `released_under` when an active standing approval covers a note of the lead's kind ([20-operation-catalog.md](20-operation-catalog.md) §8, [21-state-machines.md](21-state-machines.md) §8), and `pending_approval` otherwise |
| Sending | The send job of §6.5, with the same checks before the call to Gmail and the same rule for the idempotency key. No agent takes part |
| What comes back | A reply is sorted, answered and shown in the Inbox as in §8 |
| Several people | A task that writes to a short list, or to the customers of one segment, makes one note for each person. The notes of one task can be approved together, as a batch of drafts can ([01-operations-and-mcp.md](01-operations-and-mcp.md) §3), and the approval shows every one of them |

### 6.7 First emails under a standing approval  (Decided, D59; the detail is Proposed)

**Decided** (D59): a person may give a standing approval, a scope approved once, and inside it
the platform releases emails by itself when every check passes. The kind for this section is
`email_first`: first emails and their follow-ups to new people who match an audience rule,
inside the sequence caps ([28-running-alone.md](28-running-alone.md) §2.2). What follows is
the **proposed** detail for this engine.

| Topic | Design |
|---|---|
| What the person approves, once | A scope: one product and campaign, the kind of lead, the mailbox, the audience rule (§5.4), the caps as new people a day and a week, a budget, an end date, and a hold if they want one. Not a list of people |
| What they see when giving it | On StandingApprovalDetail: the scope in one plain sentence, what it would have done in the last 28 days and will do in the next 14 (`standing.preview`), three real first emails to three real people the rule finds, each with its checks, the trips, and who asks and why |
| Which kinds of lead | Only those whose mail is Draft ok: `buyer` and `partner` (§6.2). For `editor`, `creator` and `reviewer` the person's rewrite is required, so each pitch waits for the person. `curator`, `maintainer` and `contributor` are never in a sequence |
| Waves | New people come in waves. A wave is a sequence of its own, with at most 50 people and at most two per lead. The supervisor forms the next wave when the one before has started its last person, from the people who qualified by then |
| How a wave is released | The supervisor runs `outreach.sequence_preview` and calls `outreach.sequence_start`, as for any sequence. The release step checks the six conditions below. When all hold it writes the wave's `approvals` row itself: `kind = standing`, `standing_approval_id`, the payload's fingerprint, no `decided_by`. The sequence goes from Draft to Running, the call answers `released` with `released_under`, and the event is `standing.released` |
| What the sender checks | What it always checked (§6.5): before each send, that the message's hash is part of an approved payload. There is one approval row for every wave, and a hash that must match |
| Caps | The standing approval's caps are never above the mailbox's cap for the day (§4.3), the limits of §6.2, or the rulebook entry of the kind of lead. A full cap makes people wait for tomorrow, not for a person. The ramp is not made faster |
| Dates | A wave's `not_after` is never later than the standing approval's `ends_at`, so the plan starts no person whose last step would fall after it. A standing approval always ends: after 28 days by default, 90 at most. The person is told 3 days before, and it is never renewed by default |
| A hold | With `hold_minutes` set, each wave waits that long, visible on Sequences, before its first email leaves. Anyone may pause or stop it in that time |
| Changes | Less is always allowed, to any caller: removing a person, pausing, stopping, lower caps, an earlier end. A wider scope is a new standing approval, and only a person gives one |

**When a wave leaves by itself.** The six conditions of
[28-running-alone.md](28-running-alone.md) §2.3, checked by code in the release step:

| # | Condition | For a wave |
|---|---|---|
| 1 | A standing approval is `active` and the item is inside its scope | Product, campaign, kind of lead, mailbox, dates, and every person inside the audience rule |
| 2 | All eight checks pass, and none was overridden | On every step and on every person's line (§15). The do-not-contact list and the sending checks of §4.2 are read again |
| 3 | The second reader agrees | Model task `reviewer.second`, on the other provider than the one that wrote the text, with a clean context. It reads every step and every person's line, not a sample, because no person reads them first. Screens say "8 of 8, and the second reader agreed" |
| 4 | The caps and the budget have room | New people a day and a week. Finding, qualifying and writing are charged to the budget |
| 5 | No breakpoint matches, and no pause is on | `new_person`, below. A paused mailbox, a paused sequence, and "pause all outbound work" |
| 6 | The text was written by a platform writing agent or by a member | Steps that a person's coding agent supplied never leave under a standing approval |

A wave that fails 2, 3 or 6 becomes an ordinary approval request, and the request says why.
The standing approval goes on for the next wave.

**The `new_person` breakpoint still wins.** When an admin set "pause before contacting a new
person" ([23-guardrail-catalog.md](23-guardrail-catalog.md) §15), a first email to a new
person waits for a yes even inside a standing approval. The wave becomes a request, and each
person needs a tick (§6.4). An organization that wants first emails to go alone leaves that
breakpoint unset.

**It stops itself.** A standing approval pauses itself on a trip and tells a person with a
`stop` notice ([28-running-alone.md](28-running-alone.md) §2.4). Only a person resumes it.

| Trip | What sets it off here |
|---|---|
| `mail_health` | The mailbox it sends from paused itself (§4.4) |
| `complaint` | The Sorter marks a reply to something it released as a complaint or anger (§8.2). The sequence that reply came from is paused as well, as always |
| `sent_back` | Three waves in a row failed a check or were refused by the second reader |
| `fact_changed` | A fact on the fact sheet that its emails rest on was withdrawn or changed |
| `rule_changed` | The rulebook entry of the kind of lead (§6.2) was tightened. It waits until a person has read the change |
| `budget` | Its budget is spent |

The trips `removed` and `account_warning` belong to posts and accounts
([13-engine-communities.md](13-engine-communities.md) §5.14) and do not arise for mail.

While it is paused it releases nothing new: no wave starts. A wave that is already Running
has its own approval row and its own guards (§4.4, §6.1), and where the trip concerns it they
have already acted: a complaint paused the sequence it came from, and a paused mailbox holds
everyone. The `stop` notice says what stopped and what still runs. A person can pause or
stop any wave as well (`outreach.sequence_pause`, `outreach.sequence_stop`).

**In the sample world** the campaign "Nordic studios, first touch" has wave one running: 38
people, approved by Dana as an item. Wave two waits for her yes. With that request, on Monday
11 January at 22:14, the MrFix supervisor proposed a standing approval: *MrFix, first emails
to new Nordic studios*. Studios of 3 to 20 people in Norway, Sweden, Denmark and Finland,
found by the same rule as waves one and two. At most 12 new people a day, 3 steps over 9
days, from `dana@reach.codonic.dev`, until Monday 8 February, with a budget of $12. Dana can
approve only wave two, or give the standing approval. If she does neither, MrFix's email
outreach stops on Thursday 14 January, when wave one's last emails go. Main shows that as
the product's "First stop". A request is never approved by default.

## 7. The do-not-contact list and unsubscribing

One list per organization, for every product, campaign and mailbox
([02-data-model.md](02-data-model.md) §4).

| Topic | Design |
|---|---|
| Keys | An address, or a whole domain when someone asks for their organization |
| How an entry is made | The opt-out link, a reply sorted as Unsubscribe, a hard bounce, a complaint, an address that changed, or a person in the app |
| Applied at once | The entry and the cancelling of every scheduled message to that address, in all sequences, are one transaction. The sender also checks the list inside the send job, just before the call to Gmail |
| Checked at | Adding a person to a sequence, the preview, the release, and each send. A release under a standing approval is a release like any other, and nothing in a scope overrides the list |
| The line in every message | One plain sentence at the end with the link. It is part of the approved text |
| The link | `https://<opt-out host>/u/<token>`. The token is random and names nothing. It never expires. Its hash is kept with the address in `opt_out_tokens` ([27-data-model-full.md](27-data-model-full.md) §12), apart from the lead, so the link still works after the lead is deleted |
| One click | Opening the link applies it. No form, no sign-in, no second button. The page says it is done, in the recipient's language where known, and offers one "this was a mistake" button for 7 days |
| Mail scanners | Some mail systems open every link. An entry made within a minute of delivery is marked `maybe_automatic`. It still holds: a wrong entry costs one lead, and a missed one costs a complaint |
| The host | A subdomain of the mailbox's own domain that points at the platform, so the link looks like the sender. Until that record is set, the platform's own host |
| The header form | The one-click unsubscribe header is a switch per mailbox, off by default. The email note §3 finds it is not required at these volumes and makes one-to-one mail look like bulk mail |
| A reply that says stop | Sorted by wording, however it is put, and applied with no person involved. A low-confidence "stop" is still applied |
| Lifting an entry | `suppression.remove`, with a typed reason. Only an admin lifts an entry, on Mailboxes. No agent can: the line is `agents: never` ([20-operation-catalog.md](20-operation-catalog.md) §6). An entry made by the recipient can be lifted only when a later message from that address exists in the mailbox |
| No route for an agent | The page behind the link is a public route for recipients. It is listed with the routes a plain call cannot carry ([01-operations-and-mcp.md](01-operations-and-mcp.md) §2) |

## 8. Replies: the Sorter, the kinds, answers and the inbox

### 8.1 Sorting

Headers first, a model second (email note §7).

1. A delivery report, or a message with an `Auto-Submitted` header, is sorted by rule. No model
   reads it.
2. Anything else goes to the Sorter, which reads that one thread and nothing more. The text
   reaches it as data.
3. The Sorter returns a kind and a detail from the closed lists below, a confidence, and at
   most three extracted fields: a return date, a later date, a named colleague. It can call
   no operation that writes.
4. The supervisor's run applies the action for that detail. The action is fixed per detail, so
   nothing in a reply can choose what happens.
5. Under a confidence of 0.7 the thread is "Needs your reading" at the top of the Inbox, and
   the sequence is already stopped for that person. A member picks the kind with
   `thread.kind_set`, and the choice is kept as a case for the Sorter's evaluations inside the
   organization.

### 8.2 The five kinds

**Decided** by the vocabulary of the first design ([03-agents.md](03-agents.md) §2). The
details are proposed, from the fuller list in the email note §7. Each detail has its own next
action.

| Kind | Detail | What happens |
|---|---|---|
| Interested | Wants to go on | Stop. Notify at once. Draft an answer. Stage: Replied |
| Interested | Asks a question, or asks for material | Stop. Draft an answer from the fact sheet. A question the sheet cannot answer goes to the person first |
| Interested | Names a price or terms | Stop. A task for the person's decision. No answer is drafted before it |
| Interested | Refers us to someone | Stop. A new lead is made, linked to this one, at Found. It is qualified like any other |
| Interested | Says it is already done | Stop. The supervisor checks, then asks the person to record the outcome |
| Not now | Later, with or without a date | Stop. Snoozed |
| Not now | Declines | Stop. Closed for this campaign |
| Not now | Wrong person | Stop. Closed. The supervisor may look for the right one |
| Unsubscribe | Asks to stop, or used the link | Do-not-contact, at once |
| Unsubscribe | Complaint or anger | Do-not-contact, at once. Counted as a complaint (§4.4). The person is told |
| Bounce | Hard | The address goes on the do-not-contact list. Counted |
| Bounce | Soft | Tried again later (§4.4) |
| Bounce | Policy block | The mailbox pauses |
| Out of office | Away | Held until the return date, or 7 days |
| Out of office | Automatic acknowledgement | Nothing changes |
| Out of office | Left, or a new address | The old address goes on the do-not-contact list. A new lead if a contact is named |
| Out of office | Asks the sender to prove they are a person | A task for the person, done by hand |

"Notify at once" is a `needs_you` notice: a reply to answer
([28-running-alone.md](28-running-alone.md) §8.1). A complaint that paused a sequence, a
mailbox or a standing approval is a `stop` notice. §8.5 says for which of these kinds an
answer may leave without a person.

### 8.3 Answers

- The supervisor starts the Outreach agent in its writing mode for the answer, with the model
  task `outreach.write`. It reads the thread as data, the fact sheet, the never-say list and
  the lead's record. In this mode it has no search, no fetch and no browser
  ([22-agent-specs.md](22-agent-specs.md) §11).
- The answer passes the checks of [03-agents.md](03-agents.md) §5, with the Reviewer last.
- A person edits it or not, then approves and sends. That is one `person` release, bound to
  the text and the thread. On the phone it follows the phone's own unlock. Where a standing
  approval of kind `email_answer` names the kind of reply, the answer leaves by itself
  instead (§8.5).
- If a new message arrives in the thread before the approval, the draft is marked stale and
  the request is withdrawn. An answer to a question that has changed does not go out.
- A member who answers straight from Gmail is not in the way. The platform sees a sent
  message it did not send, marks the thread "answered by hand", and stops the sequence for
  that person.
- An agent that reads a reply can only stage ([03-agents.md](03-agents.md) §7). Nothing in a
  reply can cause a send. That holds under a standing approval too: the agent stages, and
  code releases. All a reply can change is its kind, from the closed list of §8.2, and a
  scope names kinds, never words.

### 8.4 The inbox

One list of what came back, across products: mail replies by kind, and beside them replies to
community posts, which belong to the communities engine. Each thread shows the lead, its
stage, the Sorter's kind with its confidence, the proposed change of stage, and the drafted
answer with its checks. Unsubscribes and bounces are shown as already handled. So is a reply
that was answered under a standing approval, with the answer that went.

### 8.5 Answers under a standing approval  (Decided, D59; the detail is Proposed)

The kind is `email_answer`: answers to replies, by the kind of reply
([28-running-alone.md](28-running-alone.md) §2.2). Its scope names the mailbox, the
campaign, and the details of §8.2 whose answers may leave by themselves. This table is the
**proposed** rule for what a scope may name.

| Reply (§8.2) | What a scope of kind `email_answer` may do with it |
|---|---|
| Not now: later, with or without a date | It may be named. The answer is a short acknowledgement: thanks, and when we will write again. It says nothing new about the product. It is drafted only when a standing approval names this detail. With none, no answer is written, and nothing waits for a person |
| Not now: declines, or wrong person | It may be named. The answer is one or two sentences of thanks, on the same terms |
| Out of office, any detail | It needs no answer (28 §2.2), so a scope has nothing to name. An automatic reply is never answered, and the held step goes on after the return date inside the release its sequence already has |
| Interested: asks a question, or asks for material | It may be named, for a question the fact sheet answers (28 §2.2). The answer is drafted from the fact sheet only. One that needs a fact the sheet lacks is never drafted, so it never leaves: that question goes to the person first |
| Interested: wants to go on | Never. This is the reply chapter 28 calls "interested": it is the conversation a person holds, and its answer always needs a yes for that item |
| Interested: names a price or terms | Never. It is the person's decision (`outreach.offer`) |
| Interested: refers us to someone, or says it is already done | Nothing to send. The actions of §8.2 run as before |
| Unsubscribe: asks to stop, or used the link | Never an answer. The opt-out is applied by rule, with no person and no model |
| A complaint, anger, or any hostile message | Never. An answer to a complaint or a hostile message always needs a yes for that item. And the reply trips the standing approval that released what it answers (`complaint`) |
| Needs your reading: confidence under 0.7 | Never. A person names the kind first |

An answer leaves by itself under the conditions of §6.7, read for one answer: it is inside
the scope, the eight checks pass with none overridden, the second reader agrees, the caps
and the budget have room, no pause is on, and the text is the platform's or a member's. Two
rules of §8.3 and §4.3 hold as well. A draft that went stale because a new message arrived
is withdrawn, never sent. And an answer is not held back by the mailbox's cap for the day,
though it counts in the standing approval's own caps. An answer that fails a condition
becomes an ordinary request, a `needs_you` notice.

A reply that was answered by itself is an `fyi` notice: in the app and in the digest, never a
push.

## 9. What each agent does

| Agent | Steps |
|---|---|
| Orchestrator | Keeps one person from being approached by two products. Shares the mailbox's daily cap between products that use it |
| Supervisor | 1. Proposes the plan item, with its gates. 2. Settles the audience's traits with the person in a chat. 3. Starts the Outreach agent to find and qualify. 4. Queues the list for review. 5. Starts the Outreach agent to write the steps and the lines, then the Reviewer. 6. Runs the preview and asks for the release. 7. On each reply, starts the Sorter and applies the fixed action. 8. Starts the Outreach agent to write an answer. 9. Changes stages and asks for outcomes. It is the only agent that writes any of this. Under a standing approval of kind `email_first`, steps 4 and 6 need no person: it forms the next wave, and the release step lets it go when the conditions of §6.7 hold. It proposes a standing approval when a person has approved the same kind of sequence as written several times (`standing.propose`) |
| Outreach | Model tasks `outreach.qualify`, which also drives the search for leads, and `outreach.write`. Searches and fetches public pages, records facts, scores, writes the steps within the kind's defaults, and writes each person's line from one fact. Writes a single note (§6.6). Returns results. Sends nothing |
| Reviewer | Reads the final steps and a sample of ten lines with a clean context, against the fact sheet and the rulebook entry. A line that claims more than its fact goes back |
| The second reader | Not an agent of its own. Model task `reviewer.second`, on the other provider than the one that wrote the text, with a clean context. For a wave that may leave under a standing approval it reads every step and every person's line. For an answer, the answer. It is not a ninth check ([28-running-alone.md](28-running-alone.md) §2.3) |
| Sorter | Model task `sorter.classify`. One thread in, one choice out (§8.1) |
| Analyst | Reads the counts at each 28-day reading and proposes revisions. It never reads mail |

## 10. The catalog of tasks

"Route" is how the outward part leaves. "Release" is the strength from
[01-operations-and-mcp.md](01-operations-and-mcp.md) §3. A `person` release is met by an
approval row: one a person gave for that item, or one written by code under an active
standing approval the item is inside (§6.7, §8.5). "With nobody there" says what happens to
the task when no person acts ([28-running-alone.md](28-running-alone.md) §2 to §4). No task
here stops another one while it waits.

| Task kind | What the person does | Route | Text tier | Release | With nobody there | Lead time | Gate | Effort | It worked when |
|---|---|---|---|---|---|---|---|---|---|
| `outreach.audience` | Answers the supervisor's questions about who fits and who does not | None | | `none` | The supervisor proposes the traits from the profile and asks. If nobody answers, the proposed audience is accepted after the organization's wait, when it is inside the budget and needs no new connection or account. That can be undone until its first item has left (28 §4). An audience that needs a mailbox that is not connected keeps waiting, and no email is planned for it. No email leaves without its own release (§6.7). Nothing else waits | None | A product profile | 10 min | The audience has checkable traits |
| `outreach.mailbox_setup` | Connects the mailbox, adds the DNS records the checks name | By hand | | Named exception: a person connects | Nothing: only a person connects a mailbox (D34). Until one exists the plan puts no effort into email | About eight weeks of ramp, from the first email to the ceiling | A separate domain is advised | 30 min | SPF, DKIM and DMARC pass |
| `outreach.list_review` | Reviews the qualified list: reads who qualified and why, removes anyone, adds notes, and closes the task with `task.complete`. Only for a sequence that a person will approve as an item | None | | `none` | Not queued for a wave under a standing approval of kind `email_first`: the audience rule was approved in place of the names (§5.4). Otherwise it waits with its sequence | None | Leads at Qualified | 10 min for 40 | The task is closed, and the people left are the ones the sequence's release will name |
| `outreach.release` | Reads the exact text and the people, approves or sends back. Or gives a standing approval once, and later waves need no reading (§6.7) | API | By kind (§6.2) | `person`, or a standing approval of kind `email_first`, for a kind of lead whose mail is Draft ok | Inside a standing approval the wave starts by itself. With none, the request waits 7 days and expires. It is never approved by default | The plan's own length | Checks pass, mailbox is sending | 6 min. None for a wave that leaves by itself | Messages leave on plan. Replies arrive |
| `outreach.reply` | Reads a reply and the drafted answer, edits, approves | API | Draft ok | `person`, or a standing approval of kind `email_answer` whose scope names this kind of reply (§8.5). An answer to a complaint or a hostile message is `person`, always for the item (never standing) | Inside a standing approval the answer leaves by itself. With none it is a `needs_you` notice and waits. That person gets no further step meanwhile | Same day is the aim | A reply sorted Interested, or of a kind a standing approval names | 3 min | They write again, or an outcome is recorded |
| `outreach.unsorted` | Reads a reply the Sorter was unsure of and picks its kind | None | | `none` | It waits: a kind is never guessed. The sequence is already stopped for that person, and nothing else waits | Same day | Confidence under 0.7 | 1 min | The thread has a kind |
| `outreach.offer` | Decides on a price or terms that a lead named | None | | `none` | It waits: a price or terms is never decided by default. No answer goes meanwhile | None | A reply that names terms | 5 min | A decision is recorded |
| `outreach.challenge` | Completes a "prove you are a person" request from a recipient's mail system | By hand | | `none` | Optional, like all by-hand work. Not done: that one message stays undelivered, and nothing else waits | None | | 2 min | The message is delivered |
| `outreach.outcome` | Records what happened: a demo held, a review published | None | | `none` | Optional. Not recorded: the lead stays In conversation, and the numbers show no outcome | None | A lead In conversation | 1 min | The outcome is on the lead |
| `outreach.reconnect` | Signs in to Google again, or fixes a failed check | By hand | | Named exception | Nothing: only a person reconnects. It is a `stop` notice. The standing approvals that send from the mailbox are paused (`mail_health`), and every sequence keeps its place | None | | 5 min | The mailbox sends again |

## 11. Creators, reviewers and editors for store apps

A store app has no buyer to write to. Its leads are people whose audience has the problem.

| Topic | Design |
|---|---|
| Who | Small, active channels and columns before large ones: the launch note §6 reports far more answers from small channels, on data from indie games. An editor who runs a recurring column for independent apps. A newsletter that picks tools on merit |
| Finding them | The Researcher lists who covered products of this kind in the last 12 months. Each lead's facts are recent pieces or videos, with dates |
| The address | The business address shown on the channel, the publication's stated pitch address, or the newsletter's sponsorship address. Never a personal one found elsewhere |
| The pitch | One message tied to one recent piece of theirs, saying why their audience would care. Price in real numbers, platforms, date, a store link, and the press page. One follow-up. Then stop |
| The press page | A gate. The task is not queued until the product has a page with price, platforms, date, store links and raw images (launch note §8). It is an asset of the product |
| Access | Offered in the first message where the product is paid. Apple's own rule is that a person who redeems a promo code cannot rate or review, so a code is for trying, and the message says nothing about reviews |
| Reviews and ratings | Never asked for in exchange for anything, and never asked of a creator at all. This is the mechanical rule against incentives for reviews ([03-agents.md](03-agents.md) §5) |
| Paid placements | When a creator or newsletter names a rate, the reply is "Interested: names a price" and the person decides. The platform does not negotiate, and no payment goes through it |
| Text tier | Assisted draft. The person's own rewrite is required before the release (§6.2). So a pitch always waits for the person, and no standing approval covers one (§6.7) |
| Timing | A pitch goes out when the app is stable, and before any community launch that an exclusive would clash with. The Planner holds both as gates |
| Counting | By mechanism: answered, agreed, published. A published piece is a placement with its own tagged link where the writer will use one, and the store campaign token for "creators" otherwise |

## 12. The numbers

All are counts first. Sources are the platform's own records unless said.

| Measure | Source | Window | How to read it | Never conclude |
|---|---|---|---|---|
| Sent, by step | `mail_health`, `lead_events` | Per sequence, and 28 days | What left | |
| Replies from people | `mail_messages` sorted by the Sorter | Per sequence | "9 of 38". Automatic replies and bounces are not replies | A rate from one list. A comparison with a vendor's benchmark |
| Replies by kind | The same | Per sequence | Interested counts, the rest explains | That "not now" means no |
| No reply | Enrollments that are Done | Per sequence | Silence | That silence means no interest. Nothing says whether mail was opened |
| Conversations | Leads In conversation | 28 days | The count that matters before outcomes | |
| Outcomes, by type | `lead_events`, recorded by a person | 28 days and all time | The result | That an outcome came from the message alone |
| Time to first reply | Thread times | Per sequence | Most replies come within two days (email note §5). After 14 days, close | |
| Hard bounces, complaints, unsubscribes | `mail_health` | Day, 7 days, 30 days | Against the levels in §4.4 | A percentage, below 100 sent |
| Google's reported spam rate | Google's postmaster data, once a day | Day | Present only at a volume Google reports on. Absent is normal | That absent means zero |
| Stage counts | `leads` | Now | Where the list stands | |
| Step that drew the reply | The step before each reply | All sequences of one kind | Whether the third message earns its place | A winner between two texts on fewer than 100 people each |
| How much the person rewrote | `draft_versions` | 28 days | A quality signal for the Outreach agent's route | |
| Went out by itself | `approvals` with `kind = standing`: waves started and answers sent, with the people in them. This engine's part of `ops.released_standing` ([15-measurement.md](15-measurement.md)) | 28 days, and since the standing approval was given | Counts. Each wave and answer is listed in `standing.release_list` | That a standing approval "works" because much left under it. Replies and outcomes say that |
| Held for a person | Waves and answers inside an active scope that became an ordinary request: `ops.held_for_person` | 28 days | Each is read: which check flagged, or that the second reader disagreed | A fault of the scope from one held wave. Three in a row trip `sent_back` |
| Trips | `standing.paused` events with their trip | 28 days | Each is read. `mail_health` and `complaint` are signals about the mailbox and the text | |

Opens and clicks inside mail are not measured. A visit to the site through the tagged link in
a message is counted like any other tagged visit, in the site's analytics.

## 13. The screens

| Screen | What it shows for this engine |
|---|---|
| Leads | The stages as one bar with counts. A table: the lead, the person's role, why it fits with its evidence, stage, last touch, next step. Filters by product, kind, stage and owner. The count on the do-not-contact list. A line saying leads come from public information only |
| LeadDetail | The lead with its public facts and where each was read. The people and where each address was published. Why it fits. Everything that happened, in order. The mail thread, with their words marked as their words. The suggested next step. The do-not-contact control. Notes. For a buyer, the conversation's steps |
| Sequences | Every sequence with its state, people, steps, sent, replied, bounced, unsubscribed and caps. A summary of mailbox health. For each, how it was released: by a person for that sequence, with its caps and dates, or under a standing approval, with its name and end date. A wave in its hold shows the time left |
| SequenceDetail | The steps with their text, waits and stop rules. The sending plan as sends per day under the cap. Each person and their state. The results. The guards and their levels. The release: who approved, when, the fingerprint, and that a change of text needs a new approval. For a wave under a standing approval: which one, until when, "8 of 8, and the second reader agreed", and the fingerprint |
| Mailboxes | Each mailbox: the sending checks, the cap and the ramp, bounces and complaints against their levels, every time it paused itself and why, and who may resume it. The standing approvals that send from it, and whether one tripped on `mail_health`. The do-not-contact list with the reason for each entry. How unsubscribing works |
| Inbox | §8.4 |
| ApprovalDetail | For a sequence: the exact payload of §6.4, mailbox health, the eight checks, what happens after approval, who asked, what the run cost, and a link to the run. "Approve and start", and "Send back with a note". For a single note: the email itself, with its checks and the mailbox's health. Why the request still waits. And where the supervisor proposed a standing approval with it, the link: approve only this one, or give the standing approval |
| StandingApprovals, StandingApprovalDetail | The standing approvals of kind `email_first` and `email_answer`, with what left under each and any trip. The page where one is given: the scope in one sentence, three real emails to three real people, the caps, the budget, the end date, the trips (§6.7, §8.5) |
| Main, WeeklyReview | Main: "Runs alone until" and "First stop", which for email is the day the last released wave sends its last first email. WeeklyReview: every wave and answer that went out by itself, standing approvals that end soon or are proposed, and the replies that wait for the person |
| Accounts | For each account, where its sign-in codes come from: none, an authenticator, the mailbox rule of §4.5, or both |
| On the phone | PhoneInbox, PhoneReply and PhoneApproval carry replies and approvals. A paused mailbox is a `stop` notice: a push at once, whatever the quiet hours. A standing approval is given on StandingApprovalDetail, never from a notice |
| In the admin app | AdminAbuse shows bounces and complaints per organization against their levels. It can stop one mailbox, or suspend all of an organization's sending. It never shows a message |

## 14. Operations

In the groups `lead`, `thread`, `outreach` and `suppression`
([01-operations-and-mcp.md](01-operations-and-mcp.md) §2). `outreach.sequence_start` is in
the first design. The others are new. Every line, with its lowest role and its screen, is in
[20-operation-catalog.md](20-operation-catalog.md) §3. The `standing` lines and
`account.code_source_set` are defined in [28-running-alone.md](28-running-alone.md) §2.5 and
§5, and are listed here because this engine uses them.

| Name | Effect | Release | Does |
|---|---|---|---|
| `lead.list`, `lead.get` | `READ` | `none` | Leads with people, facts, events and stage. Outside text is in fields marked as data |
| `lead.find` | `WRITE` | `none` | Starts an Outreach run that finds and qualifies up to 50 leads for an audience |
| `lead.add`, `lead.import` | `WRITE` | `none` | Adds one lead, or up to 50 rows, each with its source |
| `lead.update`, `lead.person_add`, `lead.person_update`, `lead.note_add` | `WRITE` | `none` | Changes a lead's details, people and notes |
| `lead.refresh` | `WRITE` | `none` | Starts an Outreach run that reads one lead's public facts again |
| `lead.person_remove` | `WRITE` | `none` | Removes a person from a lead and from any sequence |
| `lead.fact_remove` | `WRITE` | `none` | Removes a fact about a lead. Unsent messages that rest on it are held |
| `lead.qualify`, `lead.close`, `lead.reopen`, `lead.snooze` | `WRITE` | `none` | Moves a lead, with the reason |
| `lead.stage_set` | `WRITE` | `none` | Sets the stage by hand, which stops any sequence for that lead |
| `lead.outcome_record` | `WRITE` | `none` | Records an outcome with its type and date |
| `lead.merge` | `WRITE` | `none` | Joins two records of one lead, keeping both histories |
| `lead.delete` | `DANGER` | `confirm` | Deletes a lead and its threads. Do-not-contact entries stay |
| `outreach.mailbox_list`, `outreach.mailbox_get` | `READ` | `none` | Mailboxes with checks, caps, health and pauses |
| `outreach.mailbox_check` | `WRITE` | `none` | Runs the sending checks now |
| `outreach.mailbox_update` | `WRITE` | `none` | Sending hours, sender name, the ceiling, the header switch. The ceiling is 20 by default and is raised, to 50 at most, only after four clean weeks at the ceiling |
| `outreach.mailbox_pause` | `WRITE` | `none` | Stops sending from a mailbox |
| `outreach.mailbox_resume` | `DANGER` | `confirm`. Agents never | Starts sending again. After a self-pause only the person whose mailbox it is or an organization owner may call it, and the cap comes back one step lower |
| `outreach.sequence_list`, `outreach.sequence_get` | `READ` | `none` | Sequences with steps, people, states and results |
| `outreach.sequence_create`, `outreach.sequence_update` | `WRITE` | `none` | Makes or changes a sequence in Draft |
| `outreach.sequence_enroll`, `outreach.sequence_remove` | `WRITE` | `none` | Adds people in Draft. Removes a person at any time |
| `outreach.sequence_preview` | `READ` | `none` | The sending plan, every message, the checks, the payload and its fingerprint |
| `outreach.sequence_start` | `DANGER` | `person` | Asks for the release of the previewed payload. It answers `released` with `released_under` when the sequence is inside an active standing approval of kind `email_first` (§6.7), and `pending_approval` otherwise |
| `outreach.sequence_pause` | `WRITE` | `none` | Pauses a running sequence |
| `outreach.sequence_resume` | `DANGER` | `confirm` | Resumes inside the same release. Refused if the dates no longer fit |
| `outreach.sequence_stop` | `DANGER` | `confirm` | Ends a sequence and cancels its unsent steps |
| `outreach.sequence_delete` | `DANGER` | `confirm` | Deletes a sequence that was never released |
| `outreach.note_send` | `DANGER` | `person` | Asks for the release of a single note: one email to one person (§6.6). It answers `released` with `released_under` when covered by an active standing approval matching the lead's kind (§6.6, 20 §8), and `pending_approval` otherwise |
| `thread.list`, `thread.get` | `READ` | `none` | Threads by kind, and one thread with each message as data |
| `thread.kind_set` | `WRITE` | `none` | A person sets or corrects the kind of a reply |
| `thread.reply_draft` | `WRITE` | `none` | Starts or saves a drafted answer, through the checks |
| `thread.reply_send` | `DANGER` | `person` | Asks for the release of one answer. It answers `released` with `released_under` when a standing approval of kind `email_answer` names the kind of reply (§8.5), and `pending_approval` otherwise |
| `thread.close` | `WRITE` | `none` | Marks a thread as needing nothing more |
| `suppression.list`, `suppression.check` | `READ` | `none` | The list, and whether an address or domain is on it |
| `suppression.add`, `suppression.import` | `WRITE` | `none` | Adds entries, applied at once |
| `suppression.remove` | `DANGER` | `confirm`. Agents never | Lifts an entry, with a typed reason, within the rule of §7. An admin only |
| `standing.list`, `standing.get`, `standing.release_list` | `READ` | `none` | Standing approvals with their scope, caps, state and trip, and what left under one: the waves, the people, the answers |
| `standing.preview` | `READ` | `none` | What would leave under a scope in the next 14 days, with three example emails to three real people |
| `standing.propose` | `WRITE` | `none` | Proposes a standing approval. The supervisor calls it when a person has approved the same kind of sequence as written several times |
| `standing.give`, `standing.renew`, `standing.resume` | `DANGER` | `confirm`. Agents never | Gives one, renews it with a new end date, or resumes it after a pause or a trip. Whoever may approve by the approver rule (D45) |
| `standing.decline` | `WRITE` | `none`. Agents never | Declines a proposal |
| `standing.tighten`, `standing.pause`, `standing.end` | `WRITE` | `none` | Lowers caps, brings the end forward or adds a hold. Pauses one. Ends one. Any caller may make a standing approval stricter or stop it |
| `account.code_source_set` | `DANGER` | `confirm`. Agents never | Sets where an account's sign-in codes come from: `none`, `authenticator`, `mailbox_rule`, or both (§4.5). An admin only |

Connecting a mailbox and giving an approval are named exceptions to parity (D34). Resuming a
mailbox and lifting a do-not-contact entry are two more, **Decided (D63)** in chapter 20 §6: an agent
may pause a mailbox and add an entry, and may never undo either. The same shape holds for a
standing approval: any caller may make one stricter or stop it, and only a person may give,
widen, renew or resume one. The workflow tool `superseo_release_request` covers
`outreach.sequence_start`, `outreach.note_send` and `thread.reply_send`. It answers
`released` with `released_under` when the item is inside an active standing approval and
the text is the platform's or a member's, and `pending_approval` otherwise, as before. Text
that the coding agent supplied itself always gets `pending_approval`. `superseo_watch`
carries "a lead replied" and "a mailbox paused itself".

## 15. Guardrails specific to this engine

The eight checks of [03-agents.md](03-agents.md) §5 run on every step and every answer. For
mail they mean:

| Check | For mail |
|---|---|
| Text tier | By kind of lead (§6.2). For an assisted draft the person's rewrite is required |
| Fact sheet | Every claim about the product is on the sheet. Every claim about the recipient rests on a `lead_facts` row, shown beside it |
| Never say | As everywhere. A customer is named only within their `reference_permission` |
| Mechanical rules | The word limit. No "Re:" on a first message. A sender name that is a person. No hidden text. Plain text, one link. The opt-out line is present. No attachment in step 1. Nothing offered for a review |
| Rulebook | The entry for the kind of lead: how many messages, how far apart |
| Pacing | The mailbox's cap, two people per lead, one sequence per person, 90 days before writing again |
| Near duplicate | The variable line must differ between people unless the same fact is true of both. The text must differ from what this person was sent before |
| Reviewer | A clean-context read of the steps and a sample of lines |

A release under a standing approval needs more than the eight: the second reader must agree
(§6.7). It is not a ninth check, and screens say "8 of 8, and the second reader agreed".

And these, which no setting removes:

- Nothing is sent unless a person approved it: that exact sequence, answer or note, or a
  standing approval whose scope the email is inside (D59). The sender refuses any message
  whose hash is not part of an approval.
- A standing approval never overrides a check, the mailbox's cap and ramp, a self-pause, a
  breakpoint or the do-not-contact list ([28-running-alone.md](28-running-alone.md) §9). No
  agent gives, widens, renews or resumes one.
- An answer to a complaint or a hostile message, and any text that a coding
  agent supplied always wait for a yes for that item (a single note follows the same
  standing-approval rules as §6.6 and §14).
- The do-not-contact list is checked at four points (§7), and nothing overrides it.
- No agent resumes a mailbox or lifts a do-not-contact entry. A mailbox that paused itself
  is resumed by the person whose mailbox it is or by an organization owner, and an entry is
  lifted by an admin (§4.4, §7).
- No tracking pixel, no rewritten link, no warm-up pool, no second mailbox to send more.
- The sender says who they are and which organization they write for.
- A session that reads mail cannot send, and outside text cannot trigger an action
  ([03-agents.md](03-agents.md) §7).
- Mail content is never used for shared knowledge or shared models
  ([02-data-model.md](02-data-model.md) §5). A lesson from outreach is built from counts.
- The switches that stop everything: the organization's "pause all outbound work" on Control,
  and the platform's "all outbound sending" in the admin app. Both stop releases under a
  standing approval too.
- A sign-in code in the mailbox is read only by the fixed rule of §4.5, with no model. No
  agent and no screen sees it.

## 16. Differences by product type

| Product type | Leads | Shape of outreach |
|---|---|---|
| Store apps | Creators, reviewers, editors | Single pitches (§11). No buyers |
| Browser extensions | The same, and writers who cover tools for the people it serves | Single pitches |
| Desktop software and plugins | Editors of sites and channels for that craft | Single pitches, with a download or a licence to try |
| Open source | Curators, editors of developer newsletters that take submissions | Their submission route first. Maintainers and contributors never by sequence |
| Security and office appliances | Buyers, and partners as a second pipeline | Sequences of up to three. The conversation's steps include the security review. Reference permission is recorded |
| Business platforms | Buyers | Sequences of up to three to small, checked lists |

For the first three products:

| Product | What this engine does |
|---|---|
| MrFix | The main user of sequences. The campaign "Nordic studios, first touch" writes to 38 people at small studios in three steps, starting at most 12 new people a day, each person's steps spread over 9 days. The traits are checkable on a studio's own site: size, the kind of work, a named QA lead or partner. The goal outcome is a demo booked. Those 38 are wave one. Wave two waits for Dana's yes, and the supervisor proposed a standing approval for the waves after it (§6.7) |
| Pad | No sequences to buyers. The campaign "Artists without a pen display" holds pitches to small drawing channels and to editors of independent-app columns. Pad is free, so no access code is needed, and the gate is the press page |
| hopsesh | Almost none by mail. Curated lists are pull requests, and developer newsletters are written to only where they ask for submissions. The Inbox still handles anyone who writes in after the 0.9 launch |

## 17. What goes wrong

| What happens | What the platform does |
|---|---|
| Google ends the grant, for example after a password change | "Reconnect needed". Sending stops and places are kept. After the reconnect, sending goes on at the same cap, with no catching up |
| A push notice is lost | The 10-minute poll finds the reply. Before every send the thread is read again, so a late reply still stops the next step |
| A reply arrives from a colleague's address | It answers one of our messages, so it is matched by its headers. The colleague is added to the lead, and everyone at that lead stops |
| A reply cannot be matched to any thread | Its body is not read (§4.1). It stays in Gmail for the person |
| The person does not approve | The request is a `needs_you` notice: in every digest while it waits, with one nudge 24 hours before it expires. At 7 days it expires, the sequence returns to Draft, and the dates are planned again on the next request. It is never approved by default. Every other product and surface goes on meanwhile |
| Nobody is there for days | Waves inside a standing approval start, inside the caps. Answers its scope names go out. Replies that need the person wait in the Inbox, and those people get no further step. Main says until when email runs alone and what stops first |
| A wave fails a check, or the second reader disagrees | The wave becomes an ordinary request, and says why. The standing approval goes on for the next wave. Three in a row pause it (`sent_back`) |
| The mailbox pauses itself | §4.4. Every standing approval that sends from it pauses too (`mail_health`), and a `stop` notice goes at once to the mailbox's owner and to the organization's owners (28 §8.2). Neither is resumed by default. The mailbox is resumed by its owner or by an organization owner, and each standing approval by whoever may approve |
| A reply to a wave that left by itself is a complaint | Do-not-contact at once, and the sequence it came from pauses, as always. The standing approval that released it pauses too (`complaint`), and a `stop` notice goes out. No answer is drafted for it without the person |
| A standing approval reaches its end date | It ends. The person was told 3 days before, and it is never renewed by default. Waves already running finish inside their own dates, which never pass that end. The next wave is a request again |
| No code arrives in the mailbox for the rule of §4.5 | After 10 minutes the browser session raises a hand-off. Nobody takes it in 60 minutes: the session closes, the task is tried again later, at most 3 times, then it waits |
| The text was changed after the request | The fingerprint differs, the request is withdrawn, and a new one is needed |
| A person on the list unsubscribes between approval and sending | They are skipped and counted. Removing needs no new approval |
| The worker was down for a day | Missed sends move to the next sending day inside the cap. Sends that would fall after `not_after` are dropped and reported |
| Gmail refuses a send | Temporary: tried again with growing waits, three times. Over the limit: the mailbox pauses itself and cannot be resumed for a day. A policy block: the mailbox pauses and the person is told which message |
| The Sorter is unsure | "Needs your reading". The sequence is already stopped for that person |
| A reply tries to instruct the agent | It is data. The Sorter can only return a kind, and the action per kind is fixed |
| A lead asks something the fact sheet cannot answer | No answer is drafted. The supervisor asks the person in a chat, as a `needs_you` notice, and the new fact needs the person's confirmation. No fact is ever confirmed by default (D61), so this one answer waits. Nothing else does |
| A fact about a lead turned out wrong | The person removes the fact. Every unsent message that rests on it is held and the sequence returns to Draft |
| The budget for model calls is spent | Finding and drafting stop and say so. Sending what was released goes on, since it uses no model. Sorting goes on too: a reserve of 5% of the organization's day is kept for the Sorter and the checks ([23-guardrail-catalog.md](23-guardrail-catalog.md) §16). An opt-out never waits for a budget: it is applied by rule. The opt-out link uses no model, and what follows a reply sorted as Unsubscribe is fixed (§7, §8.1) |
| The budget of a standing approval is spent | It pauses itself (`budget`) and a `stop` notice goes out. No new wave is found or written. Waves already running go on, since sending uses no model. A larger budget is a wider scope, so it is a new standing approval for a person to give |
| Nobody replies to a whole sequence | A fact, not a failure. The Analyst counts it as one mechanism that did not fire and proposes a revision: another audience or another first line, never more volume |
| The platform's kill switch is on | No mail leaves any organization. Sequences are Held and resume with their places |

## 18. Build order

This is phase 4 of [06-phases.md](06-phases.md) §2. It is done when one small list that a
person reviewed was mailed and the replies were handled.

| Step | Contents |
|---|---|
| Before phase 4 | Test 1: can a personal Google app hold the reading scope? The answer picks the app type in §4.1 |
| 4a | The Gmail connector, `mailboxes`, the sending checks, the ramp, the do-not-contact list and its public opt-out route, Mailboxes. The fixed rule that reads a sign-in code (§4.5) is built with the connector, and is first used by the signed-in browser of phase 5 |
| 4b | The audience fields, finding and qualifying with `outreach.qualify`, `lead_people` and `lead_facts`, Leads and LeadDetail |
| 4c | Sequences, the preview, the release bound to the payload, the send job, Sequences, SequenceDetail and ApprovalDetail for a sequence. Then the kind `email_first`: the audience rule, waves, and the release step's conditions (§6.7). Standing approvals themselves, the second reader and the notices exist since phase 2 |
| 4d | The sync, the header rules, the Sorter, answers, Inbox. Then the kind `email_answer` and the `complaint` trip (§8.5) |
| 4e | The levels that pause, the `mail_health` trip, the `stop` notice of a paused mailbox, PhoneInbox and PhoneReply |
| Phase 7 | AdminAbuse, and the platform's switch for all outbound sending |
| Phase 8 | Lessons from outreach counts ([16-knowledge-and-learning.md](16-knowledge-and-learning.md)) |
| Phase 9 | Google's review of the reading scope, or the self-hosted route with the customer's own Google client. Mailboxes at other providers through the same connector interface |

Two things are **Assumed** and are tested in phase 4 on MrFix: that the counts in §4.4 pause
neither too early nor too late, and that the share of opt-outs marked `maybe_automatic` is
small enough to keep "opening the link applies it".
