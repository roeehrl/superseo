/** The platform's records: what was changed, the agent logins of both servers, and their calls. */
import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { buildApiToken, buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { buildAuditEntry, buildMcpCall } from '@superseo/testing/builders/mcp_events_platform';
import { loginIdOf } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createSessions } from '../../../src/auth/sessions.ts';
import { conforms } from '../../conforms.ts';

const { dana, omar, lin, ravi } = people;
const reason = 'A test of the records';
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

/** The whole list by pages of `limit`, and that no page repeats a row. */
async function paged<Item extends { id: string }>(
  page: (cursor?: string) => Promise<{ items: Item[]; next_cursor: string | null }>,
): Promise<string[]> {
  const ids: string[] = [];
  let next: string | null | undefined;
  do {
    const answer = await page(next ?? undefined);
    ids.push(...answer.items.map(({ id }) => id));
    next = answer.next_cursor;
  } while (next !== null);
  expect(new Set(ids).size).toBe(ids.length);
  return ids;
}

describe('audit.list', () => {
  /** Rows of a day of their own, so that the other tests of the file do not move the counts. */
  const day = { from: '2027-01-04T00:00:00.000Z', to: '2027-01-05T00:00:00.000Z' };
  const at = (hour: number) => new Date(Date.parse(day.from) + hour * 3_600_000);
  const owner = { identity_id: staff.owner.identityId, person_name: staff.owner.name };
  let ids: Record<
    'signIn' | 'price' | 'byAgent' | 'limit' | 'job' | 'inView' | 'scan' | 'theirs' | 'approval',
    string
  >;
  beforeAll(async () => {
    const { build } = app;
    const row = async (hour: number, values: Partial<Parameters<typeof buildAuditEntry>[1]>) =>
      (await buildAuditEntry(build, { org_id: null, app: 'admin', at: at(hour), ...owner, ...values })).id;
    ids = {
      signIn: await row(1, { operation: 'sign_in', effect: null, record_kind: 'session' }),
      price: await row(2, { operation: 'price.set', reason: 'The page of the provider changed' }),
      byAgent: await row(3, {
        operation: 'evaluation.run',
        effect: 'DANGER',
        caller_kind: 'person_agent',
        channel: 'connector',
        client_name: 'A coding agent',
        login_id: loginIdOf(staff.owner.identityId, 'administer'),
      }),
      limit: await row(4, {
        operation: 'plan.limit_set',
        effect: 'DANGER',
        org_id: codonic.id,
        record_kind: 'plan_limit',
        record_name: 'Agent runs at once',
        details: { before: 2, after: 4 },
        reason: 'Three supervisors overlap',
      }),
      job: await row(5, {
        app: 'app',
        operation: 'mcp.login_end',
        caller_kind: 'job',
        channel: null,
        identity_id: null,
        person_name: '',
        job_kind: 'sweep.timers',
      }),
      inView: await row(6, {
        operation: 'campaign.update',
        caller_kind: 'support',
        org_id: tidewater.id,
        support_session_id: randomUUID(),
      }),
      scan: await row(7, {
        operation: 'abuse.mailbox_suspend',
        identity_id: null,
        caller_kind: 'job',
        job_kind: 'abuse.scan',
        person_name: '',
        channel: null,
      }),
      approval: await row(8, { operation: 'approval.approve', effect: 'DANGER' }),
      theirs: await row(9, {
        app: 'app',
        operation: 'approval.give',
        effect: 'DANGER',
        org_id: codonic.id,
        identity_id: dana.identityId,
        membership_id: dana.membershipId,
        person_name: dana.name,
      }),
    };
    // A person of the main app with no organization yet, who is nobody of the team.
    await row(10, {
      app: 'app',
      operation: 'sign_in',
      effect: null,
      identity_id: ravi.identityId,
      person_name: ravi.name,
    });
    // A member of the team who works in the main app as a member does.
    await row(11, {
      app: 'app',
      operation: 'mcp.login_end',
      org_id: codonic.id,
      membership_id: omar.membershipId,
    });
    // A decision by default, which the platform took for a customer.
    await row(12, {
      app: 'app',
      operation: 'decision.default',
      org_id: codonic.id,
      caller_kind: 'job',
      channel: null,
      identity_id: null,
      person_name: '',
      job_kind: 'sweep.timers',
    });
  });

  const idsOf = async (input: object, who: 'support' | 'scoped' = 'support') =>
    (await app.staff[who].ok('audit.list', { ...day, ...input })).items.map(({ id }) => id);

  test("holds the platform's own changes, the newest first, and none of the customers'", async () => {
    const { items, counts } = await app.staff.support.ok('audit.list', day);
    expect(items.map(({ id }) => id)).toEqual([
      ids.approval,
      ids.scan,
      ids.inView,
      ids.job,
      ids.limit,
      ids.byAgent,
      ids.price,
      ids.signIn,
    ]);
    expect(items.map(({ id }) => id)).not.toContain(ids.theirs);
    expect(counts).toEqual({ total: 8, writes: 4, dangers: 3, named: 2 });
  });

  test('says who, by what, about whom and why, and holds no body', async () => {
    const { items } = await app.staff.support.ok('audit.list', day);
    const row = (id: string) => items.find((item) => item.id === id);
    expect(row(ids.limit)).toEqual({
      id: ids.limit,
      at: at(4).toISOString(),
      operation: 'plan.limit_set',
      effect: 'DANGER',
      outcome: 'ok',
      caller: {
        kind: 'person',
        name: staff.owner.name,
        identity_id: staff.owner.identityId,
        client: null,
        login_id: null,
        job_kind: null,
        support_session_id: null,
      },
      channel: 'app',
      organization: codonic,
      record: { kind: 'plan_limit', id: null, name: 'Agent runs at once' },
      refusal: null,
      reason: 'Three supervisors overlap',
      details: { before: 2, after: 4 },
    });
    expect(row(ids.byAgent)).toMatchObject({
      caller: { kind: 'person_agent', name: staff.owner.name, client: 'A coding agent' },
      channel: 'connector',
      organization: null,
      record: null,
    });
    expect(row(ids.job)?.caller).toMatchObject({
      kind: 'job',
      name: 'The platform',
      job_kind: 'sweep.timers',
    });
  });

  test('is filtered by words, group, operation, effect, outcome, person and login', async () => {
    expect(await idsOf({ words: 'supervisors OVERLAP' })).toEqual([ids.limit]);
    expect(await idsOf({ words: 'coding agent' })).toEqual([ids.byAgent]);
    expect(await idsOf({ words: 'abuse.scan' })).toEqual([ids.scan]);
    expect(await idsOf({ words: '100%' })).toEqual([]);
    expect(await idsOf({ group: 'price' })).toEqual([ids.price]);
    expect(await idsOf({ operation: 'sign_in' })).toEqual([ids.signIn]);
    expect(await idsOf({ effect: 'DANGER' })).toEqual([ids.approval, ids.limit, ids.byAgent]);
    expect(await idsOf({ outcome: 'refused' })).toEqual([]);
    expect(await idsOf({ identity_id: staff.admin.identityId })).toEqual([]);
    expect(await idsOf({ login_id: loginIdOf(staff.owner.identityId, 'administer') })).toEqual([ids.byAgent]);
    const { counts } = await app.staff.support.ok('audit.list', { ...day, group: 'price' });
    expect(counts).toEqual({ total: 1, writes: 1, dangers: 0, named: 0 });
  });

  test('comes in pages, and counts with the first alone', async () => {
    const whole = await idsOf({});
    expect(await paged((cursor) => app.staff.support.ok('audit.list', { ...day, limit: 3, cursor }))).toEqual(
      whole,
    );
    const first = await app.staff.support.ok('audit.list', { ...day, limit: 3 });
    const second = await app.staff.support.ok('audit.list', {
      ...day,
      limit: 3,
      cursor: first.next_cursor ?? '',
    });
    expect(second.counts).toBeNull();
    expect(await app.staff.support.refused('audit.list', { from: day.to, to: day.from })).toMatchObject({
      reason: 'invalid',
      field: 'to',
    });
  });

  test('shows a scoped admin no organization outside the scope', async () => {
    expect(await idsOf({}, 'scoped')).not.toContain(ids.inView);
    expect(await idsOf({}, 'scoped')).toContain(ids.limit);
    expect(await app.staff.scoped.refused('audit.list', { org_id: tidewater.id })).toMatchObject({
      reason: 'not_found',
    });
  });

  test("names one organization, and that is a row in the customer's own access log", async () => {
    const before = await accessRows('audit.list');
    expect(await idsOf({ org_id: codonic.id })).toEqual([ids.limit]);
    expect(await accessRows('audit.list')).toBe(before + 1);
    await idsOf({});
    expect(await accessRows('audit.list'), 'a list that names nobody').toBe(before + 1);
  });

  test('has what the pipeline writes: a change, a refusal and the organization it was about', async () => {
    const input = { key: 'cloud_signed_in', is_on: true, reason } as const;
    await app.staff.admin.ok('switch.set', { ...input, org_id: codonic.id });
    await app.staff.support.refused('switch.set', { ...input, org_id: tidewater.id });
    await app.as.owner.ok('settings.update', { time_zone: 'UTC' });
    const { items } = await app.staff.support.ok('audit.list', { from: app.clock.now().toISOString() });
    expect(items.find(({ outcome }) => outcome === 'ok')).toMatchObject({
      operation: 'switch.set',
      organization: codonic,
      reason,
      caller: { name: staff.admin.name },
    });
    expect(items.find(({ outcome }) => outcome === 'refused')).toMatchObject({
      operation: 'switch.set',
      organization: tidewater,
      refusal: { reason: 'role', needs: 'admin' },
    });
    expect(items.map(({ operation }) => operation)).not.toContain('settings.update');
  });

  test('finds what was refused about an organization by that organization, and counts it', async () => {
    const { build } = app;
    const from = '2027-01-02T00:00:00.000Z';
    const undone = async (
      outcome: 'refused' | 'failed' | 'needs_confirm',
      hour: number,
      about_org_id: string,
    ) =>
      (
        await buildAuditEntry(build, {
          ...owner,
          org_id: null,
          app: 'admin',
          about_org_id,
          operation: 'switch.set',
          effect: 'DANGER',
          outcome,
          refusal_reason: outcome === 'refused' ? 'role' : null,
          at: new Date(Date.parse(from) + hour * 3_600_000),
        })
      ).id;
    const refused = await undone('refused', 1, tidewater.id);
    const failed = await undone('failed', 2, tidewater.id);
    const asked = await undone('needs_confirm', 3, tidewater.id);
    await undone('refused', 4, codonic.id);
    const found = await app.staff.support.ok('audit.list', {
      from,
      to: '2027-01-03T00:00:00.000Z',
      org_id: tidewater.id,
    });
    expect(found.items.map(({ id }) => id)).toEqual([asked, failed, refused]);
    expect(found.items.every(({ organization }) => organization?.id === tidewater.id)).toBe(true);
    expect(found.counts).toEqual({ total: 3, writes: 0, dangers: 3, named: 3 });
  });

  test('has the sign-ins of the team to the admin app, and not those to the main app', async () => {
    const { database, clock, main } = app;
    clock.advance(60_000);
    const signIn = async (server: 'main' | 'admin') => {
      const sessions = createSessions({
        server,
        database: server === 'main' ? database.api : database.admin,
        clock,
        ids: main.api.ids,
      });
      const { email } = staff.support;
      const proof = { method: 'email_link', email, name: '', google: null } as const;
      return (await sessions.open({ proof, kind: 'browser', deviceName: 'Safari on a Mac' })).id;
    };
    const [toMain, toAdmin] = [await signIn('main'), await signIn('admin')];
    const written = (await app.audit('sign_in')).filter(
      (row) => row.identity_id === staff.support.identityId,
    );
    expect(written.map((row) => [row.record_id, row.org_id, row.app])).toEqual([
      [toMain, null, 'app'],
      [toAdmin, null, 'admin'],
    ]);
    const { items, counts } = await app.staff.support.ok('audit.list', {
      from: clock.now().toISOString(),
      operation: 'sign_in',
    });
    expect(items.map(({ record }) => record?.id)).toEqual([toAdmin]);
    expect(counts?.total).toBe(1);
  });

  test('gives the address of the screen with the filter in it', async () => {
    const { show } = await app.staff.support.call('audit.list', {
      effect: 'DANGER',
      group: 'switch',
      words: 'cloud',
      org_id: codonic.id,
      identity_id: staff.admin.identityId,
    });
    expect(show?.result).toEqual({
      screen: 'AdminRecords',
      params: {
        part: 'audit',
        effect: 'DANGER',
        group: 'switch',
        q: 'cloud',
        org: codonic.id,
        by: staff.admin.identityId,
      },
    });
    expect(new URL(show?.link ?? '').searchParams.get('effect')).toBe('DANGER');
  });

  const accessRows = async (operation: string) =>
    (
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .selectFrom('access_log')
          .select('id')
          .where('org_id', '=', codonic.id)
          .where('operation', '=', operation)
          .execute(),
      )
    ).length;
});

describe('audit.login_list', () => {
  test('lists the logins of both servers with their life and their calls', async () => {
    const { build } = app;
    const client = await buildMcpClient(build, { name: 'Registered itself', is_verified: false });
    const login = await buildLogin(build, {
      client_id: client.id,
      identity_id: lin.identityId,
      org_id: codonic.id,
      level: 'operate',
      approved_at: build.at(-3_600_000),
      renewed_at: build.at(-60_000),
      state: 'ended',
      ended_at: build.at(-1000),
      ended_by: omar.identityId,
      ended_reason: 'by_admin',
    });
    const call = { org_id: codonic.id, login_id: login.id };
    await buildMcpCall(build, { ...call, at: build.at(-30_000) });
    await buildMcpCall(build, {
      ...call,
      at: build.at(-20_000),
      operation: 'member.invite',
      tool: 'write',
      outcome: 'refused',
      refusal_reason: 'never',
    });
    const { items } = await app.staff.support.ok('audit.login_list', { identity_id: lin.identityId });
    expect(items).toEqual([
      {
        id: login.id,
        client: { id: client.id, name: 'Registered itself', is_verified: false },
        person: { identity_id: lin.identityId, name: lin.name, role: 'member' },
        level: 'operate',
        state: 'ended',
        approved_at: build.at(-3_600_000).toISOString(),
        renewed_at: build.at(-60_000).toISOString(),
        expires_at: login.expires_at.toISOString(),
        renews: true,
        ended: { at: build.at(-1000).toISOString(), why: 'by_admin', by: omar.name },
        calls: { total: 2, refused: 1 },
        last_call: {
          at: build.at(-20_000).toISOString(),
          tool: 'write',
          operation: 'member.invite',
          outcome: 'refused',
        },
        server: 'main',
        organization: codonic,
      },
    ]);
    const ofAdmin = await app.staff.support.ok('audit.login_list', { server: 'admin' });
    expect(ofAdmin.items).toHaveLength(2);
    expect(ofAdmin.items[0]).toMatchObject({
      server: 'admin',
      organization: null,
      person: { name: staff.owner.name, role: 'owner' },
      renews: false,
      ended: null,
      last_call: null,
      calls: { total: 0, refused: 0 },
    });
  });

  test('says who is not there any more, and which login ran out before the sweep', async () => {
    const { build } = app;
    const { id: client_id } = await buildMcpClient(build, { server: 'admin' });
    const late = await buildLogin(build, {
      client_id,
      server: 'admin',
      level: 'administer',
      org_id: null,
      identity_id: staff.admin.identityId,
      approved_at: build.at(-9 * 3_600_000),
      expires_at: build.at(-1),
    });
    const stateOf = async (state: 'active' | 'expired' | 'ended') =>
      (await app.staff.owner.ok('audit.login_list', { state, limit: 100 })).items.map(({ id }) => id);
    expect(await stateOf('expired')).toEqual([late.id]);
    expect(await stateOf('active')).not.toContain(late.id);
    expect(await stateOf('ended')).not.toContain(late.id);
  });

  test('leaves out what was asked for and never approved', async () => {
    const { build } = app;
    const { id: client_id } = await buildMcpClient(build);
    const asked = { client_id, org_id: null, identity_id: null, level: null, approved_at: null };
    const pending = await buildLogin(build, { ...asked, state: 'pending' });
    const refused = await buildLogin(build, { ...asked, state: 'refused' });
    const { items } = await app.staff.owner.ok('audit.login_list', { limit: 100 });
    const ids = items.map(({ id }) => id);
    expect(ids).not.toContain(pending.id);
    expect(ids).not.toContain(refused.id);
    expect(await paged((cursor) => app.staff.owner.ok('audit.login_list', { limit: 2, cursor }))).toEqual(
      ids,
    );
  });

  test('is cut to one organization, and to the scope of a scoped admin', async () => {
    const named = await app.staff.admin.ok('audit.login_list', { org_id: tidewater.id });
    expect(named.items).toMatchObject([{ person: { name: ravi.name }, organization: tidewater }]);
    const { items } = await app.staff.scoped.ok('audit.login_list', { limit: 100 });
    const organizations = new Set(items.map(({ organization }) => organization?.name ?? null));
    expect(organizations).toEqual(new Set(['Codonic', null]));
    expect((await app.staff.scoped.refused('audit.login_list', { org_id: tidewater.id })).reason).toBe(
      'not_found',
    );
  });
});

describe('audit.call_list', () => {
  const day = { from: '2027-01-05T00:00:00.000Z', to: '2027-01-06T00:00:00.000Z' };
  const at = (minute: number) => new Date(Date.parse(day.from) + minute * 60_000);
  let ids: Record<'read' | 'refused' | 'waits' | 'admin' | 'script' | 'other', string>;
  let tokenId: string;
  beforeAll(async () => {
    const { build } = app;
    const token = await buildApiToken(build, 'script.calls', {
      kind: 'script',
      label: 'Nightly',
      identity_id: omar.identityId,
      org_id: codonic.id,
    });
    tokenId = token.id;
    const byDana = {
      org_id: codonic.id,
      identity_id: dana.identityId,
      login_id: loginIdOf(dana.identityId, 'operate'),
    };
    ids = {
      read: (await buildMcpCall(build, { ...byDana, at: at(1), duration_ms: 84 })).id,
      refused: (
        await buildMcpCall(build, {
          ...byDana,
          at: at(2),
          operation: 'org.delete',
          effect: 'DANGER',
          tool: 'act',
          outcome: 'refused',
          refusal_reason: 'level',
          needed: 'administer',
        })
      ).id,
      waits: (await buildMcpCall(build, { ...byDana, at: at(3), outcome: 'pending_approval' })).id,
      admin: (
        await buildMcpCall(build, {
          org_id: null,
          server: 'admin',
          identity_id: staff.owner.identityId,
          login_id: loginIdOf(staff.owner.identityId, 'read_only'),
          at: at(4),
          operation: 'job.list',
        })
      ).id,
      script: (
        await buildMcpCall(build, {
          org_id: codonic.id,
          identity_id: omar.identityId,
          token_id: token.id,
          at: at(5),
          operation: null,
          effect: null,
          tool: 'overview',
        })
      ).id,
      other: (await buildMcpCall(build, { org_id: tidewater.id, identity_id: null, at: at(6), level: null }))
        .id,
    };
  });
  const idsOf = async (input: object, who: 'support' | 'scoped' = 'support') =>
    (await app.staff[who].ok('audit.call_list', { ...day, ...input })).items.map(({ id }) => id);

  test('lists the calls of both servers, the newest first, with their counts', async () => {
    const { items, counts } = await app.staff.support.ok('audit.call_list', day);
    expect(items.map(({ id }) => id)).toEqual([
      ids.other,
      ids.script,
      ids.admin,
      ids.waits,
      ids.refused,
      ids.read,
    ]);
    expect(counts).toEqual({ total: 6, refused: 1, waiting: 1 });
    expect(items[4]).toEqual({
      id: ids.refused,
      at: at(2).toISOString(),
      login_id: loginIdOf(dana.identityId, 'operate'),
      token_id: null,
      client: 'A coding agent',
      person: { identity_id: dana.identityId, name: dana.name },
      level: 'operate',
      tool: 'act',
      operation: 'org.delete',
      effect: 'DANGER',
      outcome: 'refused',
      refusal: { reason: 'level', needs: 'administer' },
      duration_ms: 12,
      server: 'main',
      organization: codonic,
    });
    expect(items[2]).toMatchObject({
      server: 'admin',
      organization: null,
      person: { name: staff.owner.name },
    });
    expect(items[1]).toMatchObject({ login_id: null, token_id: tokenId, operation: null, effect: null });
    expect(items[0]).toMatchObject({ person: null, level: null, organization: tidewater });
  });

  test('is filtered by server, outcome, operation, person, login and organization', async () => {
    expect(await idsOf({ server: 'admin' })).toEqual([ids.admin]);
    expect(await idsOf({ outcome: 'pending_approval' })).toEqual([ids.waits]);
    expect(await idsOf({ operation: 'org.delete' })).toEqual([ids.refused]);
    expect(await idsOf({ identity_id: omar.identityId })).toEqual([ids.script]);
    expect(await idsOf({ login_id: loginIdOf(dana.identityId, 'operate') })).toEqual([
      ids.waits,
      ids.refused,
      ids.read,
    ]);
    expect(await idsOf({ org_id: tidewater.id })).toEqual([ids.other]);
    expect(await idsOf({ from: at(5).toISOString() })).toEqual([ids.other, ids.script]);
    expect(await idsOf({}, 'scoped')).not.toContain(ids.other);
    expect(await idsOf({}, 'scoped')).toContain(ids.admin);
  });

  test('comes in pages, and has the calls that the connector made', async () => {
    expect(
      await paged((cursor) => app.staff.support.ok('audit.call_list', { ...day, limit: 4, cursor })),
    ).toEqual(await idsOf({}));
    await app.agent.read_only.refused('settings.update', { time_zone: 'UTC' });
    const { items } = await app.staff.support.ok('audit.call_list', {
      from: app.clock.now().toISOString(),
      operation: 'settings.update',
    });
    expect(items[0]).toMatchObject({
      client: "Dana's coding agent",
      person: { name: dana.name },
      level: 'read_only',
      outcome: 'refused',
      refusal: { reason: 'level', needs: 'administer' },
    });
  });
});

conforms('admin', 'audit', () => app, {
  'audit.list': () => ({}),
  'audit.login_list': () => ({}),
  'audit.call_list': () => ({}),
  'audit.security_list': () => ({}),
  'audit.export': () => ({ from: '2027-01-04', to: '2027-01-12' }),
});
