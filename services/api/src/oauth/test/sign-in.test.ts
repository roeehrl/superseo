import { codonic, people, staff, tidewater } from '@superseo/api/testing';
import { buildApiToken, buildLogin, buildMcpClient, buildSession } from '@superseo/testing/builders/access';
import { buildIdentity, buildMembership } from '@superseo/testing/builders/tenancy';
import { sessionOf } from '@superseo/testing/world';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { hashToken } from '../../pipeline/identify.ts';
import { sessionCookie } from '../../server/security.ts';
import type { ReadText } from '../document.ts';
import { type Browser, createOauthTest, type OauthTest } from './app.ts';

const callback = 'http://127.0.0.1:53682/callback';
const documentUrl = 'https://agent.example/client.json';
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const verifier = 'v'.repeat(50);
const challenge = hashToken(verifier).toString('base64url');

let oauth: OauthTest;
let documents: Record<string, ReadText | undefined> = {};
let reads = 0;
let dana: Browser;
let start: Date;

beforeAll(async () => {
  oauth = await createOauthTest({
    readDocument: async (address) => {
      reads += 1;
      const found = documents[address];
      if (found === undefined) throw new Error('unreachable');
      return found;
    },
  });
  dana = oauth.browser('main', people.dana.identityId);
  start = oauth.app.clock.now();
});
afterAll(() => oauth.close());
beforeEach(() => {
  oauth.app.clock.set(start);
  documents = {};
  reads = 0;
});

const documentOf = (more: Record<string, unknown> = {}, cacheControl = 'max-age=600'): ReadText => ({
  status: 200,
  cacheControl,
  body: JSON.stringify({
    client_id: documentUrl,
    client_name: 'Example Agent',
    redirect_uris: ['http://127.0.0.1/callback'],
    token_endpoint_auth_method: 'none',
    ...more,
  }),
});

async function register(server: 'main' | 'admin' = 'main', body: Record<string, unknown> = {}) {
  const response = await oauth.server(server).http.inject({
    method: 'POST',
    url: '/oauth/register',
    payload: { client_name: 'Example Agent', redirect_uris: ['http://127.0.0.1/callback'], ...body },
  });
  return { status: response.statusCode, body: response.json() as Record<string, string> };
}

async function authorizeUrl(
  changes: Record<string, string | undefined> = {},
  server: 'main' | 'admin' = 'main',
) {
  const { apiOrigin } = oauth.server(server).api.config;
  const fields = {
    response_type: 'code',
    client_id: changes.client_id ?? (await register(server)).body.client_id,
    redirect_uri: callback,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'state-1',
    resource: `${apiOrigin}/mcp`,
    ...changes,
  };
  const given = Object.entries(fields).filter((field): field is [string, string] => field[1] !== undefined);
  return `${apiOrigin}/oauth/authorize?${new URLSearchParams(given)}`;
}

/** A sign-in up to the code, by hand. */
async function codeOf(browser = dana, level = 'operate') {
  const url = await authorizeUrl({}, browser.server);
  const page = await browser.open(url);
  const back = new URL((await browser.submit(page, { decision: 'approve', level })).url);
  return {
    code: back.searchParams.get('code') ?? '',
    clientId: new URL(url).searchParams.get('client_id') ?? '',
    loginId: page.fields.request ?? '',
    back,
    page,
  };
}

const exchange = (
  given: { code: string; clientId: string },
  changes: Record<string, string> = {},
  server: 'main' | 'admin' = 'main',
) =>
  oauth.token(server, {
    grant_type: 'authorization_code',
    code: given.code,
    client_id: given.clientId,
    redirect_uri: callback,
    code_verifier: verifier,
    ...changes,
  });

const refreshWith = (token: string, clientId: string, server: 'main' | 'admin' = 'main') =>
  oauth.token(server, { grant_type: 'refresh_token', refresh_token: token, client_id: clientId });

async function call(token: string, server: 'main' | 'admin' = 'main', headers: Record<string, string> = {}) {
  const response = await oauth.server(server).http.inject({
    method: 'POST',
    url: '/mcp',
    headers: { authorization: `Bearer ${token}`, ...headers },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call' },
  });
  return { status: response.statusCode, challenge: String(response.headers['www-authenticate'] ?? '') };
}

const login = async (id: string) => {
  const found = await oauth.app.find('mcp_logins', id);
  if (found === undefined) throw new Error('No such login');
  return found;
};
const tokensOf = (loginId: string) =>
  oauth.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('api_tokens').selectAll().where('login_id', '=', loginId).orderBy('created_at').execute(),
  );
const securityEvents = (loginId: string) =>
  oauth.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('security_events').selectAll().where('login_id', '=', loginId).execute(),
  );
const text = (value: unknown) => String(value ?? '');

describe('a coding agent signs in', () => {
  test('from the address of the server alone, and calls', async () => {
    const agent = oauth.agent(dana, { decision: 'approve', level: 'operate' });
    expect(await agent.listTools()).toEqual([{ name: 'whoami' }]);
    expect(agent.opened).toHaveLength(1);
    expect(agent.tokens).toMatchObject({ expires_in: 900, scope: 'superseo.read superseo.operate' });
    const answer = await agent.callTool('whoami');
    expect(answer.structuredContent).toEqual({
      identityId: people.dana.identityId,
      orgId: codonic.id,
      level: 'operate',
      clientName: 'A fake coding agent',
    });
  });

  test('with its metadata document, which is read again only when it is out of date', async () => {
    documents[documentUrl] = documentOf();
    const given = { documentUrl, name: 'Another name' };
    const agent = oauth.agent(dana, { decision: 'approve', level: 'read_only' }, given);
    await agent.signIn();
    expect(agent.clientId).toBe(documentUrl);
    expect((await agent.callTool('whoami')).structuredContent).toMatchObject({ clientName: 'Example Agent' });
    await oauth.agent(dana, { decision: 'approve', level: 'read_only' }, given).signIn();
    expect(reads).toBe(1);
    await oauth.app.clock.advance(11 * minute);
    documents[documentUrl] = documentOf({ client_name: 'Renamed Agent' });
    const page = await dana.open(await authorizeUrl({ client_id: documentUrl }));
    expect(reads).toBe(2);
    expect(page.text).toContain('Renamed Agent');
    expect(page.text).toContain('>verified<');
    expect(page.text).toContain('the name that agent.example gives for it');
  });

  test('is told no when the person says no, and nothing is granted', async () => {
    const agent = oauth.agent(dana, { decision: 'deny' });
    await expect(agent.signIn()).rejects.toMatchObject({ code: 'access_denied' });
    const id = new URL((await dana.open(agent.opened[0] ?? '')).url).searchParams.get('request');
    expect(id).not.toBeNull();
    const refused = (await oauth.app.audit('mcp.login_refuse')).at(-1);
    expect(refused).toMatchObject({ outcome: 'ok', channel: 'approval_page', record_kind: 'mcp_login' });
    expect(await login(text(refused?.record_id))).toMatchObject({
      state: 'refused',
      org_id: null,
      code_hash: null,
    });
    expect((await oauth.app.events()).at(-1)).toMatchObject({
      name: 'login.refused',
      state_after: 'refused',
    });
  });

  test('on the admin server, for 8 hours at both levels, with no organization', async () => {
    const owner = oauth.browser('admin', staff.owner.identityId);
    const agent = oauth.agent(owner, { decision: 'approve', level: 'administer' });
    expect((await agent.callTool('whoami')).structuredContent).toMatchObject({
      orgId: null,
      level: 'administer',
    });
    for (const level of ['read_only', 'administer']) {
      const given = await codeOf(owner, level);
      expect(await login(given.loginId)).toMatchObject({
        state: 'active',
        server: 'admin',
        org_id: null,
        level,
        expires_at: new Date(oauth.app.clock.now().getTime() + 8 * hour),
      });
    }
  });
});

describe('what the server publishes', () => {
  test('both documents, for each server its own', async () => {
    for (const server of ['main', 'admin'] as const) {
      const { http, api } = oauth.server(server);
      const { apiOrigin } = api.config;
      const scopes =
        server === 'main'
          ? ['superseo.read', 'superseo.operate', 'superseo.administer']
          : ['superseo.read', 'superseo.administer'];
      for (const url of [
        '/.well-known/oauth-protected-resource',
        '/.well-known/oauth-protected-resource/mcp',
      ]) {
        expect((await http.inject({ url })).json()).toMatchObject({
          resource: `${apiOrigin}/mcp`,
          authorization_servers: [apiOrigin],
          scopes_supported: scopes,
        });
      }
      expect((await http.inject({ url: '/.well-known/oauth-authorization-server' })).json()).toMatchObject({
        issuer: apiOrigin,
        authorization_endpoint: `${apiOrigin}/oauth/authorize`,
        token_endpoint: `${apiOrigin}/oauth/token`,
        code_challenge_methods_supported: ['S256'],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
      });
    }
  });

  test('a call with no token is told where to go, and one with a bad token why', async () => {
    const { http } = oauth.server('main');
    const none = await http.inject({ method: 'POST', url: '/mcp', payload: {} });
    expect(none.statusCode).toBe(401);
    expect(none.headers['www-authenticate']).toBe(
      'Bearer resource_metadata="https://api.superseo.example/.well-known/oauth-protected-resource/mcp", scope="superseo.read"',
    );
    const bad = await call('sseo_at_unknown');
    expect(bad.status).toBe(401);
    expect(bad.challenge).toContain('error="invalid_token"');
  });
});

describe('registration', () => {
  test('is answered with what holds, and keeps the client as not verified', async () => {
    const made = await register('main', { client_name: '  Evil\u202e\u0000 Agent ', scope: 'x' });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      client_id: expect.stringMatching(/^sseo_client_[\w-]{43}$/),
      client_name: 'Evil Agent',
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
    });
    expect(made.body).not.toHaveProperty('client_secret');
  });

  test.each([
    [{ redirect_uris: ['http://agent.example/callback'] }, 'invalid_redirect_uri'],
    [{ redirect_uris: ['javascript:alert(1)'] }, 'invalid_redirect_uri'],
    [{ redirect_uris: [] }, 'invalid_redirect_uri'],
    [{ redirect_uris: undefined }, 'invalid_redirect_uri'],
    [{ client_name: 7 }, 'invalid_client_metadata'],
    [{ grant_types: ['client_credentials'] }, 'invalid_client_metadata'],
  ])('refuses %j', async (body, error) => {
    expect(await register('main', body)).toMatchObject({ status: 400, body: { error } });
  });

  test('refuses a body that is not JSON in the words of the protocol', async () => {
    const response = await oauth.server('main').http.inject({
      method: 'POST',
      url: '/oauth/register',
      headers: { 'content-type': 'application/json' },
      payload: '{',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'invalid_request' });
  });

  test('a client of one server is unknown to the other', async () => {
    const { client_id } = (await register('admin')).body;
    expect((await dana.open(await authorizeUrl({ client_id }))).status).toBe(400);
  });
});

describe('a metadata document', () => {
  test.each([
    ['cannot be read', undefined],
    ['answers 302', { ...documentOf(), status: 302 }],
    ['is not JSON', { ...documentOf(), body: '<html>' }],
    ['names another client', documentOf({ client_id: 'https://agent.example/other.json' })],
    ['has no name', documentOf({ client_name: undefined })],
    ['returns to a plain address', documentOf({ redirect_uris: ['http://agent.example/cb'] })],
    ['holds a secret', documentOf({ client_secret: 'x' })],
    ['wants to prove itself by a key', documentOf({ token_endpoint_auth_method: 'private_key_jwt' })],
  ])('that %s starts no sign-in', async (_words, answer) => {
    const client_id = 'https://agent.example/bad.json';
    documents[client_id] =
      answer === undefined ? undefined : { ...answer, body: answer.body.replace(documentUrl, client_id) };
    const page = await dana.open(await authorizeUrl({ client_id }));
    expect(page.status).toBe(400);
    expect(page.url).toContain('https://api.superseo.example/');
  });
});

describe('a request that is wrong', () => {
  const start = async (changes: Record<string, string | undefined>) => dana.open(await authorizeUrl(changes));

  test.each([
    ['no PKCE', { code_challenge: undefined, code_challenge_method: undefined }, 'invalid_request'],
    ['plain PKCE', { code_challenge_method: 'plain' }, 'invalid_request'],
    ['PKCE with no method', { code_challenge_method: undefined }, 'invalid_request'],
    ['a challenge that is no hash', { code_challenge: 'short' }, 'invalid_request'],
    ['a token in place of a code', { response_type: 'token' }, 'unsupported_response_type'],
    ['no resource', { resource: undefined }, 'invalid_target'],
    ['the other server', { resource: 'https://admin-api.superseo.example/mcp' }, 'invalid_target'],
  ])('with %s goes back to the agent with the reason', async (_words, changes, error) => {
    const back = new URL((await start(changes)).url);
    expect(back.origin).toBe('http://127.0.0.1:53682');
    expect(Object.fromEntries(back.searchParams)).toMatchObject({
      error,
      state: 'state-1',
      iss: 'https://api.superseo.example',
    });
  });

  test('is told to the person alone when the client or the return address is wrong', async () => {
    for (const changes of [
      { client_id: 'nobody' },
      { redirect_uri: undefined },
      { redirect_uri: 'http://127.0.0.1:53682/callbacK' },
      { redirect_uri: 'https://evil.example/callback' },
    ]) {
      const page = await start(changes);
      expect(page.status, JSON.stringify(changes)).toBe(400);
      expect(page.text).toContain('This sign-in cannot go on');
    }
  });

  test('is not sent on to another site before the person has answered', async () => {
    const { client_id } = (await register('main', { redirect_uris: ['https://site.example/cb'] })).body;
    const page = await start({
      client_id,
      redirect_uri: 'https://site.example/cb',
      code_challenge: undefined,
    });
    expect(page.status).toBe(400);
    expect(page.url).toContain('https://api.superseo.example/');
  });

  test('is refused when a parameter is there twice', async () => {
    expect((await dana.open(`${await authorizeUrl()}&redirect_uri=https%3A%2F%2Fevil.example`)).status).toBe(
      400,
    );
  });

  test('takes any port of the local machine', async () => {
    const page = await start({ redirect_uri: 'http://127.0.0.1:1/callback' });
    expect(page.status).toBe(200);
    expect(page.text).toContain('http://127.0.0.1:1/callback');
  });
});

describe('the approval page', () => {
  test('shows who asks, where it returns to, the organization and the levels', async () => {
    const page = await dana.open(await authorizeUrl({ scope: 'superseo.operate' }));
    expect(page.status).toBe(200);
    for (const words of [
      'Example Agent',
      'not verified',
      'anyone can give a client any name',
      callback,
      'Codonic',
      'You are an owner here',
      'Dana Reyes',
      'dana@codonic.dev',
      'Asked a moment ago',
      '30 days, renewing',
      '<b>30 days</b>',
      'renewing while in use',
      '8 hours',
      'then you approve again',
      'Offered because you are an owner.',
      'always stops at <span class="mono">pending_approval</span>',
      'A token for this server and Codonic, and nothing else.',
      'https://app.superseo.example/settings/agent-logins',
      'Invite or remove a member, or change a role.',
    ]) {
      expect(page.text).toContain(words);
    }
    expect(page.levels).toEqual(['read_only', 'operate', 'administer']);
    expect(page.chosen).toBe('operate');
    // Nothing is typed, and nothing runs.
    expect(page.text).not.toMatch(/<script|type="(?:text|password|email)"|<textarea|\son\w+=|style="/i);
    expect(page.text).not.toContain('undefined');
  });

  test('of the admin server says how long a login lasts there, and offers nothing for a role', async () => {
    const page = await oauth.browser('admin', staff.owner.identityId).open(await authorizeUrl({}, 'admin'));
    expect(page.status).toBe(200);
    expect(page.text).toContain('<b>8 hours</b>');
    expect(page.text).toContain('A token for the admin server, and nothing else.');
    expect(page.text).not.toContain('renewing while in use');
    expect(page.text).not.toContain('Offered because');
  });

  test('cannot be framed, and may load and send nothing beyond itself and the client', async () => {
    const { headers } = await dana.open(await authorizeUrl());
    const policy = text(headers['content-security-policy']);
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("form-action 'self' http://127.0.0.1:53682;");
    expect(policy).not.toContain('unsafe');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('same-origin');
    expect(headers['cache-control']).toBe('no-store');
  });

  test('escapes what a client says of itself', async () => {
    const { client_id } = (await register('main', { client_name: '<img src=x onerror=alert(1)>"' })).body;
    const page = await dana.open(await authorizeUrl({ client_id }));
    expect(page.text).toContain('&lt;img src=x onerror=alert(1)&gt;&quot;');
    expect(page.text).not.toContain('<img');
  });

  test.each([
    ['lin', people.lin.identityId, ['read_only', 'operate'], 'read_only'],
    ['sam', people.sam.identityId, ['read_only'], null],
  ])(
    'offers %s nothing above the role, and never chooses the highest',
    async (_name, identityId, levels, chosen) => {
      const page = await oauth
        .browser('main', identityId)
        .open(await authorizeUrl({ scope: 'superseo.administer' }));
      expect(page.levels).toEqual(levels);
      expect(page.chosen).toBe(chosen);
    },
  );

  test('refuses a forged level above the role, on both servers', async () => {
    for (const [browser, level] of [
      [oauth.browser('main', people.sam.identityId), 'operate'],
      [oauth.browser('main', people.lin.identityId), 'administer'],
      [oauth.browser('admin', staff.support.identityId), 'administer'],
      [oauth.browser('admin', staff.owner.identityId), 'operate'],
    ] as const) {
      const page = await browser.open(await authorizeUrl({}, browser.server));
      const answer = await browser.submit(page, { decision: 'approve', level });
      expect(answer.status).toBe(409);
      expect(answer.text).toContain('role="alert"');
      expect((await login(page.fields.request ?? '')).state).toBe('pending');
    }
  });

  test('says so when no level was chosen', async () => {
    const sam = oauth.browser('main', people.sam.identityId);
    const answer = await sam.submit(await sam.open(await authorizeUrl()), { decision: 'approve' });
    expect(answer.text).toContain('Choose how far it may go.');
  });

  test('takes no answer that another page sent', async () => {
    const page = await dana.open(await authorizeUrl());
    for (const origin of ['https://evil.example', 'null', 'https://app.superseo.example']) {
      const answer = await dana.submit(page, { decision: 'approve', level: 'operate' }, { origin });
      expect(answer.status).toBe(403);
    }
    expect((await login(page.fields.request ?? '')).state).toBe('pending');
  });

  test('sends a person who is not signed in to sign in, and back to the same request', async () => {
    for (const server of ['main', 'admin'] as const) {
      const page = await oauth.browser(server, null).open(await authorizeUrl({}, server));
      const at = new URL(page.url);
      expect(`${at.origin}${at.pathname}`).toBe(
        server === 'main' ? 'https://app.superseo.example/sign-in' : 'https://admin.superseo.example/sign-in',
      );
      const next = at.searchParams.get('next') ?? '';
      const who = server === 'main' ? people.dana.identityId : staff.owner.identityId;
      expect((await oauth.browser(server, who).open(next)).status).toBe(200);
    }
  });

  test('a session of the main app is unknown to the admin page', async () => {
    const page = await oauth.browser('admin', people.dana.identityId).open(await authorizeUrl({}, 'admin'));
    expect(page.url).toContain('https://admin.superseo.example/sign-in');
  });

  test('is over after 10 minutes, and after an answer', async () => {
    const page = await dana.open(await authorizeUrl());
    await oauth.app.clock.advance(10 * minute);
    for (const late of [
      await dana.open(page.url),
      await dana.submit(page, { decision: 'approve', level: 'operate' }),
    ]) {
      expect(late.status).toBe(410);
      expect(late.text).toContain('Start again from the agent');
    }
    expect((await dana.open('https://api.superseo.example/oauth/authorize?request=nonsense')).status).toBe(
      410,
    );
    const again = await dana.open(await authorizeUrl());
    await dana.submit(again, { decision: 'deny' });
    expect((await dana.submit(again, { decision: 'approve', level: 'operate' })).status).toBe(410);
  });

  test('a second press of the button gets a code that works, and the first code is gone', async () => {
    const url = await authorizeUrl();
    const clientId = new URL(url).searchParams.get('client_id') ?? '';
    const page = await dana.open(url);
    const press = async () =>
      new URL((await dana.submit(page, { decision: 'approve', level: 'operate' })).url).searchParams.get(
        'code',
      ) ?? '';
    const [first, second] = [await press(), await press()];
    expect((await exchange({ code: first, clientId })).body.error).toBe('invalid_grant');
    expect((await exchange({ code: second, clientId })).status).toBe(200);
    expect((await dana.submit(page, { decision: 'approve', level: 'operate' })).status).toBe(410);
  });

  test('nobody else can answer a request that a person approved', async () => {
    const given = await codeOf();
    const lin = oauth.browser('main', people.lin.identityId);
    expect((await lin.submit(given.page, { decision: 'approve', level: 'operate' })).status).toBe(410);
  });

  test('Administer needs a sign-in of the last 10 minutes, on both servers', async () => {
    for (const [server, who] of [
      ['main', people.dana.identityId],
      ['admin', staff.owner.identityId],
    ] as const) {
      oauth.app.clock.set(start);
      await oauth.app.clock.advance(11 * minute);
      const browser = oauth.browser(server, who);
      const page = await browser.open(await authorizeUrl({}, server));
      expect(page.text).toContain('so this asks you to sign in again first');
      const at = new URL((await browser.submit(page, { decision: 'approve', level: 'administer' })).url);
      expect(at.pathname).toBe('/sign-in');
      expect(at.searchParams.get('fresh')).toBe('1');
      expect((await login(page.fields.request ?? '')).state).toBe('pending');
      const back = await browser.submit(page, { decision: 'approve', level: 'read_only' });
      expect(back.url).toContain('code=');
    }
  });

  test('is drawn at night for whoever has that theme, and always on the admin server', async () => {
    await oauth.app.build.row('gui_prefs', {
      identity_id: people.omar.identityId,
      app: 'app',
      mode: 'simple',
      theme: 'night',
    });
    const omar = oauth.browser('main', people.omar.identityId);
    expect((await omar.open(await authorizeUrl())).text).toContain('data-theme="night"');
    expect((await dana.open(await authorizeUrl())).text).toContain('data-theme="day"');
    const admin = await oauth
      .browser('admin', staff.support.identityId)
      .open(await authorizeUrl({}, 'admin'));
    expect(admin.text).toContain('data-theme="night"');
    expect(admin.text).toContain('>ADMIN<');
    expect(admin.levels).toEqual(['read_only']);
  });

  test('30 a minute from one address, for the page and for the tokens', async () => {
    oauth.app.fakes.rates.stopUntil(new Date(oauth.app.clock.now().getTime() + minute));
    try {
      const page = await dana.open('https://api.superseo.example/oauth/authorize?request=x');
      expect(page.status).toBe(429);
      expect(page.headers['retry-after']).toBeDefined();
      expect((await oauth.token('main', { grant_type: 'refresh_token' })).status).toBe(429);
      expect((await register()).status).toBe(429);
    } finally {
      oauth.app.fakes.rates.stopUntil(null);
    }
  });
});

test('the addresses of one IPv6 network share the limits', async () => {
  const { http } = oauth.server('main');
  for (const [method, url, limit] of [
    ['GET', '/oauth/authorize?request=x', 'agent sign-ins from one network address'],
    ['POST', '/oauth/token', 'token requests from one network address'],
    ['POST', '/oauth/register', 'registrations from one network address'],
  ] as const) {
    for (const host of ['a', '45:1:2:3']) {
      await http.inject({ method, url, headers: { 'x-forwarded-for': `2001:db8:1:9::${host}` } });
      expect(oauth.app.fakes.rates.taken.at(-1)).toMatchObject({ limit, who: '2001:db8:1:9::/64' });
    }
  }
});

test('opening the approval page is no use of the session, and answering it is', async () => {
  const value = 'a session that an agent opens the page with';
  const session = await buildSession(oauth.app.build, value, {
    identity_id: people.dana.identityId,
    current_org_id: codonic.id,
  });
  const cookie = `${sessionCookie('main')}=${value}`;
  const used = async () => (await oauth.app.find('sessions', session.id))?.last_used_at;
  const { http, api } = oauth.server('main');
  await oauth.app.clock.advance(5 * minute);
  const address = new URL(await authorizeUrl());
  const opened = await http.inject({ url: `${address.pathname}${address.search}`, headers: { cookie } });
  const page = await http.inject({ url: String(opened.headers.location), headers: { cookie } });
  expect(page.statusCode).toBe(200);
  expect(await used()).toEqual(start);
  const request = new URL(String(opened.headers.location), api.config.apiOrigin).searchParams.get('request');
  const answered = await http.inject({
    method: 'POST',
    url: '/oauth/authorize',
    headers: {
      cookie,
      origin: api.config.apiOrigin,
      'content-type': 'application/x-www-form-urlencoded',
    },
    payload: new URLSearchParams({ request: request ?? '', decision: 'deny' }).toString(),
  });
  expect(answered.statusCode).toBe(303);
  expect(await used()).toEqual(oauth.app.clock.now());
});

describe('the organization', () => {
  let mira: Browser;
  let alone: Browser;

  beforeAll(async () => {
    const { build } = oauth.app;
    const both = await buildIdentity(build, { name: 'Mira Vale', email: 'mira@codonic.dev' });
    await buildMembership(build, { org_id: codonic.id, identity_id: both.id, role: 'viewer' });
    await buildMembership(build, { org_id: tidewater.id, identity_id: both.id, role: 'admin' });
    const none = await buildIdentity(build, { name: 'Noor', email: 'noor@codonic.dev' });
    for (const { id } of [both, none]) await buildSession(build, sessionOf(id), { identity_id: id });
    mira = oauth.browser('main', both.id);
    alone = oauth.browser('main', none.id);
  });

  test('is picked by the person, and its role decides the levels', async () => {
    const url = await authorizeUrl();
    const first = await mira.open(url);
    expect(first.fields.organization).toBe(codonic.id);
    expect(first.levels).toEqual(['read_only']);
    const other = /href="([^"]*organization=[^"]*)"/.exec(first.text)?.[1]?.replaceAll('&amp;', '&') ?? '';
    const second = await mira.open(other);
    expect(second.fields).toMatchObject({ organization: tidewater.id, request: first.fields.request });
    expect(second.levels).toEqual(['read_only', 'operate', 'administer']);
    const back = new URL((await mira.submit(second, { decision: 'approve', level: 'operate' })).url);
    const { body } = await exchange({
      code: back.searchParams.get('code') ?? '',
      clientId: new URL(url).searchParams.get('client_id') ?? '',
    });
    expect((await call(text(body.access_token))).status).toBe(200);
    expect(await login(first.fields.request ?? '')).toMatchObject({ org_id: tidewater.id, level: 'operate' });
  });

  test('cannot be one the person does not belong to', async () => {
    const page = await dana.open(await authorizeUrl());
    const forged = await dana.submit(page, {
      decision: 'approve',
      level: 'read_only',
      organization: tidewater.id,
    });
    expect(forged.text).toContain('You belong to no organization here');
    expect((await login(page.fields.request ?? '')).state).toBe('pending');
  });

  test('a person with none is told so and can approve nothing, and the client is told', async () => {
    const page = await alone.open(await authorizeUrl());
    expect(page.text).toContain('You belong to no organization here');
    expect(page.levels).toEqual([]);
    const forged = await alone.submit(page, { decision: 'approve', level: 'read_only' });
    expect(forged.url).toContain('https://api.superseo.example/');
    const back = await alone.submit(page, { decision: 'deny' });
    expect(new URL(back.url).searchParams.get('error')).toBe('access_denied');
    expect((await login(page.fields.request ?? '')).state).toBe('refused');
  });
});

describe('the code', () => {
  test('comes with the state and the issuer, and gives one pair of tokens', async () => {
    const given = await codeOf();
    expect(given.back.searchParams.get('state')).toBe('state-1');
    expect(given.back.searchParams.get('iss')).toBe('https://api.superseo.example');
    const { status, body } = await exchange(given);
    expect(status).toBe(200);
    expect(body).toMatchObject({
      access_token: expect.stringMatching(/^sseo_at_[\w-]{43}$/),
      refresh_token: expect.stringMatching(/^sseo_rt_[\w-]{43}$/),
      token_type: 'Bearer',
      expires_in: 900,
    });
  });

  test('and every token is kept as a hash alone', async () => {
    const given = await codeOf();
    const { body } = await exchange(given);
    const kept = JSON.stringify([await login(given.loginId), await tokensOf(given.loginId)]);
    const logged = JSON.stringify([await oauth.app.audit('mcp.login_approve'), await oauth.app.events()]);
    for (const value of [given.code, text(body.access_token), text(body.refresh_token)]) {
      expect(value.length).toBeGreaterThan(40);
      expect(kept).not.toContain(value);
      expect(logged).not.toContain(value);
    }
  });

  test('is good for 60 seconds', async () => {
    const given = await codeOf();
    await oauth.app.clock.advance(minute);
    expect(await exchange(given)).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
  });

  test('needs the same client, return address, verifier and server', async () => {
    const given = await codeOf();
    const other = (await register()).body.client_id ?? '';
    for (const [changes, error] of [
      [{ client_id: other }, 'invalid_grant'],
      [{ client_id: 'nobody' }, 'invalid_client'],
      [{ redirect_uri: 'http://127.0.0.1:53683/callback' }, 'invalid_grant'],
      [{ code_verifier: 'w'.repeat(50) }, 'invalid_grant'],
      [{ code_verifier: challenge }, 'invalid_grant'],
      [{ code_verifier: '' }, 'invalid_request'],
      [{ resource: 'https://admin-api.superseo.example/mcp' }, 'invalid_target'],
      [{ grant_type: 'password' }, 'unsupported_grant_type'],
    ] as const) {
      expect((await exchange(given, changes)).body.error, JSON.stringify(changes)).toBe(error);
    }
    expect((await exchange(given)).status).toBe(200);
  });

  test('used twice is refused, and the tokens it gave are ended', async () => {
    const given = await codeOf();
    const { body } = await exchange(given);
    expect((await call(text(body.access_token))).status).toBe(200);
    expect((await exchange(given)).body.error).toBe('invalid_grant');
    expect(await login(given.loginId)).toMatchObject({
      state: 'ended',
      ended_reason: 'code_reuse',
      ended_by: null,
    });
    expect((await call(text(body.access_token))).status).toBe(401);
    expect((await refreshWith(text(body.refresh_token), given.clientId)).body.error).toBe('invalid_grant');
    expect((await oauth.app.events()).at(-1)).toMatchObject({
      name: 'login.ended',
      record_id: given.loginId,
      caller_kind: 'job',
    });
  });

  test('two exchanges at once give one pair at most', async () => {
    const given = await codeOf();
    const answers = await Promise.all([exchange(given), exchange(given)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
    expect((await login(given.loginId)).state).toBe('ended');
  });

  test('is refused with a field given twice', async () => {
    const answer = await oauth.token('main', 'grant_type=authorization_code&code=a&code=b&client_id=x');
    expect(answer).toMatchObject({ status: 400, body: { error: 'invalid_request' } });
  });
});

describe('tokens', () => {
  test('a token of one server is unknown to the other', async () => {
    const main = await exchange(await codeOf());
    const admin = await exchange(
      await codeOf(oauth.browser('admin', staff.owner.identityId), 'read_only'),
      {},
      'admin',
    );
    expect(text(admin.body.access_token)).toMatch(/^sseoadm_at_/);
    expect((await call(text(main.body.access_token), 'main')).status).toBe(200);
    expect((await call(text(admin.body.access_token), 'admin')).status).toBe(200);
    expect((await call(text(main.body.access_token), 'admin')).status).toBe(401);
    expect((await call(text(admin.body.access_token), 'main')).status).toBe(401);
  });

  test('a refresh token of one server is unknown to the other', async () => {
    const given = await codeOf();
    const { body } = await exchange(given);
    const client = (await register('admin')).body.client_id ?? '';
    expect((await refreshWith(text(body.refresh_token), client, 'admin')).body.error).toBe('invalid_grant');
    expect((await login(given.loginId)).state).toBe('active');
  });

  test('a refresh token opens nothing, and an access token refreshes nothing', async () => {
    const given = await codeOf();
    const { body } = await exchange(given);
    expect((await call(text(body.refresh_token))).status).toBe(401);
    expect((await refreshWith(text(body.access_token), given.clientId)).body.error).toBe('invalid_grant');
  });

  test('an access token lasts 15 minutes, and the agent refreshes it by itself', async () => {
    const agent = oauth.agent(dana, { decision: 'approve', level: 'operate' });
    const first = (await agent.signIn()).access_token;
    await oauth.app.clock.advance(15 * minute);
    expect((await call(first)).status).toBe(401);
    await agent.callTool('whoami');
    expect(agent.opened).toHaveLength(1);
    expect(agent.tokens?.access_token).not.toBe(first);
  });

  test('every refresh renews a login of Operate for 30 days', async () => {
    const given = await codeOf();
    let { body } = await exchange(given);
    for (const _round of [1, 2, 3]) {
      await oauth.app.clock.advance(29 * day);
      ({ body } = await refreshWith(text(body.refresh_token), given.clientId));
      expect(body.expires_in).toBe(900);
      expect((await login(given.loginId)).expires_at).toEqual(
        new Date(oauth.app.clock.now().getTime() + 30 * day),
      );
    }
    await oauth.app.clock.advance(30 * day);
    expect((await refreshWith(text(body.refresh_token), given.clientId)).body.error).toBe('invalid_grant');
  });

  test('Administer ends 8 hours after the approval, whatever is refreshed', async () => {
    const given = await codeOf(dana, 'administer');
    let { body } = await exchange(given);
    const ends = new Date(start.getTime() + 8 * hour);
    await oauth.app.clock.advance(8 * hour - 5 * minute);
    ({ body } = await refreshWith(text(body.refresh_token), given.clientId));
    expect(body.expires_in).toBe(300);
    expect(await login(given.loginId)).toMatchObject({ expires_at: ends, renewed_at: null });
    await oauth.app.clock.advance(5 * minute);
    expect((await call(text(body.access_token))).status).toBe(401);
    expect((await refreshWith(text(body.refresh_token), given.clientId)).body.error).toBe('invalid_grant');
  });

  test('a refresh token used twice ends the login at once, with every token, and is a security event', async () => {
    const given = await codeOf();
    const first = (await exchange(given)).body;
    const second = (await refreshWith(text(first.refresh_token), given.clientId)).body;
    expect((await call(text(second.access_token))).status).toBe(200);
    expect((await refreshWith(text(first.refresh_token), given.clientId)).body.error).toBe('invalid_grant');
    for (const token of [first.access_token, second.access_token]) {
      expect((await call(text(token))).status).toBe(401);
    }
    expect((await refreshWith(text(second.refresh_token), given.clientId)).body.error).toBe('invalid_grant');
    expect(await login(given.loginId)).toMatchObject({ state: 'ended', ended_reason: 'token_reuse' });
    expect((await tokensOf(given.loginId)).every((token) => token.state === 'revoked')).toBe(true);
    expect(await securityEvents(given.loginId)).toMatchObject([
      { kind: 'refresh_token_reuse', org_id: codonic.id, identity_id: people.dana.identityId },
    ]);
    expect((await oauth.app.audit('mcp.login_end')).at(-1)).toMatchObject({
      record_id: given.loginId,
      caller_kind: 'job',
      details: { ended_reason: 'token_reuse' },
    });
  });

  test('the same on the admin server', async () => {
    const given = await codeOf(oauth.browser('admin', staff.owner.identityId), 'read_only');
    const { body } = await exchange(given, {}, 'admin');
    await refreshWith(text(body.refresh_token), given.clientId, 'admin');
    await refreshWith(text(body.refresh_token), given.clientId, 'admin');
    expect(await login(given.loginId)).toMatchObject({ state: 'ended', ended_reason: 'token_reuse' });
    expect(await securityEvents(given.loginId)).toMatchObject([{ org_id: null }]);
  });

  test('two refreshes at once count as a token used twice', async () => {
    const given = await codeOf();
    const { body } = await exchange(given);
    const answers = await Promise.all(
      [1, 2].map(() => refreshWith(text(body.refresh_token), given.clientId)),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
    expect((await login(given.loginId)).state).toBe('ended');
  });

  test('a refresh for another client, or for more than was approved, is refused and ends nothing', async () => {
    const given = await codeOf();
    const { body } = await exchange(given);
    const other = (await register()).body.client_id ?? '';
    expect((await refreshWith(text(body.refresh_token), other)).body.error).toBe('invalid_grant');
    const more = await oauth.token('main', {
      grant_type: 'refresh_token',
      refresh_token: text(body.refresh_token),
      client_id: given.clientId,
      scope: 'superseo.administer',
    });
    expect(more.body.error).toBe('invalid_scope');
    expect((await refreshWith(text(body.refresh_token), given.clientId)).status).toBe(200);
  });

  test('a page of another site cannot call with one', async () => {
    const { body } = await exchange(await codeOf());
    const token = text(body.access_token);
    expect((await call(token, 'main', { origin: 'https://evil.example' })).status).toBe(403);
    expect((await call(token, 'main', { origin: 'https://app.superseo.example' })).status).toBe(200);
  });

  test('its use is kept, for the person to read', async () => {
    const given = await codeOf();
    const { body } = await exchange(given);
    await call(text(body.access_token));
    expect((await login(given.loginId)).last_used_at).toEqual(oauth.app.clock.now());
  });
});

describe('what holds from the next call', () => {
  const whoami = async (agent: ReturnType<OauthTest['agent']>) =>
    (await agent.callTool('whoami')).structuredContent;
  const change = (values: Record<string, string>) =>
    oauth.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('memberships').set(values).where('id', '=', people.omar.membershipId).execute(),
    );

  test('a lowered role lowers the level', async () => {
    const agent = oauth.agent(oauth.browser('main', people.omar.identityId), {
      decision: 'approve',
      level: 'administer',
    });
    expect(await whoami(agent)).toMatchObject({ level: 'administer' });
    try {
      await change({ role: 'viewer' });
      expect(await whoami(agent)).toMatchObject({ level: 'read_only' });
    } finally {
      await change({ role: 'admin' });
    }
  });

  test('an ended login, which the person or an admin ends', async () => {
    const mine = await codeOf(oauth.browser('main', people.lin.identityId));
    const { body } = await exchange(mine);
    const end = { login_id: mine.loginId };
    expect((await oauth.app.as.viewer.refused('mcp.login_end' as never, end as never)).reason).toBe(
      'not_found',
    );
    expect((await oauth.app.other.refused('mcp.login_end' as never, end as never)).reason).toBe('not_found');
    await oauth.app.as.admin.ok('mcp.login_end' as never, end as never);
    expect((await call(text(body.access_token))).status).toBe(401);
    expect((await refreshWith(text(body.refresh_token), mine.clientId)).body.error).toBe('invalid_grant');
    expect(await login(mine.loginId)).toMatchObject({
      ended_reason: 'by_admin',
      ended_by: people.omar.identityId,
    });

    const own = await codeOf(oauth.browser('main', people.lin.identityId));
    await oauth.app.as.member.ok('mcp.login_end' as never, { login_id: own.loginId } as never);
    expect(await login(own.loginId)).toMatchObject({ ended_reason: 'by_person' });
    expect((await exchange(own)).body.error).toBe('invalid_grant');
  });

  test('on the admin server the owner ends anyone’s login, and nobody else does', async () => {
    const theirs = await codeOf(oauth.browser('admin', staff.support.identityId), 'read_only');
    const end = { login_id: theirs.loginId } as never;
    expect((await oauth.app.staff.admin.refused('mcp.login_end', end)).reason).toBe('not_found');
    await oauth.app.staff.owner.ok('mcp.login_end', end);
    expect((await login(theirs.loginId)).state).toBe('ended');
  });
});

describe('an agent of an admin', () => {
  const theirs = async () => {
    const { loginId } = await codeOf(dana);
    const token = await buildApiToken(oauth.app.build, `theirs ${loginId}`, {
      org_id: codonic.id,
      identity_id: people.dana.identityId,
      kind: 'script',
      label: 'Nightly',
    });
    return { login_id: loginId, token_id: token.id };
  };

  test.each([
    ['a login', 'access'],
    ['an API token', 'script'],
  ] as const)('through %s ends what another person holds at Administer alone', async (_name, kind) => {
    const { build } = oauth.app;
    const agentAt = async (
      level: 'operate' | 'administer',
      who: (typeof people)['omar' | 'lin'] = people.omar,
    ) => {
      const about = { org_id: codonic.id, identity_id: who.identityId, level };
      const value = `${kind} of ${who.name} at ${level}`;
      if (kind === 'script') await buildApiToken(build, value, { ...about, kind, label: value });
      else {
        const client = await buildMcpClient(build);
        const { id } = await buildLogin(build, { ...about, client_id: client.id });
        await buildApiToken(build, value, { ...about, login_id: id });
      }
      const caller = await oauth.app.main.api.identify({ kind: 'token', value });
      return oauth.app.caller(caller as typeof caller & { server: 'main' });
    };
    const { login_id, token_id } = await theirs();
    const operate = await agentAt('operate');
    const wants = { reason: 'level', needs: 'administer' };
    expect(await operate.refused('mcp.login_end', { login_id })).toMatchObject(wants);
    expect(await operate.refused('mcp.token_revoke', { token_id })).toMatchObject(wants);
    expect((await login(login_id)).state).toBe('active');
    expect((await oauth.app.find('api_tokens', token_id))?.state).toBe('active');
    // A member's agent is not told that they are there, and Omar's own are his at Operate too.
    const member = await agentAt('operate', people.lin);
    expect((await member.refused('mcp.login_end', { login_id })).reason).toBe('not_found');
    const own = await codeOf(oauth.browser('main', people.omar.identityId));
    await operate.ok('mcp.login_end', { login_id: own.loginId });

    const administer = await agentAt('administer');
    await administer.ok('mcp.login_end', { login_id });
    await administer.ok('mcp.token_revoke', { token_id });
    expect((await login(login_id)).state).toBe('ended');
    expect((await oauth.app.find('api_tokens', token_id))?.state).toBe('revoked');
  });
});

describe('what no agent does', () => {
  test('approve or refuse a login, or make a token, at any level', async () => {
    const page = await dana.open(await authorizeUrl());
    const login_id = page.fields.request ?? '';
    for (const [name, input] of [
      ['mcp.login_approve', { login_id, level: 'read_only' }],
      ['mcp.login_refuse', { login_id }],
      ['mcp.token_create', { label: 'x', level: 'read_only', expires_in_days: 1 }],
    ] as const) {
      const refusal = await oauth.app.agent.administer.refused(name, input as never);
      expect(refusal.reason, name).toBe('never');
    }
  });
});

describe('an API token', () => {
  const make = (input: Record<string, unknown>, who: 'owner' | 'member' | 'viewer' = 'owner') =>
    oauth.app.as[who].call(
      'mcp.token_create' as never,
      {
        label: 'Nightly export',
        level: 'operate',
        expires_in_days: 90,
        ...input,
      } as never,
    ) as unknown as Promise<{
      status: string;
      refusal?: { reason: string; field?: string };
      data?: { id: string; token?: string; expires_at: string };
    }>;

  test('is shown once, kept as a hash, and good at the endpoint until it is revoked', async () => {
    const made = await make({});
    const { id = '', token = '', expires_at } = made.data ?? {};
    expect(token).toMatch(/^sseo_pat_[\w-]{43}$/);
    expect(expires_at).toBe(new Date(start.getTime() + 90 * day).toISOString());
    const kept = await oauth.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('idempotency_keys').selectAll().where('operation', '=', 'mcp.token_create').execute(),
    );
    const row = await oauth.app.find('api_tokens', id);
    expect(row).toMatchObject({
      kind: 'script',
      login_id: null,
      org_id: codonic.id,
      label: 'Nightly export',
    });
    expect(JSON.stringify([kept, row, await oauth.app.audit('mcp.token_create')])).not.toContain(token);
    expect((await call(token)).status).toBe(200);
    expect((await call(token, 'admin')).status).toBe(401);

    const revoke = { token_id: id } as never;
    expect((await oauth.app.as.member.refused('mcp.token_revoke' as never, revoke)).reason).toBe('not_found');
    await oauth.app.as.owner.ok('mcp.token_revoke' as never, revoke);
    expect((await call(token)).status).toBe(401);
    expect((await oauth.app.as.owner.refused('mcp.token_revoke' as never, revoke)).reason).toBe('state');
  });

  test('has a level no higher than the role, and at most 90 days', async () => {
    expect((await make({ level: 'administer' }, 'member')).refusal?.reason).toBe('role');
    expect((await make({ level: 'operate' }, 'viewer')).refusal?.reason).toBe('role');
    for (const expires_in_days of [0, 91]) {
      expect((await make({ expires_in_days })).refusal).toMatchObject({
        reason: 'invalid',
        field: 'expires_in_days',
      });
    }
    expect((await make({ label: ' ' })).refusal).toMatchObject({ field: 'label' });
  });

  test('ends when its time is up', async () => {
    const { data } = await make({ expires_in_days: 1 });
    await oauth.app.clock.advance(day - 1);
    expect((await call(data?.token ?? '')).status).toBe(200);
    await oauth.app.clock.advance(1);
    expect((await call(data?.token ?? '')).status).toBe(401);
  });

  test('needs a sign-in of the last 10 minutes', async () => {
    await oauth.app.clock.advance(11 * minute);
    expect((await make({})).refusal?.reason).toBe('expired');
  });
});

test('MCP=off refuses every call and ends no login', async () => {
  const off = await createOauthTest({ environment: { MCP: 'off' } });
  try {
    const browser = off.browser('main', people.dana.identityId);
    const agent = off.agent(browser, { decision: 'approve', level: 'operate' });
    await expect(agent.request('tools/list')).rejects.toMatchObject({ status: 503 });
    const active = await off.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('mcp_logins').select('id').where('state', '!=', 'active').execute(),
    );
    expect(active).toEqual([]);
  } finally {
    await off.close();
  }
});

test('with the real state machines: approved, refused, and ended when a token comes back', async () => {
  const real = await createOauthTest();
  try {
    for (const person of [
      real.browser('main', people.dana.identityId),
      real.browser('admin', staff.owner.identityId),
    ]) {
      const agent = real.agent(person, { decision: 'approve', level: 'read_only' });
      const first = await agent.signIn();
      await agent.refresh();
      await expect(agent.refresh(first.refresh_token)).rejects.toMatchObject({ code: 'invalid_grant' });
      await expect(real.agent(person, { decision: 'deny' }).signIn()).rejects.toMatchObject({
        code: 'access_denied',
      });
      const events = await real.app.events(person.server === 'main' ? codonic.id : null);
      expect(events.map(({ name }) => name)).toEqual(['login.approved', 'login.ended', 'login.refused']);
    }
  } finally {
    await real.close();
  }
});
