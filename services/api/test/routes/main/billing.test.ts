import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { buildConnection, buildRunner } from '@superseo/testing/builders/connections_browser';
import { buildModelCall, buildRun } from '@superseo/testing/builders/knowledge_agents';
import {
  buildFile,
  buildMcpCall,
  buildPlanLimit,
  buildPlatformSetting,
} from '@superseo/testing/builders/mcp_events_platform';
import { buildMailbox } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildPrompt } from '@superseo/testing/builders/search_answers';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { ReadContext } from '../../../src/context.ts';
import {
  billingToAsk,
  billingToRead,
  checkRoom,
  endPaidPeriod,
  keepBillingRead,
  limitsInForce,
  readPeriodEnd,
  refuseBilling,
  settleBilling,
} from '../../../src/domain/controls/index.ts';
import { asJob } from '../../../src/domain/machines/call.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
const customer = 'cus_codonic';
const noLimits = Object.fromEntries(planLimits.map(({ key }) => [key, null])) as Record<PlanLimitKey, null>;
const inMinutes = (minutes: number) => new Date(app.clock.now().getTime() + minutes * 60_000).toISOString();
const invoice = (n: number) => ({
  id: `inv_${n}`,
  number: `2026-${n}`,
  state: 'paid' as const,
  issued_on: '2026-12-01',
  due_on: '2026-12-15',
  paid_on: '2026-12-02',
  period_from: '2026-12-01',
  period_to: '2026-12-31',
  amount_cents: 4900,
  currency: 'USD',
  file_url: `https://pay.example/files/${n}.pdf`,
});
const subscription = {
  next_invoice: { on: '2027-02-01', amount_cents: 4900, currency: 'USD' },
  period_ends_on: '2027-01-31',
  ends_with_period: false,
  needs_card: false,
};
const over = { next_invoice: null, period_ends_on: null, ends_with_period: false, needs_card: false };
const providerAnswers = () =>
  app.fakes.connectors.answer(({ method, args }) => {
    if (method === 'subscription.get') return subscription;
    if (method === 'invoice.list') {
      return args.cursor === null
        ? { invoices: [invoice(2)], next_cursor: 'inv_2' }
        : { invoices: [invoice(1)], next_cursor: null };
    }
    return { url: 'https://pay.example/portal/once', expires_at: inMinutes(10) };
  });
const payWith = (ref: string | null) =>
  app.database
    .pool('superseo_owner')
    .query('update organizations set billing_ref = $2 where id = $1', [codonic.id, ref]);

/** What the worker's job does here, in one transaction as the main role. */
const asWorker = <Result>(work: (call: PortCall<Trx>) => Promise<Result>, orgId = codonic.id) => {
  const { api } = app.main;
  return asJob(
    { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
    { server: 'main', orgId, jobKind: 'billing.apply' },
    work,
  );
};
/** The whole of `billing.apply`, with what the provider answers. */
const apply = async (id: string, answer: object) => {
  const asked = await asWorker((call) => billingToAsk(call, id));
  await asWorker((call) => settleBilling(call, id, answer));
  return asked;
};
const changed = { ...subscription, customer };
const ended = { ...subscription, next_invoice: null, ends_with_period: true };
const fresh = () =>
  app.database
    .pool('superseo_owner')
    .query(
      'update organizations set billing_change = null, billing_paid = null, plan_ends_on = null where id = $1',
      [codonic.id],
    );
/** What the provider said last, as the jobs keep it. */
const knows = (paid: { period_ends_on: string | null; ends_with_period: boolean }, is_over = false) => {
  const { period_ends_on, ends_with_period } = paid;
  const read_at = app.clock.now().toISOString();
  return app.database
    .pool('superseo_owner')
    .query('update organizations set billing_paid = $2 where id = $1', [
      codonic.id,
      { period_ends_on, ends_with_period, is_over, read_at },
    ]);
};
const paidNow = async () => (await app.find('organizations', codonic.id))?.billing_paid;

beforeAll(async () => {
  app = await createTestApp({ fake: ['connectors'] });
});
beforeEach(async () => {
  providerAnswers();
  await fresh();
  await payWith(customer);
});
afterAll(() => app.close());

const limit = async (key: string) =>
  (await app.as.admin.ok('billing.get', {})).limits.find((one) => one.key === key);

describe('billing.get', () => {
  test('on Internal there is no invoice to come, and nobody is asked', async () => {
    await payWith(null);
    const asked = app.fakes.connectors.asked.length;
    const billing = await app.as.admin.ok('billing.get', {});
    expect(billing).toMatchObject({
      plan: { key: 'internal', name: 'Internal', price: null },
      other_plans: [],
      change: null,
      payment: { state: 'none', next_invoice: null, period_ends_on: null, ends_with_period: null },
    });
    // It has no price, so nobody can pay for it.
    expect(billing.plan).toMatchObject({ ends_on: null, may_start: false });
    expect(billing.limits.map(({ key }) => key)).toEqual(planLimits.map(({ key }) => key));
    expect(app.fakes.connectors.asked).toHaveLength(asked);
  });

  test('the next invoice is read from the payment provider', async () => {
    const billing = await app.as.admin.ok('billing.get', {});
    expect(billing.payment).toEqual({ state: 'connected', ...subscription });
    expect(app.fakes.connectors.asked.at(-1)).toEqual({
      provider: 'nimerpay',
      connection_id: null,
      method: 'subscription.get',
      args: { customer },
    });
  });

  test('the plan and its limits are shown while the provider is away', async () => {
    app.fakes.connectors.answer(() => {
      throw refuse.limit('It is away', new Date(inMinutes(3)));
    });
    expect((await app.as.admin.ok('billing.get', {})).payment).toEqual({
      state: 'not_reachable',
      next_invoice: null,
      period_ends_on: null,
      ends_with_period: null,
      needs_card: null,
    });
    // Nor does an answer that makes no sense, or a fault of our own way there, take the plan away.
    for (const wrong of [
      () => ({ nothing: true }),
      () => {
        throw new Error('No connector');
      },
    ]) {
      app.fakes.connectors.answer(wrong);
      const billing = await app.as.admin.ok('billing.get', {});
      expect(billing).toMatchObject({ plan: { key: 'internal' }, payment: { state: 'not_reachable' } });
      expect(billing.limits).toHaveLength(planLimits.length);
    }
    app.fakes.connectors.answer(() => {
      throw refuse.limit('It is away', new Date(inMinutes(3)));
    });
    expect(await app.as.admin.refused('billing.invoice_list', {})).toMatchObject({
      reason: 'limit',
      next: { text: expect.stringContaining('payment provider'), retry_at: inMinutes(3) },
    });
  });

  test('other plans are those an owner may change to', async () => {
    const plan = (key: string, is_offered: boolean) =>
      buildPlatformSetting(app.build, {
        key: `plan.${key}`,
        value: JSON.stringify({
          name: key.toUpperCase(),
          price: { amount_cents: 9900, currency: 'USD', per: 'month' },
          is_offered,
          payment_ref: 'price_secret',
        }),
      });
    await plan('team', true);
    await plan('closed', false);
    await buildPlanLimit(app.build, { source: 'plan', plan: 'team', org_id: null, key: 'people', value: 25 });
    const { other_plans } = await app.as.owner.ok('billing.get', {});
    expect(other_plans).toMatchObject([{ key: 'team', name: 'TEAM', price: { amount_cents: 9900 } }]);
    expect(other_plans[0]).not.toHaveProperty('payment_ref');
    expect(other_plans[0]?.limits.find(({ key }) => key === 'people')?.value).toBe(25);
  });

  test('the use of each limit', async () => {
    const org_id = codonic.id;
    const { build } = app;
    const before = Object.fromEntries(
      (await app.as.admin.ok('billing.get', {})).limits.map(({ key, used }) => [key, used]),
    );
    expect(before.people).toBe(4);
    expect(before.agent_logins).toBe(3);
    const product = await buildProduct(build, { org_id });
    await buildProduct(build, { org_id, state: 'archived' });
    // Berlin is an hour ahead: 22:59 UTC of the day before is yesterday there, and 23:01 is today.
    await buildModelCall(build, { org_id, cost_micros: 700, created_at: new Date('2027-01-11T22:59:00Z') });
    await buildModelCall(build, { org_id, cost_micros: 40, created_at: new Date('2027-01-11T23:01:00Z') });
    await buildRun(build, { org_id, state: 'running' });
    await buildRun(build, { org_id, state: 'queued' });
    const connection = await buildConnection(build, { org_id, provider: 'gmail' });
    await buildMailbox(build, {
      org_id,
      owner_member_id: people.dana.membershipId,
      connection_id: connection.id,
      state: 'sending',
      cap_today: 14,
    });
    await buildPrompt(build, { org_id, product_id: product.id });
    await buildPrompt(build, { org_id, product_id: product.id, state: 'retired' });
    await buildRunner(build, { org_id, state: 'enrolled' });
    await buildRunner(build, { org_id });
    await buildFile(build, { org_id, state: 'ready', ready_at: app.clock.now(), size_bytes: 2048 });
    const minute = app.clock.now().getTime() - 3_600_000;
    for (const seconds of [1, 2, 3, 70]) {
      await buildMcpCall(build, { org_id, at: new Date(minute + seconds * 1000) });
    }
    const after = (await app.as.admin.ok('billing.get', {})).limits;
    expect(Object.fromEntries(after.map(({ key, used }) => [key, used - (before[key] ?? 0)]))).toEqual({
      products: 1,
      people: 0,
      agent_logins: 0,
      model_spend_day: 40,
      runs_at_once: 1,
      browser_sessions_at_once: 0,
      mailboxes: 1,
      emails_a_day: 14,
      tracked_prompts: 1,
      runners: 1,
      files_kept: 2048,
      calls_a_minute: 3,
    });
  });

  test('its own limit comes before its copy of the plan, and that before the plan', async () => {
    const of = { key: 'people', plan: 'internal' };
    await buildPlanLimit(app.build, { ...of, source: 'plan', org_id: null, value: 20 });
    expect(await limit('people')).toMatchObject({ value: 20, plan_value: 20, set_by: 'plan', state: 'open' });
    await buildPlanLimit(app.build, { ...of, source: 'assigned', org_id: codonic.id, value: 4 });
    expect(await limit('people')).toMatchObject({ value: 4, used: 4, set_by: 'plan', state: 'reached' });
    await buildPlanLimit(app.build, {
      source: 'own',
      org_id: codonic.id,
      key: 'people',
      value: 3,
      reason: 'A note of the team',
    });
    const own = await limit('people');
    expect(own).toMatchObject({ value: 3, plan_value: 4, set_by: 'own', state: 'over' });
    // The same for work that is made outside a handler.
    const read = await asWorker((call) => limitsInForce(call.trx, [codonic.id], 'people'));
    expect(read.get(codonic.id)).toBe(3);
    const none = await asWorker((call) => limitsInForce(call.trx, [codonic.id], 'runners'));
    expect(none.get(codonic.id)).toBeNull();
    // Who of the platform set it, and what they noted, is not told here.
    expect(JSON.stringify(own)).not.toContain('A note of the team');
  });

  test('checkRoom refuses what would pass a limit', async () => {
    await buildPlanLimit(app.build, { source: 'own', org_id: codonic.id, key: 'runners', value: 2 });
    const room = (adding: number, key: 'runners' | 'mailboxes' = 'runners') =>
      app.database.api.transaction(
        { kind: 'person', app: 'app', orgId: codonic.id, identityId: people.dana.identityId },
        (trx) =>
          checkRoom({ trx, orgId: codonic.id, now: app.clock.now() } as unknown as ReadContext, key, adding),
      );
    await room(1);
    await room(50, 'mailboxes');
    await expect(room(2)).rejects.toMatchObject({
      refusal: {
        reason: 'limit',
        next: { text: 'Runners: 1 of 2 are used, and this needs 2 more. Ask SuperSEO support.' },
      },
    });
  });
});

describe('invoices and the portal', () => {
  test('a file of an invoice is a page of the web, and nothing else is passed on', async () => {
    for (const file_url of ['javascript:alert(1)', 'http://pay.example/1.pdf', 'data:text/html,x']) {
      app.fakes.connectors.answer(() => ({ invoices: [{ ...invoice(1), file_url }], next_cursor: null }));
      await expect(app.as.admin.ok('billing.invoice_list', {})).rejects.toThrow();
    }
    app.fakes.connectors.answer(() => ({ invoices: [{ ...invoice(1), file_url: null }], next_cursor: null }));
    expect((await app.as.admin.ok('billing.invoice_list', {})).items[0]?.file_url).toBeNull();
  });

  test('billing.invoice_list passes the pages of the provider on, and keeps nothing', async () => {
    const first = await app.as.admin.ok('billing.invoice_list', { limit: 1 });
    expect(first).toEqual({ items: [invoice(2)], next_cursor: 'inv_2' });
    expect(app.fakes.connectors.asked.at(-1)?.args).toEqual({ customer, limit: 1, cursor: null });
    const second = await app.as.admin.ok('billing.invoice_list', { limit: 1, cursor: 'inv_2' });
    expect(second).toEqual({ items: [invoice(1)], next_cursor: null });
    app.fakes.connectors.answer(() => {
      throw refuse.invalid('args', 'No such cursor');
    });
    expect(await app.as.admin.refused('billing.invoice_list', { cursor: 'x' })).toMatchObject({
      reason: 'invalid',
      field: 'cursor',
    });
    await payWith(null);
    expect(await app.as.admin.ok('billing.invoice_list', {})).toEqual({ items: [], next_cursor: null });
  });

  test('billing.portal_open gives the owner the link, and logs none of it', async () => {
    const key = 'portal-open-once';
    await knows(subscription);
    const first = await app.as.owner.call('billing.portal_open', {}, { key });
    expect(first).toMatchObject({
      status: 'ok',
      data: { url: 'https://pay.example/portal/once', expires_at: inMinutes(10) },
    });
    const asked = app.fakes.connectors.asked.length;
    const again = await app.as.owner.call('billing.portal_open', {}, { key });
    expect(again).toMatchObject({ status: 'ok', replayed: true });
    // The link is told once: the stored answer that a second call gets has none.
    expect(JSON.stringify(again)).not.toContain('portal/once');
    const { rows } = await app.database
      .pool('superseo_owner')
      .query('select k::text as stored from idempotency_keys k');
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain('portal/once');
    expect(app.fakes.connectors.asked).toHaveLength(asked);
    expect(JSON.stringify(await app.audit('billing.portal_open'))).not.toContain('portal/once');
    // The owner may change the plan there, so what was known is read again when the link ends.
    expect(await paidNow()).toBeNull();
    expect(app.fakes.jobs.of('billing.read').at(-1)).toMatchObject({
      payload: { org_id: codonic.id },
      key: `billing.read:${codonic.id}`,
      run_at: new Date(inMinutes(10)),
    });

    expect(await app.as.admin.refused('billing.portal_open', {})).toMatchObject({ reason: 'role' });
    await payWith(null);
    expect(await app.as.owner.refused('billing.portal_open', {})).toMatchObject({ reason: 'state' });
  });

  test('a link that is no page of the web is a fault, and is not given', async () => {
    app.fakes.connectors.answer(() => ({ url: 'javascript:alert(1)', expires_at: inMinutes(1) }));
    await expect(app.as.owner.ok('billing.portal_open', {})).rejects.toThrow();
  });
});

describe('a change of the paid plan', () => {
  const price = { amount_cents: 4900, currency: 'USD', per: 'month' as const };
  const pool = () => app.database.pool('superseo_owner');
  const save = (key: string, people_: number, amount_cents: number) =>
    app.staff.admin.ok('plan.save', {
      key,
      name: key.toUpperCase(),
      limits: { ...noLimits, people: people_ },
      price: { ...price, amount_cents },
      is_offered: true,
      payment_ref: `price_${key}`,
    });
  const onPlan = () =>
    app.staff.admin.ok('plan.assign', { org_id: codonic.id, plan: 'solo', reason: 'For the test' });
  const planNow = async () => (await app.find('organizations', codonic.id))?.plan;
  const limitsIn = async (id: string) =>
    ((await app.find('approvals', id))?.payload as { limits: { key: string }[] } | undefined)?.limits ?? [];
  const ask = async (name: 'billing.plan_change' | 'billing.cancel', input: object) => {
    const answer = await app.as.owner.call(name, input as never);
    if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
    return answer.approval.id;
  };

  beforeAll(async () => {
    await pool().query("delete from plan_limits where source = 'own'");
    await save('solo', 4, 1900);
    await save('studio', 25, 4900);
  });
  beforeEach(async () => {
    await onPlan();
  });

  test('billing.plan_change shows the plan, the price and the limits before and after, and waits', async () => {
    const asked = app.fakes.connectors.asked.length;
    const id = await ask('billing.plan_change', { plan: 'studio', note: 'We are more people now' });
    const row = await app.find('approvals', id);
    expect(row).toMatchObject({ operation: 'billing.plan_change', state: 'pending', kind: 'item' });
    expect(row?.payload).toMatchObject({
      changes: 'plan',
      organization: 'Codonic',
      before: { key: 'solo', name: 'SOLO', price: { ...price, amount_cents: 1900 } },
      after: { key: 'studio', name: 'STUDIO', price },
      what: expect.stringContaining('From SOLO at 19.00 USD a month, to STUDIO at 49.00 USD a month'),
    });
    const limits = await limitsIn(id);
    expect(limits).toHaveLength(planLimits.length);
    expect(limits.find(({ key }) => key === 'people')).toMatchObject({ before: 4, after: 25 });
    expect(await planNow()).toBe('solo');
    expect(app.fakes.connectors.asked).toHaveLength(asked);
    // The same request is the same row.
    expect(await ask('billing.plan_change', { plan: 'studio' })).toBe(id);
  });

  test('the yes queues the change, and the plan is changed once the payment provider has done it', async () => {
    const id = await ask('billing.plan_change', { plan: 'studio' });
    await app.approve(id);
    const asked = app.fakes.connectors.asked.length;
    expect(await app.runApproved(id)).toMatchObject({
      status: 'ok',
      data: { after: { key: 'studio' }, state: 'waiting' },
    });
    expect((await app.audit('billing.plan_change')).at(-1)).toMatchObject({
      details: { before: 'solo', after: 'studio' },
    });
    // Nobody outside is asked while the transaction is open, and nothing is changed yet.
    expect(app.fakes.connectors.asked).toHaveLength(asked);
    expect(app.fakes.jobs.of('billing.apply').at(-1)).toMatchObject({
      payload: { org_id: codonic.id, approval_id: id },
      key: `billing.apply:${id}`,
    });
    expect(await planNow()).toBe('solo');
    expect((await app.as.owner.ok('billing.get', {})).change).toEqual({
      changes: 'plan',
      to: { key: 'studio', name: 'STUDIO', price },
      state: 'waiting',
      at: app.clock.now().toISOString(),
      note: null,
    });
    // One at a time.
    for (const [name, input] of [
      ['billing.plan_change', { plan: 'studio' }],
      ['billing.cancel', {}],
    ] as const) {
      expect(await app.as.owner.refused(name, input)).toMatchObject({
        reason: 'state',
        next: { operation: 'billing.get' },
      });
    }

    expect(await apply(id, changed)).toEqual({
      method: 'subscription.change',
      args: { customer, organization: { id: codonic.id, name: 'Codonic' }, price: 'price_studio' },
    });
    expect(await planNow()).toBe('studio');
    expect(await limit('people')).toMatchObject({ value: 25, set_by: 'plan' });
    expect(await app.as.owner.ok('billing.get', {})).toMatchObject({
      plan: { key: 'studio', price },
      change: null,
    });
    // The job runs at least once: a second time has nothing to ask and changes nothing.
    await onPlan();
    expect(await apply(id, changed)).toBeNull();
    expect(await planNow()).toBe('solo');
  });

  test('the price that was approved is kept, when the plan is saved again on the way', async () => {
    const id = await ask('billing.plan_change', { plan: 'studio' });
    await app.approve(id);
    await app.runApproved(id);
    await save('studio', 25, 5900);
    await apply(id, changed);
    expect((await app.as.owner.ok('billing.get', {})).plan.price?.amount_cents).toBe(4900);
    await save('studio', 25, 4900);
  });

  test('one that never paid becomes a customer', async () => {
    await payWith(null);
    const id = await ask('billing.plan_change', { plan: 'studio' });
    await app.approve(id);
    await app.runApproved(id);
    const asked = await apply(id, { ...changed, customer: 'cus_new', needs_card: true });
    expect(asked?.args.customer).toBeNull();
    expect((await app.find('organizations', codonic.id))?.billing_ref).toBe('cus_new');
  });

  test('one that the platform put on a plan may start to pay for that plan', async () => {
    await payWith(null);
    expect((await app.as.owner.ok('billing.get', {})).plan).toMatchObject({ key: 'solo', may_start: true });
    const id = await ask('billing.plan_change', { plan: 'solo' });
    expect((await app.find('approvals', id))?.payload).toMatchObject({
      before: { key: 'solo' },
      after: { key: 'solo' },
      what: expect.stringContaining('SOLO at 19.00 USD a month, is paid for from the day it is approved.'),
    });
    await app.approve(id);
    expect(await app.runApproved(id)).toMatchObject({ status: 'ok' });
    await apply(id, { ...changed, customer: 'cus_new' });
    expect((await app.find('organizations', codonic.id))?.billing_ref).toBe('cus_new');
    expect(await planNow()).toBe('solo');
  });

  test('a limit of its own stays', async () => {
    await app.staff.admin.ok('plan.limit_set', {
      org_id: codonic.id,
      key: 'people',
      value: 7,
      reason: 'For the test',
    });
    const id = await ask('billing.plan_change', { plan: 'studio' });
    const limits = await limitsIn(id);
    expect(limits.find(({ key }) => key === 'people')).toMatchObject({ before: 7, after: 7 });
    await app.approve(id);
    await app.runApproved(id);
    await apply(id, changed);
    expect(await limit('people')).toMatchObject({ value: 7, plan_value: 25, set_by: 'own' });
    await pool().query("delete from plan_limits where source = 'own'");
  });

  test('what the provider refuses for good changes nothing, and the owner sees why and may ask again', async () => {
    const id = await ask('billing.plan_change', { plan: 'studio' });
    await app.approve(id);
    await app.runApproved(id);
    await app.clock.advance(60_000);
    const note = 'The payment provider refused the change.';
    await asWorker((call) => refuseBilling(call, id, note));
    expect(await app.as.owner.ok('billing.get', {})).toMatchObject({
      plan: { key: 'solo' },
      change: { state: 'refused', to: { key: 'studio' }, at: app.clock.now().toISOString(), note },
    });
    // A late answer to the refused one does nothing.
    expect(await apply(id, changed)).toBeNull();
    expect(await planNow()).toBe('solo');
    const again = await ask('billing.plan_change', { plan: 'studio' });
    expect(again).not.toBe(id);
  });

  test('a plan that changed since is asked for again', async () => {
    const id = await ask('billing.plan_change', { plan: 'studio' });
    await app.approve(id);
    await save('studio', 25, 5900);
    const asked = app.fakes.connectors.asked.length;
    expect(await app.runApproved(id)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state', next: { operation: 'billing.plan_change' } },
    });
    expect(app.fakes.connectors.asked).toHaveLength(asked);
    expect(await planNow()).toBe('solo');
    await save('studio', 25, 4900);
  });

  test('billing.cancel ends the plan with its period', async () => {
    await knows(subscription);
    const asked = app.fakes.connectors.asked.length;
    const id = await ask('billing.cancel', {});
    expect((await app.find('approvals', id))?.payload).toMatchObject({
      changes: 'end',
      before: { key: 'solo', price: { amount_cents: 1900 } },
      after: null,
      ends_on: '2027-01-31',
      what: expect.stringContaining('on 2027-01-31'),
    });
    await app.approve(id);
    expect(await app.runApproved(id)).toMatchObject({
      status: 'ok',
      data: { ends_on: '2027-01-31', state: 'waiting' },
    });
    expect((await app.audit('billing.cancel')).at(-1)).toMatchObject({
      details: { plan: 'solo', ends_on: '2027-01-31' },
    });
    // Neither the request nor the yes asks the provider while its transaction is open.
    expect(app.fakes.connectors.asked).toHaveLength(asked);
    expect((await app.as.owner.ok('billing.get', {})).change).toMatchObject({ changes: 'end', to: null });
    expect(await apply(id, ended)).toEqual({ method: 'subscription.end', args: { customer } });
    // It runs until then, and the job that ends it waits for the end of that day in Berlin.
    expect(await planNow()).toBe('solo');
    expect((await app.as.owner.ok('billing.get', {})).plan).toMatchObject({
      key: 'solo',
      ends_on: '2027-01-31',
      may_start: true,
    });
    expect(app.fakes.jobs.of('billing.period_end').at(-1)).toMatchObject({
      payload: { org_id: codonic.id },
      run_at: new Date('2027-01-31T23:00:00Z'),
    });
    expect(await app.as.owner.refused('billing.cancel', {})).toMatchObject({ reason: 'state' });
  });

  test('billing.cancel names no day where the provider was not read, and the job finds it out', async () => {
    const id = await ask('billing.cancel', {});
    expect((await app.find('approvals', id))?.payload).toMatchObject({ changes: 'end', ends_on: null });
    await app.approve(id);
    expect(await app.runApproved(id)).toMatchObject({ status: 'ok' });
    await apply(id, ended);
    expect((await app.as.owner.ok('billing.get', {})).plan.ends_on).toBe('2027-01-31');
    expect(await paidNow()).toMatchObject({ ends_with_period: true, period_ends_on: '2027-01-31' });
  });

  test('billing.read keeps what the provider says, and an end that was chosen on its page ends here', async () => {
    expect(await asWorker(billingToRead)).toEqual({ customer });
    await asWorker((call) => keepBillingRead(call, customer, subscription));
    expect(await paidNow()).toMatchObject({
      ends_with_period: false,
      period_ends_on: '2027-01-31',
      is_over: false,
    });
    // It is read again once that period is over.
    const again = { payload: { org_id: codonic.id }, run_at: new Date('2027-01-31T23:00:00Z') };
    expect(app.fakes.jobs.of('billing.read').at(-1)).toMatchObject(again);
    expect((await app.find('organizations', codonic.id))?.plan_ends_on).toBeNull();
    // An answer about a customer that it no longer is changes nothing.
    await asWorker((call) => keepBillingRead(call, 'cus_before', ended));
    expect(await paidNow()).toMatchObject({ ends_with_period: false });

    await asWorker((call) => keepBillingRead(call, customer, ended));
    expect((await app.as.owner.ok('billing.get', {})).plan).toMatchObject({
      key: 'solo',
      ends_on: '2027-01-31',
      may_start: true,
    });
    expect(app.fakes.jobs.of('billing.period_end').at(-1)).toMatchObject(again);
    await fresh();
    await asWorker((call) => keepBillingRead(call, customer, over));
    expect((await app.as.owner.ok('billing.get', {})).plan.ends_on).toBe('2027-01-12');
    await payWith(null);
    expect(await asWorker(billingToRead)).toBeNull();
  });

  test('billing.read leaves a change alone that is on its way', async () => {
    const id = await ask('billing.cancel', {});
    await app.approve(id);
    await app.runApproved(id);
    expect(await asWorker(billingToRead)).toBeNull();
    await asWorker((call) => keepBillingRead(call, customer, ended));
    expect(await paidNow()).toBeNull();
    expect((await app.find('organizations', codonic.id))?.plan_ends_on).toBeNull();
  });

  const cancelled = async () => {
    const id = await ask('billing.cancel', {});
    await app.approve(id);
    await app.runApproved(id);
    await apply(id, ended);
  };

  test('a cancellation is taken back by asking for the same plan', async () => {
    await cancelled();
    const id = await ask('billing.plan_change', { plan: 'solo' });
    expect((await app.find('approvals', id))?.payload).toMatchObject({
      what: expect.stringContaining('is paid for on, and no longer ends with its period.'),
    });
    await app.approve(id);
    await app.runApproved(id);
    expect((await apply(id, changed))?.method).toBe('subscription.change');
    expect((await app.as.owner.ok('billing.get', {})).plan).toMatchObject({ key: 'solo', ends_on: null });
    expect(await asWorker(readPeriodEnd)).toEqual({ state: 'none' });
  });

  test('a cancelled plan is over after its last day, and no day before', async () => {
    await cancelled();
    const until = new Date('2027-01-31T23:00:00Z');
    expect(await asWorker(readPeriodEnd)).toEqual({ state: 'running', until });
    expect(await asWorker((call) => endPaidPeriod(call, over))).toBeNull();
    expect(await planNow()).toBe('solo');
    const start = app.clock.now().getTime();
    try {
      await app.clock.advance(until.getTime() - start);
      expect(await asWorker(readPeriodEnd)).toEqual({ state: 'over', customer });
      // The provider says that it goes on for a month: so it does here, and is looked at again.
      expect(
        await asWorker((call) => endPaidPeriod(call, { ...ended, period_ends_on: '2027-02-28' })),
      ).toEqual(new Date('2027-02-28T23:00:00Z'));
      expect(await planNow()).toBe('solo');
      await app.clock.advance(28 * 86_400_000);
      expect(await asWorker((call) => endPaidPeriod(call, over))).toBeNull();
      expect(await planNow()).toBe('internal');
      expect((await app.audit('billing.cancel')).at(-1)).toMatchObject({
        details: { before: 'solo', after: 'internal', ended_on: '2027-02-28' },
      });
      // Done is done.
      expect(await asWorker(readPeriodEnd)).toEqual({ state: 'none' });
    } finally {
      app.clock.set(new Date(start));
    }
  });

  test('a plan that the platform assigns since is not ended', async () => {
    await cancelled();
    await app.staff.admin.ok('plan.assign', { org_id: codonic.id, plan: 'studio', reason: 'For the test' });
    expect(await asWorker(readPeriodEnd)).toEqual({ state: 'none' });
  });

  test('an end of another plan than the one that was approved is refused', async () => {
    const id = await ask('billing.cancel', {});
    await app.approve(id);
    await app.staff.admin.ok('plan.assign', { org_id: codonic.id, plan: 'studio', reason: 'For the test' });
    expect(await app.runApproved(id)).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
  });

  test('what is refused', async () => {
    const { owner, admin } = app.as;
    await knows(subscription);
    expect(await owner.refused('billing.plan_change', { plan: 'solo' })).toMatchObject({ reason: 'state' });
    // Neither one that is not offered, nor one without a price, nor one that is not there.
    for (const plan of ['closed', 'internal', 'nothing']) {
      expect(await owner.refused('billing.plan_change', { plan })).toMatchObject({
        reason: 'invalid',
        field: 'plan',
      });
    }
    expect(await admin.refused('billing.plan_change', { plan: 'studio' })).toMatchObject({ reason: 'role' });
    for (const paid of [{ ...subscription, ends_with_period: true }, over]) {
      await knows(paid, paid === over);
      expect(await owner.refused('billing.cancel', {})).toMatchObject({ reason: 'state' });
    }
    await payWith(null);
    expect(await owner.refused('billing.cancel', {})).toMatchObject({ reason: 'state' });
    expect(await admin.refused('billing.cancel', {})).toMatchObject({ reason: 'role' });
  });

  test('the main role gets onto a plan that is offered, and no other', async () => {
    const assign = (plan: string) =>
      app.database.api.transaction(
        { kind: 'person', app: 'app', orgId: codonic.id, identityId: people.dana.identityId },
        (trx) => sql`select app.assign_plan(${plan}, array['people'])`.execute(trx),
      );
    await expect(assign('internal')).rejects.toThrow('This plan is not offered');
    await assign('studio');
    expect(await planNow()).toBe('studio');
  });
});

describe('the connectors as they are in production', () => {
  test('billing.get shows the plan and the limits of one that pays, whatever is there for the provider', async () => {
    const real = await createTestApp();
    try {
      await real.database
        .pool('superseo_owner')
        .query("update organizations set billing_ref = 'cus_1' where id = $1", [codonic.id]);
      expect(await real.as.owner.ok('billing.get', {})).toMatchObject({
        plan: { key: 'internal' },
        payment: { state: 'not_reachable' },
      });
    } finally {
      await real.close();
    }
  });
});

conforms('main', 'billing', () => app, {
  'billing.get': () => ({}),
  'billing.invoice_list': () => ({}),
  'billing.portal_open': () => ({}),
  'billing.plan_change': async (app) => {
    await fresh();
    await app.staff.admin.ok('plan.assign', {
      org_id: codonic.id,
      plan: 'internal',
      reason: 'For the test',
    });
    return { plan: 'studio' };
  },
  'billing.cancel': async () => {
    await fresh();
    return {};
  },
});
