# A browser session hangs

## When this applies

- A session on Accounts shows no progress. A task does not end.
- The alert that three sessions were closed for no progress in an hour, or that one waits over 2 hours for a place in the cloud.

## What the platform does by itself

- After 3 minutes without progress the session is closed. The profile is written back by its rule, the lock of the account is given
  back, and the task is tried once more, later.
- At a code from an authenticator or the connected mailbox, the broker enters it, where the account has that set.
- **At a CAPTCHA, a code by SMS, a device that has to agree or a passkey it does not hang: it waits for you.** A `stop` notice goes out at once, and again
  after 5 and 20 minutes. After 60 minutes the session is closed and the task is tried again, three times at most. Then it
  waits for a person, and reminds after 1 hour, after 4 hours, and then once a day.

## What you do

1. On Accounts look whether it is a hand-off. Then open it, take over, do the one step, and hand it back.
2. Otherwise watch the recording to its last action.

   | You see | Do |
   |---|---|
   | The page looks other than the steps expect | The task fails honestly. Report the place on VenueDetail: its rule in the rulebook needs a change |
   | The session does not close | "Stop the session" (`browser.session_close`). Then look on Accounts that the lock of the account is free |
   | "Needs sign-in", or a profile that is marked stale | Sign in again through the live view |
   | The same place hangs again and again | Set the place to By hand, on VenueDetail |

3. **All sessions in the cloud hang.** **Server.** Is the broker healthy, and does it have memory?

   ```
   docker compose ps broker
   docker stats --no-stream
   journalctl CONTAINER_NAME=superseo-broker-1 -o cat --since -1h | tail -n 50
   docker compose restart broker
   ```

   A restart lets the sessions end first, for 5 minutes at most, and writes their profiles back.
4. **They wait for a place**: two at once is what the server can carry. End one that is not needed. More places need more memory, 1 GB for each:
   `BROKER_MAX_SESSIONS` in `/opt/superseo/infra/.env`, and then `docker compose up --detach --no-deps broker`.
5. **To stop all of it at once:**

   ```
   docker compose run --rm ops call kill.browser --on --reason '<why>' --confirm
   docker compose run --rm ops call kill.browser --on false --reason 'Mended' --confirm
   ```

## It is over when

The lock is free, and the next session of that account ends well.
