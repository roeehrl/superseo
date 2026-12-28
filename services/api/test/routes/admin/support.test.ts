/** "View as": the start of a session, and the history of all of them. The time and the walls: src/auth/test. */
import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { buildRunner } from '@superseo/testing/builders/connections_browser';
import {
  buildAccessEntry,
  buildAuditEntry,
  buildSupportSession,
} from '@superseo/testing/builders/mcp_events_platform';
import { sessionOf } from '@superseo/testing/world';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

const { dana, lin, ravi } = people;
const reason = 'What does a member see on Approvals?';
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

/** One session at a time: the one before is over. */
const endAll = (given: TestApp) =>
  given.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('support_sessions')
      .set({ ended_at: given.clock.now(), how_ended: 'by_hand', ended_by: staff.owner.identityId })
      .where('ended_at', 'is', null)
      .execute(),
  );
/** An open session of the owner, and the only one. */
const openOne = async (given: TestApp) => {
  await endAll(given);
  const session = { identity_id: staff.owner.identityId, org_id: codonic.id, org_name: codonic.name, reason };
  return (await buildSupportSession(given.build, session)).id;
};
const customerRows = (orgId: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('access_log').selectAll().where('org_id', '=', orgId).orderBy('at').execute(),
  );

conforms('admin', 'support', () => app, {
  'support.view_as_list': () => ({}),
  'support.view_as_start': async (given) => {
    await endAll(given);
    return { org_id: codonic.id, reason };
  },
  'support.view_as_write_enable': async (given) => ({
    org_id: codonic.id,
    session_id: await openOne(given),
    reason: 'To put a wrong name back',
  }),
  'support.view_as_end': async (given) => ({ org_id: codonic.id, session_id: await openOne(given) }),
});

describe('support.view_as_start', () => {
  beforeEach(() => endAll(app));

  test('says first what it opens and what the customer reads, and opens nothing', async () => {
    const before = new Set((await customerRows(codonic.id)).map(({ id }) => id));
    const answer = await app.staff.owner.call('support.view_as_start', {
      org_id: codonic.id,
      reason,
      membership_id: lin.membershipId,
    });
    if (answer.status !== 'needs_confirm') throw new Error(JSON.stringify(answer));
    expect(answer.would.what).toContain('Codonic as Lin Wei, with the role member, for 30 minutes');
    expect(answer.would.what).toContain('access log');
    expect((await app.staff.owner.ok('support.view_as_list', {})).open).toEqual([]);
    // The question named a member, so the customer reads that it was asked, and of no session.
    expect((await customerRows(codonic.id)).filter(({ id }) => !before.has(id))).toMatchObject([
      { kind: 'admin_operation', operation: 'support.view_as_start', support_session_id: null, reason: null },
    ]);
  });

  test('opens it to read, as a member with the role of today, and tells the customer at once', async () => {
    const session = await app.staff.owner.ok('support.view_as_start', {
      org_id: codonic.id,
      reason,
      membership_id: lin.membershipId,
    });
    const now = app.clock.now();
    expect(session).toEqual({
      id: session.id,
      by: { identity_id: staff.owner.identityId, name: staff.owner.name },
      organization: codonic,
      reads_as: { role: 'member', member: { membership_id: lin.membershipId, name: lin.name } },
      reason,
      is_open: true,
      started_at: now.toISOString(),
      ends_at: new Date(now.getTime() + 30 * 60_000).toISOString(),
      how_ended: null,
      duration_seconds: 0,
      writing: null,
      writes: { made: 0, refused: 0 },
      screens: [],
      customer_sees: {
        id: expect.any(String),
        at: now.toISOString(),
        name: staff.owner.name,
        reason,
      },
    });
    const rows = (await customerRows(codonic.id)).filter((row) => row.support_session_id === session.id);
    expect(rows).toMatchObject([{ kind: 'support_session', support_step: 'started', reason }]);
    const audit = (await app.audit('support.view_as_start')).find((row) => row.record_id === session.id);
    expect(audit).toMatchObject({
      org_id: codonic.id,
      outcome: 'ok',
      record_kind: 'support_session',
      record_name: 'Codonic',
      reason,
      details: { reads_as_role: 'member', reads_as_membership_id: lin.membershipId },
    });
  });

  test('reads as a role alone, and as a viewer when nothing is said', async () => {
    const as = async (input: object) => {
      await endAll(app);
      return (await app.staff.owner.ok('support.view_as_start', { org_id: codonic.id, reason, ...input }))
        .reads_as;
    };
    expect(await as({})).toEqual({ role: 'viewer', member: null });
    expect(await as({ role: 'admin' })).toEqual({ role: 'admin', member: null });
  });

  test('refuses two answers to whose view, a stranger, no reason, and an organization that is not there', async () => {
    const refused = (input: object) =>
      app.staff.owner.refused('support.view_as_start', { org_id: codonic.id, reason, ...input });
    expect(await refused({ role: 'owner', membership_id: dana.membershipId })).toMatchObject({
      reason: 'invalid',
      field: 'role',
    });
    expect((await refused({ membership_id: ravi.membershipId })).reason).toBe('not_found');
    expect(await refused({ reason: '  ' })).toMatchObject({ reason: 'invalid', field: 'reason' });
    expect((await refused({ org_id: ravi.membershipId })).reason).toBe('not_found');
  });

  test('opens one at a time, and says so before the yes too', async () => {
    await app.staff.owner.ok('support.view_as_start', { org_id: codonic.id, reason });
    for (const confirm of [false, true]) {
      const refusal = await app.staff.owner.refused(
        'support.view_as_start',
        { org_id: tidewater.id, reason },
        { confirm },
      );
      expect(refusal).toMatchObject({ reason: 'state', next: { operation: 'support.view_as_end' } });
      expect(refusal.next?.text).toContain('Codonic');
    }
  });

  test('waits for the sweep where the session before ran out elsewhere, and says so before the yes too', async () => {
    const ranOut = (org: { id: string; name: string }) =>
      buildSupportSession(app.build, {
        identity_id: staff.owner.identityId,
        org_id: org.id,
        org_name: org.name,
        started_at: app.build.at(-31 * 60_000),
        ends_at: app.build.at(-60_000),
      });
    await ranOut(tidewater);
    const input = { org_id: codonic.id, reason };
    const asked = await app.staff.owner.refused('support.view_as_start', input, { confirm: false });
    expect(asked).toMatchObject({ reason: 'state' });
    expect(asked.next?.text).toContain('The session in Tidewater is closing');
    expect(await app.staff.owner.refused('support.view_as_start', input, { confirm: true })).toEqual(asked);

    // One of the same organization is closed by the start itself.
    await endAll(app);
    const before = await ranOut(codonic);
    expect((await app.staff.owner.call('support.view_as_start', input)).status).toBe('needs_confirm');
    await app.staff.owner.ok('support.view_as_start', input);
    expect(await app.find('support_sessions', before.id)).toMatchObject({ how_ended: 'ran_out' });
  });

  test('needs a sign-in of the last 10 minutes', async () => {
    const [session] = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('sessions')
        .set({ signed_in_at: new Date(app.clock.now().getTime() - 11 * 60_000) })
        .where('identity_id', '=', staff.owner.identityId)
        .returning('id')
        .execute(),
    );
    const refusal = await app.staff.owner.refused('support.view_as_start', { org_id: codonic.id, reason });
    expect(refusal.reason).toBe('expired');
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('sessions')
        .set({ signed_in_at: app.clock.now() })
        .where('id', '=', session?.id ?? '')
        .execute(),
    );
  });
});

describe('support.view_as_list', () => {
  test('gives the open session, and the history with what was seen and changed in each', async () => {
    await endAll(app);
    const minute = 60_000;
    const { build: make } = app;
    const base = { identity_id: staff.owner.identityId, reads_as_role: 'admin' };
    const past = await buildSupportSession(make, {
      ...base,
      org_id: tidewater.id,
      org_name: 'Tidewater',
      reads_as_membership_id: ravi.membershipId,
      reason: 'A campaign with a wrong name',
      started_at: make.at(-120 * minute),
      ends_at: make.at(-90 * minute),
      write_enabled_at: make.at(-115 * minute),
      write_reason: 'To put the name back',
      ended_at: make.at(-110 * minute),
      ended_by: staff.owner.identityId,
      how_ended: 'by_hand',
    });
    const entry = { org_id: tidewater.id, kind: 'support_session', support_session_id: past.id };
    const step = (support_step: string, at: number, subject = '') =>
      buildAccessEntry(make, {
        ...entry,
        support_step,
        subject,
        at: make.at(at * minute),
        person_name: staff.owner.name,
        reason: past.reason,
      });
    const started = await step('started', -120);
    await step('screen_opened', -119, 'Today');
    await step('screen_opened', -118, 'Campaigns');
    await step('screen_opened', -117, 'Today');
    await step('writing_enabled', -115);
    const change = {
      org_id: tidewater.id,
      caller_kind: 'support',
      support_session_id: past.id,
      at: make.at(-114 * minute),
    };
    await buildAuditEntry(make, { ...change, operation: 'customer.note_add' });
    await buildAuditEntry(make, {
      ...change,
      org_id: null,
      about_org_id: tidewater.id,
      operation: 'abuse.suspend',
      effect: 'DANGER',
      outcome: 'refused',
      refusal_reason: 'never',
    });
    await buildAuditEntry(make, { ...change, operation: 'support.view_as_write_enable' });

    // The sweep has not been at this one yet.
    const ranOut = await buildSupportSession(make, {
      identity_id: staff.admin.identityId,
      org_id: codonic.id,
      org_name: 'Codonic',
      started_at: make.at(-31 * minute),
      ends_at: make.at(-1 * minute),
    });
    const open = await app.staff.owner.ok('support.view_as_start', { org_id: codonic.id, reason });

    const list = await app.staff.admin.ok('support.view_as_list', {});
    expect(list.open.map(({ id }) => id)).toEqual([open.id]);
    expect(list.items.find(({ id }) => id === open.id)).toEqual(open);
    expect(list.items.find(({ id }) => id === ranOut.id)).toMatchObject({
      is_open: false,
      how_ended: 'ran_out',
      duration_seconds: 1800,
      by: { name: staff.admin.name },
      customer_sees: null,
    });
    expect(list.items.find(({ id }) => id === past.id)).toEqual({
      id: past.id,
      by: { identity_id: staff.owner.identityId, name: staff.owner.name },
      organization: tidewater,
      reads_as: { role: 'admin', member: { membership_id: ravi.membershipId, name: ravi.name } },
      reason: 'A campaign with a wrong name',
      is_open: false,
      started_at: make.at(-120 * minute).toISOString(),
      ends_at: make.at(-110 * minute).toISOString(),
      how_ended: 'by_hand',
      duration_seconds: 600,
      writing: { enabled_at: make.at(-115 * minute).toISOString(), reason: 'To put the name back' },
      writes: { made: 1, refused: 1 },
      // Each opening, as the customer's own log has it.
      screens: [
        { screen: 'Today', at: make.at(-119 * minute).toISOString() },
        { screen: 'Campaigns', at: make.at(-118 * minute).toISOString() },
        { screen: 'Today', at: make.at(-117 * minute).toISOString() },
      ],
      customer_sees: {
        id: started.id,
        at: started.at.toISOString(),
        name: staff.owner.name,
        reason: 'A campaign with a wrong name',
      },
    });
  });

  test('is filtered by whether it could write and by one session, and comes in pages', async () => {
    const all = await app.staff.admin.ok('support.view_as_list', { limit: 100 });
    const { counts } = all;
    if (counts === null) throw new Error('The first page has no counts');
    expect(counts.all).toBe(all.items.length);
    expect(counts.read_only + counts.with_writes).toBe(counts.all);
    const some = async (input: Parameters<typeof app.staff.admin.ok<'support.view_as_list'>>[1]) =>
      app.staff.admin.ok('support.view_as_list', { limit: 100, ...input });
    const writing = await some({ filter: 'with_writes' });
    expect(writing.items).toHaveLength(counts.with_writes);
    expect(writing.items.every((session) => session.writing !== null)).toBe(true);
    expect(writing.counts, 'the counts are of all on record').toEqual(counts);
    expect((await some({ filter: 'read_only' })).items).toHaveLength(counts.read_only);
    const [first, second] = all.items;
    expect((await some({ session_id: second?.id ?? '' })).items).toEqual([second]);

    const page = await some({ limit: 1 });
    expect(page.items).toEqual([first]);
    const next = await some({ limit: 1, cursor: page.next_cursor ?? '' });
    expect(next).toMatchObject({ items: [second], open: [], counts: null });
  });

  test('is read by an agent too, which cannot start one', async () => {
    expect((await app.staffAgent.read_only.ok('support.view_as_list', {})).items.length).toBeGreaterThan(0);
    const refusal = await app.staffAgent.administer.refused('support.view_as_start', {
      org_id: codonic.id,
      reason,
    });
    expect(refusal).toMatchObject({ reason: 'never', next: { screen: 'AdminSupport' } });
  });

  test('keeps the name of an organization that was deleted', async () => {
    const gone = await buildSupportSession(app.build, {
      identity_id: staff.owner.identityId,
      org_id: null,
      org_name: 'Gone Ltd',
      started_at: app.build.at(-86_400_000),
      ends_at: app.build.at(-86_300_000),
      ended_at: app.build.at(-86_300_000),
      how_ended: 'ran_out',
    });
    const { items } = await app.staff.admin.ok('support.view_as_list', { session_id: gone.id });
    expect(items).toMatchObject([{ organization: { id: null, name: 'Gone Ltd' }, how_ended: 'ran_out' }]);
  });
});

const minute = 60_000;
const about = async (sessionId: string) =>
  (await customerRows(codonic.id)).filter((row) => row.support_session_id === sessionId);

describe('support.view_as_write_enable', () => {
  beforeEach(() => endAll(app));

  test('turns writing on with a reason of its own, moves no clock, and tells the customer', async () => {
    const started = await app.staff.owner.ok('support.view_as_start', { org_id: codonic.id, reason });
    app.clock.advance(minute);
    const why = 'To put the name of a campaign back';
    const input = { org_id: codonic.id, session_id: started.id, reason: why };
    const enabled = await app.staff.owner.ok('support.view_as_write_enable', input);
    expect(enabled).toEqual({
      ...started,
      duration_seconds: 60,
      writing: { enabled_at: app.clock.now().toISOString(), reason: why },
    });
    expect(await about(started.id)).toMatchObject([
      { support_step: 'started', reason },
      { support_step: 'writing_enabled', reason: why, person_name: staff.owner.name },
    ]);
    const audit = (await app.audit('support.view_as_write_enable')).find(
      (row) => row.record_id === started.id,
    );
    expect(audit).toMatchObject({ org_id: codonic.id, record_name: 'Codonic', reason: why });
    expect((await app.staff.owner.refused('support.view_as_write_enable', input)).reason).toBe('state');
  });

  test('refuses no reason, a session that is over, and one of another person or organization', async () => {
    const session_id = await openOne(app);
    const refused = (input: object) =>
      app.staff.owner.refused('support.view_as_write_enable', {
        org_id: codonic.id,
        session_id,
        reason: 'To write',
        ...input,
      });
    expect(await refused({ reason: '  ' })).toMatchObject({ reason: 'invalid', field: 'reason' });
    expect((await refused({ org_id: tidewater.id })).reason).toBe('not_found');
    const others = await buildSupportSession(app.build, {
      identity_id: staff.admin.identityId,
      org_id: codonic.id,
    });
    expect((await refused({ session_id: others.id })).reason).toBe('not_found');
    await endAll(app);
    expect(await refused({})).toMatchObject({
      reason: 'state',
      next: { operation: 'support.view_as_start' },
    });
  });
});

describe('support.view_as_end', () => {
  beforeEach(() => endAll(app));

  test('ends it by hand before its time, and says to the customer how long it was', async () => {
    const started = await app.staff.owner.ok('support.view_as_start', { org_id: codonic.id, reason });
    app.clock.advance(5 * minute);
    const input = { org_id: codonic.id, session_id: started.id };
    const ended = await app.staff.owner.ok('support.view_as_end', input);
    expect(ended).toEqual({
      ...started,
      is_open: false,
      ends_at: app.clock.now().toISOString(),
      how_ended: 'by_hand',
      duration_seconds: 300,
    });
    expect((await about(started.id)).at(-1)).toMatchObject({
      support_step: 'ended',
      reason,
      duration_seconds: 300,
      person_name: staff.owner.name,
    });
    expect(await app.find('support_sessions', started.id)).toMatchObject({
      ended_by: staff.owner.identityId,
    });
    expect((await app.staff.owner.refused('support.view_as_end', input)).reason).toBe('state');
    // The next one can start at once.
    await app.staff.owner.ok('support.view_as_start', { org_id: tidewater.id, reason });
  });

  test("is done by the owner's agent, and the customer reads both names", async () => {
    const session_id = await openOne(app);
    await app.staffAgent.administer.ok('support.view_as_end', { org_id: codonic.id, session_id });
    expect(await about(session_id)).toMatchObject([
      {
        support_step: 'ended',
        caller_kind: 'person_agent',
        person_name: staff.owner.name,
        client_name: "The platform owner's coding agent",
      },
    ]);
  });

  test('is done from inside the session too', async () => {
    const session_id = await openOne(app);
    const caller = await app.admin.api.identify(
      { kind: 'session', value: sessionOf(staff.owner.identityId) },
      { supportSessionId: session_id },
    );
    if (caller.kind !== 'support') throw new Error('No session is open');
    const ended = await app.adminCaller(caller).ok('support.view_as_end', { org_id: codonic.id, session_id });
    expect(ended.how_ended).toBe('by_hand');
  });

  test('refuses one whose 30 minutes are over, one of another owner, and a job', async () => {
    const past = await buildSupportSession(app.build, {
      identity_id: staff.owner.identityId,
      org_id: codonic.id,
      started_at: app.build.at(-31 * minute),
      ends_at: app.build.at(-minute),
    });
    const input = { org_id: codonic.id, session_id: past.id };
    expect((await app.staff.owner.refused('support.view_as_end', input)).reason).toBe('state');
    const job = {
      kind: 'job',
      server: 'admin',
      channel: null,
      orgId: null,
      jobKind: 'sweep.timers',
    } as const;
    expect((await app.adminCaller(job).refused('support.view_as_end', input)).reason).toBe('not_found');
    await endAll(app);
    const others = await buildSupportSession(app.build, {
      identity_id: staff.admin.identityId,
      org_id: codonic.id,
    });
    expect(
      (await app.staff.owner.refused('support.view_as_end', { ...input, session_id: others.id })).reason,
    ).toBe('not_found');
  });
});

describe('what a session reaches', () => {
  /** As the server finds the caller, from the session of the page and the id of the "View as" session. */
  const inside = async (mayWrite: boolean) => {
    const id = await openOne(app);
    if (mayWrite) {
      await app.staff.owner.ok('support.view_as_write_enable', {
        org_id: codonic.id,
        session_id: id,
        reason: 'To put a wrong name back',
      });
    }
    const caller = await app.admin.api.identify(
      { kind: 'session', value: sessionOf(staff.owner.identityId) },
      { supportSessionId: id },
    );
    if (caller.kind !== 'support') throw new Error('No session is open');
    return app.adminCaller(caller);
  };

  test('its lists show its own organization, and none of another', async () => {
    await buildAuditEntry(app.build, { org_id: tidewater.id, operation: 'customer.note_add', app: 'admin' });
    await buildAuditEntry(app.build, {
      org_id: null,
      about_org_id: tidewater.id,
      operation: 'abuse.suspend',
      app: 'admin',
      outcome: 'needs_confirm',
    });
    await buildSupportSession(app.build, {
      identity_id: staff.admin.identityId,
      org_id: tidewater.id,
      org_name: tidewater.name,
      started_at: app.build.at(-86_400_000),
      ends_at: app.build.at(-86_300_000),
      ended_at: app.build.at(-86_300_000),
      how_ended: 'ran_out',
    });
    const everywhere = JSON.stringify(await app.staff.owner.ok('audit.list', { limit: 100 }));
    expect(everywhere, 'the owner outside a session sees it').toContain(tidewater.id);

    const session = await inside(false);
    expect((await session.ok('customer.list', {})).items.map(({ id }) => id)).toEqual([codonic.id]);
    const sessions = await session.ok('support.view_as_list', { limit: 100 });
    expect(sessions.items.length).toBeGreaterThan(0);
    expect(new Set(sessions.items.map(({ organization }) => organization.id))).toEqual(new Set([codonic.id]));
    expect(sessions.counts?.all).toBe(sessions.items.length);
    expect(sessions.open).toHaveLength(1);
    for (const read of ['audit.list', 'audit.login_list', 'audit.call_list', 'runner.list'] as const) {
      const seen = JSON.stringify(await session.ok(read, {}));
      expect(seen, read).not.toContain(tidewater.id);
      expect(seen, read).not.toContain('Tidewater');
    }
  });

  test('a record of another organization is not there, named or not', async () => {
    const session = await inside(true);
    const runner = await buildRunner(app.build, { org_id: tidewater.id });
    for (const org_id of [tidewater.id, codonic.id, undefined]) {
      const refusal = await session.refused('runner.get', { org_id, runner_id: runner.id });
      expect(refusal.reason, String(org_id)).toBe('not_found');
      expect(JSON.stringify(refusal)).not.toContain(org_id === tidewater.id ? 'Tidewater' : tidewater.id);
    }
    expect((await session.refused('customer.get', { org_id: tidewater.id })).reason).toBe('not_found');
    const level = { org_id: tidewater.id, level: 'full' as const, reason: 'A test' };
    expect((await session.refused('level.set', level)).reason).toBe('not_found');
  });

  test('changes nothing that is not about one organization, whatever is turned on', async () => {
    const { routes } = app.admin.api;
    const changes = routes.routes.map(({ entry }) => entry).filter(({ effect }) => effect !== 'READ');
    const loaded = await Promise.all(changes.map(async (entry) => routes.load(entry)));
    const ofNobody = loaded
      .filter(({ contract }) => 'input' in contract && !('org_id' in contract.input.shape))
      .map(({ entry }) => entry.name);
    expect(ofNobody).toEqual(expect.arrayContaining(['kill.outbound', 'staff.role_set', 'approval.approve']));
    for (const mayWrite of [false, true]) {
      const session = await inside(mayWrite);
      for (const name of [...ofNobody, 'customer.invite', 'customer.delete']) {
        const refusal = await session.refused(name as 'kill.outbound', {} as never);
        expect(refusal, name).toMatchObject({ reason: 'never' });
      }
    }
    const { switches } = await app.staff.owner.ok('kill.list', {});
    expect(switches.some(({ is_on }) => is_on)).toBe(false);
  });

  test('a change that may be for everyone has to name the organization, and then holds for it alone', async () => {
    const session = await inside(true);
    const everyone = { key: 'read_only' as const, is_on: true, reason: 'A test' };
    expect(await session.refused('switch.set', everyone)).toMatchObject({
      reason: 'invalid',
      field: 'org_id',
    });
    expect(
      await session.call(
        'abuse.sending_suspend',
        { org_id: codonic.id, reason: 'A test' },
        { confirm: false },
      ),
    ).toMatchObject({ status: 'needs_confirm' });
  });
});
