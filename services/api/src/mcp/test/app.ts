/** Both servers with their MCP endpoint, and the two clients that call it: a scripted one and the official one. */
import { readFileSync } from 'node:fs';
import { createTestApp, people, type TestApp, type TestAppOptions } from '@superseo/api/testing';
import type { Server } from '@superseo/api-contract/ops';
import { namedOperations, prefixes, toolsOf } from '@superseo/mcp';
import { connectOfficialClient } from '@superseo/mcp/testing';
import { createTestIds } from '@superseo/testing';
import {
  createFakeMcpClient,
  type FakeMcpClient,
  type FakeMcpClientOptions,
  type FakeToolAnswer,
} from '@superseo/testing/fakes/mcp-client';
import { type AgentLevel, tokenOf } from '@superseo/testing/world';
import { silentLog } from '../../log.ts';
import plugin from '../plugin.ts';

export type Http = TestApp['main']['http'];

export function fetchOf(http: Http): typeof fetch {
  return async (input, init = {}) => {
    const request = new Request(input as string, init);
    const { pathname, search } = new URL(request.url);
    const body = await request.text();
    const response = await http.inject({
      method: request.method as 'POST',
      url: `${pathname}${search}`,
      headers: Object.fromEntries(request.headers),
      ...(body === '' ? {} : { payload: body }),
    });
    return new Response(response.payload === '' ? null : response.payload, {
      status: response.statusCode,
      headers: response.headers as Record<string, string>,
    });
  };
}

export interface Told {
  readonly isError: boolean;
  // biome-ignore lint/suspicious/noExplicitAny: a test reads whatever the tool answered
  readonly answer: any;
  readonly raw: FakeToolAnswer;
}

export interface Agent {
  readonly client: FakeMcpClient;
  /** Calls a tool by its name without the prefix of the server. */
  use(tool: string, input?: Record<string, unknown>): Promise<Told>;
}

export interface McpTest {
  readonly app: TestApp;
  agent(level?: AgentLevel, identityId?: string, server?: Server): Agent;
  scripted(server: Server, options?: Partial<FakeMcpClientOptions>): FakeMcpClient;
  official(options?: {
    path?: string;
    level?: AgentLevel;
    identityId?: string;
    server?: Server;
    age?: 'new' | 'old';
  }): ReturnType<typeof connectOfficialClient>;
  close(): Promise<void>;
}

export async function createMcpTest(options: TestAppOptions = {}): Promise<McpTest> {
  const faults: string[] = [];
  const app = await createTestApp({
    log: { ...silentLog, error: (fields, message) => faults.push(`${message}: ${String(fields.error)}`) },
    ...options,
    plugins: [plugin, ...(options.plugins ?? [])],
  });
  return mcpOf(app, faults);
}

/** The clients over an app that a test made itself, with the plugin of the endpoint. */
export function mcpOf(app: TestApp, faults: readonly string[] = []): McpTest {
  const ids = createTestIds(77);
  const urlOf = (server: Server, path = '/mcp') => `${app[server].api.config.apiOrigin}${path}`;
  const scripted: McpTest['scripted'] = (server, more = {}) =>
    createFakeMcpClient({
      url: urlOf(server),
      clock: app.clock,
      ids,
      fetch: fetchOf(app[server].http),
      openBrowser: () => Promise.reject(new Error('This agent has no person beside it')),
      ...more,
    });
  return {
    app,
    scripted,
    agent(level = 'operate', identityId = people.dana.identityId, server = 'main') {
      const client = scripted(server);
      client.useToken(tokenOf(identityId, level));
      return {
        client,
        async use(tool, input = {}) {
          const raw = await client.callTool(`${prefixes[server]}${tool}`, input);
          // A tool that failed inside says nothing of the cause. The test does.
          if (raw.structuredContent === undefined) throw new Error(faults.at(-1) ?? JSON.stringify(raw));
          return { raw, answer: raw.structuredContent, isError: raw.isError === true };
        },
      };
    },
    official: ({
      level = 'operate',
      identityId = people.dana.identityId,
      server = 'main',
      age = 'new',
      path,
    } = {}) =>
      connectOfficialClient({
        url: urlOf(server, path),
        fetch: fetchOf(app[server].http),
        token: tokenOf(identityId, level),
        age,
      }),
    close: () => app.close(),
  };
}

const unbuilt = JSON.parse(
  readFileSync(new URL('../../routes/unbuilt.generated.json', import.meta.url), 'utf8'),
) as Record<Server, string[]>;

/** The operations of these that have no handler yet. Their tests begin to run when the last one has. */
export const waitsFor = (server: Server, ...operations: string[]): string[] =>
  operations.filter((name) => unbuilt[server].includes(name));

/** The same for everything that a tool runs. */
export function toolWaitsFor(server: Server, ...tools: string[]): string[] {
  return tools.flatMap((name) => {
    const tool = toolsOf[server].find((entry) => entry.name === name);
    if (tool === undefined) throw new Error(`There is no tool ${name}`);
    return waitsFor(server, ...(namedOperations(tool) ?? []));
  });
}

/** Those of these operations that have a handler, whatever the list of what is unbuilt says. */
export async function builtOf(
  app: TestApp,
  server: Server,
  operations: readonly string[],
): Promise<string[]> {
  const { routes } = app[server].api;
  const found: string[] = [];
  for (const name of new Set(operations)) {
    const entry = routes.entry(name);
    if (entry === undefined) throw new Error(`There is no operation ${name}`);
    if (!('unbuilt' in (await routes.load(entry)).handler)) found.push(name);
  }
  return found;
}
