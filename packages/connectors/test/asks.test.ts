/**
 * What the host does beside a read and a write: it holds a connection to what a person chose for it, writes where
 * no connection is, says whose the last call was and whether an access has ended, and never lets one account be
 * connected twice.
 */
import type { ApiCaller } from '@superseo/api-contract/ports';
import { type Build, createBuild } from '@superseo/testing/builders/build';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { codonic, tidewater } from '@superseo/testing/world';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import type { Connector } from '../src/core/adapter.ts';
import { ConnectorError } from '../src/core/errors.ts';
import { formerNamesOf, withFormerNames } from '../src/core/former-names.ts';
import { loadConnectors } from '../src/core/load.ts';
import { createConnectorPort } from '../src/core/port.ts';
import {
  customerId,
  deleted,
  madeSecret,
  subscription,
  subscriptionAnswer,
  subscriptionId,
} from './nimerpay.recordings.ts';
import { consentConnector, keyConnector } from './sample.ts';
import { app, createSetting, type Setting, status } from './setting.ts';

const orgId = codonic.id;
const all = await loadConnectors();
const real = (key: string) => all.find(({ provider }) => provider === key) as Connector;
/** Its searches are about the site that they name, and its answers about what they answer. */
const sites: Connector = {
  ...(keyConnector as Connector),
  resources: { arg: 'words', none: ['post'] },
  writes: {
    ...keyConnector.writes,
    reply: { ...keyConnector.writes.reply, target: ({ to }: { to: string }) => to } as never,
  },
};

let setting: Setting;
let build: Build;
beforeAll(async () => {
  setting = await createSetting([
    sites,
    consentConnector,
    real('indexnow'),
    real('nimerpay'),
    real('web_search'),
  ]);
  build = createBuild(setting.database.owner, setting.clock);
});
afterAll(() => setting.database.drop());

const owner = (text: string) => setting.database.pool('superseo_owner').query(text);
const caught = (work: Promise<unknown>): Promise<ConnectorError> =>
  setting.drive(work).then(
    () => Promise.reject(new Error('It did not fail')),
    (error: unknown) => (error instanceof ConnectorError ? error : Promise.reject(error)),
  );
let accounts = 0;
async function connect(): Promise<string> {
  const { host, asOmar } = setting;
  accounts += 1;
  setting.provider(() => ({ name: 'Codonic' }));
  const values = { account_id: `account-${accounts}`, api_key: `marker-key-${accounts}` };
  const made = await host.connect.accept(orgId, { provider: 'x', values, can_write: true });
  const { connection_id } = await asOmar('connection.connect', (call) => host.connect.complete(call, made));
  await host.check(orgId, connection_id);
  return connection_id;
}
const set = (id: string, values: object) =>
  setting.inOrg(({ trx }) => trx.updateTable('connections').set(values).where('id', '=', id).execute());
const search = (connection_id: string, words: string, more: object = {}) =>
  setting.host.read(orgId, { provider: 'x', connection_id, method: 'search', args: { words }, ...more });

describe('what a person chose for a connection', () => {
  test('is all that it reads, and an empty choice is everything that was granted', async () => {
    const id = await connect();
    setting.provider(() => ({ posts: [], next: null }));
    await search(id, 'shop.example');
    await set(id, { selected_resources: ['Shop.example', 'blog.example'] });
    await search(id, 'shop.example');
    setting.asked.length = 0;
    const refused = await caught(search(id, 'other.example'));
    expect(refused).toMatchObject({ kind: 'not_selected', provider: 'x' });
    expect(refused.message).toBe('other.example is not among what was chosen for this connection to X');
    expect(setting.asked).toEqual([]);
    // It is the choice of a person, and no fault of the connection.
    expect(await setting.row(id)).toMatchObject({ state: 'healthy', last_error: null });
  });

  test('is all that it writes, and a write that was refused may be made once it is chosen', async () => {
    const id = await connect();
    await set(id, { selected_resources: ['post-1'] });
    setting.provider(({ url }) => (url.endsWith('/me') ? { name: 'Codonic' } : { id: 'made' }));
    const reply = (to: string) =>
      setting.host.write(orgId, {
        connection_id: id,
        method: 'reply',
        args: { to, text: 'Yes' },
        key: `reply-to-${to}`,
      });
    expect((await reply('post-1')).answer).toEqual({ id: 'made' });
    setting.asked.length = 0;
    expect(await caught(reply('post-2'))).toMatchObject({ kind: 'not_selected', happened: 'no' });
    expect(setting.asked).toEqual([]);
    await set(id, { selected_resources: ['post-1', 'post-2'] });
    expect((await reply('post-2')).answer).toEqual({ id: 'made' });
    // What is about none of them needs no choice.
    const post = { connection_id: id, method: 'post', args: { text: 'Hello' }, key: 'a-post' };
    expect((await setting.host.write(orgId, post)).answer).toEqual({ id: 'made' });
  });

  test('is told to the caller of an operation as a state that a person can change', async () => {
    const id = await connect();
    await set(id, { selected_resources: ['shop.example'] });
    const port = createConnectorPort(setting.host);
    const work = setting.asOmar('fact.list', (call) =>
      port.call(call, {
        provider: 'x',
        connection_id: id,
        method: 'search',
        args: { words: 'other.example' },
      }),
    );
    await expect(work).rejects.toMatchObject({
      refusal: { reason: 'state', next: { operation: 'connection.update' } },
    });
  });
});

describe('which operations are about what a person chose', () => {
  const choosing = all.filter(({ resources }) => resources !== undefined);
  const operationsOf = ({ reads, writes }: Connector) => Object.entries({ ...reads, ...writes });

  test('every adapter that grants more than one thing says it', () => {
    expect(choosing.map(({ provider }) => provider).sort()).toEqual([
      'app_store_connect',
      'bing_webmaster',
      'cdn_logs',
      'chrome_web_store',
      'github',
      'google_analytics',
      'google_play',
      'google_postmaster',
      'google_search_console',
    ]);
  });

  test.each(choosing.map((connector) => [connector.provider, connector] as const))(
    'each operation of %s names it, or is about none',
    (_, connector) => {
      const { arg, none } = connector.resources ?? { arg: '', none: [] };
      const silent = operationsOf(connector)
        .filter(([name, { args, target }]) => {
          if (none.includes(name) || target !== undefined) return false;
          let shape: unknown = args;
          while (typeof shape === 'object' && shape !== null && !('shape' in shape)) {
            const { def } = shape as { def?: { innerType?: unknown; in?: unknown } };
            shape = def?.innerType ?? def?.in;
          }
          return !Object.hasOwn((shape as { shape?: object } | undefined)?.shape ?? {}, arg);
        })
        .map(([name]) => name);
      expect(silent).toEqual([]);
    },
  );

  test('an operation is held to the choice under its former name as under its present one', async () => {
    const connector = real('github');
    const { reads, writes } = formerNamesOf('github');
    const none = connector.resources?.none ?? [];
    const ran: string[] = [];
    const all = <One extends { args: unknown }>(kind: Readonly<Record<string, One>>) =>
      Object.fromEntries(
        Object.entries(kind).map(([name, one]) => [
          name,
          { ...one, args: z.any(), answer: z.any(), repeat: 'safe', run: async () => void ran.push(name) },
        ]),
      );
    const github = withFormerNames({
      ...connector,
      connect: { kind: 'key' },
      reads: all(connector.reads),
      writes: all(connector.writes),
    } as unknown as Connector);
    const own = await createSetting([github, sites]);
    try {
      const { external_id } = await buildConnection(createBuild(own.database.owner, own.clock), {
        org_id: orgId,
        provider: 'github',
        state: 'healthy',
        credential_kind: 'app_installation',
        credential_place: 'provider_apps',
        external_id: 'installation-1',
        can_write: true,
        selected_resources: ['codonic/pad'],
        granted_resources: JSON.stringify([
          { ref: 'codonic/pad', name: 'pad' },
          { ref: 'codonic/books', name: 'books' },
        ]),
      });
      const { id: connection_id } = await own.inOrg(({ trx }) =>
        trx
          .selectFrom('connections')
          .select('id')
          .where('external_id', '=', external_id)
          .executeTakeFirstOrThrow(),
      );
      own.apps.set('github@', app('{}'));
      const outcome = (work: Promise<unknown>) =>
        own.drive(work).then(
          () => 'ran',
          (error: ConnectorError) => error.kind,
        );
      const args = { repository: 'codonic/books', thread: { repository: 'codonic/books' } };
      expect(Object.keys(reads)).toContain('search.issues');
      for (const [before, now] of Object.entries(reads)) {
        const ask = (method: string) =>
          outcome(own.host.read(orgId, { provider: 'github', connection_id, method, args }));
        expect([before, await ask(before)]).toEqual([before, await ask(now)]);
        if (none.includes(now)) expect([before, await ask(before)]).toEqual([before, 'ran']);
      }
      for (const [before, now] of Object.entries(writes)) {
        const ask = (method: string) =>
          outcome(own.host.write(orgId, { connection_id, method, args, key: `a-${method}` }));
        expect([before, await ask(before)]).toEqual([before, await ask(now)]);
      }
      expect(ran).toContain('search_discussions');
      expect(ran).not.toContain('repository');
    } finally {
      await own.database.drop();
    }
  });

  test('a public repository that was never granted is read, and one that was granted and not chosen is not', async () => {
    const id = await connect();
    const { resources } = sites;
    expect(real('github').resources?.are_public).toBe(true);
    Object.assign(sites, { resources: { ...resources, are_public: true } });
    try {
      await set(id, {
        selected_resources: ['codonic/pad'],
        granted_resources: JSON.stringify([
          { ref: 'codonic/pad', name: 'pad' },
          { ref: 'codonic/books', name: 'books' },
        ]),
      });
      setting.provider(() => ({ posts: [], next: null }));
      await search(id, 'codonic/pad');
      await search(id, 'elsewhere/tool');
      expect((await caught(search(id, 'codonic/Books'))).kind).toBe('not_selected');
    } finally {
      Object.assign(sites, { resources });
    }
  });
});

test('two people who connect one account at once get one connection, and the second is told', async () => {
  const { host, asOmar, row } = setting;
  setting.provider(() => ({ name: 'Codonic' }));
  const begin = async (account_id: string) => {
    const values = { account_id, api_key: 'marker-key-of-two' };
    const made = await host.connect.accept(orgId, { provider: 'x', values, can_write: false });
    return (await asOmar('connection.connect', (call) => host.connect.complete(call, made))).connection_id;
  };
  const first = await begin('account-of-two');
  const second = await begin('another-account');
  await set(second, { external_id: 'account-of-two' });
  expect(await host.check(orgId, first)).toBe('healthy');
  expect(await caught(host.check(orgId, second))).toMatchObject({ kind: 'already_connected', provider: 'x' });
  expect((await row(second)).state).toBe('connecting');
});

test('and where neither saw the other, the index of the table tells the second', async () => {
  const { host, inOrg, asOmar } = setting;
  setting.provider(() => ({ name: 'Codonic' }));
  const begin = async (account_id: string) => {
    const values = { account_id, api_key: 'marker-key-of-a-race' };
    const made = await host.connect.accept(orgId, { provider: 'x', values, can_write: false });
    return (await asOmar('connection.connect', (call) => host.connect.complete(call, made))).connection_id;
  };
  const [first, second] = [await begin('account-of-a-race'), await begin('beside-the-race')];
  await set(second, { external_id: 'account-of-a-race' });
  const [one, two] = [await host.look(orgId, first), await host.look(orgId, second)];
  let late: Promise<unknown> = Promise.resolve();
  await inOrg(async (call) => {
    await host.settle(call, first, one);
    // It begins before the first has committed, and waits for it at the index.
    late = inOrg((other) => host.settle(other, second, two)).catch((error: unknown) => error);
    for (let looks = 0; ; looks += 1) {
      const { rows } = await sql`select 1 from pg_locks where not granted
        and pid in (select pid from pg_stat_activity where datname = current_database())`.execute(call.trx);
      if (rows.length > 0) break;
      if (looks > 5_000) throw new Error('The second one does not wait');
    }
  });
  expect(await late).toMatchObject({ kind: 'already_connected' });
});

test('a connection says for which run it was last used, and a run that is not there fails nothing', async () => {
  const id = await connect();
  setting.provider(() => ({ posts: [], next: null }));
  const run = await buildRun(build, { org_id: orgId });
  await search(id, 'seo', { run_id: run.id });
  expect(await setting.row(id)).toMatchObject({
    last_used_run_id: run.id,
    last_used_at: setting.clock.now(),
  });
  await search(id, 'seo');
  expect((await setting.row(id)).last_used_run_id).toBeNull();

  setting.provider(() => ({ id: 'made' }));
  await setting.host.write(orgId, {
    connection_id: id,
    method: 'post',
    args: { text: 'Hi' },
    key: 'for-a-run',
    run_id: run.id,
  });
  expect((await setting.row(id)).last_used_run_id).toBe(run.id);
  setting.provider(() => ({ posts: [], next: null }));
  await search(id, 'seo', { run_id: 'a0000000-0000-4000-8000-0000000000ff' });
  expect((await setting.row(id)).last_used_run_id).toBeNull();

  // An agent that asks through the port is the run.
  const port = createConnectorPort(setting.host);
  await setting.asOmar('fact.list', (call) =>
    port.call(
      { ...call, caller: { kind: 'platform_agent', runId: run.id, orgId } as unknown as ApiCaller },
      { provider: 'x', connection_id: id, method: 'search', args: { words: 'seo' } },
    ),
  );
  expect((await setting.row(id)).last_used_run_id).toBe(run.id);
});

describe('whether an access has ended', () => {
  const ended = async (more: Partial<Connector>, answers: () => unknown = () => ({})) => {
    const id = await connect();
    Object.assign(sites, { revoke: undefined, revoke_ends: undefined, ...more });
    setting.provider(answers);
    return setting.drive(setting.host.connect.revoke(orgId, id));
  };
  const revoke: Connector['revoke'] = async ({ http }) => {
    await http.send({ method: 'DELETE', url: 'https://api.sample.example/me', answer: 'nothing' });
  };

  test('only a provider that did it says so', async () => {
    expect(await ended({ revoke })).toBe(true);
    expect(await ended({})).toBe(false);
    expect(await ended({ revoke }, () => status(500))).toBe(false);
    expect(await ended({ revoke: async () => false })).toBe(false);
    expect(await ended({ revoke, revoke_ends: 'less' })).toBe(false);
  });

  test('every adapter says what its own call can end', () => {
    const says = all.flatMap(({ provider, revoke: has, revoke_ends = 'access' }) =>
      has === undefined ? [] : [[provider, revoke_ends]],
    );
    expect(Object.fromEntries(says)).toEqual({
      bluesky: 'less',
      github: 'access',
      mastodon: 'access',
      x: 'access',
    });
  });
});

describe('what the platform reads for itself', () => {
  const nobody = '00000000-0000-0000-0000-000000000000';
  const request = {
    provider: 'web_search',
    connection_id: null,
    method: 'search',
    args: { query: 'collaborative code pads', limit: 5 },
  };
  const results = () => ({
    query: 'collaborative code pads',
    results: [{ title: 'Pads', url: 'https://forum.example/a', content: 'Of code' }],
    unresponsive_engines: [],
  });
  const used = async () =>
    (
      await owner(`select org_id, answer from idempotency_keys
        where caller = 'connector-use' and key like 'web_search@%'`)
    ).rows;

  test('is answered, and is the use of no organization', async () => {
    setting.apps.set('web_search@', app('', { credential: null }));
    setting.provider(results);
    // By the number that some callers still give, and by none.
    for (const reader of [null, nobody]) {
      const { answer } = await setting.drive(setting.host.read(reader, request));
      expect(answer).toMatchObject({ results: [{ url: 'https://forum.example/a' }] });
    }
    expect(setting.asked).toHaveLength(2);
    expect(await used()).toEqual([]);
    await setting.drive(setting.host.read(orgId, request));
    expect(await used()).toEqual([{ org_id: orgId, answer: { used: 1 } }]);
    // The refusal is that of the provider, and no fault of ours in its place.
    setting.provider(() => status(500));
    expect((await caught(setting.host.read(null, request))).kind).toBe('unavailable');
    expect(setting.faults).toEqual([]);
  });

  test('leaves no raw file, which nothing would remove', async () => {
    const keys: string[] = [];
    const onRaw = ({ key }: { key: string }) => void keys.push(key);
    setting.provider(results);
    await setting.drive(setting.host.read(null, { ...request, keep_raw: true, onRaw }));
    expect(keys).toEqual([]);
  });

  test('goes over no connection', async () => {
    const id = await connect();
    setting.asked.length = 0;
    const over = { provider: 'x', connection_id: id, method: 'search', args: { words: 'seo' } };
    expect((await caught(setting.host.read(null, over))).kind).toBe('invalid');
    expect(setting.asked).toEqual([]);
  });
});

test('raw answers are kept for who takes their key, and for nobody else', async () => {
  const id = await connect();
  setting.provider(() => ({ posts: [], next: null }));
  const put = vi.spyOn(setting.files, 'put');
  expect(await search(id, 'seo')).toMatchObject({ raw: null });
  expect(await search(id, 'seo', { keep_raw: true })).toMatchObject({ raw: null });
  const keys: string[] = [];
  const onRaw = ({ key }: { key: string }) => void keys.push(key);
  await search(id, 'seo', { onRaw, keep_raw: false });
  expect(put).not.toHaveBeenCalled();
  const { raw } = (await search(id, 'seo', { onRaw })) as { raw: { key: string } };
  expect(keys).toEqual([raw.key]);
  put.mockRestore();
});

describe('what cannot be written down after an answer', () => {
  /** The table takes nothing of this caller, as when the organization is deleted meanwhile. */
  const blocked = async (work: () => Promise<void>) => {
    await owner(`alter table idempotency_keys
      add constraint no_use check (caller <> 'connector-use') not valid`);
    await owner(`alter table connections add constraint no_last_use
      check (last_used_at is null or last_used_at < '2027-01-01') not valid`);
    setting.faults.length = 0;
    try {
      await work();
    } finally {
      await owner('alter table idempotency_keys drop constraint no_use');
      await owner('alter table connections drop constraint no_last_use');
    }
  };

  test('fails no read, and is told to the log', async () => {
    setting.apps.set('web_search@', app('', { credential: null }));
    const id = await connect();
    await blocked(async () => {
      setting.provider(() => ({ query: 'pads', results: [], unresponsive_engines: [] }));
      const request = {
        provider: 'web_search',
        connection_id: null,
        method: 'search',
        args: { query: 'pads', limit: 5 },
      };
      const { answer } = await setting.drive(setting.host.read(orgId, request));
      expect(answer).toMatchObject({ results: [] });
      setting.provider(() => ({ posts: [], next: null }));
      expect((await search(id, 'seo')).answer).toEqual([]);
      expect(setting.faults).toEqual([
        'The use of a quota could not be written down',
        'The last use of a connection could not be written down',
      ]);
    });
  });

  test('makes no write one of which nobody knows the outcome', async () => {
    const id = await connect();
    setting.provider(() => ({ id: 'made' }));
    const post = { connection_id: id, method: 'post', args: { text: 'Hello' }, key: 'a-post-that-went-out' };
    await blocked(async () => {
      expect(await setting.host.write(orgId, post)).toMatchObject({
        answer: { id: 'made' },
        repeated: false,
      });
    });
    expect(await setting.host.write(orgId, post)).toMatchObject({ answer: { id: 'made' }, repeated: true });
    expect(setting.asked).toHaveLength(1);
  });
});

describe('a write with no connection', () => {
  test('goes to a public source once for its key', async () => {
    const { host, asked } = setting;
    setting.provider(() => new Response(null, { status: 200 }));
    const args = { host: 'www.shop.example', key: 'a1b2c3d4e5f60718', urls: ['https://www.shop.example/a'] };
    const request = { provider: 'indexnow', connection_id: null, method: 'submit', args, key: 'send-1' };
    const { answer } = await host.write(orgId, request);
    expect(answer).toEqual({ outcome: 'received', urls: 1 });
    expect((await host.write(orgId, request)).answer).toEqual(answer);
    expect(asked).toHaveLength(1);
    // The same key of another organization is another write.
    await host.write(tidewater.id, request);
    expect(asked).toHaveLength(2);
  });

  const payments = { api_key: 'np_test_marker_payment', webhook_secret: madeSecret('marker') };
  const ending = {
    provider: 'nimerpay',
    connection_id: null,
    method: 'cancel_subscription',
    args: { system: 'sandbox', subscription: subscriptionId, when: 'period_end' },
    key: 'the-approval',
  } as const;

  test('goes to the payment provider with the key of the platform, and is asked again after a crash', async () => {
    const { host, asked, apps } = setting;
    expect((await caught(host.write(orgId, ending))).kind).toBe('not_connected');
    apps.set('nimerpay@', app(JSON.stringify(payments)));
    setting.provider(() => status(500));
    expect(await caught(host.write(orgId, ending))).toMatchObject({ kind: 'unavailable' });
    setting.provider(() => ({ environment: 'sandbox', data: subscription }));
    expect((await setting.drive(host.write(orgId, ending))).answer).toEqual(subscriptionAnswer);
    expect(asked).toMatchObject([
      {
        method: 'POST',
        url: `https://sandbox.billing.office.codonic.dev/api/v1/subscriptions/${subscriptionId}/cancel`,
        token: payments.api_key,
      },
    ]);
    await host.write(orgId, ending);
    expect(asked).toHaveLength(1);
  });

  test('takes the key from before the change only where that is of the system that is asked', async () => {
    const { host, asked, apps } = setting;
    const next = { ...payments, api_key: 'np_live_marker_payment' };
    apps.set('nimerpay@', app(JSON.stringify(next), { previous: JSON.stringify(payments) }));
    setting.provider(() => ({ environment: 'sandbox', data: subscription }));
    await setting.drive(host.write(orgId, { ...ending, key: 'of the sandbox' }));
    expect(asked).toMatchObject([{ token: payments.api_key }]);
    const live = { ...ending, args: { ...ending.args, system: 'live' }, key: 'of the live one' };
    // This program is no production, so the live key opens nothing, and the other one is of the sandbox.
    expect((await caught(host.write(orgId, live))).kind).toBe('app_refused');
    expect(asked).toHaveLength(1);
    apps.set('nimerpay@', app(JSON.stringify(payments)));
  });

  test('is made for no organization too, where the key of the provider is enough', async () => {
    const { host, asked, apps } = setting;
    apps.set('nimerpay@', app(JSON.stringify(payments)));
    setting.provider(() => ({ environment: 'sandbox', data: deleted }));
    const forgetting = {
      provider: 'nimerpay',
      connection_id: null,
      method: 'delete_customer',
      args: { system: 'sandbox', organization_id: codonic.id },
      key: 'customer.delete',
    } as const;
    const kept = async () =>
      (await owner("select count(*)::int as n from idempotency_keys where caller = 'connector:nimerpay'"))
        .rows[0];
    const before = await kept();
    const { answer, repeated } = await setting.drive(host.write(null, forgetting));
    expect([answer, repeated]).toMatchObject([{ id: customerId }, false]);
    // Nothing of ours remembers it, so it is sent again, and NimerPay knows it by its key.
    await setting.drive(host.write(null, forgetting));
    expect(asked).toHaveLength(2);
    setting.provider(() => status(503));
    expect((await caught(host.write(null, forgetting))).kind).toBe('unavailable');
    expect(await kept()).toEqual(before);

    setting.provider(() => new Response(null, { status: 202 }));
    const args = { host: 'www.shop.example', key: 'a1b2c3d4e5f60718', urls: ['https://www.shop.example/a'] };
    const submit = { provider: 'indexnow', connection_id: null, method: 'submit', args, key: 'nobody' };
    await expect(host.write(null, submit)).rejects.toThrow('could happen twice');
    const of = { connection_id: await connect(), method: 'reply', args: {}, key: 'nobody' };
    setting.asked.length = 0;
    await expect(host.write(null, of)).rejects.toThrow('belongs to an organization');
    expect(setting.asked).toEqual([]);
  });

  test('is refused where a customer connects their own', async () => {
    const request = {
      provider: 'x',
      connection_id: null,
      method: 'post',
      args: { text: 'Hi' },
      key: 'nobody',
    };
    setting.provider(() => ({ id: 'made' }));
    expect((await caught(setting.host.write(orgId, request))).kind).toBe('not_connected');
    expect(setting.asked).toEqual([]);
  });

  test('is decided by a person where nobody knows whether it happened', async () => {
    const { host, inOrg } = setting;
    const to = { provider: 'indexnow', connection_id: null, key: 'in-doubt' } as const;
    const args = { host: 'www.shop.example', key: 'a1b2c3d4e5f60718', urls: ['https://www.shop.example/a'] };
    setting.provider(() => status(500));
    expect((await caught(host.write(orgId, { ...to, method: 'submit', args }))).happened).toBe('unknown');
    await inOrg((call) => host.decideWrite(call, to, { happened: false }));
    setting.provider(() => new Response(null, { status: 202 }));
    const { answer } = await host.write(orgId, { ...to, method: 'submit', args });
    expect(answer).toEqual({ outcome: 'key_pending', urls: 1 });
  });
});
