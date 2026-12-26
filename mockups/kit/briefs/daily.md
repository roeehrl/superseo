# Group `daily`: the daily loop

Folder `mockups/screens/daily/`. Page `daily`, row `The daily loop`, shell `app`.
`Main.html` (Today) is already done: it is order 1. Do not change it.

| name | title | order | nav | crumbs |
|---|---|---|---|---|
| Approvals | Approvals | 2 | approvals | Codonic / Approvals |
| ApprovalDetail | Approval: the exact payload | 3 | approvals | Codonic / Approvals / Email sequence |
| Draft | Draft editor | 4 | today | Codonic / MrFix / Small studios / LinkedIn post |
| Brief | Brief for a place that wants your own words | 5 | today | Codonic / hopsesh / 0.9 launch / Show HN |
| Inbox | Inbox | 6 | inbox | Codonic / Inbox |
| Calendar | Calendar | 7 | calendar | Codonic / Calendar |
| Chats | Chats | 8 | chats | Codonic / Chats |

## Approvals
The four requests that wait for a yes (the three on Today, plus one that Dana's coding agent
asked for through `superseo_release_request`, shown as `pending_approval`). For each: what goes
out, the product, the route, who asked, the fingerprint of the exact payload, the checks
summary, when it expires. Approve, Send back, Open. Tabs: Waiting, Approved, Sent back,
Expired. Below: the history of the last decisions as a table (when, what, who approved, from
where: app or phone notification, fingerprint, result). Say who may approve: any member, and
that the organization can narrow it.

## ApprovalDetail
The email sequence to 38 Nordic architecture studios, shown as exactly what will be sent.
The three steps with their text (step 1 in full, set as a real email), the wait between steps,
the stop rules (stops on any reply, on unsubscribe, on bounce). The recipients (first rows of
38, each with the public reason it was chosen). Caps and dates: at most 12 a day, 9 days,
recipients' working hours. Mailbox health. The eight checks, passed. What happens after
approval, as a timeline. The statement that the approval is bound to exactly this text and
this list, and any change needs a new approval. Who asked (the Outreach subagent under the
MrFix supervisor), what it cost, a "Show work" link to `RunDetail`. The main action: Approve
and start. Second: Send back with a note.

## Draft
The editor for one outgoing text: a LinkedIn post for MrFix. The text, large and readable.
Versions with their authors (Drafter, Reviewer's note, Dana's edit), with a compare view that
uses `.ins` and `.del`. One phrase stopped by a check (`.flagged`): a claim that is not on the
fact sheet, with the choices: remove it, or add the fact (which needs the person's
confirmation). The eight checks in order with their results. The venue card: LinkedIn, route
API, text tier Draft ok, pacing used this week. The tagged link the post will carry. A preview
of how it will look when posted. Actions: Request approval (main), Discuss this (opens
`Chats`), Show work. This screen is also built in the night theme, so use only kit variables
for colour.

## Brief
A task for Hacker News, where the text tier is Brief only: the platform writes no prose. The
person writes it. Show everything the person needs: the facts that may be used (from the fact
sheet), the structure that works there (title pattern, what the first comment covers), the
timing (the best window, with a small chart), what not to do (never ask for votes, no
marketing words, answer every comment in the first two hours), the gates (release 0.9 tagged,
README demo recorded, install line tested on three systems) with their state. An empty writing
area, "Your words", with "Check my text" that runs the checks on the person's own text. "Open
the submit page" and "I posted it" with a field for the address. What happens after: the
Listener watches the thread and queues the replies to write.

## Inbox
Replies sorted by kind: Interested, Not now, Out of office, Unsubscribe, Bounce, and replies
in communities. A list of threads on one side, the chosen thread on the other: a studio that
answered with interest. Their words in `.voice` inside `.untrusted`. The Sorter's
classification. The suggested answer, editable, with its checks. The lead's stage, and the
proposed change of stage. Approve and send (a person releases it), Edit, Not interested. Show
that an unsubscribe was applied without anyone's help.

## Calendar
Four weeks of January 2027 as a month grid (a layout, not a table), with the items of the
three products in their colours: releases, posts, sequence steps, the end of the listing
experiment, the 28-day readings. Gates and lead times shown as spans. Beside it: gates not yet
met, and the dated changes the planner tracks (Reddit's public API closing in March 2027, the
Chrome Web Store API v1 ending on 30 June 2027, the next MCP revision on 30 March 2027).

## Chats
Threads on one side (the Orchestrator, each supervisor, and one thread anchored to the
LinkedIn draft). The open thread: the MrFix supervisor asked whether the price per seat is
public. Dana answers that it is not, and to say "pricing on request". The agent acts on it and
shows its work inline: the operations it called with their effect, the two drafts it
unblocked, and the note it saved to the product's memory, which Dana can edit. A message box.
Beside it: what the thread has loaded, and that the thread is private to Dana unless shared.
