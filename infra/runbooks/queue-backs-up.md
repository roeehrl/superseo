# A queue backs up

## When this applies

The alert that the oldest waiting job is too old, or the chart of the queues on AdminOperations. The levels:

| Queue | Summary of the day | Page |
|---|---|---|
| Notices | 2 minutes | 10 minutes |
| Agent runs | 5 minutes | 30 minutes |
| Mail | 10 minutes | 60 minutes |
| Collectors | 30 minutes | 6 hours |

## What the platform does by itself

Nothing is lost: a job is in the database until it is done. An organization has at most 20 runs at once, and the others wait their turn.

## What you do

1. Which queue is it, and does the worker live? **Server:**

   ```
   docker compose run --rm ops read worker.list
   docker compose run --rm ops read job.stats --range 24h
   docker compose run --rm ops read job.list --state failed
   docker compose run --rm ops read job.list --state retrying
   ```

2. **No worker, or one that has been silent for minutes.** Look at the end of its log, and start it again, which is safe:

   ```
   journalctl CONTAINER_NAME=superseo-worker-1 -o cat --since -1h | tail -n 50
   docker compose restart worker
   ```

3. **One job fails over and over.** Read its error. Mend the cause, or cancel the job. The first line of the two says what cancelling it means:

   ```
   docker compose run --rm ops read job.get --job_id <id>
   docker compose run --rm ops call job.cancel --job_id <id>
   docker compose run --rm ops call job.cancel --job_id <id> --reason '<why>' --confirm
   ```

   A job that failed and was looked at leaves the list of what is new with
   `docker compose run --rm ops call job.ack --job_id <id> --note '<what it was>'`.
4. **The jobs wait for a provider**: [A model provider is down](model-provider-down.md), or
   [A data provider is down](data-provider-or-connection.md).
5. **A burst**, such as the first learning runs of three products. Let it drain. When memory allows (the dashboard "Platform", under 70%), let
   the worker do more at once: set `WORKER_JOBS=8` in `/opt/superseo/infra/.env`, and then:

   ```
   docker compose up --detach --no-deps worker
   ```

6. **A loop**: one agent starts run after run. Stop the agents of that organization, then read the tree of the runs on Runs:

   ```
   docker compose run --rm ops call kill.org_agents --org_id <id> --on --reason 'A loop' --confirm
   ```

## It is over when

The oldest job is younger than the first level of the table, and the alert says "ended". Agents that were stopped are let go on, when the
cause is mended:

```
docker compose run --rm ops call kill.org_agents --org_id <id> --on false --reason 'Mended' --confirm
```
