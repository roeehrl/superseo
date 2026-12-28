/**
 * Tests for `keepCustomer`, `dropCustomer`, `contactToSet`, and `keepContact` (D47, plan §3.3, §4.5, §7.4).
 */
import { createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { buildOrganization } from '@superseo/testing/builders/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asJob } from '../machines/call.ts';
import { contactToSet, emailHash, keepContact } from './billing-contact.ts';
import { type BillingState, billingChangeSchema, billingStateSchema } from './billing-shapes.ts';
import { type CustomerStateInput, dropCustomer, keepCustomer, unsavedPlanMessage } from './billing-state.ts';

let app: TestApp;
let orgId: string;
let jobMark = 0;

const jobsOf = (kind: Parameters<TestApp['fakes']['jobs']['of']>[0]) =>
  app.fakes.jobs.added.slice(jobMark).filter((job) => job.kind === kind);

const clearJobs = () => {
  jobMark = app.fakes.jobs.added.length;
};

const baseNow = new Date('2027-01-12T09:00:00.000Z');
const futureAccess = '2027-02-12T09:00:00.000Z';
const pastAccess = '2027-01-10T09:00:00.000Z';
const approvalId = '018f3c1e-0000-7000-8000-000000000042';

const baseSub: NonNullable<CustomerStateInput['subscription']> = {
  id: 'sub_1',
  item_key: 'solo',
  interval: 'month',
  state: 'active',
  period_start: '2027-01-12T09:00:00.000Z',
  period_end: '2027-02-11T09:00:00.000Z',
  renews_at: '2027-02-11T09:00:00.000Z',
  access_until: futureAccess,
  cancel_at_period_end: false,
  resumes_at: null,
  ended_at: null,
  ended_reason: null,
};

const stateOf = (more: Partial<CustomerStateInput> = {}): CustomerStateInput => ({
  environment: 'sandbox',
  customer_id: 'cus_A',
  version: 1,
  access_until: futureAccess,
  subscription: baseSub,
  grants: [
    {
      id: 'gr_1',
      kind: 'plan',
      details: { plan: 'solo' },
      expires_at: null,
      issued_at: '2027-01-12T09:00:00.000Z',
      source: { kind: 'subscription', id: 'sub_1' },
      trial: false,
    },
  ],
  ...more,
});

const moreOf = (
  more: Partial<NonNullable<BillingState['more']>> = {},
): NonNullable<BillingState['more']> => ({
  of_version: 1,
  seller: 'us-llc',
  has_card: true,
  price: { amount_cents: 1900, currency: 'USD', tax: 'added' },
  pending_change: null,
  price_change: null,
  unpaid: null,
  read_at: baseNow.toISOString(),
  ...more,
});

async function inOrg<Result>(id: string, work: (call: PortCall<Trx>) => Promise<Result>): Promise<Result> {
  const { database, ids, ports } = app.main.api;
  return asJob(
    { database, clock: app.clock, ids, jobs: ports.jobs },
    { server: 'main', orgId: id, jobKind: 'billing.read' },
    work,
  );
}

async function readOrg(id = orgId) {
  const { rows } = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<{
      plan: string;
      billing_ref: string | null;
      billing_state: unknown;
      billing_change: unknown;
      billing_contact: unknown;
      plan_ends_on: string | null;
    }>`
      select plan, billing_ref, billing_state, billing_change, billing_contact, plan_ends_on::text as plan_ends_on
      from organizations where id = ${id}`.execute(trx),
  );
  const [row] = rows;
  if (row === undefined) throw new Error('Organization not found');
  return {
    ...row,
    billing_state: billingStateSchema.nullable().parse(row.billing_state),
    billing_change: billingChangeSchema.nullable().parse(row.billing_change),
  };
}

async function savePlanSetting(key: string, name: string) {
  await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .insertInto('platform_settings')
      .values({
        key: `plan.${key}`,
        value: json({ name, is_offered: true }),
        changed_by: null,
        changed_at: app.clock.now(),
      })
      .onConflict((conflict) =>
        conflict.column('key').doUpdateSet({ value: json({ name, is_offered: true }) }),
      )
      .execute(),
  );
}

async function auditRowsFor(id = orgId) {
  const { rows } = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<{ operation: string; details: Record<string, unknown> }>`
      select operation, details from audit_log
      where org_id = ${id} and operation in ('billing.plan_change', 'billing.cancel')
      order by at asc, id asc`.execute(trx),
  );
  return rows;
}

async function hubEventsFor(id = orgId) {
  const { rows } = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<{ name: string; record_kind: string; record_id: string }>`
      select name, record_kind, record_id from events
      where org_id = ${id} order by number asc`.execute(trx),
  );
  return rows;
}

async function resetOrg() {
  const org = await buildOrganization(app.build, { name: 'Billing State Test Org' });
  orgId = org.id;
  clearJobs();
  app.clock.set(baseNow);
}

beforeAll(async () => {
  app = await createTestApp();
  await savePlanSetting('solo', 'Solo');
  await savePlanSetting('studio', 'Studio');
});

beforeEach(async () => {
  await resetOrg();
});

afterAll(() => app.close());

describe('keepCustomer', () => {
  it('assigns a saved plan, writes audit row, queues period_end and read, and emits hub event', async () => {
    const result = await inOrg(orgId, (call) => keepCustomer(call, stateOf(), 'event'));
    expect(result).toEqual({ taken: true, unsaved: null, unsaved_reason: null });

    const org = await readOrg();
    expect(org.plan).toBe('solo');
    expect(org.billing_ref).toBe('cus_A');
    expect(org.billing_state).toMatchObject({
      environment: 'sandbox',
      customer_id: 'cus_A',
      version: 1,
      deleted: false,
      gives: 'solo',
      applied: 'solo',
    });

    expect(await auditRowsFor()).toEqual([
      { operation: 'billing.plan_change', details: { before: 'internal', after: 'solo' } },
    ]);
    expect(await hubEventsFor()).toEqual([
      { name: 'billing.plan_change', record_kind: 'organization', record_id: orgId },
    ]);
    expect(jobsOf('billing.read').map((j) => j.payload)).toEqual([{ org_id: orgId }]);
    expect(jobsOf('billing.period_end')).toMatchObject([
      { payload: { org_id: orgId }, run_at: new Date(futureAccess) },
    ]);
  });

  it('does not assign an unsaved plan, then assigns it at the same version once saved', async () => {
    const unsavedKey = 'enterprise_unbuilt';
    const input = stateOf({
      version: 5,
      subscription: { ...baseSub, item_key: unsavedKey },
      grants: [
        {
          id: 'gr_u',
          kind: 'plan',
          details: { plan: unsavedKey },
          expires_at: null,
          issued_at: baseNow.toISOString(),
          source: { kind: 'subscription', id: 'sub_1' },
        },
      ],
    });

    const first = await inOrg(orgId, (call) => keepCustomer(call, input, 'read', moreOf({ of_version: 5 })));
    expect(first).toEqual({ taken: true, unsaved: unsavedKey, unsaved_reason: 'missing' });
    expect(unsavedPlanMessage(unsavedKey, 'missing')).toContain('not saved in the admin app');

    let org = await readOrg();
    expect(org.plan).toBe('internal');
    expect(org.billing_state?.gives).toBe(unsavedKey);
    expect(org.billing_state?.applied).toBeNull();

    await savePlanSetting(unsavedKey, 'Enterprise');
    const second = await inOrg(orgId, (call) => keepCustomer(call, input, 'read', moreOf({ of_version: 5 })));
    expect(second).toEqual({ taken: true, unsaved: null, unsaved_reason: null });

    org = await readOrg();
    expect(org.plan).toBe(unsavedKey);
    expect(org.billing_state?.applied).toBe(unsavedKey);
    expect(await auditRowsFor()).toEqual([
      { operation: 'billing.plan_change', details: { before: 'internal', after: unsavedKey } },
    ]);
  });

  it('reports invalid plan keys that cannot be saved in the admin app', async () => {
    const invalidKey = 'team-2';
    const input = stateOf({
      version: 2,
      subscription: { ...baseSub, item_key: invalidKey },
      grants: [
        {
          id: 'gr_i',
          kind: 'plan',
          details: { plan: invalidKey },
          expires_at: null,
          issued_at: baseNow.toISOString(),
          source: { kind: 'subscription', id: 'sub_1' },
        },
      ],
    });

    const res = await inOrg(orgId, (call) => keepCustomer(call, input, 'read', moreOf({ of_version: 2 })));
    expect(res).toEqual({ taken: true, unsaved: invalidKey, unsaved_reason: 'invalid_key' });
    const message = unsavedPlanMessage(invalidKey, 'invalid_key');
    expect(message).toContain(invalidKey);
    expect(message).toContain('cannot be saved in the admin app');
    expect((await readOrg()).plan).toBe('internal');
  });

  it('re-evaluates heldPlan at the same version before and after access_until', async () => {
    await inOrg(orgId, (call) =>
      keepCustomer(call, stateOf({ version: 3 }), 'read', moreOf({ of_version: 3 })),
    );
    expect((await readOrg()).plan).toBe('solo');

    app.clock.set(new Date(futureAccess));
    await inOrg(orgId, (call) =>
      keepCustomer(call, stateOf({ version: 3 }), 'read', moreOf({ of_version: 3 })),
    );

    const org = await readOrg();
    expect(org.plan).toBe('internal');
    expect(org.billing_state?.gives).toBeNull();
    expect(org.billing_state?.applied).toBeNull();
    expect(await auditRowsFor()).toMatchObject([
      { operation: 'billing.plan_change', details: { before: 'internal', after: 'solo' } },
      { operation: 'billing.cancel', details: { before: 'solo', after: 'internal' } },
    ]);
  });

  it('ignores a lower version of the same customer', async () => {
    await inOrg(orgId, (call) =>
      keepCustomer(call, stateOf({ version: 4 }), 'read', moreOf({ of_version: 4 })),
    );
    const older = await inOrg(orgId, (call) =>
      keepCustomer(
        call,
        stateOf({
          version: 3,
          grants: [],
          subscription: null,
        }),
        'event',
      ),
    );
    expect(older).toEqual({ taken: false, unsaved: null, unsaved_reason: null });
    expect((await readOrg()).plan).toBe('solo');
    expect((await readOrg()).billing_state?.version).toBe(4);
  });

  it('stops late events for a deleted customer, but a reading lifts deleted', async () => {
    await inOrg(orgId, (call) =>
      keepCustomer(call, stateOf({ version: 2 }), 'read', moreOf({ of_version: 2 })),
    );
    await inOrg(orgId, (call) =>
      dropCustomer(call, { from: 'event', environment: 'sandbox', customer_id: 'cus_A' }),
    );
    expect((await readOrg()).billing_state?.deleted).toBe(true);
    expect((await readOrg()).plan).toBe('internal');

    const lateEvent = await inOrg(orgId, (call) => keepCustomer(call, stateOf({ version: 3 }), 'event'));
    expect(lateEvent.taken).toBe(false);
    expect((await readOrg()).billing_state?.deleted).toBe(true);

    const activeRead = await inOrg(orgId, (call) =>
      keepCustomer(call, stateOf({ version: 3 }), 'read', moreOf({ of_version: 3 })),
    );
    expect(activeRead.taken).toBe(true);
    expect((await readOrg()).billing_state?.deleted).toBe(false);
    expect((await readOrg()).plan).toBe('solo');
  });

  it('ignores an event for another customer_id and queues billing.read, while a read takes it', async () => {
    await inOrg(orgId, (call) => keepCustomer(call, stateOf({ customer_id: 'cus_A', version: 2 }), 'read'));
    clearJobs();

    const fromEvent = await inOrg(orgId, (call) =>
      keepCustomer(
        call,
        stateOf({ customer_id: 'cus_B', version: 1, grants: [], subscription: null }),
        'event',
      ),
    );
    expect(fromEvent.taken).toBe(false);
    expect((await readOrg()).billing_ref).toBe('cus_A');
    expect((await readOrg()).plan).toBe('solo');
    expect(jobsOf('billing.read').map((j) => j.payload)).toEqual([{ org_id: orgId }]);

    const fromRead = await inOrg(orgId, (call) =>
      keepCustomer(
        call,
        stateOf({
          customer_id: 'cus_B',
          version: 1,
          subscription: { ...baseSub, item_key: 'studio' },
          grants: [
            {
              id: 'gr_b',
              kind: 'plan',
              details: { plan: 'studio' },
              expires_at: null,
              issued_at: baseNow.toISOString(),
              source: { kind: 'subscription', id: 'sub_1' },
            },
          ],
        }),
        'read',
      ),
    );
    expect(fromRead.taken).toBe(true);
    expect((await readOrg()).billing_ref).toBe('cus_B');
    expect((await readOrg()).plan).toBe('studio');
  });

  it('ends a sandbox plan when the live customer gives none', async () => {
    await inOrg(orgId, (call) =>
      keepCustomer(call, stateOf({ environment: 'sandbox', version: 10 }), 'read'),
    );
    expect((await readOrg()).plan).toBe('solo');

    app.clock.advance(1_000);
    await inOrg(orgId, (call) =>
      keepCustomer(
        call,
        stateOf({ environment: 'live', customer_id: 'cus_live', version: 1, grants: [], subscription: null }),
        'read',
      ),
    );
    const org = await readOrg();
    expect(org.plan).toBe('internal');
    expect(org.billing_state).toMatchObject({ environment: 'live', customer_id: 'cus_live', applied: null });
    expect(await auditRowsFor()).toMatchObject([
      { operation: 'billing.plan_change', details: { before: 'internal', after: 'solo' } },
      { operation: 'billing.cancel', details: { before: 'solo', after: 'internal' } },
    ]);
  });

  it('keeps a platform-assigned plan when NimerPay stops giving the paid plan', async () => {
    await inOrg(orgId, (call) => keepCustomer(call, stateOf({ version: 1 }), 'read'));
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx.updateTable('organizations').set({ plan: 'studio' }).where('id', '=', orgId).execute(),
    );

    await inOrg(orgId, (call) =>
      keepCustomer(call, stateOf({ version: 2, grants: [], subscription: null }), 'read'),
    );
    const org = await readOrg();
    expect(org.plan).toBe('studio');
    expect(org.billing_state?.applied).toBeNull();
    expect((await auditRowsFor()).map((r) => r.operation)).toEqual(['billing.plan_change']);
  });

  it('writes no hub event for an equal state, and writes one when more.price changes', async () => {
    await inOrg(orgId, (call) =>
      keepCustomer(call, stateOf({ version: 1 }), 'read', moreOf({ of_version: 1 })),
    );
    const initialEvents = (await hubEventsFor()).length;

    app.clock.advance(60_000);
    await inOrg(orgId, (call) =>
      keepCustomer(
        call,
        stateOf({ version: 2 }),
        'read',
        moreOf({ of_version: 2, read_at: app.clock.now().toISOString() }),
      ),
    );
    expect((await hubEventsFor()).length).toBe(initialEvents);

    await inOrg(orgId, (call) =>
      keepCustomer(
        call,
        stateOf({ version: 2 }),
        'read',
        moreOf({
          of_version: 2,
          price: { amount_cents: 2900, currency: 'USD', tax: 'added' },
          read_at: app.clock.now().toISOString(),
        }),
      ),
    );
    const events = await hubEventsFor();
    expect(events.length).toBe(initialEvents + 1);
    expect(events.at(-1)?.name).toBe('billing.portal_open');
  });

  it('schedules billing.period_end from subscription.access_until when top-level access_until is null', async () => {
    clearJobs();
    await inOrg(orgId, (call) =>
      keepCustomer(
        call,
        stateOf({
          version: 1,
          access_until: null,
          subscription: { ...baseSub, access_until: futureAccess },
        }),
        'read',
        moreOf({ of_version: 1 }),
      ),
    );
    expect(jobsOf('billing.period_end')).toMatchObject([
      { payload: { org_id: orgId }, run_at: new Date(futureAccess) },
    ]);
  });

  it('clears billing_change when the matching pay, end, or resume is reflected', async () => {
    const payChange = billingChangeSchema.parse({
      approval_id: approvalId,
      does: 'pay',
      to: { key: 'solo', name: 'Solo', per: 'month' },
      by_agent: false,
      state: 'to_pay',
      at: baseNow.toISOString(),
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
    await inOrg(orgId, (call) => keepCustomer(call, stateOf({ version: 1 }), 'read'));
    expect((await readOrg()).billing_change).toBeNull();

    const endChange = billingChangeSchema.parse({
      approval_id: approvalId,
      does: 'end',
      to: null,
      by_agent: false,
      state: 'waiting',
      at: baseNow.toISOString(),
      key_number: 1,
      note: null,
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('organizations')
        .set({ billing_change: json(endChange as unknown as JsonObject) })
        .where('id', '=', orgId)
        .execute(),
    );
    await inOrg(orgId, (call) =>
      keepCustomer(
        call,
        stateOf({ version: 2, subscription: { ...baseSub, cancel_at_period_end: true } }),
        'read',
      ),
    );
    expect((await readOrg()).billing_change).toBeNull();
    expect((await readOrg()).plan_ends_on).toBe('2027-02-11');

    const resumeChange = billingChangeSchema.parse({
      approval_id: approvalId,
      does: 'resume',
      to: { key: 'solo', name: 'Solo', per: 'month' },
      by_agent: false,
      state: 'waiting',
      at: baseNow.toISOString(),
      key_number: 1,
      note: null,
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('organizations')
        .set({ billing_change: json(resumeChange as unknown as JsonObject) })
        .where('id', '=', orgId)
        .execute(),
    );
    await inOrg(orgId, (call) =>
      keepCustomer(
        call,
        stateOf({ version: 3, subscription: { ...baseSub, cancel_at_period_end: false } }),
        'read',
      ),
    );
    expect((await readOrg()).billing_change).toBeNull();
    expect((await readOrg()).plan_ends_on).toBeNull();
  });
});

describe('dropCustomer', () => {
  it('protects B when a late customer.deleted for A arrives', async () => {
    await inOrg(orgId, (call) => keepCustomer(call, stateOf({ customer_id: 'cus_B', version: 2 }), 'read'));
    clearJobs();

    const dropped = await inOrg(orgId, (call) =>
      dropCustomer(call, { from: 'event', environment: 'sandbox', customer_id: 'cus_A' }),
    );
    expect(dropped).toEqual({ dropped: false });
    expect((await readOrg()).plan).toBe('solo');
    expect((await readOrg()).billing_ref).toBe('cus_B');
    expect(jobsOf('billing.read').map((j) => j.payload)).toEqual([{ org_id: orgId }]);
  });

  it('never lets a sandbox 404 drop a live copy, and ignores late 404s with mismatched version', async () => {
    await inOrg(orgId, (call) =>
      keepCustomer(call, stateOf({ environment: 'live', customer_id: 'cus_live', version: 5 }), 'read'),
    );

    const sandbox404 = await inOrg(orgId, (call) =>
      dropCustomer(call, {
        from: 'read',
        environment: 'sandbox',
        expected: { customer_id: 'cus_live', version: 5 },
      }),
    );
    expect(sandbox404).toEqual({ dropped: false });
    expect((await readOrg()).plan).toBe('solo');

    const stale404 = await inOrg(orgId, (call) =>
      dropCustomer(call, {
        from: 'read',
        environment: 'live',
        expected: { customer_id: 'cus_live', version: 4 },
      }),
    );
    expect(stale404).toEqual({ dropped: false });
    expect((await readOrg()).plan).toBe('solo');

    const real404 = await inOrg(orgId, (call) =>
      dropCustomer(call, {
        from: 'read',
        environment: 'live',
        expected: { customer_id: 'cus_live', version: 5 },
      }),
    );
    expect(real404).toEqual({ dropped: true });
    const org = await readOrg();
    expect(org.plan).toBe('internal');
    expect(org.billing_ref).toBeNull();
    expect(org.billing_contact).toBeNull();
    expect(org.billing_state?.deleted).toBe(true);
    expect(org.billing_state?.gives).toBeNull();
    expect(org.billing_state?.applied).toBeNull();
  });

  it('clears billing_ref when there is no held copy and a read 404s', async () => {
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('organizations').set({ billing_ref: 'cus_ghost' }).where('id', '=', orgId).execute(),
    );
    const res = await inOrg(orgId, (call) =>
      dropCustomer(call, {
        from: 'read',
        environment: 'sandbox',
        expected: { customer_id: null, version: null },
      }),
    );
    expect(res).toEqual({ dropped: false });
    expect((await readOrg()).billing_ref).toBeNull();
  });

  it('leaves another organization untouched', async () => {
    const beforeOther = await readOrg(tidewater.id);
    await inOrg(orgId, (call) => keepCustomer(call, stateOf({ version: 1 }), 'read'));
    await inOrg(orgId, (call) =>
      dropCustomer(call, { from: 'event', environment: 'sandbox', customer_id: 'cus_A' }),
    );
    expect(await readOrg(tidewater.id)).toEqual(beforeOther);
  });
});

describe('contactToSet and keepContact', () => {
  async function addOwner(email: string, joinedAt: Date, locale: string | null = 'en', state = 'active') {
    const identity = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .insertInto('identities')
        .values({ email, name: email.split('@')[0] ?? '', locale, state: 'active' })
        .returning('id')
        .executeTakeFirstOrThrow(),
    );
    const membership = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .insertInto('memberships')
        .values({
          org_id: orgId,
          identity_id: identity.id,
          role: 'owner',
          state,
          joined_at: joinedAt,
          removed_at: state === 'removed' ? joinedAt : null,
        })
        .returning('id')
        .executeTakeFirstOrThrow(),
    );
    return { membership_id: membership.id, identity_id: identity.id, email };
  }

  it('covers all five cases of plan §4.5', async () => {
    const first = await addOwner('first@example.com', new Date('2026-01-01T00:00:00Z'), 'en');
    const second = await addOwner('second@example.com', new Date('2026-06-01T00:00:00Z'), 'he-IL');

    // 1. No billing_contact stored -> null
    expect(await inOrg(orgId, (call) => contactToSet(call, { email: first.email }))).toBeNull();

    // Record second owner as the billing contact.
    await inOrg(orgId, (call) => keepContact(call, second));
    expect((await readOrg()).billing_contact).toEqual({
      membership_id: second.membership_id,
      email_sha256: emailHash(second.email),
    });

    // 2. Stored owner still active and matches shown.email -> null
    expect(await inOrg(orgId, (call) => contactToSet(call, { email: 'SECOND@example.com' }))).toBeNull();

    // 3. Stored owner changes email -> returns same owner with new email
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('identities')
        .set({ email: 'second-new@example.com' })
        .where('id', '=', second.identity_id)
        .execute(),
    );
    expect(await inOrg(orgId, (call) => contactToSet(call, { email: second.email }))).toEqual({
      membership_id: second.membership_id,
      email: 'second-new@example.com',
      locale: 'he-IL',
    });

    // Interrupted run recovery: shown.email already matches new address -> syncs hash, returns null
    expect(await inOrg(orgId, (call) => contactToSet(call, { email: 'second-new@example.com' }))).toBeNull();
    expect((await readOrg()).billing_contact).toEqual({
      membership_id: second.membership_id,
      email_sha256: emailHash('second-new@example.com'),
    });

    // 4. Stored owner removed -> returns longest-standing active owner (first)
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('memberships')
        .set({ state: 'removed', removed_at: app.clock.now() })
        .where('id', '=', second.membership_id)
        .execute(),
    );
    expect(await inOrg(orgId, (call) => contactToSet(call, { email: 'second-new@example.com' }))).toEqual({
      membership_id: first.membership_id,
      email: first.email,
      locale: 'en',
    });

    // 5. Someone changed the contact directly on NimerPay's page -> clears billing_contact, returns null
    expect(await inOrg(orgId, (call) => contactToSet(call, { email: 'bookkeeper@example.com' }))).toBeNull();
    expect((await readOrg()).billing_contact).toBeNull();
  });

  it('clears billing_contact when shown.email is null and ignores invalid locales', async () => {
    const first = await addOwner('owner-null@example.com', new Date('2026-01-01T00:00:00Z'), 'english-bad');
    await inOrg(orgId, (call) => keepContact(call, first));
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('identities')
        .set({ email: 'owner-renamed@example.com' })
        .where('id', '=', first.identity_id)
        .execute(),
    );
    expect(await inOrg(orgId, (call) => contactToSet(call, { email: first.email }))).toEqual({
      membership_id: first.membership_id,
      email: 'owner-renamed@example.com',
      locale: null,
    });

    expect(await inOrg(orgId, (call) => contactToSet(call, { email: null }))).toBeNull();
    expect((await readOrg()).billing_contact).toBeNull();
  });

  it('returns null on contactToSet for pastAccess edge if no active owners remain', async () => {
    const sole = await addOwner('sole@example.com', new Date(pastAccess));
    await inOrg(orgId, (call) => keepContact(call, sole));
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('memberships')
        .set({ state: 'removed', removed_at: app.clock.now() })
        .where('id', '=', sole.membership_id)
        .execute(),
    );
    expect(await inOrg(orgId, (call) => contactToSet(call, { email: sole.email }))).toBeNull();
  });
});
