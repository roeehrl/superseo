# 00 — System design: overview

The design of the whole platform, written on 2026-12-25 from the brainstorm notes, the research
report and the owner's MCP guidelines. Files 00 to 06 are the first design. Files 07 onward
complete it, and where they found the first design wrong it was corrected in place
([07-blueprint.md](07-blueprint.md) §13). File 28 holds what decisions 59 to 62 added on
2026-12-26: how the platform works alone for days and reaches a person when it needs one. The
other files were brought to it, and it is the home of those rules. Everything here is
**Proposed** unless a line says **Decided** or restates a decision. The numbers in brackets,
such as (D16), point to the decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.

| File | What it settles |
|---|---|
| `00-overview.md` | The rules of the design, the stack, the services, and where each requirement is met |
| [01-operations-and-mcp.md](01-operations-and-mcp.md) | Routes, the operation registry, the two MCP servers, sign-in, approvals, events, and showing an agent's work in the page |
| [02-data-model.md](02-data-model.md) | Tenancy, roles, walls and the tables |
| [03-agents.md](03-agents.md) | The agents, runs, guardrails, the release rule with standing approvals, traces and learning |
| [04-connections-and-browser.md](04-connections-and-browser.md) | Each provider connection, the collectors, the route of a post, sign-in codes, and the browser in the cloud or on a runner |
| [05-apps.md](05-apps.md) | The screens of the main app and the admin app, chats, observability levels, and the notices that reach a person |
| [06-phases.md](06-phases.md) | The order of building, what to test first, and what the owner decided |
| [07-blueprint.md](07-blueprint.md) | The whole platform on one read: what it holds, the loop, a day, what "found" means, what it never does, which chapter owns each part, and what changed since the first design |
| [08-playbooks.md](08-playbooks.md) | The six product-type playbooks as plans the Planner can execute, and the first plans for MrFix, Pad and hopsesh |
| [09-engine-search.md](09-engine-search.md) | Web search: getting the product's own pages found on Google and Bing, and reading the result honestly |
| [10-engine-ai-answers.md](10-engine-ai-answers.md) | AI answers and agent readiness: sampling what assistants say, getting the product named, and making it something an agent can find, install and use |
| [11-engine-stores.md](11-engine-stores.md) | The stores: listings, keywords, assets, experiments, ratings and review replies, and what each store's API lets the platform read and change |
| [12-engine-open-source.md](12-engine-open-source.md) | Open source: the repository as a landing page, install paths, GitHub's traffic, curated lists, issues and launches |
| [13-engine-communities.md](13-engine-communities.md) | Communities: listening, scoring, the text tiers, the routes, pacing, posting by hand, launches and the rulebook |
| [14-engine-outreach.md](14-engine-outreach.md) | Email outreach and the CRM: leads, the mailbox and its ramp, sequences released once or under a standing approval, replies and the do-not-contact list |
| [15-measurement.md](15-measurement.md) | Measurement: each number with its source and lineage, attribution, samples with ranges, insights and revisions |
| [16-knowledge-and-learning.md](16-knowledge-and-learning.md) | The knowledge base, lessons and the learning ledger, the rulebook's re-verification, and the observability ceiling |
| [17-design-language.md](17-design-language.md) | How the product looks: the design language, Chartroom |
| [18a-screens-product-work.md](18a-screens-product-work.md), [18b-screens-control-and-admin.md](18b-screens-control-and-admin.md) | Every screen of the main app, the phone and the admin app, and what each shows |
| [19-workflows.md](19-workflows.md) | The workflows from end to end, each as a diagram with its steps |
| [20-operation-catalog.md](20-operation-catalog.md) | Every operation of both apps, one line each, with its effect, release, lowest role and screen |
| [21-state-machines.md](21-state-machines.md) | The states of every record that has a life, each allowed change, who may cause it, and the timers |
| [22-agent-specs.md](22-agent-specs.md) | A specification for each agent, and the model layer: tasks, routes, fallback and cost |
| [23-guardrail-catalog.md](23-guardrail-catalog.md) | Every guardrail, exact: the eight checks on a draft, the release rule, text from outside, the browser, budgets and pacing |
| [24-security.md](24-security.md) | Tenancy, sessions, agent logins, approvals, secrets, the browser and the runner, rate limits and the threat table |
| [25-running-it.md](25-running-it.md) | Running the internal phase: the server and its services, deploys, backups, alerts, costs, kill switches and runbooks |
| [26-testing.md](26-testing.md) | The tests, the evaluations that gate a change, the seven first tests as plans, and what must pass before each phase is done |
| [27-data-model-full.md](27-data-model-full.md) | Every table and field of the whole design in one place |
| [28-running-alone.md](28-running-alone.md) | How the platform works for days with no person: standing approvals, decisions taken after a wait, sign-in codes it enters itself, how long it can run alone, the weekly review, and the notices and nudges that reach a person |

The mockups of every screen and workflow are in [`mockups/`](../../mockups/README.md).

## 1. Seven rules

1. **Routes are the only way in.** The page, the MCP servers and the platform's own agents all
   act by calling the same API routes as an identified caller. Roles, limits, observability
   levels and the audit log are written once, in the route pipeline (D16, D31).
2. **Agents stage, a person approves: the item, or its scope.** Nothing leaves in a person's
   name unless a person approved it: either that exact item, or a standing approval whose
   scope the item is inside (**Decided**, D33 and D59,
   [28-running-alone.md](28-running-alone.md) §1). The platform records both under the
   person's own signed-in session. Inside a standing approval the platform releases an item by
   itself when every check passes. An agent's word, or a prompt inside a coding agent, is
   never an approval of either kind.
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

One goal stands over the seven rules (**Decided**, D59 to D62,
[28-running-alone.md](28-running-alone.md)): **the person is a captain, not a crew member.**
They set the course about once a week. The platform works for days, stops itself when
something is wrong, and reaches the person when it needs them. A day with no person is a
normal day. Four things make that possible:

| What | In one line | Where |
|---|---|---|
| Standing approvals (D59) | A person approves a scope once: one product, one place, one account, one kind of text, with caps, a budget and an end date. Inside it the platform releases by itself. It pauses itself when something goes wrong, and only a person resumes it | [28](28-running-alone.md) §2, [03](03-agents.md) §6 |
| By-hand sites (D60) | Reddit, Hacker News, X replies and Product Hunt stay by hand, as optional work that blocks nothing. An admin may switch on posting as the user through the browser, for each site | [28](28-running-alone.md) §3, [13](13-engine-communities.md) |
| Decisions that do not wait for ever (D61) | A decision that can be undone is taken after a wait, 24 hours by default, marked and undoable. Nothing that costs money beyond the budget or cannot be undone is ever taken this way | [28](28-running-alone.md) §4 |
| Sign-in codes (D62) | The browser broker types an authenticator code from the vault, and a fixed rule with no model reads a code from the connected mailbox. No agent sees a code | [28](28-running-alone.md) §5, [04](04-connections-and-browser.md) §7 |

One number ties them together: until when the platform can go on alone. Screens show it as
"Runs alone until" with a date, and "First stop". A product has one date, and the
organization shows both together: its first stop, and the day from which every product has
something stopped ([28](28-running-alone.md) §6). When a person
is needed, one notifier reaches them at one of three strengths, `stop`, `needs_you` or `fyi`,
in the app, by push and by email, and nudges until someone acts
([05-apps.md](05-apps.md) §6, [28](28-running-alone.md) §8).

## 2. Stack

**Decided** (D37): InAction's stack, hosted on Hetzner. The owner already runs it, and it
already carries the two-app split, the connector and the agent bar. Three rows are outside
that decision: the browser, which stays proposed, billing through NimerPay, which was decided
later (D47), and the model providers, decided later too (D50).

| Area | Choice |
|---|---|
| Apps | Expo with Expo Router, TypeScript. Two apps: `app` for organizations (web, iOS, Android) and `admin` for the platform team (web). The web build is the desktop app (D3, D19) |
| Repository | pnpm and Turborepo, one repository |
| API | Node.js, Fastify, REST with Zod schemas in one `api-contract` package that also generates the typed client and the OpenAPI description |
| Database | PostgreSQL with row-level security, plain SQL migrations, Kysely. pgvector for retrieval over the knowledge base |
| Cache and fan-out | Redis (Valkey). Nothing lives only there |
| Jobs | graphile-worker. A job is queued in the same transaction as the change that causes it |
| Sign-in | Better Auth behind an interface: Google sign-in and an emailed link. The link goes out through Brevo, apart from the outreach mailbox ([25-running-it.md](25-running-it.md) §4). The same service carries the platform's notices by email |
| Files | Cloudflare R2: screenshots, exports, cloud browser recordings, raw API responses |
| Models | **Decided** (D50): several providers behind one interface in `packages/llm`, starting with Anthropic and Gemini. Each task has a route of (provider, model) pairs, kept as data. A decision model can choose between them ([03-agents.md](03-agents.md) §10) |
| MCP | The official SDK, stateless streamable HTTP, revision 2026-07-28 with older revisions served from the same endpoint |
| Browser | Headful Chromium driven over its internal debugging channel by a broker adapted from NimerPAM, in the cloud and in the runner image (D24, D27) |
| Notices and push | One notifier in the `worker` sends in-app notices, push and email from the event hub ([05-apps.md](05-apps.md) §6, [28](28-running-alone.md) §8). Push goes through the phone app's own push service, which is Expo's push service for the iOS and Android builds, and through web push in a desktop browser where the person allowed it. Email goes through the mail-sending service of the Sign-in row |
| Billing | NimerPay |
| Hosting | Hetzner, Docker Compose, Caddy at the edge, R2 for files. The recommendation for the internal phase is in §6 |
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
    W[worker<br/>agent runs · collectors · mail · the notifier · timers]
    BR[browser broker<br/>cloud sessions]
    PG[(PostgreSQL)]
    RD[(Redis)]
  end

  RUN[runner<br/>on the customer's machine]
  R2[(R2)]
  LLM[model providers]
  PROV[provider APIs<br/>Google · GitHub · stores · X · others]
  NOTE[mail-sending service · push services<br/>the platform's own notices]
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
  W --> NOTE
  BR -- dials in --> API
  RUN -- one outbound connection --> API
  BR --> WEB
  RUN --> WEB
  API & W --> R2
```

| Service | What it does |
|---|---|
| `api` | The main app's routes, the main MCP server at `/mcp`, the event hub and its stream, OAuth for agents |
| `admin api` | The admin app's routes and the admin MCP server. The same codebase, started with the admin route table on the admin hostname only |
| `worker` | Agent runs, scheduled collectors, mail sending and reading, exports. The notifier: in-app notices, push, email, nudges and the digest (job kinds `notify.send`, `notify.nudge`, `notify.digest`). The timers: one sweep a minute acts on every stored time. It now also queues the job kinds `decision.default`, which takes a decision by default when its `answer_by` has passed, and `standing.expire`, which ends a standing approval on its date. The job kind `runway.compute` works out until when each stream of planned outward work, each product and the organization can run alone ([28](28-running-alone.md) §4, §6 and §8, [21-state-machines.md](21-state-machines.md) §28). An agent's tool call is an in-process call of a route as that agent |
| `browser broker` | Starts and supervises cloud browser sessions. It dials the `api` as a runner does, and the worker never calls it ([25-running-it.md](25-running-it.md) §3) |
| `runner` | The same broker and browser as an image on the customer's machine. It dials out and opens no port |

## 4. Repository layout

```
apps/
  app/                 the main app
  admin/               the super admin app
packages/
  api-contract/        Zod schemas of every route, the operation registries, the screen manifests
  api-client/          typed client
  i18n/                the string catalogs per locale, formatting and direction helpers
  ui/                  tokens, components, layout shells
  screens/             shared screen engine: agent bar, marks overlay, unsaved-edits signal
  mcp/                 the shared connector library: catalog, call, wait, watch, show hints
  agents/              agent roles, prompt assembly, the run engine
  llm/                 the provider interface, one adapter per provider, routes, the decision model
  guardrails/          the checks run on every draft
  connectors/          one adapter per provider behind one interface
  browser-protocol/    messages between the platform and a broker or runner
  sealing/             envelope encryption and sealing helpers
  testing/             fakes for every injected edge
services/
  api/                 both route tables, both MCP servers, the event hub
  worker/              jobs
  broker/              the browser broker and the runner image
  db/                  migrations, policies, seed
billing/               price catalogue for the payment provider
knowledge/             the starting knowledge base, seeded from the research report
scripts/               development, CI, verification and image-build scripts
infra/                 Compose files, Caddy, backups
```

## 5. Where each requirement is met

| Decision | Requirement | Where |
|---|---|---|
| D3 | React Native on web and phones | §2, [05](05-apps.md) §1 |
| D4, D5 | Registering products, sources, the GitHub app | [04](04-connections-and-browser.md) §2, [02](02-data-model.md) §4, [12](12-engine-open-source.md) §4 |
| D6, D7 | Plans by product type, several campaigns per product | [03](03-agents.md) §3, [02](02-data-model.md) §4, [08](08-playbooks.md) |
| D8, D28, D30 | Drafts first, approved text only (the item, or a standing approval it is inside, D59), route per site | [03](03-agents.md) §5 and §6, [04](04-connections-and-browser.md) §4, [13](13-engine-communities.md) §5, [23](23-guardrail-catalog.md) |
| D9 | CRM | [02](02-data-model.md) §4, [05](05-apps.md) §2, [14](14-engine-outreach.md) |
| D10 | Insights and proposed revisions | [03](03-agents.md) §3, [15](15-measurement.md) §12 |
| D11, D21 | Self-improving knowledge, visible | [03](03-agents.md) §9, [16](16-knowledge-and-learning.md) |
| D12 | Social providers | [04](04-connections-and-browser.md) §3 and §4, [13](13-engine-communities.md) §4 |
| D13, D17 | Google's statistics, store consoles | [04](04-connections-and-browser.md) §3 and §5, [09](09-engine-search.md), [11](11-engine-stores.md), [15](15-measurement.md) §4 |
| D14 | Orchestrator, supervisors, subagents | [03](03-agents.md) §1, [22](22-agent-specs.md) |
| D15 | Gmail outreach | [04](04-connections-and-browser.md) §6, [14](14-engine-outreach.md) |
| D16, D31 | MCP with full parity, built to the guidelines | [01](01-operations-and-mcp.md), [20](20-operation-catalog.md) |
| D18, D22 | Power-user mode, observability levels | [03](03-agents.md) §8, [05](05-apps.md) §4, [16](16-knowledge-and-learning.md) §13 |
| D19 | Super admin app | [05](05-apps.md) §3, [01](01-operations-and-mcp.md) §5, [18b](18b-screens-control-and-admin.md) |
| D20 | Chats with history | [05](05-apps.md) §5 |
| D24 to D27 | Browser control, sign-in, writing, the runner | [04](04-connections-and-browser.md) §7 and §8, [24](24-security.md) §10 and §11 |
| D29 | No legal work in the design | Held throughout |
| D32 | Three call tools, split by effect | [01](01-operations-and-mcp.md) §6 |
| D33 | Approval in the app, and `confirm: true` inside the platform. D59 amends it: the approval may be a standing one | [01](01-operations-and-mcp.md) §3, [03](03-agents.md) §6, [23](23-guardrail-catalog.md) §12, [24](24-security.md) §7, [28](28-running-alone.md) §1 |
| D34 | What stays out of an agent's reach | [01](01-operations-and-mcp.md) §4, [24](24-security.md) §6 |
| D35, D36 | Screen reading per app, and no steering in the phone apps at first | [01](01-operations-and-mcp.md) §11 |
| D37 | InAction's stack on Hetzner | §2, [25](25-running-it.md) |
| D38 to D44 | The remaining MCP decisions | [01](01-operations-and-mcp.md) §5, §7 and §11, [24](24-security.md) §5 |
| D45 | Who may approve a release, and so who may give a standing approval | [02](02-data-model.md) §2, [28](28-running-alone.md) §2.5 |
| D48 | Observability presets, support access, chats. Its last sentence, on sign-in codes, is replaced by D62 | [05](05-apps.md) §3 to §5 |
| D49, D51 | The phase plan, and MrFix, Pad and hopsesh as the first products | [06](06-phases.md) §2, [08](08-playbooks.md) §10 |
| D50 | Several model providers, routes per task, a decision model | [03](03-agents.md) §10, [22](22-agent-specs.md) §16 |
| D52 to D54 | Closed source, internal use for now, the domain | §6 |
| D55 | English, with locale support from the start | [05](05-apps.md) §7 |
| D56 | Hosting for the internal phase | §6, [25](25-running-it.md) |
| D57 | Models per task are tuned over time | [03](03-agents.md) §10.5, [22](22-agent-specs.md) §16.8 |
| D58 | Signed-in browser sessions also run in the cloud | §6, [04](04-connections-and-browser.md) §7.1, [24](24-security.md) §10 and §11, [25](25-running-it.md) §2 |
| D59 | The platform works alone for days. Standing approvals: a scope approved once | §1, [28](28-running-alone.md) §1, §2, §6 and §7, [03](03-agents.md) §6, [18a](18a-screens-product-work.md) §8, [19](19-workflows.md) |
| D60 | By-hand sites stay by hand, and an admin may switch on posting as the user, for each site | [28](28-running-alone.md) §3, [04](04-connections-and-browser.md) §4, [13](13-engine-communities.md) |
| D61 | A decision that can be undone is taken after a wait when nobody answers | [28](28-running-alone.md) §4, [03](03-agents.md) §3 and §6 |
| D62 | The platform enters a sign-in code itself. No agent sees a code | [28](28-running-alone.md) §5, [04](04-connections-and-browser.md) §6 and §7 |
| The owner's request of 2026-12-26 | Notices and nudges by email and in the app reach the person when a yes or a hand is needed | [28](28-running-alone.md) §8, [05](05-apps.md) §6, [18b](18b-screens-control-and-admin.md) §3, [25](25-running-it.md) |

## 6. Hosting for the internal phase

**Decided:** the source is closed (D52), SuperSEO is for the owner's internal use for now
(D53), and the domain is `superseo.codonic.dev` (D54). The stack runs on Hetzner (D37).

The owner asked for a recommendation on where to host it, and accepted this one (**Decided**,
D56). The row "The browser" was then changed by the owner (**Decided**, D58): signed-in
sessions run in the cloud as well as on the runner. Its detail is **Proposed**.

| Piece | Recommendation | Why |
|---|---|---|
| The platform | One Hetzner cloud server of its own, running the whole Compose stack: `api`, `admin api`, `worker`, PostgreSQL, Redis, Caddy. Start at about 4 cores and 8 GB | One user needs no more. The MCP sign-in needs a public HTTPS address that assistants can reach, so a machine at home alone will not do. A server of its own keeps SuperSEO's secrets and mailbox data apart from the owner's other products |
| The browser | Two places (D58). A runner on the owner's own Mac mini, and the cloud broker on the Hetzner server. An account can be signed in on either or on both, each with a profile of its own, and its setting `runs_on` says where its sessions run: by default on the runner, and in the cloud when the runner is off. The cloud broker also does the open-web reading. It runs at most 2 sessions at once on 8 GB, signed-in and open-web together ([25-running-it.md](25-running-it.md) §2, [04-connections-and-browser.md](04-connections-and-browser.md) §7.1) | The work goes on when the local machine is off (D58). Sites score a cloud address as higher risk, so the runner stays the first choice, and it was to be prototyped early anyway. This also makes the owner the first user of the self-hosted path |
| Files and backups | Cloudflare R2, with a nightly database backup to it | As in InAction |
| Environments | One stack at first. A staging stack is added before anyone else is let in | One user, and data that can be rebuilt from providers |
| Admin | Not on the public internet: reachable only over the owner's private network or behind an access gate at the edge | The guidelines say the admin MCP endpoint must be no more reachable than the admin app |

| Address | Serves |
|---|---|
| `superseo.codonic.dev` | The main app's web build |
| `api.superseo.codonic.dev` | The main API, `/mcp`, the approval page and the OAuth documents |
| `admin.superseo.codonic.dev` | The admin app, private |
| `admin-api.superseo.codonic.dev` | The admin API and its `/mcp`, private |
| `runner.superseo.codonic.dev` | Where runners dial in |

Two things to check when this is set up: where the DNS of `codonic.dev` is managed, and
whether a certificate for the two-level names is issued per name by Caddy, which needs no
wildcard.
