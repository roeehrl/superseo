/** The file tool of the admin server beside the download route: the same file, the same refusals. */
import { staff } from '@superseo/api/testing';
import { buildApiToken, buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { tokenOf } from '@superseo/testing/world';
import { afterAll, beforeAll, expect, test } from 'vitest';
import downloads from '../../files/plugin.ts';
import { createMcpTest, type McpTest } from './app.ts';

let mcp: McpTest;
beforeAll(async () => {
  mcp = await createMcpTest({ plugins: [downloads] });
});
afterAll(() => mcp.close());

test('superseoadmin_file and the download route follow one rule', async () => {
  const owner = mcp.agent('administer', staff.owner.identityId, 'admin');
  const row = (name: string, more: object = {}) =>
    mcp.app.build.row('files', {
      org_id: null,
      kind: 'export',
      state: 'ready',
      name,
      r2_key: `platform/exports/${name}`,
      content_type: 'text/csv',
      size_bytes: 3,
      ready_at: mcp.app.clock.now(),
      ...more,
    });
  const ready = await row('one.csv');
  await mcp.app.fakes.files.files.put({
    key: 'platform/exports/one.csv',
    body: Buffer.from('a,b'),
    content_type: 'text/csv',
  });
  const past = await row('past.csv', { expires_at: new Date(mcp.app.clock.now().getTime() - 1000) });
  const { apiOrigin } = mcp.app.admin.api.config;
  const load = (id: string, token?: string) =>
    mcp.app.admin.http.inject({
      method: 'GET',
      url: `/v1/files/${id}`,
      headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    });

  const ownerToken = tokenOf(staff.owner.identityId, 'administer');
  const supportToken = tokenOf(staff.support.identityId, 'read_only');
  const { answer } = await owner.use('file', { file_id: ready.id });
  expect(answer.data.link).toBe(`${apiOrigin}/v1/files/${ready.id}`);
  const loaded = await load(ready.id, ownerToken);
  expect([loaded.statusCode, loaded.body]).toEqual([200, 'a,b']);
  // The link gives nothing to whoever it is passed on to.
  expect((await load(ready.id)).statusCode).not.toBe(200);

  // The world gives a login to the platform's owner alone.
  const held = { server: 'admin', org_id: null, identity_id: staff.support.identityId, level: 'read_only' };
  const { id: client_id } = await buildMcpClient(mcp.app.build, { server: 'admin' });
  const login = await buildLogin(mcp.app.build, { ...held, client_id });
  await buildApiToken(mcp.app.build, supportToken, { ...held, login_id: login.id });
  const support = mcp.agent('read_only', staff.support.identityId, 'admin');
  for (const [agent, token, id, reason] of [
    [owner, ownerToken, past.id, 'expired'],
    [support, supportToken, ready.id, 'role'],
  ] as const) {
    const told = await agent.use('file', { file_id: id });
    expect(told.answer.refusal).toEqual((await load(id, token)).json().refusal);
    expect(told.answer.refusal.reason).toBe(reason);
  }
});
