/** The agent logins of the admin server: Read only or Administer, for 8 hours. */
import { createTestApp, staff, type TestApp } from '@superseo/api/testing';
import { buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { afterAll, beforeAll, expect, test } from 'vitest';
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
