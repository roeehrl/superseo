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
| `apps/`, `packages/`, `services/` | The platform's code: the main app and the admin app, the packages they share, the API, the worker and the database |
| `scripts/` | What a developer runs: services, install, one program for real, the checks |
| `mockups/` | The sources of every screen and workflow diagram in the design. They are built with `mockups/build.py` (see [mockups/README.md](mockups/README.md)) |
| `docs/brainstorm/` | What the owner asked for, what the owner decided, and what was proposed |
| `reports/`, `research_notes/` | The research report and the notes behind it |
| `pitch/` | The deck and the narrated films |

What a program still lacks stands in the generated lists `unbuilt.generated.json`, one each for the API's
operations, the worker's jobs and the provider adapters. A release does not start while one of its lists has an entry.
Legal questions were left out of the design: the owner's lawyer audits the system once it is ready.

## Running it

[CLAUDE.md](CLAUDE.md) has the layout, every command and the rules of the code. In short, with Node 22.18 or
newer and pnpm:

```
bash scripts/dev-services.sh                       PostgreSQL and Redis
bash scripts/install.sh                            the dependencies
pnpm --filter @superseo/db db scratch <name>       a database. It prints the address
bash scripts/dev-run.sh main <address>             the main API on port 8080. Also: admin, worker
pnpm check                                         lint, types and every test
```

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
