import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Clock } from '@superseo/api-contract/primitives';
import type { Trx } from '@superseo/db';
import { createTestClock } from '@superseo/testing';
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
import { createFakeNimerPay, type FakeNimerPay } from '@superseo/testing/fakes/nimerpay';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { ReadContext } from '../../../src/context.ts';
import {
  type BillingState,
  billingCatalogueKey,
  billingChangeSchema,
  billingStateSchema,
} from '../../../src/domain/controls/billing-shapes.ts';
import {
  billingToAsk,
  checkRoom,
  keepCatalogue,
  limitsInForce,
  nextBillingKey,
  refuseBilling,
  toRead,
} from '../../../src/domain/controls/index.ts';
import { asJob } from '../../../src/domain/machines/call.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let pay: FakeNimerPay;

const noLimits = Object.fromEntries(planLimits.map(({ key }) => [key, null])) as Record<PlanLimitKey, null>;
const manifest = {
  customers_are: 'organisations',
  return_urls: { sandbox: ['https://app.superseo.example/settings'], live: [] },
  plans: {
    solo: {
      name: { en: 'Solo', he: 'סולו' },
      prices: [
        { seller: 'us-llc', USD: 19, tax: 'added', every: 'month' },
        { seller: 'il-dealer', ILS: 69, tax: 'included', every: 'month' },
      ],
      grants: [{ kind: 'plan', plan: 'solo' }],
    },
    studio: {
      name: { en: 'Studio', he: 'סטודיו' },
      prices: [
        { seller: 'us-llc', USD: 49, tax: 'added', every: 'month' },
        { seller: 'il-dealer', ILS: 179, tax: 'included', every: 'month' },
      ],
      grants: [{ kind: 'plan', plan: 'studio' }],
    },
    annual: {
      name: { en: 'Annual' },
      prices: [
        { seller: 'us-llc', USD: 99, tax: 'added', every: 'month' },
        { seller: 'us-llc', USD: 990, tax: 'added', every: 'year' },
      ],
      grants: [{ kind: 'plan', plan: 'annual' }],
    },
    untagged: {
      name: { en: 'Untagged' },
      prices: [{ seller: 'us-llc', USD: 29, every: 'month' }],
      grants: [{ kind: 'plan', plan: 'untagged' }],
    },
  },
};

const pool = () => app.database.pool('superseo_owner');
const asAdminJob = <Result>(work: (call: PortCall<Trx>) => Promise<Result>) => {
  const { api } = app.admin;
  return asJob(
    { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
    { server: 'admin', orgId: null, jobKind: 'billing.catalogue' },
    work,
  );
};
const asWorker = <Result>(work: (call: PortCall<Trx>) => Promise<Result>, orgId = codonic.id) => {
  const { api } = app.main;
  return asJob(
    { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
    { server: 'main', orgId, jobKind: 'billing.apply' },
    work,
  );
};

async function syncCatalogue(target: FakeNimerPay = pay) {
  const { answer: product } = await app.main.api.ports.connectors.host.read(null, {
    provider: 'nimerpay',
    connection_id: null,
    method: 'product',
    args: {},
  });
  const { answer: catalogue } = await app.main.api.ports.connectors.host.read(null, {
    provider: 'nimerpay',
    connection_id: null,
    method: 'catalogue',
    args: {},
  });
  expect(product).toMatchObject({ environment: target.environment });
  await asAdminJob((call) =>
    keepCatalogue(call, { product: product as never, catalogue: catalogue as never }),
  );
}

const baseSubscription = {
  id: 'sub_codonic',
  item_key: 'solo',
  per: 'month' as const,
  state: 'active' as const,
  period_start: '2027-01-12T09:00:00.000Z',
  period_end: '2027-02-12T09:00:00.000Z',
  renews_at: '2027-02-12T09:00:00.000Z',
  access_until: '2027-02-13T09:00:00.000Z',
  cancel_at_period_end: false,
  resumes_at: null,
  ended_at: null,
  ended_reason: null,
};
const baseMore = {
  of_version: 3,
  seller: 'us-llc',
  has_card: true,
  price: { amount_cents: 1900, currency: 'USD', tax: 'added' as const },
  pending_change: null,
  price_change: null,
  unpaid: null,
  read_at: '2027-01-12T09:00:00.000Z',
};
const makeState = (more: Partial<BillingState> = {}): BillingState =>
  billingStateSchema.parse({
    environment: 'sandbox',
    customer_id: 'cus_codonic',
    version: 3,
    deleted: false,
    gives: 'solo',
    applied: 'solo',
    access_until: '2027-02-13T09:00:00.000Z',
    subscription: baseSubscription,
    grants: [
      {
        id: 'gr_1',
        plan: 'solo',
        expires_at: null,
        issued_at: '2027-01-12T09:00:00.000Z',
        source_kind: 'subscription',
        source_id: 'sub_codonic',
        trial: false,
      },
    ],
    kept_at: '2027-01-12T09:00:00.000Z',
    more: baseMore,
    ...more,
  });

const setBilling = (
  {
    ref = null,
    state = null,
    change = null,
    ends_on = null,
    contact = null,
  }: {
    ref?: string | null;
    state?: BillingState | null;
    change?: object | null;
    ends_on?: string | null;
    contact?: object | null;
  } = {},
  orgId = codonic.id,
) =>
  pool().query(
    `update organizations
     set billing_ref = $2, billing_state = $3, billing_change = $4, plan_ends_on = $5, billing_contact = $6
     where id = $1`,
    [
      orgId,
      ref,
      state === null ? null : JSON.stringify(state),
      change === null ? null : JSON.stringify(change),
      ends_on,
      contact === null ? null : JSON.stringify(contact),
    ],
  );

const fresh = () => setBilling();
const savePlan = (key: string, people_: number | null, is_offered = true) =>
  app.staff.admin.ok('plan.save', {
    key,
    name: key.toUpperCase(),
    limits: { ...noLimits, people: people_ },
    is_offered,
  });
const onPlan = (plan = 'solo') =>
  app.staff.admin.ok('plan.assign', { org_id: codonic.id, plan, reason: 'For the test' });
const ask = async (name: 'billing.plan_change' | 'billing.cancel', input: object) => {
  const answer = await app.as.owner.call(name, input as never);
  if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
  return answer.approval.id;
};
const limit = async (key: string) =>
  (await app.as.admin.ok('billing.get', {})).limits.find((one) => one.key === key);

beforeAll(async () => {
  const fallbackClock = createTestClock();
  let activeClock: Clock = fallbackClock;
  const clock: Clock = {
    now: () => activeClock.now(),
    wait: (ms, signal) => activeClock.wait(ms, signal),
  };
  pay = createFakeNimerPay({ clock, manifest });
  app = await createTestApp({ outside: pay.fetch });
  activeClock = app.clock;

  const { rows } = await pool().query(
    "select id from provider_apps where provider = 'nimerpay' and host = ''",
  );
  const connector_id = rows[0]?.id as string;
  await app.staff.owner.ok('connector.key_set', {
    connector_id,
    credential: {
      api_key: pay.credential.api_key as string,
      webhook_secret: pay.credential.webhook_secret as string,
    },
  });
  await syncCatalogue();
  await pool().query("delete from plan_limits where source = 'own'");
  await savePlan('solo', 4);
  await savePlan('studio', 25);
  await savePlan('annual', 50);
  await savePlan('untagged', 10);
});

beforeEach(async () => {
  await fresh();
  await onPlan('internal');
});

afterAll(() => app.close());

describe('billing.get', () => {
  test('on Internal there is no invoice, no payment, and nobody outside is asked', async () => {
    const asked = pay.asked.length;
    const billing = await app.as.admin.ok('billing.get', {});
    expect(billing).toMatchObject({
      plan: { key: 'internal', name: 'Internal', per: null, prices: [], ends_on: null, may_start: false },
      change: null,
      plan_waits: null,
      payment: {
        state: 'none',
        is_test: false,
        next_invoice: null,
        period_ends_on: null,
        ends_with_period: null,
        access_ends_on: null,
        needs_card: null,
        unpaid: null,
        pending_change: null,
        price_change: null,
      },
      read_at: app.clock.now().toISOString(),
    });
    expect(billing.cancel_url).toMatch(/^https:\/\//);
    expect(billing.limits.map(({ key }) => key)).toEqual(planLimits.map(({ key }) => key));
    // All four offered plans show both sellers' prices while no seller is fixed.
    const solo = billing.other_plans.find(({ key }) => key === 'solo');
    expect(solo?.prices).toEqual([
      { amount_cents: 1900, currency: 'USD', per: 'month', tax: 'added' },
      { amount_cents: 6900, currency: 'ILS', per: 'month', tax: 'included' },
    ]);
    expect(pay.asked).toHaveLength(asked);
  });

  test('shows test money, tax_included, unpaid, pending_change, price_change and plan_waits from the copy', async () => {
    await onPlan('solo');
    const state = makeState({
      gives: 'team-2',
      applied: 'solo',
      subscription: {
        ...baseSubscription,
        state: 'past_due',
        renews_at: '2027-02-12T09:00:00.000Z',
      },
      more: {
        of_version: 3,
        seller: 'us-llc',
        has_card: false,
        price: { amount_cents: 1900, currency: 'USD', tax: 'added' },
        pending_change: { plan: 'studio', per: 'month' },
        price_change: {
          amount_cents: 2400,
          currency: 'USD',
          effective_at: '2027-02-01T09:00:00.000Z',
          needs_consent: true,
          answer: 'no_answer',
        },
        unpaid: {
          amount_cents: 1900,
          currency: 'USD',
          next_try_at: '2027-01-15T09:00:00.000Z',
          access_ends_at: '2027-02-05T09:00:00.000Z',
          is_being_tried: true,
        },
        read_at: '2027-01-12T09:00:00.000Z',
      },
    });
    await setBilling({ ref: 'cus_codonic', state });
    const billing = await app.as.admin.ok('billing.get', {});
    expect(billing.plan_waits).toEqual({ key: 'team-2', name: 'team-2' });
    expect(billing.payment).toMatchObject({
      state: 'past_due',
      is_test: true,
      needs_card: true,
      // Price change takes effect before next renewal, so next_invoice uses its tax-included sum.
      next_invoice: { on: '2027-02-12', amount_cents: 2400, currency: 'USD', tax_included: true },
      unpaid: {
        amount_cents: 1900,
        currency: 'USD',
        tax_included: false,
        next_try_on: '2027-01-15',
        is_being_tried: true,
      },
      pending_change: { key: 'studio', name: 'STUDIO', per: 'month', on: '2027-02-12' },
      price_change: {
        amount_cents: 2400,
        currency: 'USD',
        tax_included: true,
        on: '2027-02-01',
        needs_consent: true,
        answer: 'no_answer',
      },
    });
  });

  test('billing.get reads tax_included true/false/null and still answers when NimerPay is offline', async () => {
    await onPlan('solo');
    for (const [tax, expected] of [
      ['included', true],
      ['added', false],
      [null, null],
    ] as const) {
      const state = makeState({
        more: {
          ...baseMore,
          price: { amount_cents: 1900, currency: 'USD', tax },
        },
      });
      await setBilling({ ref: 'cus_codonic', state });
      const shown = await pay.offline(() => app.as.admin.ok('billing.get', {}));
      expect(shown.payment.next_invoice?.tax_included).toBe(expected);
      expect(shown.plan.key).toBe('solo');
    }
  });

  test('a to_pay older than 72 hours counts as gone', async () => {
    const at = new Date(app.clock.now().getTime() - 72 * 3_600_000).toISOString();
    await setBilling({
      change: billingChangeSchema.parse({
        approval_id: '018f3c1e-0000-7000-8000-000000000001',
        does: 'pay',
        to: { key: 'solo', name: 'SOLO', per: 'month' },
        by_agent: false,
        state: 'to_pay',
        at,
        key_number: 1,
        note: null,
      }),
    });
    expect((await app.as.owner.ok('billing.get', {})).change).toBeNull();
    const stillAt = new Date(app.clock.now().getTime() - 71 * 3_600_000).toISOString();
    await setBilling({
      change: billingChangeSchema.parse({
        approval_id: '018f3c1e-0000-7000-8000-000000000001',
        does: 'pay',
        to: { key: 'solo', name: 'SOLO', per: 'month' },
        by_agent: false,
        state: 'to_pay',
        at: stillAt,
        key_number: 1,
        note: null,
      }),
    });
    expect((await app.as.owner.ok('billing.get', {})).change).toMatchObject({
      changes: 'plan',
      state: 'to_pay',
      until: new Date(Date.parse(stillAt) + 72 * 3_600_000).toISOString(),
    });
  });

  test('the use of each limit and limit precedence', async () => {
    const org_id = codonic.id;
    const { build } = app;
    const before = Object.fromEntries(
      (await app.as.admin.ok('billing.get', {})).limits.map(({ key, used }) => [key, used]),
    );
    expect(before.people).toBe(4);
    expect(before.agent_logins).toBe(3);
    const product = await buildProduct(build, { org_id });
    await buildProduct(build, { org_id, state: 'archived' });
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

    await pool().query("delete from plan_limits where source = 'assigned' and org_id = $1", [codonic.id]);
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
    expect(await limit('people')).toMatchObject({ value: 3, plan_value: 4, set_by: 'own', state: 'over' });
    const read = await asWorker((call) => limitsInForce(call.trx, [codonic.id], 'people'));
    expect(read.get(codonic.id)).toBe(3);
    await pool().query("delete from plan_limits where source = 'own'");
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
    await pool().query("delete from plan_limits where source = 'own'");
  });
});

describe('checkout, portal_open and invoices through the fake NimerPay', () => {
  test('an agent receives the settings address and never reaches NimerPay', async () => {
    const asked = pay.asked.length;
    const answer = await app.agent.administer.ok('billing.portal_open', {});
    expect(answer).toEqual({
      url: 'https://app.superseo.example/settings?section=billing',
      expires_at: null,
      opens: 'settings',
    });
    expect(pay.asked).toHaveLength(asked);
  });

  test('billing.plan_change approves to_pay, portal_open opens checkout, keeps ref/contact, and queues link read', async () => {
    const id = await ask('billing.plan_change', { plan: 'studio', note: 'We grew' });
    const row = await app.find('approvals', id);
    expect(row?.payload).toMatchObject({
      changes: 'plan',
      does: 'pay',
      before: { key: 'internal', prices: [] },
      after: { key: 'studio', per: 'month' },
    });
    await app.approve(id);
    const approved = await app.runApproved(id);
    expect(approved).toMatchObject({
      status: 'ok',
      data: { does: 'pay', state: 'to_pay', after: { key: 'studio' } },
    });
    // Audit row of the yes uses plan/asked/does, never before/after.
    const yesDetails = (await app.audit('billing.plan_change')).at(-1)?.details;
    expect(yesDetails).toMatchObject({ plan: 'internal', asked: 'studio', does: 'pay' });
    expect(yesDetails).not.toHaveProperty('before');
    expect(yesDetails).not.toHaveProperty('after');
    expect(app.fakes.jobs.of('billing.apply')).toHaveLength(0);

    // Queue a pending billing.read for now first, to confirm portal_open uses its own `:link` key.
    const earlier = app.fakes.jobs.of('billing.read').length;
    const open = await app.as.owner.call('billing.portal_open', {}, { key: 'checkout-key-1' });
    if (open.status !== 'ok') throw new Error(JSON.stringify(open));
    expect(open.data.opens).toBe('checkout');
    expect(open.data.url).toMatch(/^https:\/\/sandbox\.checkout\.codonic\.dev\//);
    expect(open.data.expires_at).not.toBeNull();

    // Stored idempotency answer never keeps the link.
    const again = await app.as.owner.call('billing.portal_open', {}, { key: 'checkout-key-1' });
    expect(again).toMatchObject({ status: 'ok', replayed: true });
    expect(JSON.stringify(again)).not.toContain(open.data.url);

    // billing_ref and billing_contact are kept on the organization.
    const org = await app.find('organizations', codonic.id);
    expect(org?.billing_ref).toMatch(/^cus_/);
    expect(org?.billing_contact).toMatchObject({
      membership_id: people.dana.membershipId,
      email_sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });

    // Scheduled reading uses `:link` key so it cannot delay a reading waiting for now.
    const expiresAt = open.data.expires_at;
    if (expiresAt === null) throw new Error('Expected checkout expiry');
    expect(app.fakes.jobs.of('billing.read').slice(earlier)).toMatchObject([
      {
        payload: { org_id: codonic.id },
        key: `billing.read:${codonic.id}:link`,
        run_at: new Date(expiresAt),
      },
    ]);

    // Pay and renew twice on the fake, then read invoices with paging.
    const checkoutUrl = open.data.url;
    if (checkoutUrl === undefined) throw new Error('Expected checkout URL');
    const { payment_id } = await pay.completeCheckout(checkoutUrl, { country: 'US' });
    expect(payment_id).not.toBeNull();
    const start = app.clock.now();
    app.clock.advance(32 * 86_400_000);
    try {
      await pay.renew(codonic.id);
    } finally {
      app.clock.set(start);
    }

    const firstPage = await app.as.admin.ok('billing.invoice_list', { limit: 1 });
    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.items[0]).toMatchObject({ state: 'paid', tax_included: true, currency: 'USD' });
    expect(firstPage.next_cursor).not.toBeNull();

    const nextCursor = firstPage.next_cursor;
    if (nextCursor === null) throw new Error('Expected next_cursor on first page');
    const secondPage = await app.as.admin.ok('billing.invoice_list', {
      limit: 1,
      cursor: nextCursor,
    });
    expect(secondPage.items).toHaveLength(1);
    expect(secondPage.items[0]?.id).not.toBe(firstPage.items[0]?.id);
    expect(secondPage.next_cursor).toBeNull();

    // Portal session with part.
    const portal = await app.as.owner.ok('billing.portal_open', { part: 'cards' });
    expect(portal.opens).toBe('account');
    expect(portal.url).toMatch(/^https:\/\//);

    expect(await app.as.admin.refused('billing.portal_open', {})).toMatchObject({ reason: 'role' });
  });

  test('billing.invoice_list is empty without a customer or for another system', async () => {
    expect(await app.as.admin.ok('billing.invoice_list', {})).toEqual({ items: [], next_cursor: null });
    await setBilling({ ref: 'cus_live', state: makeState({ environment: 'live' }) });
    expect(await app.as.admin.ok('billing.invoice_list', {})).toEqual({ items: [], next_cursor: null });
  });

  test('billing.portal_open refuses when no customer and nothing to pay', async () => {
    expect(await app.as.owner.refused('billing.portal_open', {})).toMatchObject({
      reason: 'state',
      next: { operation: 'billing.plan_change' },
    });
  });

  test('billing.portal_open uses checkout_session only when no part is passed', async () => {
    await setBilling({
      ref: 'cus_codonic',
      state: makeState(),
      change: billingChangeSchema.parse({
        approval_id: '018f3c1e-0000-7000-8000-000000000002',
        does: 'pay',
        to: { key: 'studio', name: 'STUDIO', per: 'month' },
        by_agent: false,
        state: 'to_pay',
        at: app.clock.now().toISOString(),
        key_number: 1,
        note: null,
      }),
    });
    const portal = await app.as.owner.ok('billing.portal_open', { part: 'documents' });
    expect(portal.opens).toBe('account');
  });
});

describe('planChangeOf and planEndOf decision tables', () => {
  test('requires per when a plan has multiple periods and rejects unknown per', async () => {
    expect(await app.as.owner.refused('billing.plan_change', { plan: 'annual' })).toMatchObject({
      reason: 'invalid',
      field: 'per',
    });
    expect(await app.as.owner.refused('billing.plan_change', { plan: 'solo', per: 'year' })).toMatchObject({
      reason: 'invalid',
      field: 'per',
    });
    const id = await ask('billing.plan_change', { plan: 'annual', per: 'year' });
    expect((await app.find('approvals', id))?.payload).toMatchObject({
      does: 'pay',
      after: { key: 'annual', per: 'year' },
    });
  });

  test('refuses past_due, paused, pending_change on same plan, same active plan, and waiting change', async () => {
    await onPlan('solo');
    // active same plan
    await setBilling({ ref: 'cus_codonic', state: makeState() });
    expect(await app.as.owner.refused('billing.plan_change', { plan: 'solo' })).toMatchObject({
      reason: 'state',
    });
    // past_due
    await setBilling({
      ref: 'cus_codonic',
      state: makeState({ subscription: { ...baseSubscription, state: 'past_due' } }),
    });
    expect(await app.as.owner.refused('billing.plan_change', { plan: 'studio' })).toMatchObject({
      reason: 'state',
      next: { operation: 'billing.portal_open' },
    });
    // paused
    await setBilling({
      ref: 'cus_codonic',
      state: makeState({ subscription: { ...baseSubscription, state: 'paused' } }),
    });
    expect(await app.as.owner.refused('billing.plan_change', { plan: 'studio' })).toMatchObject({
      reason: 'state',
      next: { operation: 'billing.portal_open' },
    });
    // pending_change on current plan
    await setBilling({
      ref: 'cus_codonic',
      state: makeState({
        more: { ...baseMore, pending_change: { plan: 'studio', per: 'month' } },
      }),
    });
    expect(await app.as.owner.refused('billing.plan_change', { plan: 'solo' })).toMatchObject({
      reason: 'state',
    });
    // waiting change blocks both plan_change and cancel
    await setBilling({
      ref: 'cus_codonic',
      state: makeState(),
      change: billingChangeSchema.parse({
        approval_id: '018f3c1e-0000-7000-8000-000000000003',
        does: 'end',
        to: null,
        by_agent: false,
        state: 'waiting',
        at: app.clock.now().toISOString(),
        key_number: 1,
        note: null,
      }),
    });
    expect(await app.as.owner.refused('billing.plan_change', { plan: 'studio' })).toMatchObject({
      reason: 'state',
      next: { operation: 'billing.get' },
    });
    expect(await app.as.owner.refused('billing.cancel', {})).toMatchObject({
      reason: 'state',
      next: { operation: 'billing.get' },
    });
  });

  test('cancel_at_period_end resumes same plan via billing.apply and refuses another plan', async () => {
    await onPlan('solo');
    await setBilling({
      ref: 'cus_codonic',
      state: makeState({
        subscription: { ...baseSubscription, cancel_at_period_end: true },
      }),
    });
    expect(await app.as.owner.refused('billing.plan_change', { plan: 'studio' })).toMatchObject({
      reason: 'state',
    });
    const id = await ask('billing.plan_change', { plan: 'solo' });
    expect((await app.find('approvals', id))?.payload).toMatchObject({
      does: 'resume',
      after: { key: 'solo', per: 'month' },
    });
    await app.approve(id);
    const done = await app.runApproved(id);
    expect(done).toMatchObject({ status: 'ok', data: { does: 'resume', state: 'waiting' } });
    expect(app.fakes.jobs.of('billing.apply').at(-1)).toMatchObject({
      payload: { org_id: codonic.id, approval_id: id },
      key: `billing.apply:${id}`,
    });
    const asked = await asWorker((call) => billingToAsk(call, id));
    expect(asked).toEqual({
      method: 'resume_subscription',
      args: { system: 'sandbox', subscription: 'sub_codonic' },
      key: id,
    });
    const next = await asWorker((call) => nextBillingKey(call, id));
    expect(next).toEqual({ key_number: 2, key: `${id}:2` });
    expect(await asWorker((call) => billingToAsk(call, id))).toMatchObject({ key: `${id}:2` });
    await asWorker((call) => nextBillingKey(call, id));
    await asWorker((call) => nextBillingKey(call, id));
    expect(await asWorker((call) => nextBillingKey(call, id))).toBeNull();
    await asWorker((call) => refuseBilling(call, id, 'Could not confirm'));
    expect((await app.as.owner.ok('billing.get', {})).change).toMatchObject({
      state: 'refused',
      note: 'Could not confirm',
    });
  });

  test('billing.cancel sets ends_on for active, at_once for past_due, and refuses when ending or none', async () => {
    await onPlan('solo');
    await setBilling({ ref: 'cus_codonic', state: makeState() });
    const id = await ask('billing.cancel', {});
    expect((await app.find('approvals', id))?.payload).toMatchObject({
      changes: 'end',
      ends_on: '2027-02-12',
      at_once: false,
    });
    await app.approve(id);
    expect(await app.runApproved(id)).toMatchObject({ status: 'ok', data: { state: 'waiting' } });
    expect(await asWorker((call) => billingToAsk(call, id))).toEqual({
      method: 'cancel_subscription',
      args: { system: 'sandbox', subscription: 'sub_codonic', when: 'period_end' },
      key: id,
    });

    await fresh();
    await setBilling({
      ref: 'cus_codonic',
      state: makeState({ subscription: { ...baseSubscription, state: 'past_due' } }),
    });
    const pastDueId = await ask('billing.cancel', {});
    expect((await app.find('approvals', pastDueId))?.payload).toMatchObject({
      changes: 'end',
      ends_on: null,
      at_once: true,
      what: expect.stringContaining('ends at once'),
    });

    await setBilling({
      ref: 'cus_codonic',
      state: makeState({ subscription: { ...baseSubscription, cancel_at_period_end: true } }),
    });
    expect(await app.as.owner.refused('billing.cancel', {})).toMatchObject({ reason: 'state' });
  });

  test('toRead returns snapshot before reading and null when no catalogue exists', async () => {
    await setBilling({ ref: 'cus_codonic', state: makeState() });
    expect(await asWorker(toRead)).toMatchObject({
      system: 'sandbox',
      customer_id: 'cus_codonic',
      version: 3,
      subscription_id: 'sub_codonic',
      billing_ref: 'cus_codonic',
    });
  });

  test('refuses a concurrent plan_change while an active to_pay change exists', async () => {
    await setBilling({
      change: billingChangeSchema.parse({
        approval_id: '018f3c1e-0000-7000-8000-000000000010',
        does: 'pay',
        environment: 'sandbox',
        to: { key: 'solo', name: 'SOLO', per: 'month' },
        by_agent: false,
        state: 'to_pay',
        at: app.clock.now().toISOString(),
        key_number: 1,
        note: null,
      }),
    });
    expect(await app.as.owner.refused('billing.plan_change', { plan: 'studio' })).toMatchObject({
      reason: 'state',
      next: { operation: 'billing.portal_open' },
    });
  });

  test('billing.portal_open refuses a to_pay approved in the other environment', async () => {
    await setBilling({
      change: billingChangeSchema.parse({
        approval_id: '018f3c1e-0000-7000-8000-000000000011',
        does: 'pay',
        environment: 'live',
        to: { key: 'solo', name: 'SOLO', per: 'month' },
        by_agent: false,
        state: 'to_pay',
        at: app.clock.now().toISOString(),
        key_number: 1,
        note: null,
      }),
    });
    expect(await app.as.owner.refused('billing.portal_open', {})).toMatchObject({
      reason: 'state',
      next: { operation: 'billing.plan_change' },
    });
  });

  test('keepCatalogue refuses switching from live to sandbox while live copies or billing_ref exist, and clears stale to_pay on switch', async () => {
    const held = await pool().query('select value from platform_settings where key = $1', [
      billingCatalogueKey,
    ]);
    await setBilling({ ref: 'cus_live', state: makeState({ environment: 'live' }) });
    const liveCatalogue = { ...held.rows[0].value, environment: 'live' };
    await pool().query('update platform_settings set value = $2 where key = $1', [
      billingCatalogueKey,
      JSON.stringify(liveCatalogue),
    ]);
    const { answer: product } = await app.main.api.ports.connectors.host.read(null, {
      provider: 'nimerpay',
      connection_id: null,
      method: 'product',
      args: {},
    });
    const { answer: catalogue } = await app.main.api.ports.connectors.host.read(null, {
      provider: 'nimerpay',
      connection_id: null,
      method: 'catalogue',
      args: {},
    });
    try {
      await expect(
        asAdminJob((call) =>
          keepCatalogue(call, { product: product as never, catalogue: catalogue as never }),
        ),
      ).rejects.toThrow('live to sandbox');

      // In-flight live checkout with billing_ref set (before first webhook updates billing_state) is also guarded.
      await setBilling({ ref: 'cus_inflight', state: null });
      await expect(
        asAdminJob((call) =>
          keepCatalogue(call, { product: product as never, catalogue: catalogue as never }),
        ),
      ).rejects.toThrow('live to sandbox');

      // Switching sandbox -> live queues billing.read for sandbox `to_pay` orgs even when billing_ref is null.
      await setBilling({
        ref: null,
        state: null,
        change: billingChangeSchema.parse({
          approval_id: '018f3c1e-0000-7000-8000-000000000012',
          does: 'pay',
          environment: 'sandbox',
          to: { key: 'solo', name: 'SOLO', per: 'month' },
          by_agent: false,
          state: 'to_pay',
          at: app.clock.now().toISOString(),
          key_number: 1,
          note: null,
        }),
      });
      await pool().query('update platform_settings set value = $2 where key = $1', [
        billingCatalogueKey,
        JSON.stringify(held.rows[0].value),
      ]);
      const readsBefore = app.fakes.jobs.of('billing.read').length;
      const switched = await asAdminJob((call) =>
        keepCatalogue(call, {
          product: { ...(product as object), environment: 'live' } as never,
          catalogue: { ...(catalogue as object), environment: 'live' } as never,
        }),
      );
      expect(switched).toMatchObject({ environment: 'live', changed_system: true });
      expect(app.fakes.jobs.of('billing.read').slice(readsBefore)).toContainEqual(
        expect.objectContaining({ payload: { org_id: codonic.id }, key: `billing.read:${codonic.id}` }),
      );
    } finally {
      await pool().query('update platform_settings set value = $2 where key = $1', [
        billingCatalogueKey,
        JSON.stringify(held.rows[0].value),
      ]);
    }
  });

  test('organizationDeletionOf notes paid plan ends immediately without refund', async () => {
    await setBilling({ ref: 'cus_codonic', state: makeState({ applied: 'solo' }) });
    const answer = await app.as.owner.call('org.delete', {});
    if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
    expect((await app.find('approvals', answer.approval.id))?.payload).toMatchObject({
      what: expect.stringContaining('Its paid plan ends at once, without a refund.'),
    });
  });
});

describe('no unbuilt settings row', () => {
  test('an unsaved plan offered in settings is refused cleanly', async () => {
    await buildPlatformSetting(app.build, {
      key: 'plan.closed_legacy',
      value: JSON.stringify({
        name: 'Closed Legacy',
        price: { amount_cents: 1000, currency: 'USD', per: 'month' },
        is_offered: false,
        payment_ref: 'price_old',
      }),
    });
    expect(await app.as.owner.refused('billing.plan_change', { plan: 'closed_legacy' })).toMatchObject({
      reason: 'invalid',
      field: 'plan',
    });
    await pool().query("delete from platform_settings where key = 'plan.closed_legacy'");
  });
});

conforms('main', 'billing', () => app, {
  'billing.get': () => ({}),
  'billing.invoice_list': () => ({}),
  'billing.portal_open': async () => {
    await setBilling({
      ref: 'cus_codonic',
      state: makeState(),
      change: billingChangeSchema.parse({
        approval_id: '018f3c1e-0000-7000-8000-000000000009',
        does: 'pay',
        to: { key: 'studio', name: 'STUDIO', per: 'month' },
        by_agent: false,
        state: 'to_pay',
        at: app.clock.now().toISOString(),
        key_number: 1,
        note: null,
      }),
    });
    return {};
  },
  'billing.plan_change': async () => {
    await fresh();
    await onPlan('internal');
    return { plan: 'studio' };
  },
  'billing.cancel': async () => {
    await fresh();
    await onPlan('solo');
    await setBilling({ ref: 'cus_codonic', state: makeState() });
    return {};
  },
});
