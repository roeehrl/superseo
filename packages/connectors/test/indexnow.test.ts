import { createTestClock, createTestIds } from '@superseo/testing';
import { codonic, people } from '@superseo/testing/world';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/indexnow/index.ts';
import { createSetting } from './setting.ts';

const key = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const host = 'www.shop.example';
const guide = `https://${host}/guide`;
const args = { host, key, urls: [guide, `https://${host}/pricing`, guide] };
const sent = { host, key, urlList: [guide, `https://${host}/pricing`] };

const recording = (
  name: string,
  request: Exchange['request'],
  response: Partial<Exchange['response']>,
): Recording => ({
  provider: 'indexnow',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://www.indexnow.org/documentation and https://www.indexnow.org/faq',
  exchanges: [{ request, response: { status: 200, headers: {}, ...response } }],
});
const submitted = (name: string, response: Partial<Exchange['response']>, body: unknown = sent) =>
  recording(name, { method: 'POST', url: 'https://api.indexnow.org/indexnow', body }, response);

describeConnector(connector, {
  credential: null,
  check: {
    recording: recording(
      'the engines that take part',
      { method: 'GET', url: 'https://www.indexnow.org/searchengines.json' },
      {
        json: {
          bing: 'https://www.bing.com/indexnow/meta.json',
          yandex: 'https://www.yandex.com/indexnow/meta.json',
        },
      },
    ),
    works: ['urls.submit'],
  },
  reads: {},
  writes: {
    submit: {
      args,
      recording: submitted('two addresses, received', { text: '' }),
      answer: { outcome: 'received', urls: 2 },
    },
  },
});

const { submit } = connector.writes;

function submitOn(recorded: Recording, given: unknown = args) {
  const clock = createTestClock();
  const played = replay(recorded);
  const { context } = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000' },
  );
  return {
    played,
    clock,
    answer: drive(clock, submit.run(context, submit.args.parse(given), { key: 'placement-1' })),
  };
}

describe('what IndexNow answers', () => {
  test('202 means that the key file is looked at first', async () => {
    const { answer } = submitOn(submitted('a first notice', { status: 202, text: '' }));
    expect(await answer).toEqual({ outcome: 'key_pending', urls: 2 });
  });

  test('a key file in a folder is named', async () => {
    const key_location = `https://${host}/shop/${key}.txt`;
    const urls = [`https://${host}/shop/cups`];
    const { answer } = submitOn(
      submitted(
        'a key file in a folder',
        { text: '' },
        { host, key, keyLocation: key_location, urlList: urls },
      ),
      { host, key, key_location, urls },
    );
    expect(await answer).toEqual({ outcome: 'received', urls: 1 });
  });

  test.each([
    [undefined, '2027-01-12T09:10:00.000Z'],
    ['60', '2027-01-12T09:10:00.000Z'],
    ['3600', '2027-01-12T10:00:00.000Z'],
  ])('too many waits ten minutes at least and is not tried again (%s)', async (after, retry_at) => {
    const headers: Record<string, string> = after === undefined ? {} : { 'retry-after': after };
    const { answer, played } = submitOn(submitted('too many', { status: 429, headers, text: '' }));
    const error = await answer.catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind: 'rate_limited', status: 429, happened: 'no' });
    expect((error as { retry_at: Date }).retry_at.toISOString()).toBe(retry_at);
    expect(played.asked).toHaveLength(1);
  });

  test.each([
    [403, 'forbidden', 'IndexNow answered 403: The key file is not on the site, or does not hold this key'],
    [
      422,
      'invalid',
      'IndexNow answered 422: An address is not of this site, or the key does not have the right form',
    ],
  ])('%i is %s, in words', async (status, kind, message) => {
    const { answer } = submitOn(
      submitted('a refusal', { status, json: { errorCode: 'Refused', message: '', details: [] } }),
    );
    await expect(answer).rejects.toMatchObject({ kind, message, code: 'Refused' });
  });

  test('a request it cannot read, in the words of the service', async () => {
    const { answer } = submitOn(
      submitted('a bad request', {
        status: 400,
        json: {
          errorCode: 'InvalidRequestParameters',
          message: 'Invalid request',
          details: [{ target: 'urlList', message: 'The urlList field is required.' }],
        },
      }),
    );
    await expect(answer).rejects.toMatchObject({
      kind: 'invalid',
      code: 'InvalidRequestParameters',
      message: 'IndexNow answered 400: The urlList field is required.',
    });
  });
});

test.each([
  ['a short key', { key: 'short' }],
  ['another host', { urls: ['https://other.example/a'] }],
  ['no address', { urls: [] }],
  ['another protocol', { urls: [`ftp://${host}/a`] }],
  ['a key file on another host', { key_location: `https://other.example/${key}.txt` }],
  ['an address above the key file', { key_location: `https://${host}/shop/${key}.txt` }],
  [
    'more than one request takes',
    { urls: Array.from({ length: 10_001 }, (_, at) => `https://${host}/${at}`) },
  ],
])('refuses %s before anything is sent', (_, wrong) => {
  expect(submit.args.safeParse({ ...args, ...wrong }).success).toBe(false);
});

test('through the host: a notice goes out once for its key, and too many are waited for', async () => {
  const setting = await createSetting([connector]);
  try {
    const { host, asked, clock } = setting;
    const connection_id = setting.ids.next();
    await setting.inOrg(({ trx }) =>
      trx
        .insertInto('connections')
        .values({
          id: connection_id,
          org_id: codonic.id,
          provider: 'indexnow',
          kind: 'source',
          credential_kind: 'none',
          credential_place: 'none',
          can_write: true,
          external_id: 'indexnow',
          state: 'healthy',
          connected_at: clock.now(),
          connected_by: people.omar.membershipId,
        })
        .execute(),
    );
    const send = (write: string) =>
      setting.drive(host.write(codonic.id, { connection_id, method: 'submit', args, key: write }));

    setting.provider(() => new Response(null, { status: 202 }));
    expect(await send('placement-1')).toEqual({
      answer: { outcome: 'key_pending', urls: 2 },
      repeated: false,
    });
    expect(JSON.parse(asked[0]?.body ?? '')).toEqual(sent);
    expect(await send('placement-1')).toMatchObject({ repeated: true });
    expect(asked).toHaveLength(1);

    setting.provider(() => new Response(null, { status: 429 }));
    const until = new Date(clock.now().getTime() + 10 * 60_000);
    await expect(send('placement-2')).rejects.toMatchObject({ kind: 'rate_limited', retry_at: until });
    await expect(send('placement-2')).rejects.toMatchObject({ kind: 'rate_limited' });
    expect(asked).toHaveLength(1);
    expect(await setting.row(connection_id)).toMatchObject({ slowed_until: until });
  } finally {
    await setting.database.drop();
  }
});
