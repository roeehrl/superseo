import { codonic, createTestApp, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { createHealth, createModelLayer, providerLeft } from '@superseo/llm';
import { createTestIds } from '@superseo/testing';
import { buildModelCall } from '@superseo/testing/builders/knowledge_agents';
import { buildModelRoute } from '@superseo/testing/builders/mcp_events_platform';
import { createFakeModelProvider } from '@superseo/testing/fakes/model-provider';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const minute = 60_000;
const ago = (ms: number) => new Date(app.clock.now().getTime() - ms);
const list = async (as = app.staff.support) => (await as.ok('provider.list', {})).providers;
const one = async (key: 'anthropic' | 'gemini') => {
  const found = (await list()).find(({ provider }) => provider === key);
  if (found === undefined) throw new Error(`${key} is not listed`);
  return found;
};
/** What the job `provider.live_check` writes. */
const checked = (provider: string, ok: boolean, detail: string) =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .updateTable('ai_providers')
      .set({ checked_at: app.clock.now(), check_ok: ok, check_detail: detail, check_ms: 412 })
      .where('key', '=', provider)
      .execute(),
  );
const forgetCalls = () =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
    await trx.deleteFrom('model_calls').execute();
  });
/** No provider is left out of the platform that has an adapter, so one is taken away to be added. */
const withoutGemini = () =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
    const models = trx
      .selectFrom('models')
      .innerJoin('ai_providers', 'ai_providers.id', 'models.provider_id')
      .where('ai_providers.key', '=', 'gemini')
      .select('models.id');
    await trx.deleteFrom('prices').where('model_id', 'in', models).execute();
    await trx.deleteFrom('models').where('id', 'in', models).execute();
    await trx.deleteFrom('provider_keys').where('provider', '=', 'gemini').execute();
    await trx.deleteFrom('ai_providers').where('key', '=', 'gemini').execute();
  });

describe('provider.key_set', () => {
  test('stores the key, queues its check and shows neither', async () => {
    expect(await one('anthropic')).toMatchObject({ state: 'no_key', key: null, check: null });
    const answer = await app.staff.owner.call('provider.key_set', {
      provider: 'anthropic',
      key: ' sk-first-key-1234 ',
    });
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        state: 'not_checked',
        check: null,
        key: {
          set_at: app.clock.now().toISOString(),
          set_by: staff.owner.email,
          last_used_at: null,
          replace_by: '2027-04-12T09:00:00.000Z',
          is_due: false,
        },
      },
      show: { result: { screen: 'AdminAI' } },
    });
    expect(JSON.stringify(answer)).not.toContain('sk-first');
    expect(JSON.stringify(await app.audit('provider.key_set'))).not.toContain('sk-first');
    expect(app.fakes.jobs.of('provider.live_check').at(-1)).toMatchObject({
      payload: { provider: 'anthropic' },
    });
  });

  test('a new key makes the last check void', async () => {
    await checked('anthropic', false, 'The key is not accepted');
    expect(await one('anthropic')).toMatchObject({ state: 'check_failed', check: { ok: false, ms: 412 } });
    await app.staff.owner.ok('provider.key_set', { provider: 'anthropic', key: 'sk-second-key-1234' });
    expect(await one('anthropic')).toMatchObject({ state: 'not_checked', check: null });
    await checked('anthropic', true, 'The key is accepted');
    expect(await one('anthropic')).toMatchObject({ state: 'answering', check: { ok: true, ms: 412 } });
  });

  test('takes no key with a space in it, and none from anyone but the owner', async () => {
    expect(
      await app.staff.owner.refused('provider.key_set', { provider: 'anthropic', key: 'sk with a space' }),
    ).toMatchObject({ reason: 'invalid', field: 'key' });
    expect(
      await app.staff.admin.refused('provider.key_set', { provider: 'anthropic', key: 'sk-third-key-1234' }),
    ).toMatchObject({ reason: 'role' });
    expect(
      await app.staffAgent.administer.refused('provider.key_set', {
        provider: 'anthropic',
        key: 'sk-third-key-1234',
      }),
    ).toMatchObject({ reason: 'never' });
  });
});

describe('provider.list', () => {
  test('what a failed check said is text from outside', async () => {
    await checked('anthropic', false, 'invalid x-api-key');
    const answer = await app.staff.support.call('provider.list', {});
    expect(answer.outside).toMatchObject([{ from: 'Anthropic', text: 'invalid x-api-key' }]);
    expect(JSON.stringify('data' in answer ? answer.data : null)).not.toContain('invalid x-api-key');
    // An answer since then says more than the check.
    await buildModelCall(app.build, { org_id: codonic.id, provider: 'anthropic' });
    expect((await one('anthropic')).state).toBe('answering');
    await forgetCalls();
    await checked('anthropic', true, 'The key is accepted');
  });

  test('has the spend of everyone, the busiest minute and what is left', async () => {
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('ai_providers')
        .set({
          day_budget_micros: 15_000,
          month_budget_micros: 100_000,
          allowance_micros: 20_000,
          requests_per_minute: 50,
        })
        .where('key', '=', 'anthropic')
        .execute(),
    );
    const call = { provider: 'anthropic', input_tokens: 1000, cache_read_tokens: 500, output_tokens: 200 };
    const spend = [
      { org_id: codonic.id, cost_micros: 5000, created_at: ago(30 * minute) },
      { org_id: tidewater.id, cost_micros: 7000, created_at: ago(30 * minute) },
      { org_id: null, cost_micros: 1000, created_at: ago(10 * minute) },
      // Yesterday, in this month.
      { org_id: codonic.id, cost_micros: 40_000, created_at: ago(24 * 60 * minute) },
      // Last month.
      { org_id: codonic.id, cost_micros: 90_000, created_at: ago(20 * 24 * 60 * minute) },
    ];
    for (const row of spend) await buildModelCall(app.build, { ...call, ...row });
    expect(await one('anthropic')).toMatchObject({
      budget: {
        day: { budget_micros: 15_000, spent_micros: 13_000, left_micros: 2000 },
        month: { budget_micros: 100_000, spent_micros: 53_000, left_micros: 47_000 },
        allowance_micros: 20_000,
        // Both hold, so what is left is the smaller.
        left_micros: 2000,
      },
      today: {
        calls: 3,
        requests: { allowed: 50, peak: 2, peak_at: ago(30 * minute).toISOString() },
        input_tokens: { allowed: null, peak: 3000 },
        output_tokens: { allowed: null, peak: 400 },
      },
      tiers: ['most_capable', 'balanced', 'fast'],
    });
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('ai_providers')
        .set({ day_budget_micros: null })
        .where('key', '=', 'anthropic')
        .execute(),
    );
    expect((await one('anthropic')).budget).toMatchObject({
      day: { budget_micros: null, spent_micros: 13_000, left_micros: null },
      left_micros: 47_000,
    });
    await forgetCalls();
  });

  test('five failures in a minute mark a model down, and a refused key the provider', async () => {
    const { models } = await app.staff.support.ok('model.list', { provider: 'anthropic', tier: 'fast' });
    const model = models[0]?.model ?? '';
    const failed = { org_id: codonic.id, provider: 'anthropic', model };
    // The check that passed is older than all of them.
    await app.clock.advance(minute);
    for (let n = 1; n <= 5; n += 1) {
      await buildModelCall(app.build, { ...failed, outcome: 'overloaded', created_at: ago(n * 1000) });
    }
    const down = await app.staff.support.ok('provider.get', { provider: 'anthropic' });
    expect(down).toMatchObject({ state: 'answering', models_down: [model] });
    await buildModelCall(app.build, { ...failed, outcome: 'auth' });
    const all = await app.staff.support.ok('provider.get', { provider: 'anthropic' });
    expect(all.state).toBe('marked_down');
    expect(all.models_down).toHaveLength(3);
    // A minute later both serve again.
    await app.clock.advance(minute + 1);
    expect(await app.staff.support.ok('provider.get', { provider: 'anthropic' })).toMatchObject({
      state: 'answering',
      models_down: [],
    });
    await forgetCalls();
  });

  test('failures of a batch mark nothing down, as in the router', async () => {
    const { models } = await app.staff.support.ok('model.list', { provider: 'anthropic', tier: 'fast' });
    const failed = {
      org_id: codonic.id,
      provider: 'anthropic',
      model: models[0]?.model ?? '',
      is_batch: true,
    };
    for (let n = 1; n <= 5; n += 1) {
      await buildModelCall(app.build, { ...failed, outcome: 'overloaded', created_at: ago(n * 1000) });
    }
    await buildModelCall(app.build, { ...failed, outcome: 'auth' });
    expect(await app.staff.support.ok('provider.get', { provider: 'anthropic' })).toMatchObject({
      state: 'answering',
      models_down: [],
    });
    await forgetCalls();
  });

  test('a key is due after 90 days, and a provider that is off is off', async () => {
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('provider_keys')
        .set({ set_at: ago(91 * 24 * 60 * minute) })
        .where('provider', '=', 'anthropic')
        .execute(),
    );
    expect((await one('anthropic')).key).toMatchObject({ is_due: true });
    const set = (values: { is_enabled: boolean; at: Date | null; by: string | null; why: string | null }) =>
      app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        trx
          .updateTable('ai_providers')
          .set({
            is_enabled: values.is_enabled,
            disabled_at: values.at,
            disabled_by: values.by,
            disabled_reason: values.why,
          })
          .where('key', '=', 'anthropic')
          .execute(),
      );
    await set({ is_enabled: false, at: app.clock.now(), by: staff.owner.identityId, why: 'An outage' });
    expect(await one('anthropic')).toMatchObject({
      state: 'off',
      is_enabled: false,
      switched_off: { by: staff.owner.email, reason: 'An outage' },
    });
    await set({ is_enabled: true, at: null, by: null, why: null });
    expect((await one('anthropic')).switched_off).toBeNull();
  });

  test('says whether a second reader can run at all', async () => {
    const can = async () => (await app.staff.support.ok('provider.list', {})).second_reader_can_run;
    expect(await can()).toBe(false);
    await app.staff.owner.ok('provider.key_set', { provider: 'gemini', key: 'gm-first-key-1234' });
    expect(await can()).toBe(true);
    // A rejected key marks the provider down for a minute.
    await buildModelCall(app.build, { org_id: codonic.id, provider: 'gemini', outcome: 'auth' });
    expect(await can()).toBe(false);
    await forgetCalls();
    expect(await can()).toBe(true);
  });

  test('a check that failed is the state of the provider, and the router goes on calling it', async () => {
    const embed = async () =>
      (await app.staff.support.ok('model.task_list', {})).tasks.find(({ task }) => task === 'embed.text');
    await checked('gemini', false, 'overloaded');
    expect((await one('gemini')).state).toBe('check_failed');
    expect((await app.staff.support.ok('provider.list', {})).second_reader_can_run).toBe(true);
    expect(await embed()).toMatchObject({ is_served: true, route: { pairs: [{ skipped: null }] } });
    await checked('gemini', true, 'The key is accepted');

    // The router itself: a failed check marks nothing down.
    const health = createHealth(app.clock);
    const adapter = createFakeModelProvider({ id: 'gemini', clock: app.clock });
    adapter.setKeyAccepted(false);
    const layer = createModelLayer({
      database: app.owner,
      platform: null,
      providers: [adapter],
      clock: app.clock,
      ids: createTestIds(8),
      hooks: { budgetCrossed: async () => {}, alert: () => {}, queueShadow: null },
      health,
    });
    expect(await layer.check('gemini')).toMatchObject({ ok: false });
    expect(health.isDown({ provider: 'gemini', model: 'any-model' })).toBe(false);
  });
});

describe('provider.get', () => {
  test('has the models with their prices, and the routes that name it', async () => {
    const provider = await app.staff.support.ok('provider.get', { provider: 'gemini' });
    expect(provider.models.map(({ tier }) => tier)).toEqual([
      'most_capable',
      'balanced',
      'fast',
      'embedding',
    ]);
    expect(provider.models.every(({ has_price }) => has_price)).toBe(true);
    expect(provider.tasks).toContainEqual({ task: 'embed.text', place: 0, is_alone: true });
    expect(provider.routes.first + provider.routes.later).toBe(provider.tasks.length);
    expect(provider.routes.alone).toBe(provider.tasks.filter(({ is_alone }) => is_alone).length);
  });
});

describe('provider.add', () => {
  test('adds one that has an adapter, and it serves nothing yet', async () => {
    await withoutGemini();
    expect(await app.staff.support.refused('provider.get', { provider: 'gemini' })).toMatchObject({
      reason: 'not_found',
    });
    expect(
      await app.staff.owner.refused('provider.key_set', { provider: 'gemini', key: 'gm-first-key-1234' }),
    ).toMatchObject({ reason: 'not_found' });
    expect(await app.staff.admin.ok('provider.add', { provider: 'gemini' })).toMatchObject({
      provider: 'gemini',
      name: 'Gemini',
      state: 'no_key',
      tiers: [],
      budget: {
        day: { budget_micros: null, spent_micros: 0, left_micros: null },
        month: { budget_micros: null, spent_micros: 0, left_micros: null },
        left_micros: null,
      },
      routes: { own: 0, own_alone: 0 },
      added_at: app.clock.now().toISOString(),
    });
    expect(await app.staff.admin.refused('provider.add', { provider: 'gemini' })).toMatchObject({
      reason: 'state',
    });
    expect(await app.staff.admin.refused('provider.add', { provider: 'nobody' })).toMatchObject({
      reason: 'invalid',
      field: 'provider',
    });
  });

  test('takes a name', async () => {
    await withoutGemini();
    expect(
      await app.staff.admin.ok('provider.add', { provider: 'gemini', name: 'Gemini, paid tier' }),
    ).toMatchObject({ name: 'Gemini, paid tier' });
  });
});

describe('provider.check', () => {
  test('queues the check of a provider that has a key, also of one that is off', async () => {
    await withoutGemini();
    await app.staff.admin.ok('provider.add', { provider: 'gemini' });
    expect(await app.staff.admin.refused('provider.check', { provider: 'gemini' })).toMatchObject({
      reason: 'state',
      next: { operation: 'provider.key_set' },
    });
    await checked('anthropic', true, 'The key is accepted');
    const before = app.fakes.jobs.of('provider.live_check').length;
    // The last check stands until the new one is back.
    expect(await app.staff.admin.ok('provider.check', { provider: 'anthropic' })).toMatchObject({
      provider: 'anthropic',
      check: { ok: true },
    });
    await app.staff.owner.ok('provider.disable', { provider: 'anthropic', reason: 'An outage' });
    await app.staff.admin.ok('provider.check', { provider: 'anthropic' });
    await app.staff.owner.ok('provider.enable', { provider: 'anthropic' });
    const queued = app.fakes.jobs.of('provider.live_check').slice(before);
    expect(queued.length).toBeGreaterThan(0);
    for (const job of queued) {
      expect(job).toMatchObject({
        payload: { provider: 'anthropic' },
        key: 'provider.live_check:anthropic',
      });
    }
  });

  test('needs a provider that was added', async () => {
    await withoutGemini();
    const provider = 'gemini' as const;
    const reason = 'A test';
    const absent = { reason: 'not_found' };
    expect(await app.staff.admin.refused('provider.check', { provider })).toMatchObject(absent);
    for (const [operation, input] of [
      ['provider.budget_set', { provider, day_budget_micros: 1 }],
      ['provider.disable', { provider, reason }],
      ['provider.enable', { provider }],
    ] as const) {
      expect(await app.staff.owner.refused(operation, input)).toMatchObject(absent);
    }
  });
});

describe('provider.budget_set', () => {
  const provider = 'anthropic' as const;

  test('changes what it names, keeps the rest, and null takes a limit away', async () => {
    await buildModelCall(app.build, { org_id: null, provider, cost_micros: 2_000_000 });
    const set = await app.staff.owner.ok('provider.budget_set', {
      provider,
      day_budget_micros: 20_000_000,
      month_budget_micros: 500_000_000,
      allowance_micros: 100_000_000,
      requests_per_minute: 4000,
      input_tokens_per_minute: 400_000,
      output_tokens_per_minute: 80_000,
    });
    expect(set).toMatchObject({
      budget: {
        day: { budget_micros: 20_000_000, spent_micros: 2_000_000, left_micros: 18_000_000 },
        month: { budget_micros: 500_000_000, spent_micros: 2_000_000, left_micros: 498_000_000 },
        allowance_micros: 100_000_000,
        left_micros: 18_000_000,
      },
      today: {
        requests: { allowed: 4000 },
        input_tokens: { allowed: 400_000 },
        output_tokens: { allowed: 80_000 },
      },
    });
    const left = () =>
      app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) => providerLeft(trx, provider));
    expect(await left()).toBe(18_000_000);
    const less = await app.staff.owner.ok('provider.budget_set', {
      provider,
      day_budget_micros: null,
      allowance_micros: null,
      output_tokens_per_minute: null,
    });
    expect(less).toMatchObject({
      budget: {
        day: { budget_micros: null },
        month: { budget_micros: 500_000_000 },
        allowance_micros: null,
      },
      today: { requests: { allowed: 4000 }, output_tokens: { allowed: null } },
    });
    // The layer stops the platform's own calls at what is left of the other then.
    expect(await left()).toBe(498_000_000);
    expect((await app.audit('provider.budget_set')).at(-1)?.details).toMatchObject({
      before: { day_budget_micros: 20_000_000, allowance_micros: 100_000_000 },
      after: { day_budget_micros: null, allowance_micros: null },
    });
    // The same again changes nothing.
    expect(
      await app.staff.owner.ok('provider.budget_set', { provider, month_budget_micros: 500_000_000 }),
    ).toEqual(less);
  });

  test('says what is spent already, and whether calls would stop', async () => {
    const ask = async (budgets: { day_budget_micros?: number | null; month_budget_micros?: number | null }) =>
      JSON.stringify(
        await app.staff.owner.call('provider.budget_set', { provider, ...budgets }, { confirm: false }),
      );
    const enough = await ask({ day_budget_micros: 3_000_000 });
    expect(enough).toContain('$2.00 is spent in this day');
    expect(enough).toContain('$2.00 is spent in this month');
    expect(enough).not.toContain('stop at once');
    expect(await ask({ day_budget_micros: 1_000_000 })).toContain('stop at once');
    expect(await ask({ month_budget_micros: 1_000_000 })).toContain('stop at once');
    expect(await ask({ month_budget_micros: null })).toContain("no budget of the platform's own");
    expect((await one('anthropic')).budget.month.budget_micros).toBe(500_000_000);
    await forgetCalls();
  });

  test('refuses an allowance above the budget, and a call that names nothing', async () => {
    const refused = (input: { allowance_micros?: number }) =>
      app.staff.owner.refused('provider.budget_set', { provider, ...input });
    expect(await refused({ allowance_micros: 500_000_001 })).toMatchObject({ field: 'allowance_micros' });
    expect(await refused({})).toMatchObject({ field: 'day_budget_micros' });
  });
});

describe('provider.disable and provider.enable', () => {
  const provider = 'anthropic' as const;

  test('take a provider out of every route and put it back', async () => {
    const question = JSON.stringify(
      await app.staff.owner.call('provider.disable', { provider, reason: 'An outage' }, { confirm: false }),
    );
    expect(question).toContain('no second reader can agree');
    expect((await one('anthropic')).is_enabled).toBe(true);

    const off = await app.staff.owner.ok('provider.disable', { provider, reason: 'An outage' });
    const switched_off = { at: app.clock.now().toISOString(), by: staff.owner.email, reason: 'An outage' };
    expect(off).toMatchObject({ state: 'off', is_enabled: false, switched_off });
    expect((await app.audit('provider.disable')).at(-1)).toMatchObject({ reason: 'An outage' });
    // A second time keeps the first reason.
    const again = await app.staff.owner.ok('provider.disable', { provider, reason: 'Another reason' });
    expect(again).toMatchObject({ switched_off });
    const { tasks } = await app.staff.support.ok('model.task_list', {});
    const skipped = tasks
      .flatMap(({ route }) => route?.pairs ?? [])
      .filter((pair) => pair.provider === provider);
    expect(skipped.length).toBeGreaterThan(0);
    expect(skipped.every((pair) => pair.skipped === 'provider_off')).toBe(true);

    const on = await app.staff.owner.ok('provider.enable', { provider, reason: 'It answers again' });
    expect(on).toMatchObject({ is_enabled: true, switched_off: null });
    expect(await app.staff.owner.ok('provider.enable', { provider })).toEqual(on);
  });

  test('name the tasks that would wait', async () => {
    await withoutGemini();
    const said = JSON.stringify(
      await app.staff.owner.call('provider.disable', { provider, reason: 'A test' }, { confirm: false }),
    );
    const { tasks } = await app.staff.support.ok('provider.get', { provider });
    const alone = tasks.filter(({ is_alone }) => is_alone).map(({ task }) => task);
    for (const task of alone) expect(said).toContain(task);
    expect(said.includes('would wait')).toBe(alone.length > 0);
  });

  test('name the routes that organizations have of their own', async () => {
    const own = await buildModelRoute(app.build, {
      org_id: codonic.id,
      task: 'drafter.brief',
      version: 1,
      active: true,
      pairs: JSON.stringify([{ provider, model: 'only-one', settings: {} }]),
    });
    await buildModelRoute(app.build, {
      org_id: codonic.id,
      task: 'planner.plan',
      version: 1,
      active: true,
      pairs: JSON.stringify([
        { provider, model: 'one', settings: {} },
        { provider: 'gemini', model: 'two', settings: {} },
      ]),
    });
    expect((await one(provider)).routes).toMatchObject({ own: 2, own_alone: 1 });
    const said = JSON.stringify(
      await app.staff.owner.call('provider.disable', { provider, reason: 'A test' }, { confirm: false }),
    );
    expect(said).toContain('2 routes that organizations have of their own would skip its pairs too');
    expect(said).toContain('1 with no other provider would wait: drafter.brief');
    await switchedOff(true);
    expect(
      JSON.stringify(await app.staff.owner.call('provider.enable', { provider }, { confirm: false })),
    ).toContain('So would 2 routes that organizations have of their own');
    await switchedOff(false);
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx.updateTable('model_routes').set({ active: false }).where('id', '=', own.id).execute(),
    );
    expect((await one(provider)).routes).toMatchObject({ own: 1, own_alone: 0 });
  });

  test('are for the owner', async () => {
    expect(await app.staff.admin.refused('provider.disable', { provider, reason: 'A test' })).toMatchObject({
      reason: 'role',
    });
  });
});

let budget = 1_000_000;
const switchedOff = (is: boolean) =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .updateTable('ai_providers')
      .set(
        is
          ? {
              is_enabled: false,
              disabled_at: app.clock.now(),
              disabled_by: staff.owner.identityId,
              disabled_reason: 'A test',
            }
          : { is_enabled: true, disabled_at: null, disabled_by: null, disabled_reason: null },
      )
      .where('key', '=', 'anthropic')
      .execute(),
  );
conforms('admin', 'provider', () => app, {
  'provider.list': () => ({}),
  'provider.get': () => ({ provider: 'anthropic' }),
  'provider.add': async () => {
    await withoutGemini();
    return { provider: 'gemini' as const };
  },
  'provider.key_set': () => ({ provider: 'anthropic', key: 'sk-another-key-1234' }),
  'provider.check': () => ({ provider: 'anthropic' }),
  'provider.budget_set': () => {
    budget += 1;
    return { provider: 'anthropic', month_budget_micros: budget, allowance_micros: null };
  },
  'provider.disable': async () => {
    await switchedOff(false);
    return { provider: 'anthropic', reason: 'A test' };
  },
  'provider.enable': async () => {
    await switchedOff(true);
    return { provider: 'anthropic', reason: 'A test' };
  },
});
