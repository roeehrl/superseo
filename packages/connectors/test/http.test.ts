import { generateKeyPairSync, verify } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createTestClock } from '@superseo/testing';
import { expect, test } from 'vitest';
import { z } from 'zod';
import type { ConnectorError } from '../src/core/errors.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { createHttp, type HttpOptions, hostMatches } from '../src/core/http.ts';
import { normalizePem, signJwt } from '../src/core/jwt.ts';
import { createOutsideFetch, isPublicIp } from '../src/core/outside-fetch.ts';
import { createPace } from '../src/core/pace.ts';
import { readPages } from '../src/core/pages.ts';
import {
  createRecorder,
  RecordingError,
  recordingSchema,
  replay,
  shapeDifferences,
} from '../src/core/recording.ts';
import { createRedactor } from '../src/core/redact.ts';
import { drive } from '../src/core/suite.ts';
import { recorded } from './sample.ts';

const url = 'https://api.example.test/things';
const ok = z.object({ id: z.string() });

type Answer = Response | Error | (() => Promise<Response>);
function setUp(answers: Answer[], more: Partial<HttpOptions> = {}) {
  const clock = createTestClock();
  const asked: { url: string; method: string; headers: Headers; body: unknown; at: number }[] = [];
  const kept: Exchange[] = [];
  let arrived = 0;
  const start = clock.now().getTime();
  const http = createHttp({
    provider: 'example',
    name: 'Example',
    hosts: ['api.example.test'],
    clock,
    redactor: createRedactor(['the-secret-token']),
    fetch: (async (to: string, init: RequestInit) => {
      const at = clock.now().getTime() - start;
      asked.push({
        url: to,
        method: init.method ?? '',
        headers: new Headers(init.headers),
        body: init.body,
        at,
      });
      const answer = answers.shift();
      if (answer === undefined) throw new Error('Asked too often');
      if (answer instanceof Error) throw answer;
      return typeof answer === 'function' ? answer() : answer;
    }) as unknown as typeof fetch,
    authorize: ({ headers }) => headers.set('authorization', 'Bearer the-secret-token'),
    keep: async (exchange) => {
      kept.push(exchange);
    },
    arrived: () => {
      arrived += 1;
    },
    ...more,
  });
  return { http, clock, asked, kept, arrived: () => arrived };
}
const failure = (work: Promise<unknown>) =>
  work.then(
    () => Promise.reject(new Error('It did not fail')),
    (error: unknown) => error as ConnectorError,
  );
const broken = (code: string) =>
  Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(), { code }) });

test('sends the credential, the parameters and JSON, and reads the answer by its schema', async () => {
  const { http, asked, arrived } = setUp([Response.json({ id: '1', more: true })]);
  const answer = await http.send({
    method: 'POST',
    url,
    query: { a: 1, none: undefined, list: ['x', 'y'] },
    json: { text: 'hi' },
    answer: ok,
  });
  expect(answer.body).toEqual({ id: '1' });
  expect(asked[0]).toMatchObject({ url: `${url}?a=1&list=x&list=y`, method: 'POST', body: '{"text":"hi"}' });
  expect(asked[0]?.headers.get('authorization')).toBe('Bearer the-secret-token');
  expect(arrived()).toBe(1);
});

test('tries a read three times, one and four seconds apart', async () => {
  const { http, clock, asked } = setUp([
    new Response('', { status: 500 }),
    broken('ECONNRESET'),
    Response.json({ id: '1' }),
  ]);
  const answer = await drive(clock, http.send({ url, answer: ok }));
  expect(answer.body.id).toBe('1');
  expect(asked.map(({ at }) => at)).toEqual([0, 1_000, 5_000]);
});

test('sends a write again only when the first one surely did not arrive', async () => {
  const write = { method: 'POST', url, json: {}, answer: ok } as const;
  const refused = setUp([broken('ECONNREFUSED'), Response.json({ id: '1' })]);
  const answer = await drive(refused.clock, refused.http.send(write));
  expect(answer.body.id).toBe('1');

  for (const lost of [broken('ECONNRESET'), new Response('', { status: 502 })]) {
    const { http, asked, arrived } = setUp([lost, Response.json({ id: '1' })]);
    expect(await failure(http.send(write))).toMatchObject({ kind: 'unavailable', happened: 'unknown' });
    expect(asked).toHaveLength(1);
    expect(arrived()).toBe(1);
  }
  // It was done, and what came back cannot be read.
  const odd = setUp([Response.json({ no: 'id' })]);
  expect(await failure(odd.http.send(write))).toMatchObject({
    kind: 'unexpected_answer',
    happened: 'unknown',
  });
  // A refusal is an answer.
  const no = setUp([Response.json({}, { status: 422 })]);
  expect(await failure(no.http.send(write))).toMatchObject({ kind: 'invalid', happened: 'no' });
  expect(no.arrived()).toBe(0);
});

test('gives up in time, also in the middle of a body', async () => {
  const slow = () =>
    Promise.resolve(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array([123]));
          },
        }),
      ),
    );
  const { http, clock } = setUp([slow]);
  const start = clock.now().getTime();
  const answer = failure(http.send({ method: 'POST', url, answer: ok, timeout_ms: 5_000 }));
  expect(await drive(clock, answer)).toMatchObject({ kind: 'timeout', happened: 'unknown' });
  expect(clock.now().getTime() - start).toBe(5_000);
  expect(clock.waiting).toBe(0);
});

test('keeps the answer as it came before it reads it, with no credential in it', async () => {
  const { http, kept } = setUp([Response.json({ echo: 'the-secret-token', mail: 'a@b.example', id: 5 })]);
  const error = await failure(http.send({ url, answer: ok }));
  expect(error.message).toBe('The answer of Example is not as expected: id (invalid_type)');
  expect(kept[0]?.response.json).toEqual({ echo: '[hidden]', mail: 'a@b.example', id: 5 });

  const token = setUp([Response.json({ id: 'x' })]);
  await token.http.send({ url, answer: ok, authorize: false });
  expect(token.kept).toEqual([]);
  expect(token.asked[0]?.headers.has('authorization')).toBe(false);
});

test('an error repeats no credential, and says the provider’s words', async () => {
  const { http } = setUp([Response.json({ why: 'bad token the-secret-token' }, { status: 401 })], {
    readError: ({ body }) => ({ message: (body as { why: string }).why, code: 'E1' }),
  });
  expect(await failure(http.send({ url, answer: ok }))).toMatchObject({
    kind: 'credential_refused',
    status: 401,
    code: 'E1',
    message: 'Example answered 401: bad token [hidden]',
  });
});

test('calls no other host, and takes the credential to no other host', async () => {
  const { http, asked } = setUp([]);
  for (const other of ['https://evil.test/', 'http://api.example.test/', 'https://a:b@api.example.test/']) {
    expect((await failure(http.send({ url: other, answer: ok }))).kind).toBe('invalid');
  }
  expect(asked).toEqual([]);

  const to = (location: string) => new Response(null, { status: 302, headers: { location } });
  const file = setUp([to('https://files.example.test/1'), new Response('a,b')], {
    downloads: ['files.example.test'],
  });
  expect((await file.http.send({ url, answer: 'text' })).body).toBe('a,b');
  expect(file.asked[1]?.headers.has('authorization')).toBe(false);
  const away = setUp([to('https://evil.test/1')]);
  expect((await failure(away.http.send({ url, answer: 'text' }))).kind).toBe('unexpected_answer');
  expect(hostMatches('a.example.test', ['*.example.test'])).toBe(true);
  expect(hostMatches('evilexample.test', ['*.example.test'])).toBe(false);
  expect(hostMatches('example.test', ['*.example.test'])).toBe(false);
});

test('refuses an answer that is too large', async () => {
  const { http } = setUp([new Response('x'.repeat(2_000))]);
  const error = await failure(http.send({ url, answer: 'text', max_bytes: 1_000 }));
  expect(error).toMatchObject({ kind: 'unexpected_answer' });
});

test('a provider paces its calls, and an organization has its share of the app', async () => {
  const clock = createTestClock();
  const taken: string[] = [];
  let full = 1;
  const pace = (longest_wait_ms: number) =>
    createPace({
      provider: 'google',
      name: 'Google',
      clock,
      orgId: 'org-1',
      connectionId: 'c-1',
      host: '',
      quota_shares: { 'org-1': 25 },
      longest_wait_ms,
      limits: [
        { name: 'calls', scope: 'connection', amount: 10, per_ms: 1_000 },
        { name: 'day', scope: 'app', amount: 200, per_ms: 86_400_000 },
      ],
      rates: {
        async take(limit, who) {
          taken.push(`${limit.name} ${who} ${limit.amount}`);
          if (full === 0) return { ok: true };
          full -= 1;
          return { ok: false, retry_at: new Date(clock.now().getTime() + 2_000) };
        },
      },
    });
  await drive(clock, pace(5_000)());
  expect(taken).toEqual([
    'google.calls connection:c-1 10',
    'google.calls connection:c-1 10',
    'google.day.share org:org-1 50',
    'google.day app:google 200',
  ]);
  full = 1;
  expect(await failure(pace(1_000)())).toMatchObject({ kind: 'rate_limited', status: null });
});

test('a list is read to its end, or to the most pages, and then says where to go on', async () => {
  const page = async (from: number | null) => ({ items: [from ?? 0], next: (from ?? 0) + 1 });
  expect(await readPages({ provider: 'x', page, most_pages: 3 })).toEqual({ items: [0, 1, 2], next: 3 });
  expect(await readPages({ provider: 'x', page, most_pages: 3, from: 3 })).toEqual({
    items: [3, 4, 5],
    next: 6,
  });
  expect(await readPages({ provider: 'x', page, most_pages: 9, enough: ([n]) => n === 1 })).toEqual({
    items: [0, 1],
    next: null,
  });
  const same = async () => ({ items: [], next: 1 });
  const paused = await readPages({
    provider: 'x',
    page: async (from: number | null) => ({ items: [from ?? 0], next: (from ?? 0) + 1, pause: from === 1 }),
    most_pages: 9,
  });
  expect(paused).toEqual({ items: [0, 1], next: 2 });
  await expect(readPages({ provider: 'x', page: same, most_pages: 9 })).rejects.toMatchObject({
    kind: 'unexpected_answer',
    provider: 'x',
  });
});

// ---------------------------------------------------------------------------------------------- recordings

test('a recording is taken clean and plays back what was asked, whoever asks', async () => {
  const recorder = createRecorder({
    fetch: (async () =>
      Response.json({
        id: '7',
        owner: 'Dana Reyes',
        mail: 'dana@codonic.dev',
        access_token: 'abc',
      })) as unknown as typeof fetch,
    replace: { 'Dana Reyes': 'A Person' },
  });
  await recorder.fetch(`${url}?b=2&a=1&key=real`, { headers: { authorization: 'Bearer real' } });
  const recording = recorder.recording({ provider: 'x', name: 'one thing', recorded_at: '2027-01-12' });
  expect(recording.exchanges[0]?.response.json).toEqual({
    id: '7',
    owner: 'A Person',
    mail: 'person@example.com',
    access_token: '[hidden]',
  });
  expect(JSON.stringify(recording)).not.toContain('real');

  const played = replay(recording);
  const answer = await played.fetch(`${url}?a=1&b=2&key=another`);
  expect(await answer.json()).toMatchObject({ id: '7' });
  expect(played.left()).toEqual([]);
  await expect(played.fetch(`${url}?a=1&b=2&key=another`)).rejects.toThrow(RecordingError);
  expect(recordingSchema.safeParse({ ...recording, recorded_at: null }).success).toBe(false);
});

test('an adapter that asks for what is not recorded is no failure of the provider', async () => {
  const { fetch } = replay(recorded('x', 'nothing'));
  const { http } = setUp([], { fetch });
  await expect(http.send({ url, answer: ok })).rejects.toThrow(RecordingError);
});

test('the nightly comparison says what of a recording is out of date', () => {
  const before = { rows: [{ id: '1', clicks: 3, note: null }], total: 1 };
  expect(shapeDifferences(before, { rows: [{ id: '2', clicks: 9, note: 'x', more: 1 }], total: 2 })).toEqual(
    [],
  );
  expect(shapeDifferences(before, { rows: [], total: 0 })).toEqual([]);
  expect(shapeDifferences(before, { rows: [{ id: 2, note: null }], total: 1 })).toEqual([
    '.rows[].id was string and is number',
    '.rows[].clicks is gone',
  ]);
  expect(shapeDifferences(before, { total: 1 })).toEqual(['.rows is gone']);
});

// ------------------------------------------------------------------------------------- the real outside edge

test('the network calls public addresses alone', async () => {
  for (const address of ['8.8.8.8', '2606:4700::1111']) expect(isPublicIp(address)).toBe(true);
  for (const address of [
    '10.1.2.3',
    '127.0.0.1',
    '169.254.169.254',
    '192.168.0.1',
    '::1',
    'fd00::1',
    '::ffff:10.0.0.1',
  ]) {
    expect(isPublicIp(address)).toBe(false);
  }
  const server = createServer((_, response) => response.writeHead(302, { location: '/on' }).end('here'));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const outside = createOutsideFetch();
    for (const host of ['127.0.0.1', 'localhost']) {
      const error = await outside(`http://${host}:${port}/`).then(
        () => null,
        (reason: unknown) => reason as Error & { cause?: unknown },
      );
      expect(String(error?.cause ?? error)).toContain('is not on the public internet');
    }
    const inside = await createOutsideFetch({ mayCall: () => true })(`http://localhost:${port}/`);
    expect(inside.status).toBe(302);
    expect(await inside.text()).toBe('here');
    const pinnedMixed = createOutsideFetch({
      resolvePinned: () => ['93.184.216.34', '127.0.0.1'],
    });
    const mixedError = await pinnedMixed(`http://mixed.example:${port}/`).then(
      () => null,
      (reason: unknown) => reason as Error & { cause?: unknown },
    );
    expect(String(mixedError?.cause ?? mixedError)).toContain('is not on the public internet');
    const pinnedAllowed = await createOutsideFetch({
      mayCall: () => true,
      resolvePinned: (host) => (host === 'pinned.example' ? '127.0.0.1' : undefined),
    })(`http://pinned.example:${port}/`);
    expect(pinnedAllowed.status).toBe(302);
  } finally {
    server.close();
  }
});

test('does not retry or mask a ZodError thrown inside authorize as unavailable', async () => {
  const schema = z.object({ model: z.string().regex(/^[a-z0-9-]+$/) });
  const { http, clock, asked } = setUp([Response.json({ id: '1' })], {
    authorize: () => {
      schema.parse({ model: '' });
    },
  });
  const start = clock.now().getTime();
  const error = await failure(http.send({ url, answer: ok }));
  expect(error.name).toBe('ZodError');
  expect(asked).toHaveLength(0);
  expect(clock.now().getTime() - start).toBe(0);
});

test('a signed token has the form that the providers check', () => {
  const pem = { type: 'pkcs8', format: 'pem' } as const;
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  for (const [algorithm, pair] of [
    ['ES256', ec],
    ['RS256', rsa],
  ] as const) {
    const raw = pair.privateKey.export(pem).toString();
    const singleLine = raw.replaceAll(/\r?\n/g, '');
    const spacedSingleLine = raw.replaceAll(/\r?\n/g, ' ');
    for (const private_key of [raw, raw.replaceAll('\n', '\\n'), singleLine, spacedSingleLine]) {
      const token = signJwt({ algorithm, private_key, key_id: 'K1', claims: { iss: 'me' } });
      const [head = '', body = '', signature = ''] = token.split('.');
      expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({
        alg: algorithm,
        typ: 'JWT',
        kid: 'K1',
      });
      const key = { key: pair.publicKey, dsaEncoding: 'ieee-p1363' } as const;
      expect(verify('sha256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))).toBe(
        true,
      );
    }
    expect(normalizePem(singleLine)).toBe(raw);
  }
  expect(() => signJwt({ algorithm: 'ES256', private_key: 'marker-key', claims: {} })).toThrow(
    /^The private key cannot be read$/,
  );
});
