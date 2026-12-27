# The watching of the platform

Chapter 25, sections 9, 9.1, 10 and 11.

```
programs --- /metrics -----------------> metrics (Prometheus)  decides what is wrong: prometheus/rules
the server: superseo-watch -> a file --> host (node_exporter) -> metrics
metrics --- ALERTS --------------------> grafana   page: Pushover and email at once
                                                   warn: one email a day, at 06:00 UTC
an outside checker --------------------> its own push and email, when the server itself is gone
```

| File | Holds |
|---|---|
| `prometheus/rules/*.yml` | Every alert, with its line, its wait, its level and its sentence |
| `numbers.ts` | Every number that a rule or a dashboard reads: which program gives it, its labels and what it means |
| `grafana/provisioning/alerting` | Where a page and the summary of the day go, and their words |
| `dashboards.ts` | The five dashboards. `node infra/metrics/dashboards.ts` writes their files |
| `host/` | What runs on the server itself: `superseo-watch` every minute, `superseo-say` after a backup and after a drill, and `install.sh` |
| `../logs/journald.conf`, `../logs/shapes.json` | The journal's limits, and what a secret looks like in a log |
| `monthly-cost.csv` | Section 11, with a column for the invoices of a month |
| `tests/`, `test.sh`, `check.ts` | Each alert over invented series, and the files held against each other |

Nothing is set in the pages of Grafana: a change there is gone at the next start. An alert is not switched off, its rule
is changed.

## The first setup

1. **The push service.** An account at pushover.net, its app on the phone, and in the phone's settings the right to
   ring through silence ("critical alerts"). The account's page shows the user key, which is the secret `pushover_user`.
   "Create an Application" there gives the token, which is the secret `pushover_token`. Give both with
   `infra/secrets/secrets.sh`.
2. **The email.** In `infra/.env`: `PAGER_MAIL_TO` is where pages and the summary go, and it should not be an address at
   the platform's own domain. `PAGER_MAIL_FROM` is a bare address at the domain that Brevo has authenticated. They go
   out over SMTP (`smtp-relay.brevo.com:587` by default) with `PAGER_MAIL_USER` (the Brevo SMTP login) and the secret
   `pager_mail_key` (the Brevo `xsmtpsib-...` SMTP key). Another service overrides `PAGER_MAIL_HOST` and `PAGER_MAIL_USER`.
3. **The server.** `sudo bash infra/metrics/host/install.sh`, before the stack starts. `infra/deploy.sh` runs it too.
4. **The outside checker.** A hosted one, with its own push to the phone. Any that can do these seven:

   | It asks | How often | It pages when |
   |---|---|---|
   | `https://<app name>/healthz` | Every minute | There is no 200, three times |
   | `https://<api name>/readyz` | Every minute | There is no 200, three times |
   | `https://<runner name>/readyz` | Every minute | There is no 200, three times |
   | `https://<admin name>/healthz` | Every minute | It **does** answer |
   | `https://<admin API name>/healthz` | Every minute | It **does** answer |
   | The worker's heartbeat: its address is the secret `heartbeat_url` | Expected every 5 minutes | None for 10 minutes |
   | The backup's heartbeat: its address is the secret `backup_heartbeat_url` | Expected every day | None for 26 hours |

5. **Try a page.** Stop the worker with `docker compose stop worker`. After 10 minutes the phone rings, and an email
   comes: "The worker has given no sign of life for 10 minutes". So does the outside checker's page. Start it again, and "ended" follows.

The dashboards are at `DASHBOARDS_ORIGIN`, port 3000 of the admin name, in the private network alone. The user is `admin` and the
password is the secret `grafana_password`.

## Every day, and every month

- The summary comes every day after 06:00 UTC, on a day with nothing wrong too. **A day without it means that the watching
  is broken.**
- A page is repeated every minute on the phone until it is acknowledged there, for 50 minutes, and again after 4 hours while it holds.
- On the first of a month: write the sums of the invoices into the last column of a copy of `monthly-cost.csv`. The column
  before it says where each figure is. The dashboard "Models and what they cost" has those of the models.

## Changing something

```
node infra/metrics/check.ts                                    the files agree, and which numbers no program gives out yet
node infra/metrics/check.ts --given                            the same, and such a number is a failure: before a release
bash scripts/with-lock.sh bash infra/metrics/test.sh           this, superseo-watch, and every rule in the rule tester
journalctl CONTAINER_NAME=superseo-worker-1 -o cat --since -1h the log of a program
```

A new alert is a rule with `level`, `says` and, where section 13 has one, `runbook`. It gets a test in which it stays quiet and one
in which it fires. Its number is a line of `numbers.ts`, and one that has to be there at all times is also asked for by the
rule `NumberMissing`: an alert over a number that is gone would never fire.

A program gives a number its own name by `superseo_<program>_` and the name in `numbers.ts`. The API gives its numbers on port
8081, which Caddy does not forward: whatever is on port 8080 can be asked for from the internet. No label holds a name, an
address or a text. An organization is its id.

An alarm that a program knows by itself needs no number. It writes a line to its log with the field `alert`, and
`level_of_alert: "page"` where it must ring. `superseo-watch` finds it within a minute, and the rules `LoggedAlarm` and
`LoggedWarning` send it on.
