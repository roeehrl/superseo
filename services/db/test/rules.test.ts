/**
 * Rules of the tables that no shape and no manifest shows: what a column refuses, what the platform alone may
 * write, and the functions of the sweep for the records that no organization's transaction can see.
 */
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Caller } from '../src/caller.ts';
import type { Trx } from '../src/database.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';
import { insertStatement, sampleWorld } from '../src/testing/sample.ts';
import { loadTenancyMap } from '../tenancy-map.ts';

const map = await loadTenancyMap();
const a = sampleWorld('a');
const b = sampleWorld('b');
type World = typeof a;
const callerOf = (world: World): Caller => ({
  kind: 'person',
  app: 'app',
  orgId: world.orgId,
  identityId: world.identityId,
});
const nobody: Caller = { kind: 'job', app: 'app' };
const REFUSED = { code: '42501' };

let db: TestDatabase;
/** The development superuser. It adds rows without the rows they point at, and past the triggers. */
let client: pg.Client;

const add = async (table: string, row: Record<string, unknown>, world: World = a) => {
  const { text, values } = insertStatement(table, { ...map.tables[table]?.sample(world), ...row });
  await client.query('set session_replication_role = replica');
  try {
    await client.query(text, values);
  } finally {
    await client.query('reset session_replication_role');
  }
};
const ask = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
const refusedBy = (constraint: string) => ({ constraint });
/** Calls a function of the sweep as the role that may call it. */
const sweep = (name: string, at: string) =>
  db.system.transaction(
    nobody,
    async (trx) =>
      (await sql<Record<string, unknown>>`select * from ${sql.raw(`app.${name}`)}(${at})`.execute(trx)).rows,
  );
const asApi = <Result>(caller: Caller, work: (trx: Trx) => Promise<Result>) =>
  db.api.transaction(caller, work);

beforeAll(async () => {
  db = await createTestDatabase();
  client = new pg.Client({ connectionString: db.url });
  await client.connect();
  for (const world of [a, b]) {
    await asApi(callerOf(world), async (trx) => {
      const email = `${world.index}@people.example`;
      await trx.insertInto('identities').values({ id: world.identityId, email, name: 'Dana' }).execute();
      await trx.insertInto('organizations').values({ id: world.orgId, name: 'Sample' }).execute();
      await trx
        .insertInto('memberships')
        .values({ id: world.membershipId, org_id: world.orgId, identity_id: world.identityId, role: 'owner' })
        .execute();
    });
  }
});
afterAll(async () => {
  await client?.end();
  await db?.drop();
});

describe('the ceiling of a new organization', () => {
  const start = async (world: World, values: Record<string, unknown> = {}) => {
    const row = await asApi(callerOf(world), (trx) =>
      trx
        .insertInto('org_settings')
        .values({ org_id: world.orgId, ...values })
        .returning(['level_ceiling', 'level_ceiling_overrides'])
        .executeTakeFirstOrThrow(),
    );
    return row;
  };

  it('is the platform’s, whatever the main app writes', async () => {
    expect(
      await start(a, { level_ceiling: 'full', level_ceiling_overrides: { shared_knowledge: 'full' } }),
    ).toEqual({ level_ceiling: 'summaries', level_ceiling_overrides: {} });
    await db.admin.transaction({ kind: 'person', app: 'admin' }, (trx) =>
      trx
        .insertInto('platform_settings')
        .values({ key: 'level.default', value: { default: 'outcomes', internal: 'read' } })
        .execute(),
    );
    expect(await start(b)).toMatchObject({ level_ceiling: 'read' });
  });

  it('cannot be reset by adding the settings again', async () => {
    await expect(asApi(callerOf(a), (trx) => trx.deleteFrom('org_settings').execute())).rejects.toMatchObject(
      REFUSED,
    );
  });

  it('goes with the organization, also when the main app deletes it', async () => {
    const gone = { ...sampleWorld('a', 'gone'), orgId: a.id('gone'), identityId: a.identityId };
    await asApi(callerOf(gone), async (trx) => {
      await trx.insertInto('organizations').values({ id: gone.orgId, name: 'Gone', plan: 'other' }).execute();
      const settings = await trx
        .insertInto('org_settings')
        .values({ org_id: gone.orgId })
        .returning('level_ceiling')
        .executeTakeFirstOrThrow();
      expect(settings.level_ceiling).toBe('outcomes');
      await trx.deleteFrom('organizations').where('id', '=', gone.orgId).execute();
    });
    expect(await ask('select from org_settings where org_id = $1', [gone.orgId])).toEqual([]);
  });
});

it('a week can be closed by a coding agent before the person opened it', async () => {
  const closed = { closed_at: a.at, closed_by: a.membershipId, closed_via_login_id: a.id('login') };
  await add('weekly_reviews', closed);
  await expect(
    add('weekly_reviews', { week_start: '2027-01-11', closed_by: a.membershipId }),
  ).rejects.toMatchObject(refusedBy('weekly_reviews_closed_check'));
});

it('a plan item names the version of the playbook row it cites', async () => {
  await add('plan_items', { playbook_key: 'store.test', playbook_row_version: 3 });
  await expect(add('plan_items', { playbook_key: 'store.test' })).rejects.toMatchObject(
    refusedBy('plan_items_playbook_row_check'),
  );
});

it('a prompt set gives single prompts more runs, in whole numbers', async () => {
  await add('prompt_sets', { version: 7, state: 'released', prompt_runs: { [a.id('prompt')]: 4 } });
  for (const runs of [0, 1.5, 'many', null]) {
    await expect(
      add('prompt_sets', { version: 8, state: 'released', prompt_runs: { [a.id('prompt')]: runs } }),
      String(runs),
    ).rejects.toMatchObject(refusedBy('prompt_sets_prompt_runs_count_check'));
  }
});

it('a pull request that a person opened is a placement by hand, with its number', async () => {
  const placement = { posted_by_kind: 'person', route: 'by_hand' };
  await add('placements', {
    ...placement,
    id: a.id('p1'),
    url: 'https://x.example/1',
    pr_number: 12,
    pr_state: 'open',
  });
  await expect(
    add('placements', { ...placement, id: a.id('p2'), url: 'https://x.example/2', pr_number: 12 }),
  ).rejects.toMatchObject(refusedBy('placements_pr_check'));
  await expect(
    add('placements', {
      id: a.id('p3'),
      url: 'https://x.example/3',
      posted_by_kind: 'platform',
      route: 'pull_request',
    }),
  ).rejects.toMatchObject(refusedBy('placements_pr_check'));
});

it('a run of a round is planned once, at whatever moment it is planned again', async () => {
  const row = map.tables.samples?.sample(a) ?? {};
  await add('samples', { sampled_at: '2027-01-12T09:00:00Z' });
  const { text, values } = insertStatement('samples', { ...row, sampled_at: '2027-01-12T09:05:00Z' });
  await expect(client.query(text, values)).rejects.toMatchObject({
    code: '23505',
    constraint: 'samples_run_key',
  });
});

describe('the rulebook', () => {
  const venue = async (network: string, community: string | null = null) => {
    const { rows } = await asApi(nobody, (trx) =>
      sql<{ id: string }>`select app.venue_provisional(${network}, ${community}) as id`.execute(trx),
    );
    return rows[0]?.id ?? '';
  };
  const eventsOf = (id: string) =>
    ask(
      `select org_id, name, state_after, caller_kind, identity_id from events where record_id = $1
       order by org_id nulls first, at`,
      [id],
    );

  it('checks a new place every 30 days', async () => {
    const id = await venue('forum');
    expect(
      await ask('select verify_every_days, post_route, verify_state from venues where id = $1', [id]),
    ).toEqual([{ verify_every_days: 30, post_route: 'by_hand', verify_state: 'unverified' }]);
  });

  it('gives a member one account on a network, and none on a community of it', async () => {
    const connect = (venue_id: string, handle: string) =>
      asApi(callerOf(a), (trx) =>
        trx
          .insertInto('accounts')
          .values({ org_id: a.orgId, venue_id, handle, owner_id: a.membershipId })
          .execute(),
      );
    const network = await venue('reddit');
    await connect(network, 'dana');
    await expect(connect(network, 'dana2')).rejects.toMatchObject(refusedBy('accounts_member_key'));
    await expect(connect(await venue('reddit', 'r/macapps'), 'dana2')).rejects.toMatchObject(
      refusedBy('accounts_venue_fkey'),
    );
  });

  it('marks an entry due when a member reports it, and tells each organization with a product there', async () => {
    const id = await venue('mastodon');
    await client.query(`update venues set verify_state = 'verified', last_verified_at = $2 where id = $1`, [
      id,
      a.at,
    ]);
    await add('product_venues', { venue_id: id }, b);
    const report = () =>
      asApi(callerOf(a), async (trx) => {
        const { rows } = await sql<{ done: boolean }>`select app.venue_mark_due(${id}) as done`.execute(trx);
        return rows[0]?.done;
      });
    expect(await report()).toBe(true);
    expect(await report()).toBe(false);
    expect(await ask('select due_at from venues where id = $1', [id])).toEqual([{ due_at: new Date(a.at) }]);
    const event = { name: 'venue.check_due', state_after: 'due' };
    expect(await eventsOf(id)).toEqual([
      { ...event, org_id: null, caller_kind: 'job', identity_id: null },
      ...[
        { ...event, org_id: a.orgId, caller_kind: 'person', identity_id: a.identityId },
        { ...event, org_id: b.orgId, caller_kind: 'job', identity_id: null },
      ].sort((x, y) => (x.org_id < y.org_id ? -1 : 1)),
    ]);
    // The 14 days count from the report, and not from the date of the next check.
    expect(await sweep('sweep_venues', '2027-01-26T08:59:00Z')).toEqual([]);
    expect(await sweep('sweep_venues', '2027-01-26T09:00:00Z')).toEqual([
      { venue_id: id, verify_state: 'unverified' },
    ]);
  });

  it('comes due by its date', async () => {
    const id = await venue('lobsters');
    await client.query(`update venues set verify_state = 'verified', last_verified_at = $2 where id = $1`, [
      id,
      a.at,
    ]);
    expect(await sweep('sweep_venues', '2027-02-11T08:59:00Z')).toEqual([]);
    expect(await sweep('sweep_venues', '2027-02-11T09:00:00Z')).toEqual([
      { venue_id: id, verify_state: 'due' },
    ]);
    expect(await eventsOf(id)).toMatchObject([{ org_id: null, name: 'venue.check_due' }]);
  });
});

it('the mark of an outside event is made once, and brought up to date', async () => {
  const save = (ends: string | null, database: 'api' | 'system') =>
    db[database].transaction(nobody, async (trx) => {
      const { rows } = await sql<{ id: string }>`select app.save_platform_annotation(
        'core_update', 'google_search_status', '', '2027-01-05', ${ends}, 'Sample') as id`.execute(trx);
      return rows[0]?.id;
    });
  const id = await save(null, 'system');
  expect(await save('2027-01-11', 'api')).toBe(id);
  const seen = await asApi(callerOf(a), (trx) =>
    trx.selectFrom('annotations').select(['id', 'ends_on']).execute(),
  );
  expect(seen).toEqual([{ id, ends_on: '2027-01-11' }]);
});

it('one open thread stands on a subject, and a need finds it whoever owns it', async () => {
  const open = (id: string, world: Record<string, unknown> = {}) =>
    add('chat_threads', { id: a.id(id), subject: 'price of Pad', opened_by_agent: true, ...world });
  await open('t1', { owner_identity_id: b.identityId });
  await expect(open('t2')).rejects.toMatchObject(refusedBy('chat_threads_subject_idx'));
  const find = (caller: Caller) =>
    asApi(
      caller,
      async (trx) => (await sql`select * from app.open_thread_on('price of Pad')`.execute(trx)).rows,
    );
  expect(await find(callerOf(a))).toEqual([{ thread_id: a.id('t1'), owner_identity_id: b.identityId }]);
  expect(await find(callerOf(b))).toEqual([]);
  await client.query('update chat_threads set archived_at = $1', [a.at]);
  await open('t2');
});

it('the platform’s decision on a shared lesson travels back to its organization alone', async () => {
  const ref = a.id('shared');
  await add('org_lessons', { id: a.id('lesson'), shared_ref: ref });
  await add('learning_proposals', { org_id: null, scope: 'platform', shared_ref: ref });
  const read = (world: World) =>
    asApi(
      callerOf(world),
      async (trx) => (await sql`select * from app.decisions_on_shared_lessons()`.execute(trx)).rows,
    );
  expect(await read(a)).toEqual([]);
  await client.query(
    `update learning_proposals set state = 'approved', decided_at = $2 where shared_ref = $1`,
    [ref, a.at],
  );
  expect(await read(a)).toEqual([
    { lesson_id: a.id('lesson'), decision: 'applied', decided_at: new Date(a.at) },
  ]);
  expect(await read(b)).toEqual([]);
});

it('an abuse flag is raised by the main app and changed by the admin app only', async () => {
  const raise = (bounces: number) =>
    asApi({ ...nobody, orgId: a.orgId }, async (trx) => {
      const { rows } = await sql<{ id: string }>`select app.raise_abuse_flag(
        'bounces', null, ${JSON.stringify({ bounces })}, '{"level": 3}') as id`.execute(trx);
      return rows[0]?.id;
    });
  const id = await raise(5);
  expect(await raise(9)).toBe(id);
  const seen = await asApi(callerOf(a), (trx) => trx.selectFrom('abuse_flags').select('counts').execute());
  expect(seen).toEqual([{ counts: { bounces: 9 } }]);
  await expect(asApi(callerOf(a), (trx) => trx.deleteFrom('abuse_flags').execute())).rejects.toMatchObject(
    REFUSED,
  );
});

describe('the sweep of what belongs to the platform', () => {
  it('ends an admin login that ran out, with its tokens and its event', async () => {
    const login = {
      org_id: null,
      server: 'admin',
      state: 'active',
      identity_id: a.identityId,
      level: 'read_only',
      approved_at: a.at,
    };
    await add('mcp_logins', { ...login, id: a.id('login'), expires_at: '2027-01-12T17:00:00Z' });
    await add('api_tokens', { org_id: null, server: 'admin', expires_at: '2027-01-12T18:00:00Z' });
    expect(await sweep('expire_admin_logins', '2027-01-12T16:59:00Z')).toEqual([{ expire_admin_logins: 0 }]);
    expect(await sweep('expire_admin_logins', '2027-01-12T17:00:00Z')).toEqual([{ expire_admin_logins: 1 }]);
    expect(await ask('select state from mcp_logins union all select state from api_tokens')).toEqual([
      { state: 'expired' },
      { state: 'expired' },
    ]);
    expect(await ask(`select org_id, state_after from events where name = 'login.expired'`)).toEqual([
      { org_id: null, state_after: 'expired' },
    ]);
    expect(await ask(`select outcome from audit_log where record_id = $1`, [a.id('login')])).toEqual([
      { outcome: 'ok' },
    ]);
  });

  it('ends a "View as" session after its 30 minutes, and the customer reads how long it was', async () => {
    await add('support_sessions', { id: a.id('view'), org_id: a.orgId, ends_at: '2027-01-12T09:30:00Z' });
    expect(await sweep('end_lapsed_support_sessions', '2027-01-12T09:30:00Z')).toEqual([
      { end_lapsed_support_sessions: 1 },
    ]);
    expect(await ask('select how_ended, ended_at from support_sessions')).toEqual([
      { how_ended: 'ran_out', ended_at: new Date('2027-01-12T09:30:00Z') },
    ]);
    const log = await asApi(callerOf(a), (trx) =>
      trx.selectFrom('access_log').select(['support_step', 'person_name', 'duration_seconds']).execute(),
    );
    expect(log).toEqual([{ support_step: 'ended', person_name: 'Dana', duration_seconds: 1800 }]);
  });

  it('expires a request that nobody answered, and a yes that was not used', async () => {
    const until = { expires_at: '2027-01-19T09:00:00Z' };
    await add('platform_approvals', { ...until, id: a.id('r1') });
    const yes = { state: 'approved', decided_by: a.identityId, decided_at: a.at };
    await add('platform_approvals', { ...until, ...yes, id: a.id('r2') });
    expect(await sweep('expire_platform_approvals', '2027-01-19T09:00:00Z')).toEqual([
      { expire_platform_approvals: 2 },
    ]);
    await expect(add('platform_approvals', { id: a.id('r3'), state: 'approved' })).rejects.toMatchObject(
      refusedBy('platform_approvals_decided_check'),
    );
  });
});

describe('the catalog of metrics', () => {
  it('is seeded, again and again, and takes an outcome of any type', async () => {
    const { default: seed } = await import('../seed/10_metric_defs.ts');
    const { metrics } = await import('@superseo/api-contract/manifest/metrics');
    for (const _ of [1, 2]) await db.owner.transaction(nobody, seed);
    expect(await ask('select count(*)::integer as n from metric_defs')).toEqual([{ n: metrics.length }]);

    const record = (metric_key: string) =>
      asApi(callerOf(a), (trx) =>
        trx
          .insertInto('metric_snapshots')
          .values({
            org_id: a.orgId,
            metric_key,
            source: 'person',
            day: '2027-01-11',
            time_zone: 'UTC',
            value: 1,
          })
          .returning('metric_def_key')
          .executeTakeFirstOrThrow(),
      );
    expect(await record('search.clicks')).toEqual({ metric_def_key: 'search.clicks' });
    expect(await record('outcome.demo')).toEqual({ metric_def_key: 'outcome.*' });
    await expect(record('search.unknown')).rejects.toMatchObject({ code: '23503' });
  });
});
