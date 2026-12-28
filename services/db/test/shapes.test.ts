/**
 * The shape helpers of 0001_base.sql in every form they have, on tables made for the purpose, and proof that
 * the catalog check notices a table that is not what the map says.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Migration, readMigrations } from '../src/migrate.ts';
import {
  log,
  mergeTenancy,
  org,
  orgPrivate,
  person,
  platform,
  type SampleRow,
  secret,
  type TenancyPart,
} from '../src/tenancy.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';
import { checkConventions, checkTenancy } from '../src/testing/schema-check.ts';
import base from '../tenancy/0001_base.ts';
import tenancy from '../tenancy/0010_tenancy.ts';
import { describeIsolation } from './isolation.ts';

const base10 = readMigrations({ only: ['0001', '0010'] });
const columns = (org: 'not null' | 'null') => `(
  id uuid primary key default gen_random_uuid(),
  org_id uuid ${org} references organizations (id) on delete cascade,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
)`;
const orgRow: SampleRow = (w) => ({ id: w.id('row'), org_id: w.orgId });
const plainRow: SampleRow = (w) => ({ id: w.id('row') });

const forms: Record<string, { sql: string; shape: TenancyPart['tables'][string] }> = {
  org_plain: {
    sql: `create table org_plain ${columns('not null')};
      select app.shape_org('org_plain');`,
    shape: org({ sample: orgRow }),
  },
  org_support: {
    sql: `create table org_support ${columns('not null')};
      select app.shape_org('org_support', admin_write => 'support');`,
    shape: org({ adminWrite: 'support', sample: orgRow }),
  },
  org_walled: {
    sql: `create table org_walled ${columns('not null')};
      select app.shape_org('org_walled');
      select app.mark_walled('org_walled');`,
    shape: org({ walled: true, sample: orgRow }),
  },
  org_read_only: {
    sql: `create table org_read_only ${columns('not null')};
      select app.shape_org('org_read_only', admin_write => 'named', api_write => false);`,
    shape: org({ adminWrite: 'named', apiWrite: false, sample: orgRow }),
  },
  org_append_only: {
    sql: `create table org_append_only ${columns('not null')};
      select app.shape_org('org_append_only', admin_write => 'named');
      select app.mark_append_only('org_append_only');`,
    shape: org({ adminWrite: 'named', appendOnly: true, sample: orgRow }),
  },
  mixed_shared: {
    sql: `create table mixed_shared ${columns('null')};
      select app.shape_org('mixed_shared', admin_read => 'all', admin_write => 'named', platform_rows => 'shared');
      create index on mixed_shared (org_id);`,
    shape: org({ adminRead: 'all', adminWrite: 'named', platformRows: 'shared', sample: orgRow }),
  },
  mixed_hidden: {
    sql: `create table mixed_hidden ${columns('null')};
      select app.shape_log('mixed_hidden', admin_read => 'all', admin_write => 'named', platform_rows => 'hidden');`,
    shape: log({ adminRead: 'all', adminWrite: 'named', platformRows: 'hidden', sample: orgRow }),
  },
  private_rows: {
    sql: `create table private_rows (
        id uuid primary key default gen_random_uuid(),
        org_id uuid not null references organizations (id) on delete cascade,
        owner_identity_id uuid not null references identities (id),
        is_shared boolean not null default false,
        created_at timestamptz not null default app.now()
      );
      select app.shape_org_private('private_rows');`,
    shape: orgPrivate({ sample: (w) => ({ ...orgRow(w), owner_identity_id: w.identityId }) }),
  },
  platform_shared: {
    sql: `create table platform_shared (id uuid primary key, created_at timestamptz not null default app.now());
      select app.shape_platform('platform_shared', api_write => true);`,
    shape: platform({ apiWrite: true, sample: plainRow }),
  },
  secret_org: {
    sql: `create table secret_org ${columns('not null')};
      select app.shape_secret('secret_org');`,
    shape: secret({ sample: orgRow }),
  },
  secret_platform: {
    sql: `create table secret_platform (id uuid primary key, created_at timestamptz not null default app.now());
      select app.shape_secret('secret_platform', 'platform');`,
    shape: secret({ holder: 'platform', sample: plainRow }),
  },
  person_rows: {
    sql: `create table person_rows (
        id uuid primary key, owner_id uuid not null, created_at timestamptz not null default app.now()
      );
      select app.shape_person('person_rows', 'owner_id');`,
    shape: person({
      identityColumn: 'owner_id',
      sample: (w) => ({ ...plainRow(w), owner_id: w.identityId }),
    }),
  },
};

function extra(name: string, sql: string): Migration {
  return { name, sql, checksum: sql, destructive: false, inTransaction: true, asOwner: true };
}
const formsMigration = extra(
  '9000_forms',
  Object.values(forms)
    .map(({ sql }) => sql)
    .join('\n'),
);
const tables = Object.fromEntries(Object.entries(forms).map(([name, { shape }]) => [name, shape]));
const migrations = [...base10, formsMigration];

describe('each form of the helpers', () => {
  describeIsolation({ tables, functions: {} }, { migrations });
});

describe('the catalog check', () => {
  let db: TestDatabase;
  let client: pg.Client;
  const map = mergeTenancy([
    ['0001_base', base],
    ['0010_tenancy', tenancy],
    ['9000_forms', { tables }],
  ]);

  beforeAll(async () => {
    db = await createTestDatabase({ migrations });
    client = new pg.Client({ connectionString: db.url });
    await client.connect();
  });
  afterAll(async () => {
    await client?.end();
    await db?.drop();
  });

  /** Changes the database as its owner, asks, and undoes the change. */
  async function problemsAfter(sql: string, check: (c: pg.Client) => Promise<string[]>): Promise<string> {
    // The check opens a transaction of its own, so the change is made and undone around it.
    const copy = await createTestDatabase({ migrations });
    const inside = new pg.Client({ connectionString: copy.url });
    await inside.connect();
    try {
      await inside.query('set role superseo_owner');
      await inside.query(sql);
      await inside.query('reset role');
      return (await check(inside)).join('\n');
    } finally {
      await inside.end();
      await copy.drop();
    }
  }

  it('has nothing to say about the helpers’ own work', async () => {
    expect(await checkTenancy(client, map)).toEqual([]);
  });

  it.each([
    [
      'a table that is not in the map',
      'create table lost (id uuid primary key)',
      'lost is not in the tenancy map',
    ],
    [
      'a table that is gone',
      'drop table org_plain',
      'org_plain is in the tenancy map and not in the database',
    ],
    ['policies switched off', 'alter table org_plain disable row level security', 'org_plain: rls'],
    ['policies the owner passes', 'alter table org_plain no force row level security', 'org_plain: rls'],
    [
      'a policy of its own',
      'create policy open on org_plain for select to superseo_api using (true)',
      'org_plain: policies',
    ],
    ['a missing policy', 'drop policy tenant on org_plain', 'org_plain: policies'],
    ['a grant too many', 'grant select on org_walled to superseo_admin', 'org_walled: grants'],
    [
      'a grant on one column',
      'grant select (id) on org_walled to superseo_admin',
      'org_walled: column_grants',
    ],
    ['a log that can be changed', 'grant update on mixed_hidden to superseo_api', 'mixed_hidden: grants'],
    ['a view that passes the policies', 'create view v as select * from org_plain', 'v is a view'],
    [
      'an open partition',
      'grant select on notification_deliveries_y2027m01 to superseo_api',
      'notification_deliveries_y2027m01 is a partition that can be reached past its parent',
    ],
    [
      'a partitioned table that nobody keeps up',
      `delete from app.monthly_tables`,
      'notification_deliveries is partitioned and not marked',
    ],
    [
      'a function that passes the policies and is not in the map',
      `create function app.peek() returns bigint language sql security definer
        set search_path = pg_catalog, public, app, pg_temp as 'select count(*) from organizations'`,
      'app.peek() is security definer and is not in the tenancy map',
    ],
    [
      'a function without its search path',
      `create or replace function app.organization_ids() returns setof uuid
        language sql stable security definer as 'select id from public.organizations'`,
      'app.organization_ids() is security definer and does not set search_path',
    ],
    [
      'a function for a role too many',
      'grant execute on function app.organization_ids() to superseo_api',
      'app.organization_ids() is for superseo_system in the map',
    ],
  ])('notices %s', async (_, sql, problem) => {
    expect(await problemsAfter(sql, (c) => checkTenancy(c, map))).toContain(problem);
  });

  it('notices each broken convention', async () => {
    const problems = await problemsAfter(
      `create table odd (
        id bigint, org_id uuid not null, state text not null, spent_micros double precision,
        seen_at timestamp default now(), label varchar(20), membership_id uuid references memberships (id)
      )`,
      checkConventions,
    );
    for (const problem of [
      'odd has no primary key',
      'odd.created_at is not',
      'odd.seen_at takes its default from another clock',
      'odd.seen_at is timestamp without time zone',
      'odd.label is character varying(20)',
      'odd.spent_micros is double precision',
      'odd.id is bigint',
      'odd.state has no check',
      'odd.org_id has no foreign key',
      'odd has no index that begins with org_id',
      "points at a customer's table without org_id",
    ]) {
      expect(problems).toContain(problem);
    }
  });
});

describe('a helper refuses', () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase({ migrations: base10 });
  });
  afterAll(() => db?.drop());

  it.each([
    [
      'an org table whose organization may be empty',
      `create table t ${columns('null')}; select app.shape_org('t')`,
      'must be not null',
    ],
    [
      'a mixed table that requires one',
      `create table t ${columns('not null')}; select app.shape_org('t', platform_rows => 'shared')`,
      'must be nullable',
    ],
    [
      'a platform table that requires one',
      `create table t ${columns('not null')}; select app.shape_platform('t')`,
      'Is it an org table',
    ],
    ['a second shape', `select app.shape_org('memberships')`, 'has a shape already'],
    [
      'a word it does not know',
      `create table t ${columns('not null')}; select app.shape_org('t', admin_read => 'some')`,
      'none, named or all',
    ],
    [
      'an admin app that writes what it cannot read',
      `create table t ${columns('not null')}; select app.shape_org('t', admin_read => 'none', admin_write => 'named')`,
      'which it cannot read',
    ],
    ['a month mark on a plain table', `select app.mark_monthly('memberships')`, 'not partitioned by range'],
  ])('%s', async (_, sql, why) => {
    const client = await db.pool('superseo_owner').connect();
    try {
      await client.query('begin');
      await expect(client.query(sql)).rejects.toThrow(why);
    } finally {
      await client.query('rollback');
      client.release();
    }
  });
});
