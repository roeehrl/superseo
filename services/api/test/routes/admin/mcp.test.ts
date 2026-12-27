/** The agent logins of the admin server: Read only or Administer, for 8 hours. */
import { codonic, createTestApp, staff, type TestApp } from '@superseo/api/testing';
import { buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { buildMcpCall } from '@superseo/testing/builders/mcp_events_platform';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const login = async ({ build }: TestApp, more: { identity_id: string | null } & Record<string, unknown>) =>
  buildLogin(build, {
    client_id: (await buildMcpClient(build, { server: 'admin' })).id,
    server: 'admin',
    level: 'read_only',
    org_id: null,
    ...more,
  });
const asked = (given: TestApp) =>
  login(given, {
    identity_id: null,
    state: 'pending',
    level: null,
    approved_at: null,
    expires_at: given.build.at(600_000),
  });

conforms('admin', 'mcp', () => app, {
  'mcp.whoami': () => ({}),
  'mcp.operation_list': () => ({ limit: 5 }),
  'mcp.operation_get': () => ({ name: 'mcp.login_end' }),
  'mcp.login_list': () => ({}),
  'mcp.login_approve': async (given) => ({ login_id: (await asked(given)).id, level: 'read_only' }),
  'mcp.login_refuse': async (given) => ({ login_id: (await asked(given)).id }),
  'mcp.login_end': async (given) => ({
    login_id: (await login(given, { identity_id: staff.support.identityId })).id,
  }),
});

test('a login of the admin server has no Operate', async () => {
  const { id } = await asked(app);
  const refusal = await app.staff.admin.refused('mcp.login_approve', { login_id: id, level: 'operate' });
  expect(refusal).toMatchObject({ reason: 'invalid', field: 'level' });
});

describe('mcp.login_list', () => {
  test("holds the caller's own on this server alone, whatever their role", async () => {
    const { build } = app;
    const identity_id = staff.scoped.identityId;
    const active = await login(app, { identity_id, approved_at: build.at(-3_600_000) });
    const late = await login(app, {
      identity_id,
      level: 'administer',
      approved_at: build.at(-9 * 3_600_000),
      expires_at: build.at(-1),
    });
    const ofMain = await buildLogin(build, {
      client_id: (await buildMcpClient(build)).id,
      identity_id: staff.owner.identityId,
      org_id: codonic.id,
    }).catch(() => null);
    expect(ofMain, 'the team is no member of Codonic').toBeNull();
    await buildMcpCall(build, { org_id: null, server: 'admin', login_id: active.id, operation: 'job.list' });

    const { items } = await app.staff.scoped.ok('mcp.login_list', {});
    expect(items.map(({ id, state }) => [id, state])).toEqual([
      [active.id, 'active'],
      [late.id, 'expired'],
    ]);
    expect(items[0]).toMatchObject({
      person: { identity_id, name: staff.scoped.name, role: 'scoped' },
      level: 'read_only',
      renews: false,
      calls: { total: 1, refused: 0 },
      last_call: { operation: 'job.list', outcome: 'ok' },
    });
    expect((await app.staff.scoped.ok('mcp.login_list', { state: 'expired' })).items).toHaveLength(1);
    const first = await app.staff.scoped.ok('mcp.login_list', { limit: 1 });
    const second = await app.staff.scoped.ok('mcp.login_list', { limit: 1, cursor: first.next_cursor ?? '' });
    expect([...first.items, ...second.items]).toEqual(items);
    expect(second.next_cursor).toBeNull();

    const owners = (await app.staffAgent.read_only.ok('mcp.login_list', {})).items;
    expect(owners.length).toBeGreaterThan(0);
    expect(new Set(owners.map(({ person }) => person.identity_id))).toEqual(
      new Set([staff.owner.identityId]),
    );
  });

  test('is empty for a job, which holds none', async () => {
    const job = {
      kind: 'job',
      server: 'admin',
      channel: null,
      orgId: null,
      jobKind: 'sweep.timers',
    } as const;
    expect(await app.adminCaller(job).ok('mcp.login_list', {})).toEqual({ items: [], next_cursor: null });
  });
});

test('a scoped admin and support answer and end their own logins, which name no organization', async () => {
  const asks = await asked(app);
  await app.staff.scoped.ok('mcp.login_approve', { login_id: asks.id, level: 'administer' });
  await app.staff.scoped.ok('mcp.login_end', { login_id: asks.id });
  expect((await app.find('mcp_logins', asks.id))?.state).toBe('ended');
  const other = await login(app, { identity_id: staff.owner.identityId });
  expect((await app.staff.support.refused('mcp.login_end', { login_id: other.id })).reason).toBe('not_found');
});

test('nobody of the team answers a request of the main server, or one that ran out', async () => {
  const ofMain = await buildLogin(app.build, {
    client_id: (await buildMcpClient(app.build)).id,
    identity_id: null,
    org_id: null,
    state: 'pending',
    level: null,
    approved_at: null,
    expires_at: app.build.at(600_000),
  });
  const late = await login(app, {
    identity_id: null,
    state: 'pending',
    level: null,
    approved_at: null,
    expires_at: app.build.at(-1),
  });
  for (const login_id of [ofMain.id, late.id]) {
    expect((await app.staff.support.refused('mcp.login_refuse', { login_id })).reason).toBe('expired');
    expect(
      (await app.staff.support.refused('mcp.login_approve', { login_id, level: 'read_only' })).reason,
    ).toBe('expired');
    expect(await app.find('mcp_logins', login_id)).toMatchObject({ state: 'pending', identity_id: null });
  }
});

test('the audit row of an end names the client, and whose login it was', async () => {
  const client = await buildMcpClient(app.build, { server: 'admin', name: 'The agent on the desk' });
  const { id } = await buildLogin(app.build, {
    client_id: client.id,
    server: 'admin',
    level: 'read_only',
    org_id: null,
    identity_id: staff.support.identityId,
  });
  await app.staff.owner.ok('mcp.login_end', { login_id: id });
  expect((await app.audit('mcp.login_end')).find((row) => row.record_id === id)).toMatchObject({
    app: 'admin',
    record_name: 'The agent on the desk',
    details: { of_identity_id: staff.support.identityId },
  });
});

test('mcp.operation_get returns release_now null when input is given on admin', async () => {
  const answer = await app.staff.owner.ok('mcp.operation_get', { name: 'mcp.login_end', input: {} });
  expect(answer.release_now).toBeNull();
});
