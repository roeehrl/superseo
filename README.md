# SuperSEO

SuperSEO is a platform that gets an organization's products discovered. An organization
registers its products. The platform learns what each one is, works out who would want it and
where those people are, does the work, and then tracks what went out and what it produced.

It is built to work alone for days. Nothing leaves in a person's name unless a person approved
it: either that exact item, or a standing approval whose scope the item is inside. A person
sets the course about once a week. The platform stops itself when something is wrong, and
reaches the person by email and by notices in the app when it needs them.

It covers search engines, AI answers, app stores, open-source discovery, community outreach and
email outreach. It treats a free app, a paid app, an open-source project and a security product
as different problems with different plans.

## What this repository holds

| Part | What it is |
|---|---|
| `docs/design/` | The design of the full platform, end to end. The code is written to it |
| `apps/app` | The main app: the web, iOS and Android from one source |
| `apps/admin` | The admin app of the platform's own team. It is reachable in the private network alone |
| `services/api` | The API behind both apps, sign-in, the MCP endpoints for coding agents, and the webhooks of providers |
| `services/worker` | The jobs: agent runs, collecting, sending, notices, schedules |
| `services/broker` | The browser that works on sites. It runs on the server, and on a machine of the customer as the runner ([its README](services/broker/README.md)) |
| `services/db` | The migrations, the seed, and the isolation of one organization from another |
| `packages/` | What they share: the contract of every operation (`api-contract`), its client, the MCP layer, the agents, the model layer, the guardrails, the connectors to providers, the protocol of the browser, the sealing of secrets, the words, the design system, the frame of the screens, and the test helpers |
| `infra/` | One server from nothing: Compose, Caddy, deploys, secrets, backups, watching, the build, and the runbooks |
| `scripts/` | What a developer runs: services, install, one program for real, the checks |
| `mockups/` | The sources of every screen and workflow diagram in the design. They are built with `mockups/build.py` (see [mockups/README.md](mockups/README.md)) |
| `docs/brainstorm/` | What the owner asked for, what the owner decided, and what was proposed |
| `reports/`, `research_notes/` | The research report and the notes behind it |
| `pitch/` | The deck and the narrated films |

**What is not built yet** stands in the generated lists `unbuilt.generated.json`: the API's operations, the worker's jobs, the
provider adapters, and the screens of each app. A release does not start while one of the first three has an entry. No
part of it has run against a real provider, a real server or a real phone: part 16 of the first setup lists what to watch.
Legal questions were left out of the design: the owner's lawyer audits the system once it is ready.

## Running it on your own machine

With Node 22.18 or newer, pnpm 10 (`corepack enable`), PostgreSQL 16 and Redis. No account and no key is needed:

```
bash scripts/install.sh                            the dependencies. Never a plain pnpm install
bash scripts/dev-services.sh                       PostgreSQL and Redis, started when they are down
pnpm --filter @superseo/db db scratch <name>       a database, migrated and seeded. It prints the address
pnpm --filter @superseo/api sample <address>       two sample organizations, and sessions to call the API with
bash scripts/dev-run.sh main <address> --web       the main API, for the web app of this machine
bash scripts/dev-web.sh app                        the main app, on http://localhost:8081
pnpm check                                         lint, types and every test
```

`dev-run.sh` also takes `admin` and `worker`, and `dev-web.sh` takes `admin`, on port 8082. [CLAUDE.md](CLAUDE.md) has every command, the layout and the rules of the code.

## Running it for real

| Read | When |
|---|---|
| [infra/FIRST-SETUP.md](infra/FIRST-SETUP.md) | A new server and nothing else: every account, then each step to the first organization, the runner and the phone app |
| [infra/runbooks/README.md](infra/runbooks/README.md) | Something is wrong: one page for each case, and how to stop everything |
| [infra/rebuild.md](infra/rebuild.md) | The server is lost |
| [infra/DEVICE-CHECKLIST.md](infra/DEVICE-CHECKLIST.md) | What to try by hand on a real iPhone and a real Android phone |
| [infra/metrics/README.md](infra/metrics/README.md) | What is watched, and what pages |
| [.github/workflows/](.github/workflows/) | The build at GitHub: `change` for a pull request, `main` for a push to `main`, `nightly`, `monthly`, and `runner` for a release of the runner |

A release goes out with `infra/deploy.sh <commit>` and back with `infra/deploy.sh --rollback`.

## Notes

| File | What it holds |
|---|---|
| [00-overview.md](docs/brainstorm/00-overview.md) | The idea on one page, the terms, and how to read the status labels |
| [01-product.md](docs/brainstorm/01-product.md) | What the platform does: products, plans, campaigns, drafts, follow-through, learning |
| [02-connections.md](docs/brainstorm/02-connections.md) | Everything the platform connects to, and what each connection gives |
| [03-agents-and-release-rule.md](docs/brainstorm/03-agents-and-release-rule.md) | The AI agents, what they may do alone, and who releases outgoing messages |
| [04-apps-mcp-and-chat.md](docs/brainstorm/04-apps-mcp-and-chat.md) | The main app, the MCP connector, the super admin app and the chats |
| [05-observability.md](docs/brainstorm/05-observability.md) | Power-user mode and the observability levels per organization |
| [06-first-customer.md](docs/brainstorm/06-first-customer.md) | The owner's own products, which the platform will be tried on first |
| [07-decisions-and-open-questions.md](docs/brainstorm/07-decisions-and-open-questions.md) | Decisions, working assumptions, open questions, facts to verify |
| [08-browser-control.md](docs/brainstorm/08-browser-control.md) | The browser the agents use, in the cloud or on the user's own machine, modelled on NimerPAM |
| [System design](docs/design/00-overview.md) | The design of the full platform: operations and MCP, data model, agents, connections and browser, apps and phases, then the blueprint, the playbooks, the eight engines, the design language, screens and workflows, the catalogs of operations, states and guardrails, agent specifications, security, running it and testing, and how the platform runs alone for days and reaches a person when it needs one ([chapter 28](docs/design/28-running-alone.md)). The mockups behind its screens and diagrams are in [mockups/](mockups/README.md) |
| [MCP guidelines](docs/guidelines/mcp-server-guidelines.md) | The owner's guidelines for the MCP servers and for showing an agent's work in the page |
| [Research report](reports/SuperSEO%20discovery%20and%20outreach%20research.md) | Current practice per product type, what each provider allows, and what it changes in the design |
