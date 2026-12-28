import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import { modelSpendLimitKey } from '@superseo/api-contract/ops/main/budget';
import { buildPlanLimit, buildPlatformSetting } from '@superseo/testing/builders/mcp_events_platform';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  billingCatalogueKey,
  billingCatalogueSchema,
  billingStateSchema,
} from '../../../src/domain/controls/billing-shapes.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
const pool = () => app.database.pool('superseo_owner');

beforeAll(async () => {
  app = await createTestApp();
  const catalogue = billingCatalogueSchema.parse({
    environment: 'sandbox',
    product: 'superseo',
    version: 1,
    read_at: app.clock.now().toISOString(),
    cancel_url: 'https://sandbox.billing.office.codonic.dev/pay/cancel/superseo',
    plans: [
      {
        key: 'team',
        names: { en: 'Team' },
        archived: false,
        gives: 'team',
        prices: [
          {
            id: 'pr_team_us',
            seller: 'us-llc',
            amount_cents: 4900,
            currency: 'USD',
            per: 'month',
            tax: 'added',
          },
          {
            id: 'pr_team_il',
            seller: 'il-dealer',
            amount_cents: 17900,
            currency: 'ILS',
            per: 'month',
            tax: 'included',
          },
        ],
      },
      {
        key: 'team-2',
        names: { en: 'Team 2' },
        archived: false,
        gives: 'team-2',
        prices: [
          { id: 'pr_t2', seller: 'us-llc', amount_cents: 0, currency: 'USD', per: 'month', tax: null },
        ],
      },
    ],
  });
  await pool().query(
    `insert into platform_settings (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    [billingCatalogueKey, JSON.stringify(catalogue)],
  );
});
afterAll(() => app.close());

const limits = (some: Partial<Record<PlanLimitKey, number | null>> = {}) =>
  ({ ...Object.fromEntries(planLimits.map(({ key }) => [key, null])), ...some }) as Record<
    PlanLimitKey,
    number | null
  >;
const limitOf = (plan: { limits: { key: string; value: number | null }[] } | undefined, key: PlanLimitKey) =>
  plan?.limits.find((limit) => limit.key === key)?.value;
const plansOf = async () => (await app.staff.support.ok('plan.list', {})).plans;
const limitsOf = async (orgId: string) =>
  (
    await pool().query('select key, value, plan from plan_limits where source = $1 and org_id = $2', [
      'assigned',
      orgId,
    ])
  ).rows as { key: string; value: number | null; plan: string }[];

describe('plans', () => {
  test('Internal is there before anything was saved, and unsaved sold plans appear with changed_at null', async () => {
    const plans = await plansOf();
    expect(plans.find(({ key }) => key === 'internal')).toMatchObject({
      key: 'internal',
      name: 'Internal',
      prices: [],
      is_sold: false,
      organizations: 2,
      starting_level: 'summaries',
      is_offered: false,
      changed_by: null,
      changed_at: null,
    });
    expect(plans.find(({ key }) => key === 'team-2')).toMatchObject({
      key: 'team-2',
      name: 'Team 2',
      prices: [{ amount_cents: 0, currency: 'USD', per: 'month', tax: null }],
      is_sold: true,
      is_offered: false,
      changed_at: null,
    });
    expect(plans[0]?.limits.map(({ key }) => key)).toEqual(planLimits.map(({ key }) => key));
    expect(plans[0]?.limits.every(({ value }) => value === null)).toBe(true);
    expect(planLimits.map(({ key }) => key)).toContain(modelSpendLimitKey);
    expect(
      (await app.staff.scoped.ok('plan.list', {})).plans.find(({ key }) => key === 'internal'),
    ).toMatchObject({
      organizations: 1,
    });
  });

  test('plan.save makes a plan with its limits, exposes catalogue prices, and queues reads for waiting orgs', async () => {
    const waitingState = billingStateSchema.parse({
      environment: 'sandbox',
      customer_id: 'cus_wait',
      version: 1,
      deleted: false,
      gives: 'team',
      applied: null,
      access_until: null,
      subscription: null,
      grants: [],
      kept_at: app.clock.now().toISOString(),
      more: null,
    });
    await pool().query('update organizations set billing_state = $2 where id = $1', [
      tidewater.id,
      JSON.stringify(waitingState),
    ]);

    const input = {
      key: 'team',
      name: 'Team',
      limits: limits({ products: 5, model_spend_day: 20_000_000, runners: 0 }),
      is_offered: true,
    };
    const saved = await app.staff.admin.ok('plan.save', input);
    expect(saved).toMatchObject({
      key: 'team',
      name: 'Team',
      prices: [
        { amount_cents: 4900, currency: 'USD', per: 'month', tax: 'added' },
        { amount_cents: 17900, currency: 'ILS', per: 'month', tax: 'included' },
      ],
      is_sold: true,
      is_offered: true,
      organizations: 0,
      changed_by: staff.admin.email,
      changed_at: app.clock.now().toISOString(),
    });
    expect(limitOf(saved, 'products')).toBe(5);
    expect(limitOf(saved, 'runners')).toBe(0);
    expect(limitOf(saved, 'people')).toBeNull();
    expect((await plansOf()).find(({ key }) => key === 'team')).toEqual(saved);
    expect((await app.events(null)).at(-1)).toMatchObject({
      name: 'plan.save',
      record_kind: 'platform_setting',
    });
    expect((await app.audit('plan.save')).at(-1)).toMatchObject({
      details: {
        plan: 'team',
        made: true,
        organizations_that_keep_their_limits: 0,
        organizations_that_waited: 1,
      },
    });
    expect(app.fakes.jobs.of('billing.catalogue').at(-1)).toMatchObject({
      payload: {},
      key: 'billing.catalogue',
    });
    expect(app.fakes.jobs.of('billing.read').at(-1)).toMatchObject({
      payload: { org_id: tidewater.id },
      key: `billing.read:${tidewater.id}`,
    });

    await pool().query('update organizations set billing_state = null where id = $1', [tidewater.id]);

    const events = (await app.events(null)).length;
    await app.staff.admin.ok('plan.save', input);
    expect(await app.events(null)).toHaveLength(events);
    expect(await app.staff.admin.ok('plan.save', { ...input, name: 'Teams' })).toMatchObject({
      name: 'Teams',
    });
    expect(await app.events(null)).toHaveLength(events + 1);
  });

  test('those on a plan keep their limits when it changes', async () => {
    await app.staff.admin.ok('plan.save', {
      key: 'internal',
      name: 'Internal',
      limits: limits({ products: 3 }),
    });
    const kept = await limitsOf(codonic.id);
    expect(kept).toHaveLength(planLimits.length);
    expect(kept.every(({ value, plan }) => value === null && plan === 'internal')).toBe(true);
    expect((await app.audit('plan.save')).at(-1)).toMatchObject({
      details: { made: false, limits_changed: ['products'], organizations_that_keep_their_limits: 2 },
    });
    const mine = await app.as.owner.ok('billing.get', {});
    expect(mine.limits.find(({ key }) => key === 'products')?.value).toBeNull();

    await app.staff.admin.ok('plan.save', {
      key: 'internal',
      name: 'Internal',
      limits: limits({ products: 9 }),
    });
    expect((await limitsOf(tidewater.id)).find(({ key }) => key === 'products')?.value).toBeNull();
    expect(
      limitOf(
        (await plansOf()).find(({ key }) => key === 'internal'),
        'products',
      ),
    ).toBe(9);
  });

  test('the starting level is that of level.default, for the plan and else for all', async () => {
    const setting = await buildPlatformSetting(app.build, {
      key: 'level.default',
      value: JSON.stringify({ default: 'outcomes', internal: 'read' }),
    });
    await app.staff.admin.ok('plan.save', { key: 'solo', name: 'Solo', limits: limits() });
    const plans = await plansOf();
    expect(plans.find(({ key }) => key === 'internal')?.starting_level).toBe('read');
    expect(plans.find(({ key }) => key === 'solo')?.starting_level).toBe('outcomes');
    await pool().query('delete from platform_settings where id = $1', [setting.id]);
  });

  test('a plan that only has limits is shown by its key', async () => {
    await buildPlanLimit(app.build, { source: 'plan', plan: 'older', org_id: null, key: 'people', value: 4 });
    const older = (await plansOf()).find(({ key }) => key === 'older');
    expect(older).toMatchObject({ name: 'older', changed_at: null, is_sold: false, prices: [] });
    expect(limitOf(older, 'people')).toBe(4);
  });

  test('what is refused', async () => {
    const input = { key: 'other', name: 'Other', limits: limits() };
    const refused = (more: object) => app.staff.admin.refused('plan.save', { ...input, ...more });
    expect(await refused({ key: 'default' })).toMatchObject({ reason: 'invalid', field: 'key' });
    expect(await refused({ key: 'A plan' })).toMatchObject({ reason: 'invalid', field: 'key' });
    expect(await refused({ is_offered: true })).toMatchObject({
      reason: 'invalid',
      field: 'is_offered',
      next: { text: expect.stringContaining('NimerPay does not sell other') },
    });
    expect(await refused({ limits: limits({ people: -1 }) })).toMatchObject({ reason: 'invalid' });
    const { people: _people, ...fewer } = limits();
    expect(await refused({ limits: fewer })).toMatchObject({ reason: 'invalid' });
    expect(await app.staff.scoped.refused('plan.save', input)).toMatchObject({ reason: 'role' });
  });
});

describe('the plan of one organization', () => {
  const reason = 'They grew';
  const org_id = codonic.id;
  const say = async (name: 'plan.assign' | 'plan.limit_set', input: object) => {
    const answer = await app.staff.admin.call(name, input as never);
    return answer.status === 'needs_confirm' ? answer.would.what : JSON.stringify(answer);
  };
  const save = (key: string, some: Parameters<typeof limits>[0]) =>
    app.staff.admin.ok('plan.save', { key, name: key.toUpperCase(), limits: limits(some) });

  test('plan.assign without confirm leaves a row with reason null in the customer access log', async () => {
    await save('small', { people: 2, model_spend_day: 5_000_000, files_kept: 20 * 1024 ** 3 });
    await pool().query('delete from access_log where org_id = $1 and operation = $2', [
      org_id,
      'plan.assign',
    ]);
    const answer = await app.staff.admin.call('plan.assign', { org_id, plan: 'small', reason });
    expect(answer.status).toBe('needs_confirm');
    const { rows } = await pool().query(
      'select operation, reason from access_log where org_id = $1 and operation = $2',
      [org_id, 'plan.assign'],
    );
    expect(rows).toEqual([{ operation: 'plan.assign', reason: null }]);
  });

  test('plan.assign gives a copy of the limits, which the plan changes only when it is assigned again', async () => {
    await save('small', { people: 2, model_spend_day: 5_000_000, files_kept: 20 * 1024 ** 3 });
    const input = { org_id, plan: 'small', reason };
    const what = await say('plan.assign', input);
    expect(what).toContain('Codonic would go from Internal to SMALL.');
    expect(what).toContain('People: no limit to 2 (it uses 4 now).');
    expect(what).toContain('Model spend a day: no limit to $5.00.');
    expect(what).toContain('Files kept: no limit to 20 GB.');
    expect((await app.find('organizations', org_id))?.plan).toBe('internal');

    const set = await app.staff.admin.ok('plan.assign', input);
    expect(set).toMatchObject({ org_name: 'Codonic', plan: { key: 'small', name: 'SMALL', prices: [] } });
    expect(set.limits.find(({ key }) => key === 'people')).toMatchObject({
      value: 2,
      used: 4,
      state: 'over',
      set_by: 'plan',
      own: null,
    });
    expect(await limitsOf(org_id)).toHaveLength(planLimits.length);
    expect((await app.events()).at(-1)).toMatchObject({ name: 'plan.assign', record_kind: 'organization' });
    expect((await app.audit('plan.assign')).at(-1)).toMatchObject({
      reason,
      details: {
        before: 'internal',
        after: 'small',
        limits_changed: ['people', 'model_spend_day', 'files_kept'],
      },
    });
    const { rows } = await pool().query('select operation, reason from access_log where org_id = $1', [
      org_id,
    ]);
    expect(rows).toContainEqual({ operation: 'plan.assign', reason });
    expect((await app.as.admin.ok('billing.get', {})).plan.key).toBe('small');

    const events = (await app.events()).length;
    expect(await say('plan.assign', input)).toContain('is on SMALL already');
    await app.staff.admin.ok('plan.assign', input);
    expect(await app.events()).toHaveLength(events);
    await save('small', { people: 8 });
    const peopleLimit = async () => (await limitsOf(org_id)).find(({ key }) => key === 'people')?.value;
    expect(await peopleLimit()).toBe(2);
    expect(await say('plan.assign', input)).toContain('People: 2 to 8.');
    await app.staff.admin.ok('plan.assign', input);
    expect(await peopleLimit()).toBe(8);
    expect((await limitsOf(tidewater.id)).every(({ plan }) => plan === 'internal')).toBe(true);
  });

  test('those on a plan keep its name when it is saved again, until it is assigned again', async () => {
    const pro = (name: string) => app.staff.admin.ok('plan.save', { key: 'pro', name, limits: limits() });
    const input = { org_id, plan: 'pro', reason };
    const mine = async () => (await app.as.owner.ok('billing.get', {})).plan;
    await pro('Pro');
    await app.staff.admin.ok('plan.assign', input);
    await pro('Pro Plus');
    expect(await mine()).toMatchObject({ key: 'pro', name: 'Pro', prices: [] });

    expect(await say('plan.assign', input)).toContain('It is named "Pro", and would be named "Pro Plus".');
    const events = (await app.events()).length;
    expect((await app.staff.admin.ok('plan.assign', input)).plan).toEqual({
      key: 'pro',
      name: 'Pro Plus',
      prices: [],
    });
    expect(await app.events()).toHaveLength(events + 1);
    expect(await mine()).toMatchObject({ name: 'Pro Plus', prices: [] });
    expect(await say('plan.assign', input)).toContain('is on Pro Plus already');
    await app.staff.admin.ok('plan.assign', { ...input, plan: 'small' });
  });

  test('one that was never assigned its plan keeps what the plan was too', async () => {
    const theirs = async () => (await app.other.ok('billing.get', {})).plan;
    const before = await theirs();
    await pool().query('update organizations set plan_terms = null where id = $1', [tidewater.id]);
    await app.staff.admin.ok('plan.save', { key: 'internal', name: 'Inside', limits: limits() });
    expect((await app.audit('plan.save')).at(-1)).toMatchObject({
      details: { organizations_that_keep_their_name: 1 },
    });
    expect(await theirs()).toEqual(before);
    await expect(
      app.database.api.transaction(
        { kind: 'person', app: 'app', orgId: org_id, identityId: people.dana.identityId },
        (trx) => sql`select app.keep_plan_terms('internal', '{}'::jsonb)`.execute(trx),
      ),
    ).rejects.toThrow('permission denied');
    await app.staff.admin.ok('plan.save', { key: 'internal', name: 'Internal', limits: limits() });
  });

  test('plan.limit_set gives one of its own, above or below the plan, and takes it away', async () => {
    const input = { org_id, key: 'people' as const, reason };
    expect(await say('plan.limit_set', { ...input, value: 3 })).toBe(
      'People of Codonic would go from 8 to 3. Its plan gives 8. It uses 4 now. It uses more than that now: what is there stays, and more is refused.',
    );
    expect(await app.staff.admin.ok('plan.limit_set', { ...input, value: 3 })).toEqual({
      org_id,
      org_name: 'Codonic',
      limit: {
        key: 'people',
        name: 'People',
        counts: 'Members today',
        unit: 'count',
        value: 3,
        plan_value: 8,
        set_by: 'own',
        used: 4,
        state: 'over',
        own: { set_by: staff.admin.email, set_at: app.clock.now().toISOString(), reason },
      },
    });
    expect((await app.audit('plan.limit_set')).at(-1)).toMatchObject({
      reason,
      details: { limit: 'people', before: 8, after: 3, set_by: 'own' },
    });
    const events = (await app.events()).length;
    expect(await say('plan.limit_set', { ...input, value: 3 })).toContain('already');
    const again = await app.staff.admin.ok('plan.limit_set', { ...input, value: 3, reason: 'Again' });
    expect(again.limit.own?.reason).toBe(reason);
    expect(await app.events()).toHaveLength(events);

    expect((await app.staff.admin.ok('plan.limit_set', { ...input, value: null })).limit).toMatchObject({
      value: null,
      set_by: 'own',
      state: 'open',
    });
    expect(await say('plan.assign', { org_id, plan: 'internal', reason })).toContain(
      'One limit of its own stays.',
    );

    expect(await say('plan.limit_set', { ...input, value: 'plan' })).toContain('to 8, as its plan has it.');
    expect((await app.staff.admin.ok('plan.limit_set', { ...input, value: 'plan' })).limit).toMatchObject({
      value: 8,
      set_by: 'plan',
      own: null,
    });
    expect(await say('plan.limit_set', { ...input, value: 'plan' })).toContain(
      'the limit of its plan already',
    );
  });

  test('a customer that pays NimerPay goes on paying when another plan is assigned', async () => {
    const state = billingStateSchema.parse({
      environment: 'sandbox',
      customer_id: 'cus_1',
      version: 1,
      deleted: false,
      gives: 'team',
      applied: 'team',
      access_until: '2027-02-12T09:00:00.000Z',
      subscription: null,
      grants: [],
      kept_at: app.clock.now().toISOString(),
      more: null,
    });
    await pool().query('update organizations set billing_state = $2 where id = $1', [
      org_id,
      JSON.stringify(state),
    ]);
    expect(await say('plan.assign', { org_id, plan: 'internal', reason })).toContain(
      'It pays NimerPay for Teams, and goes on paying.',
    );
    await pool().query('update organizations set billing_state = null where id = $1', [org_id]);
  });

  test('showPlans marks is_sold false when sold.gives does not match plan.key', async () => {
    const existing = await pool().query('select value from platform_settings where key = $1', [
      billingCatalogueKey,
    ]);
    const mismatched = {
      ...existing.rows[0].value,
      plans: [
        ...existing.rows[0].value.plans,
        {
          key: 'bad_grant',
          names: { en: 'Bad Grant' },
          archived: false,
          gives: 'team',
          prices: [
            {
              id: 'pr_bg',
              seller: 'us-llc',
              amount_cents: 2900,
              currency: 'USD',
              per: 'month',
              tax: 'added',
            },
          ],
        },
      ],
    };
    await pool().query('update platform_settings set value = $2 where key = $1', [
      billingCatalogueKey,
      JSON.stringify(mismatched),
    ]);
    try {
      const plans = await plansOf();
      expect(plans.find(({ key }) => key === 'bad_grant')?.is_sold).toBe(false);
    } finally {
      await pool().query('update platform_settings set value = $2 where key = $1', [
        billingCatalogueKey,
        JSON.stringify(existing.rows[0].value),
      ]);
    }
  });

  test('what is refused for one organization', async () => {
    const { admin, scoped } = app.staff;
    const assign = { org_id, plan: 'small', reason };
    expect(await admin.refused('plan.assign', { ...assign, plan: 'nothing' })).toMatchObject({
      reason: 'invalid',
      field: 'plan',
    });
    expect(
      await admin.refused('plan.assign', { ...assign, org_id: '00000000-0000-4000-8000-000000000000' }),
    ).toMatchObject({
      reason: 'not_found',
    });
    expect(await scoped.refused('plan.assign', assign)).toMatchObject({ reason: 'role' });
    const limit = { org_id, key: 'people' as const, value: 1, reason };
    expect(await admin.refused('plan.limit_set', { ...limit, value: -1 })).toMatchObject({ field: 'value' });
    expect(await admin.refused('plan.limit_set', { ...limit, key: 'seats' as 'people' })).toMatchObject({
      field: 'key',
    });
    expect(await admin.refused('plan.limit_set', { ...limit, reason: '' })).toMatchObject({
      field: 'reason',
    });
  });
});

let made = 0;
conforms('admin', 'plan', () => app, {
  'plan.list': () => ({}),
  'plan.save': () => {
    made += 1;
    return { key: `plan_${made}`, name: `Plan ${made}`, limits: limits({ products: made }) };
  },
  'plan.assign': async (app) => {
    made += 1;
    const key = `plan_${made}`;
    await app.staff.admin.ok('plan.save', { key, name: key, limits: limits() });
    return { org_id: codonic.id, plan: key, reason: 'They asked for it' };
  },
  'plan.limit_set': () => {
    made += 1;
    return { org_id: codonic.id, key: 'runners', value: made, reason: 'They asked for it' };
  },
});
