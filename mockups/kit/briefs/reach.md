# Group `reach`: conversations, placements and email outreach

Folder `mockups/screens/reach/`. Page `reach`, shell `app`.

| name | title | row | order | nav | crumbs |
|---|---|---|---|---|---|
| Opportunities | Opportunities | Conversations and placements | 1 | opportunities | Codonic / Opportunities |
| Placements | Placements | Conversations and placements | 2 | placements | Codonic / Placements |
| Leads | Leads | Email outreach | 11 | leads | Codonic / Leads |
| LeadDetail | One lead | Email outreach | 12 | leads | Codonic / Leads / Nordlys Arkitekter |
| Sequences | Sequences | Email outreach | 13 | sequences | Codonic / Sequences |
| SequenceDetail | One sequence | Email outreach | 14 | sequences | Codonic / Sequences / Nordic studios, first touch |
| Mailboxes | Mailboxes and the do-not-contact list | Email outreach | 15 | sequences | Codonic / Sequences / Mailboxes |

Read `research_notes/community_launch_playbooks.md`, `social_provider_apis.md` and
`email_outreach.md` first. "Nordlys Arkitekter" is a made-up studio: keep every lead made-up
and plainly so.

## Opportunities
The conversations the Listeners found across the three products, scored. A list (fit, how
fresh, the place, the route, the text tier, the kind: a question, a request to compare, a
complaint about another product, a launch thread), with filters. One conversation open: the
post in `.voice`, why it fits (the evidence), the risks (our account's standing there, the
pacing), and the choices: queue a task, or dismiss and say why so the Listener learns. A card
on how each network is listened to (API, browser, feeds) and what the paid reads cost. A short
explanation of the score.

## Placements
Everything that went out. A table: what, the product, where, the route, when, whether it is
live and how that was checked (the Listener saw it, or the person said so), its tagged link,
clicks, conversations. Filters. A summary by route. One row open: when it was seen live, a
`.placeholder` for the capture, the link tag. A way to record something that was posted by
hand.

## Leads
The CRM. The stages as one bar with counts (126 in all). A table of leads: the organization,
the person's role, why they fit with the evidence, the stage, the last touch, the next step.
Filters. The count on the do-not-contact list. A line on how leads are found: from public
information only.

## LeadDetail
One lead. The organization, with public facts and where each was read. The people. Why it
fits. Everything that happened, in order (emails sent, the reply, the changes of stage). The
mail thread, with their reply in `.voice`. The suggested next step. The do-not-contact
control. Notes.

## Sequences
All sequences, each with its state (waiting for approval, running, paused itself, finished),
people, steps, sent, replied, bounced, unsubscribed, and its caps. A summary of mailbox
health. The rule: a sequence is released once, with its caps and dates.

## SequenceDetail
"Nordic studios, first touch". The three steps (the text of each, the wait, the stop rules).
The sending plan as a chart: sends per day over 9 days, under the cap of 12. The 38 people and
the state of each. The results. The guards: pacing, the bounce level that pauses it by
itself, the complaint level. The release: approved by Dana, when, the fingerprint, and that
changing the text needs a new approval.

## Mailboxes
The two connected Gmail mailboxes. The sending checks (SPF, DKIM, DMARC), passed. Daily caps
and the warm-up as a chart. Bounce and complaint rates against their limits, drawn with the
limit lines. The times a mailbox paused itself and why. The do-not-contact list as a table,
with the reason for each entry. How unsubscribing works: one click, applied at once.
