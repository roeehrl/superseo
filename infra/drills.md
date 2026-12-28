# Drills

The drills of chapter 26 section 14, run against the real stack on the schedule below. Each drill names the commands,
what must be seen, and how to put the stack back.

- **Mac** means your own machine, in the folder of this repository.
- **Server** means `ssh superseo`, in `/opt/superseo/infra`.
- After every drill, record the date, how long it took, what failed, and what changed. Any platform fault becomes a test
  before it is fixed.

| Drill | When |
|---|---|
| [Restore](#1-restore) | Monthly (first Monday) |
| [Full rebuild](#2-full-rebuild) | Before phase 2, then twice a year (timed against 2 hours) |
| [Going back](#3-going-back) | Once in each phase |
| [A provider is gone](#4-a-provider-is-gone) | Before phase 2 |
| [The kill switches](#5-the-kill-switches) | Before phase 4 |
| [Restore, then reconcile](#6-restore-then-reconcile) | Before phase 4 |
| [The mail service is down](#7-the-mail-service-is-down) | Before phase 2 is called done |
| [Three days alone](#8-three-days-alone) | In phase 2, and again in each phase that adds a kind of standing approval |
| [The runner is offline](#9-the-runner-is-offline) | In phase 5 |
| [Changing a key](#10-changing-a-key) | In phase 5 |
| [Load](#11-load) | In phase 5 |
| [Point-in-time restore](#12-point-in-time-restore) | Quarterly (and before inviting a second organization) |

## 1. Restore

**When:** Monthly, on the first Monday. An alert fires when no drill has passed in 35 days.

**Mac:**

```sh
infra/restore-drill.sh --list
infra/restore-drill.sh
```

Provide the master key from the password manager when prompted (or pass `SUPERSEO_MASTER_KEY=<file>`).

**Must be seen:**

- The backup checksum matches its manifest.
- Migration number and row counts match the manifest.
- Every table in the table-to-shape map has forced row-level security policies.
- The master key opens an encrypted secret from the restored database.
- The newest day's audit hash matches the stored hash in R2.
- The final line reads `PASSED in <n> seconds: <name>`.

**Put back:** The script deletes its scratch database, network, and temporary directory automatically. Confirm
`docker ps -a --filter name=superseo-drill-` prints nothing.

## 2. Full rebuild

**When:** Before phase 2, then twice a year. Target: under 2 hours from empty server to live traffic.

**Do:** Follow [rebuild.md](rebuild.md) on a fresh temporary server (with a separate hostname or staging DNS before
switching production), timing from server creation to a passing smoke test and `restore.reconcile`.

**Must be seen:**

- `infra/deploy.sh --status` reports every service healthy.
- `infra/test/smoke.sh` prints `yes` on every required line.
- Sending remains `OUTBOUND=off` until `infra/backup/restore.sh --sending-on` is run.
- Total elapsed time is under 2 hours.

**Put back:** When rehearsing without replacing the live server, delete the temporary server, volume, and temporary DNS
records in Hetzner and your DNS host.

## 3. Going back

**When:** Once in each phase.

**Mac:**

```sh
infra/deploy.sh --status
infra/deploy.sh --rollback
infra/deploy.sh --status
infra/deploy.sh <current-commit>
```

**Must be seen:**

- `--rollback` restores the previous commit's digests without re-running forward migrations.
- `infra/test/smoke.sh` passes on the previous release.
- Re-deploying `<current-commit>` brings the current release back healthy with smoke tests green.

**Put back:** Ending on `<current-commit>` restores the normal state. Confirm `infra/deploy.sh --status` shows it as
`live`.

## 4. A provider is gone

**When:** Before phase 2.

**Server:**

```sh
docker compose run --rm ops call provider.disable --provider gemini --reason 'Drill: provider gone' --confirm
docker compose run --rm ops read provider.list
```

Run an hour of ordinary work (drafting, checks, searches).

**Must be seen:**

- Fallback routes shift calls to the remaining enabled provider without dropping tasks.
- Alerts fire as expected (`PairMarkedDown` / `FallbackOften` if thresholds are crossed) and name the runbook
  `infra/runbooks/model-provider-down.md`.
- No standing approval releases unreviewed content with only one provider available.

**Put back:**

```sh
docker compose run --rm ops call provider.enable --provider gemini --reason 'Drill complete' --confirm
docker compose run --rm ops call provider.check --provider gemini
```

Confirm `provider.list` shows both providers enabled and passing.

## 5. The kill switches

**When:** Before phase 4.

**Do:** Queue an approved test email to a second mailbox you own (and from phase 2 onward, also release an item under a
standing approval that is still inside its hold window).

**Server (soft switch):**

```sh
docker compose run --rm ops call kill.outbound --on --reason 'Drill: kill switches' --confirm
```

**Mac (hard switch, bypasses API/DB):**

```sh
infra/deploy.sh --switch OUTBOUND off
```

Also exercise `kill.org_agents`, `kill.browser`, `AGENTS off`, and `MCP off`.

**Must be seen:**

- Neither the queued approved message nor the held standing-approval item leaves while the switch is active.
- `ops read kill.list` reflects each active soft switch.
- Hard switches survive container restarts (`docker compose restart worker`).

**Put back:**

```sh
docker compose run --rm ops call kill.outbound --on false --reason 'Drill complete' --confirm
docker compose run --rm ops call kill.org_agents --org_id <org-id> --on false --reason 'Drill complete' --confirm
docker compose run --rm ops call kill.browser --on false --reason 'Drill complete' --confirm
```

And from **Mac:**

```sh
infra/deploy.sh --switch OUTBOUND on
infra/deploy.sh --switch AGENTS on
infra/deploy.sh --switch MCP on
```

Confirm the held test message leaves once and `kill.list` shows all drill switches off.

## 6. Restore, then reconcile

**When:** Before phase 4.

**Do:** Take a backup (`ssh superseo 'systemctl start superseo-backup.service'`), then send one test message to your
own second mailbox. Restore that earlier backup onto an isolated staging stack (never over live data without intent)
using `infra/backup/restore.sh`.

**Must be seen:**

- Immediately after restore, `OUTBOUND` is `off` and cannot be switched on via `deploy.sh --switch OUTBOUND on` until
  reconciliation runs.
- `restore.reconcile` pauses every `active` standing approval and marks the already-sent test message as sent so it is
  not sent a second time.
- No duplicate email arrives in the second mailbox.

**Put back:** Resume approved standing approvals deliberately after inspecting them. On a staging rehearsal stack, tear
down the temporary stack after recording results.

## 7. The mail service is down

**When:** Before phase 2 is called done.

**Do:** Ensure push and the web/mobile app are signed in for the owner. Temporarily make Brevo unreachable from the
worker (for example, test with an invalid `mail_key` rotated only for the drill, or block outbound SMTP/API briefly on
the worker in a staging stack), then raise a `stop` notice with a test standing approval of the owner's.

**Must be seen:**

- The `stop` notice reaches the owner in the app and by push immediately.
- The failed email is recorded as a failed row in `notification_deliveries`.
- `PlatformMailDown` / `StopChannelFailed` alerts fire when thresholds are met.
- Once mail reachability is restored, the pending email is delivered exactly once.

**Put back:** Restore the valid `mail_key` with `infra/secrets/secrets.sh put mail_key` (or remove the temporary block),
confirm `infra/test/smoke.sh` reports `Mail: the mail service takes the key`, and verify the owner received the retry.

## 8. Three days alone

**When:** In phase 2, and again in each phase that adds a kind of standing approval.

**Do:** Grant one narrowly scoped standing approval for a test channel/account. Do not open the app for three days. On
day 2, remove one released post by hand at the external site.

**Must be seen:**

- The standing approval detects the manual removal and pauses itself.
- A `stop` notice reaches the owner's phone (push) and mailbox (email).
- After day 3, the weekly review lists every item that left, and nothing left outside the approval's scope.

**Put back:** Review the paused standing approval, archive or resume it intentionally, and record any discrepancy as a
test case.

## 9. The runner is offline

**When:** In phase 5.

**Do:** Disconnect the Mac mini runner from the network (or stop it with `limactl shell superseo sudo superseo-runner
stop`) for one hour while one account has a cloud profile and another is set to "Runner only".

**Must be seen:**

- After 5 minutes (and `RunnerOffline` alert at 15 minutes), accounts with a cloud profile fall back to the cloud broker
  and complete one signed-in read.
- Accounts set to "Runner only" wait without failing or switching to the cloud.
- After reconnecting the Mac mini, the next session runs on the runner again.

**Put back:**

```sh
limactl shell superseo sudo superseo-runner start
limactl shell superseo sudo superseo-runner status
```

Confirm the runner shows online in Accounts.

## 10. Changing a key

**When:** In phase 5.

**Mac:**

```sh
infra/secrets/secrets.sh change pass_signing_key
```

Run browser sessions on both the cloud broker and the Mac mini runner while both keys are valid. After an hour (once no
pass signed by the old key remains):

```sh
infra/secrets/secrets.sh finish pass_signing_key
infra/secrets/secrets.sh save
```

**Must be seen:**

- Both keys are accepted during the overlap window.
- No cloud or runner browser session fails during or after the rotation.
- After `finish`, only the new key remains in `pass_signing_key` and `BROKER_PASS_KEYS`.

**Put back:** Store the updated `superseo-secrets-<date>.tar.age` archive and delete the local copy.

## 11. Load

**When:** In phase 5.

**Do:** Start the first learning run of three products at the same time while two browser sessions run in parallel.
Monitor container memory on the server and in Grafana.

**Server:**

```sh
docker stats --no-stream
```

**Must be seen:**

- All three learning runs and both browser sessions complete cleanly.
- No container hits its `mem_limit` from `infra/compose.yml` or triggers `KilledForMemory` (`api`: 640 MB, `admin-api`:
  256 MB, `worker`: 1280 MB, `broker`: 2 GB, `postgres`: 1536 MB, `redis`: 192 MB, `searxng`: 256 MB, `caddy`: 128 MB).

**Put back:** Pause or remove the temporary load-test products if created specifically for the drill.

## 12. Point-in-time restore

**When:** Quarterly, and before inviting a second organization (see [runbooks/second-organization.md](runbooks/second-organization.md)).

**Do:** Rehearse continuous WAL replay (`infra/compose.wal.yml`), physical base backups, timestamp-targeted recovery, and single-organization export restore:

1. **Physical base backup (schedule daily or weekly on the server when `compose.wal.yml` is enabled):**

   ```sh
   docker compose run --rm --no-deps backup backup base-make
   ```

   If `pg_hba.conf` does not yet allow `host replication superseo_backup` on the internal `data` network, capture `start_wal` first and pipe `pg_basebackup`:

   ```sh
   START_WAL="$(docker compose exec -T postgres psql --username=postgres --dbname=superseo --no-align --tuples-only --command 'select pg_walfile_name(pg_current_wal_lsn());')"
   docker compose exec -T postgres pg_basebackup --username=postgres --format=tar --wal-method=fetch --checkpoint=fast --pgdata=- \
     | docker compose run --rm --no-deps -T backup backup base-make --from-stdin --start-wal "$START_WAL"
   ```

2. **Automated PITR drill (Mac / Docker):**

   ```sh
   infra/test/pitr-drill.sh
   ```

3. **Point-in-time restore to a target UTC timestamp (Mac → server):**

   ```sh
   infra/backup/restore.sh --to <ISO-UTC>
   ```

   Keep `OUTBOUND=off` until `restore.reconcile` runs and paused standing approvals have been reviewed, then run `infra/backup/restore.sh --sending-on` (and `--drop-old` once satisfied).

4. **Single-organization export restore drill (Mac / Docker):**

   ```sh
   infra/restore-drill.sh --org-export <file>
   ```

**Must be seen:**

- `backup base-make` uploads the encrypted base archive and manifest under `base/` with a recorded `start_wal`.
- `infra/test/pitr-drill.sh` replays WAL up to the target timestamp and passes both unmigrated and `pg_constraint`-backed org-export integrity checks.
- `infra/backup/restore.sh --to <ISO-UTC>` restores the database to `<ISO-UTC>`, removes `wal_restore` and clears recovery settings after reconciliation, and leaves `OUTBOUND=off` until `--sending-on`.
- `infra/restore-drill.sh --org-export <file>` runs migrations on an isolated scratch database, validates the single-organization export against the real schema and `pg_constraint` foreign keys without affecting other organizations, and removes its scratch containers afterward.

**Put back:** Confirm `docker ps -a --filter name=superseo-drill-` prints nothing. On a live stack, only enable sending with `infra/backup/restore.sh --sending-on` after reconciliation.
