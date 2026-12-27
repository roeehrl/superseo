# SuperSEO: handoff of the build

Written 2026-12-27, about 18:00 Israel time, on the owner's Mac mini. The reader has none of the conversations that led
here. Everything needed to continue is in this file, in the files it names in this repository, and in one private folder
on the owner's Mac (`/Users/tnt/superseo-handover`, see section 3.2), which must never be copied into this repository.

## 1. What the project is

SuperSEO is a platform that gets an organization's products discovered: web search, the answers of AI assistants, app
stores, open source, communities, and email outreach with a small CRM. It is driven by AI agents, and its MCP connector
has full parity with the app.

- **The specification** is `docs/design/`, chapters `00` to `28` (start with `00-overview.md`). The owner approved all of
  it. Where chapters differ: chapter 27 wins on tables and fields, chapter 20 on operations, chapter 21 on states and
  timers, chapter 28 on running alone, standing approvals and notices.
- **Decisions**: `docs/brainstorm/07-decisions-and-open-questions.md` (numbered, up to 63).
- **Mockups**: `mockups/` (109 boards on 11 pages; sources in `mockups/screens/<folder>/<Name>.html`).
- **Research**: `reports/` and `research_notes/`. **Pitch**: `pitch/` (deck sources, film engine, narration).
- **The code** (branch `main-ggwqqo` only; `main` holds the design and no code):

| Folder | What |
|---|---|
| `apps/app`, `apps/admin` | The main app and the super admin app (Expo SDK 58, React Native Web) |
| `packages/api-contract` | Registries, manifests, contracts of all 639 operations, ports |
| `packages/api-client`, `i18n`, `ui`, `screens` | The front-end kit, words, screen engine |
| `packages/mcp`, `agents`, `llm`, `guardrails`, `connectors`, `browser-protocol`, `sealing`, `testing` | The MCP server, agent types, model layer, guardrails, 32 provider adapters, browser protocol, fakes and builders |
| `services/api` | Both servers (main and admin) on one route pipeline |
| `services/worker` | The job runner, queue, schedule, notifier, all job kinds |
| `services/broker` | The cloud browser broker and the runner (Linux only in production) |
| `services/db` | Migrations with row-level security, tenancy map, seeds |
| `infra/` | Compose stack, Caddy, deploy, backups, monitoring, runbooks, `FIRST-SETUP.md` |
| `knowledge/`, `billing/` | The starting knowledge base; the price catalogue of the payment provider |

`CLAUDE.md` at the root is the engineering handbook of the code (conventions, commands, how to implement an operation
group, a screen, a job kind, an agent type, a provider adapter, a migration). Every engineer reads it first. It is
plain Markdown and applies to any coding agent.

## 2. Owner rules

Standing rules, in force for whoever continues. Quotes are the owner's words.

**The goal.** "the whole approved design in docs/design (chapters 00 to 28) implemented end to end, with no gaps, no
phases and no placeholders, in ONE pull request from main-ggwqqo to main, opened only when everything is built and
verified." The phases of `06-phases.md` are not a reason to leave anything out.

**How to work.**
- "Do not ask me to confirm the plan: start, and report status as you go."
- Orchestrate with many engineers working in parallel, each on files it owns, with an independent adversarial review
  and a fix after every build. The owner asked for engineers on the two stronger general model tiers of the tool in use,
  and: "Use a stronger model than opus only when you are certain a task needs it."
- "This machine has 18 cores and 64 GB: use them, but never run the whole check of the repository from many agents at once."
- "Commit and push checkpoints to main-ggwqqo as you go."
- Engineers (subagents) never edit `docs/`, `mockups/`, `pitch/`, `reports/` or `research_notes/`. Only the
  orchestrator edits `docs/`, and only for what this file lists.
- Engineers never run git commit, push, checkout, stash, restore or reset. The orchestrator commits.
- At the end: "When everything is implemented and waiting for deployment, tell me it is time to deploy to Hetzner and
  do the first setup" with the list of section 8.3.

**Product decisions of the owner** (all recorded; do not reopen):
1. `outreach.mailbox_resume` and `suppression.remove` stay `agents: never`. Still to be marked as confirmed in the
   chapters (18a section 14 row 1, 06 section 3), by the orchestrator.
2. Draft versions: the rule stays as designed (a newer version does not cancel the open request; asking approval for
   the newer version withdraws the older request).
3. Chromium is the only browser. The pitch films are not re-rendered.
4. Web search is SearXNG, self-hosted in the stack, not a paid search API.
5. The domains `superseo.codonic.dev` with `api.`, `admin.`, `admin-api.`, `runner.` are right, and must be easy to change.
6. Tailscale stays as the private network for the admin app.
7. The payment provider is NimerPay, the owner's own platform (private repository). SuperSEO uses its TypeScript SDK,
   installed from that repository pinned to a commit. NimerPay is never changed from here, and none of its code or
   documents is copied into this repository.
8. Legal questions are out of scope: "legal issues are not my problem at all". The owner's lawyer audits the system
   later. Leave out laws, regulations and compliance analysis; practical platform rules (API limits, store review
   rules, what gets an account suspended) stay in scope.
9. The platform runs alone. The owner, on 2026-12-26: the system had "become too human dependent, such that it may
   cause the user to feel like it needs babysitting. The platform should be able to perform tasks and work autonomously
   for days". Start every feature from the platform doing it alone; a wait for a person needs a reason from decisions
   59 to 62 and chapter 28, and whatever needs a person comes with a notice of the right urgency. Screens say first
   what runs by itself and until when, never a count of chores.
10. The look is original. The owner, on 2026-12-25: "dont take ui and styles from inAction at all!!!" and "be
   creative!". Design from SuperSEO's own identity (`docs/design/17-design-language.md`, `mockups/kit/`); never open,
   copy or imitate the components, tokens or layouts of the owner's other products.

**Safety, privacy, git.**
- This repository is PUBLIC. No secret, key, password or private export goes into it. Nothing of the private hand-over
  folder and nothing of NimerPay's private code or documents goes into it.
- No text anywhere in the repository (code, comments, commits, pull requests, branch names) says who or what wrote the
  code: no AI attribution, no model names as authors, no chat or session links. Commits are the owner's own git identity.
- Keys and secrets created for the app are backed up by the owner's standing rule to his iCloud Drive folder
  `Ishi/dev-keys/<app-name>/` with a README; never printed, never committed. None was created so far (the development
  database password is the fixed value `dev` of the repository's own scripts).
- Films are rendered from the real mockups and never invent anything ("dont make things up").

## 3. Repository, machine and commands

### 3.1 Repository

- Remote: `https://github.com/roeehrl/superseo` (public). Default branch `main` (design, mockups, pitch; no code).
- Work branch: **`main-ggwqqo`**. All code is there. No pull request is open. One pull request to `main` at the very end.
- NimerPay: private repository `roeehrl/nimerpay`, cloned read-only at `/Users/tnt/git/nimerpay`. The SDK is pinned in
  the `catalog` of `pnpm-workspace.yaml` (commit `f9adbf1`). Installing needs git access to that private repository.
- CI: the six workflow files are in `.github/workflows/` (`change` for a pull request, `main` for a push to `main`,
  `nightly`, `monthly`, `flows`, `runner`). None has run yet. CI cannot install until the owner adds a read-only
  deploy key of the NimerPay repository as the repository secret `NIMERPAY_REPOSITORY_KEY` (section 8.3).

### 3.2 The private folder (not in this repository)

`/Users/tnt/superseo-handover` on the owner's Mac. It holds details of the private NimerPay API, so it stays out of
this public repository. A copy of it as one archive is in the owner's Downloads folder (section 9).

| Path under `/Users/tnt/superseo-handover` | What |
|---|---|
| `handover/HANDOVER.md`, `handover/WORKFLOWS.md`, `handover/notes/carry-over.md` | The hand-over of the cloud session that built most of the code: standing decisions, state of each stream then, every open item between streams |
| `handover/notes/` | Notes of all earlier engineers. Open first: `apps-plan.md`, `nimerpay-plan.md`, `nimerpay-settled.json`, `owner-asked.md`, `jobs-asked.md`, `apps-asked.md`, `screens-brief.md`, `keystone-close.md`, `edges-close.md`, `sample-ids.md`. Search with grep, never read whole: `ops-notes.md`, `edges-notes.md`, `keystone-notes.md`, `core-notes.md` |
| `handover/results/<stream>/<label>.json` | The full report of every engineer who finished on the cloud machine |
| `handover/scripts/` | The orchestration scripts of the cloud session (their prompts carry the rules that worked) |
| `local/RUNS.md` | Which engineers finished on the Mac and which were cut off mid-work (the source of section 4.3) |
| `local/results/<stream>/<label>.json` | The full report of every engineer who finished on the Mac |
| `local/notes/open-needs.md` | Every "needs from others" and "unverified" point those engineers reported (74,000 characters) |
| `local/notes/for-<stream>.md` | Needs passed between streams by the orchestrator: read by each stream's engineers before they start |
| `local/notes/mac-parity-*.json` | Why tests failed on macOS, with proof, and what still fails and who owns it |
| `local/scripts/` | The six continuation scripts of the Mac with their generators, and `local/harness.mjs`, a dry run that lists which engineers a script would start |
| `local/BRIEF.md` | The rules every continuation script and engineer follows on this Mac |
| `local/ORCHESTRATOR.md` | The orchestrator's running log: commits, run ids, reserved numbers, follow-up units |
| `local/final/` | Lint, type-check and test output of the final tree, one file per package (section 4.2) |
| `env.sh` | Sourced before every shell command of an engineer (section 3.3) |

If the private folder is not available, the build can still continue from this file and the repository; what is lost
is the engineers' detailed reports and the NimerPay plan.

### 3.3 This Mac (set up 2026-12-27)

Apple silicon, macOS, 18 processors, 64 GB. Installed for the build, all through Homebrew unless said:

- Node 22 (`/opt/homebrew/opt/node@22/bin`; the default `node` on the path is version 24), pnpm 10.28 through corepack.
- PostgreSQL 16 (`postgresql@16`, linked) with pgvector 0.8.7 built from source for it, Redis, `flock`, `coreutils`
  (GNU `timeout` is `gtimeout`), `bash` 5, `shellcheck`, `actionlint`.
- Docker through Colima. This build has its own machine, profile `superseo` (8 processors, 16 GB), Docker context
  `colima-superseo`, so the owner's other projects in the default context are untouched. Start it with
  `colima start superseo --activate=false`.
- Playwright 1.63 with its Chromium.

**Every shell command of an engineer begins with `source /Users/tnt/superseo-handover/env.sh`.** It sets:

```
export PATH=/opt/homebrew/opt/node@22/bin:$PATH
export DOCKER_CONTEXT=colima-superseo
export DOCKER_CONFIG=/Users/tnt/superseo-handover/local/docker   # makes the compose and buildx plugins reachable
export WITH_LOCK_SLOTS=2                                          # two heavy commands at once; browser work still alone
```

Development services: `bash scripts/dev-services.sh` starts PostgreSQL at `127.0.0.1:5432` (superuser `superseo_dev`,
the fixed development password of the script) and Redis at `127.0.0.1:6379`. It works on Debian and on macOS.

### 3.4 Commands (all from the repository root; details in `CLAUDE.md`)

```
bash scripts/dev-services.sh                         PostgreSQL and Redis, started when down
bash scripts/install.sh [--frozen-lockfile]          install under a lock; never a plain pnpm install
pnpm --filter @superseo/<name> typecheck             one package (api and worker take about a minute here)
pnpm --filter @superseo/<name> test [<words>]        one package, or the test files with these words in their path
bash scripts/with-lock.sh <command>                  the web build, Playwright, and the tests of a whole package
bash scripts/screen-shot.sh <Name>                   the mockup and the built page side by side
bash scripts/broker-tests.sh [<words>]               the broker's whole suite in a Linux container (about 3 minutes)
pnpm --filter @superseo/api generate                 route index and the list of what is unbuilt
pnpm --filter @superseo/worker generate              the list of unbuilt job kinds
pnpm --filter @superseo/app generate                 (and admin) the screen registry and the list of unbuilt screens
pnpm exec biome check --write <path>                 format and lint
node scripts/check-conventions.ts <path>             the rules the linter cannot see
pnpm check                                           everything (lint, typecheck, test, codegen check): once, never in parallel
```

**The check ladder for a unit:** its own tests, the type check of each package it touched, Biome and the conventions
check on its files, the generators of its package. **For the repository:** `pnpm check`, then the end-to-end flows
(Playwright, through the lock), then the stack on Compose (`infra/images/local.sh`, `infra/test/smoke.sh`,
`infra/test/trial.sh`).

### 3.5 Known traps

- **macOS shell.** Tools are BSD (`sed -i ''`, no `setsid`, no `/proc`, no `/dev/shm`, no `timeout`). Repository scripts
  must run on Debian (CI, the server) and macOS: where they differ the script handles both, as `scripts/dev-services.sh`
  and `scripts/with-lock.sh` do.
- **The broker on macOS.** `pnpm --filter @superseo/broker test` runs 41 of 146 tests; the other 105 need the Linux jail
  and are skipped with a reason. Run `bash scripts/broker-tests.sh` after any change to the broker. Its local image
  holds the private SDK: never push it. A test that can run on one system only has an entry with `runs_on` in
  `scripts/ci/switched-off.json`.
- **A test that hangs** is a job waiting on the test clock: a fake `outside` must answer with a response or reject with
  the code `BLOCKED_ADDRESS`; a plain thrown error makes the connector retry on a clock that stands still. A test that
  moves the clock past 14 days (1 hour on the admin server) must renew `last_used_at` and `expires_at` of its sessions.
- **Load.** Test databases are slow to create side by side on macOS. Three whole-package suites at once produce false
  timeouts. Run whole packages through `scripts/with-lock.sh`.
- **Leftover test databases.** Killed runs leave `superseo_test_<pid>_*` databases; drop only those of your own process.
- **`node_modules` vanished once** from 16 packages during the work (cause not found; most likely a copy of the
  repository folder that was then deleted). Rule since: never copy, clone or move the repository folder, never delete a
  `node_modules`, never run `git clean`. Repair: `bash scripts/install.sh --frozen-lockfile` (one second).
- **Images.** Images built on the Mac are arm64; the production server in the guide is x86 (`infra/FIRST-SETUP.md`
  part 5 builds for the server). The images of the broker and the runner cannot be built until the unit `shipping` of
  the payment stream is finished (the install inside the image needs git and a key for the private SDK).
- **`infra/.env.example` is missing.** It was never committed (the ignore rule excluded it; fixed) and was lost with the
  cloud machine. `node scripts/check-environment.ts` and `infra/deploy.sh` on a new server need it. The infrastructure
  stream writes it again (section 5).
- **Migration numbers** are given out per stream so that two never collide (two files with one number stop every
  program): taken `0290` to `0295` and `0300`. Reserved: `0296`, `0298`, `0299` payment stream; `0297` operations; from
  `0301` screens. A development database that has a higher number applied refuses a lower one that arrives later:
  make it again (`pnpm --filter @superseo/db db scratch <name>`).
- **Several streams rewrite the same generated files** (`services/db/src/schema.generated.ts`, the OpenAPI files, the
  `index.generated.ts` files, the `unbuilt.generated.json` files). Run every generator once more when all streams ended.

## 4. Exact state

### 4.1 Branch tips and what is deployed

- `main`: design, mockups, pitch, and this handoff. No code.
- `main-ggwqqo`: all the code. Its tip is the commit that adds this file; the last code checkpoint before it is
  `b22dcc4` ("the tree when the engineers were stopped by a usage limit"), plus one small commit of two files that an
  engineer was editing when stopped.
- Nothing is deployed anywhere. No server exists yet. No real outside account was ever used: every provider adapter is
  written against its interface and tested with recordings and fakes.

Commits on `main-ggwqqo` made on the Mac, oldest first: `8acd293` (Mac scripts, CI files into `.github/workflows`),
`3db16dd` (tests and development programs run on macOS as on Linux), `7f09c19` and `b22dcc4` (checkpoints of the six
streams). Before them: `3e58ae5`, the last commit of the cloud session.

### 4.2 What the generated lists and the checks say

Generated lists on the final tree (read from the files, verified):

| List | Unbuilt |
|---|---|
| Operations (`services/api/src/routes/unbuilt.generated.json`) | 0 of 639 (main 0, admin 0, ports 0, other routes 0) |
| Provider adapters (`packages/connectors/src/providers/unbuilt.generated.json`) | 0 of 32 |
| Job kinds (`services/worker/src/jobs/unbuilt.generated.json`) | 3: `billing.read`, `billing.catalogue`, `billing.forget` (payment stream, wave 3) |
| Screens of the main app (`apps/app/unbuilt.generated.json`) | 47 |
| Screens of the admin app (`apps/admin/unbuilt.generated.json`) | 9: AdminAI, AdminEvaluations, AdminInstructions, AdminKnowledge, AdminRecords, AdminRoutes, AdminRulebook, AdminRunners, AdminSupport |

**Checks on the final tree** (run after every engineer was stopped; full detail in `docs/handoff/final-checks.md`):

- Type checks: 13 of 19 packages green. Red: `api` (34 errors), `app` (38), `worker` (17), `admin`, `broker` and `db`
  (15 each, all of them the same errors in the API's billing files, which those packages read).
- Tests: 13 of 19 packages green. Red: `app` 374 of 934 failed in 10 files, `api` 101 of 10,153 in 7 files, `worker`
  25 of 1,487 in 8 files, `api-contract` 6 of 3,475, `connectors` 1 of 4,011. On macOS the broker runs 41 tests and skips 105.
- Lint: Biome 5 errors; the conventions check passes.

Most of the red is the payment stream between its waves and the screens units that were cut off.

Before the six streams started (commit `3db16dd`, verified by an independent check): all 19 packages type-checked;
tests passed in 14 packages entirely; failing were `services/worker` 16 tests (down from 87 after one harness fix),
`packages/connectors` 3, `packages/agents` 2, `services/api` 1, and on Linux `services/broker` 1 of 136. Each of those
has its cause and owner in the private file `local/notes/mac-parity-check.json` (list `still_failing`).

### 4.3 The six streams: who finished, who was cut off

On 2026-12-27 at about 16:00 six streams were started on the Mac, and at about 17:25 every engineer was refused by a
usage limit of the orchestrating tool. An engineer that was in the middle of work left its edits in the tree,
**unreported, unreviewed and maybe half done**. "Reported" below means the engineer's own account; nothing in this
table was re-verified by the orchestrator except where section 4.4 says so.

| Stream | Finished and reported | Cut off in the middle (work is in the tree) | Never started |
|---|---|---|---|
| **SearXNG** (web search moves from a paid API to SearXNG in the stack) | The build; both reviews (adapter, service) | The fix of the review findings | Nothing else |
| **Operations closing** | Cross-fix "contracts and answers" (25 findings, all met on the server and agent side); cross-fix "admin server" (8 findings) | Cross-fix "hollow work" (20 findings; migration `0294_ops_fixes_hollow.sql` exists) | The close (final numbers, three green runs) |
| **Job kinds** | Unit fixes: research, platform_upkeep, listening, sequence_mail, browser_asked, agents_asked; the new unit `removals` (kinds `connection.end_access`, `browser.forget`) built, reviewed, fixed; the review of the shared frame | "needs" group 1 (meeting what the units asked of each other) | Needs group 2 and "other streams"; integrate; six cross reviews; their fixes; the close |
| **Infrastructure** | Nothing new | The stack review "works" (it had built images and started the stack on Docker; it changes no file of the repository, so nothing is half written) | Fixes of the three stack reviews (the findings of "security" and "complete" are in the private `handover/results/infra/review_stack-*.json`); the close |
| **Screens** | Units S1 and S4: reviewed; S1 fixed. Units S3, S5, S17: built (they had been stopped once before and were finished) | Builds of A1, S6, S19, S2 | Fix of S4; reviews and fixes of S3, S5, S17; builds of S7 to S16, S18, A2, A3, A4 (15 units); the close |
| **Payment provider (NimerPay)** | The check of the plan; wave 1: `contract_and_database` and `adapter_and_fake` built, reviewed, fixed; `shipping` built and reviewed | The fix of `shipping` | Wave 2: `events_and_state`, `operations`, `screens`; wave 3: `jobs_and_whole_path`; integrate; two cross reviews; the close |

The units of the screens stream and their screens are the `UNITS` list in the private
`local/scripts/superseo-screens-2.js` and sections 3 to 5 of the private `handover/notes/apps-plan.md`. Without the
private folder: a unit is a group of screens of `apps/<app>/src/gui/screens.ts`; what is unbuilt is listed in
`apps/*/unbuilt.generated.json`.

While the payment stream is between its waves, the type checks of `api`, `worker`, `app` and `admin` are expected to
be red in the billing files (the plan rewrites the contract in wave 1 and its users in waves 2 and 3).

### 4.4 Checks on the final tree

See `docs/handoff/final-checks.md`, written from the run made after every engineer was stopped (lint, the type check
of every package, the tests of every package one or two at a time). Real counts are there, with each failing test file.

### 4.5 The first job on resume

1. Read `CLAUDE.md`, then the private `handover/HANDOVER.md`, `handover/notes/carry-over.md`, `local/BRIEF.md` and
   `local/RUNS.md`.
2. `source /Users/tnt/superseo-handover/env.sh`, `bash scripts/dev-services.sh`, `colima start superseo --activate=false`,
   `bash scripts/install.sh --frozen-lockfile`, and look at `docs/handoff/final-checks.md`.
3. Restart the six streams of section 4.3: each cut-off unit is finished by an engineer who is told that it was
   stopped in the middle (the paragraph for that is in `local/BRIEF.md`, point 3), each never-started stage runs as its
   script has it, finished units are skipped. The scripts in `local/scripts/` can be used as they are by a tool that
   runs such scripts, or read as the briefs of each engineer by any other tool (`local/prompts/final-<stream>/` holds
   every prompt written out as a text file, one per engineer).

## 5. Work in flight, stream by stream (what is left, in order)

There are no branches waiting to merge: all work is on `main-ggwqqo`. This section replaces the branch table.

**Constraints between streams** (found by the independent checkers of the scripts):
- The payment unit `shipping` and the infrastructure fixes write the same files (`infra/compose.yml`,
  `compose.local.yml`, `.env.example`, the Dockerfiles, `scripts/build-images.sh`, `scripts/ci/*`, the six workflows,
  `FIRST-SETUP.md`). Finish `shipping` first, or run it while the review "works" runs.
- SearXNG's build is finished; its fix shares `packages/connectors/src/core`, `services/api/src/config.ts` and
  `infra/compose.yml` with the payment and infrastructure streams.
- `packages/agents` is shared by the operations fixes and the job kinds.
- The payment unit `screens` touches ApprovalDetail, Approvals, PhoneApproval, AdminCustomers and the sign-in page:
  start it after screens units S1, S3, S17 and A1 are fixed. Screens unit S16 (Settings, billing part) needs the new
  billing contract of the payment stream.
- Do not run the closing stages of several streams at once: each runs whole suites three times.

| Stream | What is left, exactly |
|---|---|
| SearXNG | Finish the fix of the two reviews' findings. Then one search through the whole stack once infrastructure and `shipping` are done. Also `services/worker/test/frame-agents.test.ts` expects no connector without a credential while the schedule now always lists the platform's own web search: decide by the design which is right |
| Operations closing | Finish "hollow work" (findings in the private `handover/results/ops-closing/cross_hollow.json`). Its browser-side findings (admin-server 1; hollow 3, 17, 18) belong to the job kinds' browser unit; its worker parts (hollow 1, 4, 5, 6, 7, 8, 13, 14) to the job kinds' integration. Then the close. Then a follow-up unit: what the integration left open ("STILL OPEN IN MY AREA" in `handover/results/ops-closing/integrate-operations.json`, about seven items, and about ten release-path tests never written), and the three needs in `local/notes/for-ops-closing.md` |
| Job kinds | Finish needs group 1; the other needs groups; integrate (nothing unbuilt but the `billing.*` kinds; the worker green; the worker started for real with a release other than development); six cross reviews (collectors-manifest, runs-twice, walls-secrets, sends-release, wiring, hollow) and their fixes; the close. Open worker test failures and their causes: `local/notes/for-jobs.md` |
| Infrastructure | Run the review "works" again (build the images, start the stack, deploy, back up, restore, by doing it). Fix the confirmed findings of all three reviews. Write `infra/.env.example` again. Close. One engineer for the 27 findings of "complete" may not be enough: four are large (continuous archiving, tracing, a connection pool, a broker on its own server) |
| Screens | Finish A1, S6, S19, S2; fix S4; review and fix S3, S5, S17; build, review and fix the other 15 units; close both apps. New fields that the operations fixes added for screens to draw are listed in the report of "contracts and answers" (`local/results/ops-closing/`) and in `local/notes/open-needs.md` |
| Payment provider | Finish the fix of `shipping`; waves 2 and 3; integrate; cross reviews "money-access" and "complete-true"; close. The plan is the private `handover/notes/nimerpay-plan.md` as revised in `handover/results/nimerpay-build/revise.json` and checked in `local/results/nimerpay/check_plan.json` |

**Then, in the owner's order** (from the cloud session's hand-over, unchanged):

1. **The domains unit.** One base setting from which the five host names derive (each still overridable), a test that
   no source outside samples and tests names the domain, a runbook "changing the names" (DNS, certificates, OAuth
   return addresses at each provider, the mail domain, bucket CORS, the GitHub App, the push endpoint, the runner
   configuration, a phone rebuild), and `FIRST-SETUP.md` using the setting. Hard-coded today: `adminHosts` in
   `apps/admin/src/gui/screens.ts`, the phone package id, and whatever an audit finds.
2. **The carry-over items** (private `handover/notes/carry-over.md`, items 1 to 9):
   - Connector operation names moved to snake_case; old names still work through
     `packages/connectors/src/core/former-names.ts`. Move the callers (worker and API, listed in the note), then delete
     that file, its use in `core/adapter.ts` and its test.
   - Answer engines over their APIs (chapter 10): the sampling engines `*.api.ts` call a method `ask` of providers
     that have no adapter and no credential in the manifest, so they always answer `not_connected`. Decide by the
     chapters how the API is connected, then build the four adapters.
   - The Google service account cannot be connected (core and manifest).
   - `connector.health_check` and `connection.health_check` should announce progress at their end.
   - `packages/api-contract` should export its registry types so the app bundle does not carry the admin operations.
   - A test of `abuse.list { limit: 1, flagged: true }` with no flag.
   - A lighter type check of the worker (it reads the whole API source).
   - `CLAUDE.md`, section "Implementing a provider adapter": add the naming rules.
3. **Follow-up units nobody owns yet:**
   - API settings the stack needs: the metrics listener on its own port, proxy trust limited to the edge, a request
     timeout, secrets demanded only by the program that reads them.
   - `packages/llm` has no owner although several needs name it (files for evaluation images, a resumable suite runner).
   - `infra/web` has no full owner (the commit in `/config.json`).
   - Needs of the infrastructure close for others: `eas.json` and updates in `apps/app`, `ops first-owner`, two lost
     patches to write again (`packages/api-contract/scripts/breaking.ts`, `eval.run` in `services/worker`).
4. **Front-end finish:** the 16 end-to-end flows of chapter 26 section 11 against the real API and worker; parity
   checks 2, 6, 7, 11, 19; serving and the content security policy; the bundle size (the common script was 407 kB
   gzipped; decide a limit); the twelve final review dimensions (private `handover/notes/apps-plan.md`, wave 4).
5. **Final stage:** the whole stack on Compose with a release other than development (it refuses to start while
   anything is unbuilt); end-to-end and security tests on it; `pnpm check` green; a completeness critic per design
   chapter until it finds nothing; the open design questions (section 8.2); the docs note for owner decision 1.
6. **Open the one pull request** from `main-ggwqqo` to `main`, then tell the owner (section 8.3).

## 6. Approved but not built

Everything in `docs/design/` is approved. What is not built yet is exactly section 4.2 (56 screens, three job kinds)
plus the unfinished stream work of section 5. Two things are approved in a form that differs from the chapters:

- **Web search on SearXNG** (owner decision 4): the chapters leave the provider open.
- **Billing through NimerPay**: the real platform differs from the design in about 17 points (who starts a plan
  change, prices by seller, invoices, what an agent may be handed, when a plan ends). The plan settles each one; the
  list is in the private `handover/notes/nimerpay-settled.json` and in the result of the payment run
  (`design_conflicts`). The owner has been told of the earlier list but not of the final one (section 8.3).

## 7. Mockups and designs index

| Design job | Source | Decisions | Boards | Owner verdict | Built |
|---|---|---|---|---|---|
| The whole platform, every screen of both apps and the phone | `mockups/screens/<folder>/<Name>.html`, kit in `mockups/kit`, tools in `mockups/tools` | `docs/design/18a-screens-product-work.md`, `18b-screens-control-and-admin.md`, settled changes in 18a section 14 and 18b section 8 (there the mockup is wrong and the chapter wins) | 109 boards on 11 pages | Inspected and approved, 2026-12-26 | Partly: section 4.2 |
| Workflow diagrams (onboarding, release, outreach, learning, browser, running alone, notices) | `mockups/flowgen/` | `docs/design/19-workflows.md` | Among the 109 | Approved with the rest | Not screens; they describe behaviour |
| Design language | `mockups/kit/`, boards `Lang*` | `docs/design/17-design-language.md` | Among the 109 | Approved | `packages/ui` |
| Pitch deck (41 slides) | `pitch/deck/project/` (slides), `pitch/deck/img/` (pictures cut from the mockups) | `pitch/BIBLE.md` (truth rules, film format) | The deck | Seen by the owner | Not applicable |
| Three narrated films (pitch, setup tutorial, using SuperSEO in two parts) | `pitch/engine/`, `pitch/videos/*.py` and `*.json` (scripts), `pitch/audio/` (narration) | `pitch/BIBLE.md` | Rendered files are NOT in git: `pitch/out/*.mp4` on the owner's Mac only (415 MB) | Owner: no re-render | Not applicable |

**How to redraw a board:** `cd mockups && python3 build.py --only <Name> --shots --full` (see `mockups/README.md` and
`mockups/kit/BRIEF.md`). The built boards go to `mockups/project/` (ignored by git); a copy of that folder as it was
last published is saved in `docs/handoff/artifacts/platform-design/`. **How to compare a built screen with its
mockup:** `bash scripts/screen-shot.sh <Name>` on `main-ggwqqo`.

**How to render a film:** from `pitch/`, `node engine/render.mjs <pitch|setup|using-a|using-b> --workers 8`; the
narration clips are in `pitch/audio/<film>/` and need no new generation.

**Owner's rules for boards and films:** real mockups only, nothing invented; where a mockup and a chapter differ, the
chapter's settled change wins; Chromium is the only browser shown.

**Not drawn:** no board exists for the billing screens as NimerPay now shapes them (the payment plan describes them in
words), and none for a SearXNG settings screen (the connector needs no key).

## 8. Decisions waiting on the owner

### 8.1 Yes or no

1. **Prices.** Confirm the proposed prices in `billing/catalogue.yaml` (Solo USD 19 / ILS 69, Studio USD 49 / ILS 179 a
   month)? Recommendation: confirm or correct before the first catalogue push; nothing else waits on it.
2. **SDK pin.** Move the NimerPay SDK pin from `f9adbf1` to the newer commit of its repository, whose fake answers the
   catalogue in full? Recommendation: yes, at the start of wave 2 of the payment stream, before more code depends on it.
3. **Sampling budget.** Give sampling a budget subject of its own (a manifest entry and a migration), or keep it under
   the organization's and product's budgets as built? Recommendation: keep as built.
4. **Suspended organizations.** Chapters say every call is refused; the admin mockup says people can still read and
   export and see the reason. Built after the chapters. Recommendation: keep.

### 8.2 The backlog of design questions

About 70 open design questions that engineers raised and built an answer for (each says what was built) are in the
private `handover/notes/owner-asked.md`, grouped by area, followed by what only the owner can give (test accounts and
keys at the providers, prices of API calls of answer engines, container images for trials, the runner's first release
key). They hold nothing private about NimerPay except one line, so the orchestrator should present them to the owner
in the final stage and record each answer in `docs/brainstorm/07-decisions-and-open-questions.md`.

### 8.3 To tell the owner when everything is built ("ready for Hetzner")

- It is time to deploy to Hetzner and do the first setup: the steps of `infra/FIRST-SETUP.md`, the accounts needed
  there, and what was never run against the real thing (every provider adapter, real model providers, real stores,
  real mail, the phone apps: `infra/DEVICE-CHECKLIST.md`).
- NimerPay: where the real platform differs from the design; his steps in NimerPay's console (13 steps, in the result
  of the payment run, `owner_steps`); the prices are proposed until he confirms them.
- CI and the image build need read access to the private NimerPay repository: a read-only deploy key, stored as the
  repository secret `NIMERPAY_REPOSITORY_KEY`. The packages at the container registry must stay private, because the
  app image holds the SDK's code.
- The repository is public.
- Whether the search engines behind SearXNG answer the server's address can only be seen on the server.

## 9. Worktrees and leftovers

- One worktree only: `/Users/tnt/git/superseo` on `main-ggwqqo`. No stash. No local-only branch. Everything is pushed.
- **Stopped at the handoff** (all started by this build): the six orchestration runs; twelve containers in the Docker
  context `colima-superseo` (the trial stack `superseo-searxng-trial-*`, `stack-works-registry2`, `stack-works-server`),
  stopped and not removed; an extra virtual machine that the stack review had made for itself
  (`LIMA_HOME=/Users/tnt/superseo-handover/local/run/swl limactl list`), stopped and not removed (2.6 GB).
- **Still running:** PostgreSQL 16 and Redis of Homebrew (development services), and the Colima machine `superseo`.
  Stop them with `pg_ctl -D /opt/homebrew/var/postgresql@16 stop`, `redis-cli shutdown`, `colima stop superseo`.
- **Left in place:** Docker images built by the engineers in that context (about 10 GB, among them
  `superseo-test/broker:tests`, which holds the private SDK and must never be pushed); about 40 leftover test databases
  named `superseo_test_*` and `superseo_tpl_*` in the development PostgreSQL (safe to drop when no test runs).
- **Not in git, on the owner's Mac only:** the rendered films (`pitch/out/`), the private folder of section 3.2 and its
  archive in the Downloads folder, and the orchestrating tool's session transcripts (`.claude/handoff-sessions.md`).

## 10. Order of work on resume

1. Set up as in section 4.5 and read the final checks.
2. Finish the six streams (section 5), respecting the constraints between them. Commit and push a checkpoint to
   `main-ggwqqo` at least every hour, after checking the staged files for secrets and private paths.
3. The domains unit, the carry-over items, the follow-up units.
4. Front-end finish, then the final stage, with `pnpm check` green and the stack started with a production release.
5. The docs note for owner decision 1, the design questions to the owner, then the one pull request, then the message
   of section 8.3.
