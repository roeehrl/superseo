# A data provider is down, or a connection lost its health

## When this applies

- Connections shows "lost health", or the person got a `stop` notice that a connection or a sign-in is lost.
- The jobs that collect from one source fail. Its numbers stay at an old date.
- The alert "not collected" for a source that forgets.

## What the platform does by itself

- The collector tries again with longer waits, five times in a day, and then waits for the next day's run.
- Numbers keep their last date, and the pages show that date. Nothing is estimated.
- Tasks that need the connection wait. A connection that will lapse on a known day was the first stop of "Runs alone until" before.

## What you do

1. Is it one connection, or everyone's? **Server.** `failed` jobs of one kind across organizations are the provider:

   ```
   docker compose run --rm ops read job.list --state failed --queue collect
   docker compose run --rm ops read connector.list --limit 100
   ```

2. **One connection.** On Connections press "Check". When access was taken back or has ended, the person who connected it presses "Reconnect". No
   agent can do that, on purpose. Google connections that end after 7 days mean that the Google app is still at "Testing": see part 1.5 of
   [FIRST-SETUP.md](../FIRST-SETUP.md).
3. **The platform's own application** is refused everywhere: its secret ended or was changed. Make a new one at the provider, and set it on
   Connectors in the admin app, all its parts together.
4. **The provider is down.** Wait. If its errors cost quota or reputation, turn the connector off, with its id of `connector.list`:

   ```
   docker compose run --rm ops call connector.disable --connector_id <id> --reason '<why>' --confirm
   docker compose run --rm ops call connector.enable --connector_id <id> --reason 'It answers again' --confirm
   ```

5. **A source that forgets** does not wait. GitHub keeps its traffic for 14 days. From the tenth day on, copy the numbers by hand from the
   repository's page, Insights, Traffic.

## It is over when

"Check" on Connections is green, no job of that source is failed, and the days that were missed have numbers. A job that gave up is tried
again with its id:

```
docker compose run --rm ops call job.retry --job_id <id>
```
