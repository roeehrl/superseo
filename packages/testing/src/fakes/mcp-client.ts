/**
 * A coding agent. It knows the address of an MCP server and nothing else, as a real one does: its first call
 * is refused, the refusal leads it to the sign-in, a person answers in a browser, and it calls again with a
 * token. It follows the 2026-07-28 revision of the protocol, and checks what a client has to check.
 *
 *   const agent = createFakeMcpClient({
 *     url: 'https://api.superseo.example/mcp', fetch, clock, ids,
 *     openBrowser: async (address) => theAddressTheBrowserEndsAt,
 *   });
 *   await agent.listTools();                                       signs in when it has to
 *   const answer = await agent.callTool('superseo_overview', {});
 *   await agent.wait({ kind: 'approval', id });                    holds until the thing has settled
 */
import { createHash } from 'node:crypto';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import { z } from 'zod';

export const mcpProtocolVersion = '2026-07-28';

const local = 'http://127.0.0.1:53682/callback';

export interface FakeMcpClientOptions {
  /** The MCP endpoint. */
  readonly url: string;
  /** Reaches the server in memory. */
  readonly fetch: typeof fetch;
  readonly clock: Pick<Clock, 'now'>;
  readonly ids: IdSource;
  /** The person's part: opens the address, answers the page, and returns where the browser was sent last. */
  openBrowser(address: string): Promise<string>;
  readonly name?: string;
  /** Where the browser returns to. Any port of the person's own machine will do. */
  readonly redirectUri?: string;
  /**
   * The address of the client's own metadata document. Left out: the client registers itself, as one does
   * that has no document.
   */
  readonly documentUrl?: string;
  /** What it asks for. Left out: what the server's refusal names. */
  readonly scope?: string;
}

const metadataSchema = z.looseObject({
  resource: z.url(),
  authorization_servers: z.array(z.url()).min(1),
  scopes_supported: z.array(z.string()).optional(),
});
const serverSchema = z.looseObject({
  issuer: z.url(),
  authorization_endpoint: z.url(),
  token_endpoint: z.url(),
  registration_endpoint: z.url().optional(),
  code_challenge_methods_supported: z.array(z.string()),
  client_id_metadata_document_supported: z.boolean().optional(),
  authorization_response_iss_parameter_supported: z.boolean().optional(),
});
export type AuthorizationServer = z.infer<typeof serverSchema>;

const tokensSchema = z.looseObject({
  access_token: z.string().min(1),
  token_type: z.string().regex(/^bearer$/i),
  expires_in: z.number().positive(),
  refresh_token: z.string().optional(),
  scope: z.string().optional(),
});
export type FakeMcpTokens = z.infer<typeof tokensSchema> & { readonly until: Date };

const messageSchema = z.looseObject({
  id: z.union([z.string(), z.number()]).nullish(),
  method: z.string().optional(),
  result: z.looseObject({}).optional(),
  error: z.looseObject({ code: z.number(), message: z.string() }).optional(),
});
type Message = z.infer<typeof messageSchema>;

export interface FakeTool {
  readonly name: string;
  readonly [field: string]: unknown;
}
export interface FakeToolAnswer {
  readonly content: readonly { readonly type: string; readonly text?: string }[];
  readonly structuredContent?: Readonly<Record<string, unknown>>;
  readonly isError?: boolean;
  readonly [field: string]: unknown;
}

/** The sign-in did not end in a login: the person said no, or the server refused a step. */
export class FakeSignInError extends Error {
  readonly code: string;

  constructor(code: string, text: string) {
    super(`${code}: ${text}`);
    this.name = 'FakeSignInError';
    this.code = code;
  }
}

/** The server answered a request with an error of the protocol, or with no message at all. */
export class FakeMcpError extends Error {
  readonly status: number;
  readonly code: number | null;

  constructor(status: number, code: number | null, text: string) {
    super(`${status}: ${text}`);
    this.name = 'FakeMcpError';
    this.status = status;
    this.code = code;
  }
}

export interface FakeMcpClient {
  /** Goes through the whole sign-in and keeps the tokens. Every other call does this by itself when it has to. */
  signIn(scope?: string): Promise<FakeMcpTokens>;
  /** Exchanges the refresh token. With an old one the server ends the login. */
  refresh(token?: string): Promise<FakeMcpTokens>;
  listTools(): Promise<readonly FakeTool[]>;
  callTool(name: string, args?: Readonly<Record<string, unknown>>): Promise<FakeToolAnswer>;
  /** Holds `superseo_wait` until the thing has settled, calling again with the cursor as an agent does. */
  wait(
    args: Readonly<Record<string, unknown>>,
    options?: { tool?: string; atMost?: number },
  ): Promise<FakeToolAnswer>;
  /** One request of the protocol, with the token it has. */
  request(
    method: string,
    params?: Readonly<Record<string, unknown>>,
  ): Promise<Readonly<Record<string, unknown>>>;
  /** The tokens it holds. A test may give it others, such as a stolen one or a script's. */
  readonly tokens: FakeMcpTokens | null;
  useToken(accessToken: string, refreshToken?: string): void;
  readonly clientId: string | null;
  /** Every address it asked the browser to open. */
  readonly opened: readonly string[];
  /** The progress and the other notices that came with the answers. */
  readonly notices: readonly Message[];
}

/** The value of one parameter of `WWW-Authenticate`. */
const said = (header: string | null, name: string): string | undefined =>
  new RegExp(`${name}="([^"]*)"`).exec(header ?? '')?.[1];

export function createFakeMcpClient(options: FakeMcpClientOptions): FakeMcpClient {
  const { url, clock, ids, name = 'A fake coding agent', redirectUri = local, documentUrl } = options;
  const send = options.fetch;
  const opened: string[] = [];
  const notices: Message[] = [];
  let tokens: FakeMcpTokens | null = null;
  let clientId: string | null = null;
  let server: AuthorizationServer | null = null;
  let resource = url;
  let scopeSaid: string | undefined;

  async function post(method: string, params: Readonly<Record<string, unknown>>, id: string) {
    return send(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': mcpProtocolVersion,
        'mcp-method': method,
        ...(typeof params.name === 'string' ? { 'mcp-name': params.name } : {}),
        ...(tokens === null ? {} : { authorization: `Bearer ${tokens.access_token}` }),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': mcpProtocolVersion,
            'io.modelcontextprotocol/clientInfo': { name, version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    });
  }

  /** From the refusal of a first call to the two documents that say how to sign in. */
  async function discover(): Promise<AuthorizationServer> {
    const first = await post('tools/list', {}, ids.next());
    const header = first.headers.get('www-authenticate');
    if (first.status !== 401 || header === null) {
      throw new FakeSignInError('no_challenge', `A call with no token answered ${first.status}.`);
    }
    scopeSaid = said(header, 'scope');
    const address =
      said(header, 'resource_metadata') ?? new URL('/.well-known/oauth-protected-resource', url).href;
    const about = metadataSchema.parse(await (await send(address)).json());
    if (about.resource !== url) throw new FakeSignInError('wrong_resource', about.resource);
    resource = about.resource;
    const issuer = about.authorization_servers[0] ?? '';
    const found = serverSchema.parse(
      await (await send(new URL('/.well-known/oauth-authorization-server', issuer).href)).json(),
    );
    if (found.issuer !== issuer) throw new FakeSignInError('wrong_issuer', found.issuer);
    if (!found.code_challenge_methods_supported.includes('S256')) {
      throw new FakeSignInError('no_pkce', 'The server does not take S256.');
    }
    return found;
  }

  async function register(at: AuthorizationServer): Promise<string> {
    if (documentUrl !== undefined && at.client_id_metadata_document_supported === true) return documentUrl;
    if (at.registration_endpoint === undefined) {
      throw new FakeSignInError('no_registration', 'The server takes no registration.');
    }
    const answer = await send(at.registration_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: name,
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      }),
    });
    const body = z
      .looseObject({ client_id: z.string().optional(), error: z.string().optional() })
      .parse(await answer.json());
    if (answer.status !== 201 || body.client_id === undefined) {
      throw new FakeSignInError(body.error ?? 'registration', `Registering answered ${answer.status}.`);
    }
    return body.client_id;
  }

  async function askTokens(
    at: AuthorizationServer,
    form: Readonly<Record<string, string>>,
  ): Promise<FakeMcpTokens> {
    const answer = await send(at.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...form, resource }).toString(),
    });
    const body: unknown = await answer.json();
    if (!answer.ok) {
      tokens = null;
      const refused = z
        .looseObject({ error: z.string(), error_description: z.string().optional() })
        .parse(body);
      throw new FakeSignInError(refused.error, refused.error_description ?? '');
    }
    const given = tokensSchema.parse(body);
    tokens = { ...given, until: new Date(clock.now().getTime() + given.expires_in * 1000) };
    return tokens;
  }

  async function signIn(scope = options.scope): Promise<FakeMcpTokens> {
    tokens = null;
    server = await discover();
    clientId ??= await register(server);
    const verifier = `${ids.next()}${ids.next()}`;
    const state = ids.next();
    const asked = scope ?? scopeSaid;
    const address = new URL(server.authorization_endpoint);
    address.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      state,
      resource,
      ...(asked === undefined ? {} : { scope: asked }),
    }).toString();
    opened.push(address.href);
    const landed = new URL(await options.openBrowser(address.href));
    const answer = landed.searchParams;
    if (`${landed.origin}${landed.pathname}` !== redirectUri) {
      throw new FakeSignInError('no_return', `The browser stopped at ${landed.origin}${landed.pathname}.`);
    }
    // Whoever cannot name this state and this issuer did not get the answer to this request.
    if (answer.get('state') !== state) throw new FakeSignInError('wrong_state', 'Another state came back.');
    if (
      server.authorization_response_iss_parameter_supported === true &&
      answer.get('iss') !== server.issuer
    ) {
      throw new FakeSignInError('wrong_issuer', 'Another issuer answered.');
    }
    const error = answer.get('error');
    if (error !== null) throw new FakeSignInError(error, answer.get('error_description') ?? '');
    return askTokens(server, {
      grant_type: 'authorization_code',
      code: answer.get('code') ?? '',
      client_id: clientId,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
  }

  async function refresh(token = tokens?.refresh_token): Promise<FakeMcpTokens> {
    if (server === null || clientId === null || token === undefined) {
      throw new FakeSignInError('no_login', 'There is nothing to refresh.');
    }
    return askTokens(server, { grant_type: 'refresh_token', refresh_token: token, client_id: clientId });
  }

  /** A token that is past its time is refreshed, and a login that is over is asked for again. */
  async function holdToken(): Promise<void> {
    if (tokens !== null && tokens.until > clock.now()) return;
    if (tokens?.refresh_token !== undefined) {
      try {
        await refresh();
        return;
      } catch (error) {
        if (!(error instanceof FakeSignInError) || error.code !== 'invalid_grant') throw error;
      }
    }
    await signIn();
  }

  /** One JSON object, or a stream whose last message is the answer. */
  async function messagesOf(response: Response): Promise<Message[]> {
    const text = await response.text();
    if (!(response.headers.get('content-type') ?? '').includes('text/event-stream')) {
      return text === '' ? [] : [messageSchema.parse(JSON.parse(text))];
    }
    return text
      .split(/\r?\n\r?\n/)
      .map((event) =>
        event
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n'),
      )
      .filter((data) => data !== '')
      .map((data) => messageSchema.parse(JSON.parse(data)));
  }

  async function request(
    method: string,
    params: Readonly<Record<string, unknown>> = {},
  ): Promise<Readonly<Record<string, unknown>>> {
    const id = ids.next();
    const response = await post(method, params, id);
    if (response.status === 401 || response.status === 403) {
      const header = response.headers.get('www-authenticate');
      throw new FakeMcpError(response.status, null, said(header, 'error') ?? 'no token');
    }
    if (response.status === 429 || response.status >= 500) {
      throw new FakeMcpError(response.status, null, await response.text());
    }
    const messages = await messagesOf(response);
    notices.push(...messages.filter((message) => message.method !== undefined));
    const answer = messages.findLast((message) => message.id === id || message.error !== undefined);
    if (answer?.result !== undefined) return answer.result;
    throw new FakeMcpError(
      response.status,
      answer?.error?.code ?? null,
      answer?.error?.message ?? 'No answer came.',
    );
  }

  async function signedIn(method: string, params?: Readonly<Record<string, unknown>>) {
    await holdToken();
    try {
      return await request(method, params);
    } catch (error) {
      if (!(error instanceof FakeMcpError) || error.status !== 401) throw error;
      // The login ended while the token still had time: the person is asked again, once.
      await signIn();
      return request(method, params);
    }
  }

  const callTool = async (tool: string, args: Readonly<Record<string, unknown>> = {}) =>
    (await signedIn('tools/call', { name: tool, arguments: args })) as unknown as FakeToolAnswer;

  return {
    signIn,
    refresh,
    request,
    callTool,
    async listTools() {
      const tools: FakeTool[] = [];
      let cursor: unknown;
      do {
        const page = await signedIn('tools/list', cursor === undefined ? {} : { cursor });
        tools.push(...(page.tools as FakeTool[]));
        cursor = page.nextCursor;
      } while (cursor !== undefined && cursor !== null);
      return tools;
    },
    async wait(args, { tool = 'superseo_wait', atMost = 20 } = {}) {
      let next = args;
      for (let held = 0; held < atMost; held += 1) {
        const answer = await callTool(tool, next);
        const data = (answer.structuredContent?.data ?? answer.structuredContent) as
          | { settled?: boolean; cursor?: number }
          | undefined;
        if (answer.isError === true || data?.settled !== false) return answer;
        next = { ...args, cursor: data.cursor };
      }
      throw new Error(`${tool} did not settle in ${atMost} calls`);
    },
    get tokens() {
      return tokens;
    },
    useToken(accessToken, refreshToken) {
      tokens = {
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 900,
        ...(refreshToken === undefined ? {} : { refresh_token: refreshToken }),
        until: new Date(clock.now().getTime() + 900_000),
      };
    },
    get clientId() {
      return clientId;
    },
    opened,
    notices,
  };
}
