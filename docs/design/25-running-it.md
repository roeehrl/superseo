# 25 — Running it

How the platform is run in its internal phase: one Hetzner server, the runner on the owner's
Mac mini, files and backups in R2 (D56). Signed-in browser sessions run on the runner and in
the cloud (D58). This chapter extends
[00-overview.md](00-overview.md) §6 and agrees with it.

The platform is built to work alone for days and to reach a person when it needs one (D59 to
D62, [28-running-alone.md](28-running-alone.md)). What that asks of the operator is here: the
notifier and the platform's own mail (§2, §4, §5), their alarms (§9), the switches that stop
a standing approval (§12), and four runbooks (§13).

Everything is **Proposed** unless a line says **Decided**. Sizes, thresholds and every figure
in the cost table are **Assumed**: starting values to be corrected by what is measured. The
numbers in brackets, such as (D56), point to the decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.

| Section | Contents |
|---|---|
| 1, 2, 3 | The shape, the services and their sizes, the Compose stack |
| 4, 5 | Addresses. Configuration, secrets and the `ops` tool |
| 6, 7 | Deploying a release. Database migrations |
| 8 | Backups and a tested restore |
| 9, 10 | Monitoring and alerts, with the notifier's health and what the operator sees of standing approvals. Logs and traces |
| 11 | What it costs each month |
| 12, 13 | The kill switches. Runbooks |
| 14 | What changes when a second organization joins |
| 15 | Build order |

## 1. The shape  (Decided, D56)

**Decided:** one Hetzner server of its own for the platform, a runner on the owner's Mac mini
for signed-in browsing, with the cloud broker as its second place so that the work goes on
when that machine is off (D58), files and backups in R2, one stack at first, and an admin app that is
not on the public internet.

```mermaid
flowchart LR
  subgraph Public internet
    U[the owner's browser and phone]
    CA[a coding agent]
    M[model providers]
    P[provider APIs and websites]
    N[mail-sending and push services]
  end
  subgraph Hetzner server
    C[caddy]
    API[api]
    AAPI[admin-api]
    W[worker]
    B[broker<br/>open-web and signed-in sessions]
    PG[(postgres)]
    RD[(redis)]
    MON[metrics]
  end
  subgraph The owner's private network
    MM[Mac mini<br/>runner]
    O[the owner's own machines]
  end
  R2[(R2)]
  U --> C
  CA --> C
  C --> API
  O -. private .-> C
  C -. private .-> AAPI
  API & AAPI & W --> PG
  API & W --> RD
  W --> M
  W --> P
  W --> N
  B --> P
  B -- dials in --> API
  MM -- one outbound connection --> C
  MM --> P
  API & W --> R2
```

One stack serves the one organization. A staging stack is added before anyone else is let in
(00 §6).

## 2. The services and their sizes

**The server:** one Hetzner cloud server, about 4 cores and 8 GB (D56), with the database's
files on an attached volume of 40 GB, so the server can be rebuilt or made larger without
moving the data.

| Container | Runs | Memory limit |
|---|---|---|
| `caddy` | The edge: HTTPS, and the web builds of both apps as static files | 128 MB |
| `api` | The main routes, `/mcp`, the event stream, OAuth for agents, the endpoint runners and the broker dial | 640 MB |
| `admin-api` | The admin routes and the admin `/mcp`. The same image, started with the admin route table | 256 MB |
| `worker` | Agent runs, collectors, mail sending and reading, the notifier, the sweep of stored timers, the "runs alone" job, exports, the event dispatcher | 1.25 GB |
| `broker` | Cloud browser sessions: open-web reading, and signed-in sessions of accounts that have a cloud profile (D58). At most 2 sessions at once, signed-in and open-web together. It has a volume of its own, `profiles`, for the encrypted cloud profiles | 3.2 GB (`3200m`, incl. tmpfs) |
| `postgres` | PostgreSQL with pgvector | 1.5 GB |
| `redis` | Valkey. Limits, short caches, event fan-out. Nothing lives only there, so it keeps no file | 192 MB |
| `searxng` | Self-hosted web search on the isolated `search` network | 256 MB |
| `metrics`, `grafana` | The metrics store with its alert rules, and the dashboards | 512 MB together |

The limits add up to 8,000 MB (about 7.8 GiB, including `broker` tmpfs at `3200m` and `searxng` on the isolated `search` network). Note that `edge` is non-internal so `api`, `admin-api`, and `grafana` can reach outbound endpoints as well as the reverse proxy.

Run once and exit, from the same image as `api`: `migrate`, `backup`, `ops`.

- **The browser is what outgrows the server first.** A headful browser session is planned at 1
  GB. The research found only vendors' allocations for this, not measurements
  ([agent_browser_control][browser] §4), so the broker's memory is measured from the first
  day. When two sessions are not enough, or memory stays above 80%, the answer is the next
  server size, 8 cores and 16 GB.
- **Signed-in sessions take the same two places** (Proposed, D58). The limit of 2 counts
  every cloud session, so the memory budget does not change. A third session waits in the
  queue, and a signed-in session goes before an open-web read that has no deadline today. A
  signed-in web app may need more than the 1 GB planned for a session: that is measured from
  the first signed-in session, and the limit is corrected from it (**Assumed**). A cloud
  profile is planned at 300 MB on disk (**Assumed**), on the server's volume.
- **The worker runs jobs with graphile-worker.** Jobs that share a queue name run one at a
  time. That is used for three things that must never run twice at once: one mailbox, one
  browser account, one supervisor. Across queues the worker runs 6 jobs at once to start.
- **What lets the platform work alone is jobs in the worker too** (Proposed,
  [28-running-alone.md](28-running-alone.md)). No new container is needed.

  | Job | What it does | When |
  |---|---|---|
  | `notify.send` | Sends one notice on one channel: in-app, push or email. It writes the row of `notification_deliveries` before it calls the outside service, with a key built from the notice and the channel, so a job that is run again sends once | Queued in the transaction of the event that causes the notice |
  | `notify.nudge` | Sends the next nudge of a `stop` or a `needs_you` notice that nobody acted on, and passes a `stop` on to the backup person after 4 hours and to every owner after 24 | By the sweep, from the notice's stored next time |
  | `notify.digest` | Builds and sends one person's digest. On the person's review day it is the weekly review's email | By the sweep, at the time the person chose |
  | The sweep | The one-a-minute job of [21-state-machines.md](21-state-machines.md) §1. It acts on every stored time that is due, and queues the two jobs below | Every minute |
  | `decision.default` | Takes the `default_action` of a waiting decision whose `answer_by` has passed, where the decision can be undone, and writes `decision.defaulted` | By the sweep |
  | `standing.expire` | Raises `standing.ending_soon` 3 days before a standing approval's `ends_at`, and ends it on that date | By the sweep |
  | `runway.compute` | Works out "runs alone until" for each stream, for each product and for the organization, and raises `runway.low` once for a stream whose date is less than 2 days away | After any event that can move the date, and once a day ([21](21-state-machines.md) §28) |

  The second reader (`reviewer.second`) runs as a standalone worker job (`release.second_reader`),
  not inside an agent run, on the other provider than the one that wrote the text. So a standing release needs both providers up.
  With one of them down the second reader cannot run, and no item leaves on one provider's
  word: the item waits as "no model" and is tried again, like any task with no other pair
  (§13). This last rule is **Proposed** here.

**The runner:** the runner image on the owner's Mac mini, shown in the app as "Mac mini,
office". It runs in a Linux virtual machine with 2 cores and 4 GB. The machine is set not to
sleep, and the runner starts when the machine does. It needs outbound port 443 only. Every
signed-in account can live there, and may have a second profile in the cloud (D58). There is
one live session for each account, across both places
([24-security.md](24-security.md) §10).

## 3. The Compose stack

Files under `infra/`:

| File | Holds |
|---|---|
| `compose.yml` | The stack on the server |
| `compose.metrics.yml` | `metrics` and `grafana` |
| `Caddyfile` | The five names and where each goes |
| `deploy.sh`, `restore-drill.sh`, `rebuild.md` | §6, §8 |
| `runner/compose.yml`, `runner/sign.sh` | The runner on the Mac mini, and signing a runner release |
| `.env.example` | Every variable of §5, with no secret in it |

```yaml
services:
  caddy:     { image: superseo/web@sha256:..., ports: ["80:80", "443:443"], networks: [edge] }
  api:       { image: superseo/app@sha256:..., command: api,   networks: [edge, data, browse] }
  admin-api: { image: superseo/app@sha256:..., command: admin, networks: [edge, data] }
  worker:    { image: superseo/app@sha256:..., command: worker, networks: [data, out] }
  broker:    { image: superseo/broker@sha256:..., networks: [browse, out] }
  postgres:  { image: pgvector/pgvector@sha256:..., networks: [data], volumes: [pgdata:/var/lib/postgresql/data] }
  redis:     { image: valkey/valkey@sha256:..., networks: [data] }
networks:
  edge:   {}
  data:   { internal: true }
  browse: { internal: true }
  out:    {}
```

| Network | Joins | Why |
|---|---|---|
| `edge` | `caddy`, `api`, `admin-api` | The only path in from outside |
| `data` | `api`, `admin-api`, `worker`, `postgres`, `redis` | No route to the internet. The database and Redis are on no other network |
| `browse` | `api`, `broker` | The broker dials the API here, as a runner would over the internet. One protocol, one code path |
| `out` | `worker`, `broker` | The way to the internet, for model calls, provider APIs, web pages, and the mail-sending and push services the notifier calls |

The broker visits pages anyone wrote. It is on no network that reaches the database.

Rules for every container:

- An image is named by its digest, never by a moving tag.
- It runs as a user that is not root, with a read-only file system and no way to gain
  privileges. The broker's work directory is in memory and is gone when the session ends.
- It has a health check, a memory limit and `restart: unless-stopped`.
- Only `caddy` publishes a port.
- Secrets reach it as files (§5).
- Its log goes to the system journal (§10).

## 4. Addresses  (Decided, D54, D56)

| Address | Serves | Reachable from |
|---|---|---|
| `superseo.codonic.dev` | The main app's web build | The internet |
| `api.superseo.codonic.dev` | The main API, `/mcp`, the approval page, the OAuth documents, the event stream | The internet |
| `runner.superseo.codonic.dev` | Where runners dial in. It reaches the `api` container | The internet |
| `admin.superseo.codonic.dev` | The admin app | The owner's private network only |
| `admin-api.superseo.codonic.dev` | The admin API and its `/mcp` | The owner's private network only |

- **The private network** joins the server, the Mac mini and the owner's own machines. The two
  admin names resolve to the server's address on that network, and `caddy` serves them on that
  interface only. The dashboards and SSH are reached the same way. SSH takes keys only.
- **The firewall** lets in ports 80 and 443 from anywhere, and the private network's own port.
  Nothing else.
- **Certificates.** `caddy` gets a certificate for each of the three public names by itself,
  with no wildcard. The two admin names cannot be checked from the internet. If the DNS host
  of `codonic.dev` has an interface `caddy` can use, their certificates come through a DNS
  check. If it has none, `caddy` issues them from its own authority, and that authority is
  installed on the owner's machines. Which of the two depends on where the DNS is managed,
  which 00 §6 lists as a thing to check.
- **Mail the platform sends to its own users** goes through Brevo, with its
  DNS records on `superseo.codonic.dev`. That is a sign-in link, and every email of the
  notifier: a `stop` notice, a `needs_you` notice, the digest and the weekly review's email
  ([28-running-alone.md](28-running-alone.md) §8.3). It has nothing to do with the outreach mailbox.
- **What the mail service must give** (Proposed): sending through an API with a key, the three
  mail authentication records for the sending name, and a webhook report back for each message
  (authenticated with a static Bearer token in constant time, matching Brevo transactional webhooks):
  accepted, delivered, bounced, or marked as spam. The report arrives at
  `api.superseo.codonic.dev` and is written on the message's row of `notification_deliveries`.
  A hard bounce marks that person's address as failing: the notifier stops mailing it, says so
  on their Notifications screen, and uses the person's other channels. Every button in a
  notice opens a page of the main app under the person's own sign-in. Nothing is approved
  inside an email or by a link alone.
- **Push** goes through the phone app's own push service, which is Expo's push service for
  the iOS and Android builds, and through web push in a desktop browser where the person
  allowed it. A device whose token is refused is removed, and the person registers it again.

## 5. Configuration, secrets and the `ops` tool

**Configuration** is environment variables, checked at start against a schema. A service
refuses to start when one is missing or unknown.

| Variable | Meaning |
|---|---|
| `ROUTE_TABLE` | `main` or `admin` |
| `APP_ORIGIN`, `API_ORIGIN`, `ADMIN_ORIGIN`, `ADMIN_API_ORIGIN`, `RUNNER_ORIGIN` | The five addresses |
| `RELEASE` | The commit this image was built from |
| `DATABASE_URL_FILE`, `REDIS_URL_FILE` | Where the database and Redis are, as files because they hold passwords |
| `R2_ACCOUNT`, `R2_BUCKET_FILES`, `R2_BUCKET_BACKUPS`, `R2_KEY_FILE` | R2 |
| `MASTER_KEY_FILE`, `PASS_SIGNING_KEY_FILE`, `SESSION_SECRET_FILE` | The keys of [24-security.md](24-security.md) §8 |
| `BACKUP_PUBLIC_KEY` | What backups are encrypted to. Its private half is not on the server |
| `SIGNIN_GOOGLE_CLIENT`, `SIGNIN_GOOGLE_SECRET_FILE` | Google sign-in for the apps themselves |
| `MAIL_FROM`, `MAIL_KEY_FILE`, `MAIL_REPORT_SECRET_FILE` | The platform's own mail: sign-in links and the notifier's email. The third checks the signature on the mail service's reports of deliveries and bounces |
| `PUSH_TOKEN_FILE` | Expo's push service |
| `WEBPUSH_PUBLIC_KEY`, `WEBPUSH_PRIVATE_KEY_FILE` | Web push, for a desktop browser where the person allowed it |
| `WORKER_JOBS`, `BROKER_MAX_SESSIONS` | 6 and 2 to start |
| `MCP`, `OUTBOUND`, `AGENTS` | `on` or `off`. The hard form of three kill switches (§12) |
| `LOG_LEVEL` | `info` |
| `DEPLOYMENT` | Environment name (`production`, `staging`, `local`) |
| `HEARTBEAT_URL_FILE` | Healthchecks.io heartbeat URL file |
| `BROKER_IDENTITY_KEY_FILE`, `BROKER_SEALING_KEY_FILE`, `BROKER_PASS_KEYS` | Broker identity, sealing, and pass verification keys |
| `WEB_SEARCH_ORIGIN`, `BROKER_PUBLIC_KEYS`, `BROKER_FILES_HOST`, `OTEL_*`, `METRICS_BIND`, `TRIALS_*`, `CANCEL_URL` | Optional/accepted vars for search, telemetry, metrics, trials, and cancel links |

**Secrets** are files in `/etc/superseo/secrets/` (directory mode `0700`, files mode `0444` so
non-root container UID `10001` can read bind-mounted Compose secrets), handed to a container
as a Compose secret. Their source is the owner's password manager, with one copy kept offline.
None is in the repository or in an image.

**Not configuration.** A model provider's key, and the platform's own credentials at Google,
GitHub, X and the others, are entered through the admin API, write-only, and stored encrypted
in the database ([24-security.md](24-security.md) §8). They are never environment variables.

**The `ops` tool.** The admin app arrives in phase 7 ([06-phases.md](06-phases.md)). Model
keys, routes, prices and kill switches are needed in phase 0. So the admin route table and its
registry exist from phase 0, with the few routes those need, and `ops` reaches them from the
server:

```
docker compose run --rm ops call provider.key_set --provider anthropic   # reads the key from stdin
docker compose run --rm ops call model.route_set --task drafter.write --file route.json
docker compose run --rm ops call kill.outbound --on --confirm
docker compose run --rm ops read job.list --state failed
```

- `ops` runs an admin operation by name, in-process, as the platform owner. It goes through
  the same pipeline as the admin app will: the role check, the audit row, the event.
- It has no power of its own. An operation that does not exist in the admin registry cannot
  be run with it. When the admin app is built, each `ops` command already has its route.
- It is also how the platform's own team is kept. In the internal phase the platform has one
  owner, so no screen is drawn for the team: `ops call staff.invite`, `staff.role_set` and
  `staff.remove` do it, and `ops read staff.list` shows it
  ([20-operation-catalog.md](20-operation-catalog.md) §4).
- A secret is read from standard input, never from the command line, so it is not left in the
  shell's history.

## 6. Deploying a release

1. A change is merged. The checks of [26-testing.md](26-testing.md) §16 run. A failing check
   stops here.
2. The build makes three images, tagged with the commit, and pushes them to a private
   registry: `app` (the API, the admin API, the worker and the run-once commands), `broker`,
   and `web` (`caddy` with both apps' web builds).
3. The owner starts the deploy: `infra/deploy.sh <commit>`, over the private network. A
   release is never deployed by the merge alone, because this stack sends real mail.
4. On the server, the script:
   - pulls the images by digest;
   - takes a backup first if a waiting migration is marked destructive (§7);
   - runs `migrate`;
   - starts the new `api` and `admin-api` and waits for their health checks;
   - stops the `worker` gently and starts the new one;
   - replaces the `broker` when no session is live, or after 5 minutes;
   - writes the release record with `release.record`: the commit, the images, the migrations,
     who and when. It is a row of `releases`
     ([27-data-model-full.md](27-data-model-full.md) §18) and is seen on AdminRecords;
   - runs the smoke test of [26-testing.md](26-testing.md) §14.
5. **Going back** is `infra/deploy.sh --rollback`, which deploys the previous images. A
   migration is written so that the previous release still runs on the new schema (§7), so
   going back never needs a migration undone.

What a deploy interrupts, and what the platform does about it:

| What | What happens |
|---|---|
| The API, for a few seconds | An open page reconnects its stream from its cursor and misses nothing (01 §8). A held `superseo_wait` fails, and the agent calls it again |
| A run in the worker | The worker stops taking jobs and gives the current step 60 seconds. An unfinished job returns to the queue. The run goes on from its last stored step. A model call that was cut is made again, and its cost shows twice |
| A write that was half done | Every write from a run carries a key built from the run and the step, so the repeated step writes once ([22-agent-specs.md](22-agent-specs.md) §1.4) |
| A send in progress | The sender marks an item `sending` before it calls the provider and `sent` after, with the provider's own id. An item found as `sending` after a restart is looked up at the provider first: for mail, by recipient, subject, text, thread id, and timestamp (because Gmail overwrites `Message-ID`). It is never sent again blindly. Where a provider cannot be asked, the item is marked "unknown" and the person is asked to look |
| A browser session | It is given 5 minutes to finish. Then it is closed by the broker's rule, with the write-back, and its task is queued again |
| A notice, a nudge or a timer | A `notify.send` job that was cut is run again and sends once, by its key. A nudge, a default or the end of a standing approval that fell due during the deploy is acted on by the first sweep after it, because each is a stored time and not a timer in a process. An item released under a standing approval follows the row "A send in progress" |

**Other things that are released.**

- **The runner.** The build makes the runner image. The owner signs its digest with
  `infra/runner/sign.sh`, on their own machine, where the release key is. Runners find the new
  release and install it ([24-security.md](24-security.md) §11).
- **The phone apps**, from phase 2. A change in the screens goes out as an over-the-air
  update. A change in native code needs a build through the stores.

## 7. Database migrations

| Rule | Detail |
|---|---|
| Form | Plain SQL files in `services/db/migrations`, numbered, run in order, never edited once merged |
| Who runs them | The `migrate` command, as the owner role, before the new API starts. No serving role can change the schema |
| Forward only | There are no down files. A mistake is fixed by a new migration |
| Two steps for a breaking change | First add: the new column or table, with both releases able to run. In a later release, remove the old. This is what makes going back safe |
| A new table | Comes with its policy, forced, in the same file, and with its line in the table-to-shape map. The isolation test fails the build otherwise ([26-testing.md](26-testing.md) §5) |
| Locks | Each migration sets a lock wait of 5 seconds and fails instead of queueing behind a long query. An index on a large table is built without blocking writes |
| Destructive ones | A migration that drops or rewrites data starts with the comment `-- destructive`. The deploy takes a backup first |
| Partitions | The monthly partitions of 02 §5 are made three months ahead by a scheduled job. An alert fires when next month's is missing |
| The job queue | graphile-worker migrates its own schema when the worker starts |
| Seed | `services/db/seed` holds what a new stack needs: agent types, starting routes, the first rulebook entries, the knowledge base. It can be run again safely |

## 8. Backups and a tested restore

**What is backed up.**

| Thing | How | Kept |
|---|---|---|
| The database | Every night at 03:15 UTC, `backup` makes a dump as `superseo_backup`, compresses it, encrypts it to `BACKUP_PUBLIC_KEY`, and puts it in the backup bucket with a manifest: size, checksum, the migration number, row counts of the main tables, the last event number | 35 days |
| The database, before a destructive migration | The same, under another name | 35 days |
| Files in R2: screenshots, exports, raw responses, cloud recordings | R2 is their store. They are not copied a second time in this phase | By the kept-for period of each kind (02 §5) |
| The stack itself | `infra/` in the repository | |
| Secrets, the master key, the backup's private key, the release key | The owner's password manager, and one offline copy | |
| Redis | Nothing. It holds nothing that cannot be rebuilt | |
| The runner's profiles, vault and recordings | They stay on the Mac mini, and are covered by that machine's own encrypted backup if the owner wants. If they are lost, the runner is enrolled again and the accounts are signed in again. Nothing else is lost | |
| Cloud profiles (D58) | Not backed up, on purpose: a copy of a profile is a second set of live cookies, and a restored one may be refused by the site. They are files on the server's volume. If they are lost, each account is signed in again in the cloud, and meanwhile works on the runner | Until the account or the profile is removed |

**What a loss costs.** At worst the rows of the last 24 hours.

| After a restore | State |
|---|---|
| Collected numbers | Collected again, as far back as each provider remembers (04 §5) |
| Mail threads | Read again from the mailbox |
| Drafts, approvals, runs and audit rows made in the gap | Gone. The person is told the time of the backup that was restored |
| Open pages and agents | Their event cursor is ahead of the restored one, so they are told "missed: read the state again" (01 §8) |
| Standing approvals | One that was paused, tightened or ended in the gap would come back as it was before, and would release by itself again. So the reconciling job's first step pauses every standing approval that is `active`, and a person who may approve reads each and resumes it (`standing.resume`). One that was given in the gap is gone, and is given again (**Proposed**) |
| Decisions taken by default, and notices | A default taken in the gap is gone with its row, and the sweep takes it again when it is due. A notice sent in the gap may be sent a second time. The person is told the time of the backup that was restored |
| **Things already sent in the gap** | The restored database does not know they went out, and would send them again. So after any restore, `OUTBOUND` stays `off` until a reconciling job has compared each mailbox's sent mail and each posted placement with the restored rows, and marked what already went out. The owner turns sending on again by hand |

**The restore is rehearsed.** On the first Monday of each month the owner runs
`infra/restore-drill.sh` from their own machine, where the private key is. It:

1. fetches the newest backup and checks its checksum;
2. decrypts it and restores it into a scratch database;
3. checks the migration number and the row counts against the manifest;
4. checks that every table in the table-to-shape map has its policy, forced;
5. opens one encrypted secret with the master key, to prove the two still belong together;
6. compares the newest day's audit hash with the stored one ([24-security.md](24-security.md)
   §13);
7. reports pass or fail, with how long it took, and deletes the scratch database.

An alert fires when no drill has passed in 35 days.

**A full rebuild**, when the server is lost, is written out in `infra/rebuild.md`: a new
server, the firewall and the private network, the secrets from the password manager, the
stack, the newest backup, the DNS records, the reconciling job, then sending on. The target is
2 hours. The first rebuild is done on purpose, before phase 2, to prove the file.

## 9. Monitoring and alerts

Three levels. **Page**: a push to the owner's phone at once, and an email. **Warn**: shown on
AdminOperations and in a daily summary. **Info**: recorded.

A server cannot report its own death, and the platform's notifications depend on the platform.
So paging goes through a push service that is not part of the platform, and two checks run
from outside it:

- A hosted checker calls the health address of each public name every minute, and also checks
  that the two admin names do **not** answer from the internet.
- A heartbeat: the worker reports every 5 minutes, and the backup reports when it succeeds.
  Silence pages.

| What is watched | Warn | Page |
|---|---|---|
| The API's health check, which also tests the database and Redis | One failure | Three in 3 minutes |
| Share of requests that fail in the server | Over 1% for 10 minutes | Over 5% for 5 minutes |
| Route time, slowest twentieth | Over 1 second for 10 minutes | Over 3 seconds for 10 minutes |
| The event dispatcher's lag | Over 10 seconds | Over 60 seconds |
| The oldest waiting job: agent runs | Over 5 minutes | Over 30 minutes |
| The oldest waiting job: mail | Over 10 minutes | Over 60 minutes |
| The oldest waiting job: notices (`notify.send`, `notify.nudge`) | Over 2 minutes | Over 10 minutes |
| The sweep of stored timers | Not run for 5 minutes | Not run for 15 minutes: nudges, defaults and the ends of standing approvals all hang on it |
| A `stop` notice | One of its channels failed for a person. Not acted on after 4 hours, when it also went to the backup person | Neither push nor email delivered it to anyone within 5 minutes. The in-app notice does not count, since nobody may be looking. Not acted on after 24 hours, when it went to every owner |
| The platform's own mail | Bounces over 2% of a day's messages. A message marked as spam. No delivery report for 30 minutes | The mail service refuses or does not answer for 10 minutes |
| Push | A device token refused | Expo's push service and web push both failing for 15 minutes |
| A digest | Not sent within an hour of the person's time | |
| `runway.compute` | Not run for 26 hours | |
| A first stop (`runway.low`) | A stream of an organization is less than 2 days from its date, which is also that organization's own `stop` notice | |
| Standing approvals | One paused itself on a trip. More than a third of a week's items were held for a person (`ops.held_for_person` against `ops.released_standing`) | An item left under a standing approval that was not `active`, or outside its dates or caps. It is a security event, and sending is turned off first (§13) |
| The oldest waiting job: collectors | Over 30 minutes | Over 6 hours |
| Jobs that failed for good | Any | More than 10 in an hour |
| The worker's heartbeat | | None for 10 minutes |
| Memory of the server | Over 85% for 10 minutes | A container killed for memory |
| Disk of the server and of the database volume | Over 70% | Over 85% |
| Database connections in use, and the longest open transaction | Over 80%. Over 5 minutes | Over 95% |
| A certificate's remaining life | Under 14 days | Under 5 days |
| The last good backup | | Older than 26 hours |
| The last passed restore drill | Older than 35 days | |
| The runner | Offline for 15 minutes. Work for accounts with a cloud profile has moved to the cloud by then | A screen-only reading missed on two of its days running |
| Cloud sessions waiting for one of the 2 slots | The oldest waits over 30 minutes | Over 2 hours |
| Browser sessions closed for no progress | Three in an hour | |
| The broker restarted by itself | Once | Three times in an hour |
| Challenges per site, from the cloud and from the runner | Over 30% of sessions on a site in a day | |
| A model provider's failed calls | Over 10% for 10 minutes, or marked down | Every pair of some route down for 5 minutes |
| How often a fallback took over | Over 30% of a task's calls for an hour | |
| Model spending | 80% of a budget | An hour at three times the usual rate. The platform's own budget spent |
| A mailbox | Any complaint. A token that needs reconnecting | It paused itself: a day's bounces over 2%, a complaint count over its limit, or a policy block |
| A connection's health | Lost | |
| A source that forgets, such as GitHub traffic | Not collected for 2 days | Not collected for 5 days, since it is lost at 14 |
| A provider's quota or paid credit | Over 80% used | |
| R2 errors | Over 1% for 10 minutes | |
| Security events ([24-security.md](24-security.md) §13) | `refresh_token_reuse`, `failed_sign_ins`, `runner_new_address`, `runner_pass_refused`, `possible_injection`, `runner_two_connections`, `runner_key_changed`, `runner_release_refused` | `approval_hash_mismatch`, `standing_release_invalid`, `policy_refusal`, `admin_name_public`, `secret_in_log` |

The owner, as the organization's user, also gets the product's own notices for some of
these: a mailbox paused itself, a connection lost health, a hand-off waits, a standing
approval tripped, a stream is less than 2 days from its date. Each is a `stop` notice
([28-running-alone.md](28-running-alone.md) §8.1, 05 §6). Those are the product speaking to
its user. The table above is the platform speaking to its operator. In this phase they are the
same person, and the two are still kept apart.

### 9.1 The notifier's health, and what the operator sees of working alone  (Proposed)

**A `stop` notice that could not be delivered is itself an alarm.** The notifier is the one
part that must work when everything else has stopped. A `stop` goes out in the app, by push and
by email at once, and quiet hours never hold it. When neither push nor email delivered it to
anyone it was meant for within 5 minutes, the platform admin is paged, through the outside
push service of this section and not through the notifier. The in-app notice does not count,
since nobody may be looking. The page names the organization and the kind of
event. It never carries the notice's text.

The notifier's numbers are counted from `notification_deliveries` (channel, sent, opened,
acted on, by whom) and from the events `notice.sent`, `notice.nudged`, `notice.escalated` and
`notice.acted`. They are service metrics of §10, by organization and by urgency.

| Number | What it tells |
|---|---|
| Seconds from the event to the first delivery, by urgency | Whether a `stop` is really sent at once |
| Share of notices delivered, by channel | A channel that is failing for everyone, or for one person |
| Nudges sent, and notices passed on to the backup person and to the owners | Whether people are reached the first time. Many nudges mean the first notice does not land |
| `stop` notices open now, and the oldest | Work that has been stopped for long |
| Hours from a notice to an act, by urgency | How long people take to answer. For approval requests the organization's own number is `ops.request_wait_hours` |
| Notices left with "Leave it until" | Stops that a person chose to leave |

**What the admin app shows of standing approvals: counts, never text.** A standing approval
holds an organization's scope, its example drafts and what left under it. Those are the
customer's own material, behind the walls of 02 §3. The admin app shows per organization, and
until it exists in phase 7 the dashboards do:

| Shown | Not shown |
|---|---|
| How many standing approvals are `proposed`, `active`, `paused` and `ended`, by kind | Their scope, place, account, examples or fingerprint |
| How many paused themselves, by trip | The post, the reply or the complaint that tripped one |
| Items that left under them, items held for a person, decisions taken by default, in the last 7 and 28 days | Any item, its text or its recipient |
| Days each organization runs alone, and whether a `stop` is open | What stops first, in the organization's words |

The counts are the five numbers of [15-measurement.md](15-measurement.md):
`ops.runway_days`, `ops.released_standing`, `ops.held_for_person`, `ops.decided_by_default`
and `ops.request_wait_hours`. The organization reads the same numbers with their detail in
its own app, on `WeeklyReview` and `StandingApprovals`. To see what one standing approval
released, a person of the organization calls `standing.release_list`. The platform's operator
has no such read. In this phase the operator is also the organization's owner, and reads it in
the main app as that person.

## 10. Logs and traces

| Kind | Where | Kept |
|---|---|---|
| Service logs | One JSON line per event to standard output, into the system journal: time, level, service, release, request id, trace id, organization id, kind of caller, operation, outcome, milliseconds | 14 days, or 2 GB |
| The record of who did what | `audit_log`, `access_log`, `mcp_calls`, in the database ([24-security.md](24-security.md) §13) | By the rules of 02 §5 |
| Agent traces | `runs`, `run_steps` and `run_content`, in the database. This is the trace store. It is what the Runs and RunDetail screens read (03 §8) | By the rules of 02 §5 |
| Model calls | `model_calls`: task, pair, tokens, cost, time, outcome. The second reader's calls are there under the task `reviewer.second` | The same |
| Notices | `notification_deliveries`: the notice, the person, the channel, sent, opened, acted on, by whom. The organization reads its own with `notification.delivery_list` | The same |
| Metrics | Each service offers its numbers on the `data` network. The metrics store reads them every 30 seconds | 30 days |

- A log line holds ids and outcomes. It never holds a body, a secret, an email, code, or text
  from outside. It never holds a sign-in code or an authenticator secret either. When the
  broker enters a code (D62) the event `browser.code_entered` and the access log record that
  a code was typed, for which account and from which source, and never the code. The emailed
  message a code was read from is not stored.
- Every answer and every refusal carries its request id, so the line for it can be found.
- A slow request logs where its time went: the database, a provider, a model.
- Agent traces go through one thin layer, pinned to one version of the OpenTelemetry
  conventions for AI (03 §8). Sending them out to another monitoring system is the "trace
  export" of the Data screen, and is off in this phase.
- There is no separate tracing system for requests in this phase. One is added with the second
  organization (§14).

## 11. What it costs each month  (Assumed)

An estimate for one organization with three products. Every row states what it assumes. The
real figures are in the cost ledger from the first day, and this table is corrected from them.

**Assumed prices.** Model calls are priced at one provider's list prices, read in December
2026, per million tokens in and out: fast $0.10 and $0.50, balanced $2 and $10, most capable
$4 and $20. The second provider is assumed to be of the same order. The starting tiers are
those of [22-agent-specs.md](22-agent-specs.md) §16.3. Prices are data in `prices`, and a
change there changes every figure below.

| | Low | Expected | Ceiling | Assumes |
|---|---|---|---|---|
| **Hosting** | | | | |
| The server, its volume and its address | $20 | $25 | $30 | A 4-core, 8 GB cloud server at about €10 to €20, a 40 GB volume, one IPv4 address. To be read off the order page |
| R2 | $0 | $1 | $5 | Under 60 GB. The first 10 GB are free, then about $0.015 a GB a month, and downloads are not charged |
| The Mac mini, the domain, the private network, the outside checker, the platform's own mail, push | $0 | $5 | $10 | Already owned, or inside free allowances. Notices and digests are under 300 emails a month for two people |
| **Model calls, the organization** | | | | The ceiling is the sample budget of $6.00 a day for 31 days |
| Supervisors and the Orchestrator | $10 | $20 | | 3 supervisors with 6 model turns a day at $0.03. Most turns are rules |
| Chats | $5 | $12 | | 10 replies a day at $0.04 |
| Learner, Auditor, Planner, Researcher | $6 | $12 | | 9 audits a month, some research, plan changes. Registering a product costs about $4 once |
| Listener | $3 | $7 | | 300 candidates a day in batches, fast tier |
| Drafter, Reviewer, the second reader and the claims check | $15 | $28 | | 8 to 10 texts a day. The second reader reads only what is inside a standing approval, about 3 texts a day, which adds about $1 a month inside these figures |
| Outreach and Sorter | $10 | $25 | | 12 emails and 8 leads on a working day |
| Analyst | $2 | $4 | | One reading per product per window, and a light weekly one |
| Operator, and the reading of sampled answers | $20 | $55 | | Console readings weekly for each source and on reading days ([15-measurement.md](15-measurement.md) §4), three checks of placements a day, and about 4,500 sampled AI answers a window for the three products, read on the fast tier at about 0.7 cents each, inside a range of half a cent to 2 cents ([10-engine-ai-answers.md](10-engine-ai-answers.md) §4.5) |
| Deciding and embedding | $1 | $2 | | |
| *Organization, in all* | *$72* | *$165* | *$186* | |
| **Model calls, the platform** | $25 | $70 | $100 | Two full passes of the evaluation suites a month, by batch where offered, a nightly small pass, one shadow run, the weekly research for three product types |
| **Paid reads** | | | | |
| X | $10 | $32 | $60 | $0.005 for each post read, so 6,000 posts are $30. $0.20 for each post with a link (research report) |
| Web search (self-hosted SearXNG) | $0 | $0 | $0 | Self-hosted container on the isolated `search` network |
| A keyword alert service for Reddit and similar | $0 | $20 | $30 | Free, or one paid service at $20 to $30 (research report) |
| Signed-in plans at the AI engines that are sampled | $0 | $0 | $80 | Sampling without a plan where the engine allows it. Up to four plans at about $20 if not |
| Google, Apple, GitHub, the Chrome Web Store, Bluesky, Mastodon, YouTube, package managers | $0 | $0 | $0 | Free at this volume |
| **In all** | **about $130** | **about $330** | **about $520** | |

What moves the total most, in order: how many AI answers are sampled and at which tier they
are read, the tier of `drafter.write` and `planner.plan`, how much outreach is sent,
and how many posts are read on X. Each is one setting.

## 12. The kill switches

| Switch | Stops | Leaves running | Who | Where |
|---|---|---|---|---|
| `kill.outbound` | Every email, post and browser write, for every organization. What would leave under a standing approval stops too | Reading, drafting, checking. Approvals of both kinds can still be given, and wait | The platform owner | AdminOperations, or `ops`. `OUTBOUND=off` is the hard form |
| `kill.org_agents` | Every run of one organization. A running step finishes, nothing new starts | That organization's people working in the page | The platform owner | AdminOperations, or `ops`. `AGENTS=off` stops all organizations |
| `org.agents_pause` | The same, set by the organization itself (D43) | | An admin of the organization, or their agent with `confirm` | Control |
| `org.outbound_pause`, `product.pause` | All outbound work of the organization, or everything for one product. "Pause all outbound work" stops standing releases too ([28-running-alone.md](28-running-alone.md) §9) | | The same | Control |
| `standing.pause`, `standing.end` | What leaves under one standing approval. Items inside its scope then wait for a person, as ordinary requests | Everything outside it, and approval item by item | A member, or their agent: any caller may stop one or make it stricter. Only a person who may approve resumes it, with `standing.resume` | StandingApprovals, StandingApprovalDetail |
| A standing approval pauses itself | The same, on one of the eight trips of [28-running-alone.md](28-running-alone.md) §2.4 | The same | The platform, by rule. Only a person resumes it. No agent can | StandingApprovals |
| `venue.autopost_set`, switched off | The platform posting as the user on one by-hand site (D60) | Briefs and by-hand work for that site | An admin of the organization. No agent can | VenueDetail |
| A mailbox pauses itself | Sending from that mailbox | Reading replies | The platform, by rule (04 §6). Only the person whose mailbox it is, or an organization owner, resumes it. No agent can | Mailboxes |
| `abuse.mailbox_suspend` | Sending from one mailbox of one organization | Reading replies, and the organization's other sending | A platform admin, who lifts it with `abuse.mailbox_resume`. It does not resume a mailbox that paused itself | AdminAbuse |
| `abuse.sending_suspend`, `abuse.suspend` | All of one organization's sending. Or the organization: its sign-in shows a notice and all its work stops | Reading and drafting, for the first | A platform admin. The platform owner for a suspension | AdminAbuse |
| `outreach.sequence_pause` | One sequence | | A member | SequenceDetail |
| A venue's route set to By hand | The platform posting on one network | Drafting for it | The organization's admin for itself. The platform team for everyone, in the rulebook | Rulebook, AdminRulebook |
| `provider.disable` | Every call to one model provider. Routes skip its pairs | The other provider | The platform owner | AdminAI, or `ops` |
| `kill.browser` | New browser sessions. Live ones are closed with their write-back | Everything that needs no browser | The platform owner | AdminOperations, or `ops` |
| `runner.revoke` | One runner | | An admin of the organization | Accounts |
| `mcp.login_end`, and `MCP=off` | One agent login. Or every connector call on one server | The page | The person. The platform owner | AgentLogins. `ops` |
| `switch.set read_only` | Every `WRITE` and `DANGER` operation, with the reason in the refusal | Reading | The platform owner | `ops` |
| Stopping the `worker` container | Every run, job and send | The API, for reading | The platform owner | The server |

Rules for all of them:

- A switch is checked at the last step before the effect: by the sender at the moment of
  sending, by `browser.act` at the moment of acting. Checking only when work is queued would
  let approved work slip out. An item released under a standing approval passes the same last
  check, so one that was released a moment before a pause still stops at the sender.
- Work that a switch stops waits. It is not dropped. An approval that expires while it waits
  needs a new one.
- Turning a kill switch off needs `confirm` (reversible pause/end operations like `standing.pause`, `standing.end`, `outreach.sequence_pause`, and `mcp.login_end` are `WRITE` with `release: none` per chapters 20 and 28). Every change is an audit row and an event, and the
  state of each switch is shown on AdminOperations and on Control.
- A switch does not turn itself back on. After a restore, sending stays off until the
  reconciling job has run (§8).
- Where each is stored: an organization's two pauses are fields of `org_settings`, and a
  product's pause is a field of `products`, each with who set it and when. A standing
  approval's pause is its `state` in `standing_approvals`, and the "posts as you" switch is
  `org_venue_overrides.autopost`. The platform's
  switches and suspensions are rows of `feature_switches`
  ([27-data-model-full.md](27-data-model-full.md) §18 and §19).

## 13. Runbooks

Each says what the signs are, what the platform does by itself, what the operator does, and
when it is over.

**A model provider is down.**

| | |
|---|---|
| Signs | The provider's failure alert. Fallbacks rising on AdminAI |
| By itself | The pair is marked down for 60 seconds at a time and routes skip it. Runs go on with the next pair. A task with no other pair waits as "no model", and is tried every 5 minutes for 6 hours ([22-agent-specs.md](22-agent-specs.md) §16.6) |
| To do | Check the provider's own status page. If it lasts, `provider.disable`, so nothing waits on it. Look at the routes marked as having one provider only. Reviews then run on the writer's provider, which the trace shows: read the next drafts with more care. The second reader is never moved to the writer's provider. While one provider is down nothing leaves under a standing approval: those items wait as "no model", and a person can still approve one item at a time |
| Over when | `provider.check` passes and the provider is enabled. Waiting runs go on by themselves |

**A data provider is down, or a connection lost its health.**

| | |
|---|---|
| Signs | The connection shows "lost health" on Connections. A collector's jobs fail. The person gets a `stop` notice when a connection or a sign-in is lost. One that is known to lapse on a date is named earlier, as the first stop of "Runs alone until" |
| By itself | The collector retries with longer waits, five times in a day, and then waits for the next day's run. Numbers keep their last date, and the screens show that date. Nothing is estimated. Tasks that need that connection wait |
| To do | If the token was revoked, the person reconnects on Connections: it is out of an agent's reach. If the provider is down, wait. For a source that forgets, such as GitHub traffic at 14 days, watch the "not collected" alert and collect by hand when it returns |
| Over when | The health check passes and the missed days are collected |

**A mailbox pauses itself.**

| | |
|---|---|
| Signs | The page, and the product's own `stop` notice to the mailbox's owner and the organization's owners. The reason is on Mailboxes, and it is one of the levels of [23-guardrail-catalog.md](23-guardrail-catalog.md) §18 and [14-engine-outreach.md](14-engine-outreach.md) §4.4: two hard bounces in a day, three in 7 days, or over 2% of the last 7 days once 100 were sent. Two complaints in 30 days. The first policy block from the receiving side. Google's own reported spam rate at 0.3%. A token that needs reconnecting stops sending too, as "Reconnect needed" ([email_outreach][mail]) |
| By itself | Sending from that mailbox stops. Its sequences wait. A standing approval that sends from it pauses itself too (`mail_health`). Replies are still read and sorted. Opt-outs are still applied. A mailbox is never resumed by default |
| To do | Read the bounces: bad addresses mean the list was not checked, so remove them and check the rest of the list. For a complaint, add the address to the do-not-contact list, which the rule did already, and look at what was sent to them. For a policy block, check the domain's mail authentication on Mailboxes. Resume by hand, on Mailboxes: only the person whose mailbox it is, or an organization owner, can. The cap comes back one step lower by itself and ramps again ([14-engine-outreach.md](14-engine-outreach.md) §4.3). Never resume the same day as a policy block. A standing approval that paused with it is resumed apart, by a person who may approve (`standing.resume`) |
| Over when | The mailbox is resumed, and a day passes under the limits |

**A queue backs up.**

| | |
|---|---|
| Signs | The oldest-job alert. The queue chart on AdminOperations |
| By itself | Nothing is lost: a job is in the database until it is done. Runs over the limit of 20 for an organization wait their turn |
| To do | Find what the jobs wait for. One job failing over and over: read its error, fix or cancel it with `job.cancel`. A provider that is slow: its runbook. A burst, such as a first learning run for three products: let it drain, or raise `WORKER_JOBS` if memory allows. The worker stuck: restart it, which is safe (§6). A loop, with one agent starting run after run: `kill.org_agents`, then read the run tree |
| Over when | The oldest job is younger than its warn level |

**The runner goes offline.**

| | |
|---|---|
| Signs | "Offline" on Accounts and AdminRunners. Accounts that moved say "in the cloud: runner offline since …". Tasks of the others are marked "waits for the runner" |
| By itself | After 5 minutes, signed-in work for each account that has a cloud profile goes on in the cloud, within the broker's 2 sessions (D58). No profile moves: the cloud profile is another one, made by its own sign-in. Only accounts set to "Runner only", or with no cloud profile, wait in their queue. A session that was running on the runner fails and its task is tried again. By-hand tasks and everything that needs no browser go on |
| To do | Nothing at once, for accounts that work in the cloud. Then look at the Mac mini: power, network, whether the virtual machine is up. Start the runner. For an account that waits, the choice is to wait, to sign it in in the cloud on Accounts, or, if the machine is gone for long, to enrol a runner elsewhere and sign in to each account again. Watch the challenge counts of the cloud profiles meanwhile |
| Over when | The runner is online and its queue has drained. New sessions start on the runner again by themselves. A session that was cut after its cookies changed starts with a fresh sign-in, as a hand-off |

**A model budget runs out.**

| | |
|---|---|
| Signs | The 80% notice, then runs ending as `stopped_budget` on Runs |
| By itself | Runs under that budget stop and return what they have, marked partial. The reserve of 5% keeps replies sorted and a person's own text checked ([22-agent-specs.md](22-agent-specs.md) §16.7). Nothing that was approved is held back: sending costs no model call. Budgets start again at midnight in the organization's time zone. A standing approval has a budget of its own for its period. When that is spent it pauses itself (`budget`) and waits for a person |
| To do | Look at the cost ledger on Control: which agent, which task. A normal busy day: raise the day's budget, which is an admin's operation. One run that spent far more than its kind: read it, since it points to a loop or a wrong route. Three times the usual rate in an hour is paged for that reason |
| Over when | The budget is raised or the day turns, and stopped runs are started again by their supervisors |

**A browser session hangs.**

| | |
|---|---|
| Signs | A session with no progress on Accounts. A task that does not finish |
| By itself | After 3 minutes with no progress the session is closed. The broker writes the profile back by its rule, releases the account's lock, and the task is tried once more, later. If it stopped at a code from an authenticator or from the connected mailbox, and the account has that source set, the broker enters the code and the session goes on (D62). If it stopped at a CAPTCHA, a code by SMS, a device approval or a passkey prompt, it is not a hang but a hand-off: a `stop` notice goes out at once, with nudges at 5 and at 20 minutes. It waits 60 minutes at most. Then the session is closed and the task is tried again later, at most 3 times. After the third it waits for a person, and nudges like any `stop`: after 1 hour, after 4 hours, then once a day ([28-running-alone.md](28-running-alone.md) §4 and §8.1, [21-state-machines.md](21-state-machines.md) §14) |
| To do | Watch the recording to the last action. A page that changed: the task fails honestly, and the venue's browser rule may need an update. A session that will not close: `browser.session_close`, then check the lock is free. A profile marked stale: sign in again through the live view. If sessions hang on one site again and again, set that venue to By hand |
| Over when | The lock is free and the next session for that account ends well |

**A standing approval released something wrong.**

| | |
|---|---|
| Signs | A person reports a post, a reply or an email that should not have gone. Or a trip says so: `removed`, `complaint` or `account_warning`. Or the page for an item that left under a standing approval which was not `active` |
| By itself | On a trip the standing approval pauses itself, a `stop` notice goes to the person it belongs to, and nothing more leaves under it. Its other items wait as ordinary requests. Without a trip the platform does not know, and goes on |
| To do | Stop the sending first: "Pause all outbound work" on Control (`org.outbound_pause`), which stops standing releases too. If the fault is in the release step itself, or more than one organization is touched, `kill.outbound`. Then find what left: `standing.release_list` lists every item that went out under that standing approval, each with its own approval row and fingerprint. The item's checks and the second reader's answer are on its draft, and Placements shows where each one is. Deal with each at its place: remove or correct a post by hand, and answer the person an email reached, since an email cannot be taken back. Then decide about the standing approval: end it (`standing.end`), or make it stricter with `standing.tighten`: lower caps, an earlier end, or a hold in `hold_minutes` so that each item waits in sight before it leaves. Read the run of the wrong item on RunDetail: which of the eight checks, or the second reader, should have caught it. If a fact was wrong, withdraw the fact, and every standing approval whose drafts rest on it pauses (`fact_changed`) |
| Over when | Each wrong item is dealt with at its place. The standing approval is ended, or made stricter and resumed by a person (`standing.resume`). The case is a test before sending is turned on again ([26-testing.md](26-testing.md)). Outbound work is on |

**A `stop` notice was not delivered.**

| | |
|---|---|
| Signs | The page "a stop reached nobody" (§9.1). For the organization, `notification.delivery_list` shows the notice with neither push nor email delivered |
| By itself | Each channel is tried again with longer waits. The in-app notice is written with the event, so it is there when anyone opens the app. After 4 hours with no act the notice goes to the backup person, after 24 hours to every owner, each on their own channels. What stopped stays stopped: a stop is the safe state, and nothing goes out because a notice failed |
| To do | Find the channel that failed. Mail: the next runbook. Push: a refused token was removed, and the person registers the device again on Notifications. A person with no channel left: a `stop` cannot lose its last channel, so look at their rows of `notification_prefs` and at the address on their profile. Check the worker's heartbeat and the oldest `notify.send` job. Reach the person another way meanwhile. In this phase the operator is that person |
| Over when | The notice shows as sent and acted on, or someone chose "Leave it until" a date. A test notice (`notification.test_send`) arrives on the person's devices |

**The platform's own mail is down.**

| | |
|---|---|
| Signs | The mail alert. Emailed sign-in links do not arrive. Digests are late |
| By itself | Messages wait in the queue and are tried again for 24 hours (**Assumed**). Push and in-app notices carry on, so a `stop` still reaches a phone. An email for a request that has expired meanwhile is dropped, not sent late. Sign-in with Google still works |
| To do | Read the service's own status page. If messages are refused and not merely late, check the mail authentication records of `superseo.codonic.dev` and the key in `MAIL_KEY_FILE`. If one person's address bounces, they correct it on their profile. If the service is gone for more than a day, change it: it sits behind one interface, and the change is its key, its records and `MAIL_FROM` |
| Over when | An emailed sign-in link arrives, the queue has drained, and delivery reports come in again |

**"Runs alone until" is wrong.**

| | |
|---|---|
| Signs | Work stopped before the date that Today showed. Or a `stop` notice named a first stop that is not real. Or the alert that `runway.compute` has not run |
| By itself | The date is worked out again after every event that can move it and once a day, so a stale value corrects itself. Nothing is sent and nothing is held because of this number. It only informs, and `runway.low` only sends a notice |
| To do | Read `queue.runway_get` for the product: it lists the streams with their dates, and names what stops first and why. Compare the stream that is wrong with the five things its date is the earliest of: the end of the standing approval it runs under, the day its planned items run out of approvals, the day its budget runs out, the day a connection or a sign-in it needs will lapse, and a decision that keeps waiting and blocks it. Then check that the product's date is the earliest of its running streams, and that the organization's first stop and "Runs alone until" are the earliest and the latest of its products' dates ([28-running-alone.md](28-running-alone.md) §6). A wrong date comes from a wrong record among these, such as a connection with no known end. If the job is stuck, the runbook for a queue. If a false `stop` went out, the person answers "Leave it until", and the case becomes a test |
| Over when | `queue.runway_get` agrees with the five, and the job runs on its hour |

**More, in short.**

| Incident | What to do |
|---|---|
| A secret leaked | Change it at once, by the table in [24-security.md](24-security.md) §8, at the provider first. Find where it leaked from the planted-secret test's method: search logs, traces and answers. End every agent login if a session or token secret is involved. Write down what could have been done with it, from the audit log |
| A bad release | `infra/deploy.sh --rollback`. Sending can be turned off first if the fault is in a sender. The fault becomes a test before the fix is deployed |
| The disk fills | The alert comes at 70%. Logs are capped, so look at the database volume: the largest tables are the monthly partitions, and old ones are dropped by their kept-for period. Enlarge the volume, which needs no rebuild |
| The server is lost | `infra/rebuild.md` (§8). Sending stays off until the reconciling job has run |
| A migration fails | The deploy stops before the new API starts, so the old release is still serving. Fix the migration in a new file. If a destructive one half ran, restore the backup the deploy took |
| The broker could not enter a sign-in code | The session becomes a hand-off, as every code was before D62. If it repeats for one account, set its code source to `none` with `account.code_source_set` and look at the site: a new kind of challenge at sign-in also pauses the standing approvals of that account (`account_warning`) |
| Decisions were taken by default that should not have been | `decision.list` shows what was taken and what will be, and `decision.undo` undoes one while it can still be undone. An admin can lengthen the wait with `settings.default_wait_set`, up to 168 hours |

Additional operational runbooks live under `infra/runbooks/`: `web-search-blocked.md`, `payments.md`, and `changing-domains.md`.
(`superseo_backup` carries `login replication` for WAL/base backups; base-make uses `--from-stdin` piping by default unless `pg_hba.conf` enables direct replication.)

## 14. What changes when a second organization joins

The tenancy is in place from the start, so nothing is rebuilt. These things are added, and
all of them come before the lawyer's audit that the owner set as the gate (D29).

| Area | Now | With a second organization |
|---|---|---|
| Stacks | One | A staging stack, where each release runs first, with its own database and no real mailbox (00 §6) |
| The admin app | `ops` on the server | The admin app and its MCP server, since two organizations need levels, limits and support (phase 7) |
| Observability | The owner's organization at Full | A ceiling for the new organization, below Full, and the tests that every way out honours it ([26-testing.md](26-testing.md) §11) |
| Backups | Nightly, a day at worst | Continuous archiving of the database's change log, for a loss of minutes, and a restore test that restores one organization's export |
| One organization starving another | Not possible | Limits per organization on runs at once, browser sessions and jobs, and a queue order that takes turns between organizations |
| The cloud broker | Two sessions on the server, open-web and signed-in together (D58) | Its own server, since browsing is what grows, and the cloud profiles move to it with a fresh sign-in |
| Runners | The owner's Mac mini, with the cloud as the second place | One per organization that wants signed-in work from its own address, each enrolled by its own admin. The platform team sees health only. The switch "Signed-in sessions in the cloud" is set per organization |
| Google's mail scope | A personal or internal app for the owner alone | Google's verification, or the self-hosted route with the customer's own Google client (04 §6). This is phase 9 |
| Model budgets | One budget | A budget and an allowance per organization, and the platform's own budget kept apart |
| Alerts | To the owner | Split: the operator's alerts, and each organization's own notifications. A second person who can be paged |
| Notices and working alone | One organization, whose owner is also the operator. Its backup person is its second member | Each organization sets its own backup person and its own wait before a decision is taken by default. A `stop` that reached nobody pages the platform admin, who sees which organization and never the text. The admin app shows counts of standing approvals for each organization (§9.1). The platform's own mail is sized for every organization's notices and digests |
| Request tracing | None | A tracing system, since "which organization is slow, and where" is now a question |
| The database | One instance, direct connections | A connection pool in front of it. The caller settings are already safe for one (24 §2) |
| Support | None needed | "View as" with its limits, and the customer's own access log of every support session (D48) |
| The server | 4 cores, 8 GB | 8 cores, 16 GB, or the database on its own server |

## 15. Build order

| Phase ([06-phases.md](06-phases.md)) | From this chapter |
|---|---|
| 0 | The server, the private network, the firewall, the five names and their certificates. The Compose stack without the broker. Configuration and secrets. The mail-sending service for the platform's own mail, with its records and its delivery reports. `migrate`, `deploy.sh`, the release record. The nightly backup and the first restore drill. Health checks, the outside checker, the heartbeat, logs. The admin route table with the `ops` tool, for model keys, routes, prices and the first kill switches |
| 1 | The metrics store with the alerts for queues, model providers and spending |
| 2 | The full rebuild, done once on purpose. `kill.outbound` and the check at sending. The send states `sending` and `sent`. The notifier's three jobs, Expo push and web push, the sweep's two new jobs, `decision.default` and `standing.expire`, and `runway.compute`. The alerts of §9.1, the page for a `stop` that reached nobody first of all. The runbooks for a standing approval that released something wrong, for a `stop` that was not delivered, for the platform's own mail and for "Runs alone until" |
| 3 | Alerts for collectors and for sources that forget. The `broker` container and its network, for open-web reading only |
| 4 | The mailbox alerts and its runbook, with the trip `mail_health`. The reconciling job, with its first step that pauses every active standing approval after a restore |
| 5 | Signed-in sessions on the broker, with its `profiles` volume and the alert for waiting sessions. The runner on the Mac mini, its signed releases, its alerts and its runbook. The fall-back to the cloud, tried once with the Mac mini switched off (D58). Sign-in codes entered by the broker, with `browser.code_entered` in the access log and never a code in a log (D62) |
| 7 | AdminOperations takes over from the dashboards for jobs, queues and switches. The admin app shows the counts of §9.1 for each organization |
| 9 | Everything in §14 |

[browser]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/agent_browser_control.md
[mail]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/email_outreach.md
