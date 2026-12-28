/** The endpoint itself: who gets in, what the protocol is told, and that no request leans on another. */
import type { AddressInfo } from 'node:net';
import { codonic, people, staff } from '@superseo/api/testing';
import { buildFact } from '@superseo/testing/builders/product';
import { tokenOf } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createOauthPlugin } from '../../oauth/plugin.ts';
import { createServer } from '../../server/create.ts';
import plugin from '../plugin.ts';
import { createMcpTest, fetchOf, type McpTest } from './app.ts';

let mcp: McpTest;
beforeAll(async () => {
  mcp = await createMcpTest({
    plugins: [createOauthPlugin({ readDocument: () => Promise.reject(new Error('Not read here')) })],
  });
});
afterAll(() => mcp.close());

const listing = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
const send = (
  headers: Record<string, string> = {},
  { server = 'main' as 'main' | 'admin', method = 'POST' as 'GET' | 'POST' | 'DELETE' } = {},
) =>
  mcp.app[server].http.inject({
    method,
    url: '/mcp',
    headers: { accept: 'application/json, text/event-stream', ...headers },
    ...(method === 'POST' ? { payload: listing } : {}),
  });
const dana = { authorization: `Bearer ${tokenOf(people.dana.identityId, 'operate')}` };

describe('who gets in', () => {
  test.each(['main', 'admin'] as const)('no token leads to the sign-in: %s', async (server) => {
    const { apiOrigin } = mcp.app[server].api.config;
    const refused = await send({}, { server });
    expect(refused.statusCode).toBe(401);
    const header = String(refused.headers['www-authenticate']);
    const address = /resource_metadata="([^"]+)"/.exec(header)?.[1] ?? '';
    const about = await fetchOf(mcp.app[server].http)(address);
    expect(await about.json()).toMatchObject({
      resource: `${apiOrigin}/mcp`,
      authorization_servers: [apiOrigin],
    });
  });

  test('a token of the other server, or one that is unknown, is no token here', async () => {
    for (const value of [tokenOf(staff.owner.identityId, 'administer'), 'nothing']) {
      const refused = await send({ authorization: `Bearer ${value}` });
      expect(refused.statusCode).toBe(401);
      expect(refused.headers['www-authenticate']).toContain('error="invalid_token"');
      expect(refused.body).not.toContain(value);
    }
  });

  test("a page of another site is refused, and the app's own is not", async () => {
    expect((await send({ ...dana, origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await send({ ...dana, origin: 'null' })).statusCode).toBe(403);
    expect((await send({ ...dana, origin: 'https://admin.superseo.example' })).statusCode).toBe(403);
    expect((await send({ ...dana, origin: 'https://app.superseo.example' })).statusCode).toBe(200);
  });

  test('there is no session to open or to end', async () => {
    const answer = await send(dana);
    expect(answer.statusCode).toBe(200);
    expect(answer.headers['mcp-session-id']).toBeUndefined();
    expect(answer.headers['cache-control']).toContain('no-store');
    for (const method of ['GET', 'DELETE'] as const) {
      expect((await send(dana, { method })).statusCode).toBe(405);
    }
  });

  test('a body that is no JSON is an error of the protocol', async () => {
    const answer = await mcp.app.main.http.inject({
      method: 'POST',
      url: '/mcp',
      headers: { ...dana, 'content-type': 'application/json' },
      payload: '{',
    });
    expect(answer.statusCode).toBe(400);
    expect(answer.json()).toMatchObject({ jsonrpc: '2.0', error: { code: -32700 } });
  });
});

describe('the address for a public directory', () => {
  const path = '/mcp/directory';

  test('is served on the main server alone, with a set that reaches no browser', async () => {
    const client = await mcp.official({ level: 'administer', path });
    const whole = await mcp.official({ level: 'administer' });
    const { tools } = await client.listTools();
    const names = tools.map(({ name }) => name);
    const left = (await whole.listTools()).tools
      .map(({ name }) => name)
      .filter((name) => !names.includes(name));
    expect(left).toEqual(['superseo_act']);
    expect(client.getInstructions()).not.toContain('superseo_act');
    const release = tools.find(({ name }) => name === 'superseo_release_request');
    expect(JSON.stringify(release)).not.toContain('"browser"');
    const read = await client.callTool({ name: 'superseo_read', arguments: { operation: 'fact.list' } });
    expect(read.isError).not.toBe(true);
    await client.close();
    await whole.close();
    const admin = await mcp.app.admin.http.inject({ method: 'POST', url: path, payload: listing });
    expect(admin.statusCode).toBe(404);
  });

  test('leads a client with no token to the sign-in, under its own name', async () => {
    const { apiOrigin } = mcp.app.main.api.config;
    const { http } = mcp.app.main;
    const refused = await http.inject({ method: 'POST', url: path, payload: listing });
    expect(refused.statusCode).toBe(401);
    const address = /resource_metadata="([^"]+)"/.exec(String(refused.headers['www-authenticate']))?.[1];
    const about = await fetchOf(http)(address ?? '');
    expect(await about.json()).toMatchObject({
      resource: `${apiOrigin}${path}`,
      authorization_servers: [apiOrigin],
    });
  });
});

test('MCP=off stops both servers and ends no login', async () => {
  const off = await createMcpTest({ environment: { MCP: 'off' } });
  try {
    for (const [server, identityId] of [
      ['main', people.dana.identityId],
      ['admin', staff.owner.identityId],
    ] as const) {
      const answer = await off.app[server].http.inject({
        method: 'POST',
        url: '/mcp',
        headers: { authorization: `Bearer ${tokenOf(identityId, 'read_only')}` },
        payload: listing,
      });
      expect(answer.statusCode).toBe(503);
      expect(answer.body).toContain('No login has ended');
      expect(answer.body.includes('superseoadmin')).toBe(false);
    }
  } finally {
    await off.close();
  }
});

describe('the protocol', () => {
  test.each(['new', 'old'] as const)('the official client completes a session: %s', async (age) => {
    await buildFact(mcp.app.build, { org_id: codonic.id, statement: `Seen by ${age}` });
    const client = await mcp.official({ age });
    expect(client.getServerVersion()).toMatchObject({ name: 'superseo', version: 'test' });
    expect((await client.listTools()).tools.length).toBeGreaterThan(20);
    const answer = await client.callTool({
      name: 'superseo_read',
      arguments: { operation: 'fact.list' },
    });
    expect(answer.isError).not.toBe(true);
    expect(JSON.stringify(answer.structuredContent)).toContain(`Seen by ${age}`);
    await client.close();
  });

  test('two calls that land on two processes both work', async () => {
    const { api } = mcp.app.main;
    const second = await createServer(api, [plugin]);
    await second.ready();
    try {
      let turn = 0;
      const fetches = [fetchOf(mcp.app.main.http), fetchOf(second)];
      const client = mcp.scripted('main', {
        fetch: (input, init) => {
          turn += 1;
          return (fetches[turn % 2] as typeof fetch)(input, init);
        },
      });
      client.useToken(tokenOf(people.dana.identityId, 'operate'));
      for (let time = 0; time < 4; time += 1) {
        const answer = await client.callTool('superseo_read', { operation: 'fact.list' });
        expect(answer.structuredContent?.status).toBe('ok');
      }
      expect(turn).toBe(4);
    } finally {
      await second.close();
    }
  });

  test('a client that goes away ends its held call', async () => {
    const { app } = mcp;
    await app.main.http.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.main.http.server.address() as AddressInfo;
    const stop = new AbortController();
    const agent = mcp.scripted('main', {
      fetch: (_url, init) => fetch(`http://127.0.0.1:${port}/mcp`, { ...init, signal: stop.signal }),
    });
    agent.useToken(tokenOf(people.dana.identityId, 'operate'));
    const held = agent.callTool('superseo_watch', { seconds: 50 }).then(
      () => 'answered',
      () => 'gone',
    );
    const until = async (isSo: () => boolean) => {
      while (!isSo()) await new Promise<void>((resolve) => setImmediate(resolve));
    };
    await until(() => app.clock.waiting === 1);
    stop.abort();
    expect(await held).toBe('gone');
    await until(() => app.clock.waiting === 0);
  });
});

describe('traceparent propagation', () => {
  const headerTrace = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
  const metaTrace = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';

  const startRunViaMcp = async (opts: { header?: string; meta?: Record<string, unknown> }) => {
    const response = await mcp.app.main.http.inject({
      method: 'POST',
      url: '/mcp',
      headers: {
        ...dana,
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        ...(opts.header === undefined ? {} : { traceparent: opts.header }),
      },
      payload: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'superseo_write',
          arguments: {
            operation: 'run.start',
            input: { agent_type: 'researcher', brief: { question: 'trace test' } },
          },
          ...(opts.meta === undefined ? {} : { _meta: opts.meta }),
        },
      },
    });
    expect(response.statusCode).toBe(200);
    const dataLine = response.payload.split('\n').find((line) => line.startsWith('data: '));
    const body = dataLine === undefined ? response.json() : JSON.parse(dataLine.slice(6));
    const runId = body?.result?.structuredContent?.data?.run_id as string | undefined;
    expect(runId, JSON.stringify(body)).toBeTruthy();
    return mcp.app.find('runs', runId ?? '');
  };

  test('stores valid HTTP traceparent, prefers valid _meta.traceparent, and ignores invalid values', async () => {
    expect(await startRunViaMcp({ header: headerTrace })).toMatchObject({ trace_context: headerTrace });
    expect(await startRunViaMcp({ header: headerTrace, meta: { traceparent: metaTrace } })).toMatchObject({
      trace_context: metaTrace,
    });
    expect(await startRunViaMcp({ header: 'not-a-valid-traceparent' })).toMatchObject({
      trace_context: null,
    });
  });
});
