# A mailbox pauses itself

## When this applies

A page to you, and a `stop` notice to the person whose mailbox it is and to the owners. Mailboxes says which level was reached:

| Reason | Level |
|---|---|
| Hard bounces | Two in a day, three in 7 days, or over 2% of the last 7 days once 100 were sent |
| Complaints | Two in 30 days |
| A policy block | The first one from the receiving side |
| Google's spam rate | 0.3% |
| "Reconnect needed" | The token does not count any more. It is no fault of the mail |

## What the platform does by itself

- Sending from that mailbox stops, and its sequences wait. A standing approval that sends from it pauses too (`mail_health`).
- Replies are still read and sorted, and opt-outs are still applied.
- A mailbox is **never** resumed by default, and no agent can resume one.

## What you do

1. Open Mailboxes and read the reason and the messages behind it.
2. By the reason:

   | | |
   |---|---|
   | Bounces | The list was not checked. Take the bad addresses out, and have the rest of the list checked before anything goes to it again |
   | A complaint | The address is on the do-not-contact list already. Read what was sent to that person, and why they were on the list. End the sequence if others would say the same |
   | A policy block | Look at the mail authentication of the domain on Mailboxes: all three records have to pass. **Do not resume on the same day** |
   | Google's spam rate | As a policy block. Send less, and only to people who expect it, until the rate has been down for a week |
   | Reconnect needed | The person reconnects on Connections |

3. Is it more than one mailbox? **Server.** Then the fault is in what is sent, or in us, and all sending of that organization stops first:

   ```
   docker compose run --rm ops read abuse.list
   docker compose run --rm ops call abuse.sending_suspend --org_id <id> --reason '<why>' --confirm
   ```

4. When the cause is gone, resume on Mailboxes. Only the person whose mailbox it is, or an owner of the organization, can. The daily cap comes
   back one step lower and climbs again by itself.
5. The standing approval that paused with it is resumed apart, on its own page, by a person who may approve.

## It is over when

The mailbox is resumed, and a day has passed under every level of the table. A stop of step 3 is lifted by hand:

```
docker compose run --rm ops call abuse.sending_resume --org_id <id> --reason '<what was mended>' --confirm
```
