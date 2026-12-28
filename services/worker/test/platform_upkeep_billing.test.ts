/**
 * NimerPay billing jobs over `createFakeNimerPay`: `billing.apply`, `billing.read`, `billing.period_end`,
 * `billing.catalogue`, `billing.forget`, and the `billing contact` event consumer (D47, plan §4.3–4.5, §7.5).
 */
import {
  type BillingState,
  billingCatalogueKey,
  billingStateSchema,
} from '@superseo/api/domain/controls/billing-shapes';
import {
  billingToAsk,
  emailHash,
  keepCatalogue,
  keepCustomer,
  nextBillingKey,
  refuseBilling,
} from '@superseo/api/domain/controls/index';
import { asJob } from '@superseo/api/machines';
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { buildOrganization } from '@superseo/testing/builders/tenancy';
import { createFakeNimerPay, type FakeNimerPay } from '@superseo/testing/fakes/nimerpay';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import nimerpayPlugin from '../../api/src/nimerpay_notices/plugin.ts';
import type { JobEnd } from '../src/runner.ts';
import { payers } from '../src/schedule/targets.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const org_id = codonic.id;
const noLimits = Object.fromEntries(planLimits.map(({ key }) => [key, null])) as Record<PlanLimitKey, null>;

const makeManifest = (more: object = {}) => ({
  customers_are: 'organisations',
  return_urls: { sandbox: ['https://app.superseo.example/settings'], live: [] },
  plans: {
    solo: {
      name: { en: 'Solo' },
      prices: [
        { seller: 'us-llc', USD: 19, tax: 'added', every: 'month' },
        { seller: 'il-dealer', ILS: 69, tax: 'included', every: 'month' },
      ],
      grants: [{ kind: 'plan', plan: 'solo' }],
    },
    studio: {
      name: { en: 'Studio' },
      prices: [
        { seller: 'us-llc', USD: 49, tax: 'added', every: 'month' },
        { seller: 'il-dealer', ILS: 179, tax: 'included', every: 'month' },
      ],
      grants: [{ kind: 'plan', plan: 'studio' }],
    },
  },
  ...more,
});

let app: TestApp;
let worker: TestWorker;
let pay: FakeNimerPay;
let activeFetch: typeof fetch;
let connectorId: string;
let deliverEvents = true;

const query = async (text: string, values: unknown[] = []) =>
  (await app.database.pool('superseo_owner').query(text, values)).rows;

const renewSessions = async () => {
  const now = app.clock.now();
  await query('update sessions set signed_in_at = $1, last_used_at = $1, expires_at = $2', [
    now,
    new Date(now.getTime() + 30 * day),
  ]);
};

const orgRow = async (id = org_id) => {
  const [row] = await query(
    `select plan, billing_ref, billing_state, billing_change, billing_contact, plan_ends_on::text as ends_on
     from organizations where id = $1`,
    [id],
  );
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

const asOrgJob = <Result>(id: string, work: (call: PortCall<Trx>) => Promise<Result>) =>
  asJob(
    {
      database: app.main.api.database,
      clock: app.clock,
      ids: app.main.api.ids,
      jobs: app.main.api.ports.jobs,
    },
    { server: 'main', orgId: id, jobKind: 'billing.read' },
    work,
  );

const asAdminJob = <Result>(work: (call: PortCall<Trx>) => Promise<Result>) =>
  asJob(
    {
      database: app.admin.api.database,
      clock: app.clock,
      ids: app.admin.api.ids,
      jobs: app.admin.api.ports.jobs,
    },
    { server: 'admin', orgId: null, jobKind: 'billing.catalogue' },
    work,
  );

const enqueueLatest = async (kind: JobKind) => {
  const job = app.fakes.jobs.of(kind).at(-1);
  if (job === undefined) throw new Error(`Nothing queued ${kind}`);
  await worker.add(kind, job.payload, { ...(job.key == null ? {} : { key: job.key }) });
};

const hookEvents = (target: FakeNimerPay) => {
  target.eventsTo(async (body, headers) => {
    if (!deliverEvents) return 503;
    const response = await app.main.http.inject({
      method: 'POST',
      url: '/hooks/nimerpay',
      headers,
      payload: Buffer.from(body),
    });
    return response.statusCode;
  });
};

const approved = async (name: 'billing.plan_change' | 'billing.cancel', input: object): Promise<string> => {
  await renewSessions();
  const answer = await app.as.owner.call(name, input as never);
  if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
  await app.approve(answer.approval.id);
  expect(await app.runApproved(answer.approval.id)).toMatchObject({ status: 'ok' });
  return answer.approval.id;
};

const seedCatalogueFromFake = async () => {
  await renewSessions();
  await worker.add('billing.catalogue', {});
  expect(outcomes(await workThrough(), 'billing.catalogue')).toEqual(['done']);
};

const buyPlan = async (plan: 'solo' | 'studio', country: 'US' | 'IL' = 'US') => {
  await approved('billing.plan_change', { plan });
  const { url } = await app.as.owner.ok('billing.portal_open', {});
  if (typeof url !== 'string') throw new Error('Expected a checkout URL');
  const result = await pay.completeCheckout(url, { country });
  await worker.add('billing.read', { org_id }, { key: `billing.read:${org_id}` });
  await workThrough();
  return { url, payment_id: result.payment_id ?? '' };
};

beforeAll(async () => {
  app = await createTestApp({
    plugins: [nimerpayPlugin],
    outside: (input, init) => activeFetch(input, init),
  });
  worker = await createTestWorker(app);
  const [row] = await query("select id from provider_apps where provider = 'nimerpay'");
  connectorId = row.id;
  pay = createFakeNimerPay({ clock: app.clock, manifest: makeManifest() });
  activeFetch = pay.fetch;
  hookEvents(pay);

  await app.staff.owner.ok('connector.key_set', {
    connector_id: connectorId,
    credential: pay.credential,
  });
  await seedCatalogueFromFake();
  for (const [plan, peopleLimit] of [
    ['solo', 19],
    ['studio', 49],
  ] as const) {
    await app.staff.admin.ok('plan.save', {
      key: plan,
      name: plan.toUpperCase(),
      limits: { ...noLimits, people: peopleLimit } as never,
      is_offered: true,
    });
  }
});

afterAll(async () => {
  await worker.close();
  await app.close();
});

beforeEach(async () => {
  deliverEvents = true;
  await worker.pool.query('delete from graphile_worker._private_jobs');
  await query("update provider_apps set is_enabled = true where provider = 'nimerpay'");
  await query(
    `update organizations
     set plan = 'internal', billing_ref = null, billing_state = null, billing_change = null,
         billing_contact = null, plan_ends_on = null
     where id = $1`,
    [org_id],
  );
  await renewSessions();
  pay = createFakeNimerPay({ clock: app.clock, manifest: makeManifest() });
  activeFetch = pay.fetch;
  hookEvents(pay);
  await seedCatalogueFromFake();
});

describe('billing.apply', () => {
  it('cancels a paid plan at period end and then resumes it', async () => {
    await buyPlan('solo');
    expect((await orgRow()).plan).toBe('solo');

    await approved('billing.cancel', {});
    await enqueueLatest('billing.apply');
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['done']);
    const afterCancel = await orgRow();
    expect(afterCancel.billing_change).toBeNull();
    expect(afterCancel.ends_on).toEqual(expect.any(String));
    expect(afterCancel.billing_state?.subscription?.cancel_at_period_end).toBe(true);

    // Resume the cancelled plan.
    await approved('billing.plan_change', { plan: 'solo' });
    await enqueueLatest('billing.apply');
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['done']);
    const afterResume = await orgRow();
    expect(afterResume.billing_change).toBeNull();
    expect(afterResume.ends_on).toBeNull();
    expect(afterResume.billing_state?.subscription?.cancel_at_period_end).toBe(false);
  });

  it('clears the wait when the owner already cancelled on NimerPay page (equal version)', async () => {
    await buyPlan('solo');
    await approved('billing.cancel', {});
    // Cancel on NimerPay's page directly before billing.apply runs.
    await pay.cancelAtPage(org_id);
    await enqueueLatest('billing.apply');
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['done']);
    expect((await orgRow()).billing_change).toBeNull();
    expect((await orgRow()).billing_state?.subscription?.cancel_at_period_end).toBe(true);
  });

  it('rotates write keys after idempotency_in_progress / internal_error and gives up after key 4', async () => {
    await buyPlan('solo');
    const approvalId = await approved('billing.cancel', {});
    // First break-off as running, then succeed on the next key.
    pay.breakOff(1, 'running');
    await enqueueLatest('billing.apply');
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['waits']);
    expect((await orgRow()).billing_change).toMatchObject({ state: 'waiting', key_number: 2 });
    await app.clock.advance(minute);
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['done']);
    expect((await orgRow()).billing_change).toBeNull();
    expect((await orgRow()).billing_state?.subscription?.cancel_at_period_end).toBe(true);

    // Resume and exhaust all 4 keys with broken `internal_error`.
    await approved('billing.plan_change', { plan: 'solo' });
    pay.breakOff(4, 'broken');
    await enqueueLatest('billing.apply');
    for (const expectedKey of [2, 3, 4]) {
      expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['waits']);
      expect((await orgRow()).billing_change).toMatchObject({ state: 'waiting', key_number: expectedKey });
      await app.clock.advance(minute);
    }
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['done']);
    expect((await orgRow()).billing_change).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('did not confirm'),
    });
    expect(approvalId).toBeTruthy();
  });

  it('waits while the connector is switched off without using up a try', async () => {
    await buyPlan('solo');
    await approved('billing.cancel', {});
    await query("update provider_apps set is_enabled = false where provider = 'nimerpay'");
    await enqueueLatest('billing.apply');
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['waits']);
    expect((await orgRow()).billing_change).toMatchObject({ state: 'waiting' });
    expect((await worker.queued('billing.apply'))[0]?.attempts).toBe(0);
  });

  it('handles gaveUp after two weeks offline by refusing and enqueueing billing.read', async () => {
    await buyPlan('solo');
    await approved('billing.cancel', {});
    await enqueueLatest('billing.apply');
    const waits = [minute, 5 * minute, 30 * minute, 2 * hour, ...Array.from({ length: 14 }, () => day)];
    const ends: string[] = [];
    await pay.offline(async () => {
      ends.push(...outcomes(await workThrough(), 'billing.apply'));
      for (const wait of waits) {
        await app.clock.advance(wait);
        ends.push(...outcomes(await workThrough(), 'billing.apply'));
      }
    });
    expect(ends.at(-1)).toBe('failed');
    expect((await orgRow()).billing_change).toMatchObject({
      state: 'refused',
      note: expect.stringContaining('your invoices'),
    });
    expect(await worker.queued('billing.read')).toMatchObject([{ payload: { org_id } }]);
  }, 30_000);

  it('exposes clean wave-2 controls imports for billingToAsk, nextBillingKey, refuseBilling', async () => {
    await buyPlan('solo');
    const approvalId = await approved('billing.cancel', {});
    const ask = await asOrgJob(org_id, (call) => billingToAsk(call, approvalId));
    expect(ask?.method).toBe('cancel_subscription');
    const next = await asOrgJob(org_id, (call) => nextBillingKey(call, approvalId));
    expect(next?.key_number).toBe(2);
    await asOrgJob(org_id, (call) => refuseBilling(call, approvalId, 'No thanks'));
    expect((await orgRow()).billing_change).toMatchObject({ state: 'refused', note: 'No thanks' });
  });
});

describe('billing.read', () => {
  it('stores `more` with tax from catalogue and marks a declined change of plan', async () => {
    await buyPlan('solo', 'US');
    const first = await orgRow();
    expect(first.billing_state?.more).toMatchObject({
      seller: 'us-llc',
      has_card: true,
      price: { amount_cents: 1900, currency: 'USD', tax: 'added' },
    });

    await approved('billing.plan_change', { plan: 'studio' });
    const { url } = await app.as.owner.ok('billing.portal_open', {});
    if (typeof url !== 'string') throw new Error('Expected a checkout URL');
    await pay.declineChange(url);
    await worker.add('billing.read', { org_id }, { key: `billing.read:${org_id}` });
    expect(outcomes(await workThrough(), 'billing.read')).toEqual(['done']);
    expect((await orgRow()).billing_change).toMatchObject({
      state: 'to_pay',
      note: 'The payment did not go through. Nothing was charged. Open the payment page and try again.',
    });
  });

  it('fails loudly on an unsaved plan and leaves the organization on its previous plan', async () => {
    const unsavedManifest = makeManifest({
      plans: {
        ...makeManifest().plans,
        unlisted: {
          name: { en: 'Unlisted' },
          prices: [{ seller: 'us-llc', USD: 99, tax: 'added', every: 'month' }],
          grants: [{ kind: 'plan', plan: 'unlisted' }],
        },
      },
    });
    await pay.changeCatalogue(unsavedManifest);
    await seedCatalogueFromFake();
    await asOrgJob(org_id, (call) =>
      keepCustomer(
        call,
        {
          environment: 'sandbox',
          customer_id: 'cus_unsaved',
          version: 1,
          access_until: new Date(app.clock.now().getTime() + 30 * day).toISOString(),
          subscription: {
            id: 'sub_unsaved',
            item_key: 'unlisted',
            interval: 'month',
            state: 'active',
            period_start: app.clock.now().toISOString(),
            period_end: new Date(app.clock.now().getTime() + 30 * day).toISOString(),
            renews_at: new Date(app.clock.now().getTime() + 30 * day).toISOString(),
            access_until: new Date(app.clock.now().getTime() + 30 * day).toISOString(),
            cancel_at_period_end: false,
            resumes_at: null,
            ended_at: null,
            ended_reason: null,
          },
          grants: [
            {
              id: 'gr_unsaved',
              kind: 'plan',
              details: { plan: 'unlisted' },
              expires_at: null,
              issued_at: app.clock.now().toISOString(),
              source: { kind: 'subscription', id: 'sub_unsaved' },
              trial: false,
            },
          ],
        },
        'read',
      ),
    );
    // Point fake fetch to return that unsaved plan on customer read.
    const realFetch = pay.fetch;
    activeFetch = async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes(`/customers/ext%3A${org_id}`)) {
        const at = app.clock.now().toISOString();
        const laterAt = new Date(app.clock.now().getTime() + 30 * day).toISOString();
        return Response.json({
          environment: 'sandbox',
          data: {
            id: 'cus_unsaved',
            external_id: org_id,
            version: 2,
            access_until: laterAt,
            seller: 'us-llc',
            email: people.dana.email,
            payment_methods: [{ status: 'active' }],
            subscription: {
              id: 'sub_unsaved',
              item_key: 'unlisted',
              interval: 'month',
              quantity: 1,
              price_id: 'prc_unlisted',
              state: 'active',
              access_until: laterAt,
              period_start: at,
              period_end: laterAt,
              renews_at: laterAt,
              cancel_at_period_end: false,
              resumes_at: null,
              ended_at: null,
              ended_reason: null,
            },
            grants: [
              {
                id: 'gr_unsaved',
                kind: 'plan',
                amount: null,
                revoked_amount: 0,
                details: { plan: 'unlisted' },
                expires_at: null,
                issued_at: at,
                source: { kind: 'subscription', id: 'sub_unsaved' },
                item_key: 'unlisted',
                trial: false,
              },
            ],
          },
        });
      }
      if (url.includes('/subscriptions/sub_unsaved')) {
        return Response.json({
          environment: 'sandbox',
          data: {
            id: 'sub_unsaved',
            item_key: 'unlisted',
            interval: 'month',
            state: 'active',
            price: { amount_minor: 9900, currency: 'USD' },
            price_id: 'prc_unlisted',
            seller: 'us-llc',
            pending_change: null,
            price_change: null,
            invoices: [],
          },
        });
      }
      return realFetch(input, init);
    };
    await worker.add('billing.read', { org_id });
    expect(outcomes(await workThrough(), 'billing.read')).toEqual(['failed']);
    const [job] = await worker.queued('billing.read');
    expect(job?.last_error).toContain('unlisted');
    expect(job?.last_error).toContain('not saved in the admin app');
    expect((await orgRow()).plan).toBe('internal');
  });

  it('never drops a live copy on a sandbox 404', async () => {
    const liveState: BillingState = billingStateSchema.parse({
      environment: 'live',
      customer_id: 'cus_live',
      version: 5,
      deleted: false,
      gives: 'solo',
      applied: 'solo',
      access_until: new Date(app.clock.now().getTime() + 30 * day).toISOString(),
      subscription: null,
      grants: [],
      kept_at: app.clock.now().toISOString(),
      more: null,
    });
    await query(
      `update organizations set plan = 'solo', billing_ref = 'cus_live', billing_state = $2::jsonb where id = $1`,
      [org_id, JSON.stringify(liveState)],
    );
    await worker.add('billing.read', { org_id });
    expect(outcomes(await workThrough(), 'billing.read')).toEqual(['done']);
    const row = await orgRow();
    expect(row.plan).toBe('solo');
    expect(row.billing_ref).toBe('cus_live');
    expect(row.billing_state?.deleted).toBe(false);
    expect(row.billing_state?.environment).toBe('live');
  });

  it('syncs the billing contact when the original owner is demoted and ignores bookkeeper addresses', async () => {
    await buyPlan('solo');
    // Verify the buyer (Dana, owner of Codonic) is tracked as billing_contact.
    expect((await orgRow()).billing_contact).toMatchObject({
      email_sha256: emailHash(people.dana.email),
    });

    // Promote Omar to owner so demoting Dana leaves an active owner to take over.
    await query(`update memberships set role = 'owner' where org_id = $1 and identity_id = $2`, [
      org_id,
      people.omar.identityId,
    ]);
    await query(`update memberships set role = 'admin' where org_id = $1 and identity_id = $2`, [
      org_id,
      people.dana.identityId,
    ]);
    await worker.add('billing.read', { org_id });
    expect(outcomes(await workThrough(), 'billing.read')).toEqual(['done']);
    expect((await orgRow()).billing_contact).toMatchObject({
      email_sha256: emailHash(people.omar.email),
    });

    // Reset roles back for cleanliness and simulate a bookkeeper address set directly on NimerPay's page.
    await query(`update memberships set role = 'owner' where org_id = $1 and identity_id = $2`, [
      org_id,
      people.dana.identityId,
    ]);
    await query(`update memberships set role = 'admin' where org_id = $1 and identity_id = $2`, [
      org_id,
      people.omar.identityId,
    ]);
    const realFetch = pay.fetch;
    activeFetch = async (input, init) => {
      const response = await realFetch(input, init);
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes(`/customers/ext%3A${org_id}`) && (init?.method ?? 'GET') === 'GET') {
        const body = (await response.json()) as { environment: string; data: Record<string, unknown> };
        body.data.email = 'bookkeeper@example.com';
        return Response.json(body, { status: response.status });
      }
      return response;
    };
    await worker.add('billing.read', { org_id });
    expect(outcomes(await workThrough(), 'billing.read')).toEqual(['done']);
    expect((await orgRow()).billing_contact).toBeNull();
  });

  it('heals lost events with the daily payers reading', async () => {
    deliverEvents = false;
    await buyPlan('solo');
    // Reset local copy as if events never arrived, keeping billing_ref.
    await query("update organizations set plan = 'internal', billing_state = null where id = $1", [org_id]);
    const targets = await app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      payers(trx, { orgId: org_id, now: app.clock.now() }),
    );
    expect(targets).toEqual([{ id: org_id, payload: {} }]);
    await worker.add('billing.read', { org_id });
    expect(outcomes(await workThrough(), 'billing.read')).toEqual(['done']);
    expect((await orgRow()).plan).toBe('solo');
  });

  it('leaves the plan after a plain refund and ends it on a withdrawal', async () => {
    const { payment_id } = await buyPlan('solo');
    await pay.refund(payment_id, { amount: 500 });
    await worker.add('billing.read', { org_id });
    expect(outcomes(await workThrough(), 'billing.read')).toEqual(['done']);
    expect((await orgRow()).plan).toBe('solo');

    await pay.refund(payment_id, { withdrawal: true });
    await worker.add('billing.read', { org_id });
    expect(outcomes(await workThrough(), 'billing.read')).toEqual(['done']);
    expect((await orgRow()).plan).toBe('internal');
  });
});

describe('billing.period_end', () => {
  it('moves a cancelled plan to internal immediately at access_until even while still active, then loops until ended', async () => {
    await buyPlan('solo');
    await approved('billing.cancel', {});
    await enqueueLatest('billing.apply');
    expect(outcomes(await workThrough(), 'billing.apply')).toEqual(['done']);
    const endAt = new Date((await orgRow()).billing_state?.access_until as string);

    // Before access_until: waits without calling NimerPay.
    await worker.add('billing.period_end', { org_id }, { key: `billing.period_end:${org_id}` });
    const askedBefore = pay.asked.length;
    expect(outcomes(await workThrough(), 'billing.period_end')).toEqual(['waits']);
    expect(pay.asked.length).toBe(askedBefore);

    // At access_until while NimerPay still says `active`: moves to internal and looks again in 10 min.
    await app.clock.advanceTo(endAt);
    expect(outcomes(await workThrough(), 'billing.period_end')).toEqual(['waits']);
    expect((await orgRow()).plan).toBe('internal');
    expect((await orgRow()).billing_state?.subscription?.state).toBe('active');
    const [nextJob] = await worker.queued('billing.period_end');
    expect(nextJob?.run_at).toEqual(new Date(endAt.getTime() + 10 * minute));

    // NimerPay finishes cancelling the subscription -> next run completes cleanly.
    await pay.endPeriod(org_id);
    await app.clock.advance(10 * minute);
    expect(outcomes(await workThrough(), 'billing.period_end')).toEqual(['done']);
    expect((await orgRow()).billing_state?.subscription?.state).toBe('canceled');
  });

  it('keeps a renewing plan when access_until moved forward', async () => {
    await buyPlan('solo');
    const accessUntil = new Date((await orgRow()).billing_state?.access_until as string);
    await app.clock.advanceTo(accessUntil);
    // Simulate a missed event so billing.period_end reads the renewed plan straight from NimerPay.
    deliverEvents = false;
    await pay.renew(org_id);
    deliverEvents = true;
    await worker.add('billing.period_end', { org_id }, { key: `billing.period_end:${org_id}` });
    expect(outcomes(await workThrough(), 'billing.period_end')).toEqual(['done']);
    expect((await orgRow()).plan).toBe('solo');
  });
});

describe('billing.catalogue', () => {
  it('refuses to switch from live to sandbox while live customer copies exist', async () => {
    const liveState: BillingState = billingStateSchema.parse({
      environment: 'live',
      customer_id: 'cus_live_guard',
      version: 1,
      deleted: false,
      gives: 'solo',
      applied: 'solo',
      access_until: null,
      subscription: null,
      grants: [],
      kept_at: app.clock.now().toISOString(),
      more: null,
    });
    await query(
      `update organizations set billing_ref = 'cus_live_guard', billing_state = $2::jsonb where id = $1`,
      [org_id, JSON.stringify(liveState)],
    );
    await asAdminJob((call) =>
      call.trx
        .updateTable('platform_settings')
        .set({
          value: JSON.stringify({
            environment: 'live',
            product: 'superseo',
            version: 1,
            read_at: app.clock.now().toISOString(),
            cancel_url: 'https://billing.office.codonic.dev/cancel',
            plans: [],
          }),
        })
        .where('key', '=', billingCatalogueKey)
        .execute(),
    );
    await worker.add('billing.catalogue', {});
    expect(outcomes(await workThrough(), 'billing.catalogue')).toEqual(['tried_again']);
    const [held] = await query('select value from platform_settings where key = $1', [billingCatalogueKey]);
    expect(held.value.environment).toBe('live');
  });

  it('queues billing.read for every customer when switching from sandbox to live', async () => {
    await query("update organizations set billing_ref = 'cus_sb' where id = $1", [org_id]);
    const liveApp = await createTestApp({
      environment: { DEPLOYMENT: 'production' },
      plugins: [nimerpayPlugin],
      outside: (input, init) => activeFetch(input, init),
    });
    const liveWorker = await createTestWorker(liveApp);
    try {
      const livePay = createFakeNimerPay({
        clock: liveApp.clock,
        environment: 'live',
        manifest: makeManifest({
          return_urls: { sandbox: [], live: ['https://app.superseo.example/settings'] },
        }),
      });
      activeFetch = livePay.fetch;
      const [conn] = await (
        await liveApp.database
          .pool('superseo_owner')
          .query("select id from provider_apps where provider = 'nimerpay'")
      ).rows;
      await liveApp.staff.owner.ok('connector.key_set', {
        connector_id: conn.id,
        credential: livePay.credential,
      });
      await liveApp.database.pool('superseo_owner').query(
        `insert into platform_settings (key, value) values ($1, $2::jsonb)
         on conflict (key) do update set value = excluded.value`,
        [
          billingCatalogueKey,
          JSON.stringify({
            environment: 'sandbox',
            product: 'superseo',
            version: 1,
            read_at: liveApp.clock.now().toISOString(),
            cancel_url: 'https://sandbox.billing.office.codonic.dev/cancel',
            plans: [],
          }),
        ],
      );
      await liveApp.database
        .pool('superseo_owner')
        .query("update organizations set billing_ref = 'cus_sb' where id = $1", [codonic.id]);
      await asJob(
        {
          database: liveApp.admin.api.database,
          clock: liveApp.clock,
          ids: liveApp.admin.api.ids,
          jobs: liveApp.admin.api.ports.jobs,
        },
        { server: 'admin', orgId: null, jobKind: 'billing.catalogue' },
        (call) =>
          keepCatalogue(call, {
            product: {
              environment: 'live',
              slug: 'superseo',
              name: 'SuperSEO',
              default_locale: 'en',
              locales: ['en'],
              customers_are: 'organisations',
              cancel_url: 'https://billing.office.codonic.dev/cancel',
            },
            catalogue: { environment: 'live', version: 2, plans: [] },
          }),
      );
      expect(liveApp.fakes.jobs.of('billing.read').at(-1)).toMatchObject({
        payload: { org_id: codonic.id },
        key: `billing.read:${codonic.id}`,
      });
    } finally {
      await liveWorker.close();
      await liveApp.close();
    }
  });
});

describe('billing.forget', () => {
  it('deletes a customer whose organization is gone, including one that opened a checkout page with no billing_ref', async () => {
    const mill = await buildOrganization(app.build, { name: 'Mill' });
    // Create a checkout session directly on NimerPay without writing billing_ref.
    const res = await pay.fetch('https://sandbox.billing.office.codonic.dev/api/v1/checkout_sessions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${pay.credential.api_key}`,
        'idempotency-key': 'orphan-checkout',
      },
      body: JSON.stringify({
        items: [{ key: 'solo', interval: 'month' }],
        customer: { external_id: mill.id, email: 'mill@example.com', name: 'Mill' },
        return_url: 'https://app.superseo.example/settings?section=billing',
      }),
    });
    const { data } = (await res.json()) as { data: { url: string } };
    await pay.completeCheckout(data.url);
    await query('delete from organizations where id = $1', [mill.id]);

    await worker.add('billing.forget', { organization_id: mill.id });
    expect(outcomes(await workThrough(), 'billing.forget')).toEqual(['done']);
    const after = await pay.fetch(
      `https://sandbox.billing.office.codonic.dev/api/v1/customers/ext%3A${mill.id}`,
      { headers: { authorization: `Bearer ${pay.credential.api_key}` } },
    );
    expect(after.status).toBe(404);
  });

  it('cancels a running subscription before retrying when a payment is unresolved or disputed', async () => {
    const { payment_id } = await buyPlan('solo');
    await pay.dispute(payment_id, 'open');
    await worker.add('billing.forget', { organization_id: org_id });
    expect(outcomes(await workThrough(), 'billing.forget')).toEqual(['tried_again']);

    const check = await pay.fetch(
      `https://sandbox.billing.office.codonic.dev/api/v1/customers/ext%3A${org_id}`,
      { headers: { authorization: `Bearer ${pay.credential.api_key}` } },
    );
    const { data } = (await check.json()) as { data: { subscription: { cancel_at_period_end: boolean } } };
    expect(data.subscription.cancel_at_period_end).toBe(true);

    // Resolve the dispute and move to the next UTC day (new key!).
    await pay.dispute(payment_id, 'won');
    await app.clock.advance(day);
    expect(outcomes(await workThrough(), 'billing.forget')).toEqual(['done']);
  });

  it('rotates write key across retry attempts on the same UTC day', async () => {
    const { payment_id } = await buyPlan('solo');
    await pay.dispute(payment_id, 'open');
    const seenKeys: string[] = [];
    const realFetch = activeFetch;
    activeFetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'DELETE' && url.includes('/customers/')) {
        const key = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get(
          'idempotency-key',
        );
        if (key !== null) seenKeys.push(key);
      }
      return realFetch(input, init);
    };
    try {
      await worker.add('billing.forget', { organization_id: org_id });
      expect(outcomes(await workThrough(), 'billing.forget')).toEqual(['tried_again']);
      await pay.dispute(payment_id, 'won');
      await app.clock.advance(hour);
      expect(outcomes(await workThrough(), 'billing.forget')).toEqual(['done']);
      expect(seenKeys.length).toBeGreaterThanOrEqual(2);
      expect(seenKeys[0]).not.toBe(seenKeys[1]);
    } finally {
      activeFetch = realFetch;
    }
  });
});

describe('billing contact consumer', () => {
  it('queues billing.read on member.role_set / member.remove only when billing_contact is set', async () => {
    await query('update organizations set billing_contact = null where id = $1', [org_id]);
    await app.as.owner.ok('member.role_set', {
      membership_id: people.omar.membershipId,
      role: 'member',
    } as never);
    await worker.add('event.dispatch');
    expect(outcomes(await workThrough(), 'billing.read')).toEqual([]);

    await buyPlan('solo');
    await worker.pool.query('delete from graphile_worker._private_jobs');
    await app.as.owner.ok('member.role_set', {
      membership_id: people.omar.membershipId,
      role: 'admin',
    } as never);
    await worker.add('event.dispatch');
    expect(outcomes(await workThrough(), 'billing.read')).toEqual(['done']);
  });
});
