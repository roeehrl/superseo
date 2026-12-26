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
scripts/    install.sh, dev-services.sh, check-conventions.ts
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
pnpm exec biome check --write <path>               format and lint your own files
node scripts/check-conventions.ts <path>           the rules the linter cannot see
pnpm check                                         everything
```

**Adding a dependency.** Write it in the package's `package.json` and run `bash scripts/install.sh`. A version
that two packages share is in the `catalog` of `pnpm-workspace.yaml`, and is written `"zod": "catalog:"`.
Another package of this repository is `"workspace:*"`. Two packages may not depend on each other.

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

**The seed** is `services/db/seed/NN_words.ts`: see the README there.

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
