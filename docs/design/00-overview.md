# 00 — System design: overview

First version, written on 2026-12-25 from the brainstorm notes, the research report and the
owner's MCP guidelines. Everything here is **Proposed** unless a line says **Decided** or
restates a decision. The numbers in brackets, such as (D16), point to the decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.

| File | What it settles |
|---|---|
| `00-overview.md` | The rules of the design, the stack, the services, and where each requirement is met |
| [01-operations-and-mcp.md](01-operations-and-mcp.md) | Routes, the operation registry, the two MCP servers, sign-in, approvals, events, and showing an agent's work in the page |
| [02-data-model.md](02-data-model.md) | Tenancy, roles, walls and the tables |
| [03-agents.md](03-agents.md) | The agents, runs, guardrails, the release rule, traces and learning |
| [04-connections-and-browser.md](04-connections-and-browser.md) | Each provider connection, the collectors, the route of a post, and the browser in the cloud or on a runner |
| [05-apps.md](05-apps.md) | The screens of the main app and the admin app, chats and observability levels |
| [06-phases.md](06-phases.md) | The order of building, what to test first, and what the owner still has to decide |

## 1. Seven rules

1. **Routes are the only way in.** The page, the MCP servers and the platform's own agents all
   act by calling the same API routes as an identified caller. Roles, limits, observability
   levels and the audit log are written once, in the route pipeline (D16, D31).
2. **Agents stage, a person releases.** Anything that goes out in the user's name waits for an
   approval that the platform records under the person's own signed-in session. An agent's
   word, or a prompt inside a coding agent, is never the approval.
3. **Read through the cheapest honest door.** An official API first, then plain fetching, then
   the browser. Write through the route the rulebook names for that site (D30).
4. **Everything is recorded, and the level decides what is shown.** Traces, prompts and
   learning are always stored. The observability level filters them in the route, so the page,
   the connector, exports and chat all see the same thing (D22).
5. **The database enforces tenancy.** Every row belongs to an organization, and row-level
   security is the backstop behind the API's own filters.
6. **Secrets are write-only and some data has no admin route.** No agent, API or member of the
   platform team reads back a key, password or cookie. Mailbox contents, repository code, chat
   history and browser sessions have no route in the admin app at all.
7. **Numbers carry their source.** Every metric keeps where it came from and when. Ranks and
   AI answers are stored as samples with a range, never as a single position.

## 2. Stack

**Decided** (D37): InAction's stack, hosted on Hetzner. The owner already runs it, and it
already carries the two-app split, the connector and the agent bar. Three rows are outside
that decision: the browser, which stays proposed, billing through NimerPay, which was decided
later (D47), and the choice of model provider, which is open.

| Area | Choice |
|---|---|
| Apps | Expo with Expo Router, TypeScript. Two apps: `app` for organizations (web, iOS, Android) and `admin` for the platform team (web). The web build is the desktop app (D3, D19) |
| Repository | pnpm and Turborepo, one repository |
| API | Node.js, Fastify, REST with Zod schemas in one `api-contract` package that also generates the typed client and the OpenAPI description |
| Database | PostgreSQL with row-level security, plain SQL migrations, Kysely. pgvector for retrieval over the knowledge base |
| Cache and fan-out | Redis (Valkey). Nothing lives only there |
| Jobs | graphile-worker. A job is queued in the same transaction as the change that causes it |
| Sign-in | Better Auth behind an interface: Google sign-in and an emailed link |
| Files | Cloudflare R2: screenshots, exports, cloud browser recordings, raw API responses |
| Models | Behind one `LlmClient` interface. The model for each agent role is data in the admin app, with a primary and a fallback. The starting provider and models are not chosen yet |
| MCP | The official SDK, stateless streamable HTTP, revision 2026-07-28 with older revisions served from the same endpoint |
| Browser | Headful Chromium driven over its internal debugging channel by a broker adapted from NimerPAM, in the cloud and in the runner image (D24, D27) |
| Push | The platform's own notification service, through Expo's push service at first |
| Billing | NimerPay |
| Hosting | Hetzner hosts, Docker Compose, Caddy at the edge, Cloudflare for DNS and R2. A staging and a production stack |
| Code rules | InAction's: factories and one composition root per program, every outside edge an injected interface with a fake |

## 3. Services

```mermaid
flowchart TB
  subgraph People and agents
    APP[app<br/>web · iOS · Android]
    ADM[admin<br/>web]
    CA[coding agent or assistant<br/>MCP client]
  end

  subgraph Platform host
    API[api<br/>routes · /mcp · event hub]
    AAPI[admin api<br/>admin routes · /mcp]
    W[worker<br/>agent runs · collectors · mail · notifications]
    BR[browser broker<br/>cloud sessions]
    PG[(PostgreSQL)]
    RD[(Redis)]
  end

  RUN[runner<br/>on the customer's machine]
  R2[(R2)]
  LLM[model providers]
  PROV[provider APIs<br/>Google · GitHub · stores · X · others]
  WEB[websites]

  APP --> API
  CA -- main server --> API
  CA -- admin server --> AAPI
  ADM --> AAPI
  API & AAPI --> PG
  API --> RD
  W --> PG
  W -- in-process route calls --> API
  W --> LLM
  W --> PROV
  W --> BR
  RUN -- one outbound connection --> API
  BR --> WEB
  RUN --> WEB
  API & W --> R2
```

| Service | What it does |
|---|---|
| `api` | The main app's routes, the main MCP server at `/mcp`, the event hub and its stream, OAuth for agents |
| `admin api` | The admin app's routes and the admin MCP server. The same codebase, started with the admin route table on the admin hostname only |
| `worker` | Agent runs, scheduled collectors, mail sending and reading, notifications, exports. An agent's tool call is an in-process call of a route as that agent |
| `browser broker` | Starts and supervises cloud browser sessions. Speaks the same protocol as a runner |
| `runner` | The same broker and browser as an image on the customer's machine. It dials out and opens no port |

## 4. Repository layout

```
apps/
  app/                 the main app
  admin/               the super admin app
packages/
  api-contract/        Zod schemas of every route, the operation registries, the screen manifests
  api-client/          typed client
  ui/                  tokens, components, layout shells
  screens/             shared screen engine: agent bar, marks overlay, unsaved-edits signal
  mcp/                 the shared connector library: catalog, call, wait, watch, show hints
  agents/              agent roles, prompt assembly, the run engine
  guardrails/          the checks run on every draft
  connectors/          one adapter per provider behind one interface
  browser-protocol/    messages between the platform and a broker or runner
  testing/             fakes for every injected edge
services/
  api/                 both route tables, both MCP servers, the event hub
  worker/              jobs
  broker/              the browser broker and the runner image
  db/                  migrations, policies, seed
knowledge/             the starting knowledge base, seeded from the research report
infra/                 Compose files, Caddy, backups
```

## 5. Where each requirement is met

| Decision | Requirement | Where |
|---|---|---|
| D3 | React Native on web and phones | §2, [05](05-apps.md) §1 |
| D4, D5 | Registering products, sources, the GitHub app | [04](04-connections-and-browser.md) §2, [02](02-data-model.md) §4 |
| D6, D7 | Plans by product type, several campaigns per product | [03](03-agents.md) §3, [02](02-data-model.md) §4 |
| D8, D28, D30 | Drafts first, approved text only, route per site | [03](03-agents.md) §5 and §6, [04](04-connections-and-browser.md) §4 |
| D9 | CRM | [02](02-data-model.md) §4, [05](05-apps.md) §2 |
| D10 | Insights and proposed revisions | [03](03-agents.md) §3 |
| D11, D21 | Self-improving knowledge, visible | [03](03-agents.md) §9 |
| D12 | Social providers | [04](04-connections-and-browser.md) §3 and §4 |
| D13, D17 | Google's statistics, store consoles | [04](04-connections-and-browser.md) §3 and §5 |
| D14 | Orchestrator, supervisors, subagents | [03](03-agents.md) §1 |
| D15 | Gmail outreach | [04](04-connections-and-browser.md) §6 |
| D16, D31 | MCP with full parity, built to the guidelines | [01](01-operations-and-mcp.md) |
| D18, D22 | Power-user mode, observability levels | [03](03-agents.md) §8, [05](05-apps.md) §4 |
| D19 | Super admin app | [05](05-apps.md) §3, [01](01-operations-and-mcp.md) §5 |
| D20 | Chats with history | [05](05-apps.md) §5 |
| D24 to D27 | Browser control, sign-in, writing, the runner | [04](04-connections-and-browser.md) §7 and §8 |
| D29 | No legal work in the design | Held throughout |
| D32 | Three call tools, split by effect | [01](01-operations-and-mcp.md) §6 |
| D33 | Approval in the app, and `confirm: true` inside the platform | [01](01-operations-and-mcp.md) §3, [03](03-agents.md) §6 |
| D34 | What stays out of an agent's reach | [01](01-operations-and-mcp.md) §4 |
| D35, D36 | Screen reading per app, and no steering in the phone apps at first | [01](01-operations-and-mcp.md) §11 |
| D37 | InAction's stack on Hetzner | §2 |
| D38 to D44 | The remaining MCP decisions | [01](01-operations-and-mcp.md) §5, §7 and §11 |
| D45 | Who may approve a release | [02](02-data-model.md) §2 |
| D48 | Observability presets, support access, chats, sign-in codes | [05](05-apps.md) §3 to §5, [04](04-connections-and-browser.md) §6 |
| D49 | The phase plan | [06](06-phases.md) §2 |
