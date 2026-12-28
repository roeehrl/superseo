import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { buildApiToken, buildSession } from '@superseo/testing/builders/access';
import { buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildPlanLimit } from '@superseo/testing/builders/mcp_events_platform';
import { buildProduct } from '@superseo/testing/builders/product';
import {
  buildDevice,
  buildIdentity,
  buildInvitation,
  buildMembership,
  buildOrganization,
  hashOfToken,
} from '@superseo/testing/builders/tenancy';
import { buildVenue } from '@superseo/testing/builders/venue';
import { loginIdOf, sessionOf, tokenOf } from '@superseo/testing/world';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

const day = 86_400_000;
let app: TestApp;
let made = 0;
const next = (): number => {
  made += 1;
  return made;
};

const sql = (text: string, values: unknown[] = []) => app.database.pool('superseo_owner').query(text, values);
const address = () => `new${next()}@people.example`;
const invitation = (values: Record<string, unknown> = {}) =>
  buildInvitation(app.build, {
    org_id: codonic.id,
    invited_by: people.omar.membershipId,
    sent_at: app.build.at(),
    ...values,
  });

/** An invitation to an organization of its own, with a token that the test knows. */
async function invitedElsewhere(values: Record<string, unknown> = {}, email: string = people.sam.email) {
  const n = next();
  const token = `invited-${n}`;
  const org = await buildOrganization(app.build, { name: `Harbour ${n}` });
  const row = await invitation({
    org_id: org.id,
    invited_by: null,
    email,
    token_hash: hashOfToken(token),
    ...values,
  });
  return { token, org, row };
}

/** The one with the lowest role left Codonic, and is invited to come back. */
async function invitedBack() {
  const token = `back-${next()}`;
  await sql(`update memberships set state = 'removed', removed_at = $1 where id = $2`, [
    app.build.at(),
    people.sam.membershipId,
  ]);
  await sql(`update invitations set state = 'cancelled' where email = $1 and state = 'open'`, [
    people.sam.email,
  ]);
  await invitation({ email: people.sam.email, role: 'viewer', token_hash: hashOfToken(token) });
  return token;
}

/** Somebody who joined Codonic, and leaves it again after the test. */
async function joined(role: 'viewer' | 'member' | 'admin' | 'owner' = 'member') {
  const n = next();
  const identity = await buildIdentity(app.build, { name: `Newcomer ${n}`, email: address() });
  const { id } = await buildMembership(app.build, { org_id: codonic.id, identity_id: identity.id, role });
  return { id, identityId: identity.id, name: identity.name, email: identity.email };
}
const sessionFor = async (identity_id: string, values: Record<string, unknown> = {}) =>
  (await buildSession(app.build, `another ${next()}`, { identity_id, current_org_id: codonic.id, ...values }))
    .id;
const world = Object.values(people).map(({ membershipId }) => membershipId);

beforeAll(async () => {
  app = await createTestApp();
});
afterEach(async () => {
  // Accepting moves the person's session, and the callers of a test are those of Codonic.
  await sql('update sessions set current_org_id = $1 where identity_id = $2', [
    codonic.id,
    people.sam.identityId,
  ]);
  await sql(`update memberships set state = 'active', removed_at = null where id = $1`, [
    people.sam.membershipId,
  ]);
  await sql(`delete from plan_limits where source = 'own'`);
  await sql('update org_settings set backup_person_id = null');
  await sql('delete from standing_approvals');
  await sql(
    'delete from api_tokens where identity_id in (select identity_id from memberships where org_id = $1 and id <> all ($2::uuid[]))',
    [codonic.id, world],
  );
  await sql('delete from memberships where org_id = $1 and id <> all ($2::uuid[])', [codonic.id, world]);
});
afterAll(() => app.close());

const zones = ['Europe/Berlin', 'Asia/Tokyo', 'America/Denver'];
conforms(
  'main',
  'member',
  () => app,
  {
    'member.list': () => ({}),
    'member.invite': () => ({ email: address(), role: 'member' }),
    'member.invite_cancel': async () => ({ invitation_id: (await invitation()).id }),
    'member.invite_resend': async () => ({ invitation_id: (await invitation()).id }),
    'member.invite_accept': async () => ({ token: await invitedBack() }),
    'member.role_set': async () => ({ membership_id: (await joined()).id, role: 'viewer' }),
    'member.remove': async () => ({ membership_id: (await joined()).id }),
    'member.profile_update': () => ({ time_zone: zones[next() % zones.length] ?? 'UTC' }),
    'member.session_list': () => ({}),
    'member.session_end': async () => ({ session_id: await sessionFor(people.sam.identityId) }),
  },
  {
    agentInput: {
      'member.session_end': async () => ({ session_id: await sessionFor(people.dana.identityId) }),
    },
  },
);

describe('member.list', () => {
  test('shows each person with their role, their sign-in and what they may approve', async () => {
    const { items, next_cursor } = await app.as.viewer.ok('member.list', {});
    expect(next_cursor).toBeNull();
    expect(items.map(({ name, role, is_you, approves }) => [name, role, is_you, approves]).sort()).toEqual([
      ['Dana Reyes', 'owner', false, 'everything'],
      ['Lin Wei', 'member', false, 'everything'],
      ['Omar Haddad', 'admin', false, 'everything'],
      ['Sam Okafor', 'viewer', true, 'nothing'],
    ]);
    expect(items.find(({ is_you }) => is_you)).toMatchObject({
      membership_id: people.sam.membershipId,
      email: people.sam.email,
      state: 'active',
      is_disabled: false,
      signs_in_with: 'google',
    });
  });

  test('follows the approver rule', async () => {
    const approves = async (rule: string) => {
      await sql('update org_settings set approver_rule = $1 where org_id = $2', [rule, codonic.id]);
      const { items } = await app.as.viewer.ok('member.list', {});
      return Object.fromEntries(items.map((item) => [item.role, item.approves]));
    };
    expect(await approves('admins')).toEqual({
      owner: 'everything',
      admin: 'everything',
      member: 'nothing',
      viewer: 'nothing',
    });
    expect(await approves('account_owner')).toEqual({
      owner: 'own_accounts',
      admin: 'own_accounts',
      member: 'own_accounts',
      viewer: 'nothing',
    });
    await approves('any_member');
  });

  test('says how a person signs in, and nothing of what they do elsewhere', async () => {
    const seen = async () =>
      (await app.other.ok('member.list', {})).items.find(({ email }) => email === 'two@people.example');
    const { id: identity_id } = await buildIdentity(app.build, {
      email: 'two@people.example',
      last_sign_in_at: app.build.at(-day),
    });
    const { id } = await buildMembership(app.build, { org_id: tidewater.id, identity_id, role: 'member' });
    expect(await seen()).toMatchObject({
      signs_in_with: 'email_link',
      last_active_at: null,
      last_sign_in_at: app.build.at(-day).toISOString(),
    });
    await sql('update identities set google_sub = $1 where id = $2', ['sub-two', identity_id]);
    expect(await seen()).toMatchObject({ signs_in_with: 'google' });
    // Their newest sign-in decides, and a session that looks at Codonic says nothing at Tidewater.
    await buildSession(app.build, 'two elsewhere', {
      identity_id,
      current_org_id: codonic.id,
      signed_in_with: 'email_link',
      last_used_at: app.build.at(-1000),
    });
    expect(await seen()).toMatchObject({ signs_in_with: 'email_link', last_active_at: null });
    await buildSession(app.build, 'two here', {
      identity_id,
      current_org_id: tidewater.id,
      signed_in_at: app.build.at(-2 * day),
      last_used_at: app.build.at(-5000),
    });
    expect(await seen()).toMatchObject({ last_active_at: app.build.at(-5000).toISOString() });
    await sql(`update identities set state = 'disabled', disabled_at = $2 where id = $1`, [
      identity_id,
      app.build.at(),
    ]);
    // Whoever cannot sign in approves nothing, whatever the rule says of their role.
    expect(await seen()).toMatchObject({ is_disabled: true, state: 'active', approves: 'nothing' });
    await sql('delete from sessions where identity_id = $1', [identity_id]);
    await sql('delete from memberships where id = $1', [id]);
  });

  test('has pages, the invitations with the first, and those who left when asked', async () => {
    const { id: identity_id } = await buildIdentity(app.build, { name: 'Mia Left' });
    const gone = await buildMembership(app.build, {
      org_id: codonic.id,
      identity_id,
      role: 'admin',
      state: 'removed',
      joined_at: app.build.at(day),
      removed_at: app.build.at(2 * day),
    });
    const open = await invitation({ email: 'waits@people.example', role: 'viewer' });
    await invitation({ email: 'late@people.example', expires_at: app.build.at(-1) });
    await invitation({ email: 'withdrawn@people.example', state: 'cancelled' });
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page += 1) {
      const answer = await app.as.member.ok('member.list', {
        limit: 2,
        include_removed: true,
        ...(cursor === undefined ? {} : { cursor }),
      });
      expect(answer.items.length).toBeLessThanOrEqual(2);
      const emails = answer.invitations.map(({ email }) => email);
      if (page === 0) {
        expect(emails).toContain('waits@people.example');
        expect(emails).not.toContain('late@people.example');
        expect(emails).not.toContain('withdrawn@people.example');
        expect(answer.invitations.find(({ id }) => id === open.id)).toEqual({
          id: open.id,
          email: 'waits@people.example',
          role: 'viewer',
          invited_by: { id: people.omar.membershipId, name: 'Omar Haddad', via: null },
          sent_at: app.build.at().toISOString(),
          expires_at: app.build.at(7 * day).toISOString(),
        });
      } else expect(emails).toEqual([]);
      seen.push(...answer.items.map(({ membership_id }) => membership_id));
      if (answer.next_cursor === null) break;
      cursor = answer.next_cursor;
    }
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    expect(seen.at(-1)).toBe(gone.id);
    const now = await app.as.member.ok('member.list', {});
    expect(now.items.map(({ membership_id }) => membership_id)).not.toContain(gone.id);
    const all = await app.as.member.ok('member.list', { include_removed: true });
    expect(all.items.at(-1)).toMatchObject({ name: 'Mia Left', state: 'removed', approves: 'nothing' });
    expect(await app.as.member.refused('member.list', { cursor: 'nothing' })).toMatchObject({
      reason: 'invalid',
    });
  });
});

describe('member.invite', () => {
  test('makes the invitation for 7 days and queues its mail, without the token', async () => {
    const sent = await app.as.admin.ok('member.invite', { email: ' Noor@People.Example ', role: 'viewer' });
    expect(sent).toMatchObject({
      email: 'noor@people.example',
      role: 'viewer',
      invited_by: { id: people.omar.membershipId, name: 'Omar Haddad', via: null },
      sent_at: app.clock.now().toISOString(),
      expires_at: new Date(app.clock.now().getTime() + 7 * day).toISOString(),
    });
    expect(await app.find('invitations', sent.id)).toMatchObject({
      org_id: codonic.id,
      state: 'open',
      invited_by: people.omar.membershipId,
    });
    expect(app.fakes.jobs.of('notify.system_mail').at(-1)).toMatchObject({
      key: `invitation:${sent.id}`,
      payload: { invitation_id: sent.id, org_id: codonic.id },
    });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'member.invite',
      record_kind: 'invitation',
      record_id: sent.id,
    });
    expect(
      (await app.audit('member.invite')).findLast(({ record_id }) => record_id === sent.id),
    ).toMatchObject({
      record_id: sent.id,
      details: { role: 'viewer' },
    });
  });

  test('refuses a member, an address that is invited, and no address', async () => {
    const twice = address();
    await app.as.admin.ok('member.invite', { email: twice, role: 'member' });
    expect(await app.as.admin.refused('member.invite', { email: twice, role: 'member' })).toMatchObject({
      reason: 'state',
    });
    expect(
      await app.as.admin.refused('member.invite', { email: people.lin.email, role: 'member' }),
    ).toMatchObject({ reason: 'invalid' });
    expect(await app.as.admin.refused('member.invite', { email: 'nobody', role: 'member' })).toMatchObject({
      reason: 'invalid',
    });
  });

  test('of calls for one address at the same moment, one invites and the others are refused', async () => {
    const email = address();
    const invite = () => app.as.admin.call('member.invite', { email, role: 'member' });
    const answers = await Promise.all([invite(), invite(), invite(), invite()]);
    expect(answers.filter(({ status }) => status === 'ok')).toHaveLength(1);
    for (const answer of answers.filter(({ status }) => status !== 'ok')) {
      expect(answer).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
    }
    expect((await sql('select from invitations where email = $1', [email])).rowCount).toBe(1);
  });

  test('takes the place of one whose time is over', async () => {
    const late = await invitation({ email: 'again@people.example', expires_at: app.build.at(-1) });
    const fresh = await app.as.admin.ok('member.invite', { email: 'again@people.example', role: 'member' });
    expect(fresh.id).not.toBe(late.id);
    expect(await app.find('invitations', late.id)).toMatchObject({ state: 'cancelled' });
  });

  test('only an owner invites an owner', async () => {
    const input = { email: address(), role: 'owner' as const };
    expect(await app.as.admin.refused('member.invite', input)).toMatchObject({
      reason: 'role',
      needs: 'owner',
    });
    expect(await app.as.owner.ok('member.invite', input)).toMatchObject({ role: 'owner' });
  });

  test("keeps to the plan's limit of people, and open invitations have a place", async () => {
    await sql(`update invitations set state = 'cancelled' where state = 'open'`);
    await buildPlanLimit(app.build, { org_id: codonic.id, key: 'people', value: 5 });
    const first = await app.as.admin.ok('member.invite', { email: address(), role: 'member' });
    const email = address();
    expect(await app.as.admin.refused('member.invite', { email, role: 'member' })).toMatchObject({
      reason: 'limit',
    });
    expect((await sql('select from invitations where email = $1', [email])).rowCount).toBe(0);
    await app.as.admin.ok('member.invite_cancel', { invitation_id: first.id });
    await app.as.admin.ok('member.invite', { email, role: 'member' });
  });
});

describe('an open invitation', () => {
  test('is withdrawn once', async () => {
    const { id, email } = await invitation();
    expect(await app.as.admin.ok('member.invite_cancel', { invitation_id: id })).toEqual({
      id,
      email,
      state: 'cancelled',
    });
    expect(await app.find('invitations', id)).toMatchObject({ state: 'cancelled' });
    expect(
      (await app.audit('member.invite_cancel')).findLast(({ record_id }) => record_id === id),
    ).toMatchObject({ record_id: id });
    expect(await app.as.admin.refused('member.invite_cancel', { invitation_id: id })).toMatchObject({
      reason: 'state',
    });
    expect(await app.as.admin.refused('member.invite_resend', { invitation_id: id })).toMatchObject({
      reason: 'state',
    });
    const none = { invitation_id: randomUUID() };
    expect(await app.as.admin.refused('member.invite_cancel', none)).toMatchObject({ reason: 'not_found' });
    expect(await app.as.admin.refused('member.invite_resend', none)).toMatchObject({ reason: 'not_found' });
  });

  test('is sent again to the same address, with 7 new days, and the earlier link stops working', async () => {
    const before = await invitation({
      email: people.ravi.email,
      role: 'viewer',
      token_hash: hashOfToken('the earlier link'),
      sent_at: app.build.at(-5 * day),
      expires_at: app.build.at(2 * day),
    });
    const sent = await app.as.admin.ok('member.invite_resend', { invitation_id: before.id });
    expect(sent).toMatchObject({
      id: before.id,
      email: people.ravi.email,
      role: 'viewer',
      sent_at: app.clock.now().toISOString(),
      expires_at: new Date(app.clock.now().getTime() + 7 * day).toISOString(),
    });
    expect(app.fakes.jobs.of('notify.system_mail').at(-1)).toMatchObject({
      payload: { invitation_id: before.id },
    });
    expect(await app.other.refused('member.invite_accept', { token: 'the earlier link' })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('whose time is over is not sent again, and that of an owner only by an owner', async () => {
    const late = await invitation({ expires_at: app.build.at(-1) });
    expect(await app.as.admin.refused('member.invite_resend', { invitation_id: late.id })).toMatchObject({
      reason: 'state',
    });
    const { id } = await invitation({ role: 'owner' });
    expect(await app.as.admin.refused('member.invite_resend', { invitation_id: id })).toMatchObject({
      reason: 'role',
    });
    await app.as.owner.ok('member.invite_resend', { invitation_id: id });
  });
});

describe('member.invite_accept', () => {
  test('makes the person a member with the role of the invitation', async () => {
    const { token, org, row } = await invitedElsewhere({ role: 'admin' });
    const joined = await app.as.viewer.ok('member.invite_accept', { token });
    expect(joined).toMatchObject({ org_id: org.id, org_name: org.name, role: 'admin' });
    expect(await app.find('memberships', joined.membership_id)).toMatchObject({
      org_id: org.id,
      identity_id: people.sam.identityId,
      role: 'admin',
      state: 'active',
    });
    expect(await app.find('invitations', row.id)).toMatchObject({
      state: 'accepted',
      accepted_as: joined.membership_id,
    });
    expect((await app.events(org.id)).at(-1)).toMatchObject({
      name: 'member.invite_accept',
      record_id: row.id,
    });
    const audit = (await app.audit('member.invite_accept')).findLast(({ record_id }) => record_id === row.id);
    expect(audit).toMatchObject({ org_id: org.id, details: { role: 'admin' } });
    expect(JSON.stringify(audit)).not.toContain(token);
    // The session looks at the new organization now.
    const { items } = await app.as.viewer.ok('member.list', {});
    expect(items.map(({ membership_id }) => membership_id)).toEqual([joined.membership_id]);
  });

  test('is for the invited address alone, once, and in time', async () => {
    const { token } = await invitedElsewhere();
    expect(await app.as.member.refused('member.invite_accept', { token })).toMatchObject({ reason: 'role' });
    await app.as.viewer.ok('member.invite_accept', { token });
    expect(await app.as.viewer.refused('member.invite_accept', { token })).toMatchObject({ reason: 'state' });
    const late = await invitedElsewhere({ expires_at: app.build.at(-1) });
    expect(await app.as.viewer.refused('member.invite_accept', { token: late.token })).toMatchObject({
      reason: 'state',
    });
    expect(await app.as.viewer.refused('member.invite_accept', { token: 'no such link' })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('twice at the same moment makes one membership, and the other call is refused', async () => {
    const { token, org } = await invitedElsewhere();
    const accept = () => app.as.viewer.call('member.invite_accept', { token });
    const answers = await Promise.all([accept(), accept(), accept()]);
    expect(answers.filter(({ status }) => status === 'ok')).toHaveLength(1);
    for (const answer of answers.filter(({ status }) => status !== 'ok')) {
      expect(answer).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
    }
    expect((await sql('select from memberships where org_id = $1', [org.id])).rowCount).toBe(1);
  });

  test('is refused where the plan has no place left', async () => {
    const { token, org, row } = await invitedElsewhere();
    const limit = await buildPlanLimit(app.build, { org_id: org.id, key: 'people', value: 0 });
    expect(await app.as.viewer.refused('member.invite_accept', { token })).toMatchObject({ reason: 'limit' });
    expect(await app.find('invitations', row.id)).toMatchObject({ state: 'open' });
    await sql('update plan_limits set value = 1 where id = $1', [limit.id]);
    await app.as.viewer.ok('member.invite_accept', { token });
  });
});

/** The active standing approval that this person gave. */
async function standingOf(membershipId: string) {
  const product = await buildProduct(app.build, { org_id: codonic.id });
  const venue = await buildVenue(app.build);
  return buildStandingApproval(app.build, {
    org_id: codonic.id,
    product_id: product.id,
    venue_id: venue.id,
    state: 'active',
    given_by: membershipId,
    given_at: app.build.at(-day),
    given_session_id: randomUUID(),
    starts_at: app.build.at(-day),
    examples: JSON.stringify([1, 2, 3].map((n) => ({ text: `Note ${n}` }))) as never,
  });
}
const says = async (caller: 'owner' | 'admin', name: 'member.role_set' | 'member.remove', input: object) => {
  const answer = await app.as[caller].call(name, input as never);
  if (answer.status !== 'needs_confirm') throw new Error(`It answered ${JSON.stringify(answer)}`);
  return answer.would.what;
};
const disable = (identityId: string) =>
  sql(`update identities set state = 'disabled', disabled_at = $2 where id = $1`, [
    identityId,
    app.build.at(),
  ]);
const setBackup = (membershipId: string) =>
  sql('update org_settings set backup_person_id = $1 where org_id = $2', [membershipId, codonic.id]);
const backup = async () =>
  (await sql('select backup_person_id from org_settings where org_id = $1', [codonic.id])).rows[0]
    ?.backup_person_id;

describe('member.role_set', () => {
  test('says what changes, then changes the role alone', async () => {
    const { id, name } = await joined('member');
    const input = { membership_id: id, role: 'admin' as const };
    expect(await says('admin', 'member.role_set', input)).toContain(
      `${name} would be an admin, and is a member now.`,
    );
    expect(await app.find('memberships', id)).toMatchObject({ role: 'member' });
    expect(await app.as.admin.ok('member.role_set', input)).toMatchObject({
      membership_id: id,
      role: 'admin',
      state: 'active',
      standing_approvals_paused: 0,
      was_backup_person: false,
    });
    expect(await app.find('memberships', id)).toMatchObject({ role: 'admin', state: 'active' });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'member.role_set',
      record_kind: 'membership',
      record_id: id,
    });
    expect((await app.audit('member.role_set')).findLast(({ record_id }) => record_id === id)).toMatchObject({
      record_id: id,
      details: { before: 'member', after: 'admin' },
    });
  });

  test('changes nothing where the role is that already', async () => {
    const { id } = await joined('viewer');
    const input = { membership_id: id, role: 'viewer' as const };
    expect(await says('admin', 'member.role_set', input)).toContain('is a viewer already');
    const before = (await app.events()).length;
    await app.as.admin.ok('member.role_set', input);
    expect(await app.events()).toHaveLength(before);
  });

  test('only an owner makes or unmakes an owner', async () => {
    const { id } = await joined('admin');
    const up = { membership_id: id, role: 'owner' as const };
    const down = { membership_id: id, role: 'member' as const };
    expect(await app.as.admin.refused('member.role_set', up)).toMatchObject({
      reason: 'role',
      needs: 'owner',
    });
    expect(await app.as.owner.ok('member.role_set', up)).toMatchObject({ role: 'owner' });
    expect(await app.as.admin.refused('member.role_set', down)).toMatchObject({ reason: 'role' });
    expect(await app.as.owner.ok('member.role_set', down)).toMatchObject({ role: 'member' });
  });

  test('never lowers the last owner, before it asks and after', async () => {
    const input = { membership_id: people.dana.membershipId, role: 'admin' as const };
    expect(await app.as.owner.call('member.role_set', input)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state' },
    });
    // An owner who left counts for nobody.
    const { id } = await joined('owner');
    await app.as.owner.ok('member.remove', { membership_id: id });
    expect(await app.as.owner.refused('member.role_set', input)).toMatchObject({ reason: 'state' });
    expect(await app.find('memberships', people.dana.membershipId)).toMatchObject({ role: 'owner' });
  });

  test('counts no owner whose account is disabled', async () => {
    const { id, identityId } = await joined('owner');
    await disable(identityId);
    const dana = { membership_id: people.dana.membershipId };
    for (const confirm of [false, true]) {
      expect(
        await app.as.owner.call('member.role_set', { ...dana, role: 'admin' }, { confirm }),
      ).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
      expect(await app.as.owner.call('member.remove', dana, { confirm })).toMatchObject({
        status: 'refused',
        refusal: { reason: 'state' },
      });
    }
    // The disabled one can go, because Dana stays.
    expect(await app.as.owner.ok('member.remove', { membership_id: id })).toMatchObject({ state: 'removed' });
  });

  test('needs a fresh sign-in, and so does member.remove', async () => {
    const { id: membership_id } = await joined('member');
    const signedIn = (at: Date) =>
      sql('update sessions set signed_in_at = $1 where identity_id = $2', [at, people.dana.identityId]);
    await signedIn(new Date(app.clock.now().getTime() - 11 * 60_000));
    try {
      expect(await app.as.owner.refused('member.role_set', { membership_id, role: 'admin' })).toMatchObject({
        reason: 'expired',
      });
      expect(await app.as.owner.refused('member.remove', { membership_id })).toMatchObject({
        reason: 'expired',
      });
      expect(await app.find('memberships', membership_id)).toMatchObject({ role: 'member', state: 'active' });
    } finally {
      await signedIn(app.clock.now());
    }
    expect(await app.as.owner.ok('member.role_set', { membership_id, role: 'admin' })).toMatchObject({
      role: 'admin',
    });
  });

  test('of two that would each lower one of the last two owners at once, one is refused', async () => {
    const { id } = await joined('owner');
    const lower = (membership_id: string) =>
      app.as.owner.call('member.role_set', { membership_id, role: 'admin' }, { confirm: true });
    try {
      const answers = await Promise.all([lower(id), lower(people.dana.membershipId)]);
      expect(answers.filter(({ status }) => status === 'ok')).toHaveLength(1);
      const { rows } = await sql(
        `select id from memberships where org_id = $1 and role = 'owner' and state = 'active'`,
        [codonic.id],
      );
      expect(rows).toHaveLength(1);
    } finally {
      await sql(`update memberships set role = 'owner' where id = $1`, [people.dana.membershipId]);
    }
  });

  test('pauses what they gave and may no longer approve, and takes the second place in the notices', async () => {
    const { id } = await joined('admin');
    const standing = await standingOf(id);
    await setBackup(id);
    // A member may still approve under this rule, so nothing pauses.
    expect(await app.as.admin.ok('member.role_set', { membership_id: id, role: 'member' })).toMatchObject({
      standing_approvals_paused: 0,
      was_backup_person: false,
    });
    expect(await backup()).toBe(id);
    const input = { membership_id: id, role: 'viewer' as const };
    const what = await says('admin', 'member.role_set', input);
    expect(what).toContain('One standing approval rests on their yes and would pause');
    expect(what).toContain('backup person');
    expect(await app.as.admin.ok('member.role_set', input)).toMatchObject({
      approves: 'nothing',
      standing_approvals_paused: 1,
      was_backup_person: true,
    });
    expect(await app.find('standing_approvals', standing.id)).toMatchObject({ state: 'paused', trip: null });
    expect(await backup()).toBeNull();
  });

  test('is refused for nobody, for another organization and for somebody who left', async () => {
    const role = 'viewer' as const;
    for (const membership_id of [randomUUID(), people.ravi.membershipId]) {
      expect(await app.as.owner.refused('member.role_set', { membership_id, role })).toMatchObject({
        reason: 'not_found',
      });
    }
    const { id: membership_id } = await joined();
    await app.as.admin.ok('member.remove', { membership_id });
    expect(await app.as.admin.refused('member.role_set', { membership_id, role })).toMatchObject({
      reason: 'state',
    });
  });

  test('holds for their agents from the next call', async () => {
    await sql(`update memberships set role = 'admin' where id = $1`, [people.lin.membershipId]);
    try {
      await app.as.owner.ok('member.role_set', { membership_id: people.lin.membershipId, role: 'viewer' });
      expect(
        await app.as.member.refused('member.invite', { email: address(), role: 'viewer' }),
      ).toMatchObject({ reason: 'role' });
    } finally {
      await sql(`update memberships set role = 'member' where id = $1`, [people.lin.membershipId]);
    }
  });
});

describe('member.remove', () => {
  test('ends their sessions, their agent logins and their tokens at once', async () => {
    const { id, identityId, name } = await joined('member');
    const session = await sessionFor(identityId);
    const token = await buildApiToken(app.build, `script ${id}`, {
      identity_id: identityId,
      org_id: codonic.id,
      kind: 'script',
      label: 'nightly',
    });
    await setBackup(id);
    const standing = await standingOf(id);
    const what = await says('admin', 'member.remove', { membership_id: id });
    expect(what).toContain(`${name} would be removed`);
    expect(what).toContain('One standing approval');
    expect(await app.find('memberships', id)).toMatchObject({ state: 'active' });

    expect(await app.as.admin.ok('member.remove', { membership_id: id })).toMatchObject({
      membership_id: id,
      name,
      state: 'removed',
      approves: 'nothing',
      logins_ended: 0,
      tokens_ended: 1,
      standing_approvals_paused: 1,
      was_backup_person: true,
    });
    expect(await app.find('memberships', id)).toMatchObject({
      state: 'removed',
      removed_at: app.clock.now(),
      removed_by: people.omar.membershipId,
    });
    expect(await app.find('sessions', session)).toBeUndefined();
    expect(await app.find('api_tokens', token.id)).toMatchObject({ state: 'revoked' });
    expect(await app.find('standing_approvals', standing.id)).toMatchObject({ state: 'paused', trip: null });
    expect(await backup()).toBeNull();
    expect((await app.audit('member.remove')).findLast(({ record_id }) => record_id === id)).toMatchObject({
      record_kind: 'membership',
      record_id: id,
      details: { role: 'member', tokens_ended: 1, standing_approvals_paused: 1, was_backup_person: true },
    });
    // What ended with them says so itself, under the operation that did it.
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'standing.paused',
      operation: 'member.remove',
      record_id: standing.id,
    });
    expect(await app.as.admin.refused('member.remove', { membership_id: id })).toMatchObject({
      reason: 'state',
    });
  });

  test('takes the push of their phones away, also for somebody who stays in another organization', async () => {
    const { id, identityId } = await joined('member');
    await buildMembership(app.build, { org_id: tidewater.id, identity_id: identityId, role: 'member' });
    const phone = await buildDevice(app.build, { identity_id: identityId });
    const old = await buildDevice(app.build, { identity_id: identityId });
    const others = await buildDevice(app.build, { identity_id: people.lin.identityId });
    const session = await sessionFor(identityId, { kind: 'phone', device_id: phone.id });
    await app.as.admin.ok('member.remove', { membership_id: id });
    expect(await app.find('sessions', session)).toBeUndefined();
    expect(await app.find('devices', phone.id)).toBeUndefined();
    expect(await app.find('devices', old.id)).toBeUndefined();
    expect(await app.find('devices', others.id)).toBeDefined();
    await sql('delete from devices where id = $1', [others.id]);
  });

  test('never removes the last owner, and an owner is removed by an owner alone', async () => {
    const dana = { membership_id: people.dana.membershipId };
    expect(await app.as.owner.refused('member.remove', dana)).toMatchObject({ reason: 'state' });
    const { id } = await joined('owner');
    expect(await app.as.admin.refused('member.remove', { membership_id: id })).toMatchObject({
      reason: 'role',
      needs: 'owner',
    });
    expect(await says('owner', 'member.remove', dana)).toContain('You would leave the organization');
    await app.as.owner.ok('member.remove', { membership_id: id });
  });

  test('is not found for nobody and for another organization', async () => {
    for (const membership_id of [randomUUID(), people.ravi.membershipId]) {
      expect(await app.as.owner.refused('member.remove', { membership_id })).toMatchObject({
        reason: 'not_found',
      });
    }
  });
});

describe('member.profile_update', () => {
  test('changes what is given, for the caller alone, and null clears it', async () => {
    const changed = await app.as.member.ok('member.profile_update', {
      name: ' Lin W. ',
      locale: 'pt-BR',
      time_zone: 'europe/lisbon',
    });
    expect(changed).toEqual({
      name: 'Lin W.',
      email: people.lin.email,
      locale: 'pt-BR',
      time_zone: 'Europe/Lisbon',
    });
    expect(await app.find('identities', people.lin.identityId)).toMatchObject({
      name: 'Lin W.',
      locale: 'pt-BR',
      time_zone: 'Europe/Lisbon',
    });
    expect(
      (await app.audit('member.profile_update')).findLast(
        ({ record_id }) => record_id === people.lin.identityId,
      ),
    ).toMatchObject({
      record_kind: 'identity',
      record_id: people.lin.identityId,
      details: { changed: ['name', 'locale', 'time_zone'] },
    });
    const before = (await app.events()).length;
    await app.as.member.ok('member.profile_update', { name: 'Lin W.' });
    expect(await app.events()).toHaveLength(before);
    expect(
      await app.as.member.ok('member.profile_update', { name: 'Lin Wei', locale: null, time_zone: null }),
    ).toMatchObject({ name: 'Lin Wei', locale: null, time_zone: null });
  });

  test('refuses nothing, an empty name, and what is no language or time zone', async () => {
    const wrong = [{}, { name: '  ' }, { locale: 'a language' }, { time_zone: 'Mars/Base' }];
    for (const input of wrong) {
      expect(await app.as.member.refused('member.profile_update', input)).toMatchObject({
        reason: 'invalid',
      });
    }
  });

  test('is that of the person for their agent, and of nobody for an agent of the platform', async () => {
    const { time_zone, email } = await app.agent.operate.ok('member.profile_update', { time_zone: 'UTC' });
    expect([time_zone, email]).toEqual(['UTC', people.dana.email]);
    const nobody = app.platformAgent('supervisor') as unknown as typeof app.as.viewer;
    expect((await nobody.call('member.profile_update', { time_zone: 'UTC' })).status).toBe('refused');
    expect((await nobody.call('member.session_list', {})).status).toBe('refused');
  });
});

describe("a person's own sessions", () => {
  test('are listed with the one of this call, and none that is over or of the admin app', async () => {
    const own = { identity_id: people.lin.identityId };
    const phone = await sessionFor(own.identity_id, {
      kind: 'phone',
      device_name: 'Pixel',
      signed_in_with: 'email_link',
      last_used_at: app.build.at(-day),
    });
    const over = await sessionFor(own.identity_id, { expires_at: app.build.at(-1) });
    const unused = await sessionFor(own.identity_id, {
      signed_in_at: app.build.at(-20 * day),
      last_used_at: app.build.at(-15 * day),
    });
    const admin = await sessionFor(own.identity_id, { app: 'admin', current_org_id: null });
    const { sessions } = await app.as.member.ok('member.session_list', {});
    const ids = sessions.map(({ id }) => id);
    expect(ids).toHaveLength(2);
    expect(sessions[0]).toMatchObject({ kind: 'browser', is_current: true });
    expect(sessions[1]).toEqual({
      id: phone,
      kind: 'phone',
      device_name: 'Pixel',
      signed_in_with: 'email_link',
      signed_in_at: app.build.at().toISOString(),
      last_used_at: app.build.at(-day).toISOString(),
      expires_at: app.build.at(13 * day).toISOString(),
      is_current: false,
    });
    for (const session_id of [over, unused, admin, randomUUID()]) {
      expect(await app.as.member.refused('member.session_end', { session_id })).toMatchObject({
        reason: 'not_found',
      });
    }
    expect(JSON.stringify(sessions)).not.toContain('hash');
    await sql('delete from sessions where id = any ($1::uuid[])', [[phone, over, unused, admin]]);
  });

  test('of an agent are those of its person, and none is its own', async () => {
    const { sessions } = await app.agent.read_only.ok('member.session_list', {});
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every(({ is_current }) => !is_current)).toBe(true);
  });

  test('end one by one, and the device gets no more notices', async () => {
    const identity_id = people.lin.identityId;
    const device = await buildDevice(app.build, { identity_id });
    const session_id = await sessionFor(identity_id, {
      kind: 'phone',
      device_name: 'Pixel',
      device_id: device.id,
    });
    expect(await app.as.owner.refused('member.session_end', { session_id })).toMatchObject({
      reason: 'not_found',
    });
    const asked = await app.as.member.call('member.session_end', { session_id });
    expect(JSON.stringify(asked)).toContain('Pixel would be signed out');
    expect(await app.find('sessions', session_id)).toBeDefined();
    expect(await app.as.member.ok('member.session_end', { session_id })).toEqual({
      id: session_id,
      device_name: 'Pixel',
      state: 'ended',
      was_current: false,
    });
    expect(await app.find('sessions', session_id)).toBeUndefined();
    expect(await app.find('devices', device.id)).toBeUndefined();
    expect(
      (await app.audit('member.session_end')).findLast(({ record_id }) => record_id === session_id),
    ).toMatchObject({
      record_kind: 'session',
      record_id: session_id,
      details: { kind: 'phone', was_current: false },
    });
  });

  test('the one of this call signs the caller out', async () => {
    const { sessions } = await app.as.member.ok('member.session_list', {});
    const current = sessions.find(({ is_current }) => is_current)?.id ?? '';
    const what = await app.as.member.call('member.session_end', { session_id: current });
    expect(JSON.stringify(what)).toContain('the one you are using now');
    expect(await app.as.member.ok('member.session_end', { session_id: current })).toMatchObject({
      was_current: true,
    });
    expect((await app.as.member.call('member.list', {})).status).not.toBe('ok');
  });
});

describe('somebody with an agent', () => {
  test('is removed, and the agent is refused from the same moment', async () => {
    // A person of the world, who has a login of each level. It is the last test, and Dana is not alone.
    const { id } = await joined('owner');
    await sql(`update memberships set role = 'owner' where id = $1`, [people.omar.membershipId]);
    const login = loginIdOf(people.dana.identityId, 'operate');
    expect((await app.agent.operate.call('member.list', {})).status).toBe('ok');
    const gone = await app.as.admin.ok('member.remove', { membership_id: people.dana.membershipId });
    expect(gone.logins_ended).toBe(3);
    expect(await app.find('mcp_logins', login)).toMatchObject({
      state: 'ended',
      ended_reason: 'access_removed',
    });
    await expect(
      app.main.api.identify({ kind: 'token', value: tokenOf(people.dana.identityId, 'operate') }),
    ).rejects.toThrow();
    await expect(
      app.main.api.identify({ kind: 'session', value: sessionOf(people.dana.identityId) }),
    ).rejects.toThrow();
    expect(await app.find('memberships', id)).toMatchObject({ state: 'active' });
  });
});
