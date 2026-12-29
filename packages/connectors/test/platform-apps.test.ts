/** The platform's own apps: what each one's credential is made of, how it is tried, and how much of its quota is used. */
import { generateKeyPairSync } from 'node:crypto';
import { quotaUseSchema } from '@superseo/api-contract/ops/admin/connector';
import { type Build, createBuild } from '@superseo/testing/builders/build';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { codonic, tidewater } from '@superseo/testing/world';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { CheckedApp } from '../src/core/adapter.ts';
import { loadConnectors } from '../src/core/load.ts';
import { missingParts } from '../src/core/platform-app.ts';
import { nextUtcMidnight } from '../src/core/use.ts';
import { madeSecret, product } from './nimerpay.recordings.ts';
import { app, createSetting, type Respond, type Setting, status } from './setting.ts';

const all = await loadConnectors();
let setting: Setting;
let build: Build;
beforeAll(async () => {
  setting = await createSetting(all);
  build = createBuild(setting.database.owner, setting.clock);
});
afterAll(() => setting.database.drop());
beforeEach(() => setting.apps.clear());

const organizations = [codonic.id, tidewater.id];
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
});

async function check(provider: string, credential: unknown, answers: Respond, more: object = {}, host = '') {
  const text = typeof credential === 'string' ? credential : JSON.stringify(credential);
  setting.apps.set(`${provider}@${host}`, app(text, more));
  setting.provider(answers);
  const opened = await setting.inOrg((call) => setting.host.openApp(call, { provider, host }));
  if (opened === null) throw new Error('There is nothing to check');
  const checked = await setting.drive(setting.host.checkApp(opened, { organizations }));
  for (const quota of checked.quotas) quotaUseSchema.parse(quota);
  expect(JSON.stringify(checked)).not.toContain('marker-');
  return checked;
}
const good = { health: 'answering', detail: null } as const;
const quota = (checked: CheckedApp, name: string) => checked.quotas.find((one) => one.name === name);
const client = { client_id: 'the-client', client_secret: 'marker-client-secret' };
const asked = () => setting.asked.map(({ method, url }) => `${method} ${url.split('?')[0]}`);

describe('what an app is made of', () => {
  test('every app that an adapter uses says it, and all that use one app say the same', () => {
    const withApp = all.filter((connector) => connector.app !== undefined);
    expect(withApp.filter(({ platform_app }) => platform_app === undefined)).toEqual([]);
    for (const { app: key, platform_app } of withApp) {
      expect(withApp.find((one) => one.app === key)?.platform_app).toBe(platform_app);
      expect(platform_app?.key).toBe(key);
    }
    expect([...new Set(withApp.map((connector) => connector.app))].sort()).toEqual([
      'github',
      'google',
      'linkedin',
      'mastodon',
      'nimerpay',
      'product_hunt',
      'stack_exchange',
      'store_rank_vendor',
      'threads',
      'web_search',
    ]);
  });

  test('one text is taken where the app takes one, and else the parts that are needed', () => {
    const of = (key: string) => {
      const found = all.find((connector) => connector.app === key)?.platform_app;
      if (found?.credential == null) throw new Error(key);
      return found.credential;
    };
    expect(missingParts(of('stack_exchange'), { secret: 'a key' })).toEqual([]);
    expect(missingParts(of('store_rank_vendor'), { secret: 'no password' })).toEqual(['login', 'password']);
    expect(missingParts(of('store_rank_vendor'), { secret: 'login:password' })).toEqual([]);
    expect(missingParts(of('google'), { client_id: 'a', client_secret: '' })).toEqual(['client_secret']);
    expect(missingParts(of('github'), client)).toEqual(['slug', 'private_key']);
  });

  test('there is nothing to check without a credential, switched off, or where no adapter reads it', async () => {
    const open = (provider: string) => setting.inOrg((call) => setting.host.openApp(call, { provider }));
    expect(await open('google')).toBeNull();
    setting.apps.set('google@', app(JSON.stringify(client), { is_enabled: false }));
    expect(await open('google')).toBeNull();
    setting.apps.set('google@', app(JSON.stringify(client), { credential: null }));
    expect(await open('google')).toBeNull();
    setting.apps.set('mail@', app('a key'));
    expect(await open('mail')).toBeNull();
  });
});

describe('a service that the platform runs itself', () => {
  const answers = (results: object[], unresponsive_engines: string[][]) => () => ({
    query: 'wikipedia',
    results,
    unresponsive_engines,
  });
  const look = async (respond: Respond) => {
    setting.apps.set('web_search@', app('', { credential: null }));
    setting.provider(respond);
    const opened = await setting.inOrg((call) => setting.host.openApp(call, { provider: 'web_search' }));
    if (opened === null) throw new Error('There is nothing to check');
    return setting.drive(setting.host.checkApp(opened, { organizations }));
  };

  test('is checked with no credential, and counts the searches of a day', async () => {
    const result = { url: 'https://a.example/', title: 'A', content: null };
    const checked = await look(answers([result], [['qwant', 'CAPTCHA']]));
    expect(checked).toMatchObject({
      health: 'answering',
      detail: 'It answers. These engines behind it did not: qwant (CAPTCHA)',
      quotas: [{ name: 'Web search', unit: 'requests today across all organizations', used: 0, limit: null }],
    });
    expect(asked()).toEqual(['GET http://searxng:8080/search']);
  });

  test('fails when no engine behind it answers, and when it is down', async () => {
    expect(await look(answers([], [['qwant', 'CAPTCHA']]))).toMatchObject({
      health: 'failing',
      detail: 'No search engine behind web search answered: qwant (CAPTCHA)',
    });
    const down = await look(() => {
      throw Object.assign(new TypeError('connect ECONNREFUSED searxng:8080'), { code: 'ECONNREFUSED' });
    });
    expect(down).toMatchObject({ health: 'failing', detail: 'Web search cannot be reached (ECONNREFUSED)' });
  });

  test('is not checked while it is switched off', async () => {
    setting.apps.set('web_search@', app('', { credential: null, is_enabled: false }));
    expect(await setting.inOrg((call) => setting.host.openApp(call, { provider: 'web_search' }))).toBeNull();
  });
});

describe('the check', () => {
  const google: Respond = ({ url, body }) => {
    if (url.endsWith('/token')) {
      return body.includes('marker-wrong')
        ? status(401, { error: 'invalid_client' })
        : status(400, { error: 'invalid_grant', error_description: 'Bad Request' });
    }
    return status(404, { error: { code: 404, message: 'No record', status: 'NOT_FOUND' } });
  };

  test('Google knows the client when it refuses the grant alone, and the key when there is no record', async () => {
    expect(await check('google', { ...client, api_key: 'marker-key' }, google)).toMatchObject(good);
    expect(asked()).toEqual([
      'POST https://oauth2.googleapis.com/token',
      'POST https://chromeuxreport.googleapis.com/v1/records:queryRecord',
    ]);
    expect(await check('google', client, google)).toMatchObject(good);
    expect(asked()).toEqual(['POST https://oauth2.googleapis.com/token']);
    expect((await check('google', { ...client, client_secret: 'marker-wrong' }, google)).health).toBe(
      'failing',
    );
    const badKey: Respond = (request) =>
      request.url.endsWith('/token')
        ? google(request)
        : status(400, {
            error: {
              code: 400,
              message: 'API key not valid',
              status: 'INVALID_ARGUMENT',
              details: [{ reason: 'API_KEY_INVALID' }],
            },
          });
    const failed = await check('google', { ...client, api_key: 'marker-key' }, badKey);
    expect(failed.health).toBe('failing');
    expect(failed.detail).toMatch(/^The client is taken, and the API key is not/);
  });

  test('a credential that lacks a part is refused before anybody is asked', async () => {
    const checked = await check('github', client, () => ({}));
    expect(checked).toMatchObject({
      health: 'failing',
      detail: 'The credential lacks these parts: slug, private_key',
    });
    expect(setting.asked).toEqual([]);
  });

  test('GitHub knows the App by its key, its name and its client', async () => {
    const credential = { ...client, slug: 'superseo', private_key: privateKey };
    const answers =
      (slug: string, code: number): Respond =>
      ({ url }) =>
        url.endsWith('/app') ? { slug } : status(code, { message: 'As it is' });
    expect(await check('github', credential, answers('superseo', 404))).toMatchObject(good);
    expect(asked()).toEqual([
      'GET https://api.github.com/app',
      'POST https://api.github.com/applications/the-client/token',
    ]);
    expect((await check('github', credential, answers('superseo', 401))).health).toBe('failing');
    const other = await check('github', credential, answers('another', 404));
    expect(other.detail).toBe('This key is that of the App another, and the credential names superseo');
  });

  test('LinkedIn answers a token that it never gave, once it has taken the client', async () => {
    expect(await check('linkedin', client, () => ({ active: false }))).toMatchObject(good);
    const token = () =>
      status(400, { error: 'invalid_request', error_description: 'The token is malformed' });
    expect(await check('linkedin', client, token)).toMatchObject(good);
    const id = () => status(400, { error: 'invalid_request', error_description: 'Invalid client id' });
    expect((await check('linkedin', client, id)).health).toBe('failing');
    expect((await check('linkedin', client, () => status(401, { error: 'invalid_client' }))).health).toBe(
      'failing',
    );
  });

  test('Threads takes the token of the app itself', async () => {
    expect(await check('threads', client, () => ({ data: { is_valid: true } }))).toMatchObject(good);
    expect(setting.asked[0]?.url).toContain('/debug_token?');
    const refused = () =>
      status(400, { error: { message: 'Invalid OAuth access token', type: 'OAuthException', code: 190 } });
    expect((await check('threads', client, refused)).health).toBe('failing');
  });

  test('each Mastodon server has an app of its own, whose token is made once a day', async () => {
    const host = 'social.example';
    const answers: Respond = ({ url }) =>
      url.endsWith('/oauth/token')
        ? { access_token: 'marker-token', token_type: 'Bearer' }
        : { name: 'SuperSEO' };
    expect(await check('mastodon', client, answers, {}, host)).toMatchObject(good);
    expect(asked()).toEqual([
      `POST https://${host}/oauth/token`,
      `GET https://${host}/api/v1/apps/verify_credentials`,
    ]);
    await check('mastodon', client, answers, {}, host);
    expect(asked()).toEqual([`GET https://${host}/api/v1/apps/verify_credentials`]);
    // The server forgot the token: a new one is made, and only then is the app gone.
    let isForgotten = true;
    const again: Respond = (request) => {
      if (!request.url.endsWith('verify_credentials') || !isForgotten) return answers(request);
      isForgotten = false;
      return status(401, { error: 'The access token is invalid' });
    };
    expect(await check('mastodon', client, again, {}, host)).toMatchObject(good);
    const gone = () => status(401, { error: 'invalid_client' });
    expect((await check('mastodon', client, gone, {}, host)).health).toBe('failing');
  });

  const payments = (words: string) => ({
    api_key: `np_test_${words}`,
    webhook_secret: madeSecret('marker'),
  });
  const ofSandbox = (data: unknown) => ({ environment: 'sandbox', data });

  test('NimerPay says which system and product the key is of, and needs the secret of its events', async () => {
    const answers = () => ofSandbox(product);
    expect(await check('nimerpay', payments('marker-key'), answers)).toMatchObject({
      health: 'answering',
      detail: `It is the sandbox of NimerPay, product superseo. Customers cancel at ${product.cancel_url}`,
    });
    expect(setting.asked).toMatchObject([
      { url: 'https://sandbox.billing.office.codonic.dev/api/v1/products/me', token: 'np_test_marker-key' },
    ]);
    const parts = 'The credential lacks these parts: ';
    const { api_key } = payments('marker-key');
    expect((await check('nimerpay', { api_key }, answers)).detail).toBe(`${parts}webhook_secret`);
    expect((await check('nimerpay', api_key, answers)).detail).toBe(`${parts}api_key, webhook_secret`);
    expect(setting.asked).toEqual([]);
    expect((await check('nimerpay', payments('marker-key'), () => status(401))).health).toBe('failing');
    const people = () => ofSandbox({ ...product, customers_are: 'people' });
    expect(await check('nimerpay', payments('marker-key'), people)).toMatchObject({
      health: 'failing',
      detail: expect.stringContaining('customers_are: organisations'),
    });
    // This program is no production.
    const live = { ...payments(''), api_key: 'np_live_marker-key' };
    expect((await check('nimerpay', live, answers)).detail).toContain('only in production');
    expect(setting.asked).toEqual([]);
  });

  test('one that does not answer is failing, in words, with the time that it took', async () => {
    const checked = await check('nimerpay', payments('marker-key'), () => status(503));
    expect(checked).toMatchObject({ health: 'failing', detail: 'NimerPay answered 503' });
    expect(checked.took_ms).toBeGreaterThan(0);
  });

  test('a new credential that is refused beside an old one that works is told, and nothing stands still', async () => {
    const answers: Respond = ({ token }) =>
      token === 'np_test_marker-old' ? ofSandbox(product) : status(401);
    const checked = await check('nimerpay', payments('marker-new'), answers, {
      previous: JSON.stringify(payments('marker-old')),
    });
    expect(checked.health).toBe('answering');
    expect(checked.detail).toBe(
      'Only the credential from before the change is taken. The new one: NimerPay answered 401',
    );
    expect(
      (
        await check('nimerpay', payments('marker-new'), () => status(401), {
          previous: JSON.stringify(payments('marker-old')),
        })
      ).health,
    ).toBe('failing');
  });
});

describe('the quota', () => {
  test('Product Hunt, Stack Exchange and the rank vendor say it themselves', async () => {
    const resets = new Date(setting.clock.now().getTime() + 600_000).toISOString();
    const hunt = await check('product_hunt', 'marker-key', () =>
      Response.json(
        { data: { topics: { edges: [] } } },
        {
          headers: {
            date: setting.clock.now().toUTCString(),
            'x-rate-limit-limit': '6250',
            'x-rate-limit-remaining': '5000',
            'x-rate-limit-reset': '600',
          },
        },
      ),
    );
    expect(hunt).toMatchObject(good);
    expect(hunt.quotas).toEqual([
      {
        name: 'Product Hunt',
        unit: 'points in 15 minutes',
        used: 1250,
        limit: 6250,
        resets_at: resets,
        top: [],
      },
    ]);
    const stack = await check('stack_exchange', 'marker-key', () => ({
      items: [{ total_questions: 5 }],
      has_more: false,
      quota_max: 10_000,
      quota_remaining: 9_400,
    }));
    expect(stack.quotas).toMatchObject([{ used: 600, limit: 10_000, unit: 'calls today' }]);
  });

  test('of an app is what the host counted, with the organizations that use most first', async () => {
    const { host, clock } = setting;
    const credential = { ...client, api_key: 'marker-key' };
    setting.apps.set('google@', app(JSON.stringify(credential)));
    const noRecord = () => status(404, { error: { code: 404, message: 'No record', status: 'NOT_FOUND' } });
    setting.provider(noRecord);
    const read = (orgId: string) =>
      host.read(orgId, {
        provider: 'crux',
        connection_id: null,
        method: 'record',
        args: { target: { origin: 'https://shop.example' } },
      });
    await read(tidewater.id);
    for (let calls = 0; calls < 3; calls += 1) await read(codonic.id);
    // A call that was refused has been one all the same.
    setting.provider(() => status(403, { error: { code: 403, message: 'No', status: 'PERMISSION_DENIED' } }));
    await expect(setting.drive(read(codonic.id))).rejects.toMatchObject({ kind: 'forbidden' });

    const answers: Respond = ({ url }) =>
      url.endsWith('/token') ? status(400, { error: 'invalid_grant' }) : noRecord();
    const checked = await check('google', credential, answers);
    expect(quota(checked, 'Chrome UX Report')).toEqual({
      name: 'Chrome UX Report',
      unit: 'calls today',
      used: 5,
      limit: null,
      // Midnight in California.
      resets_at: '2027-01-13T08:00:00.000Z',
      top: [
        { org_id: codonic.id, used: 4 },
        { org_id: tidewater.id, used: 1 },
      ],
    });
    expect(quota(checked, 'YouTube')).toMatchObject({ used: 0, limit: 10_000, unit: 'units today', top: [] });

    await clock.advance(24 * 3_600_000);
    const next = await check('google', credential, answers);
    expect(quota(next, 'Chrome UX Report')).toMatchObject({ used: 0, top: [] });
  });

  test('of a connection is that of the busiest one, as its last check read it', async () => {
    const { clock } = setting;
    const installed = (org_id: string, used: number, ago = 0) =>
      buildConnection(build, {
        org_id,
        provider: 'github',
        state: 'healthy',
        credential_kind: 'app_installation',
        external_id: `installation-${build.next()}`,
        quota: JSON.stringify({ used }),
        quota_read_at: new Date(clock.now().getTime() - ago),
      });
    await installed(codonic.id, 0.2);
    await installed(codonic.id, 0.1);
    await installed(tidewater.id, 0.55);
    // What it was a day ago says nothing of this hour.
    await installed(tidewater.id, 0.9, 24 * 3_600_000);
    const credential = { ...client, slug: 'superseo', private_key: privateKey };
    const checked = await check('github', credential, ({ url }) =>
      url.endsWith('/app') ? { slug: 'superseo' } : status(404, { message: 'Not Found' }),
    );
    expect(checked.quotas).toEqual([
      {
        name: 'REST API',
        unit: 'calls this hour, the busiest installation',
        used: 2750,
        limit: 5000,
        resets_at: null,
        top: [
          { org_id: tidewater.id, used: 2750 },
          { org_id: codonic.id, used: 1000 },
        ],
      },
    ]);
  });

  test('each request takes from it what the provider counts', () => {
    const weights = (provider: string, method: string, url: string, json?: unknown) =>
      Object.fromEntries(
        (all.find((one) => one.provider === provider)?.app_quotas ?? []).map((one) => [
          one.name,
          one.of === 'app' ? (one.weigh?.({ method, url: new URL(url), json }) ?? 1) : null,
        ]),
      );
    const youtube = 'https://www.googleapis.com/youtube/v3';
    const units = (method: string, path: string) =>
      Object.values(weights('youtube', method, `${youtube}/${path}`));
    expect(units('GET', 'videos')).toEqual([1, 0, 0]);
    expect(units('POST', 'comments')).toEqual([50, 0, 0]);
    expect(units('GET', 'search')).toEqual([0, 1, 0]);
    const upload = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable';
    expect(Object.values(weights('youtube', 'POST', upload))).toEqual([0, 0, 1]);
    expect(Object.values(weights('youtube', 'PUT', `${upload}&upload_id=1`))).toEqual([0, 0, 0]);
    const search = 'https://searchconsole.googleapis.com';
    const site = `${search}/webmasters/v3/sites/a/searchAnalytics/query`;
    expect(Object.values(weights('google_search_console', 'POST', site))).toEqual([1, 0]);
    const inspect = `${search}/v1/urlInspection/index:inspect`;
    expect(Object.values(weights('google_search_console', 'POST', inspect))).toEqual([0, 1]);
    const hunt = weights('product_hunt', 'POST', 'https://api.producthunt.com/v2/api/graphql', {
      query: 'query { topics(first: 1) { edges { node { id } } } }',
    });
    expect(hunt['Product Hunt']).toBeGreaterThan(0);
  });

  test('a day ends at midnight', () => {
    expect(nextUtcMidnight(new Date('2027-01-12T23:59:59Z'))).toEqual(new Date('2027-01-13T00:00:00Z'));
    expect(nextUtcMidnight(new Date('2027-01-13T00:00:00Z'))).toEqual(new Date('2027-01-14T00:00:00Z'));
  });
});
