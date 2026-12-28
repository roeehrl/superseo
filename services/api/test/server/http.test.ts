/** What the server demands of a request, and what it says to a browser: chapter 24 sections 3 to 5. */
import { codonic, createTestApp, people, staff, type TestApp } from '@superseo/api/testing';
import { buildApiToken, buildSession } from '@superseo/testing/builders/access';
import { sessionOf, tokenOf } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const origin = 'https://app.superseo.example';
const cookie = `__Host-superseo_session=${sessionOf(people.dana.identityId)}`;
const change = { input: { time_zone: 'UTC' }, idempotency_key: 'key-http-0001' };
const post = (headers: Record<string, string>, payload: object = change) =>
  app.main.http.inject({ method: 'POST', url: '/v1/settings/update', headers, payload });
const get = (headers: Record<string, string>, url = '/v1/settings/get') =>
  app.main.http.inject({ method: 'GET', url, headers });

describe('a request with the cookie', () => {
  test('changes something only from the app itself', async () => {
    expect((await post({ cookie, origin, 'x-superseo-app': '1' })).statusCode).toBe(200);
    for (const headers of [
      { cookie },
      { cookie, origin },
      { cookie, 'x-superseo-app': '1' },
      { cookie, origin: 'https://evil.example', 'x-superseo-app': '1' },
      { cookie, origin: 'https://admin.superseo.example', 'x-superseo-app': '1' },
    ] as Record<string, string>[]) {
      const response = await post(headers);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        status: 'refused',
        refusal: { reason: 'invalid', field: 'origin' },
      });
    }
  });

  test('may read without the header, and not from another origin', async () => {
    expect((await get({ cookie })).statusCode).toBe(200);
    expect((await get({ cookie, origin: 'https://evil.example' })).statusCode).toBe(400);
  });

  test('without a session is refused as `expired`, with 401', async () => {
    for (const headers of [{}, { cookie: '__Host-superseo_session=nobody' }] as Record<string, string>[]) {
      const response = await get(headers);
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ refusal: { reason: 'expired', next: { screen: 'SignIn' } } });
    }
  });

  test('of the main app is nobody on the admin server', async () => {
    const value = sessionOf(people.dana.identityId);
    for (const name of ['__Host-superseo_admin_session', '__Host-superseo_session']) {
      const response = await app.admin.http.inject({
        url: '/v1/kill/list',
        headers: { cookie: `${name}=${value}` },
      });
      expect(response.statusCode).toBe(401);
    }
  });
});

describe('a bearer', () => {
  test('is good for a phone and a script, and a connector goes to /mcp', async () => {
    await buildSession(app.build, 'phone-value', {
      identity_id: people.lin.identityId,
      kind: 'phone',
      current_org_id: codonic.id,
    });
    expect((await get({ authorization: 'Bearer phone-value' })).statusCode).toBe(200);
    await buildApiToken(app.build, 'script-value', {
      identity_id: people.dana.identityId,
      org_id: codonic.id,
      kind: 'script',
      label: 'A nightly script',
      level: 'read_only',
    });
    expect((await get({ authorization: 'Bearer script-value' })).statusCode).toBe(200);
    expect((await post({ authorization: 'Bearer script-value' })).json()).toMatchObject({
      refusal: { reason: 'level', needs: 'administer' },
    });
    const connector = tokenOf(people.dana.identityId, 'administer');
    expect((await get({ authorization: `Bearer ${connector}` })).statusCode).toBe(401);
    // A browser's session is no bearer, and a token is no session.
    await buildSession(app.build, 'browser-value', { identity_id: people.lin.identityId });
    expect((await get({ authorization: 'Bearer browser-value' })).statusCode).toBe(401);
    expect((await get({ cookie: '__Host-superseo_session=script-value' })).statusCode).toBe(401);
  });
});

describe('what holds for the next request', () => {
  test('a role that changed, a member removed, an account disabled', async () => {
    const as = (set: object) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('memberships').set(set).where('id', '=', people.omar.membershipId).execute(),
      );
    await app.as.admin.ok('settings.update', { time_zone: 'UTC' });
    await as({ role: 'viewer' });
    expect((await app.as.admin.refused('settings.update', { time_zone: 'UTC' })).reason).toBe('role');
    await as({ state: 'removed', removed_at: app.clock.now() });
    expect((await app.as.admin.refused('settings.get', {})).reason).toBe('role');
    await as({ role: 'admin', state: 'active', removed_at: null });

    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('identities')
        .set({ state: 'disabled', disabled_at: app.clock.now() })
        .where('id', '=', people.lin.identityId)
        .execute(),
    );
    expect((await app.as.member.refused('settings.get', {})).reason).toBe('expired');
  });

  test("an agent's level is cut to what the person's role can hold", async () => {
    const identify = () =>
      app.main.api.identify({ kind: 'token', value: tokenOf(people.dana.identityId, 'administer') });
    const role = (value: string) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('memberships')
          .set({ role: value })
          .where('id', '=', people.dana.membershipId)
          .execute(),
      );
    expect(await identify()).toMatchObject({ level: 'administer', role: 'owner' });
    await role('member');
    expect(await identify()).toMatchObject({ level: 'operate', role: 'member' });
    await role('owner');
  });

  test('a session that stood unused for 14 days, and one of the admin app for an hour', async () => {
    const at = app.clock.now();
    await app.staff.owner.ok('kill.list', {});
    await app.clock.advance(61 * 60_000);
    expect((await app.staff.owner.refused('kill.list', {})).reason).toBe('expired');
    await app.as.owner.ok('settings.get', {});
    await app.clock.advance(15 * 86_400_000);
    expect((await app.as.owner.refused('settings.get', {})).reason).toBe('expired');
    app.clock.set(at);
  });
});

describe('the headers', () => {
  test('are on every answer, and the app alone may read across origins', async () => {
    for (const url of ['/healthz', '/v1/settings/get', '/nowhere']) {
      const { headers } = await get({ origin }, url);
      expect(headers).toMatchObject({
        'strict-transport-security': expect.stringContaining('max-age'),
        'x-content-type-options': 'nosniff',
        'content-security-policy': expect.stringContaining("default-src 'none'"),
        'referrer-policy': 'no-referrer',
        'cache-control': 'no-store',
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
      });
      const foreign = await get({ origin: 'https://evil.example' }, url);
      expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  test('a preflight of the app is answered, one of another origin gives nothing', async () => {
    const ask = (from: string) =>
      app.main.http.inject({
        method: 'OPTIONS',
        url: '/v1/settings/update',
        headers: { origin: from, 'access-control-request-method': 'POST' },
      });
    const own = await ask(origin);
    expect(own.statusCode).toBe(204);
    expect(own.headers['access-control-allow-headers']).toContain('x-superseo-app');
    expect(own.headers['access-control-allow-headers']).toContain('x-superseo-background');
    expect((await ask('https://evil.example')).headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('the server', () => {
  test('says how it is', async () => {
    expect((await get({}, '/healthz')).json()).toEqual({ status: 'ok' });
    expect((await get({}, '/readyz')).json()).toEqual({ database: true, redis: true });
    expect((await get({}, '/version')).json()).toEqual({ release: 'test', server: 'main' });
    const document = (await get({}, '/v1/openapi.json')).json();
    expect(document.paths['/v1/settings/get'].get.operationId).toBe('settings.get');
    expect(document.paths['/v1/kill/outbound']).toBeUndefined();
  });

  test('has nothing of the other server', async () => {
    const headers = { cookie, origin, 'x-superseo-app': '1' };
    const response = await app.main.http.inject({
      method: 'POST',
      url: '/v1/kill/outbound',
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ status: 'refused', refusal: { reason: 'not_found' } });
  });

  test('refuses a body that is no JSON, or has a field it does not know', async () => {
    const headers = { cookie, origin, 'x-superseo-app': '1' };
    const broken = await app.main.http.inject({
      method: 'POST',
      url: '/v1/settings/update',
      headers: { ...headers, 'content-type': 'application/json' },
      payload: '{',
    });
    expect(broken.statusCode).toBe(400);
    expect(broken.json()).toMatchObject({ refusal: { reason: 'invalid' } });
    expect((await post(headers, { ...change, more: 1 })).json()).toMatchObject({
      refusal: { field: 'more' },
    });
  });
});

describe('"View as"', () => {
  test('is reading only until writing is turned on, inside its one organization', async () => {
    const session = await app.build.row('support_sessions', {
      org_id: codonic.id,
      identity_id: staff.owner.identityId,
      reason: 'A ticket',
      org_name: 'Codonic',
      reads_as_role: 'viewer',
      started_at: app.build.at(),
      ends_at: app.build.at(1_800_000),
    });
    const identify = () =>
      app.admin.api.identify(
        { kind: 'session', value: sessionOf(staff.owner.identityId) },
        { supportSessionId: session.id },
      );
    expect(await identify()).toMatchObject({ kind: 'support', orgId: codonic.id, mayWrite: false });
    const caller = await identify();
    const input = { org_id: codonic.id, on: true, reason: 'A test' };
    expect(
      await app.admin.api.pipeline.call({
        operation: 'kill.org_agents',
        input,
        caller,
        confirm: true,
        idempotencyKey: 'key-support-1',
      }),
    ).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
    await app.clock.advance(3_600_000);
    await expect(identify()).rejects.toThrow();
  });
});
