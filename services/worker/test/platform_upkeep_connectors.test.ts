/** The platform's own apps at the providers: their check, and the tasks that wait while one is switched off. */

import { connectionWaits } from '@superseo/api/connections';
import { codonic, people, tidewater } from '@superseo/api/testing';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  credential as blueskyCredential,
  mina,
} from '../../../packages/connectors/test/bluesky.recordings.ts';
import { connectors } from '../src/schedule/targets.ts';
import { connectProvider } from '../src/testing.ts';
import { createWorld, day, minute, outcomes, type World } from './platform_upkeep/world.ts';

const org_id = codonic.id;
const key = 'np_test_first_payment_key_of_the_platform';
const webhookSecret = `whsec_${Buffer.alloc(32, 7).toString('base64')}`;
const productAnswer = {
  environment: 'sandbox',
  data: {
    slug: 'superseo',
    name: 'SuperSEO',
    default_locale: 'en',
    locales: ['en', 'he'],
    customers_are: 'organisations',
    cancel_url: 'https://sandbox.billing.office.codonic.dev/cancel',
  },
};
const badKeyError = () =>
  Response.json(
    { environment: 'sandbox', error: { code: 'bad_api_key', message: `No such key: ${key}` } },
    { status: 401 },
  );
let world: World;
const query = async (text: string, values: unknown[] = []) =>
  (await world.app.database.pool('superseo_owner').query(text, values)).rows;
const idOf = async (provider: string, host = ''): Promise<string> =>
  (await query('select id from provider_apps where provider = $1 and host = $2', [provider, host]))[0].id;
const appRow = async (id: string) => (await query('select * from provider_apps where id = $1', [id]))[0];
/** What the open pages of a place are told of one record. */
async function listenTo(place: string, id: string) {
  const heard: unknown[] = [];
  const ear = world.app.main.api.redis.duplicate();
  ear.on('pmessage', (_pattern, _channel, message: string) => {
    // Every database of this Redis shares its channels.
    if (message.includes(id)) heard.push(JSON.parse(message));
  });
  await ear.psubscribe(`*hub:progress:${place}`);
  return { heard, close: () => ear.disconnect() };
}
const shown = async (connector_id: string) => world.app.staff.admin.ok('connector.get', { connector_id });

beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.worker.pool.query('delete from graphile_worker._private_jobs');
  world.answer(() => Response.json(productAnswer));
});

describe('connector.health_check', () => {
  let connector_id: string;
  const setKey = (api_key: string) =>
    world.app.staff.owner.ok('connector.key_set', {
      connector_id,
      credential: { api_key, webhook_secret: webhookSecret },
    });
  const check = async () => {
    await world.worker.add('connector.health_check', { connector_id });
    return outcomes(await world.workThrough(), 'connector.health_check');
  };
  beforeAll(async () => {
    connector_id = await idOf('nimerpay');
  });
  beforeEach(async () => {
    await query(
      `update provider_apps set health = 'unknown', health_detail = null, last_checked_at = null, is_enabled = true,
         recent_checks = '[]', previous_ciphertext = null, previous_wrapped_key = null,
         previous_master_key_id = null, previous_until = null where id = $1`,
      [connector_id],
    );
    await setKey(key);
  });

  it('is queued when a key is set, asks the provider with it, and shows that it answers', async () => {
    expect(world.app.fakes.jobs.of('connector.health_check').at(-1)).toMatchObject({
      payload: { connector_id },
      key: `connector.health_check:${connector_id}`,
    });
    expect(outcomes(await world.workOn('connector.health_check'), 'connector.health_check')).toEqual([
      'done',
    ]);
    expect(world.asked.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'GET https://sandbox.billing.office.codonic.dev/api/v1/products/me',
    ]);
    expect(world.asked[0]?.headers.get('authorization')).toBe(`Bearer ${key}`);
    const now = world.app.clock.now();
    expect(await appRow(connector_id)).toMatchObject({
      health: 'answering',
      health_detail: expect.stringContaining('It is the sandbox of NimerPay, product superseo.'),
      last_checked_at: now,
      recent_checks: [{ day: now.toISOString().slice(0, 10), checks: 1, failures: [] }],
    });
    expect(await shown(connector_id)).toMatchObject({ state: 'answering' });
  });

  it('tells the page that waits for it once the row is there, and is done where nobody can be told', async () => {
    const ear = await listenTo('platform', connector_id);
    try {
      expect(await check()).toEqual(['done']);
      await vi.waitFor(() => expect(ear.heard).toEqual([{ kind: 'connector', id: connector_id }]));
    } finally {
      ear.close();
    }
    const publish = vi
      .spyOn(world.worker.worker.services.redis, 'publish')
      .mockRejectedValue(new Error('Redis is away'));
    try {
      expect(await check()).toEqual(['done']);
      expect(publish).toHaveBeenCalled();
      expect(await appRow(connector_id)).toMatchObject({ recent_checks: [{ checks: 2 }] });
    } finally {
      publish.mockRestore();
    }
  });

  it('follows an ask of the team and the clock', async () => {
    const before = world.app.fakes.jobs.of('connector.health_check').length;
    await world.app.staff.admin.ok('connector.check', { connector_id });
    expect(world.app.fakes.jobs.of('connector.health_check')).toHaveLength(before + 1);
    await world.worker.tick();
    await world.app.clock.advance(10 * minute);
    await world.worker.tick();
    expect((await appRow(connector_id)).health).toBe('answering');
  });

  it('says that the credential is refused, without the credential, and counts the days', async () => {
    await check();
    world.answer(badKeyError);
    expect(await check()).toEqual(['done']);
    const row = await appRow(connector_id);
    expect(row).toMatchObject({ health: 'failing', health_detail: expect.any(String) });
    expect(row.recent_checks).toMatchObject([{ checks: 2, failures: [{ what: row.health_detail }] }]);
    expect(JSON.stringify(row.recent_checks) + row.health_detail).not.toContain(key);
    expect(await shown(connector_id)).toMatchObject({ state: 'failing' });
  });

  it('tells a provider that is down from one that refuses, and is right again with the next check', async () => {
    world.answer(() => new Response('', { status: 503 }));
    expect(await check()).toEqual(['done']);
    expect(await appRow(connector_id)).toMatchObject({ health: 'failing' });
    world.answer(() => Response.json(productAnswer));
    await check();
    expect(await appRow(connector_id)).toMatchObject({
      health: 'answering',
      health_detail: expect.stringContaining('It is the sandbox of NimerPay, product superseo.'),
    });
  });

  it('goes on with the key from before for a day, and says so', async () => {
    await setKey('np_test_second_key_with_a_slip');
    world.answer(({ headers }) =>
      headers.get('authorization') === `Bearer ${key}` ? Response.json(productAnswer) : badKeyError(),
    );
    await check();
    expect(await appRow(connector_id)).toMatchObject({
      health: 'answering',
      health_detail: expect.stringContaining('Only the credential from before the change is taken'),
    });
  });

  it('keeps the checks of a week', async () => {
    const now = world.app.clock.now().getTime();
    const dayAgo = (days: number) => new Date(now - days * day).toISOString().slice(0, 10);
    await query('update provider_apps set recent_checks = $2::jsonb where id = $1', [
      connector_id,
      JSON.stringify([7, 6, 1].map((ago) => ({ day: dayAgo(ago), checks: 144, failures: [] }))),
    ]);
    await check();
    expect((await appRow(connector_id)).recent_checks.map((one: { day: string }) => one.day)).toEqual([
      dayAgo(6),
      dayAgo(1),
      dayAgo(0),
    ]);
  });

  it('says that a stored credential does not open any more', async () => {
    await query("update provider_apps set ciphertext = '\\x00'::bytea || ciphertext where id = $1", [
      connector_id,
    ]);
    expect(await check()).toEqual(['done']);
    expect(world.asked).toEqual([]);
    expect(await appRow(connector_id)).toMatchObject({
      health: 'failing',
      health_detail: 'Its stored credential cannot be opened any more. Set it anew.',
    });
  });

  it('leaves one alone that is off, has no key or is gone', async () => {
    await query('update provider_apps set is_enabled = false where id = $1', [connector_id]);
    expect(await check()).toEqual(['done']);
    expect(await appRow(connector_id)).toMatchObject({ last_checked_at: null });
    await world.worker.add('connector.health_check', { connector_id: await idOf('linkedin') });
    await world.worker.add('connector.health_check', { connector_id: org_id });
    expect(outcomes(await world.workThrough(), 'connector.health_check')).toEqual(['done', 'done']);
    expect(world.asked).toEqual([]);
  });

  it('keeps nothing about a key that was replaced while the provider answered', async () => {
    world.answer(async () => {
      await query("update provider_apps set set_at = set_at + interval '1 second' where id = $1", [
        connector_id,
      ]);
      return badKeyError();
    });
    expect(await check()).toEqual(['done']);
    expect(await appRow(connector_id)).toMatchObject({ health: 'unknown', last_checked_at: null });
  });

  it('ends the wait of the screen for an app that nothing calls yet', async () => {
    const id = await idOf('files');
    await query(
      `update provider_apps a set ciphertext = b.ciphertext, wrapped_key = b.wrapped_key,
         master_key_id = b.master_key_id, set_at = b.set_at from provider_apps b where a.id = $1 and b.id = $2`,
      [id, connector_id],
    );
    await world.worker.add('connector.health_check', { connector_id: id });
    expect(outcomes(await world.workThrough(), 'connector.health_check')).toEqual(['done']);
    expect(await appRow(id)).toMatchObject({
      health: 'unknown',
      health_detail: expect.stringContaining('nothing to check'),
      last_checked_at: world.app.clock.now(),
      recent_checks: [],
    });
  });

  describe('of a service that the platform runs itself', () => {
    const found = (results: object[], unresponsive_engines: string[][]) => () =>
      Response.json({ query: 'wikipedia', results, unresponsive_engines });
    const look = async () => {
      const id = await idOf('web_search');
      await query("update provider_apps set recent_checks = '[]' where id = $1", [id]);
      await world.worker.add('connector.health_check', { connector_id: id });
      expect(outcomes(await world.workThrough(), 'connector.health_check')).toEqual(['done']);
      return appRow(id);
    };

    it('needs no key, and names the engines that did not answer', async () => {
      world.answer(found([{ url: 'https://a.example/', title: 'A' }], [['qwant', 'CAPTCHA']]));
      expect(await look()).toMatchObject({
        health: 'answering',
        health_detail: 'It answers. These engines behind it did not: qwant (CAPTCHA)',
        ciphertext: null,
      });
      const seen = await world.app.staff.admin.call('connector.get', {
        connector_id: await idOf('web_search'),
      });
      expect(seen.outside).toMatchObject([{ text: expect.stringContaining('qwant (CAPTCHA)') }]);
    });

    it('fails when every engine blocks the server', async () => {
      world.answer(found([], [['qwant', 'CAPTCHA']]));
      expect(await look()).toMatchObject({
        health: 'failing',
        health_detail: 'No search engine behind web search answered: qwant (CAPTCHA)',
      });
    });

    it('is asked by the clock, with nothing set', async () => {
      world.answer(found([], []));
      const id = await idOf('web_search');
      const targets = await world.app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        connectors(trx, world.app.clock.now()),
      );
      expect(targets.map(({ payload }) => payload)).toContainEqual({ connector_id: id });
    });
  });

  it('keeps how much of the quota is used, and by whom', async () => {
    const id = await idOf('google');
    const quota = [{ name: 'An old one', used: 1, limit: null, unit: 'calls', resets_at: null, top: [] }];
    await query('update provider_apps set quota_use = $2::jsonb where id = $1', [id, JSON.stringify(quota)]);
    await world.app.staff.owner.ok('connector.key_set', {
      connector_id: id,
      credential: { client_id: 'the-client', client_secret: 'the-secret' },
    });
    world.answer(() => new Response('', { status: 503 }));
    await world.worker.add('connector.health_check', { connector_id: id });
    expect(outcomes(await world.workThrough(), 'connector.health_check')).toEqual(['done']);
    const row = await appRow(id);
    expect(row.quota_read_at).toEqual(expect.any(Date));
    expect(row.quota_use.length).toBeGreaterThan(0);
    expect(row.quota_use.map((one: { name: string }) => one.name)).not.toContain('An old one');
    expect((await shown(id)).quotas.length).toBe(row.quota_use.length);
  });
});

describe('connector.hold_tasks', () => {
  /** A task that posts through a connection, and one by hand on the same account. */
  async function through(orgId: string, provider: string, more: object = {}) {
    const { build } = world.app;
    const product = await buildProduct(build, { org_id: orgId });
    const connection = await buildConnection(build, { org_id: orgId, provider, state: 'healthy', ...more });
    const venue = await buildVenue(build);
    const account = await buildAccount(build, {
      org_id: orgId,
      venue_id: venue.id,
      connection_id: connection.id,
    });
    const task = (values: object) =>
      buildTask(build, { org_id: orgId, product_id: product.id, account_id: account.id, ...values });
    const api = await task({ route: 'api', state: 'scheduled' });
    const byHand = await task({ route: 'by_hand', state: 'scheduled' });
    const other = await task({ route: 'api', state: 'held', held_reason: 'A gate is closed' });
    const state = async () => {
      const row = await world.app.find('tasks', api.id);
      return [row?.state, row?.held_reason ?? null];
    };
    const others = async () =>
      Promise.all([byHand, other].map(async ({ id }) => (await world.app.find('tasks', id))?.state));
    return { id: api.id, connection_id: connection.id, state, others };
  }
  const off = ['held', connectionWaits.switched_off];
  const on = ['scheduled', null];
  const turn = async (operation: 'connector.disable' | 'connector.enable', connector_id: string) => {
    await world.app.staff.admin.ok(operation, { connector_id, reason: 'For the test' } as never);
    await world.worker.add('event.dispatch');
    return outcomes(await world.workThrough(), 'connector.hold_tasks');
  };

  it('holds the tasks of every organization when a connector goes off, and lets them go when it is on', async () => {
    const connector_id = await idOf('linkedin');
    const ours = await through(org_id, 'linkedin');
    const theirs = await through(tidewater.id, 'linkedin', { state: 'degraded' });
    const elsewhere = await through(org_id, 'bluesky', { external_id: 'did:plc:elsewhere' });
    expect(await turn('connector.disable', connector_id)).toEqual(['done']);
    expect(await ours.state()).toEqual(off);
    expect(await theirs.state()).toEqual(off);
    expect(await elsewhere.state()).toEqual(on);
    expect(await ours.others()).toEqual(['scheduled', 'held']);
    const events = async (id: string) =>
      (await world.app.events()).filter((event) => event.record_id === id).map(({ name }) => name);
    expect(await events(ours.id)).toEqual(['task.held']);

    // A second run finds it done.
    await world.worker.add('connector.hold_tasks', { connector_id });
    expect(outcomes(await world.workThrough(), 'connector.hold_tasks')).toEqual(['done']);
    expect(await events(ours.id)).toEqual(['task.held']);

    expect(await turn('connector.enable', connector_id)).toEqual(['done']);
    expect(await ours.state()).toEqual(on);
    expect(await theirs.state()).toEqual(on);
    expect(await ours.others()).toEqual(['scheduled', 'held']);
    expect(await events(ours.id)).toEqual(['task.held', 'task.released']);
  });

  it('reaches each provider behind one app, and lets go only where nothing else is off', async () => {
    const google = await idOf('google');
    const store = await through(org_id, 'chrome_web_store');
    await turn('connector.disable', google);
    expect(await store.state()).toEqual(off);
    // The provider's own line is off as well.
    const own = '00000000-0000-4000-8000-0000000000aa';
    await query(
      `insert into provider_apps (id, provider, host, name, is_enabled, switched_at, switched_reason)
       values ($1, 'chrome_web_store', '', 'Chrome Web Store', false, now(), 'For the test')
       on conflict (provider, host) do update set is_enabled = false`,
      [own],
    );
    await turn('connector.enable', google);
    expect(await store.state()).toEqual(off);
    await turn('connector.enable', await idOf('chrome_web_store'));
    expect(await store.state()).toEqual(on);
  });

  it('holds only what is on the server whose app went off', async () => {
    const id = '00000000-0000-4000-8000-0000000000bb';
    await query(
      `insert into provider_apps (id, provider, host, name) values ($1, 'mastodon', 'one.example', 'Mastodon')`,
      [id],
    );
    const one = await through(org_id, 'mastodon', { host: 'one.example', external_id: 'a@one.example' });
    const two = await through(org_id, 'mastodon', { host: 'two.example', external_id: 'a@two.example' });
    await turn('connector.disable', id);
    expect(await one.state()).toEqual(off);
    expect(await two.state()).toEqual(on);
    await turn('connector.disable', await idOf('mastodon'));
    expect(await two.state()).toEqual(off);
    await turn('connector.enable', await idOf('mastodon'));
    expect(await one.state()).toEqual(off);
    expect(await two.state()).toEqual(on);
  });

  it('leaves the tasks of a connection that waits for something else', async () => {
    const connector_id = await idOf('threads');
    const paused = await through(org_id, 'threads', { external_id: 'paused' });
    await turn('connector.disable', connector_id);
    expect(await paused.state()).toEqual(off);
    await world.app.as.admin.ok('connection.pause', { connection_id: paused.connection_id });
    await turn('connector.enable', connector_id);
    expect((await paused.state())[0]).toBe('held');
  });

  it('ends for a connector that is not there', async () => {
    await world.worker.add('connector.hold_tasks', { connector_id: org_id });
    expect(outcomes(await world.workThrough(), 'connector.hold_tasks')).toEqual(['done']);
  });

  it('is let go by the check of the connection, but not while the connector is off', async () => {
    const id = await idOf('bluesky');
    const task = await through(org_id, 'bluesky', { external_id: 'did:plc:unused' });
    const connection_id = await connectProvider(world.app, {
      org_id,
      provider: 'bluesky',
      credential: blueskyCredential,
      values: { external_id: mina.did, host: 'bsky.social' },
    });
    await query(
      `update accounts set connection_id = $2 where id = (select account_id from tasks where id = $1)`,
      [task.id, connection_id],
    );
    await query("update tasks set state = 'held', held_reason = $2 where id = $1", [
      task.id,
      connectionWaits.lost,
    ]);
    world.answer(({ url }) =>
      url.includes('getSession')
        ? Response.json({ did: mina.did, handle: mina.handle, active: true })
        : Response.json({ posts: [], notifications: [], did: mina.did, handle: mina.handle }),
    );
    const check = async () => {
      await world.worker.add('connection.health_check', { org_id, connection_id });
      return outcomes(await world.workThrough(), 'connection.health_check');
    };
    const ear = await listenTo(org_id, connection_id);
    const told = { kind: 'connection', id: connection_id };
    try {
      await query('update provider_apps set is_enabled = false where id = $1', [id]);
      // The team switched it off, so nothing failed, and no try is left waiting.
      expect(await check()).toEqual(['done']);
      expect(await world.worker.queued('connection.health_check')).toEqual([]);
      expect(await world.app.find('connections', connection_id)).toMatchObject({ state: 'healthy' });
      expect(await task.state()).toEqual(['held', connectionWaits.lost]);
      await vi.waitFor(() => expect(ear.heard).toEqual([told]));
      await query('update provider_apps set is_enabled = true where id = $1', [id]);
      expect(await check()).toEqual(['done']);
      expect(await task.state()).toEqual(on);
      await vi.waitFor(() => expect(ear.heard).toEqual([told, told]));
    } finally {
      ear.close();
    }
  });

  it('re-enqueues mail.check_sending when a mail connection moves from connecting to healthy', async () => {
    const googleId = await idOf('google');
    await world.app.staff.owner.ok('connector.key_set', {
      connector_id: googleId,
      credential: { client_id: 'c', client_secret: 's' },
    });
    const connection_id = await connectProvider(world.app, {
      org_id,
      provider: 'gmail',
      credential: { access_token: 'tok', refresh_token: 'ref' },
      values: {
        kind: 'mail',
        state: 'connecting',
        consent_expires_at: new Date(world.app.clock.now().getTime() + 10 * minute),
        external_id: 'race@example.com',
        external_name: 'race@example.com',
      },
    });
    const [{ id: mailbox_id }] = (await query(
      `insert into mailboxes (org_id, connection_id, owner_member_id, address, domain, state)
       values ($1, $2, $3, 'race@example.com', 'example.com', 'connecting') returning id`,
      [org_id, connection_id, people.dana.membershipId],
    )) as [{ id: string }];
    world.answer(({ url }) =>
      url.includes('/profile')
        ? Response.json({ emailAddress: 'race@example.com', historyId: '10' })
        : Response.json({}),
    );
    await world.worker.add('connection.health_check', { org_id, connection_id });
    expect(outcomes(await world.workThrough(), 'connection.health_check')).toEqual(['done']);
    const queued = await world.worker.queued('mail.check_sending');
    expect(queued).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          payload: expect.objectContaining({ org_id, mailbox_id }),
          key: `mail.check_sending:${mailbox_id}`,
        }),
      ]),
    );
  });
});
