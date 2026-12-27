/**
 * Whole life of a paid plan over the real `billing/catalogue.yaml`, `createTestApp`, the NimerPay notices plugin,
 * `createTestWorker`, and `createFakeNimerPay`: asked, approved, paid (signed events twice and out of order), renewed,
 * failed and recovered, plan change, cancelled, taken back, cancelled again, ended back to `internal`, and organization
 * deletion telling NimerPay. Decision D47, plan §7.5.
 */
import { fileURLToPath } from 'node:url';
import { billingStateSchema } from '@superseo/api/domain/controls/billing-shapes';
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import { createFakeNimerPay, type FakeNimerPay } from '@superseo/testing/fakes/nimerpay';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import nimerpayPlugin from '../../api/src/nimerpay_notices/plugin.ts';
import type { JobEnd } from '../src/runner.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';

const minute = 60_000;
const day = 24 * 60 * minute;
const org_id = codonic.id;
const noLimits = Object.fromEntries(planLimits.map(({ key }) => [key, null])) as Record<PlanLimitKey, null>;
const cataloguePath = fileURLToPath(new URL('../../../billing/catalogue.yaml', import.meta.url));

let app: TestApp;
let worker: TestWorker;
let pay: FakeNimerPay;

const query = async (text: string, values: unknown[] = []) =>
  (await app.database.pool('superseo_owner').query(text, values)).rows;

const renewSessions = async () => {
  const now = app.clock.now();
  await query('update sessions set signed_in_at = $1, last_used_at = $1, expires_at = $2', [
    now,
    new Date(now.getTime() + 30 * day),
  ]);
};

const orgRow = async () => {
  const [row] = await query(
    `select plan, billing_ref, billing_state, billing_change, plan_ends_on::text as ends_on
     from organizations where id = $1`,
    [org_id],
  );
  if (row === undefined) return undefined;
  return {
    ...row,
    billing_state: billingStateSchema.nullable().parse(row.billing_state),
  };
};

const outcomes = (ends: readonly JobEnd[], kind: JobKind) =>
  ends.filter((end) => end.kind === kind).map(({ outcome }) => outcome);

async function workThrough(): Promise<JobEnd[]> {
  let done = false;
  const ends = worker.work().finally(() => {
    done = true;
  });
  let ticks = 0;
  while (!done) {
    await new Promise((resolve) => setImmediate(resolve));
    ticks += 1;
    if (ticks >= 200 && app.clock.waiting > 0) {
      ticks = 0;
      await app.clock.advance(1_000);
    }
  }
  return ends;
}

const enqueueLatest = async (kind: JobKind) => {
  const job = app.fakes.jobs.of(kind).at(-1);
  if (job === undefined) throw new Error(`Nothing queued ${kind}`);
  await worker.add(kind, job.payload, { ...(job.key == null ? {} : { key: job.key }) });
};

async function approveOperation(
  name: 'billing.plan_change' | 'billing.cancel' | 'org.delete',
  input: object,
): Promise<string> {
  await renewSessions();
  const answer = await app.as.owner.call(name, input as never);
  if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
  await app.approve(answer.approval.id);
  expect(await app.runApproved(answer.approval.id)).toMatchObject({ status: 'ok' });
  return answer.approval.id;
}

beforeAll(async () => {
  app = await createTestApp({
    environment: { APP_ORIGIN: 'https://superseo.codonic.dev' },
    plugins: [nimerpayPlugin],
    outside: (input, init) => pay.fetch(input, init),
  });
  worker = await createTestWorker(app);
  pay = createFakeNimerPay({ clock: app.clock, manifest: cataloguePath });
  pay.eventsTo(async (body, headers) => {
    const response = await app.main.http.inject({
      method: 'POST',
      url: '/hooks/nimerpay',
      headers,
      payload: Buffer.from(body),
    });
    return response.statusCode;
  });
});

afterAll(async () => {
  await worker.close();
  await app.close();
});

describe('whole billing life over real billing/catalogue.yaml', () => {
  it('runs from setup through purchase (out-of-order duplicate events), renewal, failure/recovery, upgrade, cancel/resume, period end, and org deletion', async () => {
    // 1. Save plans before selling, then configure NimerPay and load the real catalogue.
    for (const [plan, peopleLimit] of [
      ['solo', 5],
      ['studio', 25],
    ] as const) {
      await app.staff.admin.ok('plan.save', {
        key: plan,
        name: plan === 'solo' ? 'Solo' : 'Studio',
        limits: { ...noLimits, people: peopleLimit } as never,
        is_offered: false,
      });
    }
    const [connector] = await query("select id from provider_apps where provider = 'nimerpay'");
    await app.staff.owner.ok('connector.key_set', {
      connector_id: connector.id,
      credential: pay.credential,
    });
    await enqueueLatest('billing.catalogue');
    expect(outcomes(await workThrough(), 'billing.catalogue')).toEqual(['done']);

    for (const [plan, peopleLimit] of [
      ['solo', 5],
      ['studio', 25],
    ] as const) {
      await app.staff.admin.ok('plan.save', {
        key: plan,
        name: plan === 'solo' ? 'Solo' : 'Studio',
        limits: { ...noLimits, people: peopleLimit } as never,
        is_offered: true,
      });
    }

    // 2. Ask and approve `solo` -> waits as `to_pay`.
    await approveOperation('billing.plan_change', { plan: 'solo' });
    expect((await app.as.owner.ok('billing.get', {})).change).toMatchObject({
      changes: 'plan',
      state: 'to_pay',
    });

    // 3. Open payment page and pay with US seller.
    const checkout = await app.as.owner.ok('billing.portal_open', {});
    expect(checkout.opens).toBe('checkout');
    if (typeof checkout.url !== 'string') throw new Error('Expected a checkout URL');
    const eventStart = pay.events.length;
    await pay.completeCheckout(checkout.url, { country: 'US' });
    const sent = pay.events.slice(eventStart);
    expect(sent.length).toBeGreaterThan(0);

    // Deliver the same events twice and in reverse order: idempotent, no double assignment.
    for (const event of [...sent].reverse()) await pay.resend(event.id);
    for (const event of sent) await pay.resend(event.id);
    await worker.add('billing.read', { org_id }, { key: `billing.read:${org_id}` });
    expect(outcomes(await workThrough(), 'billing.read')).toEqual(['done']);

    const afterBuy = await orgRow();
    expect(afterBuy?.plan).toBe('solo');
    expect(afterBuy?.billing_change).toBeNull();
    expect(afterBuy?.billing_state?.more).toMatchObject({
      seller: 'us-llc',
      has_card: true,
      price: { amount_cents: 1900, currency: 'USD', tax: 'added' },
    });
    expect((await app.as.owner.ok('billing.get', {})).payment).toMatchObject({
      state: 'active',
      is_test: true,
      needs_card: false,
    });

    // 4. Renewal.
    const firstPeriodEnd = new Date(afterBuy?.billing_state?.subscription?.period_end as string);
    await app.clock.advanceTo(firstPeriodEnd);
    await renewSessions();
    await pay.renew(org_id);
    await worker.add('billing.read', { org_id }, { key: `billing.read:${org_id}` });
    await workThrough();
    const afterRenew = await orgRow();
    expect(afterRenew?.plan).toBe('solo');
    expect(Date.parse(afterRenew?.billing_state?.subscription?.period_end as string)).toBeGreaterThan(
      firstPeriodEnd.getTime(),
    );

    // 5. Failed renewal and recovery.
    const secondPeriodEnd = new Date(afterRenew?.billing_state?.subscription?.period_end as string);
    await app.clock.advanceTo(secondPeriodEnd);
    await renewSessions();
    await pay.failRenewal(org_id);
    await worker.add('billing.read', { org_id }, { key: `billing.read:${org_id}` });
    await workThrough();
    const unpaidView = await app.as.owner.ok('billing.get', {});
    expect(unpaidView.plan.key).toBe('solo');
    expect(unpaidView.payment.state).toBe('past_due');
    expect(unpaidView.payment.needs_card).toBe(true);
    expect(unpaidView.payment.unpaid).toMatchObject({ amount_cents: 1900, currency: 'USD' });

    await pay.renew(org_id);
    await worker.add('billing.read', { org_id }, { key: `billing.read:${org_id}` });
    await workThrough();
    expect((await app.as.owner.ok('billing.get', {})).payment.state).toBe('active');

    // 6. Plan change (`solo` -> `studio`).
    await approveOperation('billing.plan_change', { plan: 'studio' });
    const upgradeCheckout = await app.as.owner.ok('billing.portal_open', {});
    expect(upgradeCheckout.opens).toBe('checkout');
    if (typeof upgradeCheckout.url !== 'string') throw new Error('Expected a checkout URL');
    await pay.completeCheckout(upgradeCheckout.url, { country: 'US' });
    await worker.add('billing.read', { org_id }, { key: `billing.read:${org_id}` });
    await workThrough();
    expect((await orgRow())?.plan).toBe('studio');

    // 7. Cancel, then take the cancellation back.
    await approveOperation('billing.cancel', {});
    await enqueueLatest('billing.apply');
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['done']);
    expect((await orgRow())?.ends_on).toEqual(expect.any(String));

    await approveOperation('billing.plan_change', { plan: 'studio' });
    await enqueueLatest('billing.apply');
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['done']);
    expect((await orgRow())?.ends_on).toBeNull();

    // 8. Cancel again and let the period end back to `internal`.
    await approveOperation('billing.cancel', {});
    await enqueueLatest('billing.apply');
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['done']);
    const endAt = new Date((await orgRow())?.billing_state?.access_until as string);
    await app.clock.advanceTo(endAt);
    await worker.add('billing.period_end', { org_id }, { key: `billing.period_end:${org_id}` });
    // First look sees NimerPay still `active`: moves to `internal` and schedules another look in 10 min.
    expect(outcomes(await workThrough(), 'billing.period_end')).toEqual(['waits']);
    expect((await orgRow())?.plan).toBe('internal');
    await pay.endPeriod(org_id);
    await app.clock.advance(10 * minute);
    expect(outcomes(await workThrough(), 'billing.period_end')).toEqual(['done']);
    expect((await orgRow())?.billing_state?.subscription?.state).toBe('canceled');

    // 9. Buy again and delete the organization -> `billing.forget` deletes the customer at NimerPay.
    await approveOperation('billing.plan_change', { plan: 'solo' });
    const rebuy = await app.as.owner.ok('billing.portal_open', {});
    if (typeof rebuy.url !== 'string') throw new Error('Expected a checkout URL');
    await pay.completeCheckout(rebuy.url, { country: 'US' });
    await worker.add('billing.read', { org_id }, { key: `billing.read:${org_id}` });
    await workThrough();
    expect((await orgRow())?.plan).toBe('solo');

    await approveOperation('org.delete', {});
    await enqueueLatest('data.delete');
    const deletionEnds = await workThrough();
    expect(outcomes(deletionEnds, 'data.delete')).toEqual(['done']);
    expect(outcomes(deletionEnds, 'billing.forget')).toEqual(['done']);
    expect(await orgRow()).toBeUndefined();

    const check = await pay.fetch(
      `https://sandbox.billing.office.codonic.dev/api/v1/customers/ext%3A${org_id}`,
      { headers: { authorization: `Bearer ${pay.credential.api_key}` } },
    );
    expect(check.status).toBe(404);
  }, 60_000);
});
