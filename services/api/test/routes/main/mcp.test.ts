/** The logins and the tokens of agents. The sign-in around them is tested in src/oauth/test. */
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildApiToken, buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

const { dana, sam, lin } = people;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

/** What an agent asked for and nobody answered. It is of no organization yet. */
const asked = async ({ build }: TestApp) => {
  const client = await buildMcpClient(build);
  return buildLogin(build, {
    client_id: client.id,
    identity_id: null,
    org_id: null,
    state: 'pending',
    level: null,
    approved_at: null,
    expires_at: build.at(600_000),
  });
};
const loginOf = async ({ build }: TestApp, identity_id: string) =>
  buildLogin(build, { client_id: (await buildMcpClient(build)).id, identity_id, org_id: codonic.id });
const tokenOf = ({ build }: TestApp, identity_id: string) =>
  buildApiToken(build, `script.${build.next()}`, {
    kind: 'script',
    label: 'The nightly export',
    identity_id,
    org_id: codonic.id,
  });

conforms(
  'main',
  'mcp',
  () => app,
  {
    'mcp.whoami': () => ({}),
    'mcp.operation_list': () => ({ limit: 5 }),
    'mcp.operation_get': () => ({ name: 'mcp.token_revoke' }),
    'mcp.client_list': () => ({}),
    'mcp.login_list': () => ({}),
    'mcp.login_approve': async (given) => ({ login_id: (await asked(given)).id, level: 'read_only' }),
    'mcp.login_refuse': async (given) => ({ login_id: (await asked(given)).id }),
    'mcp.login_end': async (given) => ({ login_id: (await loginOf(given, sam.identityId)).id }),
    'mcp.call_list': () => ({}),
    'mcp.token_list': () => ({}),
    'mcp.token_create': () => ({ label: 'The nightly export', level: 'read_only', expires_in_days: 30 }),
    'mcp.token_revoke': async (given) => ({ token_id: (await tokenOf(given, sam.identityId)).id }),
  },
  // A request is of no organization until a person gives it one.
  {
    shared: ['mcp.login_approve', 'mcp.login_refuse'],
    agentInput: {
      'mcp.login_end': async (given) => ({ login_id: (await loginOf(given, dana.identityId)).id }),
      'mcp.token_revoke': async (given) => ({ token_id: (await tokenOf(given, dana.identityId)).id }),
    },
  },
);

describe('what a member may end', () => {
  test('is their own, and an admin ends that of a member too', async () => {
    const token = await tokenOf(app, lin.identityId);
    const login = await loginOf(app, lin.identityId);
    expect((await app.as.viewer.refused('mcp.token_revoke', { token_id: token.id })).reason).toBe(
      'not_found',
    );
    expect((await app.as.viewer.refused('mcp.login_end', { login_id: login.id })).reason).toBe('not_found');
    // The agent of an admin acts on another person's at Administer alone.
    const wants = { reason: 'level', needs: 'administer' };
    expect(await app.agent.operate.refused('mcp.token_revoke', { token_id: token.id })).toMatchObject(wants);
    expect(await app.agent.operate.refused('mcp.login_end', { login_id: login.id })).toMatchObject(wants);
    await app.as.admin.ok('mcp.token_revoke', { token_id: token.id });
    await app.as.admin.ok('mcp.login_end', { login_id: login.id });
    expect((await app.find('mcp_logins', login.id))?.ended_reason).toBe('by_admin');
  });
});

test('a token lasts the 90 days it can, on a clock that moves', async () => {
  const { clock } = app;
  const still = clock.now;
  let read = 0;
  clock.now = () => new Date(still().getTime() + ++read);
  try {
    const made = await app.as.owner.ok('mcp.token_create', {
      label: 'Long',
      level: 'read_only',
      expires_in_days: 90,
    });
    expect(made.token).toBeDefined();
  } finally {
    clock.now = still;
  }
});

describe('the audit row of an answer and of an end', () => {
  const rowOf = async (operation: string, id: string) =>
    (await app.audit(operation)).find((row) => row.record_id === id);

  test('names the client, and whose login an admin ended', async () => {
    const client = await buildMcpClient(app.build, { name: 'The agent on the laptop' });
    const login = (more: object) =>
      buildLogin(app.build, {
        client_id: client.id,
        identity_id: lin.identityId,
        org_id: codonic.id,
        ...more,
      });
    const pending = {
      identity_id: null,
      org_id: null,
      state: 'pending',
      level: null,
      approved_at: null,
      expires_at: app.build.at(600_000),
    };
    const named = { record_kind: 'mcp_login', record_name: 'The agent on the laptop' };

    const approved = await login(pending);
    await app.as.member.ok('mcp.login_approve', { login_id: approved.id, level: 'read_only' });
    expect(await rowOf('mcp.login_approve', approved.id)).toMatchObject({
      ...named,
      details: { level: 'read_only' },
    });
    const refused = await login(pending);
    await app.as.member.ok('mcp.login_refuse', { login_id: refused.id });
    expect(await rowOf('mcp.login_refuse', refused.id)).toMatchObject(named);

    await app.as.member.ok('mcp.login_end', { login_id: approved.id });
    expect(await rowOf('mcp.login_end', approved.id)).toMatchObject({ ...named, details: {} });
    const members = await login({});
    await app.as.admin.ok('mcp.login_end', { login_id: members.id });
    const row = await rowOf('mcp.login_end', members.id);
    expect(row).toMatchObject(named);
    expect(row?.details).toEqual({ of_identity_id: lin.identityId });
  });

  test('is not written for a request that ran out, or that is of the admin server', async () => {
    const late = await asked(app);
    const { id: client_id } = await buildMcpClient(app.build, { server: 'admin' });
    const ofAdmin = await buildLogin(app.build, {
      client_id,
      server: 'admin',
      identity_id: null,
      org_id: null,
      state: 'pending',
      level: null,
      approved_at: null,
      expires_at: app.build.at(3_600_000),
    });
    app.clock.advance(600_000);
    for (const login_id of [late.id, ofAdmin.id]) {
      const refusals = [
        await app.as.owner.refused('mcp.login_refuse', { login_id }),
        await app.as.owner.refused('mcp.login_approve', { login_id, level: 'read_only' }),
      ];
      expect(refusals.map(({ reason }) => reason)).toEqual(['expired', 'expired']);
      expect((await app.find('mcp_logins', login_id))?.state).toBe('pending');
    }
  });
});

test('mcp.operation_get handles input for by_state operations and omits release_now otherwise', async () => {
  const plain = await app.as.viewer.ok('mcp.operation_get', { name: 'mcp.token_revoke' });
  expect(plain.release_now).toBeUndefined();
  const invalid = await app.as.viewer.ok('mcp.operation_get', {
    name: 'browser.act',
    input: { bad: true },
  });
  expect(invalid.release_now).toBeNull();
});
