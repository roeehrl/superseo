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
    'mcp.login_approve': async (given) => ({ login_id: (await asked(given)).id, level: 'read_only' }),
    'mcp.login_refuse': async (given) => ({ login_id: (await asked(given)).id }),
    'mcp.login_end': async (given) => ({ login_id: (await loginOf(given, sam.identityId)).id }),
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
