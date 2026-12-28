/** An API with the agents' sign-in, a small MCP endpoint behind it, and a browser that a person uses. */
import { createTestApp, type TestApp, type TestAppOptions, type TestServer } from '@superseo/api/testing';
import { createTestIds } from '@superseo/testing';
import { createFakeMcpClient, type FakeMcpClientOptions } from '@superseo/testing/fakes/mcp-client';
import { sessionOf } from '@superseo/testing/world';
import { sessionCookie } from '../../server/security.ts';
import { definePlugin } from '../../wiring/define.ts';
import { authenticateAgent, sendChallenge } from '../index.ts';
import { createOauthPlugin, type OauthPluginOptions } from '../plugin.ts';

/** Enough of the endpoint to call with a token: one tool, which says who the server takes the caller for. */
const endpoint = definePlugin({
  routes: [],
  async register(app, api) {
    app.post('/mcp', async (request, reply) => {
      const agent = await authenticateAgent(api, request);
      if (!agent.ok) return sendChallenge(reply, agent);
      const { id, method } = request.body as { id: string; method: string };
      const { identityId, orgId, level, clientName } = agent.caller;
      return {
        jsonrpc: '2.0',
        id,
        result:
          method === 'tools/list'
            ? { tools: [{ name: 'whoami' }] }
            : { content: [], structuredContent: { identityId, orgId, level, clientName } },
      };
    });
  },
});

export interface Page {
  readonly status: number;
  readonly url: string;
  readonly text: string;
  readonly headers: Readonly<Record<string, unknown>>;
  /** The fields of its form that a browser would send as they stand. */
  readonly fields: Readonly<Record<string, string>>;
  /** The levels it offers, and the one that is chosen. */
  readonly levels: readonly string[];
  readonly chosen: string | null;
}

export type Answer = { decision: 'approve'; level: string; organization?: string } | { decision: 'deny' };

export interface OauthTest {
  readonly app: TestApp;
  /** The person's browser on one server. Null: nobody is signed in. */
  browser(server: 'main' | 'admin', identityId: string | null): Browser;
  agent(
    browser: Browser,
    answer: Answer,
    options?: Partial<FakeMcpClientOptions>,
  ): ReturnType<typeof createFakeMcpClient>;
  server(name: 'main' | 'admin'): TestServer;
  token(
    name: 'main' | 'admin',
    form: Record<string, string> | string,
  ): Promise<{ status: number; body: Body }>;
  close(): Promise<void>;
}
export type Body = Record<string, string | number | undefined>;

export interface Browser {
  readonly server: 'main' | 'admin';
  /** Opens an address and follows it to a page of the server, or to the first address of another. */
  open(address: string): Promise<Page>;
  /** Sends the form of a page. Answers the address that the browser is sent to, or the page that came. */
  submit(
    page: Page,
    answer: Readonly<Record<string, string>>,
    headers?: Record<string, string>,
  ): Promise<Page>;
}

export async function createOauthTest(options: TestAppOptions & OauthPluginOptions = {}): Promise<OauthTest> {
  const { readDocument, ...rest } = options;
  const app = await createTestApp({
    ...rest,
    plugins: [
      createOauthPlugin({
        readDocument: readDocument ?? (() => Promise.reject(new Error('A test reads no document'))),
      }),
      endpoint,
    ],
  });
  const ids = createTestIds(99);

  function browser(server: 'main' | 'admin', identityId: string | null): Browser {
    const { http, api } = app[server];
    const { apiOrigin } = api.config;
    const cookie = identityId === null ? {} : { cookie: `${sessionCookie(server)}=${sessionOf(identityId)}` };

    async function go(
      method: 'GET' | 'POST',
      address: string,
      payload?: string,
      headers: Record<string, string> = {},
    ): Promise<Page> {
      const url = new URL(address, apiOrigin);
      const response = await http.inject({
        method,
        url: `${url.pathname}${url.search}`,
        headers: {
          ...cookie,
          ...(payload === undefined
            ? {}
            : { 'content-type': 'application/x-www-form-urlencoded', origin: apiOrigin }),
          ...headers,
        },
        ...(payload === undefined ? {} : { payload }),
      });
      const next = response.headers.location;
      if (typeof next === 'string') {
        const to = new URL(next, apiOrigin);
        if (to.origin === apiOrigin) return go('GET', to.href);
        return { ...readPage(''), status: response.statusCode, url: next, headers: response.headers };
      }
      return {
        ...readPage(response.payload),
        status: response.statusCode,
        url: url.href,
        headers: response.headers,
      };
    }
    return {
      server,
      open: (address) => go('GET', address),
      submit: (page, answer, headers) =>
        go(
          'POST',
          '/oauth/authorize',
          new URLSearchParams({ ...page.fields, ...answer }).toString(),
          headers,
        ),
    };
  }

  return {
    app,
    browser,
    server: (name) => app[name],
    agent(person, { decision, ...more }, given = {}) {
      const { http, api } = app[person.server];
      return createFakeMcpClient({
        url: `${api.config.apiOrigin}/mcp`,
        clock: app.clock,
        ids,
        fetch: fetchOf(http),
        async openBrowser(address) {
          const page = await person.open(address);
          return (await person.submit(page, { decision, ...more })).url;
        },
        ...given,
      });
    },
    async token(name, form) {
      const response = await app[name].http.inject({
        method: 'POST',
        url: '/oauth/token',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        payload: typeof form === 'string' ? form : new URLSearchParams(form).toString(),
      });
      return { status: response.statusCode, body: response.json() };
    },
    close: () => app.close(),
  };
}

function readPage(text: string) {
  const inputs = [
    ...text.matchAll(/<input type="(hidden|radio)" name="([^"]*)"[^>]*? value="([^"]*)"([^>]*)>/g),
  ];
  const radios = inputs.filter(([, type]) => type === 'radio');
  return {
    text,
    fields: Object.fromEntries(
      inputs.filter(([, type]) => type === 'hidden').map(([, , name, value]) => [name, value ?? '']),
    ),
    levels: radios.map(([, , , value]) => value ?? ''),
    chosen: radios.find(([, , , , more]) => more?.includes('checked'))?.[3] ?? null,
  };
}

function fetchOf(http: TestServer['http']): typeof fetch {
  return async (input, init = {}) => {
    const url = new URL(String(input));
    const response = await http.inject({
      method: (init.method ?? 'GET') as 'GET' | 'POST',
      url: `${url.pathname}${url.search}`,
      headers: init.headers as Record<string, string>,
      ...(init.body == null ? {} : { payload: String(init.body) }),
    });
    return new Response(response.payload, {
      status: response.statusCode,
      headers: response.headers as Record<string, string>,
    });
  };
}
