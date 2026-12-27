/**
 * The builders of builders/mcp_events_platform.ts: each makes a row that the migrated database takes, for
 * the two sample organizations. Chapter 26 section 2.
 */
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Build } from '../../src/builders/build.ts';
import * as make from '../../src/builders/mcp_events_platform.ts';
import { createTestClock } from '../../src/clock.ts';
import { codonic, people, seedWorld, staff, tidewater } from '../../src/world/index.ts';

const clock = createTestClock();
const organizations = [
  { org_id: codonic.id, person: people.dana },
  { org_id: tidewater.id, person: people.ravi },
];
const by = staff.owner.identityId;

let db: TestDatabase;
let build: Build;
beforeAll(async () => {
  db = await createTestDatabase({ clock });
  ({ build } = await seedWorld(db.owner, clock));
});
afterAll(() => db?.drop());

describe("an organization's rows", () => {
  it.each(organizations)('are made with the organization alone ($org_id)', async ({ org_id, person }) => {
    const given = { org_id };
    // Before the first event, which makes the organization's counter itself.
    await db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.deleteFrom('event_counters').where('org_id', '=', org_id).execute(),
    );
    const rows = [
      await make.buildEventCounter(build, given),
      await make.buildMcpCall(build, given),
      await make.buildAuditEntry(build, given),
      await make.buildAccessEntry(build, given),
      await make.buildSecurityEvent(build, given),
      await make.buildIdempotencyKey(build, given),
      await make.buildExportSchedule(build, given),
      await make.buildFile(build, given),
      await make.buildSavedQuery(build, given),
      await make.buildTraceDestination(build, given),
      await make.buildPlanLimit(build, given),
      await make.buildAbuseFlag(build, given),
      await make.buildQueryRun(build, { ...given, ran_by: person.membershipId }),
      await make.buildCustomerNote(build, { ...given, added_by: by }),
    ];
    for (const row of rows) expect(row).toMatchObject(given);

    expect(await make.buildEvent(build, given)).toMatchObject({ ...given, number: expect.anything() });
    const webhook = await make.buildWebhook(build, given);
    expect(webhook).toMatchObject({ ...given, state: 'active' });
    const delivery = await make.buildWebhookDelivery(build, { ...given, webhook_id: webhook.id });
    expect(delivery).toMatchObject({ webhook_id: webhook.id, state: 'delivered' });

    const session = await make.buildSupportSession(build, { ...given, identity_id: by });
    expect(session).toMatchObject({ ...given, ended_at: null, write_enabled_at: null });
    await db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('support_sessions')
        .set({ ended_at: clock.now(), how_ended: 'by_hand' })
        .where('id', '=', session.id)
        .execute(),
    );
  });
});

describe("the platform's rows", () => {
  it('builds a provider, its model, a price and a trial of a route', async () => {
    const provider = await make.buildAiProvider(build);
    const model = await make.buildModel(build, { provider_id: provider.id });
    expect(model.provider_id).toBe(provider.id);
    for (const _ of [1, 2]) {
      expect((await make.buildPrice(build, { model_id: model.id })).model_id).toBe(model.id);
    }
    const route = await make.buildModelRoute(build);
    expect(route).toMatchObject({ org_id: null, active: false, draft: false });
    expect(await make.buildModelRoute(build, { org_id: codonic.id })).toMatchObject({ org_id: codonic.id });
    const run = await make.buildShadowRun(build, { candidate_route_id: route.id });
    expect(run).toMatchObject({ candidate_route_id: route.id, ended_at: null });
    const call = await make.buildShadowCall(build, { shadow_run_id: run.id });
    expect(call).toMatchObject({ shadow_run_id: run.id, grade: null });
  });

  it('builds the rest, twice', async () => {
    for (const _ of [1, 2]) {
      expect((await make.buildFeatureSwitch(build)).is_on).toBe(false);
      expect((await make.buildPlatformSetting(build)).value).toEqual({});
      expect((await make.buildProviderNotice(build)).state).toBe('new');
      expect((await make.buildRelease(build)).state).toBeNull();
      expect((await make.buildPlatformApproval(build, { asked_by: by })).state).toBe('pending');
      expect((await make.buildJobAck(build, { acked_by: by })).acked_by).toBe(by);
    }
  });

  it('takes a row with no organization where the table has such rows', async () => {
    const none = { org_id: null };
    expect(await make.buildMcpCall(build, { ...none, server: 'admin' })).toMatchObject(none);
    expect((await make.buildFile(build, none)).r2_key).toMatch(/^platform\//);
    expect(await make.buildPlanLimit(build, { ...none, source: 'plan', plan: 'internal' })).toMatchObject(
      none,
    );
  });
});
