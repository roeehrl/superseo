/**
 * The rows of chapter 26 section 5 that are not made table by table in isolation.ts: what the serving role
 * can do to the policies, the walls, the other roles, new partitions, private chats, events, vectors, and the
 * tables of chapter 28 written out. Codonic and Tidewater are the two organizations of the sample data.
 */
import { SAMPLE_NOW } from '@superseo/api-contract/primitives';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Caller } from '../src/caller.ts';
import { json } from '../src/database.ts';
import type { TableShape } from '../src/tenancy.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';
import { insertStatement, sampleWorld } from '../src/testing/sample.ts';
import { checkConventions, checkTenancy } from '../src/testing/schema-check.ts';
import { loadTenancyMap } from '../tenancy-map.ts';

const map = await loadTenancyMap();
const everyTable = Object.entries(map.tables);
const codonic = sampleWorld('a');
const tidewater = sampleWorld('b');
type World = typeof codonic;

const personOf = (world: World): Caller => ({
  kind: 'person',
  app: 'app',
  orgId: world.orgId,
  identityId: world.identityId,
  role: 'owner',
});
const dana = personOf(codonic);
const omar: Caller = { ...dana, identityId: codonic.id('omar'), role: 'member' };
const jobOf = (world: World): Caller => ({ kind: 'job', app: 'app', orgId: world.orgId });

const REFUSED = { code: '42501' };

let db: TestDatabase;
/** The development superuser: it arranges, and it looks at the catalog. */
let client: pg.Client;

/** Adds rows without the rows they point at. */
async function arrange(rows: readonly (readonly [table: string, row: Record<string, unknown>])[]) {
  await client.query(`set session_replication_role = replica`);
  for (const [table, row] of rows) {
    const { text, values } = insertStatement(table, row);
    await client.query(text, values);
  }
  await client.query(`reset session_replication_role`);
}

const sampleOf = (table: string, world: World): Record<string, unknown> => {
  const shape = map.tables[table];
  if (shape === undefined) throw new Error(`Not in the map: ${table}`);
  return shape.sample(world);
};

beforeAll(async () => {
  db = await createTestDatabase();
  client = new pg.Client({ connectionString: db.url });
  await client.connect();
  for (const [world, name] of [
    [codonic, 'Codonic'],
    [tidewater, 'Tidewater'],
  ] as const) {
    await client.query('insert into identities (id, email) values ($1, $2)', [
      world.identityId,
      `owner@${name.toLowerCase()}.example`,
    ]);
    await client.query('insert into organizations (id, name) values ($1, $2)', [world.orgId, name]);
  }
  await client.query('insert into identities (id, email) values ($1, $2)', [
    omar.identityId,
    'omar@codonic.example',
  ]);
});
afterAll(async () => {
  await client?.end();
  await db?.drop();
});

describe('the serving role', () => {
  it('owns nothing', async () => {
    const { rows } = await client.query(`
      select s.classid::regclass::text as kind, s.objid
      from pg_shdepend s
      where s.refclassid = 'pg_authid'::regclass and s.refobjid = 'superseo_api'::regrole and s.deptype = 'o'`);
    expect(rows).toEqual([]);
  });

  it('cannot pass, change or drop a policy, or become another role', async () => {
    const api = db.pool('superseo_api');
    const { rows } = await api.query(`
      select rolsuper or rolbypassrls or rolcreaterole or rolcreatedb as strong, rolcanlogin,
        array(select r.rolname::text from pg_roles r
          where r.rolname <> current_user and pg_has_role(current_user, r.oid, 'member')) as others
      from pg_roles where rolname = current_user`);
    expect(rows[0]).toMatchObject({ strong: false, others: [] });
    for (const statement of [
      'alter policy tenant on approvals using (true)',
      'drop policy tenant on approvals',
      'create policy mine on approvals using (true)',
      'alter table approvals disable row level security',
      'alter table approvals no force row level security',
      'alter table approvals owner to superseo_api',
      'truncate approvals',
      'create table public.mine (id uuid)',
    ]) {
      await expect(api.query(statement), statement).rejects.toMatchObject(REFUSED);
    }
  });
});

describe('the walls', () => {
  const isWalled = ([, shape]: [string, TableShape]) =>
    shape.shape === 'secret' || shape.shape === 'org_private' || ('walled' in shape && shape.walled);
  const walled = everyTable.filter(isWalled).map(([table]) => table);

  it.each(walled)('%s is closed to the admin role, for every kind of statement', async (table) => {
    const admin = db.pool('superseo_admin');
    const name = pg.escapeIdentifier(table);
    for (const statement of [
      `select from ${name}`,
      `insert into ${name} default values`,
      `update ${name} set created_at = created_at`,
      `delete from ${name}`,
      `truncate ${name}`,
    ]) {
      await expect(admin.query(statement), statement).rejects.toMatchObject(REFUSED);
    }
  });
});

describe('the other roles', () => {
  /** What a role may execute that not everybody may. */
  const functionsOf = async (role: string) => {
    const { rows } = await client.query<{ name: string }>(
      `select format('app.%s(%s)', p.proname, pg_get_function_identity_arguments(p.oid)) as name
       from pg_proc p
       where p.pronamespace = 'app'::regnamespace and p.prosecdef and has_function_privilege($1, p.oid, 'execute')`,
      [role],
    );
    return rows.length;
  };

  it('superseo_system reaches no table, and calls its listed functions only', async () => {
    const { rows } = await client.query(`
      select c.oid::regclass::text as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'S')
        and (has_table_privilege('superseo_system', c.oid, 'select, insert, update, delete, truncate')
          or has_any_column_privilege('superseo_system', c.oid, 'select, insert, update'))`);
    expect(rows).toEqual([]);
    const listed = Object.values(map.functions).filter((roles) => roles.includes('superseo_system'));
    expect(await functionsOf('superseo_system')).toBe(listed.length);
  });

  it('superseo_backup can write nothing', async () => {
    const { rows } = await client.query(`
      select c.oid::regclass::text as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
        and (has_table_privilege('superseo_backup', c.oid, 'insert, update, delete, truncate')
          or has_any_column_privilege('superseo_backup', c.oid, 'insert, update'))`);
    expect(rows).toEqual([]);
  });
});

it('new partitions have the policies and the grants of their table', async () => {
  const made = await db.system.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<{ name: string }>`select partition_name as name
      from app.ensure_partitions('2027-08-15T00:00:00Z')`.execute(trx),
  );
  const monthly = everyTable.filter(([, shape]) => shape.monthly);
  expect(monthly.length).toBeGreaterThan(5);
  expect(made.rows.length).toBeGreaterThanOrEqual(monthly.length);
  expect(await checkTenancy(client, map)).toEqual([]);
  expect(await checkConventions(client)).toEqual([]);
});

describe('a private chat', () => {
  const thread = codonic.id('thread');
  const reads = (caller: Caller) =>
    db.api.transaction(caller, async (trx) => ({
      threads: (await trx.selectFrom('chat_threads').select('title').execute()).map(({ title }) => title),
      messages: (await trx.selectFrom('chat_messages').select('body').execute()).map(({ body }) => body),
    }));

  it('is its owner’s, until the owner shares it', async () => {
    const identity = codonic.identityId;
    await db.api.transaction(dana, async (trx) => {
      const own = { org_id: codonic.orgId, owner_identity_id: identity };
      await trx
        .insertInto('chat_threads')
        .values({ ...own, id: thread, agent_type: 'orchestrator', title: 'Pad’s next week' })
        .execute();
      await trx
        .insertInto('chat_messages')
        .values({ ...own, thread_id: thread, author: 'person', body: 'What goes out on Tuesday?' })
        .execute();
    });
    const all = { threads: ['Pad’s next week'], messages: ['What goes out on Tuesday?'] };
    const none = { threads: [], messages: [] };
    expect(await reads(dana)).toEqual(all);
    expect(await reads(omar)).toEqual(none);

    // Omar can neither share it himself nor write into it.
    const share = (caller: Caller) =>
      db.api.transaction(caller, (trx) =>
        trx.updateTable('chat_threads').set({ is_shared: true }).where('id', '=', thread).executeTakeFirst(),
      );
    expect((await share(omar)).numUpdatedRows).toBe(0n);
    await expect(
      db.api.transaction(omar, (trx) =>
        trx
          .insertInto('chat_messages')
          .values({
            org_id: codonic.orgId,
            thread_id: thread,
            owner_identity_id: identity,
            author: 'person',
            body: 'Mine',
          })
          .execute(),
      ),
    ).rejects.toMatchObject(REFUSED);

    expect((await share(dana)).numUpdatedRows).toBe(1n);
    expect(await reads(omar)).toEqual(all);
    expect(await reads(personOf(tidewater))).toEqual(none);
  });
});

it('a hundred events of each organization stay in it, each numbered from 1', async () => {
  const publish = (world: World, index: number) =>
    db.api.transaction(jobOf(world), (trx) =>
      trx
        .insertInto('events')
        .values({
          org_id: world.orgId,
          name: 'task.done',
          record_kind: 'task',
          record_id: world.id(`task ${index}`),
          caller_kind: 'job',
          params: json({}),
        })
        .execute(),
    );
  for (let index = 0; index < 100; index += 5) {
    await Promise.all(
      [0, 1, 2, 3, 4].flatMap((step) => [publish(codonic, index + step), publish(tidewater, index + step)]),
    );
  }
  for (const world of [codonic, tidewater]) {
    const stream = await db.api.transaction(personOf(world), (trx) =>
      trx.selectFrom('events').select(['org_id', 'number', 'record_id']).orderBy('number').execute(),
    );
    expect(stream.map(({ number }) => number)).toEqual(Array.from({ length: 100 }, (_, index) => index + 1));
    expect(new Set(stream.map(({ org_id }) => org_id))).toEqual(new Set([world.orgId]));
    expect(new Set(stream.map(({ record_id }) => record_id)).size).toBe(100);
  }
});

it('a search by nearness never returns a row of another organization, even the closest one', async () => {
  const version = (world: World, embedding: string, body: string) =>
    [
      'draft_versions',
      { ...sampleOf('draft_versions', world), embedding, embedding_model: 'sample', body },
    ] as const;
  await arrange([
    version(tidewater, '[1,0,0]', 'Tidewater’s, the same as what is looked for'),
    version(codonic, '[0,1,0]', 'Codonic’s, far from it'),
  ]);
  const nearest = await db.api.transaction(dana, (trx) =>
    sql<{ body: string }>`select body from draft_versions order by embedding <=> '[1,0,0]' limit 5`.execute(
      trx,
    ),
  );
  expect(nearest.rows).toEqual([{ body: 'Codonic’s, far from it' }]);
});

it('a search for lessons never returns a lesson of another organization', async () => {
  await arrange(
    [codonic, tidewater].map((world) => [
      'org_lessons',
      { ...sampleOf('org_lessons', world), statement: 'Morning posts are read more' },
    ]),
  );
  const found = await db.api.transaction(dana, (trx) =>
    trx.selectFrom('org_lessons').select('org_id').where('statement', 'ilike', '%morning posts%').execute(),
  );
  expect(found).toEqual([{ org_id: codonic.orgId }]);
});

describe('a job', () => {
  it('of one organization reads no row of another', async () => {
    const names = (caller: Caller) =>
      db.api.transaction(caller, (trx) => trx.selectFrom('organizations').select('name').execute());
    expect(await names(jobOf(tidewater))).toEqual([{ name: 'Tidewater' }]);
    expect(await names({ kind: 'job', app: 'app' })).toEqual([]);
  });

  it('of no organization runs as superseo_system, which reads none', async () => {
    await expect(
      db.system.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('organizations').select('name').execute(),
      ),
    ).rejects.toMatchObject(REFUSED);
  });
});

describe('the tables of chapter 28', () => {
  const standing = codonic.id('standing approval');
  const ours = [
    'standing_approvals',
    'approvals',
    'notifications',
    'notification_deliveries',
    'weekly_reviews',
  ] as const;

  beforeAll(async () => {
    const { expires_at, waits_because, ...item } = sampleOf('approvals', codonic);
    await arrange([
      ['standing_approvals', { ...sampleOf('standing_approvals', codonic), id: standing }],
      [
        'approvals',
        {
          ...item,
          kind: 'standing',
          state: 'approved',
          second_reader: 'agreed',
          standing_approval_id: standing,
          leaves_at: SAMPLE_NOW,
          use_by: '2027-01-13T09:00:00Z',
        },
      ],
      ['notifications', sampleOf('notifications', codonic)],
      ['notification_deliveries', sampleOf('notification_deliveries', codonic)],
      ['weekly_reviews', sampleOf('weekly_reviews', codonic)],
    ]);
  });

  it.each(ours)('Tidewater reads no row of %s of Codonic', async (table) => {
    const count = (caller: Caller) =>
      db.api.transaction(
        caller,
        async (trx) => (await trx.selectFrom(table).select('org_id').execute()).length,
      );
    expect(await count(personOf(tidewater))).toBe(0);
    expect(await count(jobOf(tidewater))).toBe(0);
    expect(await count(dana)).toBe(1);
  });

  it('Tidewater can give, pause or end no standing approval of Codonic by its id', async () => {
    for (const state of ['active', 'paused', 'ended']) {
      const changed = await db.api.transaction(personOf(tidewater), (trx) =>
        trx.updateTable('standing_approvals').set({ state }).where('id', '=', standing).executeTakeFirst(),
      );
      expect(changed.numUpdatedRows, state).toBe(0n);
    }
    const { rows } = await client.query('select state from standing_approvals where id = $1', [standing]);
    expect(rows).toEqual([{ state: 'proposed' }]);
  });

  it('the main app reads the rules of notices and cannot write them', async () => {
    const rule = sampleOf('notification_rules', codonic);
    await arrange([['notification_rules', rule]]);
    await db.api.transaction(dana, async (trx) => {
      const seen = await trx
        .selectFrom('notification_rules')
        .select('event')
        .where('event', '=', String(rule.event))
        .execute();
      expect(seen).toHaveLength(1);
    });
    for (const statement of [
      `update notification_rules set urgency = 'fyi'`,
      'delete from notification_rules',
      `insert into notification_rules (event) values ('x.y')`,
    ]) {
      await expect(db.pool('superseo_api').query(statement), statement).rejects.toMatchObject(REFUSED);
    }
  });
});
