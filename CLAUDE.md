# superseo

The platform that the chapters in `docs/design/` describe. The design is the specification. Where two chapters
differ, chapter 27 wins on the names of tables and fields, chapter 20 on operations, chapter 21 on states and
timers, and chapter 28 on running alone, standing approvals and notices. A line marked "Proposed" or "Assumed"
is built as written.

## Layout

```
apps/       app (the main app), admin (the super admin app)
packages/   api-contract, api-client, i18n, ui, screens, mcp, agents, llm, guardrails, connectors,
            browser-protocol, testing
services/   api, worker, broker, db
knowledge/  the starting knowledge base
infra/      Compose files, Caddy, backups
scripts/    install.sh, dev-services.sh, dev-run.sh, check-conventions.ts
```

- A package is named `@superseo/<folder>`. It is private, and other packages import its TypeScript source
  through `exports` in its `package.json`. Nothing is built before it is imported.
- Copy the `package.json` and the `tsconfig.json` of `packages/testing` to start one. A package has the scripts
  `typecheck`, `test` and `lint`. `tsconfig.json` extends `tsconfig.base.json`, which loads no global types: a
  package that runs in Node adds `"types": ["node"]`.
- Every file has one owner. Change a file outside your own area only when its owner asked for it.

## Commands

```
bash scripts/dev-services.sh                       PostgreSQL 16 and Redis, started when they are down
bash scripts/install.sh                            install, under a lock. Never run a plain pnpm install
pnpm --filter @superseo/<name> typecheck           one package
pnpm --filter @superseo/<name> test                one package
pnpm --filter @superseo/<name> test <words>        the test files with these words in their path
pnpm --filter @superseo/api-contract generate:openapi <group>   the committed description of the API
pnpm --filter @superseo/api-contract check:breaking <tag>       what breaks a caller of that release
pnpm --filter @superseo/api generate               the route index and the list of what is unbuilt
pnpm --filter @superseo/worker generate            the list of job kinds that are unbuilt
pnpm --filter @superseo/connectors generate        the list of provider adapters that are unbuilt
bash scripts/dev-run.sh <main|admin|worker> <db>   one program for real, on port 8080 (below)
pnpm --filter @superseo/api sample <db>            the sample organizations in a scratch database
pnpm --filter @superseo/api ops <call|read> ...    an admin operation from the server (chapter 25 section 5)
pnpm exec biome check --write <path>               format and lint your own files
node scripts/check-conventions.ts <path>           the rules the linter cannot see
pnpm prepush                                       the pre-push checks, also run by .githooks/pre-push
pnpm check                                         everything
```

**On a Mac.** Node 22, PostgreSQL 16 with pgvector, Redis, `flock`, `coreutils` and `bash` come from Homebrew, and
`dev-services.sh` says what is missing. The broker's sessions need the jail of Linux: `pnpm --filter @superseo/broker
test` skips those tests with their reason, and `bash scripts/broker-tests.sh [<words>]` runs the whole suite in a
Linux container on Docker. On a machine with many processors `WITH_LOCK_SLOTS=2` lets two heavy commands run at
once; what builds the web app or drives a browser still runs alone.

**Adding a dependency.** Write it in the package's `package.json` and run `bash scripts/install.sh`. A version
that two packages share is in the `catalog` of `pnpm-workspace.yaml`, and is written `"zod": "catalog:"`.
Another package of this repository is `"workspace:*"`. Two packages may not depend on each other.

**Running a program for real.** `bash scripts/dev-services.sh`, then a database with
`pnpm --filter @superseo/db db scratch <name>`, which prints its address. `sample <address>` fills it and prints
`curl` lines with a session of each server and a token for `/mcp`. `dev-run.sh main <address>` starts the main API;
`/healthz` and `/readyz` answer, and the worker has `/metrics` too. A READ is `GET /v1/<group>/<words>`, and a
change is a `POST` whose body is `{ input, idempotency_key, confirm }`. With `RELEASE=development` a program
starts although parts are unbuilt, names them in its log and answers 501 for them. Any other release refuses
to start while an operation, an address, a port, a job kind or a provider adapter is unbuilt, and names it.

## Code

- TypeScript strict, ES modules. Relative imports carry the extension: `./clock.ts`. Node runs the source
  itself (`node src/main.ts`), so only syntax that can be erased: no `enum`, no `namespace`, no constructor
  parameter properties.
- Factories, not classes with hidden state: `createX(dependencies)` returns an object. Each program has one
  composition root, and only there are the real adapters made and the environment read.
- Every outside edge except the database is an interface that is passed in. Its fake is one file in
  `packages/testing/src/fakes`, by the list in its `index.ts`.
- All time comes from the `Clock` of `@superseo/api-contract/primitives`, waits included. All new ids that a test
  needs to know come from an `IdSource`. Tests use `createTestClock` and `createTestIds` of `@superseo/testing`.
  The clock starts on Tuesday 12 January 2027 at 09:00 UTC. No test sleeps.
- `snake_case` in the database, in its types, and in the JSON of the API and the tools. `camelCase` for
  variables and functions.
- No placeholder of any kind: no stub, no "later", no simplified stand-in. What cannot be run here is written
  against its interface and tested with the fake.
- A comment says why, or names the chapter. No text in the repository says who or what wrote the code.

## Manifests

A list the design fixes (roles, event types, plans, limits, states) is a file in
`packages/api-contract/src/manifest/`, imported as `@superseo/api-contract/manifest/<file>`. The model is
`access.ts`: an `as const satisfies` array in the chapter's order, a Zod enum and its type made from the keys, a
lookup function, and a comment that names the chapter and the section. A value the design does not give is not
added. Everything is also exported from `@superseo/api-contract`, so an exported name is used once in the whole
package, and a list lives in one file: the others import it.

`packages/api-contract/test/manifests.test.ts` checks that every operation, event, job and model task a manifest
names exists. `services/db/test/manifests.test.ts` checks the manifests against the migrated database: the states
of every machine and the closed lists against the `check` of their column, and the tables and fields they name. A
new list that a column also holds gets a line in its `listed`. Where the two differ, chapters 21 and 27 say which
side is wrong.

`src/registry/*.generated.ts` come from `docs/design/catalog`. After a change there run
`pnpm --filter @superseo/api-contract generate`.

`src/screens/*.generated.ts` come from `apps/app/src/gui/screens.ts` and `apps/admin/src/gui/screens.ts`, with a
hash of each list. After a change to a screen run the same command. The apps depend on `@superseo/api-contract`,
never the reverse: whatever else needs a screen list imports `@superseo/api-contract/screens`. A `screens.ts` is
data: it imports types and `zod` only, because the script runs it in Node.

## Implementing an operation group

A group is every line of `docs/design/catalog` with the same first word, on one server. The models are `settings`
and `fact` (main), `switch` and `kill` (admin). Copy them. `<server>` is `main` or `admin`.

**Your files, and no other.** No index, no route table and no address is written by hand.

| File | Holds |
|---|---|
| `packages/api-contract/src/ops/<server>/<group>.ts` | The contract of each operation |
| `services/api/src/routes/<server>/<group>.ts` | The handlers. A big group adds `routes/<server>/<group>/<words>.ts` with `mainPart(contracts, { ... })`, and spreads the parts in `<group>.ts` |
| `services/api/test/routes/<server>/<group>.test.ts` | The tests |
| `packages/testing/src/builders/<area>.ts` | One builder for each table of your area that has none. The pattern is at the top of `build.ts` |
| `services/api/src/domain/<area>/` | What more than one handler of your area shares. No route file imports another |

**Steps.** `pnpm` commands are run from the root.

1. Read the lines of the group in chapter 20, its tables in chapter 27, its machines in chapter 21, and its
   screens. `pnpm --filter @superseo/api-contract test registry` must be green before you start.
2. Contract: replace `unbuiltContract` by `operation({ input, output, subjects?, show? })`. Input and output are
   `z.strictObject`, in snake_case. Lists take `...pageFields` and answer `pageOf(item)`. The fields that groups
   share are in `ops/fields.ts`, the marks `secret`, `shownOnce` and `material` in `ops/tags.ts`. A schema that
   two groups use is exported by the group that owns the record.
3. Handler: replace `unbuilt` by the form that the line's release asks for. The types demand it.
   - `READ`, and `WRITE` with the release `none`: `{ run(ctx, input) }`.
   - `confirm`: `{ would(ctx, input), run(ctx, input) }`. `would` says what would happen and its cost, and
     changes nothing.
   - `person`: `person({ payload, request(ctx, input), run(ctx, item) })`. `request` answers exactly what would
     go out and makes no effect. `run` is given the approved payload, never the input.
   - An operation that an autonomy row covers says what it is about: `acts_on(ctx, input)`.
   - A call of an agent that a guard catches is tried before a person is asked: `would` is called, or without one
     `run`, and undone. So a change has no effect outside its transaction.
   - A READ that has to leave a mark of the reading itself, in `access_log` or `audit_log`, says `leaves_log: true`.
     It writes nothing else.
   - A line that works in an organization which is not yet the caller's finds it with `organization(trx, input,
     now)`. All of these are in `src/declare.ts`.
4. Tests, then `pnpm --filter @superseo/api-contract generate:openapi <group>` and
   `pnpm --filter @superseo/api generate`. The second writes `routes/unbuilt.generated.json` from the handler
   files. Never edit it. If someone else's run changed it, run the command again.
5. `pnpm exec biome check --write` and `node scripts/check-conventions.ts` on your files, and the typecheck of
   `@superseo/api-contract`, `@superseo/testing` and `@superseo/api`.

**What the pipeline has done before your handler runs.** It found the caller, checked role, level, `never`, the
product scope of a `product_id` in the input, the switches and the rate, parsed the input, opened the
transaction, and handled `confirm`, autonomy and release. Afterwards it checks the output against the contract,
takes secrets out, filters by observability level, and writes the audit row, the call log and the stored answer.
Do none of that again.

**The context.** `src/context.ts` documents every field.

| | |
|---|---|
| `ctx.trx`, `ctx.orgId`, `ctx.now`, `ctx.ids`, `ctx.caller` | The transaction with the caller set, so rows of others are not there. Still name `org_id` in every query: it is the index |
| `ctx.who` | The ids for `<verb>_by`, `<verb>_via_login_id` and `proposed_run_id` |
| `ctx.inScope(productId)` | Call it for each record found by its id that has a product |
| `ctx.productId` | The one product of the agent that calls, or that asked for what now runs. Null: any. A `product_id` of the input that such an agent left out is filled in. A list without that field filters by this one |
| `ctx.needRole(role)` | Where part of a line needs more than the line |
| `ctx.transition({ table, id, from, to, set })` | The only way a state column changes. It checks the machine and writes its event. `ctx.created(...)` does it for a new record |
| `ctx.emit(event)` | Any other event of the manifest |
| `ctx.record({ kind, id, name })`, `ctx.unchanged()` | Every change calls one of them, or emits. A name, never content |
| `ctx.audit({ reason, details })` | The reason a person typed, and ids, dates and counts |
| `ctx.enqueue({ kind, payload, key, queue, run_at })` | A job of the manifest, in the same transaction |
| `ctx.call(name, input, { confirm })` | Another operation as the same caller, in the same transaction. Never import its handler |
| `ctx.outside(text)` | Text from outside. It never goes into the data as if it were ours |
| `ctx.show(params)` | More parameters for the screen of the answer |
| `ctx.guardrails`, `files`, `secrets`, `browser`, `page`, `connectors`, `model` | The ports. The first argument is `ctx.port`. A change never calls a model or an outside service: it queues the job that does |

`throw refuse.<reason>(...)` of `@superseo/api-contract/ops` undoes everything and is the only way to refuse:
`notFound`, `invalid`, `state`, `guardrail`, `budget`, `limit`, `expired`, `paused`, `role`, `scope`, `never`. A record of
another organization is `notFound`. A unique key that a caller can hit is a refusal and no fault. Pages are made
with `readCursor`, `isAfter` and `toPage` of `src/page.ts`, names of people and agents with `actorsOf` of
`src/actors.ts`. On the main server no text names the admin server.
A limit of the plan is asked for with `checkRoom(ctx, '<key>')` of `src/domain/controls/limits.ts` before the new row is
written, and outside the API with `planLimit` of `@superseo/db`.

**After a yes.** The handlers of `approval.give` and `approval.approve` call `ctx.runApproved(id)`, which checks the
stored item again and calls the `run` of its operation in the same transaction. A job that let an item go, such as
`release.second_reader`, calls `pipeline.runApproved(jobCaller, approvalId)`. An item runs once: a second call is
refused.

**The route test.** `createTestApp()` of `@superseo/api/testing` gives both servers over a scratch database, with
our own parts as they are in production: release, autonomy, machines, secrets, guardrails, the model layer, the
connectors and the page. Only the edges are fakes: files, jobs, rates, the browser, and the model providers behind
the model layer. One app for each test file, made in `beforeAll`. Its options are `fake: ['guardrails']` for one of
our parts as a fake that the test tells what to answer, `ports`, `plugins`, `environment`, `secrets`, and `outside`
for what a connector reaches.

```ts
await app.as.member.ok('fact.confirm', { fact_id });      // the data. Confirms a DANGER operation
await app.as.viewer.refused('fact.confirm', { fact_id }); // the refusal
await app.agent.operate.call('fact.retire', { fact_id }); // the whole answer
```

Callers: `app.as.{owner,admin,member,viewer}` of Codonic, `app.other` (the owner of Tidewater),
`app.agent.{read_only,operate,administer}`, `app.otherAgent`, `app.platformAgent(type, { productId })`,
`app.job(kind)`, and on the admin server `app.staff.{owner,admin,scoped,support}` and
`app.staffAgent.{read_only,administer}`. To look: `app.find(table, id)`, `app.events()`, `app.audit(operation)`,
`app.fakes`: `jobs.of(kind)` is what was queued, `providers.anthropic` and `providers.gemini` answer the model layer
(`setKeyAccepted(false)` makes one unusable at once), and `release.watching` is for a faked release. Time:
`app.clock`. A `person` line: `app.approve(approvalId)` says yes as the owner, and `app.runApproved(approvalId)`
does what the worker does then.

Every test file of a group has both of these:

- `conforms('<server>', '<group>', () => app, { '<operation>': (app) => input, ... })` of `test/conforms.ts`, with
  one good input for each built operation. It tests what the registry promises: the happy path, one event and
  one audit row, the same key twice, `DANGER` without `confirm`, `person` lines that wait, each role, each level,
  `never` lines, that an agent of one product sees no other, and that Tidewater sees nothing.
- Tests of your own for what the group does: the values in the answer and in the rows, each refusal that your
  code throws, each branch of a state, each job and event, filters and the second page of a list, the product
  scope of a platform agent, and the placeholder of each `material` block.

**Done** means: no `unbuilt` in your two files. Every sentence of the catalog about the group is true and tested.
Both generated files are current. Typecheck, Biome, the conventions and
`pnpm --filter @superseo/api test routes/<server>/<group> parity` are green, and so is
`pnpm --filter @superseo/api-contract test ops`. What you need from another area is reported, not worked around.

**A port or an address that is no operation** joins without a shared file. A port is `src/<folder>/port.ts` with
`export default definePort([...], (parts) => ({ ... }))`, in the folder that `src/wiring/define.ts` gives it. Its
type is in `packages/api-contract/src/ports`. Sign-in, OAuth, `/mcp`, streams, downloads and notices of providers
are `src/<folder>/plugin.ts` with `export default definePlugin({ routes, register })`, where `routes` are keys of
`ops/other-routes.ts`. A test serves it with `createTestApp({ plugins: [plugin] })`. A server that is released does
not start while one is missing. What the worker or another package needs of the API is exported in
`services/api/package.json` and reaches the worker through `services/worker/src/api.ts`.

## Implementing a screen

A screen is a line of `apps/<app>/src/gui/screens.ts`. The line fixes its address, its parameters, its lowest role, its
marks and the operations it may call. The models are `AgentLogins` (a list, a filter, a value shown once, a fresh
sign-in), `Connections` (one record in a drawer, forms, DANGER, a check that is awaited), `PhoneNotifications` (a
phone screen) and `AdminConnectors` (the admin app, a secret that is typed). Copy them.

**Read first, in this order.** The line of the screen. Its section of chapter 18a or 18b. The settled changes, 18a
section 14 or 18b section 8: there the mockup is wrong. The mockup, `mockups/screens/<folder>/<Name>.html`. The
contracts of its operations, `packages/api-contract/src/ops/<server>/<group>.ts`. An operation in
`services/api/src/routes/unbuilt.generated.json` is no ground to build on: wait for it.

**Your files, and no other.** No route, no menu and no registry is written by hand.

| File | Holds |
|---|---|
| `apps/<app>/src/screens/<group>/<Name>/index.tsx` | The page: `export default defineScreen('<Name>', { Component, title })` |
| `.../<Name>/parts/*.tsx` | Its parts. Each calls `screenHooks('<Name>')` itself, at the top of the file |
| `.../<Name>/<Name>.test.tsx` | The tests |
| `packages/i18n/src/catalog/en/screens/<main or admin>/<Name>.ts` | Its words: `screenWords('<Name>', { ... })` |
| `apps/<app>/e2e/<words>.spec.ts` | A flow against the real API, where the design has one through this screen |
| `apps/<app>/e2e/shots/<Name>.ts` | What stands on the page in its picture, where the sample world has none of it: `export default fill`, a `Fill` that makes the rows with the builders |

After a new file, and after a new word: `pnpm --filter @superseo/i18n generate`, then
`pnpm --filter @superseo/app generate` or `pnpm --filter @superseo/admin generate`. The frame draws the menu, the path,
the tab row and the tab bar of a phone. A screen draws `PageHead` and what is under it. A phone screen draws
`PhonePage` of `@superseo/screens/shell`, which is the head of the phone and a page head everywhere else.

**A read and an act.** `const { useRead, useReadPages, useAct, useForm, useParams, useGo } = screenHooks('<Name>')`
takes the operations of the line and no other. What is typed is the contract: `DataOf<'main', 'mcp.login_list'>`.

- `useRead(operation, input, { events })` names each event that makes it old, as `mcp.login_ended` or `mcp.*`, and
  the stream reads it again. A null input asks nothing. `useReadPages` has `items`, `more`, and in `beside` what
  the page holds next to its items. Where no event tells of the end of a job, such as a check, `useJobEnd` takes the
  `records` the job works on and reads again when the stream tells of their progress, once more after a minute, and
  then says that it is late. No screen has a timer of its own, and none reads again and again.
- What is counted or looked up in a list goes over all of it: `useEveryPage(list)` reads the pages to the last and says
  when they are all there. A list that a person reads has "Show more" instead.
- A link to a screen that needs a higher role than this one is a button with `go.way('<Name>', params)`, which gives
  the address, or the reason why it is off.
- A role under the screen's lowest one sees the page that names the role. Where the design gives them a part of the
  screen, that part is `Below` of `defineScreen`, a component with a title of its own that calls only what their role
  may. A link to such a screen is `go.to`, for `go.way` would be off. Its test draws the page with `person: 'viewer'`.
- An act is `<ActButton act={act} input={...} label={...} />`, or with `form={form}` for a `useForm`. It shows every
  answer: the question before a DANGER line, done, let go by a standing approval, waiting for a yes, refused, no
  answer. It asks for the fresh sign-in and the lock of the phone, and says who may press it. Do none of that again.
  Where the button goes away with its row, give it `elsewhere` and draw `<ActAnswer act={act} />` in a place that stays.
- `refresh` names the operations whose answers the act changes. `forgets` is for an answer or an input that is
  secret, and a form has it already: a secret field is empty after the answer, and "Show the call" leaves it out.
- Nothing is shown as done before the answer. The four that may be are `notification.read_mark`,
  `notification.snooze`, `gui.prefs_set` and `task.snooze`, with `shows`.
- A form that leads to another page once it is done says where with `thenGo` of `useForm`. A `go` in `onDone` comes while
  the edits are still held, and would ask the person about them.
- A form is given `source`, the record as it was read, and draws `ChangedNote`. A form with edits, a confirmation and
  a field that is typed in hold an agent back by themselves. A dialog of your own says `useHold('dialog', isOpen)`.
- What a person can come back to is a parameter of the address, through `useParams`, and never a state: a filter, a
  tab, the record that is open.
- A page whose address has `walk` ends with `<WalkEnd walk={params.walk} id={params.approval} />` of
  `@superseo/screens/walk`: Next, the count left, and the way back to the list. The id is the request or the draft.

**The states.** `<Reading read={read}>` and `<ListReading read={list} empty={...}>` show them. Each one is tested.

| State | What stands there |
|---|---|
| Loading | The title and the shape of the page. Never a zero that was not read |
| Empty | What goes here and the one thing to do next, and another sentence where a filter is what empties it |
| A part of a long list | "Showing n of m", with the way to narrow it |
| A placeholder | `LevelPlaceholder` where a value is withheld, and `MissingNumber` with its reason where a number is missing |
| Refused | The sentence of the server and its next step. A record that is not there is a refusal with words of its own |
| Could not refresh | The last reading stays, with its time and Retry |
| Offline | The page can be read, and what changes something is off and says why |

**Words, outside text and anchors.**

- No text of ours is in the code. `const { t, format } = useWords()`, and every date, number and list goes through
  `format`. A key is written out in full where it is used. For a family, such as the words of the states, write a
  table `as const satisfies Record<State, string>`. A count is `{ one, other }` with `{count}`.
- A control that calls an operation and is no `ActButton` says so with `call={{ operation, input }}`. One that changes
  only what you look at has none, and "Show the call" says so.
- Text from outside is `<Outside text={...} />` with an entry of `outside`, and is never put into a sentence of ours.
- The name of a standing approval is `useStandingName()` of `@superseo/screens/records`, and its kind alone
  `standingKindWord(locale, kind)`. A day of the contract, `2027-01-12`, goes to `format.day` as it is. Where a day begins
  in the zone of an answer is `midnightOf(day, zone)` of the same place, with `dayIn`, `plusDays` and `startOfDay`.
- A link to a record is `<RecordLink kind id>`. It takes the table, `drafts`, and the word of a log, `draft`.
- A file that is made in the page is `platform.files.save({ name, contentType, text })`, on a phone too.
- An anchor is the `anchor` of a ui piece. Each mark of the line has one, `login-<id>` among them, and so has each
  control and each field: agents and tests find the page by them. `anchorOf` of a table is that of its rows.
- Where a table repeats a word, such as "Manage", the button has a `name`, "Manage LinkedIn", which begins with it.
  A column of buttons alone is `quiet`. What is copied is copied by `CopyButton`.
- Headings go down by one. The first card straight under the title has `level={2}`.

**Tests.** `conformsToList('<Name>', { params, answers })` of `screens/testing.generated.ts` proves the title, the
lowest role, "Needs ..." on what is out of reach, each mark, axe at both widths (at one, for a phone screen), and the
parameters. Its answers have something in every part of the page. The answers are checked against the contracts, so
type them: `Answers<'main'>`, `DataOf`, `ok(data, { part })`, `refused`, `needsConfirm`, `waits`, `released`,
`broken`, `away`, `stuck` for one that has not come, and `fixedId` for ids. Tests of your own:

- the title and the figures of the sample, and where each link goes;
- each state of the table above;
- each act: its operation and its exact input with `drawn.api.callsOf`, and the page after each answer it can give.
  Of a DANGER line, that nothing was sent with `confirm` before the yes;
- each event reads again (`drawn.event`), and a form with edits is not overwritten.

```
pnpm --filter @superseo/<app or admin> test <Name>
pnpm --filter @superseo/<app or admin> typecheck
bash scripts/screen-shot.sh <Name>            the mockup and the page side by side, in apps/app/dist/shots
bash scripts/screen-shot.sh --sample <Name>   over the sample world, where e2e/shots has a file for it too
bash scripts/screen-shot.sh --as sam <Name>   as another member, or for an admin screen as one of the staff
bash scripts/screen-shot.sh --app admin <Name>   where both apps have the page; --as nobody is without a session
bash scripts/with-lock.sh pnpm --filter @superseo/<app or admin> exec playwright test <words>
bash scripts/with-lock.sh pnpm --filter @superseo/ui gallery:check [folder]    after a change of packages/ui
```

Look at the picture and set right each difference that is not a settled change or sample data. The web build, the
browser and a whole package of tests run one at a time, through `scripts/with-lock.sh`, which `screen-shot.sh` takes
itself. The typecheck of an app has its `e2e` folder too, and with it the servers: run it through the lock as well.
An end-to-end test ends with `endsWell`: the audit rows, the events, and no secret in any log.
`E2E_BUILD=keep` takes the build that is there, for when only the test changed.

**The sample world** is what the mockups show: `@superseo/testing/world/sample`, with fixed ids in `sampleIds`. A picture is
drawn over it, and then a screen needs no file in `e2e/shots`. An end-to-end test asks for it with
`test.use({ platformOptions: { sample: true } })`, and counts from nothing without. A test of the API fills it with
`await seedSample(app.owner, app.clock)`.

**Drawings and products.** A `Chart`, a diagram, `Lanes` and `Rose` take `form`: `words` where the screen is not drawn
for a phone, `table` for the values. A `Chart` needs `none`, what it says while no value is there. A table that sorts
is given `sort`, which is also the field over its cards on a phone. Counts over one time axis that differ too much for
one scale are `BarLanes`. A page title has the size of chapter 17, also where a mockup draws a larger one. A product
has the colour of its place among all products by their creation, the archived ones counted: `useProducts` gives it as
`place`, for `productColor(place)`.

An organization that the platform suspended is said by the frame, in the place of the page. No screen says it.

**What not to do.** No new ui piece, colour or size in a screen folder: what is missing is asked of the owner of
`packages/ui`. No change of `screens.ts`, of `packages/screens` or of another screen. No invented field, and no number
worked out from half of a list: what the contract does not give is reported to the owner of the operation, and is
not drawn. No link that neither its section of the chapter nor its mockup has: `useGo` takes every screen of the app.

`apps/<app>/public` holds what a browser asks for by a fixed name. `apps/app/public/sw.js` shows a push and opens it, and
is no part of the build: it uses only what a browser has. What the platform sends it is written at its top.

## Implementing a job kind

The kinds, their payloads, schedules and keys are `packages/api-contract/src/manifest/jobs.ts`. A kind is one file,
`services/worker/src/jobs/<kind>.ts`, whose default export is `defineJob({ kind, payload, run })` of
`src/define.ts`. Models: `knowledge.embed.ts` (short), `draft.run_checks.ts` (works in one organization),
`retention.purge.ts` (goes over all of them). No list is edited: `src/registry.ts` finds the file by its name.

- The runner has parsed the payload, looked at the kill switches (`src/gate.ts`) and set the tries (`src/retry.ts`)
  before `run(ctx, payload)`. Do none of that again.
- `ctx` is documented in `src/context.ts`. `ctx.inOrg(orgId, work)` and `ctx.asPlatform(work)` open a transaction
  and give a `call`: its `trx`, its `emit`, and the first argument of every port. Never hold one open
  while a model or an outside service answers. `ctx.ports` has the same ports as a handler.
- A job runs at least once: a second run must find its work done. `later(at, why)` waits without using up a try,
  `throw new GiveUpError(...)` ends the tries, and `gaveUp` says what the record is after the last one.
  A kind with a `gaveUp` has a line in `packages/api-contract/src/ops/admin/job.ts`: what a person does instead of
  `job.retry`, or that a retry works. A line of `src/schedule/table.ts` has its twin in `clockSchedules` there.
- A schedule is a line of `src/schedule/table.ts`. A moment that a record holds is a timer of the manifest, and
  `sweep.timers` finds it (`src/schedule/`). The queue is `prepareQueue` of `@superseo/db/queue`: a job with a key
  that waits already is moved to the new time, and one that waits for its next try is left alone.
- What acts on events is `src/<folder>/consumer.ts` with `defineConsumer`. It only queues jobs, in the transaction it
  is given, and bears an event twice. An event of the platform comes once, with no organization.

The test is `services/worker/test/<words>.test.ts`:

```ts
app = await createTestApp();
worker = await createTestWorker(app);                 // @superseo/worker/testing
await worker.add('knowledge.embed');
expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
```

`worker.work()` runs what is due and what that queues for now. `worker.tick()` is the queue's own clock of a minute.
Then `pnpm --filter @superseo/worker generate`, typecheck and test.

**The frame.** A kind that does one of these things is written on it, and holds only what is its own. Each `index.ts`
names its functions, and each file says at its top how it is used.

| Folder of `services/worker/src` | A kind that | Model | Test |
|---|---|---|---|
| `collecting` | reads numbers of a source: `collectNumbers({ kind, read, points, also })` keeps the days, the rows, the raw files, the gaps and the state of the source | `collect.github_traffic` | `frame-collecting` |
| `reading` | reads a page (`readPage`), works a browser session by itself (`withSession`), or has an Operator read it (`readWithOperator`) | `sample.web_search` | `frame-reading` |
| `sampling` | asks an answer engine, or reads the place of a tracked query (`keepReading`) | `sample.web_search` | `frame-sampling` |
| `sending` | lets an approved item leave: `leave(ctx, item, carrier)`, `mailCarrier`, and `writeOnce` for a write that no approval holds | `send.pull_request` | `frame-sending` |
| `agent_runs` | starts an agent: `startOnce` for one, `eachOrganization` and `fanOut` for all | `run.analyst_daily` | `frame-agents` |

- What does the same as an operation calls it with `ctx.routes.asSystem`, or a function of its domain through
  `src/api.ts` with `contextFor(call, ctx)` as its context. Never copy it.
- A helper answers a `Later` where the job has to come back: `if (isLater(answer)) return answer`. The job begins again
  from its start then, and finds its session, its run or its write by the key it gave.
- An answer engine is `src/sampling/engines/<key>.ts` with `browserEngine({...})`, or `<key>.api.ts` with
  `apiEngine({...})`. `loadEngines()` finds the file, and `describeEngine` of `src/sampling/suite.ts` is its test.
- `src/testing.ts` has what the outside answers: `createTestOutside()` and `connectProvider(...)` for a provider, and
  `scriptBrowser(app, answers)` for pages and sessions, whose `workThrough(worker)` works the queue while they wait.

## Implementing an agent type

What the design fixes for a type is `packages/api-contract/src/manifest/agents.ts`: its level, operations, budget,
steps, modes and layers. The code is `packages/agents/src/types/<key>/index.ts`, whose default export is
`defineAgentType({ key, base, brief, job, gather?, phases, results, ... })`. `src/define.ts` documents each part, and
`packages/agents/test/agents.ts` has small ones to copy. `loadDefinitions()` finds the folder.

- `gather` and `record` reach data through the kit alone: `kit.call('<operation>', input)` as this agent, and in
  `record` as the supervisor. They run again from their beginning when a worker takes the run up, so they read no
  clock, no random number and nothing outside their arguments.
- Text from outside is a `quoteSchema` in a result and an `outside` block in `gather`, and nowhere else.
- `base` is the first version of the type's instructions. The seed `40_agents.ts` writes it. A later change is a new
  version made by an operation, never an edit of the seed's row.
- The model of each task is a row of the seed `30_models.ts`, and never a name in the code.

The test is `packages/agents/test/<key>.test.ts` over `test/world.ts`, with the answers of the model scripted by
the fake provider. `services/worker/test/core-jobs.test.ts` shows a run through the queue (`run.step`).

## Implementing a provider adapter

The providers and their credentials are `packages/api-contract/src/manifest/providers.ts`. An adapter is
`packages/connectors/src/providers/<key>/index.ts`, whose default export is `defineConnector({ provider,
hosts, capabilities, limits, connect, ... })` with `read({...})` and `write({...})` operations.
`src/core/adapter.ts` documents the interface, and `packages/connectors/test/sample.ts` has one with a key and
one with a consent page. Operation names are `snake_case`, writes begin with a verb (reads do not), paginated
reads take `cursor` and answer `next_cursor` using `src/core/fields.ts` (`readPages` needs `provider`), and
`pnpm --filter @superseo/connectors generate` writes both the unbuilt list and the provider table in
`packages/connectors/README.md`. `loadConnectors()` finds the folder. `src/core/needed.ts` says which providers
need one. The host
(`src/core/host.ts`) keeps the credentials, the pace, the budget, the raw files and the keys against a second
write: an adapter holds no state and calls out only through `context.http`.

The test is `packages/connectors/test/<key>.test.ts` with `describeConnector(connector, cases)` of
`src/core/suite.ts` and recordings of real answers with every secret taken out. It proves the wrong key, the
rate limit, the answer in time, and that no credential is in an error or a log. `drive(clock, work)` moves the
clock while a call waits, and stands still while the test's `createRealWork()` has a query running. A job
reads and writes with `ctx.ports.connectors.host` (`read` and `write`, where a write has a key), and
everything that knows the port alone calls `connectors.call(call, { provider, connection_id, method, args })`.
The platform's own applications at the providers are the seed `50_provider_apps.ts`, and their secrets are set
in the admin app.

## Database

**A migration** is `services/db/migrations/NNNN_<area>.sql`, applied in the order of the names, in one
transaction, as the role `superseo_owner`. It is never changed once it was applied anywhere that is kept. The
model is `0010_tenancy.sql`. For each table: what a row is and its chapter, the columns, the constraints, the
indexes, and last its shape:

```sql
select app.shape_org('leads');                                  -- a customer's table
select app.shape_org('contacts'); select app.mark_walled('contacts');   -- and no way in for the admin app
select app.shape_org_private('chat_messages');                  -- one person's, until it is shared
select app.shape_platform('plans');                             -- read by the main app, written by the admin app
select app.shape_secret('credentials');                         -- a secret value
select app.shape_log('approval_events');                        -- append-only
select app.shape_person('devices');                             -- belongs to a person and to no organization
select app.mark_append_only('playbook_versions');               -- append-only, in another shape
select app.mark_monthly('events', kept_days => 730);            -- partitioned by month
```

The options (`admin_read`, `admin_write`, `platform_rows`, `api_write`, `holder`) are explained where the helpers
are made, in `0001_base.sql`. Never write a policy or a grant by hand.

Beside each migration is `services/db/tenancy/<the same name>.ts`. It gives the shape of each table in the same
words, one sample row, and the functions that pass the policies. The model is `tenancy/0010_tenancy.ts`. The test
`tenancy.test.ts` fails for a table that is missing there, or whose policies or grants are not those of its
shape, and it runs the isolation test on every table. `chapter-27.test.ts` compares the map with the tables of
chapter 27: a table that chapter does not have is named there with its reason. `chapter-26.test.ts` has the tests
of chapter 26 section 5 that are not made table by table.

A sample row is a function of `w`, a sample organization: `w.id('words')` for an id, `w.index` (0 or 1) for a
value that has to differ and is no id. Where the platform's own row of a table has to look different, the shape
takes `platformRow` with what it has instead.

A foreign key to a table of another area goes into a file with a later number, `09NN_fks_<area>.sql`.
The runner refuses a new file whose name sorts before one that was applied, so once these are deployed the next
migration is `1000_`.

After a migration, run `pnpm --filter @superseo/db codegen`. It writes `src/schema.generated.ts`
from all the migrations, so it needs every one of them to apply.

**Columns**

- `id uuid primary key default gen_random_uuid()`. A table with one row for each organization has `org_id` as its
  primary key.
- `created_at timestamptz not null default app.now()` on every table, and `updated_at` the same where a row
  changes. The shape adds its trigger. A default never uses `now()`: `app.now()` is the program's clock.
- `org_id uuid not null references organizations (id) on delete cascade` on every customer table, and an index
  that begins with it. A table others point at has `unique (org_id, id)`, and they point at it with both columns:
  `foreign key (org_id, lead_id) references leads (org_id, id)`. A foreign key is checked past the policies, so a
  key without the organization could reach another customer's row. To empty one column on delete:
  `on delete set null (lead_id)`.
- Where `org_id` may be empty, because the platform has rows of its own there, a key with both columns is not
  checked for those rows. Give the column two keys, one with both columns and one alone. The index on `org_id`
  may be partial, `where org_id is not null`.
- A state is `text` with a `check`, in the words of chapter 21. So is every other closed list. No PostgreSQL enum.
- Money is a `bigint` of millionths of a dollar, in a column that ends in `_micros`. Where the design says
  `_cents`, it is a `bigint` of cents.
- `timestamptz` for a moment, `date` for a day, `time` for a time of day. `text`, never `varchar`. `citext` for an
  email address, never in an array.
- `jsonb` only where the chapter keeps structured data in one field, with a `check` of its `jsonb_typeof`. To write
  an array into it, use `json(value)` of `@superseo/db`.
- Who did something is the membership's id, `<verb>_by`, with the agent login in `<verb>_via_login_id`.
  That column has no foreign key: it is a record of what happened, and stays when the login is gone.
- A partitioned table has its time column in the primary key and in every unique constraint.
- A function that has to pass the policies is `security definer`, sets
  `search_path = pg_catalog, public, app, pg_temp`, does one thing, and is opened with `app.expose(function, roles)`.

**Querying.** `createDatabase` of `@superseo/db` gives `transaction(caller, work)` and nothing else. The caller is
set for that transaction alone, and the policies do the rest. A new organization is made by choosing its id and
naming it as the caller's. A job that covers all organizations asks `app.organization_ids()` as
`superseo_system`, and then works in one transaction for each.

**The seed** is `services/db/seed/NN_words.ts`: see the README there. It runs after the migrations at every
deploy and in a scratch database, and changes nothing that the platform's team set. A test database holds no seed: a
test that needs one calls it. There are the metric definitions (10), the
notification rules (20), the models with their prices and routes (30), the agent types with their first instructions
(40) and the provider applications (50).

**Trying migrations out.** A scratch database of your own, on the development server:

```
pnpm --filter @superseo/db db scratch <name>       makes scratch_<name>, migrated and seeded, prints its address
pnpm --filter @superseo/db db scratch-drop <name>  removes it
```

While others are writing migrations, `SUPERSEO_DB_ONLY=0001,0010,<yours>` before any command of `@superseo/db`,
tests included, takes only the migrations and the tenancy files whose names start so.

**Tests** use a real PostgreSQL. `createTestDatabase()` of `@superseo/db/testing` gives each test file a database of
its own, with `api`, `admin`, `system` and `owner` handles, and `drop()` for `afterAll`. Any number can run at once.
Never use or drop a database you did not make.
