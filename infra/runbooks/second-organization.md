# What changes when a second organization joins

Chapter 25 section 14. The organizations are kept apart from the first day, so nothing is rebuilt. This is what is added, in an order that works.
**All of it comes before the lawyer's audit, and the audit comes before the first customer who is not you.**

## Before you invite them

| | Now | With a second organization | How |
|---|---|---|---|
| **A staging stack** | One stack | Each release runs there first, with its own database and no real mailbox | A second, small server by [FIRST-SETUP.md](../FIRST-SETUP.md), with other names, buckets and keys. A Host of its own in `~/.ssh/config`, and then `SUPERSEO_SERVER=superseo-staging infra/deploy.sh <commit>` |
| **The size of the server** | 4 cores, 8 GB | 8 cores and 16 GB, or the database on its own server | Hetzner's console, "Rescale", with the server off. Then `WORKER_JOBS` and `BROKER_MAX_SESSIONS` |
| **The backup** | Each night: a day is lost at worst | Continuous WAL archiving (minutes lost at worst) and single-organization restore drill | Requires `services/db` + companion WAL archive/restore pipeline (age-encrypted R2 upload) and single-org export restore support in `infra/restore-drill.sh` |
| **Google's review** | An app for yourself | Google verifies the app for Gmail, or the customer brings a Google client of their own | Weeks. Begin with it |
| **The other providers' reviews** | You are a tester of your own app | LinkedIn, and Meta for Threads, review the app | At each provider |
| **A second person who can be paged** | You | Someone who answers when you sleep | Pushover, and `ops call staff.invite` |
| **Tracing of requests** | None | "Which organization is slow, and where" is a question now | Requires OpenTelemetry instrumentation and `OTEL_*` config in `services/api` and `services/worker`, plus a pinned collector/store Compose overlay |
| **The database's connections** | Direct | A pool in front of it. The settings of a caller are safe for one | Requires a pinned PgBouncer image (transaction mode) with separate direct URL for `migrate`, updated `DATABASE_URL_*` files, and pool metrics |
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
- **The platform's own mail** now carries everybody's notices and digests. Look at the plan at Resend.
- **A fault is asked twice**: is it one organization, or all? `kill.org_agents` and `abuse.sending_suspend` stop one, and `kill.outbound` stops everybody.
