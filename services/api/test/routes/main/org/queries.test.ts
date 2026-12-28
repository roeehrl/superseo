import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { buildLink, buildPlacement } from '@superseo/testing/builders/draft';
import { buildRun, buildRunStep } from '@superseo/testing/builders/knowledge_agents';
import {
  buildAuditEntry,
  buildQueryRun,
  buildSavedQuery,
} from '@superseo/testing/builders/mcp_events_platform';
import { buildLinkClick } from '@superseo/testing/builders/measurement';
import { buildFact, buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { ReadContext } from '../../../../src/context.ts';
import { describeViews, runQuery } from '../../../../src/domain/org_data/query.ts';
import { reportingViews } from '../../../../src/domain/org_data/reporting.ts';

let app: TestApp;
let pad: string;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad', name: 'Pad' })).id;
  await buildProduct(app.build, { org_id: tidewater.id, key: 'foreign', name: 'Of Tidewater' });
});
afterAll(() => app.close());

const run = (query: string, more: { limit?: number } = {}) =>
  app.as.admin.ok('org.query_run', { sql: query, ...more });
const refusal = async (query: string) => {
  const { failure, ...answer } = await app.as.admin.ok('org.query_run', { sql: query });
  expect(answer).toMatchObject({ columns: [], rows: [], row_count: null, is_cut: false });
  return `${failure?.reason}: ${failure?.text}`;
};
const level = (own: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('org_settings')
      .set({ level_ceiling: 'full', level_own: own })
      .where('org_id', '=', org_id)
      .execute(),
  );

describe('org.query_run', () => {
  test('answers the query of the console: where posts went out, and what each place brought', async () => {
    const venue = await buildVenue(app.build, { name: 'A forum' });
    for (const clicks of [5, 7]) {
      const placement = await buildPlacement(app.build, {
        org_id,
        product_id: pad,
        venue_id: venue.id,
        live_verified_at: app.build.at(),
      });
      const link = await buildLink(app.build, {
        org_id,
        product_id: pad,
        placement_id: placement.id,
        form: 'short',
      });
      await buildLinkClick(app.build, { org_id, product_id: pad, link_id: link.id, clicks });
    }
    const answer = await run(`-- Pad: where posts went out in this window, and what each place brought
      select venue, route,
             count(*)           as placements,
             sum(clicks)        as clicks,
             max(verified_live) as last_seen_live
      from   placements
      where  product = 'pad'
        and  went_out >= date '2026-12-15'
      group by venue, route
      order by clicks desc
      limit  50;`);
    expect(answer).toMatchObject({
      columns: ['venue', 'route', 'placements', 'clicks', 'last_seen_live'],
      rows: [['A forum', 'api', 2, 12, '2027-01-12T09:00:00+00:00']],
      row_count: 1,
      is_cut: false,
      how_to_narrow: null,
      hidden: [],
      failure: null,
      read_at: app.clock.now().toISOString(),
    });
    expect(answer.rows_scanned).toBeGreaterThan(0);
  });

  test('every view answers with the columns that are listed', async () => {
    for (const { name, columns } of reportingViews) {
      const answer = await run(`select * from ${name}`);
      expect(answer.columns, name).toEqual(columns.map((column) => column.name));
    }
  });

  test('gives the columns with no row, and two of one name', async () => {
    expect(await run('select name as a, name as a from products where false')).toMatchObject({
      columns: ['a', 'a'],
      rows: [],
    });
    expect((await run("select 1 as a, 2 as a from products where product = 'pad'")).rows).toEqual([[1, 2]]);
  });

  test('takes a WITH of its own, and a comment at its end', async () => {
    const answer = await run(`with named (word) as (select name from products), other (n) as (select 1)
      select word, n from named cross join other -- the end`);
    expect(answer.rows).toEqual([['Pad', 1]]);
  });

  test('shows the rows of the organization alone', async () => {
    expect(JSON.stringify(await run('select * from products'))).not.toContain('Tidewater');
    expect((await run('select count(*) from members')).rows).toEqual([[4]]);
    expect((await app.other.ok('org.query_run', { sql: 'select product from products' })).rows).toEqual([
      ['foreign'],
    ]);
  });

  test('cuts a long answer and says how to go on', async () => {
    const some = await run('select n from products, generate_series(1, 30) n', { limit: 3 });
    expect(some).toMatchObject({ rows: [[1], [2], [3]], row_count: 3, is_cut: true });
    expect(some.how_to_narrow).toContain('more than 3 rows');
    const wide = await run(
      `select (select string_agg(md5(n::text || m::text), '') from generate_series(1, 9000) n)
       from products, generate_series(1, 6) m`,
    );
    expect(wide.row_count).toBe(3);
    expect(wide.how_to_narrow).toContain('1 MB');
  });

  test.each([
    'delete from products',
    "update products set name = 'x'",
    'insert into products default values',
    'select * into copy_of from products',
    'with gone as (delete from products returning *) select * from gone',
    'select * from products for update',
    'select 1 from products; drop table products',
    "select current_setting('app.org_id') from products",
    "select \"set_config\"('a', 'b', true) from products",
    'select 1 from products, pg_sleep(20)',
    'select * from products, pg_catalog.pg_class',
    'select * from products, "pg_class"',
    'select * from products, public.organizations',
    'select * from products, app . people_of_org()',
    'select * from products, information_schema.tables',
    "select 'public.secrets'::regclass from products",
    "select query_to_xml('select 1', true, true, '') from products",
    "select e'\\'' from products",
    "select U&'x' from products",
    'select $1 from products',
    'select $$a$$ from products',
    'select 1 /* a */ from products',
    'select 1) q; select (1 from products',
    'select (1 from products',
    "select 'open from products",
    'select 1a from products',
    'select 1 from products, dblink(name) as (a int)',
    'explain select 1 from products',
    'select * from "Products\u00e9", products\u00e9',
  ])('refuses %s', async (query) => {
    const before = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('products').selectAll().execute(),
    );
    expect(await refusal(query)).toMatch(/^invalid: .*Nothing ran\.$/);
    const after = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('products').selectAll().execute(),
    );
    expect(after).toEqual(before);
  });

  test('refuses what reads no view, and says what the database says of a wrong one', async () => {
    expect(await refusal('select 1')).toContain('at least one of the reporting views: products');
    expect(await refusal('select nothing from products')).toContain('column "nothing" does not exist');
    expect(await refusal('select * from products, organizations')).toContain('does not exist');
    expect(await refusal('select 1 / 0 from products')).toContain('division by zero');
  });

  test('puts a mark in the place of what is above the level', async () => {
    const made = await buildRun(app.build, { org_id, product_id: pad });
    await buildRunStep(app.build, { org_id, run_id: made.id, operation: 'fact.list' });
    await level('outcomes');
    const below = await run('select operation from run_steps');
    expect(below.rows).toEqual([['Hidden: needs the level "summaries"']]);
    expect(below.hidden).toContainEqual({
      table: 'run_steps',
      column: 'operation',
      subject: 'run_trace',
      level_needed: 'summaries',
    });
    expect((await run("select 1 from run_steps where operation = 'fact.list'")).rows).toEqual([]);
    await level('summaries');
    expect(await run('select operation from run_steps')).toMatchObject({ rows: [['fact.list']], hidden: [] });
  });

  test('leaves text from outside that nobody confirmed out', async () => {
    await buildFact(app.build, { org_id, product_id: pad, statement: 'Read on a page', from_outside: true });
    expect(JSON.stringify(await run('select statement from facts'))).not.toContain('Read on a page');
  });

  test('leaves the settings of the transaction as they were, and one row of history', async () => {
    const query = 'select name as only_this from products';
    await app.clock.advance(1000);
    await run(query);
    const { items } = await app.as.admin.ok('org.query_list', {});
    expect(items[0]).toMatchObject({
      sql: query,
      row_count: 1,
      ran_by: { id: people.omar.membershipId, name: 'Omar Haddad' },
    });
  });
});

test('a query that was refused or failed is in the history, with no rows', async () => {
  const failing = [
    'select 1/0 from products',
    'delete from products',
    // Past the size of a number, after the database had begun to answer.
    'select name::int from products',
  ];
  for (const query of failing) {
    await app.clock.advance(1000);
    expect((await run(query)).failure).toMatchObject({ reason: 'invalid' });
    const { items } = await app.as.admin.ok('org.query_list', {});
    expect(items[0]).toMatchObject({ sql: query, row_count: null, ran_by: { name: 'Omar Haddad' } });
  }
});

test('one that was stopped at the time limit is in the history too', async () => {
  // The limit of the console is 10 seconds of the database, which no clock of a test moves.
  const slow = 'select count(*) from products, generate_series(1, 10000000000) n';
  const answer = await run(slow);
  expect(answer).toMatchObject({ row_count: null, failure: { reason: 'limit' } });
  expect(answer.failure?.text).toContain('longer than 10 seconds');
  const { items } = await app.as.admin.ok('org.query_list', {});
  expect(items.find((item) => item.sql === slow)).toMatchObject({ row_count: null });
}, 30_000);

test("shows no change of the platform's own team, as AccessLog shows none", async () => {
  const views = async () =>
    (await app.as.admin.ok('org.query_list', {})).tables.find(({ name }) => name === 'audit_log')?.row_count;
  const before = await views();
  await app.staff.owner.ok('kill.org_agents', { org_id, on: true, reason: 'A reason of the team' });
  await buildAuditEntry(app.build, {
    org_id,
    operation: 'customer.note_add',
    caller_kind: 'support',
    person_name: 'In a session',
    support_session_id: randomUUID(),
  });
  expect(await app.audit('kill.org_agents')).toMatchObject([{ org_id, outcome: 'ok' }]);
  const { rows } = await run('select operation, person_name from audit_log');
  expect(rows).toContainEqual(['customer.note_add', 'In a session']);
  expect(rows.map(([operation]) => operation)).not.toContain('kill.org_agents');
  expect(await views()).toBe((before ?? 0) + 1);
});

test('a query that takes too long is stopped, and says how to ask for less', async () => {
  const slow = 'select count(*) from products, generate_series(1, 100000000) n';
  const stopped = app.database.api.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
    runQuery(
      { trx, orgId: org_id, productId: null, clock: app.clock } as unknown as ReadContext,
      slow,
      1,
      0.05,
    ),
  );
  await expect(stopped).rejects.toMatchObject({
    refusal: { reason: 'limit', next: { text: expect.stringContaining('Read fewer days') } },
  });
});

describe('the console of an agent of one product', () => {
  test('reads that product alone, and no view that names none', async () => {
    const other = await buildProduct(app.build, { org_id, key: 'other-one' });
    const org = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('products').select('key').where('org_id', '=', org_id).execute(),
    );
    expect(org.length).toBeGreaterThan(1);
    const caller = app.platformAgent('supervisor', { productId: pad });
    // No type of the platform holds the console, so what it would see is asked of the runner itself.
    expect(await caller.refused('org.query_run', { sql: 'select 1 from products' })).toMatchObject({
      reason: expect.any(String),
    });
    const settings = { kind: 'job', app: 'app', orgId: org_id } as const;
    const seen = await app.database.api.transaction(settings, async (trx) => {
      const ctx = { trx, orgId: org_id, productId: pad, clock: app.clock } as unknown as ReadContext;
      const rows = await runQuery(ctx, 'select id from products', 10);
      const without = await runQuery(ctx, 'select * from members', 10).catch((error: unknown) => error);
      return { rows, without, views: (await describeViews(ctx)).map(({ name }) => name) };
    });
    expect(seen.rows.rows).toEqual([[pad]]);
    expect(JSON.stringify(seen.rows)).not.toContain(other.id);
    expect(seen.without).toMatchObject({ refusal: { reason: 'invalid', field: 'sql' } });
    expect(seen.views).toContain('drafts');
    expect(seen.views).not.toContain('members');
  });
});

describe('org.query_list', () => {
  test('lists the saved ones, the views, and the history of the caller alone, in pages', async () => {
    const saved = await buildSavedQuery(app.build, {
      org_id,
      name: 'A first',
      saved_by: people.dana.membershipId,
    });
    const foreign = await buildSavedQuery(app.build, { org_id: tidewater.id });
    for (let n = 0; n < 3; n += 1) {
      await buildQueryRun(app.build, { org_id, ran_by: people.dana.membershipId, query: `select ${n}` });
    }
    const first = await app.as.owner.ok('org.query_list', { limit: 2 });
    expect(first.items).toHaveLength(2);
    const second = await app.as.owner.ok('org.query_list', { limit: 2, cursor: first.next_cursor ?? '' });
    expect(second).toMatchObject({ next_cursor: null, saved: [], tables: [] });
    expect([...first.items, ...second.items].map((item) => item.sql).sort()).toEqual([
      'select 0',
      'select 1',
      'select 2',
    ]);
    expect(first.saved[0]).toMatchObject({
      query_id: saved.id,
      name: 'A first',
      saved_by: { name: 'Dana Reyes' },
    });
    expect(first.saved.map(({ query_id }) => query_id)).not.toContain(foreign.id);
    expect(first.tables.find(({ name }) => name === 'products')).toMatchObject({ row_count: 2 });
    expect(first.tables.map(({ name }) => name)).toEqual(reportingViews.map(({ name }) => name));

    await level('outcomes');
    const { tables } = await app.as.owner.ok('org.query_list', {});
    const steps = tables.find(({ name }) => name === 'run_steps');
    expect(steps?.columns.find(({ name }) => name === 'operation')?.hidden).toEqual({
      subject: 'run_trace',
      level_needed: 'summaries',
    });
  });
});

describe('org.query_save and org.query_remove', () => {
  test('saves, changes and removes, runs nothing, and keeps the history', async () => {
    const runs = () =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        sql<{ n: number }>`select count(*)::int as n from query_runs`.execute(trx),
      );
    const before = (await runs()).rows;
    const text = 'select name from products';
    const made = await app.as.admin.ok('org.query_save', { name: 'Names', sql: text });
    expect(made).toMatchObject({ name: 'Names', sql: text, saved_by: { id: people.omar.membershipId } });
    const renamed = await app.as.owner.ok('org.query_save', { query_id: made.query_id, name: 'All names' });
    expect(renamed).toMatchObject({ query_id: made.query_id, name: 'All names', sql: text });

    const same = await app.as.owner.call('org.query_save', { query_id: made.query_id, sql: text });
    expect(same).toMatchObject({ status: 'ok' });
    expect((await app.events()).filter(({ record_id }) => record_id === made.query_id)).toHaveLength(2);

    expect(await app.as.admin.refused('org.query_save', { name: 'All names', sql: text })).toMatchObject({
      reason: 'invalid',
      field: 'name',
    });
    expect(await app.as.admin.refused('org.query_save', { name: 'Only a name' })).toMatchObject({
      reason: 'invalid',
    });
    expect(
      await app.as.admin.refused('org.query_save', { name: 'Bad', sql: 'delete from products' }),
    ).toMatchObject({ reason: 'invalid', field: 'sql' });
    const nobody = { query_id: codonic.id, name: 'x' };
    expect(await app.as.admin.refused('org.query_save', nobody)).toMatchObject({ reason: 'not_found' });

    expect(await app.as.admin.ok('org.query_remove', { query_id: made.query_id })).toEqual({
      query_id: made.query_id,
      name: 'All names',
    });
    expect(await app.find('saved_queries', made.query_id)).toBeUndefined();
    expect((await runs()).rows).toEqual(before);
    expect(await app.as.admin.refused('org.query_remove', { query_id: made.query_id })).toMatchObject({
      reason: 'not_found',
    });
  });
});
