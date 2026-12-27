import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { buildSession } from '@superseo/testing/builders/access';
import { buildSupportSession } from '@superseo/testing/builders/mcp_events_platform';
import { buildIdentity, buildPlatformStaff } from '@superseo/testing/builders/tenancy';
import { loginIdOf, sessionOf, tokenOf } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let made = 0;
const address = (): string => {
  made += 1;
  return `colleague${made}@people.example`;
};
/** Somebody who is on the team, and who signed in. */
async function colleague(role: 'support' | 'scoped' | 'admin' | 'owner' = 'support') {
  const email = address();
  const { id: identity_id } = await buildIdentity(app.build, { email, name: `Colleague ${made}` });
  const row = await buildPlatformStaff(app.build, {
    identity_id,
    email,
    role,
    scope_org_ids: role === 'scoped' ? [codonic.id] : [],
    state: 'active',
    joined_at: app.build.at(),
  });
  return { id: row.id, identityId: identity_id, email, name: `Colleague ${made}` };
}
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

conforms('admin', 'staff', () => app, {
  'staff.list': () => ({}),
  'staff.invite': () => ({ email: address(), role: 'support' }),
  'staff.role_set': async () => ({ staff_id: (await colleague()).id, role: 'admin' }),
  'staff.remove': async () => ({ staff_id: (await colleague()).id }),
});

const invite = (input: object) => app.staff.owner.ok('staff.invite', input as never);
const refused = (input: object) => app.staff.owner.refused('staff.invite', input as never);

describe('staff.list', () => {
  test('shows the team with its roles, and counts each role', async () => {
    const { items, roles } = await app.staff.support.ok('staff.list', { limit: 200 });
    expect(items.find(({ id }) => id === staff.support.staffId)).toMatchObject({
      identity_id: staff.support.identityId,
      name: staff.support.name,
      email: staff.support.email,
      role: 'support',
      scope: null,
      state: 'active',
      is_you: true,
    });
    expect(items.find(({ id }) => id === staff.scoped.staffId)).toMatchObject({
      scope: { count: 1, organizations: [{ id: codonic.id, name: 'Codonic' }] },
      is_you: false,
    });
    expect(roles.map(({ role }) => role)).toEqual(['support', 'scoped', 'admin', 'owner']);
    expect(roles.find(({ role }) => role === 'owner')).toMatchObject({ active: 1, invited: 0 });
  });

  test('says when each signed in last', async () => {
    const { id, identityId, email } = await colleague();
    const last = async () =>
      (await app.staff.support.ok('staff.list', { limit: 200 })).items.find((one) => one.id === id)
        ?.last_sign_in_at;
    expect(await last()).toBeNull();
    const at = app.build.at(-90 * 60_000);
    await app.database
      .pool('superseo_owner')
      .query('update platform_staff set last_sign_in_at = $1 where identity_id = $2', [at, identityId]);
    expect(await last()).toBe(at.toISOString());
    expect(email).not.toBe('');
  });

  test('names to a scoped admin only the organizations of their scope', async () => {
    const { id } = await invite({
      email: address(),
      role: 'scoped',
      scope_org_ids: [codonic.id, tidewater.id],
    });
    const list = async (caller: 'admin' | 'scoped') =>
      (await app.staff[caller].ok('staff.list', { limit: 200 })).items.find((one) => one.id === id)?.scope;
    expect((await list('admin'))?.organizations.map(({ name }) => name).sort()).toEqual([
      'Codonic',
      'Tidewater',
    ]);
    expect(await list('scoped')).toEqual({
      count: 2,
      organizations: [{ id: codonic.id, name: 'Codonic' }],
    });
  });

  test('has pages, and those who were removed when asked', async () => {
    const gone = await buildPlatformStaff(app.build, {
      identity_id: people.ravi.identityId,
      state: 'removed',
      removed_at: app.build.at(),
    });
    const ids = async (include_removed: boolean) => {
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await app.staff.admin.ok('staff.list', {
          limit: 2,
          include_removed,
          ...(cursor === undefined ? {} : { cursor }),
        });
        seen.push(...page.items.map(({ id }) => id));
        cursor = page.next_cursor ?? undefined;
      } while (cursor !== undefined);
      expect(new Set(seen).size).toBe(seen.length);
      return seen;
    };
    const now = await ids(false);
    expect(now).not.toContain(gone.id);
    const all = await ids(true);
    expect(all).toContain(gone.id);
    expect(all.filter((id) => now.includes(id))).toEqual(now);
  });
});

describe('the changes of the team', () => {
  test('need a sign-in of the last 10 minutes, and the tool on the server has none to ask for', async () => {
    const { id: staff_id } = await colleague();
    const signedIn = (at: Date) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('sessions')
          // The clock may have passed what a session lasts unused.
          .set({
            signed_in_at: at,
            last_used_at: app.clock.now(),
            expires_at: new Date(app.clock.now().getTime() + 3_600_000),
          })
          .where('identity_id', '=', staff.owner.identityId)
          .execute(),
      );
    const changes = [
      ['staff.invite', { email: address(), role: 'owner' }],
      ['staff.role_set', { staff_id, role: 'owner' }],
      ['staff.remove', { staff_id }],
    ] as const;
    const before = await app.find('platform_staff', staff_id);
    await signedIn(new Date(app.clock.now().getTime() - 11 * 60_000));
    for (const [name, input] of changes) {
      for (const confirm of [false, true]) {
        const refusal = await app.staff.owner.refused(name, input as never, { confirm });
        expect(refusal, name).toMatchObject({
          reason: 'expired',
          next: { screen: 'SignIn', text: expect.stringContaining('of the last 10 minutes') },
        });
      }
    }
    expect(await app.find('platform_staff', staff_id)).toEqual(before);
    const onServer = {
      kind: 'person',
      server: 'admin',
      channel: 'ops',
      identityId: staff.owner.identityId,
      name: staff.owner.name,
      orgId: null,
      membershipId: null,
      role: 'owner',
      scopeOrgIds: null,
      sessionId: null,
      signedInAt: new Date(app.clock.now().getTime() - 86_400_000),
    } as const;
    expect(
      (
        await app
          .adminCaller(onServer)
          .call('staff.role_set', { staff_id, role: 'admin' }, { confirm: false })
      ).status,
    ).toBe('needs_confirm');
    await signedIn(app.clock.now());
    await app.staff.owner.ok('staff.role_set', { staff_id, role: 'admin' });
  });
});

describe('staff.invite', () => {
  test('says what it does, then makes the row and queues the mail', async () => {
    const input = { email: 'Ana@People.Example', role: 'scoped' as const, scope_org_ids: [codonic.id] };
    const asked = await app.staff.owner.call('staff.invite', input);
    expect(asked).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(asked)).toContain('ana@people.example would join');
    expect(JSON.stringify(asked)).toContain('Codonic');
    const row = await invite(input);
    expect(row).toMatchObject({
      identity_id: null,
      name: '',
      email: 'ana@people.example',
      role: 'scoped',
      state: 'invited',
      scope: { count: 1 },
      invited_by: staff.owner.name,
      invited_at: app.clock.now().toISOString(),
      joined_at: null,
    });
    expect(await app.find('platform_staff', row.id)).toMatchObject({
      invited_by: staff.owner.identityId,
      scope_org_ids: [codonic.id],
    });
    expect(app.fakes.jobs.of('notify.system_mail').at(-1)).toMatchObject({
      key: `staff-invitation:${row.id}`,
      payload: { staff_id: row.id },
    });
    expect((await app.events(null)).at(-1)).toMatchObject({ name: 'staff.invite', record_id: row.id });
    expect((await app.audit('staff.invite')).findLast(({ record_id }) => record_id === row.id)).toMatchObject(
      {
        record_id: row.id,
        details: { role: 'scoped', scope_org_ids: [codonic.id] },
      },
    );
  });

  test('refuses an address that is on the team or invited, before it asks', async () => {
    const email = address();
    await invite({ email, role: 'support' });
    expect(await refused({ email, role: 'admin' })).toMatchObject({ reason: 'state' });
    expect(await refused({ email: staff.admin.email, role: 'admin' })).toMatchObject({ reason: 'state' });
    // The address they sign in with today counts too.
    await app.database
      .pool('superseo_owner')
      .query(`update identities set email = 'moved@people.example' where id = $1`, [
        staff.support.identityId,
      ]);
    expect(await refused({ email: 'moved@people.example', role: 'admin' })).toMatchObject({
      reason: 'state',
    });
    expect((await app.staff.owner.call('staff.invite', { email, role: 'admin' })).status).toBe('refused');
  });

  test('takes a scope for a scoped admin and for nobody else', async () => {
    const email = address();
    expect(await refused({ email, role: 'scoped' })).toMatchObject({ reason: 'invalid' });
    expect(await refused({ email, role: 'admin', scope_org_ids: [codonic.id] })).toMatchObject({
      reason: 'invalid',
    });
    expect(await refused({ email, role: 'scoped', scope_org_ids: [randomUUID()] })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('invites somebody again who was removed, and what they did keeps their name', async () => {
    const { identityId, email } = people.lin;
    const before = await buildPlatformStaff(app.build, {
      identity_id: identityId,
      email,
      state: 'removed',
      joined_at: app.build.at(-1000),
      removed_at: app.build.at(),
    });
    const again = await invite({ email, role: 'support' });
    // They have not signed in on the new row, and the old one goes on saying who it was.
    expect(again).toMatchObject({ identity_id: null, state: 'invited', name: '', joined_at: null });
    const listed = async () =>
      (await app.staff.support.ok('staff.list', { limit: 200, include_removed: true })).items;
    const known = (await listed()).find(({ id }) => id === before.id);
    expect(known).toMatchObject({ state: 'removed', identity_id: identityId, name: people.lin.name });
    expect((await listed()).find(({ id }) => id === again.id)).toMatchObject({ identity_id: null, name: '' });
    expect(await app.find('platform_staff', before.id)).toMatchObject({
      state: 'removed',
      identity_id: null,
      former_identity_id: identityId,
    });
    expect(await app.find('platform_staff', again.id)).toMatchObject({ identity_id: identityId });
    expect(await refused({ email, role: 'support' })).toMatchObject({ reason: 'state' });
  });
});

describe('staff.role_set', () => {
  test('says what changes, then changes the role and the scope', async () => {
    const { id: staff_id, name, email } = await colleague('support');
    const input = { staff_id, role: 'scoped' as const, scope_org_ids: [tidewater.id, codonic.id] };
    const asked = JSON.stringify(await app.staff.owner.call('staff.role_set', input));
    expect(asked).toContain(`${name} would have the role scoped`);
    expect(asked).toContain('It is support now');
    expect(asked).toContain('Tidewater, Codonic');
    expect(await app.staff.owner.ok('staff.role_set', input)).toMatchObject({
      id: staff_id,
      role: 'scoped',
      scope: { count: 2 },
      state: 'active',
    });
    expect(await app.find('platform_staff', staff_id)).toMatchObject({
      role: 'scoped',
      scope_org_ids: [tidewater.id, codonic.id],
    });
    expect((await app.events(null)).at(-1)).toMatchObject({ name: 'staff.role_set', record_id: staff_id });
    expect(
      (await app.audit('staff.role_set')).findLast(({ record_id }) => record_id === staff_id),
    ).toMatchObject({
      record_id: staff_id,
      details: {
        before: { role: 'support', scope_org_ids: [] },
        after: { role: 'scoped', scope_org_ids: [tidewater.id, codonic.id] },
      },
    });
    // The same again changes nothing, in whatever order the organizations are given.
    const events = (await app.events(null)).length;
    await app.staff.owner.ok('staff.role_set', { ...input, scope_org_ids: [codonic.id, tidewater.id] });
    expect(await app.events(null)).toHaveLength(events);
    // Another role takes the scope away.
    expect(await app.staff.owner.ok('staff.role_set', { staff_id, role: 'admin' })).toMatchObject({
      role: 'admin',
      scope: null,
      email,
    });
    expect(await app.find('platform_staff', staff_id)).toMatchObject({ scope_org_ids: [] });
  });

  test('changes the role of somebody who was invited', async () => {
    const { id: staff_id } = await invite({ email: address(), role: 'support' });
    expect(await app.staff.owner.ok('staff.role_set', { staff_id, role: 'admin' })).toMatchObject({
      role: 'admin',
      state: 'invited',
    });
  });

  test('never lowers the last owner: one who was invited or removed is none', async () => {
    const input = { staff_id: staff.owner.staffId, role: 'admin' as const };
    await invite({ email: address(), role: 'owner' });
    expect(await app.staff.owner.call('staff.role_set', input)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state' },
    });
    const second = await colleague('owner');
    await app.staff.owner.ok('staff.role_set', { staff_id: second.id, role: 'admin' });
    expect(await app.staff.owner.refused('staff.role_set', input)).toMatchObject({ reason: 'state' });
    expect(await app.find('platform_staff', staff.owner.staffId)).toMatchObject({ role: 'owner' });
  });

  test('counts no owner whose account is disabled, and neither does staff.remove', async () => {
    const second = await colleague('owner');
    await app.database
      .pool('superseo_owner')
      .query(`update identities set state = 'disabled', disabled_at = $2 where id = $1`, [
        second.identityId,
        app.build.at(),
      ]);
    const { staffId: staff_id } = staff.owner;
    for (const confirm of [false, true]) {
      for (const answer of [
        await app.staff.owner.call('staff.role_set', { staff_id, role: 'admin' }, { confirm }),
        await app.staff.owner.call('staff.remove', { staff_id }, { confirm }),
      ]) {
        expect(answer).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
      }
    }
    expect(await app.staff.owner.ok('staff.remove', { staff_id: second.id })).toMatchObject({
      state: 'removed',
    });
  });

  test('is refused for nobody, for somebody who was removed, and with a wrong scope', async () => {
    const set = (input: object) => app.staff.owner.refused('staff.role_set', input as never);
    expect(await set({ staff_id: randomUUID(), role: 'admin' })).toMatchObject({ reason: 'not_found' });
    const { id: staff_id } = await colleague();
    expect(await set({ staff_id, role: 'scoped' })).toMatchObject({ reason: 'invalid' });
    expect(await set({ staff_id, role: 'admin', scope_org_ids: [codonic.id] })).toMatchObject({
      reason: 'invalid',
    });
    expect(await set({ staff_id, role: 'scoped', scope_org_ids: [randomUUID()] })).toMatchObject({
      reason: 'not_found',
    });
    await app.staff.owner.ok('staff.remove', { staff_id });
    expect(await set({ staff_id, role: 'admin' })).toMatchObject({ reason: 'state' });
  });
});

describe('staff.remove', () => {
  test('ends the admin sessions at once, and those of the main app stay', async () => {
    const { id: staff_id, identityId: identity_id, name, email } = await colleague('admin');
    const session = async (values: object) =>
      (await buildSession(app.build, `${email} ${randomUUID()}`, { identity_id, ...values })).id;
    const admin = await session({ app: 'admin' });
    const main = await session({});
    const asked = JSON.stringify(await app.staff.owner.call('staff.remove', { staff_id }));
    expect(asked).toContain(`${name} would leave the platform's team, where they are admin now`);
    expect(await app.find('sessions', admin)).toBeDefined();
    expect(await app.staff.owner.ok('staff.remove', { staff_id })).toMatchObject({
      id: staff_id,
      name,
      state: 'removed',
      removed_at: app.clock.now().toISOString(),
      logins_ended: 0,
      tokens_ended: 0,
    });
    expect(await app.find('platform_staff', staff_id)).toMatchObject({
      state: 'removed',
      removed_by: staff.owner.identityId,
    });
    expect(await app.find('sessions', admin)).toBeUndefined();
    expect(await app.find('sessions', main)).toBeDefined();
    expect(
      (await app.audit('staff.remove')).findLast(({ record_id }) => record_id === staff_id),
    ).toMatchObject({
      record_id: staff_id,
      details: { role: 'admin', logins_ended: 0 },
    });
    expect(await app.staff.owner.refused('staff.remove', { staff_id })).toMatchObject({ reason: 'state' });
    expect(await app.staff.owner.refused('staff.remove', { staff_id: randomUUID() })).toMatchObject({
      reason: 'not_found',
    });
    // The address is free again.
    await invite({ email, role: 'support' });
  });

  test('closes their open "View as" session, and the customer reads when it ended', async () => {
    const viewer = async (values: object) => {
      const { id: staff_id, identityId: identity_id } = await colleague('owner');
      const session = await buildSupportSession(app.build, {
        identity_id,
        org_id: codonic.id,
        org_name: codonic.name,
        reason: 'They cannot find a draft',
        ...values,
      });
      await app.staff.owner.ok('staff.remove', { staff_id });
      const { rows } = await app.database
        .pool('superseo_owner')
        .query('select * from access_log where support_session_id = $1', [session.id]);
      return { session: await app.find('support_sessions', session.id), rows };
    };
    const now = app.clock.now();
    const minutes = (n: number) => new Date(now.getTime() + n * 60_000);
    const open = await viewer({ started_at: minutes(-10), ends_at: minutes(20) });
    expect(open.session).toMatchObject({
      ended_at: now,
      how_ended: 'by_hand',
      ended_by: staff.owner.identityId,
    });
    expect(open.rows).toMatchObject([
      {
        org_id: codonic.id,
        kind: 'support_session',
        support_step: 'ended',
        caller_kind: 'person',
        identity_id: staff.owner.identityId,
        person_name: staff.owner.name,
        reason: 'They cannot find a draft',
        duration_seconds: 600,
      },
    ]);
    // Its time was over and the sweep had not come by.
    const over = await viewer({ started_at: minutes(-40), ends_at: minutes(-10) });
    expect(over.session).toMatchObject({ ended_at: minutes(-10), how_ended: 'ran_out', ended_by: null });
    expect(over.rows).toMatchObject([{ support_step: 'ended', duration_seconds: 1800 }]);
  });

  test('takes back an invitation that nobody took up', async () => {
    const { id: staff_id } = await invite({ email: address(), role: 'support' });
    const asked = JSON.stringify(await app.staff.owner.call('staff.remove', { staff_id }));
    expect(asked).toContain('was invited and has not come');
    expect(await app.staff.owner.ok('staff.remove', { staff_id })).toMatchObject({ state: 'removed' });
  });

  test('never removes the last owner, and ends the agent logins of one who is not', async () => {
    const own = { staff_id: staff.owner.staffId };
    expect(await app.staff.owner.refused('staff.remove', own)).toMatchObject({ reason: 'state' });
    await colleague('owner');
    const gone = await app.staff.owner.ok('staff.remove', own);
    expect(gone.logins_ended).toBeGreaterThan(0);
    expect(gone.tokens_ended).toBeGreaterThan(0);
    const { identityId } = staff.owner;
    expect(await app.find('mcp_logins', loginIdOf(identityId, 'administer'))).toMatchObject({
      state: 'ended',
      ended_reason: 'access_removed',
    });
    const { api } = app.admin;
    await expect(api.identify({ kind: 'session', value: sessionOf(identityId) })).rejects.toThrow();
    await expect(api.identify({ kind: 'token', value: tokenOf(identityId, 'administer') })).rejects.toThrow();
  });
});
