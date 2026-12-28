# What changes when a second organization joins

Chapter 25 section 14. The organizations are kept apart from the first day, so nothing is rebuilt. This is what is added, in an order that works.
**All of it comes before the lawyer's audit, and the audit comes before the first customer who is not you.**

## Before you invite them

| | Now | With a second organization | How |
|---|---|---|---|
| **A staging stack** | One stack | Each release runs there first, with its own database and no real mailbox | A second, small server by [FIRST-SETUP.md](../FIRST-SETUP.md), with other names, buckets and keys. A Host of its own in `~/.ssh/config`, and then `SUPERSEO_SERVER=superseo-staging infra/deploy.sh <commit>` |
| **The size of the server** | 4 cores, 8 GB | 8 cores and 16 GB, or the database on its own server | Hetzner's console, "Rescale", with the server off. Then `WORKER_JOBS` and `BROKER_MAX_SESSIONS` |
| **The backup** | Each night: a day is lost at worst | Continuous WAL archiving (minutes lost at worst), scheduled physical base backups, and single-organization restore drill | Add `compose.wal.yml` to `COMPOSE_FILE` in `infra/.env` (or deploy with `docker compose --file compose.yml --file compose.metrics.yml --file compose.wal.yml up --detach --wait`) for continuous age-encrypted WAL archiving to R2 (tune with `WAL_POLL_MS`, default `5000`). Schedule a physical base backup daily or weekly: `docker compose run --rm --no-deps backup backup base-make` (requires `pg_basebackup` in the app image, `REPLICATION` on `superseo_backup`, and `host replication` in `pg_hba.conf` on the internal `data` network; otherwise pipe with `START_WAL="$(docker compose exec -T postgres psql --username=postgres --dbname=superseo --no-align --tuples-only --command 'select pg_walfile_name(pg_current_wal_lsn());')"` and `docker compose exec -T postgres pg_basebackup --username=postgres --format=tar --wal-method=fetch --checkpoint=fast --pgdata=- \| docker compose run --rm --no-deps -T backup backup base-make --from-stdin --start-wal "$START_WAL"`). Point-in-time restore: `infra/backup/restore.sh --to <ISO-UTC>`. Single-organization export drill: `infra/restore-drill.sh --org-export <file>`. Rehearse with `infra/test/pitr-drill.sh` (see [../drills.md](../drills.md)) |
| **Google's review** | An app for yourself | Google verifies the app for Gmail, or the customer brings a Google client of their own | Weeks. Begin with it |
| **The other providers' reviews** | You are a tester of your own app | LinkedIn, and Meta for Threads, review the app | At each provider |
| **A second person who can be paged** | You | Someone who answers when you sleep | Pushover, and `ops call staff.invite` |
| **Tracing of requests** | None | "Which organization is slow, and where" is a question now | Add `compose.tracing.yml` to `COMPOSE_FILE` in `infra/.env` (or deploy with `docker compose --file compose.yml --file compose.metrics.yml --file compose.tracing.yml up --detach --wait`). It defaults to `http://tracing:4318` (Grafana Tempo on the internal `data` network), interpolates `${OTEL_EXPORTER_OTLP_ENDPOINT:-http://tracing:4318}` so an override endpoint in `infra/.env` is honored, and keeps distinct per-service `OTEL_SERVICE_NAME` values (`superseo-api`, `superseo-admin-api`, `superseo-worker`) so a global setting cannot collide across services |
| **The database's connections** | Direct | A pool in front of it. The settings of a caller are safe for one | Add `compose.pool.yml` to `COMPOSE_FILE` in `infra/.env` (or deploy with `docker compose --file compose.yml --file compose.metrics.yml --file compose.pool.yml up --detach --wait`). `api` and `admin-api` route through `pgbouncer:6432` via `infra/pool/rewrite-url.sh` rewriting `/tmp/database_url` (leaving mounted secret files unchanged at `postgres:5432`), while `worker` (which uses `graphile-worker` `LISTEN/NOTIFY` and multi-role `options`), `migrate`, `backup`, and `ops` stay direct to `postgres:5432`. `pgbouncer-exporter:9127` exposes pool metrics on the `data` network (not enabled by default in `infra/metrics/prometheus/prometheus.yml`; see the optional scrape snippet below) |
| **The cloud browser** | Two sessions on the server | A server of its own. The profiles move by a fresh sign-in | [../compose.broker.yml](../compose.broker.yml). Provision a dedicated host with only `broker_identity_key` and `broker_sealing_key`, set `RUNNER_ORIGIN` to the public HTTPS runner origin, apply the `DOCKER-USER` firewall rules from [FIRST-SETUP.md](../FIRST-SETUP.md) part 4, and deploy with `docker compose --file compose.broker.yml up --detach --wait` |

## With the invitation

1. **The invitation. Server:**

   ```
   docker compose run --rm ops call customer.invite --email <their address> --name '<name>' --time_zone <time zone> --plan <plan>
   docker compose run --rm ops read customer.list
   ```

2. **What you may see of them.** On AdminCustomers set the ceiling of their observability, below Full. Then look with your own eyes that no page, no answer and no export of
   the admin app shows a text of theirs.
3. **Their limits**: runs at once, browser sessions, jobs, a model budget and an allowance, on AdminCustomers. The queue takes turns between the organizations, so that one does not starve another.
4. **Signed-in work in the cloud** is a switch for each:

   ```
   docker compose run --rm ops call switch.set --key cloud_signed_in --org_id <id> --is_on --reason '<why>' --confirm
   ```

5. **Their own runner**, when they want signed-in work from their own address. Their admin enrols it. You see its health and nothing else.
6. **Their own backup person and their own wait** before something is decided by default. They set both in Settings.

## From then on

- **Alerts are two kinds.** Yours go to you. An organization's notices go to its own people. A `stop` that reached nobody pages you with the organization's name, never with its text.
- **Help** goes through "View as", with its limits. The customer sees every such session in their own AccessLog.
- **The platform's own mail** now carries everybody's notices and digests. Look at the plan at Brevo.
- **A fault is asked twice**: is it one organization, or all? `kill.org_agents` and `abuse.sending_suspend` stop one, and `kill.outbound` stops everybody.

## Optional PgBouncer Prometheus scrape

`pgbouncer-exporter:9127` is not enabled by default in `infra/metrics/prometheus/prometheus.yml`. When `compose.pool.yml` is active, add this job under `scrape_configs`:

```yaml
  - job_name: pgbouncer
    static_configs: [{ targets: ['pgbouncer-exporter:9127'] }]
```
