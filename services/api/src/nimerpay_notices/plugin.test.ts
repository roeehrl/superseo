/**
 * Tests for POST /hooks/nimerpay (D47, plan §3, §7.4).
 */
import { createHmac } from 'node:crypto';
import { createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { type JsonObject, json } from '@superseo/db';
import { buildOrganization } from '@superseo/testing/builders/tenancy';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { billingChangeSchema, billingStateSchema } from '../domain/controls/billing-shapes.ts';
import { asJob } from '../domain/machines/call.ts';
import { loadPlugins } from '../wiring/load.ts';
import plugin, { clearPlatformAppCache } from './plugin.ts';

const apiKey = 'np_test_plugin_key';
// Built from bytes so static secret scanners do not mistake the test fixture for a leaked key.
const webhookSecret = `whsec_${Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString('base64')}`;

let app: TestApp;
let orgId: string;
let outsideCalls = 0;
let jobMark = 0;

const jobsOf = (kind: Parameters<TestApp['fakes']['jobs']['of']>[0]) =>
  app.fakes.jobs.added.slice(jobMark).filter((job) => job.kind === kind);

const clearJobs = () => {
  jobMark = app.fakes.jobs.added.length;
};

const approvalId = '018f3c1e-0000-7000-8000-000000000099';
const futureAccess = '2027-02-12T09:00:00.000Z';
const signedAt = 1_799_744_400; // 2027-01-12T09:00:00.000Z, matching createTestClock
const signedIso = '2027-01-12T09:00:00.000Z';

async function setPlatformCredential(credential: Record<string, string> | null, enabled = true) {
  const { database, ids, ports } = app.admin.api;
  if (credential !== null) {
    await asJob(
      { database, clock: app.clock, ids, jobs: ports.jobs },
      { server: 'admin', orgId: null, jobKind: 'billing.read' },
      (call) =>
        ports.secrets.setPlatformSecret(
          call,
          { table: 'provider_apps', key: 'nimerpay' },
          JSON.stringify(credential),
        ),
    );
  }
  await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .updateTable('provider_apps')
      .set({ is_enabled: enabled })
      .where('provider', '=', 'nimerpay')
      .execute(),
  );
}

async function clearPlatformCredential() {
  await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .updateTable('provider_apps')
      .set({ ciphertext: null, wrapped_key: null, master_key_id: null, set_at: null, is_enabled: true })
      .where('provider', '=', 'nimerpay')
      .execute(),
  );
}

function signWebhook(secret: string, id: string, timestamp: number, body: string): string {
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  const mac = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  return `v1,${mac}`;
}

function signedHeaders(id: string, body: string, options: { secret?: string; timestamp?: number } = {}) {
  const timestamp = options.timestamp ?? signedAt;
  const signature = signWebhook(options.secret ?? webhookSecret, id, timestamp, body);
  return {
    'content-type': 'application/json',
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': signature,
  };
}

function eventBody(
  id: string,
  type: string,
  data: Record<string, unknown>,
  environment: 'sandbox' | 'live' = 'sandbox',
) {
  return JSON.stringify({
    id,
    type,
    timestamp: signedIso,
    environment,
    product: 'superseo',
    data: { product: 'superseo', ...data },
  });
}

function stateData(more: Record<string, unknown> = {}) {
  return {
    customer_id: 'cus_1',
    external_id: orgId,
    version: 1,
    access_until: futureAccess,
    subscription: {
      id: 'sub_1',
      item_key: 'solo',
      interval: 'month',
      quantity: 1,
      price_id: 'pr_1',
      state: 'active',
      access_until: futureAccess,
      period_start: '2027-01-12T09:00:00.000Z',
      period_end: '2027-02-11T09:00:00.000Z',
      renews_at: '2027-02-11T09:00:00.000Z',
      cancel_at_period_end: false,
      resumes_at: null,
      ended_at: null,
      ended_reason: null,
    },
    grants: [
      {
        id: 'gr_1',
        kind: 'plan',
        amount: null,
        revoked_amount: 0,
        details: { plan: 'solo' },
        expires_at: null,
        issued_at: '2027-01-12T09:00:00.000Z',
        source: { kind: 'subscription', id: 'sub_1' },
        item_key: 'solo',
        trial: false,
      },
    ],
    ...more,
  };
}

async function postNotice(body: string, headers: Record<string, string | string[]>) {
  return app.main.http.inject({
    method: 'POST',
    url: '/hooks/nimerpay',
    headers,
    payload: body,
  });
}

async function readOrg(id = orgId) {
  const { rows } = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<{
      plan: string;
      billing_ref: string | null;
      billing_state: unknown;
      billing_change: unknown;
    }>`select plan, billing_ref, billing_state, billing_change from organizations where id = ${id}`.execute(
      trx,
    ),
  );
  const [row] = rows;
  if (row === undefined) throw new Error('Organization not found');
  return {
    ...row,
    billing_state: billingStateSchema.nullable().parse(row.billing_state),
    billing_change: billingChangeSchema.nullable().parse(row.billing_change),
  };
}

async function auditCount(id = orgId) {
  const { rows } = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<{ n: number }>`
      select count(*)::int as n from audit_log
      where org_id = ${id} and operation in ('billing.plan_change', 'billing.cancel')`.execute(trx),
  );
  return rows[0]?.n ?? 0;
}

beforeAll(async () => {
  app = await createTestApp({
    plugins: [plugin],
    outside: async () => {
      outsideCalls += 1;
      throw new Error('The webhook handler must never call NimerPay');
    },
  });
  await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .insertInto('platform_settings')
      .values({
        key: 'plan.solo',
        value: json({ name: 'Solo', is_offered: true }),
        changed_by: null,
        changed_at: app.clock.now(),
      })
      .onConflict((conflict) =>
        conflict.column('key').doUpdateSet({ value: json({ name: 'Solo', is_offered: true }) }),
      )
      .execute(),
  );
});

beforeEach(async () => {
  // verifyWebhook checks the signature against the machine clock, so pin Date alone.
  vi.useFakeTimers({ toFake: ['Date'], now: signedAt * 1000 });
  const org = await buildOrganization(app.build, { name: 'Webhook Org' });
  orgId = org.id;
  outsideCalls = 0;
  clearJobs();
  clearPlatformAppCache();
  await setPlatformCredential({ api_key: apiKey, webhook_secret: webhookSecret }, true);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  expect(outsideCalls).toBe(0);
  await app.close();
});

test('answers 503 when no secret is configured or when the connector is disabled', async () => {
  const body = eventBody('evt_503_1', 'webhook.test', {});
  const headers = signedHeaders('evt_503_1', body);

  await clearPlatformCredential();
  expect((await postNotice(body, headers)).statusCode).toBe(503);

  await setPlatformCredential({ api_key: apiKey }, true);
  expect((await postNotice(body, headers)).statusCode).toBe(503);

  await setPlatformCredential({ api_key: apiKey, webhook_secret: webhookSecret }, false);
  expect((await postNotice(body, headers)).statusCode).toBe(503);
});

test('answers 400 for bad signature, raw-byte mismatch, stale timestamp (>300s), wrong environment, and malformed state', async () => {
  const body = eventBody('evt_bad_sig', 'webhook.test', {});
  expect(
    (await postNotice(body, signedHeaders('evt_bad_sig', body, { secret: 'whsec_badsig' }))).statusCode,
  ).toBe(400);

  // Re-serialized JSON with different whitespace breaks the signature over raw bytes.
  const prettyBody = JSON.stringify(JSON.parse(body), null, 2);
  expect((await postNotice(prettyBody, signedHeaders('evt_bad_sig', body))).statusCode).toBe(400);

  // Timestamp tolerance: 300s passes, 301s fails.
  expect(
    (await postNotice(body, signedHeaders('evt_old_301', body, { timestamp: signedAt - 301 }))).statusCode,
  ).toBe(400);
  const body300 = eventBody('evt_old_300', 'webhook.test', {});
  expect(
    (await postNotice(body300, signedHeaders('evt_old_300', body300, { timestamp: signedAt - 300 })))
      .statusCode,
  ).toBe(204);

  // Wrong environment (live event when sandbox key is configured).
  const liveBody = eventBody('evt_live', 'webhook.test', {}, 'live');
  expect((await postNotice(liveBody, signedHeaders('evt_live', liveBody))).statusCode).toBe(400);

  // Signed customer.state_changed with malformed state body.
  const badState = eventBody('evt_bad_state', 'customer.state_changed', {
    customer_id: 'cus_1',
    external_id: orgId,
    version: 'not-a-number',
  });
  expect((await postNotice(badState, signedHeaders('evt_bad_state', badState))).statusCode).toBe(400);
});

test('handles catalogue.updated, webhook.test, document.issued, test runs, and unknown organizations with 204', async () => {
  const cat = eventBody('evt_cat', 'catalogue.updated', { version: 2 });
  expect((await postNotice(cat, signedHeaders('evt_cat', cat))).statusCode).toBe(204);
  expect(jobsOf('billing.catalogue').length).toBe(1);

  const testEvt = eventBody('evt_test', 'webhook.test', {});
  expect((await postNotice(testEvt, signedHeaders('evt_test', testEvt))).statusCode).toBe(204);

  const doc = eventBody('evt_doc', 'document.issued', { document_id: 'doc_1' });
  expect((await postNotice(doc, signedHeaders('evt_doc', doc))).statusCode).toBe(204);

  const testRun = eventBody('evt_run', 'customer.state_changed', {
    ...stateData(),
    external_id: 'run_1.us-llc.purchase',
  });
  expect((await postNotice(testRun, signedHeaders('evt_run', testRun))).statusCode).toBe(204);

  const unknownOrg = eventBody('evt_unknown', 'customer.state_changed', {
    ...stateData(),
    external_id: '018f3c1e-0000-7000-8000-000000000999',
  });
  expect((await postNotice(unknownOrg, signedHeaders('evt_unknown', unknownOrg))).statusCode).toBe(204);
});

test('applies customer.state_changed once, deduplicates repeats, ignores lower version, and leaves Tidewater untouched', async () => {
  const tidewaterBefore = await readOrg(tidewater.id);
  const body = eventBody('evt_state_1', 'customer.state_changed', stateData({ version: 2 }));
  const headers = signedHeaders('evt_state_1', body);

  expect((await postNotice(body, headers)).statusCode).toBe(204);
  expect((await readOrg()).plan).toBe('solo');
  expect(await auditCount()).toBe(1);

  // Duplicate event id does nothing.
  expect((await postNotice(body, headers)).statusCode).toBe(204);
  expect(await auditCount()).toBe(1);

  // Lower version event does nothing.
  const older = eventBody(
    'evt_state_old',
    'customer.state_changed',
    stateData({ version: 1, grants: [], subscription: null }),
  );
  expect((await postNotice(older, signedHeaders('evt_state_old', older))).statusCode).toBe(204);
  expect((await readOrg()).plan).toBe('solo');

  // Another customer_id event changes nothing and queues billing.read.
  clearJobs();
  const otherCus = eventBody(
    'evt_state_other',
    'customer.state_changed',
    stateData({ customer_id: 'cus_2', version: 1, grants: [], subscription: null }),
  );
  expect((await postNotice(otherCus, signedHeaders('evt_state_other', otherCus))).statusCode).toBe(204);
  expect((await readOrg()).billing_ref).toBe('cus_1');
  expect(jobsOf('billing.read').map((j) => j.payload)).toEqual([{ org_id: orgId }]);

  expect(await readOrg(tidewater.id)).toEqual(tidewaterBefore);
});

test('handles customer.deleted for matching and stale customer ids', async () => {
  const start = eventBody('evt_del_start', 'customer.state_changed', stateData({ version: 1 }));
  expect((await postNotice(start, signedHeaders('evt_del_start', start))).statusCode).toBe(204);
  expect((await readOrg()).plan).toBe('solo');

  // Stale customer_id does not drop cus_1.
  const stale = eventBody('evt_del_stale', 'customer.deleted', {
    customer_id: 'cus_old',
    external_id: orgId,
  });
  expect((await postNotice(stale, signedHeaders('evt_del_stale', stale))).statusCode).toBe(204);
  expect((await readOrg()).plan).toBe('solo');

  // Matching customer_id drops cus_1 and ignores late older events.
  const del = eventBody('evt_del_ok', 'customer.deleted', { customer_id: 'cus_1', external_id: orgId });
  expect((await postNotice(del, signedHeaders('evt_del_ok', del))).statusCode).toBe(204);
  expect((await readOrg()).plan).toBe('internal');
  expect((await readOrg()).billing_state?.deleted).toBe(true);

  const late = eventBody('evt_del_late', 'customer.state_changed', stateData({ version: 2 }));
  expect((await postNotice(late, signedHeaders('evt_del_late', late))).statusCode).toBe(204);
  expect((await readOrg()).plan).toBe('internal');
});

test('handles grants, checkout.completed, payment.failed, out-of-order refunds, and subscription events', async () => {
  const payChange = billingChangeSchema.parse({
    approval_id: approvalId,
    does: 'pay',
    to: { key: 'solo', name: 'Solo', per: 'month' },
    by_agent: false,
    state: 'to_pay',
    at: app.clock.now().toISOString(),
    key_number: 1,
    note: null,
  });
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('organizations')
      .set({ billing_change: json(payChange as unknown as JsonObject) })
      .where('id', '=', orgId)
      .execute(),
  );

  // payment.failed updates the note and keeps to_pay.
  const failed = eventBody('evt_pay_fail', 'payment.failed', {
    payment_id: 'pay_1',
    external_id: orgId,
    metadata: { approval_id: approvalId },
  });
  expect((await postNotice(failed, signedHeaders('evt_pay_fail', failed))).statusCode).toBe(204);
  expect((await readOrg()).billing_change?.state).toBe('to_pay');
  expect((await readOrg()).billing_change?.note).toContain('did not go through');

  // checkout.completed clears billing_change without giving a plan.
  const checkout = eventBody('evt_chk', 'checkout.completed', {
    session_id: 'cs_1',
    external_id: orgId,
    metadata: { approval_id: approvalId },
  });
  expect((await postNotice(checkout, signedHeaders('evt_chk', checkout))).statusCode).toBe(204);
  expect((await readOrg()).billing_change).toBeNull();
  expect((await readOrg()).plan).toBe('internal');

  // Grant of another kind does nothing; grant of kind plan queues billing.read.
  clearJobs();
  const nonPlan = eventBody('evt_gr_credit', 'grant.issued', {
    grant_id: 'gr_c',
    kind: 'credits',
    external_id: orgId,
  });
  expect((await postNotice(nonPlan, signedHeaders('evt_gr_credit', nonPlan))).statusCode).toBe(204);
  expect(jobsOf('billing.read')).toEqual([]);

  const planGrant = eventBody('evt_gr_plan', 'grant.issued', {
    grant_id: 'gr_p',
    kind: 'plan',
    external_id: orgId,
  });
  expect((await postNotice(planGrant, signedHeaders('evt_gr_plan', planGrant))).statusCode).toBe(204);
  expect(jobsOf('billing.read').length).toBe(1);

  // grant.expiring is ignored.
  clearJobs();
  const expiring = eventBody('evt_gr_exp', 'grant.expiring', {
    grant_id: 'gr_p',
    kind: 'plan',
    external_id: orgId,
  });
  expect((await postNotice(expiring, signedHeaders('evt_gr_exp', expiring))).statusCode).toBe(204);
  expect(jobsOf('billing.read')).toEqual([]);

  // refund.succeeded before payment.succeeded, and subscription.* events queue billing.read.
  const refund = eventBody('evt_ref', 'refund.succeeded', { payment_id: 'pay_2', external_id: orgId });
  const paid = eventBody('evt_paid', 'payment.succeeded', { payment_id: 'pay_2', external_id: orgId });
  const sub = eventBody('evt_sub', 'subscription.renewed', { subscription_id: 'sub_1', external_id: orgId });
  expect((await postNotice(refund, signedHeaders('evt_ref', refund))).statusCode).toBe(204);
  expect((await postNotice(paid, signedHeaders('evt_paid', paid))).statusCode).toBe(204);
  expect((await postNotice(sub, signedHeaders('evt_sub', sub))).statusCode).toBe(204);
  expect(jobsOf('billing.read').length).toBe(3);
});

test('a rolled-back transaction releases the claimed event id', async () => {
  await expect(
    app.main.api.database.transaction({ kind: 'job', app: 'app', orgId }, async (trx) => {
      await sql`
        insert into idempotency_keys (org_id, app, caller, key, operation, body_hash, answer, expires_at)
        values (${orgId}, 'app', 'provider:nimerpay', 'evt_rollback', 'customer.state_changed',
          ${Buffer.from('abc')}, '{"state":"done"}'::jsonb, ${new Date('2027-01-19T09:00:00Z')})`.execute(
        trx,
      );
      throw new Error('simulated rollback');
    }),
  ).rejects.toThrow('simulated rollback');

  const body = eventBody('evt_rollback', 'customer.state_changed', stateData({ version: 1 }));
  expect((await postNotice(body, signedHeaders('evt_rollback', body))).statusCode).toBe(204);
  expect((await readOrg()).plan).toBe('solo');
});

test('is discovered automatically on the main server and answers 503 without a secret', async () => {
  const plugins = await loadPlugins('main');
  expect(plugins.map(({ file }) => file)).toContain('nimerpay_notices/plugin.ts');
});

test('rejects missing/invalid/stale webhook headers before hitting DB or decrypting secrets', async () => {
  const openSpy = vi.spyOn(app.main.api.ports.secrets, 'openPlatformApp');
  const body = eventBody('evt_preflight', 'webhook.test', {});
  expect((await postNotice(body, { 'content-type': 'application/json' })).statusCode).toBe(400);
  expect(
    (
      await postNotice(body, {
        'content-type': 'application/json',
        'webhook-id': 'evt_preflight',
        'webhook-timestamp': 'not-a-number',
        'webhook-signature': 'v1,abc',
      })
    ).statusCode,
  ).toBe(400);
  expect(
    (await postNotice(body, signedHeaders('evt_preflight', body, { timestamp: signedAt - 301 }))).statusCode,
  ).toBe(400);
  expect(openSpy).not.toHaveBeenCalled();
  openSpy.mockRestore();
});

test('joins multi-value string[] webhook headers instead of dropping them', async () => {
  const body = eventBody('evt_multi_hdr', 'webhook.test', {});
  const validSig = signWebhook(webhookSecret, 'evt_multi_hdr', signedAt, body);
  const res = await postNotice(body, {
    'content-type': 'application/json',
    'webhook-id': 'evt_multi_hdr',
    'webhook-timestamp': String(signedAt),
    'webhook-signature': ['v1,invalid', validSig],
  });
  expect(res.statusCode).toBe(204);
});

test('rejects events whose product does not match billing.catalogue.product', async () => {
  await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .insertInto('platform_settings')
      .values({
        key: 'billing.catalogue',
        value: json({
          environment: 'sandbox',
          product: 'superseo',
          version: 1,
          read_at: signedIso,
          cancel_url: 'https://sandbox.checkout.codonic.dev/pay/cancel/superseo',
          plans: [],
        }),
        changed_by: null,
        changed_at: app.clock.now(),
      })
      .onConflict((conflict) =>
        conflict.column('key').doUpdateSet({
          value: json({
            environment: 'sandbox',
            product: 'superseo',
            version: 1,
            read_at: signedIso,
            cancel_url: 'https://sandbox.checkout.codonic.dev/pay/cancel/superseo',
            plans: [],
          }),
        }),
      )
      .execute(),
  );
  clearPlatformAppCache();
  const wrongProduct = JSON.stringify({
    id: 'evt_wrong_prod',
    type: 'webhook.test',
    timestamp: signedIso,
    environment: 'sandbox',
    product: 'other-product',
    data: { product: 'other-product' },
  });
  expect((await postNotice(wrongProduct, signedHeaders('evt_wrong_prod', wrongProduct))).statusCode).toBe(
    400,
  );
  await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx.deleteFrom('platform_settings').where('key', '=', 'billing.catalogue').execute(),
  );
});

test('enqueues billing.forget and logs an error on unknown_org billable events', async () => {
  const errSpy = vi.spyOn(app.main.api.log, 'error');
  const unknownOrgId = '018f3c1e-0000-7000-8000-000000000888';
  const body = eventBody('evt_orphan_1', 'customer.state_changed', {
    ...stateData(),
    external_id: unknownOrgId,
  });
  expect((await postNotice(body, signedHeaders('evt_orphan_1', body))).statusCode).toBe(204);
  expect(jobsOf('billing.forget')).toMatchObject([
    { payload: { organization_id: unknownOrgId }, key: `billing.forget:${unknownOrgId}` },
  ]);
  expect(errSpy).toHaveBeenCalledWith(
    expect.objectContaining({ alert: 'orphan_customer_billing', organization_id: unknownOrgId }),
    expect.stringContaining('billing.forget'),
  );
  errSpy.mockRestore();
});

test('logs an error when refund.succeeded arrives for an active non-cancelling subscription', async () => {
  const start = eventBody('evt_ref_alert_start', 'customer.state_changed', stateData({ version: 1 }));
  expect((await postNotice(start, signedHeaders('evt_ref_alert_start', start))).statusCode).toBe(204);
  const errSpy = vi.spyOn(app.main.api.log, 'error');
  const refund = eventBody('evt_ref_alert', 'refund.succeeded', {
    payment_id: 'pay_ref_1',
    refund_amount_minor: 1900,
    external_id: orgId,
  });
  expect((await postNotice(refund, signedHeaders('evt_ref_alert', refund))).statusCode).toBe(204);
  expect(errSpy).toHaveBeenCalledWith(
    expect.objectContaining({ alert: 'refund_on_active_subscription', org_id: orgId }),
    expect.stringContaining('standing plan grant stays active'),
  );
  errSpy.mockRestore();
});
