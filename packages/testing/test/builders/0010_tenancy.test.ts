/**
 * The builders of builders/tenancy.ts and builders/access.ts: each makes a row that the migrated database
 * takes, beside the two sample organizations. Chapter 26 section 2.
 */
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApiToken, buildLogin, buildMcpClient, buildSession } from '../../src/builders/access.ts';
import type { Build } from '../../src/builders/build.ts';
import {
  buildDevice,
  buildGuiPrefs,
  buildIdentity,
  buildInvitation,
  buildMembership,
  buildNotification,
  buildNotificationDelivery,
  buildNotificationPref,
  buildNotificationRule,
  buildNotificationSchedule,
  buildOrganization,
  buildPlatformStaff,
  buildWeeklyReview,
  hashOfToken,
} from '../../src/builders/tenancy.ts';
import { createTestClock } from '../../src/clock.ts';
import { fixedId } from '../../src/ids.ts';
import { codonic, people, seedWorld, tidewater } from '../../src/world/index.ts';

const clock = createTestClock();
const dana = people.dana;
const ofDana = { org_id: codonic.id, membership_id: dana.membershipId };

let db: TestDatabase;
let build: Build;
beforeAll(async () => {
  db = await createTestDatabase({ clock });
  ({ build } = await seedWorld(db.owner, clock));
});
afterAll(() => db?.drop());

const notice = () =>
  buildNotification(build, {
    org_id: codonic.id,
    record_kind: 'standing_approval',
    record_id: fixedId('standing_approval', `notice ${build.next()}`),
  });

describe('people and organizations', () => {
  it('builds a person', async () => {
    const identity = await buildIdentity(build);
    expect(identity).toMatchObject({ state: 'active', email_verified_at: clock.now() });
  });

  it('builds an organization with its settings', async () => {
    const organization = await buildOrganization(build);
    expect(organization).toMatchObject({ org_id: organization.id, plan: 'internal', time_zone: 'UTC' });
    const settings = await db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('org_settings').selectAll().where('org_id', '=', organization.id).execute(),
    );
    expect(settings).toMatchObject([{ org_id: organization.id, level_ceiling: 'full' }]);
  });

  it('builds a membership', async () => {
    const identity = await buildIdentity(build);
    const given = { org_id: tidewater.id, identity_id: identity.id };
    expect(await buildMembership(build, given)).toMatchObject({ ...given, role: 'member', state: 'active' });
  });

  it('builds an invitation', async () => {
    const invitation = await buildInvitation(build, { org_id: codonic.id });
    expect(invitation).toMatchObject({ org_id: codonic.id, role: 'member', state: 'open' });
  });

  it("builds a person's settings of each app", async () => {
    const given = { identity_id: dana.identityId };
    expect(await buildGuiPrefs(build, given)).toMatchObject({ ...given, app: 'app', mode: 'simple' });
    expect(await buildGuiPrefs(build, { ...given, app: 'admin' })).toMatchObject({
      app: 'admin',
      mode: null,
    });
  });

  it('builds a device', async () => {
    const given = { identity_id: dana.identityId };
    expect(await buildDevice(build, given)).toMatchObject({ ...given, kind: 'ios', push_on: true });
  });
});

describe('notices', () => {
  it('builds a notice', async () => {
    expect(await notice()).toMatchObject({ org_id: codonic.id, state: 'sent', urgency: 'stop' });
  });

  it('builds the rule of an event', async () => {
    const rule = await buildNotificationRule(build, { event: 'sample.happened' });
    expect(rule).toMatchObject({ event: 'sample.happened', channels: ['in_app', 'digest'] });
  });

  it('builds a delivery', async () => {
    const { id } = await notice();
    const delivery = await buildNotificationDelivery(build, { ...ofDana, notification_id: id });
    expect(delivery).toMatchObject({
      ...ofDana,
      notification_id: id,
      channel: 'in_app',
      due_at: clock.now(),
    });
  });

  it("builds a person's switch", async () => {
    expect(await buildNotificationPref(build, ofDana)).toMatchObject({ ...ofDana, is_on: false });
  });

  it("builds a person's schedule", async () => {
    expect(await buildNotificationSchedule(build, ofDana)).toMatchObject({ ...ofDana, digest_on: true });
  });

  it('builds a weekly review', async () => {
    expect(await buildWeeklyReview(build, ofDana)).toMatchObject({ ...ofDana, closed_at: null });
  });
});

describe('access', () => {
  it('builds a session', async () => {
    const session = await buildSession(build, 'another cookie', { identity_id: dana.identityId });
    expect(session).toMatchObject({ identity_id: dana.identityId, app: 'app', kind: 'browser' });
    expect(session.id_hash).toEqual(hashOfToken('another cookie'));
  });

  it('builds a client, a login of it and the token of that login', async () => {
    const client = await buildMcpClient(build);
    expect(client).toMatchObject({ server: 'main', is_verified: true });

    const given = { org_id: codonic.id, identity_id: people.lin.identityId };
    const login = await buildLogin(build, { ...given, client_id: client.id });
    expect(login).toMatchObject({ ...given, client_id: client.id, state: 'active', level: 'operate' });

    const token = await buildApiToken(build, 'another token', { ...given, login_id: login.id });
    expect(token).toMatchObject({ ...given, login_id: login.id, kind: 'access', state: 'active' });
  });

  it("builds a person of the platform's team", async () => {
    const identity = await buildIdentity(build);
    const member = await buildPlatformStaff(build, { identity_id: identity.id });
    expect(member).toMatchObject({ identity_id: identity.id, role: 'admin', state: 'active' });
  });
});
