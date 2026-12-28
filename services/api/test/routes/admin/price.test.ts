import { codonic, createTestApp, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { buildModelCall } from '@superseo/testing/builders/knowledge_agents';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let model: string;
beforeAll(async () => {
  app = await createTestApp();
  const { models } = await app.staff.support.ok('model.list', { provider: 'anthropic', tier: 'balanced' });
  model = models[0]?.model ?? '';
});
afterAll(() => app.close());

const input = () => ({ provider: 'anthropic' as const, model, token_kind: 'input' as const });
const inputPrices = async (state?: 'replaced') => {
  const { items } = await app.staff.support.ok('price.list', { ...input(), ...(state ? { state } : {}) });
  return items.filter(({ is_batch }) => !is_batch);
};

describe('price.set', () => {
  test('a price that is still to come changes nothing of the ledger', async () => {
    const before = app.fakes.jobs.of('price.recompute').length;
    const answer = await app.staff.admin.ok('price.set', {
      ...input(),
      price_per_million_micros: 2_500_000,
      starts_on: '2027-02-01',
    });
    expect(answer).toMatchObject({
      price: {
        ...input(),
        tier: 'balanced',
        is_batch: false,
        from_input_tokens: 0,
        price_per_million_micros: 2_500_000,
        starts_on: '2027-02-01',
        state: 'coming',
        ends_on: null,
        set_by: staff.admin.email,
        set_at: app.clock.now().toISOString(),
      },
      replaced_id: null,
      recomputes: null,
    });
    expect(app.fakes.jobs.of('price.recompute')).toHaveLength(before);
    expect(await inputPrices()).toMatchObject([
      { state: 'coming', starts_on: '2027-02-01' },
      { state: 'current', starts_on: '2026-01-01', ends_on: '2027-01-31', set_by: null },
    ]);
  });

  test('one that has begun has the ledger computed again from its day', async () => {
    const at = (day: string) => new Date(`${day}T10:00:00Z`);
    const call = { provider: 'anthropic', model };
    await buildModelCall(app.build, { ...call, org_id: codonic.id, created_at: at('2027-01-09') });
    await buildModelCall(app.build, { ...call, org_id: codonic.id, created_at: at('2027-01-10') });
    await buildModelCall(app.build, { ...call, org_id: tidewater.id, created_at: at('2027-01-11') });
    await buildModelCall(app.build, { ...call, org_id: null, created_at: at('2027-01-11') });
    const { price, recomputes } = await app.staff.admin.ok('price.set', {
      ...input(),
      price_per_million_micros: 1_900_000,
      starts_on: '2027-01-10',
    });
    expect(price).toMatchObject({ state: 'current', ends_on: '2027-01-31' });
    expect(recomputes).toEqual({ from: '2027-01-10', calls: 3 });
    const row = await app.find('prices', price.id);
    expect(app.fakes.jobs.of('price.recompute').at(-1)).toMatchObject({
      payload: { model_id: row?.model_id, starts_on: '2027-01-10' },
    });
    expect((await inputPrices()).at(-1)).toMatchObject({ state: 'past', ends_on: '2027-01-09' });
  });

  test('a day that has a price gets the new one in its place, and the same price changes nothing', async () => {
    const set = (price_per_million_micros: number) =>
      app.staff.admin.ok('price.set', { ...input(), price_per_million_micros, starts_on: '2027-01-10' });
    const same = await set(1_900_000);
    expect(same).toMatchObject({ replaced_id: null, recomputes: null });
    const other = await set(1_800_000);
    expect(other.replaced_id).toBe(same.price.id);
    expect((await inputPrices()).map((price) => price.price_per_million_micros)).toEqual([
      2_500_000, 1_800_000, 2_000_000,
    ]);
    expect(await inputPrices('replaced')).toMatchObject([
      { id: same.price.id, state: 'replaced', replaced_at: app.clock.now().toISOString(), ends_on: null },
    ]);
    const audit = (await app.audit('price.set')).at(-1);
    expect(audit?.details).toMatchObject({ before_micros: 1_900_000, after_micros: 1_800_000 });
  });

  test('a batch and a size step have prices of their own', async () => {
    await app.staff.admin.ok('price.set', {
      ...input(),
      from_input_tokens: 200_000,
      price_per_million_micros: 4_000_000,
      starts_on: '2027-01-01',
    });
    const { models } = await app.staff.support.ok('model.list', { provider: 'anthropic', tier: 'balanced' });
    const today = models[0]?.prices.filter(({ token_kind, is_batch }) => token_kind === 'input' && !is_batch);
    expect(today).toMatchObject([
      { from_input_tokens: 0, price_per_million_micros: 1_800_000 },
      { from_input_tokens: 200_000, price_per_million_micros: 4_000_000 },
    ]);
  });

  test('needs a model that is there', async () => {
    expect(
      await app.staff.admin.refused('price.set', {
        ...input(),
        model: 'no-such-model',
        price_per_million_micros: 1,
        starts_on: '2027-01-10',
      }),
    ).toMatchObject({ reason: 'invalid', field: 'model' });
  });
});

describe('price.list', () => {
  test('goes through all of them in pages, each once', async () => {
    const { items: all } = await app.staff.support.ok('price.list', { limit: 100 });
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { items: { id: string }[]; next_cursor: string | null } = await app.staff.support.ok(
        'price.list',
        { limit: 7, ...(cursor === null ? {} : { cursor }) },
      );
      seen.push(...page.items.map(({ id }) => id));
      cursor = page.next_cursor;
    } while (cursor !== null);
    expect(seen.slice(0, 100)).toEqual(all.map(({ id }) => id));
    expect(new Set(seen).size).toBe(seen.length);
    expect(all[0]).toMatchObject({ provider: 'anthropic', tier: 'most_capable' });
  });

  test('filters by provider, model and kind of token', async () => {
    const { items } = await app.staff.support.ok('price.list', { provider: 'gemini', token_kind: 'output' });
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((row) => row.provider === 'gemini' && row.token_kind === 'output')).toBe(true);
  });

  test('refuses a cursor of no price', async () => {
    const cursor = Buffer.from(JSON.stringify([new Date(0).toISOString(), codonic.id])).toString('base64url');
    expect(await app.staff.support.refused('price.list', { cursor })).toMatchObject({ field: 'cursor' });
  });
});

describe('price.usage', () => {
  const hour = 3_600_000;
  const ago = (hours: number) => new Date(app.clock.now().getTime() - hours * hour);
  const usage = (
    input: Parameters<typeof app.staff.support.ok<'price.usage'>>[1] = {},
    as = app.staff.support,
  ) => as.ok('price.usage', input);

  beforeAll(async () => {
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .deleteFrom('model_calls')
        .execute()
        .then(() => undefined),
    );
    const chosen = { route_kind: 'decision', route_reason: 'The job is long' };
    const strong = { provider: 'anthropic', model, tier: 'balanced', task: 'drafter.write' };
    const quick = { provider: 'gemini', model: 'quick', tier: 'fast', task: 'listener.score' };
    const rows = [
      { ...strong, ...chosen, org_id: codonic.id, cost_micros: 5000, created_at: ago(1) },
      { ...strong, ...chosen, org_id: tidewater.id, cost_micros: 4000, created_at: ago(1.1) },
      // Its second try, which nobody chose, and a run that keeps its pair.
      { ...strong, ...chosen, attempt: 2, org_id: codonic.id, cost_micros: 1000, created_at: ago(1) },
      {
        ...strong,
        ...chosen,
        route_reason: 'The run keeps the pair it started with',
        org_id: codonic.id,
        cost_micros: 1000,
        created_at: ago(1),
      },
      { ...quick, org_id: codonic.id, cost_micros: 300, created_at: ago(30), is_batch: true },
      { ...quick, org_id: null, cost_micros: 200, created_at: ago(24 * 10), is_shadow: true },
      // Before the 28 days.
      { ...quick, org_id: null, cost_micros: 90_000, created_at: ago(24 * 29) },
    ];
    for (const row of rows) await buildModelCall(app.build, row);
  });

  test('sums the last 28 days by day, organization, task, provider and tier', async () => {
    const all = await usage();
    expect(all).toMatchObject({
      from: ago(24 * 28).toISOString(),
      step: 'day',
      total: {
        calls: 6,
        cost_micros: 11_500,
        shadow: { calls: 1, cost_micros: 200 },
        batch: { calls: 1, cost_micros: 300 },
      },
      over_time: [
        { at: '2027-01-02T00:00:00.000Z', provider: 'gemini', calls: 1, cost_micros: 200 },
        { at: '2027-01-11T00:00:00.000Z', provider: 'gemini', calls: 1, cost_micros: 300 },
        { at: '2027-01-12T00:00:00.000Z', provider: 'anthropic', calls: 4, cost_micros: 11_000 },
      ],
      by_organization: [
        { org_id: codonic.id, calls: 4, cost_micros: 7300 },
        { org_id: tidewater.id, calls: 1, cost_micros: 4000 },
        { org_id: null, org_name: null, calls: 1, cost_micros: 200 },
      ],
      by_task: [
        { task: 'drafter.write', calls: 4, providers: [{ provider: 'anthropic', cost_micros: 11_000 }] },
        { task: 'listener.score', calls: 2, providers: [{ provider: 'gemini', cost_micros: 500 }] },
      ],
      by_provider: [
        { provider: 'anthropic', name: 'Anthropic', tiers: [{ tier: 'balanced', cost_micros: 11_000 }] },
        { provider: 'gemini', tiers: [{ tier: 'fast', calls: 2, cost_micros: 500 }] },
      ],
      choices: [
        { task: 'drafter.write', at: '2027-01-12T00:00:00.000Z', provider: 'anthropic', model, chosen: 2 },
      ],
    });
    expect(all.by_organization[0]?.org_name).toBeTruthy();
    expect(all.choices).toHaveLength(1);
  });

  test('of two days it goes by the hour, and it leaves the end out', async () => {
    const two = await usage({ from: ago(48).toISOString() });
    expect(two).toMatchObject({ step: 'hour', total: { calls: 5 } });
    expect(two.over_time.map(({ at }) => at)).toEqual([
      '2027-01-11T03:00:00.000Z',
      '2027-01-12T07:00:00.000Z',
      '2027-01-12T08:00:00.000Z',
    ]);
    const until = ago(1).toISOString();
    expect((await usage({ from: ago(48).toISOString(), until })).total.calls).toBe(2);
  });

  test('filters by organization, provider, task and tier', async () => {
    const calls = async (input: Parameters<typeof usage>[0]) => (await usage(input)).total.calls;
    expect(await calls({ org_id: codonic.id })).toBe(4);
    expect(await calls({ provider: 'gemini' })).toBe(2);
    expect(await calls({ task: 'drafter.write' })).toBe(4);
    expect(await calls({ tier: 'fast', org_id: codonic.id })).toBe(1);
    expect(await usage({ provider: 'nobody' })).toMatchObject({
      total: { calls: 0, cost_micros: 0 },
      over_time: [],
      by_provider: [],
    });
  });

  test('a scoped admin sees the organizations of the scope and the platform itself', async () => {
    const { by_organization } = await usage({}, app.staff.scoped);
    const { by_organization: all } = await usage();
    expect(by_organization.length).toBeLessThan(all.length);
    expect(by_organization.map(({ org_id }) => org_id)).toContain(null);
  });

  test('refuses a time that ends before it begins, and more than 400 days', async () => {
    for (const input of [
      { from: ago(1).toISOString(), until: ago(2).toISOString() },
      { from: ago(24 * 401).toISOString() },
    ]) {
      expect(await app.staff.support.refused('price.usage', input)).toMatchObject({ field: 'from' });
    }
  });
});

let next = 3_000_000;
conforms('admin', 'price', () => app, {
  'price.list': () => ({ provider: 'anthropic' }),
  'price.set': () => {
    next += 1;
    return { ...input(), price_per_million_micros: next, starts_on: '2027-01-05' };
  },
  'price.usage': () => ({}),
});
