# Group `phone`: the phone app

Folder `mockups/screens/phone/`. Page `phone`, row `The phone app`, shell `phone`
(390 x 844, fixed: nothing may overflow). The phone is for the daily queue, approvals,
hand-off alerts, replies and a condensed live status. No graphs wider than the screen, no
run timeline. Touch targets are at least 44px. No fake status bar and no device frame.

| name | title | order | phtab |
|---|---|---|---|
| PhoneToday | Phone: today | 1 | today |
| PhoneApproval | Phone: one approval | 2 | approvals |
| PhoneHandoff | Phone: a hand-off | 3 | |
| PhonePostByHand | Phone: post by hand | 4 | today |
| PhoneInbox | Phone: inbox | 5 | inbox |
| PhoneReply | Phone: reply to a lead | 6 | inbox |
| PhoneStatus | Phone: status | 7 | status |
| PhoneNotifications | Phone: notifications | 8 | |

## PhoneToday
The daily queue, condensed: what needs the person, with time estimates, in the same three
groups as on the web.

## PhoneApproval
One approval: the exact payload (scrolls inside its own box), the route, the checks, the
fingerprint. Approve, which asks for the phone's own unlock, and Send back.

## PhoneHandoff
A hand-off alert: a browser session needs a sign-in code. What happened, a small live view
(`.placeholder`), a field to type the code into the page, Hand back, and the note that the
agent never reads codes.

## PhonePostByHand
A by-hand task: the points to make, the place's rules in two lines, Open the thread, and
"I posted it" with a field for the address.

## PhoneInbox
Replies, by kind.

## PhoneReply
A reply from an interested lead: their words in `.voice`, the suggested answer, Approve and
send, Edit.

## PhoneStatus
A condensed live status: which agents work now, what was spent today, what went out, what
waits.

## PhoneNotifications
The notification list: an approval waits, a hand-off waits, a lead replied, a mailbox paused
itself.
