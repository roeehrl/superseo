/** Invitations, the end of access, and "View as": chapter 24 sections 4 and 12, chapter 26 section 13. */
import { randomUUID } from 'node:crypto';
import { codonic, people, staff, tidewater } from '@superseo/api/testing';
import { days, minutes } from '@superseo/testing';
import { buildApiToken, buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { buildLead } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import {
  buildIdentity,
  buildInvitation,
  buildMembership,
  buildOrganization,
  buildPlatformStaff,
} from '@superseo/testing/builders/tenancy';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import hubPlugin from '../../hub/plugin.ts';
import { sendInvitation, sendStaffInvitation } from '../invitations.ts';
import type { Browser } from './browser.ts';
import { authLoaders } from './lines.ts';
import { type AuthWorld, adminCookie, createAuthWorld } from './world.ts';

let world: AuthWorld;
let start: Date;
beforeAll(async () => {
  world = await createAuthWorld({ loaders: authLoaders });
  start = world.app.clock.now();
});
afterAll(() => world.app.close());
beforeEach(() => world.app.clock.set(start));

const look = <Row>(query: ReturnType<typeof sql<Row>>) =>
  world.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await query.execute(trx)).rows);
let keys = 0;
/** An operation from a page, with any input: the contracts of these lines are the test's own. */
async function call(
  browser: Browser,
  operation: string,
  input: object,
  headers: Record<string, string> = {},
) {
  keys += 1;
  const body = { input, confirm: true, idempotency_key: `access-${keys}-key` };
  return browser.post(`/v1/${operation.replace('.', '/')}`, body, headers);
}
async function as(email: string): Promise<Browser> {
  const browser = world.main();
  await world.withLink(browser, email);
  return browser;
}
async function newMember(role = 'member', org_id: string = codonic.id) {
  const person = await buildIdentity(world.app.build, { email: `${randomUUID()}@people.example` });
  const membership = await buildMembership(world.app.build, { org_id, identity_id: person.id, role });
  return { person, membership, browser: await as(person.email) };
}
/** What the worker's job does. Answers the token of the mail. */
async function mailed(invitationId: string, orgId: string = codonic.id): Promise<string> {
  const sent = await sendInvitation(
    {
      database: world.app.database.api,
      mailer: world.mail.mailer,
      clock: world.app.clock,
      appOrigin: 'https://app.superseo.example',
      adminOrigin: 'https://admin.superseo.example',
    },
    { orgId, invitationId },
  );
  expect(sent).toBe(true);
  return new URL(world.mail.linkIn(world.mail.sent.at(-1))).searchParams.get('token') ?? '';
}
const invite = async (by: Browser, email: string, role = 'member') =>
  (await call(by, 'member.invite', { email, role })).body;

describe('an invitation', () => {
  test('is sent, seen and accepted under the session of the invited address', async () => {
    const owner = await as(people.dana.email);
    const email = `${randomUUID()}@people.example`;
    const made = await invite(owner, email.toUpperCase());
    expect(made).toMatchObject({ status: 'ok', data: { email, role: 'member' } });
    expect(world.app.fakes.jobs.of('notify.system_mail').at(-1)).toMatchObject({
      payload: { invitation_id: made.data.id, org_id: codonic.id },
    });
    const token = await mailed(made.data.id);
    expect(world.mail.sent.at(-1)).toMatchObject({
      kind: 'invitation',
      to: email,
      subject: 'Dana Reyes invited you to Codonic on SuperSEO',
    });

    const browser = world.main();
    const seen = await browser.post('/auth/invitation', { token });
    expect(seen.body.data).toEqual({
      org_name: 'Codonic',
      email,
      role: 'member',
      state: 'open',
      expires_at: '2027-01-19T09:00:00.000Z',
    });
    expect((await browser.post('/auth/invitation/accept', { token })).status).toBe(401);

    await world.withLink(browser, email);
    expect((await browser.get('/auth/session')).body.data.organizations).toEqual([]);
    const accepted = await browser.post('/auth/invitation/accept', { token });
    expect(accepted.body.data).toMatchObject({
      organization: { org_id: codonic.id, role: 'member' },
      open: 'https://app.superseo.example/',
    });
    expect((await browser.get('/auth/session')).body.data).toMatchObject({
      org_id: codonic.id,
      role: 'member',
    });
    expect(await world.app.find('invitations', made.data.id)).toMatchObject({
      state: 'accepted',
      accepted_as: accepted.body.data.organization.membership_id,
      accepted_at: start,
    });
    const audited = (await world.app.audit('member.invite_accept')).at(-1);
    expect(audited).toMatchObject({ org_id: codonic.id, record_id: made.data.id, outcome: 'ok' });
    expect((await browser.post('/auth/invitation/accept', { token })).status).toBe(409);
  });

  test('is worth nothing to another person', async () => {
    const owner = await as(people.dana.email);
    const made = await invite(owner, `${randomUUID()}@people.example`);
    const token = await mailed(made.data.id);
    const other = await as(people.ravi.email);
    const refused = await other.post('/auth/invitation/accept', { token });
    expect(refused.status).toBe(403);
    expect(refused.body.refusal.next.text).toContain(made.data.email);
    expect((await other.post('/auth/invitation/accept', { token: 'a guess' })).status).toBe(410);
    expect((await other.post('/auth/invitation', { token: 'a guess' })).status).toBe(410);
    expect((await world.app.find('invitations', made.data.id))?.state).toBe('open');
  });

  test('is open for 7 days', async () => {
    const owner = await as(people.dana.email);
    const email = `${randomUUID()}@people.example`;
    const made = await invite(owner, email);
    const token = await mailed(made.data.id);
    await world.app.clock.advance(days(7));
    const late = await as(email);
    expect((await late.post('/auth/invitation', { token })).body.data.state).toBe('expired');
    expect((await late.post('/auth/invitation/accept', { token })).body.refusal.reason).toBe('state');
    // It is in the way of a new one no longer.
    const again = await as(people.dana.email);
    expect((await again.get('/v1/member/list')).body.data.open).not.toContain(email);
    expect((await call(again, 'member.invite_resend', { id: made.data.id })).status).toBe(409);
    expect((await invite(again, email)).status).toBe('ok');
  });

  test('sent again has a new link and new days, and the earlier link stops', async () => {
    const owner = await as(people.dana.email);
    const email = `${randomUUID()}@people.example`;
    const made = await invite(owner, email);
    const first = await mailed(made.data.id);
    const twice = await invite(owner, email);
    expect(twice.refusal).toMatchObject({ reason: 'state', next: { operation: 'member.invite_resend' } });
    await world.app.clock.advance(days(2));
    const again = await as(people.dana.email);
    expect((await call(again, 'member.invite_resend', { id: made.data.id })).status).toBe(200);
    const invited = await as(email);
    expect((await invited.post('/auth/invitation', { token: first })).status).toBe(410);
    const second = await mailed(made.data.id);
    expect((await invited.post('/auth/invitation', { token: second })).body.data.expires_at).toBe(
      '2027-01-21T09:00:00.000Z',
    );
    expect((await invited.post('/auth/invitation/accept', { token: second })).status).toBe(200);
  });

  test('retries keep the same token and idempotency key when tokenSecret is set', async () => {
    const owner = await as(people.dana.email);
    const made = await invite(owner, `${randomUUID()}@people.example`);
    const parts = {
      database: world.app.database.api,
      mailer: world.mail.mailer,
      clock: world.app.clock,
      appOrigin: 'https://app.superseo.example',
      adminOrigin: 'https://admin.superseo.example',
      tokenSecret: 'test-session-secret-for-invitations',
    };
    expect(await sendInvitation(parts, { orgId: codonic.id, invitationId: made.data.id })).toBe(true);
    const first = world.mail.sent.at(-1);
    expect(await sendInvitation(parts, { orgId: codonic.id, invitationId: made.data.id })).toBe(true);
    const second = world.mail.sent.at(-1);
    expect(world.mail.linkIn(second)).toBe(world.mail.linkIn(first));
    expect(second?.key).toBe(first?.key);
  });

  test('withdrawn does nothing more, and its mail does not leave', async () => {
    const owner = await as(people.dana.email);
    const made = await invite(owner, `${randomUUID()}@people.example`);
    const token = await mailed(made.data.id);
    expect((await call(owner, 'member.invite_cancel', { id: made.data.id })).status).toBe(200);
    const invited = await as(made.data.email);
    expect((await invited.post('/auth/invitation/accept', { token })).status).toBe(409);
    const before = world.mail.sent.length;
    const parts = {
      database: world.app.database.api,
      mailer: world.mail.mailer,
      clock: world.app.clock,
      appOrigin: 'https://app.superseo.example',
      adminOrigin: 'https://admin.superseo.example',
    };
    expect(await sendInvitation(parts, { orgId: codonic.id, invitationId: made.data.id })).toBe(false);
    expect(world.mail.sent.length).toBe(before);
    await sendStaffInvitation(parts, { staffId: 's1', email: 'new@superseo.example', role: 'support' });
    expect(world.mail.linkIn(world.mail.sent.at(-1))).toBe('https://admin.superseo.example/sign-in');
  });

  test('of an owner takes an owner, and one of a member is refused', async () => {
    const admin = await as(people.omar.email);
    expect((await invite(admin, 'boss@people.example', 'owner')).refusal.reason).toBe('role');
    expect((await invite(admin, people.lin.email)).refusal).toMatchObject({
      reason: 'invalid',
      field: 'email',
    });
    const agent = await world.app.agent.administer.call('member.invite', {} as never);
    expect(agent).toMatchObject({ status: 'refused', refusal: { reason: 'never' } });
    const foreign = await buildInvitation(world.app.build, { org_id: tidewater.id });
    expect((await call(admin, 'member.invite_cancel', { id: foreign.id })).status).toBe(404);
  });

  test('of the first owner comes from the platform', async () => {
    const email = `${randomUUID()}@people.example`;
    const made = (await world.app.staff.admin.ok('customer.invite', {
      org_id: tidewater.id,
      email,
    } as never)) as unknown as { id: string };
    const token = await mailed(made.id, tidewater.id);
    expect(world.mail.sent.at(-1)?.subject).toBe('SuperSEO invited you to Tidewater on SuperSEO');
    const accepted = await (await as(email)).post('/auth/invitation/accept', { token });
    expect(accepted.body.data.organization).toMatchObject({ org_id: tidewater.id, role: 'owner' });
  });

  test('brings a person who was removed back to the same row', async () => {
    const owner = await as(people.dana.email);
    const { person, membership } = await newMember();
    await call(owner, 'member.remove', { id: membership.id });
    const made = await invite(owner, person.email, 'viewer');
    const token = await mailed(made.data.id);
    const back = await as(person.email);
    const accepted = await back.post('/auth/invitation/accept', { token });
    expect(accepted.body.data.organization.membership_id).toBe(membership.id);
    expect(await world.app.find('memberships', membership.id)).toMatchObject({
      state: 'active',
      role: 'viewer',
      removed_at: null,
    });
  });
});

describe('when access ends', () => {
  test('a removed member has no session, no agent login and no token from the same moment', async () => {
    const { person, membership, browser } = await newMember();
    const second = await as(person.email);
    const { build } = world.app;
    const client = await buildMcpClient(build);
    const given = { org_id: codonic.id, identity_id: person.id };
    const login = await buildLogin(build, { ...given, client_id: client.id });
    const [access, script] = [randomUUID(), randomUUID()];
    await buildApiToken(build, access, { ...given, login_id: login.id });
    await buildApiToken(build, script, { ...given, kind: 'script', label: 'Nightly' });
    const { api } = world.app.main;
    await api.identify({ kind: 'token', value: script });

    const owner = await as(people.dana.email);
    const removed = await call(owner, 'member.remove', { id: membership.id });
    expect(removed.body.data).toEqual({ logins: 1, tokens: 2 });
    for (const gone of [browser, second]) expect((await gone.get('/auth/session')).status).toBe(401);
    for (const value of [access, script]) {
      await expect(api.identify({ kind: 'token', value })).rejects.toMatchObject({
        refusal: { reason: 'expired' },
      });
    }
    expect(await world.app.find('mcp_logins', login.id)).toMatchObject({
      state: 'ended',
      ended_reason: 'access_removed',
      ended_by: people.dana.identityId,
    });
    const ended = (await world.app.events()).filter(({ record_id }) => record_id === login.id);
    expect(ended.map(({ name }) => name)).toEqual(['login.ended']);
    // The person may still sign in, and belongs nowhere.
    expect((await (await as(person.email)).get('/auth/session')).body.data.org_id).toBeNull();
  });
});

describe('when someone leaves the team of the platform', () => {
  // With the fake of the machines: the manifest does not name the platform's owner among those who end a
  // login or a token on the admin server, so the real one refuses it.
  let team: AuthWorld;
  beforeAll(async () => {
    team = await createAuthWorld({ loaders: authLoaders });
  });
  afterAll(() => team.app.close());

  test('a removed person of the platform has no admin session and no admin login', async () => {
    const { build } = team.app;
    const email = `${randomUUID()}@gmail.com`;
    const identity = await buildIdentity(build, { email });
    const row = await buildPlatformStaff(build, { identity_id: identity.id, email, role: 'admin' });
    const browser = team.admin();
    await team.withGoogle(browser, { sub: email, email });
    const client = await buildMcpClient(build, { server: 'admin' });
    const given = { server: 'admin', org_id: null, identity_id: identity.id, level: 'administer' } as const;
    const login = await buildLogin(build, { ...given, client_id: client.id });
    const access = randomUUID();
    await buildApiToken(build, access, { ...given, login_id: login.id });
    expect((await browser.get('/auth/session')).status).toBe(200);

    const removed = await team.app.staff.owner.ok('staff.remove', { id: row.id } as never);
    expect(removed).toEqual({ logins: 1, tokens: 1 });
    expect((await browser.get('/auth/session')).status).toBe(401);
    await expect(team.app.admin.api.identify({ kind: 'token', value: access })).rejects.toThrow();
  });
});

describe('"View as"', () => {
  const ownerPage = async (): Promise<Browser> => {
    const browser = world.admin();
    // The first link of this address needs the mail that leaves after the answer: Google is at once.
    await world.withGoogle(browser, { sub: 'owner', email: staff.owner.email, hd: 'superseo.example' });
    expect(browser.cookies.has(adminCookie)).toBe(true);
    return browser;
  };
  const log = (sessionId: string) =>
    look(
      sql<{ support_step: string; reason: string; duration_seconds: number | null; subject: string }>`
        select * from access_log where support_session_id = ${sessionId} and kind = 'support_session'
        order by at, created_at`,
    );
  const begin = (browser: Browser, more: object = {}) =>
    call(browser, 'support.view_as_start', { org_id: codonic.id, reason: 'Ticket 41', ...more });

  test('reads one organization, and the customer sees who, when, how long and why', async () => {
    const browser = await ownerPage();
    const started = await begin(browser, { membership_id: people.sam.membershipId });
    expect(started.body.data).toMatchObject({
      reads_as: { role: 'viewer' },
      ends_at: '2027-01-12T09:30:00.000Z',
    });
    const { id } = started.body.data;
    const inside = { 'x-superseo-support-session': id };
    expect((await browser.get('/auth/session', inside)).body.data).toMatchObject({
      org_id: codonic.id,
      view_as: { id, may_write: false },
    });
    expect((await browser.post('/auth/view-as/screen', { screen: 'Approvals' }, inside)).status).toBe(200);
    expect((await browser.post('/auth/view-as/screen', { screen: 'Nowhere' }, inside)).status).toBe(400);
    expect((await browser.post('/auth/view-as/screen', { screen: 'Approvals' })).status).toBe(410);

    await world.app.clock.advance(minutes(4));
    const target = { org_id: codonic.id, session_id: id };
    expect((await call(browser, 'support.view_as_write_enable', { ...target, reason: ' ' })).status).toBe(
      400,
    );
    const writing = await call(browser, 'support.view_as_write_enable', {
      ...target,
      reason: 'Fix the zone',
    });
    expect(writing.status).toBe(200);
    expect((await browser.get('/auth/session', inside)).body.data.view_as.may_write).toBe(true);
    expect((await call(browser, 'support.view_as_write_enable', { ...target, reason: 'More' })).status).toBe(
      409,
    );

    await world.app.clock.advance(minutes(6));
    expect((await call(browser, 'support.view_as_end', target)).status).toBe(200);
    expect((await browser.get('/auth/session', inside)).status).toBe(410);
    expect((await log(id)).map((row) => [row.support_step, row.reason, row.duration_seconds])).toEqual([
      ['started', 'Ticket 41', null],
      ['screen_opened', 'Ticket 41', null],
      ['writing_enabled', 'Fix the zone', null],
      ['ended', 'Ticket 41', 600],
    ]);
    expect((await log(id))[0]).toMatchObject({
      org_id: codonic.id,
      identity_id: staff.owner.identityId,
      person_name: staff.owner.name,
      at: start,
    });
    expect((await call(browser, 'support.view_as_end', target)).status).toBe(409);
  });

  test('ends by itself after 30 minutes', async () => {
    const browser = await ownerPage();
    const { id } = (await begin(browser)).body.data;
    const inside = { 'x-superseo-support-session': id };
    await world.app.clock.advance(minutes(30) - 1);
    expect((await browser.get('/auth/session', inside)).status).toBe(200);
    await world.app.clock.advance(1);
    expect((await browser.get('/auth/session', inside)).status).toBe(410);
    const target = { org_id: codonic.id, session_id: id };
    expect(
      (await call(browser, 'support.view_as_write_enable', { ...target, reason: 'Check late session' }))
        .status,
    ).toBe(409);
    // A new one in the same organization closes the row, which the sweep would do within the minute.
    const again = await ownerPage();
    const next = await begin(again);
    expect(next.status).toBe(200);
    expect((await log(id)).at(-1)).toMatchObject({ support_step: 'ended', duration_seconds: 1800 });
    expect(await world.app.find('support_sessions', id)).toMatchObject({
      how_ended: 'ran_out',
      ended_by: null,
    });
    // One at a time.
    const twice = await call(again, 'support.view_as_start', { org_id: tidewater.id, reason: 'Another' });
    expect(twice.body.refusal.next.text).toContain('Codonic first');
    await world.app.clock.advance(minutes(31));
    const elsewhere = await ownerPage();
    const waits = await call(elsewhere, 'support.view_as_start', { org_id: tidewater.id, reason: 'Another' });
    expect(waits.body.refusal.next.text).toContain('Try again in a minute');
    await look(sql`select app.end_lapsed_support_sessions(${world.app.clock.now()})`);
  });

  test('needs the owner, a reason and a fresh sign-in, and never an agent', async () => {
    const { staff: team, staffAgent } = world.app;
    const input = { org_id: codonic.id, reason: 'Ticket' } as never;
    for (const who of [team.admin, team.scoped, team.support]) {
      expect((await who.refused('support.view_as_start', input)).reason).toBe('role');
    }
    expect((await staffAgent.administer.refused('support.view_as_start', input)).reason).toBe('never');
    const browser = await ownerPage();
    expect((await begin(browser, { reason: '  ' })).body.refusal).toMatchObject({ field: 'reason' });
    expect((await begin(browser, { org_id: randomUUID() })).status).toBe(404);
    expect((await begin(browser, { membership_id: people.ravi.membershipId })).status).toBe(404);
    await world.app.clock.advance(minutes(11));
    expect((await begin(browser)).body.refusal.reason).toBe('expired');
    const listed = await browser.get('/v1/support/view_as_list');
    expect(listed.body.data.open).toEqual([]);
    expect(listed.body.data.items.map(({ reason }: { reason: string }) => reason)).toContain('Ticket 41');
  });

  test('is one person’s own, and signing out needs its end first', async () => {
    const browser = await ownerPage();
    const { id } = (await begin(browser)).body.data;
    const inside = { 'x-superseo-support-session': id };
    const out = await browser.post('/auth/sign-out', {}, inside);
    expect(out.body.refusal.reason).toBe('never');
    expect(out.setCookies).toEqual([]);
    const other = world.admin();
    await world.withGoogle(other, { sub: 'padmin', email: staff.admin.email, hd: 'superseo.example' });
    expect((await other.get('/auth/session', inside)).status).toBe(410);
    await call(browser, 'support.view_as_end', { org_id: codonic.id, session_id: id });
  });
});

describe('multi-tab organization guard and cross-org record lookup', () => {
  let guarded: AuthWorld;
  beforeAll(async () => {
    guarded = await createAuthWorld({ loaders: authLoaders }, [hubPlugin]);
  });
  afterAll(() => guarded.app.close());

  test('advertises checks_organization on main only and allows x-superseo-organization in CORS preflight', async () => {
    const main = guarded.main();
    await guarded.withLink(main, people.dana.email);
    expect((await main.get('/auth/session')).body.data.checks_organization).toBe(true);

    const admin = guarded.admin();
    await guarded.withGoogle(admin, { sub: 'owner', email: staff.owner.email, hd: 'superseo.example' });
    expect((await admin.get('/auth/session')).body.data.checks_organization).toBeUndefined();

    const preflight = await guarded.app.main.http.inject({
      method: 'OPTIONS',
      url: '/v1/member/list',
      headers: {
        origin: 'https://app.superseo.example',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'x-superseo-organization',
      },
    });
    expect(preflight.statusCode).toBe(204);
    expect(String(preflight.headers['access-control-allow-headers'])).toContain('x-superseo-organization');
  });

  test('refuses mismatched x-superseo-organization on GET, POST, and /v1/stream without running the write', async () => {
    const browser = guarded.main();
    await guarded.withLink(browser, people.dana.email);
    const mismatch = { 'x-superseo-organization': tidewater.id };
    const matched = { 'x-superseo-organization': codonic.id };

    const readBad = await browser.get('/v1/member/list', mismatch);
    expect(readBad.status).toBe(409);
    expect(readBad.body).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state', needs: 'organization' },
    });
    expect((await browser.get('/v1/member/list', matched)).status).toBe(200);

    const invitedEmail = `${randomUUID()}@people.example`;
    const writeBad = await browser.post(
      '/v1/member/invite',
      { input: { email: invitedEmail, role: 'member' }, idempotency_key: 'org-guard-write-key' },
      mismatch,
    );
    expect(writeBad.status).toBe(409);
    expect(writeBad.body).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state', needs: 'organization' },
    });
    expect((await browser.get('/v1/member/list')).body.data.open).not.toContain(invitedEmail);

    const streamBad = await browser.get('/v1/stream', mismatch);
    expect(streamBad.status).toBe(409);
    expect(streamBad.body).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state', needs: 'organization' },
    });
  });

  test('POST /auth/organization/of finds records in another org of the person and hides all others', async () => {
    const { build } = guarded.app;
    const person = await buildIdentity(build, { email: `${randomUUID()}@people.example` });
    await buildMembership(build, { org_id: codonic.id, identity_id: person.id, role: 'member' });
    await buildMembership(build, { org_id: tidewater.id, identity_id: person.id, role: 'viewer' });
    const third = await buildOrganization(build, { name: 'Third Org' });

    const tidewaterProduct = await buildProduct(build, { org_id: tidewater.id });
    const thirdProduct = await buildProduct(build, { org_id: third.id });
    const inTidewater = await buildLead(build, { org_id: tidewater.id, product_id: tidewaterProduct.id });
    const inThird = await buildLead(build, { org_id: third.id, product_id: thirdProduct.id });

    const browser = guarded.main();
    await guarded.withLink(browser, person.email);
    expect((await browser.get('/auth/session')).body.data.org_id).toBe(codonic.id);

    expect((await browser.post('/auth/organization/of', { id: inTidewater.id })).body).toEqual({
      status: 'ok',
      data: { org_id: tidewater.id },
    });
    expect((await browser.post('/auth/organization/of', { id: inThird.id })).body).toEqual({
      status: 'ok',
      data: { org_id: null },
    });
    expect((await browser.post('/auth/organization/of', { id: randomUUID() })).body).toEqual({
      status: 'ok',
      data: { org_id: null },
    });
  });
});
