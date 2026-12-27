# Runbooks

What to do when something goes wrong, one page for each case of chapter 25 section 13. An alert names its page: "The runbook:" in the
email, and "Runbook" on the page, is the heading of one of these.

| The runbook | When |
|---|---|
| [A model provider is down](model-provider-down.md) | Calls to Anthropic or Gemini fail |
| [A data provider is down, or a connection lost its health](data-provider-or-connection.md) | Numbers stop, or a connection says "lost health" |
| [The web search is blocked](web-search-blocked.md) | Searches of the open web fail, or find much less than before |
| [A mailbox pauses itself](mailbox-paused.md) | Bounces, a complaint, a block or a high spam rate |
| [A queue backs up](queue-backs-up.md) | The oldest job waits too long |
| [The runner goes offline](runner-offline.md) | The Mac mini does not answer |
| [A model budget runs out](model-budget.md) | Runs end as `stopped_budget`, or spending is three times the usual |
| [A browser session hangs](browser-session-hangs.md) | Sessions are closed for no progress, or wait for a place |
| [A standing approval released something wrong](standing-approval-wrong.md) | Something left that should not have. **Stop the sending first** |
| [A `stop` notice was not delivered](stop-not-delivered.md) | A stop reached nobody |
| [The platform's own mail is down](platform-mail-down.md) | Sign-in links do not arrive |
| ["Runs alone until" is wrong](runs-alone-wrong.md) | The date on Today was not true |
| [A payment, or NimerPay](payments.md) | A plan was paid for and is not there, or NimerPay's events do not arrive |
| [A secret leaked](secret-leaked.md) | At the least doubt |
| [A bad release](bad-release.md) | Something broke with a deploy |
| [The disk fills](disk-fills.md) | Over 70% |
| [The server is lost](server-lost.md) | It is gone, or was taken over |
| [A migration fails](migration-fails.md) | A deploy stops at `migrate` |
| [The broker could not enter a sign-in code](sign-in-code.md) | Codes become hand-offs |
| [Decisions were taken by default that should not have been](decisions-by-default.md) | The platform decided, and you would have decided otherwise |
| [Changing domains](changing-domains.md) | Moving `BASE_DOMAIN` or any overridden origin |

Regular operational drills and their schedules are in [../drills.md](../drills.md). What is added when a second organization joins is in [second-organization.md](second-organization.md).

## How the pages are written

- **Mac** is your own machine, in the folder of this repository. **Server** is `ssh superseo`, and there always the folder
  `/opt/superseo/infra`.
- `docker compose run --rm ops ...` is the admin app from the command line, as you. `read` changes nothing. `call` on something dangerous
  first says what it would do, and does it only with `--confirm`. A platform with two owners adds `--as <email>`.
- An operation of the main app, such as `standing.end`, is a button on the page that is named, and a tool of your coding agent.
- Read "By itself" before you do anything. Most of these heal alone, and what stopped is the safe state.

## The five things to know first

**Stop all sending, now.** Every email, post and browser write of every organization. Nothing is lost: it waits. **Server:**

```
docker compose run --rm ops call kill.outbound --on --reason '<why>' --confirm
```

The same with `--on false` lets it go on. **When the API or the database does not answer**, the hard form. **Mac:**

```
infra/deploy.sh --switch OUTBOUND off
infra/deploy.sh --switch AGENTS off
infra/deploy.sh --switch MCP off
```

**What runs, and since when. Mac:**

```
infra/deploy.sh --status
```

**What a program says. Server.** The programs are `api`, `admin-api`, `worker`, `broker`, `caddy`, `postgres`, `redis`, `searxng`, `metrics` and `grafana`:

```
journalctl CONTAINER_NAME=superseo-worker-1 -o cat --since -1h
```

**Start one program again. Server.** It is safe: what the worker was doing is taken up again.

```
docker compose restart worker
```

**The state of every switch. Server:**

```
docker compose run --rm ops read kill.list
docker compose run --rm ops read switch.list
```

## Every switch

A switch is asked at the last step before the effect, so an item that was let go a moment before still stops. What it stops waits and is not dropped, except that
an approval can expire meanwhile. `ops` stands for `docker compose run --rm ops`, on the **Server**.

| To stop | Do | Goes on |
|---|---|---|
| All sending, of everybody | `ops call kill.outbound --on --reason '<why>' --confirm`. The hard form: `infra/deploy.sh --switch OUTBOUND off` | Reading, drafting, checking, approving |
| The agents of one organization | `ops call kill.org_agents --org_id <id> --on --reason '<why>' --confirm`. Of all: `infra/deploy.sh --switch AGENTS off` | Its people in the page |
| The agents, or all outbound work, of your own organization | "Pause all agents" and "Pause all outbound work" on Control | The page |
| One product | The product's pause on Control (`product.pause`) | The others |
| What leaves under one standing approval | Pause or end it, on its page. Only a person who may approve resumes it | Approval item by item |
| Posting as you on one site | "Posts as you" off, on VenueDetail (`venue.autopost_set`) | Work by hand there |
| Posting on one network | Its route to By hand, on VenueDetail. For everyone: AdminRulebook | Drafting for it |
| One sequence of emails | Pause it, on SequenceDetail | The others |
| One mailbox | Pause it, on Mailboxes. From outside: `ops call abuse.mailbox_suspend --org_id <id> --mailbox_id <id> --reason '<why>' --confirm` | Reading its replies |
| All sending of one organization | `ops call abuse.sending_suspend --org_id <id> --reason '<why>' --confirm` | Its reading and drafting |
| One organization wholly | `ops call abuse.suspend --org_id <id> --reason '<why>' --confirm`. Its sign-in shows a notice | The others |
| One model provider | `ops call provider.disable --provider <anthropic or gemini> --reason '<why>' --confirm` | The other one |
| All browser sessions | `ops call kill.browser --on --reason '<why>' --confirm` | What needs no browser |
| One runner | Revoke it, on Accounts | The cloud |
| One agent login | End it, on Agent logins. Every call of a connector: `infra/deploy.sh --switch MCP off` | The page |
| Every change, by anybody | `ops call switch.set --key read_only --is_on --reason '<why>' --confirm` | Reading, and the switches |
| Everything that runs | `docker compose stop worker` | The API, for reading |

**Afterwards, each time**: write down when it began, what you saw and what ended it. What was a fault of the platform becomes a test
before it is mended (chapter 26). A switch does not turn itself back on: look at `kill.list` once more.
