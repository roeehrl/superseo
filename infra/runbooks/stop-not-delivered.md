# A `stop` notice was not delivered

## When this applies

- The page "a stop reached nobody", or that push by Expo and by the web have both failed for 15 minutes.
- On Notifications, or in `notification.delivery_list`, a notice shows neither push nor email as delivered.

## What the platform does by itself

- Each channel is tried again with longer waits. The notice in the app is there whatever happens.
- After 4 hours without an act the notice goes to the backup person, after 24 hours to every owner.
- **What stopped stays stopped.** Nothing leaves because a notice failed.

## What you do

1. **Reach the person another way, now.** While you are the only operator, that person may be you: open the app and read what stopped.
2. Which channel failed? **Server:**

   ```
   docker compose run --rm ops read worker.list
   docker compose run --rm ops read job.list --kind notify.send
   docker compose run --rm ops read job.list --state failed --queue notify
   ```

3. By the channel:

   | | |
   |---|---|
   | Nothing leaves at all | The worker or its queue: [A queue backs up](queue-backs-up.md) |
   | Email | [The platform's own mail is down](platform-mail-down.md) |
   | Push, one person | The phone gave the app a new token, or the app was removed. The person opens Notifications and allows push again |
   | Push, everybody | The token of Expo: make a new one there, and on the **Mac** `infra/secrets/secrets.sh put push_token`. If it is Android alone, the key of Firebase at Expo |
   | Pushover, which is how you are paged | `infra/secrets/secrets.sh put pushover_token`, then try a page as in part 11 of [FIRST-SETUP.md](../FIRST-SETUP.md) |

4. **A person has no channel left.** The switches cannot take the last one away from a `stop`, so it is the address: on their profile, or one that
   bounced. They correct it there, and set a backup person in Settings.

## It is over when

The notice shows as delivered and somebody acted on it, or chose "Leave it until". Then "Send a test" on Notifications arrives on each
device of that person.
