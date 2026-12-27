/** The paid plan at the payment provider: what an owner approved, and the end of a period. */
import { codonic } from '@superseo/api/testing';
import { planLimits } from '@superseo/api-contract/manifest/access';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type Answers,
  createWorld,
  day,
  hour,
  minute,
  outcomes,
  type World,
} from './platform_upkeep/world.ts';

const org_id = codonic.id;
const customer = 'cus_codonic';
const key = 'the-payment-key-of-the-platform';
const paid = {
  next_invoice: { on: '2027-02-01', amount_cents: 4900, currency: 'USD' },
  period_ends_on: '2027-01-31',
  ends_with_period: false,
  needs_card: false,
};
const ending = { ...paid, next_invoice: null, ends_with_period: true };
const nothing = { next_invoice: null, period_ends_on: null, ends_with_period: false, needs_card: false };
const error = (status: number, code: string, headers = {}) =>
  Response.json({ error: { code, message: `What NimerPay says of ${code}` } }, { status, headers });

let world: World;
let solo: unknown;
/** Without the readings that the page of the owner makes. */
const changes = () => world.asked.filter(({ method }) => method !== 'GET');
const query = async (text: string, values: unknown[] = []) =>
  (await world.app.database.pool('superseo_owner').query(text, values)).rows;
const organization = async () =>
  (
    await query(
      'select plan, billing_ref, billing_change, plan_ends_on::text as ends_on from organizations where id = $1',
      [org_id],
    )
  )[0];
const billing = () => world.app.as.owner.ok('billing.get', {});

beforeAll(async () => {
  world = await createWorld();
  const { app } = world;
  const [connector] = await query("select id from provider_apps where provider = 'nimerpay'");
  await app.staff.owner.ok('connector.key_set', {
    connector_id: connector.id,
    credential: { api_key: key, api_host: 'api.nimerpay.com' },
  });
  const limits = Object.fromEntries(planLimits.map((limit) => [limit.key, null]));
  for (const [plan, amount_cents] of [
    ['solo', 1900],
    ['studio', 4900],
  ] as const) {
    await app.staff.admin.ok('plan.save', {
      key: plan,
      name: plan.toUpperCase(),
      limits: { ...limits, people: amount_cents / 100 } as never,
      price: { amount_cents, currency: 'USD', per: 'month' },
      is_offered: true,
      payment_ref: `price_${plan}`,
    });
  }
  await app.staff.admin.ok('plan.assign', { org_id, plan: 'solo', reason: 'For the test' });
  const [row] = await query('select plan_terms from organizations where id = $1', [org_id]);
  solo = row.plan_terms;
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.worker.pool.query('delete from graphile_worker._private_jobs');
  await query(
    `update organizations set plan = 'solo', plan_terms = $3, billing_ref = $2, billing_change = null,
       plan_ends_on = null where id = $1`,
    [org_id, customer, solo],
  );
  await query("update provider_apps set is_enabled = true where provider = 'nimerpay'");
  world.answer(() => Response.json(paid));
});

/** The owner asks and says yes, and the approved item is carried out. */
async function approved(name: 'billing.plan_change' | 'billing.cancel', input: object): Promise<string> {
  const { app } = world;
  const answer = await app.as.owner.call(name, input as never);
  if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
  await app.approve(answer.approval.id);
  expect(await app.runApproved(answer.approval.id)).toMatchObject({ status: 'ok' });
  return answer.approval.id;
}
const queued = async (kind: 'billing.apply' | 'billing.period_end') =>
  (await world.worker.queued(kind)).map(({ run_at, attempts, key: name }) => ({
    in_minutes: Math.round((run_at.getTime() - world.app.clock.now().getTime()) / minute),
    attempts,
    key: name,
  }));

describe('billing.apply', () => {
  it('asks once with the approval as the key, and then puts the organization on the plan', async () => {
    const id = await approved('billing.plan_change', { plan: 'studio' });
    expect(changes()).toEqual([]);
    expect(await world.workOn('billing.apply')).toMatchObject([{ kind: 'billing.apply', outcome: 'done' }]);
    expect(changes()).toMatchObject([
      {
        method: 'PUT',
        url: `https://api.nimerpay.com/v1/customers/${customer}/subscription`,
        body: { price: 'price_studio' },
      },
    ]);
    expect(changes()[0]?.headers.get('authorization')).toBe(`Bearer ${key}`);
    expect(changes()[0]?.headers.get('idempotency-key')).toMatch(/^[0-9a-f]{64}$/);
    expect(await organization()).toMatchObject({
      plan: 'studio',
      billing_ref: customer,
      billing_change: null,
    });
    expect((await billing()).limits.find((limit) => limit.key === 'people')?.value).toBe(49);

    // Once more: nothing is asked, and a plan that was assigned since stays.
    await world.app.staff.admin.ok('plan.assign', { org_id, plan: 'solo', reason: 'Back' });
    await world.worker.add('billing.apply', { org_id, approval_id: id });
    expect(outcomes(await world.workThrough(), 'billing.apply')).toEqual(['done']);
    expect(changes()).toHaveLength(1);
    expect(await organization()).toMatchObject({ plan: 'solo' });
  });

  it('does not ask twice when it was cut off between the answer and our own part', async () => {
    const id = await approved('billing.plan_change', { plan: 'studio' });
    await world.app.main.api.ports.connectors.host.write(org_id, {
      connection_id: null,
      provider: 'nimerpay',
      method: 'subscription.change',
      args: { customer, organization: { id: org_id, name: 'Codonic' }, price: 'price_studio' },
      key: id,
    });
    expect(changes()).toHaveLength(1);
    expect(outcomes(await world.workOn('billing.apply'), 'billing.apply')).toEqual(['done']);
    expect(changes()).toHaveLength(1);
    expect(await organization()).toMatchObject({ plan: 'studio' });
  });

  it('makes a customer of one that never paid', async () => {
    await query('update organizations set billing_ref = null where id = $1', [org_id]);
    world.answer(({ url }) => Response.json(url.endsWith('/customers') ? { id: 'cus_new' } : paid));
    await approved('billing.plan_change', { plan: 'studio' });
    expect(outcomes(await world.workOn('billing.apply'), 'billing.apply')).toEqual(['done']);
    expect(changes().map(({ method, url }) => `${method} ${new URL(url).pathname}`)).toEqual([
      'POST /v1/customers',
      'PUT /v1/customers/cus_new/subscription',
    ]);
    expect(await organization()).toMatchObject({ plan: 'studio', billing_ref: 'cus_new' });
  });

  it('keeps the last day of a cancelled plan, and queues its end', async () => {
    world.answer(({ method }) => Response.json(method === 'DELETE' ? ending : paid));
    await approved('billing.cancel', {});
    expect(outcomes(await world.workOn('billing.apply'), 'billing.apply')).toEqual(['done']);
    expect(changes().map(({ method }) => method)).toEqual(['DELETE']);
    expect(await organization()).toMatchObject({ plan: 'solo', ends_on: '2027-01-31', billing_change: null });
    // Midnight in Berlin after the last day.
    expect(await world.worker.queued('billing.period_end')).toMatchObject([
      { payload: { org_id }, run_at: new Date('2027-01-31T23:00:00Z'), key: `billing.period_end:${org_id}` },
    ]);
  });

  it.each([
    [422, 'price_unknown', 'did not accept'],
    [403, 'not_allowed', 'does not allow'],
    [404, 'no_customer', 'does not know'],
  ])(
    'tells the owner of a refusal for good (%i), changes nothing, and may be asked again',
    async (status, code, words) => {
      world.answer(() => error(status, code));
      await approved('billing.plan_change', { plan: 'studio' });
      expect(outcomes(await world.workOn('billing.apply'), 'billing.apply')).toEqual(['done']);
      expect((await billing()).change).toMatchObject({
        state: 'refused',
        note: expect.stringContaining(words),
      });
      // In our words, not in those of the provider.
      expect((await billing()).change?.note).not.toContain('NimerPay');
      expect(await organization()).toMatchObject({ plan: 'solo' });
      expect(await queued('billing.apply')).toEqual([]);
      world.answer(() => Response.json(paid));
      await approved('billing.plan_change', { plan: 'studio' });
      await world.workOn('billing.apply');
      expect(await organization()).toMatchObject({ plan: 'studio' });
    },
  );

  it('waits for a rate limit without using up a try', async () => {
    world.answer(() => error(429, 'slow_down', { 'retry-after': '1800' }));
    await approved('billing.plan_change', { plan: 'studio' });
    expect(outcomes(await world.workOn('billing.apply'), 'billing.apply')).toEqual(['waits']);
    expect(await queued('billing.apply')).toMatchObject([{ in_minutes: 30, attempts: 0 }]);
    expect((await billing()).change).toMatchObject({ state: 'waiting' });
    world.answer(() => Response.json(paid));
    await world.app.clock.advance(31 * minute);
    expect(outcomes(await world.workThrough(), 'billing.apply')).toEqual(['done']);
    expect(await organization()).toMatchObject({ plan: 'studio' });
  });

  it('waits while the connector is switched off', async () => {
    await approved('billing.plan_change', { plan: 'studio' });
    await query("update provider_apps set is_enabled = false where provider = 'nimerpay'");
    expect(outcomes(await world.workOn('billing.apply'), 'billing.apply')).toEqual(['waits']);
    expect(changes()).toEqual([]);
    expect(await queued('billing.apply')).toMatchObject([{ in_minutes: 10, attempts: 0 }]);
  });

  const usualWaits = [minute, 5 * minute, 30 * minute, 2 * hour];
  const twoWeeks = [...usualWaits, ...Array.from({ length: 14 }, () => day)];
  /** Each wait of the job, with the change on its way before each. */
  const triedFor = async (waits: readonly number[]) => {
    const ends: string[] = [];
    for (const wait of waits) {
      expect((await organization()).billing_change).toMatchObject({ state: 'waiting' });
      await world.app.clock.advance(wait);
      ends.push(...outcomes(await world.workThrough(), 'billing.apply'));
    }
    return ends;
  };

  it('finds out that a change was made whose answers did not arrive, days later and with the same key', async () => {
    await query('update organizations set billing_ref = null where id = $1', [org_id]);
    const lost: Answers = ({ url }) =>
      url.endsWith('/customers') ? Response.json({ id: 'cus_new' }) : new Response('', { status: 504 });
    world.answer(lost);
    await approved('billing.plan_change', { plan: 'studio' });
    expect(outcomes(await world.workOn('billing.apply'), 'billing.apply')).toEqual(['tried_again']);
    expect(await triedFor([...usualWaits, day])).toEqual(Array.from({ length: 5 }, () => 'tried_again'));
    const before = new Set(changes().map(({ headers }) => headers.get('idempotency-key')));
    world.answer(({ url }) => Response.json(url.endsWith('/customers') ? { id: 'cus_new' } : paid));
    expect(await triedFor([day])).toEqual(['done']);
    for (const { headers } of changes()) expect(before).toContain(headers.get('idempotency-key'));
    expect(await organization()).toMatchObject({
      plan: 'studio',
      billing_ref: 'cus_new',
      billing_change: null,
    });
  }, 20_000);

  it.each<[string, string | null, string, Answers]>([
    ['refuses the key of the platform', customer, 'your invoices', () => error(401, 'bad_key')],
    ['is down', customer, 'your invoices', () => error(503, 'down')],
    ['is down for one who never paid', null, 'your card was charged', () => error(503, 'down')],
    ['answers something else', customer, 'your invoices', () => Response.json({ surprise: true })],
  ])(
    'tells the owner to look, after two weeks, where the provider %s',
    async (_, ref, words, answers) => {
      await query('update organizations set billing_ref = $2 where id = $1', [org_id, ref]);
      world.answer(answers);
      await approved('billing.plan_change', { plan: 'studio' });
      expect(outcomes(await world.workOn('billing.apply'), 'billing.apply')).toEqual(['tried_again']);
      expect(await triedFor(twoWeeks)).toEqual([...twoWeeks.slice(1).map(() => 'tried_again'), 'failed']);
      const keys = new Set(changes().map(({ headers }) => headers.get('idempotency-key')));
      expect(keys.size, 'each try has the same key').toBe(1);
      expect(await organization()).toMatchObject({ plan: 'solo' });
      const { note, state } = (await organization()).billing_change;
      expect(state).toBe('refused');
      expect(note).toContain('did not confirm');
      expect(note).toContain(words);
      const [job] = (await world.worker.queued('billing.apply')).filter(({ attempts }) => attempts > 0);
      expect(job?.last_error).toEqual(expect.any(String));
      expect(job?.last_error).not.toContain(key);
      // What stands at the provider is read again, where a customer is known.
      expect((await world.worker.queued('billing.read')).map(({ payload }) => payload)).toEqual(
        ref === null ? [] : [{ org_id }],
      );
    },
    30_000,
  );
});

describe('billing.period_end', () => {
  const cancelled = async () => {
    await query("update organizations set plan_ends_on = '2027-01-31' where id = $1", [org_id]);
    await world.worker.add('billing.period_end', { org_id }, { key: `billing.period_end:${org_id}` });
  };
  const afterTheLastDay = async () => {
    const at = new Date('2027-01-31T23:00:00Z');
    if (world.app.clock.now() < at) await world.app.clock.advanceTo(at);
  };

  it('waits for the last day where the organization is, and asks nobody before', async () => {
    await cancelled();
    expect(outcomes(await world.workThrough(), 'billing.period_end')).toEqual(['waits']);
    expect(world.asked).toEqual([]);
    const [job] = await world.worker.queued('billing.period_end');
    expect(job).toMatchObject({ run_at: new Date('2027-01-31T23:00:00Z'), attempts: 0 });
  });

  it('puts the organization on Internal once the provider says that it is over, and a second run changes nothing', async () => {
    await cancelled();
    await afterTheLastDay();
    world.answer(() => Response.json(nothing));
    expect(outcomes(await world.workThrough(), 'billing.period_end')).toEqual(['done']);
    expect(world.asked.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `GET https://api.nimerpay.com/v1/customers/${customer}/subscription`,
    ]);
    expect(await organization()).toMatchObject({ plan: 'internal', ends_on: null });
    const audit = await world.app.audit('billing.cancel');
    expect(audit.at(-1)).toMatchObject({
      job_kind: 'billing.period_end',
      details: { before: 'solo', after: 'internal', ended_on: '2027-01-31' },
    });
    await world.worker.add('billing.period_end', { org_id });
    expect(outcomes(await world.workThrough(), 'billing.period_end')).toEqual(['done']);
    expect(world.asked).toHaveLength(1);
    expect(await world.app.audit('billing.cancel')).toHaveLength(audit.length);
  });

  it('leaves the plan to an owner who took the end back at the provider', async () => {
    await cancelled();
    await afterTheLastDay();
    world.answer(() => Response.json({ ...paid, period_ends_on: '2027-02-28' }));
    expect(outcomes(await world.workThrough(), 'billing.period_end')).toEqual(['done']);
    expect(await organization()).toMatchObject({ plan: 'solo', ends_on: null });
  });

  it('comes back after the new last day where the provider names a later one', async () => {
    await cancelled();
    await afterTheLastDay();
    world.answer(() => Response.json({ ...ending, period_ends_on: '2027-02-28' }));
    expect(outcomes(await world.workThrough(), 'billing.period_end')).toEqual(['waits']);
    expect(await organization()).toMatchObject({ plan: 'solo', ends_on: '2027-02-28' });
    const [job] = await world.worker.queued('billing.period_end');
    expect(job?.run_at).toEqual(new Date('2027-02-28T23:00:00Z'));
  });

  it('keeps the plan until the provider has answered: a limit waits, and an outage is tried for two weeks', async () => {
    await cancelled();
    await afterTheLastDay();
    world.answer(() => error(429, 'slow_down', { 'retry-after': '600' }));
    expect(outcomes(await world.workThrough(), 'billing.period_end')).toEqual(['waits']);
    world.answer(() => error(503, 'down'));
    await world.app.clock.advance(11 * minute);
    const waits = [minute, 5 * minute, 30 * minute, 2 * hour, ...Array.from({ length: 14 }, () => day)];
    for (const wait of waits) {
      expect(outcomes(await world.workThrough(), 'billing.period_end')).toEqual(['tried_again']);
      expect(await organization()).toMatchObject({ plan: 'solo', ends_on: '2027-01-31' });
      await world.app.clock.advance(wait);
    }
    world.answer(() => Response.json(nothing));
    expect(outcomes(await world.workThrough(), 'billing.period_end')).toEqual(['done']);
    expect(await organization()).toMatchObject({ plan: 'internal' });
  }, 20_000);

  it('has nothing to do where the platform assigned a plan since', async () => {
    await world.worker.add('billing.period_end', { org_id });
    expect(outcomes(await world.workThrough(), 'billing.period_end')).toEqual(['done']);
    expect(world.asked).toEqual([]);
    expect(await organization()).toMatchObject({ plan: 'solo' });
  });
});
