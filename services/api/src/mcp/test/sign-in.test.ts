/** The first call of an agent that has no login: refused, led to the sign-in, approved by a person, answered. */
import { people, staff } from '@superseo/api/testing';
import type { Server } from '@superseo/api-contract/ops';
import { prefixes } from '@superseo/mcp';
import { sessionOf } from '@superseo/testing/world';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createOauthPlugin } from '../../oauth/plugin.ts';
import { sessionCookie } from '../../server/security.ts';
import { createMcpTest, type McpTest, waitsFor } from './app.ts';

let mcp: McpTest;
beforeAll(async () => {
  mcp = await createMcpTest({
    plugins: [createOauthPlugin({ readDocument: () => Promise.reject(new Error('Not read here')) })],
  });
});
afterAll(() => mcp.close());

/** A person's browser on the approval page: it reads the form, chooses a level and says yes or no. */
function personAt(server: Server, identityId: string, answer: Record<string, string>) {
  const { http, api } = mcp.app[server];
  const cookie = `${sessionCookie(server)}=${sessionOf(identityId)}`;
  const { apiOrigin } = api.config;
  return async (address: string): Promise<string> => {
    let page = await http.inject({ url: address.slice(apiOrigin.length), headers: { cookie } });
    // The page keeps the request under an id of its own, and leads there.
    while (page.headers.location !== undefined) {
      const { pathname, search } = new URL(String(page.headers.location), apiOrigin);
      page = await http.inject({ url: `${pathname}${search}`, headers: { cookie } });
    }
    const hidden = [...page.body.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)];
    const sent = await http.inject({
      method: 'POST',
      url: '/oauth/authorize',
      headers: {
        cookie,
        origin: apiOrigin,
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: new URLSearchParams({
        ...Object.fromEntries(hidden.map(([, name = '', value = '']) => [name, value])),
        ...answer,
      }).toString(),
    });
    return String(sent.headers.location);
  };
}

for (const [server, identityId, level] of [
  ['main', people.dana.identityId, 'operate'],
  ['admin', staff.owner.identityId, 'read_only'],
] as const) {
  const waiting = waitsFor(server, 'mcp.login_approve', 'mcp.login_refuse');

  test.skipIf(waiting.length > 0)(`an agent signs in and works: ${server}`, async () => {
    const agent = mcp.scripted(server, {
      openBrowser: personAt(server, identityId, { decision: 'approve', level }),
    });
    const names = (await agent.listTools()).map(({ name }) => name);
    expect(names.includes(`${prefixes[server]}write`)).toBe(level === 'operate');
    const answer = await agent.callTool(`${prefixes[server]}watch`, { seconds: 0 });
    expect(answer.structuredContent).toMatchObject({ status: 'ok' });
    expect(agent.opened).toHaveLength(1);
  });

  test.skipIf(waiting.length > 0)(`a person who says no gives nothing: ${server}`, async () => {
    const agent = mcp.scripted(server, { openBrowser: personAt(server, identityId, { decision: 'deny' }) });
    await expect(agent.listTools()).rejects.toMatchObject({ code: 'access_denied' });
  });
}
