# 02 — Data model

Tenancy, roles, walls and the tables. Everything is **Proposed**. Column lists are left to the
migrations. This file fixes what exists and who may see it.

The tables and fields that the later chapters add are listed with these in
[27-data-model-full.md](27-data-model-full.md). The records by which the platform works
alone for days are from [28-running-alone.md](28-running-alone.md) (**Decided**, D59 to D62,
with proposed detail), and are marked "new, 28" below.

## 1. Tenancy

- Every customer row carries `org_id`. Platform rows, such as the shared knowledge base and
  the rulebook, carry none and are written only from the admin API.
- Each request runs in one transaction that first sets the caller: identity, app (`app` or
  `admin`), organization, role, and for agents the agent type and run. Row-level security
  reads those settings. The API still filters in every query, and the policies are the
  backstop.
- The database role the API uses cannot bypass the policies and does not own the tables.
- A session carries its app. A role counts only in its own app: a platform admin who opens the
  main app is an ordinary member there.
- An isolation test runs for every table: a second organization's session sees no rows and
  fails every write. A table missing from the table-to-shape map fails the build.

## 2. Roles

| Where | Role | May |
|---|---|---|
| Main app | Owner | Everything, including billing and deleting the organization |
| Main app | Admin | Members, connections, the autonomy table, per-site routes, the "posts as you" switch of a by-hand site (D60), where an account's sign-in codes come from (D62), how long a decision waits for a person (D61), the backup person, sign-in and observability switches, instructions for the whole organization |
| Main app | Member | Products, campaigns, drafts, approvals, standing approvals, leads, chats |
| Main app | Viewer | Read only |
| Admin app | Owner, admin, scoped admin, read-only support | As in InAction. Scope filters which organizations a person sees |
| Worker | Agent types | Each type has a fixed set of operations it may call ([03-agents.md](03-agents.md) §2) |

Who may approve a release is a setting per organization: any member by default, or admins
only, or the member who owns the connected account. The same setting says who may give,
renew or resume a standing approval (D59). No agent can do either, whatever its role
([01-operations-and-mcp.md](01-operations-and-mcp.md) §4).

## 3. Walls

These have no route and no policy in the admin app, in "View as" included:

- the contents of mail threads and messages;
- repository code and anything derived from it that quotes it;
- chat threads;
- browser profiles, cookies, recordings and live views;
- the vault, and every provider credential.

The platform team sees counts, health and costs for them, never contents. Every support
session, and every admin operation that names a customer, writes a row in that customer's own
access log.

## 4. Tables

### Identity and access

| Table | Holds |
|---|---|
| `identities`, `sessions` | People and their sign-ins, with the app each session belongs to |
| `organizations`, `memberships` | Customers and their people |
| `org_settings` | The observability ceiling set by the platform, the organization's own switch, the autonomy table, who may approve, the sign-in setting, per-site route overrides. New, 28: `default_wait_hours`, how long a decision waits for a person before the platform takes its own recommended option (24 by default, 0 to 168), and `backup_person_id`, the member who is also told when a `stop` notice is not acted on |
| `mcp_clients`, `mcp_logins`, `api_tokens` | Registered clients, approved agent logins with level and organization, token hashes |
| `mcp_calls` | The call log |
| `gui_prefs` | A person's own settings per identity and app: the showing level, the mode (Simple or Power) and the theme (day or night) |
| `audit_log`, `access_log` | Every change with both identities. The customer-visible log of which agent or support person read what |

Views and links are not stored. The hub keeps a tab's last reported state in memory, and
each intent writes one audit row.

### Products and plans

| Table | Holds |
|---|---|
| `products` | One thing to be discovered, with its type and its `key`: a short key, unique in its organization, used in addresses (`/p/:product`, [18a-screens-product-work.md](18a-screens-product-work.md) §4) |
| `product_sources` | Links, repositories through the GitHub app, store pages, with what was learned from each |
| `product_profile` | What the platform understands about the product, versioned, with the questions it still has |
| `facts`, `never_say` | The sheet of true facts and the list of things never to say, per organization and per product |
| `audiences` | Defined audiences |
| `plans`, `plan_items` | The plan for a product. Each item carries its reasoning, dated evidence, rejected alternatives, confidence, gates and lead times. A proposed item also carries `answer_by`, `default_action` and `defaulted_at` (new, 28: see below the tables) |
| `campaigns` | A plan of action for one product and one audience |
| `tasks` | One piece of work in the queue: kind, venue, route, text tier, due date, owner, state. A by-hand task is optional work: one that nobody does ends as `not_posted` and blocks nothing (D60) |

### Drafts, releases and placements

| Table | Holds |
|---|---|
| `drafts`, `draft_versions` | Text for a venue. Each version records its author: an agent, the person, or the person's coding agent |
| `guardrail_checks` | Every check run on a version, and what it flagged |
| `approvals` | One row for every item that leaves in a person's name, and for every request that waits: its exact payload and hash, who approved it, under which session, through which channel, and when it expires. New, 28: `kind` is `item` (a person's yes for that item), `standing` (the item left under a standing approval: the row names it in `standing_approval_id`, has the item's own hash and no `decided_by`) or `breakpoint` |
| `standing_approvals` | New, 28 §2.1 (D59). A scope a person approved once: one product, one kind from a closed list, one place, one account and one route, with caps, a budget, an end date, three example drafts, a fingerprint, and its state (`proposed`, `active`, `paused`, `ended`, `declined`). Given, renewed and resumed only by a person |
| `placements` | What went out: the address, the route used, whether a person or the platform posted it, when it was verified live |
| `links` | One tagged link per placement, and store campaign tokens per channel |

### Venues and accounts

| Table | Holds |
|---|---|
| `venues` | The rulebook, owned by the platform: network and community, self-promotion rules, the route for each action, the text tier, pacing, gates, when it was last verified |
| `org_venue_overrides` | The organization admin's per-site route override, and stricter pacing. New, 28 §3 (D60): `autopost`, the switch "Let the platform post here as me" for a by-hand site, with the accounts it is on for |
| `accounts` | A connected account on a network: age, standing, promotional share, recent activity, and `runs_on` (new, D58): where its signed-in sessions run, `runner_first`, `cloud_only` or `runner_only` ([04-connections-and-browser.md](04-connections-and-browser.md) §7.1). New, 28 §5 (D62): `code_source`, where the platform may take a sign-in code for the account: `none`, `authenticator`, `mailbox_rule` or `both` |
| `connections` | A provider connection: kind, scopes, health, where its credential lives |
| `vault_entries` | Encrypted sign-in secrets for cloud sessions, write-only, sealed to the cloud broker's key (D58). On a runner they stay on the machine and the platform holds only a label. An entry has a kind: a password, or `totp_seed` (new, D62), an authenticator secret from which the broker computes a sign-in code and types it. No agent and no screen sees the secret or a code |
| `connection_secrets`, `provider_keys`, `org_keys` | A connection's credential, the model providers' keys, and each organization's data key that encrypts its secrets, all write-only ([24-security.md](24-security.md) §8) |
| `browser_profiles`, `browser_sessions`, `recordings`, `handoffs` | Profiles, at most one per account in each place (D58): `place` is `cloud` or `runner`, with the runner's id. A profile is made by a sign-in in its place and is never copied or moved. A cloud profile is an encrypted file on the server, and its row holds the file's wrapped key (`wrapped_key`, new). Sessions with their task, allow-list and the place they ran in, recordings, and steps waiting for a person |
| `runners` | Enrolled machines: version, health, last seen |

### CRM and mail

| Table | Holds |
|---|---|
| `leads`, `lead_events` | People and organizations, their kind (buyer, partner, editor, creator, reviewer, curator, maintainer, contributor), stage and history |
| `mail_threads`, `mail_messages` | Threads from the outreach mailbox, each tied to a lead, with the sorted kind of each reply |
| `sequences`, `sequence_steps` | Sequences with caps and dates, released by a person's yes or under a standing approval of the kind `email_first` |
| `suppression` | The do-not-contact list, one per organization and applied to every campaign |
| `mail_health` | Daily counts of sends, bounces and complaints per mailbox |

### Numbers

| Table | Holds |
|---|---|
| `metric_sources` | What is collected for a product, how and how often |
| `metric_snapshots` | Each collected value with its source, fetch time and a pointer to the raw response |
| `samples` | Repeated observations: a store or web search result, an AI answer, with engine, setting, date and whether the product was named |
| `insights`, `revisions` | What the platform noticed, and the campaign changes it proposes. A proposed revision carries `answer_by`, `default_action` and `defaulted_at` (new, 28) |

### Agents, knowledge and cost

| Table | Holds |
|---|---|
| `agent_types`, `agents` | The roles, and the organization's orchestrator, supervisors and own subagent definitions |
| `instructions`, `instruction_versions` | Layers: platform, product-type playbook, organization, product, campaign, role. Each change has an author and a diff |
| `runs`, `run_steps` | A run as a tree of steps with time and cost |
| `run_content` | What went into and came out of each step, stored apart from the trace so levels can be enforced |
| `knowledge_items` | The shared knowledge base: a tactic, its sources, confidence, product types, when it was last verified |
| `org_lessons` | What one organization's results taught, private to it. A proposed lesson carries `answer_by`, `default_action` and `defaulted_at` (new, 28) |
| `learning_proposals` | The ledger: each proposed change to knowledge or instructions, with its diff, evidence, comparison result and decision |
| `chat_threads`, `chat_messages` | Conversations with the orchestrator, a supervisor or a subagent, private to their owner unless shared |
| `model_calls`, `budgets` | Tokens and cost per call, and budgets per organization, product, campaign and agent |

### Platform

| Table | Holds |
|---|---|
| `events` | The hub's source: every change, numbered per organization |
| `notifications`, `devices` | One notice for each thing people are told about, with its urgency (`stop`, `needs_you`, `fyi`), who acted on it, and who left it until when (`snoozed_until`, `snoozed_by`: new, 28 §8.2). Push tokens |
| `notification_rules` | New, 28 §8.4. The platform's rule for each event: its urgency, its channels, its nudge times and who is reached. Platform rows |
| `notification_prefs`, `notification_schedules` | Per-person channel preferences by urgency/event and digest/quiet-hours schedules |
| `notification_deliveries` | New, 28 §8.4. Every notice sent: to whom, on which channel, when, and when it was opened |
| `weekly_reviews` | New. One person's weekly review of one week: when it was opened and closed ([27-data-model-full.md](27-data-model-full.md) §22) |
| `ai_providers`, `models`, `model_routes`, `prices` | Providers with write-only keys, each model with its capabilities, a route of (provider, model) pairs per task with its kind (fixed, by rule, by decision model), prices as data |
| `evaluations`, `eval_runs` | The saved cases that gate a change to a platform instruction |
| `feature_switches`, `plan_limits` | Switches and limits per organization |
| `provider_apps` | The platform's own app credentials at Google, GitHub, X and others, with quota use |

**Records that wait for a decision** (new, 28 §4, D61). Each record that waits for a
person's decision carries three fields: `answer_by`, the time by which an answer is asked.
`default_action`, what the platform does when that time passes with no answer. And
`defaulted_at`, set when it did. The tables are `plan_items`, `campaigns`, `audiences`,
`revisions`, `org_lessons`, `prompt_sets`, and each open question inside `product_profile.questions` (jsonb). A default is taken only where it
can be undone. No fact is ever confirmed by default and no approval is ever given by default
([27-data-model-full.md](27-data-model-full.md) §19).

**Until when the platform runs alone** (new, 28 §6). `products` and `organizations` each
carry `runs_alone_until`, `first_stop_at` and `first_stop`: the date, and what stops first
and why. A product also carries `streams`: each kind of its planned outward work in one
place, with its date. A product's date is the earliest among its running streams. The
organization's first stop is the earliest date among its products, and it runs alone until
the latest of them. A job writes them.

## 5. Keeping and deleting

- High-volume, append-only tables are partitioned by month: `events`, `run_steps`,
  `model_calls`, `metric_snapshots`, `samples`, `mcp_calls`, `audit_log`,
  `notification_deliveries`, `search_rows`, `access_log`, `security_events`,
  `webhook_deliveries`.
- Recordings and raw responses are files in R2, or on the runner, with a kept-for period per
  kind that the organization can shorten.
- Deleting an organization removes its rows and files as a unit. It is a `person` release, and
  no standing approval covers it.
- Mailbox content is never used to improve shared knowledge or shared models.
