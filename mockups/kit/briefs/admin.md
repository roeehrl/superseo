# Group `admin`: running the platform

Folder `mockups/screens/admin/`. Page `admin`, row `Running the platform`, shell `admin`.
The admin app is a separate app for the platform's owner. It always uses the night theme and
its own menu. Read `docs/design/05-apps.md` section 3 and `02-data-model.md` sections 2 and 3.
The platform is in its internal phase: Codonic is the only organization. Show that honestly.

| name | title | order | nav | crumbs |
|---|---|---|---|---|
| AdminOperations | Operations | 1 | operations | Platform / Operations |
| AdminCustomers | Customers | 2 | customers | Platform / Customers |
| AdminAbuse | Abuse | 3 | abuse | Platform / Abuse |
| AdminSupport | Support: view as | 4 | support | Platform / Support |
| AdminRecords | Records | 5 | records | Platform / Records |
| AdminRunners | Runners | 6 | runners | Platform / Runners |
| AdminConnectors | Connectors | 7 | connectors | Platform / Connectors |

## AdminOperations
Jobs, queues and failures. The workers' health. Queue depth as a chart. Failed jobs as a
table. The two switches that stop things: one organization's agents, or all outbound sending,
each behind a confirmation.

## AdminCustomers
The organizations: only Codonic, and an honest empty state for the rest. Codonic's detail: its
plan (Internal), its limits, its feature switches, and the ceiling on what it sees of the
platform's own material (Outcomes, Summaries, Read, Full), with an override per subject.

## AdminAbuse
Bounces and complaints per organization against their limits, as charts with the limit lines.
One flag: a mailbox that paused itself. Outbound volume. Suspending an organization.

## AdminSupport
"View as": owner only, a fresh sign-in, a typed reason, 30 minutes, read-only by default, and
a banner that cannot be dismissed. The form to start one. An active session with its
countdown. The history. The statement that each session is written to the customer's own
access log.

## AdminRecords
The audit log, agent logins and their calls, the "view as" history, and app releases, as
tables with filters.

## AdminRunners
The version and health of customers' runners, never their contents. One runner: its version,
when it was last seen, sessions today, its update channel, and its signed release.

## AdminConnectors
The platform's own app credentials for each provider (keys are write-only), quota use as bars,
health, and the dated changes (Reddit's public API closing in March 2027, the Chrome Web
Store API v1 ending on 30 June 2027).
