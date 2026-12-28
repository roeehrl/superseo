import { codonic, people } from '@superseo/testing/world';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { readRaw, removeRaw } from '../src/core/capture.ts';
import { ConnectorError } from '../src/core/errors.ts';
import { createConnectorPort } from '../src/core/port.ts';
import { app, createSetting, type Respond, type Setting, status } from './setting.ts';

let setting: Setting;
beforeAll(async () => {
  setting = await createSetting();
});
afterAll(() => setting.database.drop());

const orgId = codonic.id;
const redirect_uri = 'https://app.superseo.example/callback';
const minutes = 60_000;
let accounts = 0;

const me: Respond = ({ url }) => {
  if (url.endsWith('/me')) return { name: 'Codonic' };
  throw new Error(`Nobody expected ${url}`);
};

/** A healthy connection with a key, made the way a person makes one. */
async function connectKey(can_write = true): Promise<string> {
  const { host, asOmar } = setting;
  accounts += 1;
  setting.provider(me);
  const values = { account_id: `account-${accounts}`, api_key: `marker-key-${accounts}` };
  const made = await host.connect.accept(orgId, { provider: 'x', values, can_write });
  const { connection_id } = await asOmar('connection.connect', (call) => host.connect.complete(call, made));
  await host.check(orgId, connection_id);
  return connection_id;
}

const caught = (work: Promise<unknown>): Promise<ConnectorError> =>
  setting.drive(work).then(
    () => Promise.reject(new Error('It did not fail')),
    (error: unknown) => (error instanceof ConnectorError ? error : Promise.reject(error)),
  );

const search = (connection_id: string | null, more: object = {}) =>
  setting.host.read(orgId, {
    provider: 'x',
    connection_id,
    method: 'search',
    args: { words: 'seo' },
    ...more,
  });

beforeEach(() => {
  for (const list of [setting.queued, setting.events, setting.lost]) list.length = 0;
});

// ------------------------------------------------------------------------------------------------ connecting

test('a key is tried before it is stored, and the first check makes the connection healthy', async () => {
  const { host, asOmar, inOrg, queued, events, row } = setting;
  setting.provider(() => status(401));
  const values = { account_id: 'account-0', api_key: 'marker-wrong-key' };
  const accept = () => host.connect.accept(orgId, { provider: 'x', values, can_write: false });
  const refused = await caught(accept());
  expect(refused.kind).toBe('credential_refused');
  expect(
    (await caught(host.connect.accept(orgId, { provider: 'x', values: {}, can_write: false }))).message,
  ).toBe('Account is missing');

  setting.provider(me);
  const made = await accept();
  const { connection_id, state } = await asOmar('connection.connect', (call) =>
    host.connect.complete(call, made, { label: 'Our X' }),
  );
  expect(state).toBe('connecting');
  expect(queued).toEqual([{ kind: 'connection.health_check', payload: { connection_id } }]);
  expect(await host.check(orgId, connection_id)).toBe('healthy');
  expect(events).toEqual(['connection.started', 'connection.healthy']);
  expect(await row(connection_id)).toMatchObject({
    label: 'Our X',
    owner_id: people.omar.membershipId,
    connected_by: people.omar.membershipId,
    external_id: 'account-0',
    external_name: 'Codonic',
    capabilities: { 'posts.read': { state: 'works' }, 'posts.write': { state: 'works' } },
    access_ends_at: null,
  });

  const facts = await inOrg((call) => host.credentials(call, connection_id));
  expect(facts).toHaveLength(1);
  expect(JSON.stringify(facts)).not.toContain('marker');
  expect(Object.keys(facts[0] ?? {})).not.toContain('ciphertext');

  // The same account is connected once.
  const twice = await accept();
  await expect(
    asOmar('connection.connect', (call) => host.connect.complete(call, twice)),
  ).rejects.toMatchObject({
    kind: 'already_connected',
  });
});

const social: Respond = ({ url, body }) => {
  if (url.endsWith('/api/v1/apps')) return { client_id: 'c1', client_secret: 'marker-app-secret' };
  if (url.endsWith('/oauth/token')) {
    const n = body.includes('refresh_token=marker-refresh-1') ? 2 : 1;
    return {
      access_token: `marker-access-${n}`,
      refresh_token: `marker-refresh-${n}`,
      expires_in: 7200,
      scope: 'read',
    };
  }
  if (url.endsWith('/verify_credentials')) return { id: '7', acct: 'dana' };
  if (url.includes('/timelines/tag/')) return [{ id: '1' }];
  if (url.endsWith('/oauth/revoke')) return {};
  throw new Error(`Nobody expected ${url}`);
};

/** Starts a consent, for a new connection or for one that is there. */
async function consent(server: string, connection_id?: string) {
  const { host, asOmar } = setting;
  const prepared = await host.connect.prepare(orgId, {
    provider: 'mastodon',
    host: server,
    redirect_uri,
    can_write: false,
  });
  const about = connection_id === undefined ? {} : { connection_id };
  return asOmar('connection.connect', (call) => host.connect.begin(call, prepared, about));
}
const back = (url: string, membership_id: string | null = people.omar.membershipId) =>
  setting.host.connect.finish(orgId, {
    state: new URL(url).searchParams.get('state') ?? '',
    params: { code: 'the-code' },
    redirect_uri,
    membership_id,
  });

test('a consent registers the app of a new server, and is good once, in time, for who began it', async () => {
  const { host, asOmar, apps, asked, clock, inOrg } = setting;
  setting.provider(social);
  expect((await caught(consent('not a server'))).kind).toBe('invalid');
  const { url, connection_id } = await consent('https://Social.Example/');
  expect(url).toMatch(/^https:\/\/social\.example\/oauth\/authorize\?/);
  expect(apps.get('mastodon@social.example')?.credential).toContain('marker-app-secret');
  await consent('social.example');
  expect(asked.filter(({ url: to }) => to.endsWith('/apps'))).toHaveLength(1);

  expect((await caught(back(url, people.dana.membershipId))).kind).toBe('not_connected');
  const made = await back(url);
  expect((await caught(back(url))).kind).toBe('not_connected');
  await asOmar('connection.connect', (call) => host.connect.complete(call, made));
  expect(await host.check(orgId, connection_id)).toBe('healthy');
  expect(await setting.row(connection_id)).toMatchObject({
    host: 'social.example',
    external_name: '@dana@social.example',
    renews_itself: true,
    access_ends_at: new Date(clock.now().getTime() + 120 * minutes),
    consent_state_hash: null,
  });
  // Nothing of the consent is left.
  const slots = await inOrg(({ trx }) =>
    trx.selectFrom('connection_secrets').select('slot').where('connection_id', '=', connection_id).execute(),
  );
  expect(slots).toEqual([{ slot: 'read' }]);

  const late = await consent('late.example');
  await clock.advance(10 * minutes);
  expect((await caught(back(late.url))).kind).toBe('not_connected');
});

// --------------------------------------------------------------------------------------------------- reading

test('a read keeps the raw answers first, and says what it cost', async () => {
  const { files, row } = setting;
  const id = await connectKey();
  const posts = [{ id: '1', text: 'a', likes: 1 }];
  setting.provider(() => ({ posts, next: null }));
  const { answer, raw, cost_micros } = await search(id, { onRaw: () => {} });
  expect(answer).toEqual(posts);
  expect(cost_micros).toBe(5_000);
  expect((await row(id)).quota).toEqual({ paid: { month: '2027-01', spent_micros: 5_000 } });
  expect(raw?.key).toMatch(new RegExp(`^org/${orgId}/raw/x/`));
  const kept = await readRaw(files, raw?.key ?? '');
  expect(kept?.map(({ response }) => response.json)).toEqual([{ posts, next: null }]);
  expect(JSON.stringify(kept)).not.toContain('marker');
  await removeRaw(files, raw?.key ?? '');
  expect(await readRaw(files, raw?.key ?? '')).toBeNull();

  // An answer that cannot be read keeps its raw file all the same.
  setting.provider(() => ({ posts: [{ id: '1' }], next: null }));
  const raws: string[] = [];
  const error = await caught(search(id, { onRaw: ({ key }: { key: string }) => raws.push(key) }));
  expect(error.kind).toBe('unexpected_answer');
  expect(await readRaw(files, raws[0] ?? '')).toHaveLength(1);
});

test('paid reads stop before the month’s budget, and go on in the next month', async () => {
  const { inOrg, ids, asked, row } = setting;
  const id = await connectKey();
  await inOrg(({ trx }) =>
    trx
      .insertInto('budgets')
      .values({
        id: ids.next(),
        org_id: orgId,
        subject: 'connection',
        connection_id: id,
        period: 'month',
        amount_micros: 1_500_000,
      })
      .execute(),
  );
  // Each read can cost a dollar: two at once would pass a dollar and a half.
  let open = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  setting.provider(async () => {
    await gate;
    return { posts: [], next: null };
  });
  const first = search(id);
  while (asked.length === 0) await new Promise((resolve) => setImmediate(resolve));
  await expect(search(id)).rejects.toMatchObject({ kind: 'budget_spent' });
  open();
  // It found nothing, so what it had set aside is given back.
  expect((await first).cost_micros).toBe(0);
  expect((await row(id)).quota).toEqual({ paid: { month: '2027-01', spent_micros: 0 } });

  await inOrg(({ trx }) =>
    trx
      .updateTable('connections')
      .set({ quota: JSON.stringify({ paid: { month: '2027-01', spent_micros: 900_000 } }) })
      .where('id', '=', id)
      .execute(),
  );
  asked.length = 0;
  const over = await caught(search(id));
  expect(over).toMatchObject({ kind: 'budget_spent', retry_at: new Date('2027-02-01T00:00:00Z') });
  expect(asked).toEqual([]);
  expect((await row(id)).state).toBe('healthy');
});

test('a token is renewed before it ends, once for all who need it', async () => {
  const { host, clock, asked, row } = setting;
  setting.provider(social);
  const begun = await consent('renew.example');
  const made = await back(begun.url);
  await setting.asOmar('connection.connect', (call) => host.connect.complete(call, made));
  const id = begun.connection_id;
  await host.check(orgId, id);
  await clock.advance(116 * minutes);
  asked.length = 0;
  const read = () =>
    host.read(orgId, { provider: 'mastodon', connection_id: id, method: 'timeline', args: { tag: 'seo' } });
  await Promise.all([read(), read(), read()]);
  expect(asked.filter(({ url }) => url.endsWith('/oauth/token'))).toHaveLength(1);
  expect(asked.filter(({ url }) => url.includes('/tag/')).map(({ token }) => token)).toEqual(
    Array(3).fill('marker-access-2'),
  );
  expect((await row(id)).access_ends_at).toEqual(new Date(clock.now().getTime() + 120 * minutes));

  // Renewed by the job, before anybody needs it.
  await clock.advance(110 * minutes);
  asked.length = 0;
  await host.renewCredentials(orgId, id);
  expect(asked).toHaveLength(1);
  await host.renewCredentials(orgId, id);
  expect(asked).toHaveLength(1);
});

test('a refused token is renewed at once and the read is made again', async () => {
  const { host, asked } = setting;
  setting.provider(social);
  const { url, connection_id: id } = await consent('refused.example');
  const made = await back(url);
  await setting.asOmar('connection.connect', (call) => host.connect.complete(call, made));
  await host.check(orgId, id);
  setting.provider((request) =>
    request.url.includes('/tag/') && request.token === 'marker-access-1' ? status(401) : social(request),
  );
  const args = { tag: 'seo' };
  const { answer } = await host.read(orgId, {
    provider: 'mastodon',
    connection_id: id,
    method: 'timeline',
    args,
  });
  expect(answer).toEqual([{ id: '1' }]);
  expect(asked.map(({ url: to }) => new URL(to).pathname.split('/').at(-1))).toEqual(['seo', 'token', 'seo']);

  // The platform's own app is refused: its credential from before the change still works.
  const held = setting.apps.get('mastodon@refused.example');
  setting.apps.set(
    'mastodon@refused.example',
    app(JSON.stringify({ client_id: 'c1', client_secret: 'marker-new-secret' }), {
      previous: held?.credential ?? null,
    }),
  );
  setting.provider((request) => {
    if (request.url.includes('/tag/') && request.token === 'marker-access-2') return status(401);
    if (request.body.includes('marker-new-secret')) return status(401, { error: 'invalid_client' });
    if (request.url.endsWith('/token')) return { access_token: 'marker-access-3', expires_in: 7200 };
    return social(request);
  });
  const again = await host.read(orgId, { provider: 'mastodon', connection_id: id, method: 'timeline', args });
  expect(again.answer).toEqual([{ id: '1' }]);
  expect((await setting.row(id)).state).toBe('healthy');
});

// ---------------------------------------------------------------------------------------------------- health

test('refused twice, five minutes apart, is lost, and a person who reconnects ends it', async () => {
  const { host, clock, row, lost, asked, asOmar } = setting;
  const id = await connectKey();
  setting.provider(() => status(401));
  expect((await caught(search(id))).kind).toBe('credential_refused');
  expect(await row(id)).toMatchObject({
    state: 'healthy',
    first_refused_at: clock.now(),
    next_check_at: new Date(clock.now().getTime() + 5 * minutes),
  });
  // Sooner than that is the same doubt.
  await clock.advance(1 * minutes);
  expect(await host.check(orgId, id)).toBe('healthy');
  await clock.advance(4 * minutes);
  expect(await host.check(orgId, id)).toBe('lost');
  expect(lost).toMatchObject([
    { id, provider: 'x', owner_id: people.omar.membershipId, reason: 'X answered 401' },
  ]);

  asked.length = 0;
  expect((await caught(search(id))).kind).toBe('connection_lost');
  expect(asked).toEqual([]);

  setting.provider(me);
  const { external_id } = await row(id);
  const accept = (account_id: string) =>
    host.connect.accept(orgId, {
      provider: 'x',
      values: { account_id, api_key: 'marker-key-new' },
      can_write: false,
      connection_id: id,
    });
  const other = await accept('account-of-another');
  await expect(
    asOmar('connection.reconnect', (call) => host.connect.complete(call, other)),
  ).rejects.toMatchObject({
    kind: 'invalid',
  });
  const same = await accept(external_id ?? '');
  expect(await asOmar('connection.reconnect', (call) => host.connect.complete(call, same))).toEqual({
    connection_id: id,
    state: 'healthy',
  });
  setting.provider(({ token }) => (token === 'marker-key-new' ? { posts: [], next: null } : status(401)));
  await search(id);
});

test('what fails in part is degraded, with what still works, until a check passes', async () => {
  const { host, row, events, clock } = setting;
  const id = await connectKey();
  setting.provider(() => ({ name: 'Codonic', may_write: false }));
  expect(await host.check(orgId, id)).toBe('degraded');
  expect(await row(id)).toMatchObject({
    state_reason: 'posts.write: The key may only read',
    capabilities: { 'posts.read': { state: 'works' }, 'posts.write': { state: 'refused' } },
  });
  setting.provider(() => ({ name: 'Codonic', may_write: true, used: 0.85 }));
  expect(await host.check(orgId, id)).toBe('degraded');
  expect((await row(id)).state_reason).toBe('85% of the quota is used');
  setting.provider(me);
  expect(await host.check(orgId, id)).toBe('healthy');
  expect(events.slice(-2)).toEqual(['connection.degraded', 'connection.healthy']);

  // The provider asks us to wait: nobody asks it before that time.
  setting.provider(() => status(429, {}, { 'retry-after': '600' }));
  expect((await caught(search(id))).kind).toBe('rate_limited');
  expect(await row(id)).toMatchObject({
    state: 'degraded',
    slowed_until: new Date(clock.now().getTime() + 10 * minutes),
  });
  setting.asked.length = 0;
  expect((await caught(search(id))).retry_at).not.toBeNull();
  expect(setting.asked).toEqual([]);
  await clock.advance(10 * minutes);
  // After a failure it is checked before it is used again.
  setting.provider((request) =>
    request.url.endsWith('/me') ? { name: 'Codonic' } : { posts: [], next: null },
  );
  await search(id);
  expect(setting.asked.map(({ url }) => new URL(url).pathname)).toEqual(['/me', '/search']);
  expect(await row(id)).toMatchObject({ state: 'healthy', slowed_until: null, last_error: null });
});

test('a member who asks for a check cannot make a connection lost, so the job is queued', async () => {
  const { host, clock, queued, asOmar } = setting;
  const id = await connectKey();
  setting.provider(() => status(401));
  await host.check(orgId, id);
  await clock.advance(5 * minutes);
  queued.length = 0;
  const found = await host.look(orgId, id);
  expect(await asOmar('connection.check', (call) => host.settle(call, id, found))).toBe('healthy');
  expect(queued).toEqual([{ kind: 'connection.health_check', payload: { connection_id: id } }]);
  expect(await host.check(orgId, id)).toBe('lost');
});

test('an admin resumes a paused connection when the check passes, and disconnecting deletes the credential', async () => {
  const { host, asOmar, inOrg, clock } = setting;
  const id = await connectKey();
  await inOrg(({ trx }) =>
    trx
      .updateTable('connections')
      .set({ state: 'paused', paused_at: clock.now() })
      .where('id', '=', id)
      .execute(),
  );
  expect((await caught(search(id))).kind).toBe('paused');
  const found = await host.look(orgId, id);
  expect(await asOmar('connection.resume', (call) => host.settle(call, id, found))).toBe('healthy');
  await asOmar('connection.disconnect', (call) => host.connect.remove(call, id));
  expect(await inOrg((call) => host.credentials(call, id))).toEqual([]);
  expect((await caught(search(id))).kind).toBe('not_connected');
});

test('a connector that is switched off calls nobody', async () => {
  const id = await connectKey();
  setting.apps.set('x@', app('', { is_enabled: false }));
  try {
    setting.asked.length = 0;
    expect((await caught(search(id))).kind).toBe('connector_off');
    expect(setting.asked).toEqual([]);
  } finally {
    setting.apps.delete('x@');
  }
});

// --------------------------------------------------------------------------------------------------- writing

const send = (connection_id: string, method: string, key: string, args: unknown = { text: 'Hello' }) =>
  setting.host.write(orgId, { connection_id, method, key, args });
const writesTo = (path: string) =>
  setting.asked.filter(({ method, url }) => method !== 'GET' && url.endsWith(path));

test('the same key writes once, whoever asks and how often', async () => {
  const id = await connectKey();
  setting.provider(async () => {
    await new Promise((resolve) => setImmediate(resolve));
    return { id: 'p1' };
  });
  const both = await Promise.allSettled([send(id, 'post', 'placement-1'), send(id, 'post', 'placement-1')]);
  expect(both.map(({ status: how }) => how)).toContain('fulfilled');
  expect(writesTo('/posts')).toHaveLength(1);
  expect(await send(id, 'post', 'placement-1')).toEqual({ answer: { id: 'p1' }, repeated: true });
  expect(writesTo('/posts')).toHaveLength(1);
  expect((await caught(send(id, 'post', 'placement-1', { text: 'Other' }))).kind).toBe('invalid');
  await send(id, 'post', 'placement-2');
  expect(writesTo('/posts')).toHaveLength(2);
});

test('a refused write may be tried again, and one that may read only is not sent', async () => {
  const id = await connectKey();
  setting.provider(() => status(422, {}));
  expect((await caught(send(id, 'post', 'placement-3'))).kind).toBe('invalid');
  setting.provider(() => ({ id: 'p3' }));
  expect(await send(id, 'post', 'placement-3')).toEqual({ answer: { id: 'p3' }, repeated: false });
  const reading = await connectKey(false);
  setting.asked.length = 0;
  expect((await caught(send(reading, 'post', 'placement-4'))).kind).toBe('read_only');
  expect(setting.asked).toEqual([]);
  expect((await setting.row(reading)).state).toBe('healthy');
});

const broken = () => {
  throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
};
const during =
  (respond: Respond): Respond =>
  (request) =>
    request.url.endsWith('/me') ? { name: 'x' } : respond(request);

test('when nobody knows whether a write arrived, a person decides', async () => {
  const { host, asOmar } = setting;
  const id = await connectKey();
  setting.provider(broken);
  expect((await caught(send(id, 'post', 'placement-5'))).kind).toBe('unknown_outcome');
  setting.provider(during(() => ({ id: 'p5' })));
  expect((await caught(send(id, 'post', 'placement-5'))).kind).toBe('unknown_outcome');
  expect(writesTo('/posts')).toEqual([]);

  const at = { connection_id: id, key: 'placement-5' };
  await asOmar('placement.decide', (call) => host.decideWrite(call, at, { happened: false }));
  expect(await send(id, 'post', 'placement-5')).toEqual({ answer: { id: 'p5' }, repeated: false });
  // What is written stays written, whatever is said later.
  await asOmar('placement.decide', (call) => host.decideWrite(call, at, { happened: false }));
  expect(await send(id, 'post', 'placement-5')).toMatchObject({ repeated: true });
});

test('a write that can be found is looked for before it is sent again', async () => {
  const id = await connectKey();
  const args = { to: '9', text: 'Yes' };
  setting.provider(broken);
  expect((await caught(send(id, 'reply', 'reply-1', args))).kind).toBe('unavailable');
  setting.provider(
    during(({ method }) => (method === 'GET' ? { mine: [{ id: 'r1', text: 'Yes' }] } : { id: 'r2' })),
  );
  expect(await send(id, 'reply', 'reply-1', args)).toEqual({ answer: { id: 'r1' }, repeated: true });
  expect(writesTo('/replies')).toEqual([]);

  setting.provider(broken);
  await caught(send(id, 'reply', 'reply-2', args));
  setting.provider(during(({ method }) => (method === 'GET' ? { mine: [] } : { id: 'r2' })));
  expect(await send(id, 'reply', 'reply-2', args)).toEqual({ answer: { id: 'r2' }, repeated: false });
  expect(writesTo('/replies')).toHaveLength(1);
});

test('a program that stopped in the middle leaves its key open for the next one', async () => {
  const { inOrg, clock } = setting;
  const id = await connectKey();
  setting.provider(during(() => ({ id: '9' })));
  await send(id, 'like', 'like-1', { id: '9' });
  await inOrg(({ trx }) =>
    trx
      .updateTable('idempotency_keys')
      .set({
        answer: JSON.stringify({
          state: 'started',
          started_at: clock.now().toISOString(),
          until: new Date(clock.now().getTime() + 2 * minutes).toISOString(),
        }),
      })
      .where('key', '=', 'like-1')
      .execute(),
  );
  expect((await caught(send(id, 'like', 'like-1', { id: '9' }))).kind).toBe('in_progress');
  await clock.advance(2 * minutes);
  setting.asked.length = 0;
  expect(await send(id, 'like', 'like-1', { id: '9' })).toEqual({ answer: { id: '9' }, repeated: false });
  expect(writesTo('/likes/9')).toHaveLength(1);
});

// ------------------------------------------------------------------------------------------------------ port

test('the port answers reads and refuses in words, and nothing says a credential', async () => {
  const { host, inOrg } = setting;
  const port = createConnectorPort(host);
  const id = await connectKey();
  setting.provider(() => ({ posts: [], next: null }));
  const call = (method: string) =>
    inOrg((given) => port.call(given, { provider: 'x', connection_id: id, method, args: { words: 'seo' } }));
  expect(await call('search')).toEqual([]);
  await expect(call('post')).rejects.toMatchObject({ refusal: { reason: 'invalid' } });
  const api_key = `marker-key-${accounts}`;
  setting.provider(() => status(401, `The key ${api_key} is not known`));
  const error = await call('search').catch((caughtError: unknown) => caughtError);
  expect(error).toMatchObject({ refusal: { reason: 'state' } });
  expect(JSON.stringify(error) + String((error as Error).stack)).not.toContain(api_key);
  expect(JSON.stringify(await setting.row(id))).not.toContain(api_key);
});

test('persists grant_ends_at separately from a renewable token expiry when more than 3 days remain', async () => {
  const { clock, inOrg, row } = setting;
  const grantEnd = new Date(clock.now().getTime() + 30 * 24 * 60 * minutes);
  const tokenEnd = new Date(clock.now().getTime() + 120 * minutes);
  const { createCredentialStore } = await import('../src/core/credentials.ts');
  const { createEngine } = await import('../src/core/engine.ts');
  const { consentConnector } = await import('./sample.ts');
  const fakeSeal = {
    seal: async (_: unknown, place: object, value: string | Uint8Array) =>
      Buffer.from(JSON.stringify([place, Buffer.from(value).toString('hex')])),
    async open(_: unknown, place: object, ciphertext: Uint8Array) {
      const [at, value] = JSON.parse(Buffer.from(ciphertext).toString()) as [object, string];
      if (JSON.stringify(at) !== JSON.stringify(place)) throw new Error('It belongs to another place');
      return Buffer.from(value, 'hex');
    },
  };
  const connectionId = await connectKey();
  const engine = createEngine({
    deployment: 'development',
    connectors: [consentConnector],
    secrets: {
      ...fakeSeal,
      openPlatformApp: async () => null,
      addPlatformAppHost: async () => false,
    },
    inOrg: <Result>(_: string | null, work: Parameters<typeof inOrg<Result>>[0]) => inOrg(work),
    clock,
    ids: setting.ids,
    rates: { take: async () => ({ ok: true }) },
    fetch: (async () => {
      throw new Error('unused');
    }) as unknown as typeof fetch,
    files: setting.files,
    machines: {
      transition: async () => {
        throw new Error('unused');
      },
      created: async () => 0,
    },
    whenLost: async () => {},
  });
  const store = createCredentialStore(fakeSeal);
  await inOrg(async (call) => {
    await store.put(
      call,
      { connection_id: connectionId, slot: 'read' },
      { credential: { token: 't' }, expires_at: tokenEnd, ends_at: grantEnd },
    );
    await engine.writeDates(call, consentConnector, connectionId);
  });
  expect(await row(connectionId)).toMatchObject({
    access_ends_at: tokenEnd,
    grant_ends_at: grantEnd,
    renews_itself: true,
  });
});
