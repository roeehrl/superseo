/**
 * `app.assign_plan`, the one way onto a plan: chapter 20 (`plan.assign`), chapter 27 sections 18 and 22, D47. The main
 * role gets an organization on what the copy of the payment provider's state gives, and the admin role on any plan.
 */
import { sql } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Caller } from '../src/caller.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';

const org = '018f3c1e-0000-7000-8000-0000000000a1';
const other = '018f3c1e-0000-7000-8000-0000000000b1';
const inApp: Caller = { kind: 'job', app: 'app', orgId: org };
const REFUSED = { code: '42501' };

let db: TestDatabase;
let owner: pg.Pool;
beforeAll(async () => {
  db = await createTestDatabase();
  owner = db.pool('superseo_owner');
  await owner.query("insert into organizations (id, name) values ($1, 'Codonic'), ($2, 'Tidewater')", [
    org,
    other,
  ]);
  for (const [key, name] of [
    ['solo', 'Solo'],
    ['studio', 'Studio'],
  ]) {
    await owner.query('insert into platform_settings (key, value) values ($1, $2)', [
      `plan.${key}`,
      { name, is_offered: true },
    ]);
  }
  await owner.query(
    "insert into plan_limits (source, plan, key, value) values ('plan', 'solo', 'people', 3), ('plan', 'studio', 'people', 9)",
  );
});
afterAll(() => db?.drop());

const holds = (billing_state: object | null, more: { billing_change?: object; plan_ends_on?: string } = {}) =>
  owner.query(
    `update organizations set plan = 'solo', billing_state = $2, billing_change = $3, plan_ends_on = $4 where id = $1`,
    [org, billing_state, more.billing_change ?? null, more.plan_ends_on ?? null],
  );
const assign = (plan: string, role: 'api' | 'admin' = 'api', caller: Caller = inApp) =>
  db[role].transaction(caller, (trx) =>
    sql`select app.assign_plan(${plan}, ${['people']}::text[])`.execute(trx),
  );
const planOf = async (id: string) => {
  const { rows } = await owner.query(
    `select o.plan, o.plan_terms, o.plan_ends_on::text as ends_on,
      (select json_agg(json_build_object('plan', l.plan, 'value', l.value)) from plan_limits l
        where l.source = 'assigned' and l.org_id = o.id) as limits
      from organizations o where o.id = $1`,
    [id],
  );
  return rows[0];
};

beforeEach(async () => {
  await owner.query("delete from plan_limits where source = 'assigned'");
});

describe('the main role', () => {
  it('gets its organization on the plan that the copy gives, with its name and its limits', async () => {
    await holds({ gives: 'studio' }, { plan_ends_on: '2027-02-01' });
    await assign('studio');
    expect(await planOf(org)).toEqual({
      plan: 'studio',
      plan_terms: { name: 'Studio' },
      ends_on: '2027-02-01',
      limits: [{ plan: 'studio', value: 9 }],
    });
    expect(await planOf(other)).toMatchObject({ plan: 'internal', limits: null });
  });

  it.each([
    ['a plan that is offered, with no copy', null, {}, 'studio'],
    ['a plan that is offered, where the copy gives another', { gives: 'solo' }, {}, 'studio'],
    [
      'a plan that was approved',
      { gives: null },
      { billing_change: { to: { key: 'studio' }, state: 'to_pay' } },
      'studio',
    ],
    ['a plan that is paid for and was never saved, since it has no limits', { gives: 'huge' }, {}, 'huge'],
    ['Internal, with no copy', null, {}, 'internal'],
    [
      'Internal, with a cancelled plan that is past its last day',
      null,
      { plan_ends_on: '2020-01-01' },
      'internal',
    ],
    ['Internal, while the copy gives a plan', { gives: 'solo' }, {}, 'internal'],
  ])('is refused %s', async (_words, state, more, plan) => {
    await holds(state, more);
    await expect(assign(plan)).rejects.toMatchObject(REFUSED);
    expect(await planOf(org)).toMatchObject({ plan: 'solo', limits: null });
  });

  it.each([[{ gives: null }], [{ version: 3 }]])(
    'gets on Internal where the copy %j gives none',
    async (state) => {
      await holds(state);
      await assign('internal');
      expect(await planOf(org)).toMatchObject({ plan: 'internal', plan_terms: null });
    },
  );

  it('names the organization of the call, and is refused without one', async () => {
    await holds({ gives: 'studio' });
    await expect(assign('studio', 'api', { ...inApp, orgId: other })).rejects.toMatchObject(REFUSED);
    await expect(assign('studio', 'api', { kind: 'job', app: 'app' })).rejects.toMatchObject(REFUSED);
    expect(await planOf(org)).toMatchObject({ plan: 'solo' });
  });
});

it('the admin role assigns any plan, whatever the payment provider gives', async () => {
  const inAdmin: Caller = { kind: 'job', app: 'admin', orgId: org };
  for (const state of [null, { gives: 'solo' }]) {
    for (const plan of ['studio', 'internal']) {
      await holds(state);
      await assign(plan, 'admin', inAdmin);
      expect(await planOf(org)).toMatchObject({ plan });
    }
  }
});

it.each(['billing_state', 'billing_contact'])('%s is an object or empty', async (column) => {
  await expect(
    owner.query(`update organizations set ${column} = '[]'::jsonb where id = $1`, [org]),
  ).rejects.toMatchObject({ code: '23514', constraint: `organizations_${column}_check` });
});
