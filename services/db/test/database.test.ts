import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Caller } from '../src/caller.ts';
import { withClient } from '../src/connection.ts';
import { createDatabase, json } from '../src/database.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';
import { sampleWorld } from '../src/testing/sample.ts';

const a = sampleWorld('a');
const b = sampleWorld('b');
const callerOf = (world: typeof a): Caller => ({
  kind: 'person',
  app: 'app',
  orgId: world.orgId,
  identityId: world.identityId,
  role: 'owner',
});

let now = new Date('2027-01-12T09:00:00Z');
let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase({ clock: { now: () => now } });
  for (const world of [a, b]) {
    await db.api.transaction(callerOf(world), async (trx) => {
      await trx
        .insertInto('identities')
        .values({ id: world.identityId, email: `${world.orgId}@x.example` })
        .execute();
      await trx
        .insertInto('organizations')
        .values({ id: world.orgId, name: world === a ? 'A' : 'B' })
        .execute();
      await trx.insertInto('org_settings').values({ org_id: world.orgId }).execute();
      await trx
        .insertInto('memberships')
        .values({ id: world.membershipId, org_id: world.orgId, identity_id: world.identityId, role: 'owner' })
        .execute();
    });
  }
});
afterAll(() => db?.drop());

const settings = sql<
  Record<string, string | null>
>`select app.caller_kind() as kind, app.identity_id() as identity,
  app.app() as app, app.org_id() as org, app.role() as role, app.agent_type() as agent_type,
  app.run_id() as run, app.product_id() as product, current_user::text as "user"`;

describe('a transaction', () => {
  it('has the caller it was given, and nothing of the caller before it', async () => {
    const database = createDatabase({
      connectionString: db.url,
      role: 'superseo_api',
      clock: { now: () => now },
      maxConnections: 1,
    });
    const read = (caller: Caller) =>
      database.transaction(caller, async (trx) => (await settings.execute(trx)).rows[0]);
    const run = a.id('run');
    const product = a.id('product');
    expect(
      await read({
        kind: 'platform_agent',
        app: 'app',
        orgId: a.orgId,
        agentType: 'writer',
        runId: run,
        productId: product,
      }),
    ).toEqual({
      kind: 'platform_agent',
      identity: null,
      app: 'app',
      org: a.orgId,
      role: null,
      agent_type: 'writer',
      run,
      product,
      user: 'superseo_api',
    });
    expect(await read({ kind: 'job', app: 'app' })).toMatchObject({
      kind: 'job',
      org: null,
      agent_type: null,
      run: null,
    });
    await database.close();
  });

  it('keeps many callers apart on few connections', async () => {
    const seen = await Promise.all(
      Array.from({ length: 40 }, (_, index) =>
        db.api.transaction(callerOf(index % 2 ? a : b), (trx) =>
          trx.selectFrom('organizations').select('name').execute(),
        ),
      ),
    );
    seen.forEach((rows, index) => {
      expect(rows).toEqual([{ name: index % 2 ? 'A' : 'B' }]);
    });
  });

  it('is undone by a throw', async () => {
    await expect(
      db.api.transaction(callerOf(a), async (trx) => {
        await trx.updateTable('organizations').set({ name: 'Changed' }).execute();
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    const { name } = await db.api.transaction(callerOf(a), (trx) =>
      trx.selectFrom('organizations').select('name').executeTakeFirstOrThrow(),
    );
    expect(name).toBe('A');
  });

  it('changes nothing when it is read only', async () => {
    await expect(
      db.api.transaction(
        callerOf(a),
        (trx) => trx.updateTable('organizations').set({ name: 'X' }).execute(),
        {
          readOnly: true,
        },
      ),
    ).rejects.toThrow('read-only transaction');
  });

  it('has the time of the program’s clock', async () => {
    now = new Date('2027-01-13T10:30:00Z');
    const row = await db.api.transaction(callerOf(a), (trx) =>
      trx
        .updateTable('organizations')
        .set({ time_zone: 'Asia/Jerusalem' })
        .returningAll()
        .executeTakeFirstOrThrow(),
    );
    expect(row.created_at).toEqual(new Date('2027-01-12T09:00:00Z'));
    expect(row.updated_at).toEqual(now);
  });
});

describe('values', () => {
  it('arrive as the generated types say', async () => {
    const value = await db.api.transaction(callerOf(a), async (trx) => {
      const { rows } = await sql<
        Record<string, unknown>
      >`select 5000000000::bigint as big, array[1, null]::bigint[] as bigs,
        '2027-01-12'::date as day, array['2027-01-12']::date[] as days, '08:00'::time as "time",
        ${json([{ a: 1 }])} as list, '2027-01-12 09:00+00'::timestamptz as at`.execute(trx);
      return rows[0];
    });
    expect(value).toEqual({
      big: 5_000_000_000,
      bigs: [1, null],
      day: '2027-01-12',
      days: ['2027-01-12'],
      time: '08:00:00',
      list: [{ a: 1 }],
      at: new Date('2027-01-12T09:00:00Z'),
    });
  });

  it('refuse a bigint that a number cannot hold', async () => {
    await expect(
      db.api.transaction(callerOf(a), (trx) => sql`select 9007199254740993::bigint as big`.execute(trx)),
    ).rejects.toThrow('too large');
  });
});

describe('test databases', () => {
  it('sort text as production does, whatever the locale of the cluster', async () => {
    const { rows } = await withClient(db.url, (client) =>
      client.query("select word from unnest(array['cookie', 'Zustimmung', 'ähnlich']) word order by word"),
    );
    expect(rows.map(({ word }) => word)).toEqual(['Zustimmung', 'cookie', 'ähnlich']);
  });

  it('are made side by side, and leave nothing behind', async () => {
    const made = await Promise.all([1, 2, 3, 4].map(() => createTestDatabase()));
    expect(new Set(made.map(({ name }) => name)).size).toBe(4);
    await Promise.all(made.map((one) => one.drop()));
    const { rows } = await withClient(db.url, (client) =>
      client.query('select from pg_database where datname = any($1)', [made.map(({ name }) => name)]),
    );
    expect(rows).toHaveLength(0);
  });
});

describe('a refusal by a database policy', () => {
  const events = () =>
    db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('security_events')
        .select(['kind', 'org_id', 'identity_id', 'run_id'])
        .where('kind', '=', 'policy_refusal')
        .execute(),
    );

  it('reaches the caller, undoes everything, and is kept as a security event of theirs', async () => {
    const before = (await events()).length;
    const intoAnother = db.api.transaction(callerOf(a), async (trx) => {
      await trx.updateTable('organizations').set({ name: 'Renamed' }).where('id', '=', a.orgId).execute();
      await trx
        .insertInto('memberships')
        .values({ id: b.id('another'), org_id: b.orgId, identity_id: a.identityId, role: 'viewer' })
        .execute();
    });
    await expect(intoAnother).rejects.toMatchObject({ code: '42501' });
    expect((await events()).slice(before)).toEqual([
      { kind: 'policy_refusal', org_id: a.orgId, identity_id: a.identityId, run_id: null },
    ]);
    const { name } = await db.api.transaction(callerOf(a), (trx) =>
      trx.selectFrom('organizations').select('name').where('id', '=', a.orgId).executeTakeFirstOrThrow(),
    );
    expect(name).toBe('A');
  });

  it('is written for the admin app too, and for no other fault', async () => {
    const before = (await events()).length;
    const admin = { kind: 'person', app: 'admin', role: 'admin' } as const;
    await expect(
      db.admin.transaction(admin, (trx) => trx.selectFrom('mail_messages').selectAll().execute()),
    ).rejects.toMatchObject({ code: '42501' });
    expect((await events()).slice(before)).toMatchObject([{ org_id: null }]);
    await expect(
      db.api.transaction(callerOf(a), (trx) => sql`select 1 / 0`.execute(trx)),
    ).rejects.toMatchObject({ code: '22012' });
    expect(await events()).toHaveLength(before + 1);
  });
});
