/** The two real push services, against the vector of their RFC and against answers in their form. */
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto';
import { createTestClock } from '@superseo/testing';
import { describe, expect, it } from 'vitest';
import { createExpoPush, createPush, createWebPush, isPushService, type PushMessage } from '../index.ts';
import { encryptFor } from '../push/web.ts';

const bytes = (text: string) => Buffer.from(text, 'base64url');
const message: PushMessage = {
  title: 'Codonic',
  body: 'A connection was lost',
  url: 'https://app.superseo.example/connections',
  notification_id: 'n1',
  event: 'connection.lost',
  tag: 'n1',
  urgent: true,
  lasts_seconds: 600,
  category: null,
};

interface Asked {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: Uint8Array | string;
}
/** A network that gives these answers, one after the other, and keeps what was asked. */
function network(...answers: (Response | Error)[]) {
  const asked: Asked[] = [];
  const fetch: typeof globalThis.fetch = async (url, init) => {
    asked.push({
      url: String(url),
      headers: init?.headers as Record<string, string>,
      body: init?.body as Uint8Array | string,
    });
    const answer = answers.shift();
    if (answer === undefined) throw new Error('Nothing more was expected');
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { asked, fetch };
}

/** A browser: its keys, and what it reads of a body. RFC 8291 from the other side. */
function browser() {
  const own = createECDH('prime256v1');
  own.generateKeys();
  const auth = Buffer.alloc(16, 7);
  return {
    keys: { p256dh: own.getPublicKey().toString('base64url'), auth: auth.toString('base64url') },
    read(body: Uint8Array): unknown {
      const all = Buffer.from(body);
      const salt = all.subarray(0, 16);
      const sender = all.subarray(21, 21 + all.readUInt8(20));
      const sealed = all.subarray(21 + sender.length);
      const info = Buffer.concat([Buffer.from('WebPush: info\0'), own.getPublicKey(), sender]);
      const shared = Buffer.from(hkdfSync('sha256', own.computeSecret(sender), auth, info, 32));
      const key = Buffer.from(hkdfSync('sha256', shared, salt, 'Content-Encoding: aes128gcm\0', 16));
      const nonce = Buffer.from(hkdfSync('sha256', shared, salt, 'Content-Encoding: nonce\0', 12));
      const open = createDecipheriv('aes-128-gcm', key, nonce);
      open.setAuthTag(sealed.subarray(-16));
      const text = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]);
      expect(text.at(-1)).toBe(2);
      return JSON.parse(text.subarray(0, -1).toString());
    },
  };
}

const vapid = createECDH('prime256v1');
vapid.setPrivateKey(bytes('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'));
const publicKey = vapid.getPublicKey().toString('base64url');
const webWith = (fetch: typeof globalThis.fetch, privateKey = vapid.getPrivateKey().toString('base64url')) =>
  createWebPush({
    publicKey,
    privateKey,
    subject: 'https://app.superseo.example',
    fetch,
    clock: createTestClock(),
  });
const device = (values: object = {}) => ({
  id: 'd1',
  kind: 'web' as const,
  push_address: 'https://updates.push.services.mozilla.com/wpush/v2/abc',
  web_push_keys: browser().keys as unknown,
  ...values,
});

describe('web push', () => {
  it('encrypts as the example of RFC 8291, appendix A', () => {
    const body = encryptFor(
      'When I grow up, I want to be a watermelon',
      {
        p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      {
        privateKey: bytes('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
        salt: bytes('DGv6ra1nlYgDCS1FRnbzlw'),
      },
    );
    expect(body.toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('sends what the browser can read, and says who sends', async () => {
    const reader = browser();
    const { asked, fetch } = network(new Response(null, { status: 201 }));
    const [outcome] = await webWith(fetch).send([device({ web_push_keys: reader.keys })], message);
    expect(outcome).toEqual({ state: 'sent', ticket: null });
    const [request] = asked;
    expect(reader.read(request?.body as Uint8Array)).toMatchObject({ title: 'Codonic', url: message.url });
    expect(request?.headers).toMatchObject({ ttl: '600', urgency: 'high', 'content-encoding': 'aes128gcm' });
    const [, head = '', claims = '', signature = '', k] =
      /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(request?.headers.authorization ?? '') ?? [];
    expect(k).toBe(publicKey);
    expect(JSON.parse(bytes(claims).toString())).toMatchObject({
      aud: 'https://updates.push.services.mozilla.com',
      sub: 'https://app.superseo.example',
    });
    const point = vapid.getPublicKey();
    const x = point.subarray(1, 33).toString('base64url');
    const y = point.subarray(33).toString('base64url');
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x, y } });
    const signed = Buffer.from(`${head}.${claims}`);
    expect(verify('sha256', signed, { key, dsaEncoding: 'ieee-p1363' }, bytes(signature))).toBe(true);
  });

  it('tells a browser that is gone from a service that is down', async () => {
    const answers = [
      [new Response(null, { status: 410 }), 'refused'],
      [new Response(null, { status: 404 }), 'refused'],
      [new Response(null, { status: 503 }), 'later'],
      [new Response(null, { status: 429 }), 'later'],
      [new Response(null, { status: 400 }), 'failed'],
      [new TypeError('fetch failed'), 'later'],
    ] as const;
    for (const [answer, state] of answers) {
      const [outcome] = await webWith(network(answer).fetch).send([device()], message);
      expect(outcome?.state).toBe(state);
    }
  });

  it('posts to the push services of the browsers alone', async () => {
    const { asked, fetch } = network();
    for (const push_address of [
      'https://169.254.169.254/latest',
      'http://fcm.googleapis.com/fcm/send/a',
      'https://fcm.googleapis.com.evil.example/a',
      'https://fcm.googleapis.com:8443/a',
    ]) {
      expect(isPushService(push_address)).toBe(false);
      const [outcome] = await webWith(fetch).send([device({ push_address })], message);
      expect(outcome?.state).toBe('failed');
    }
    expect(asked).toEqual([]);
    expect(isPushService('https://web.push.apple.com/abc')).toBe(true);
    expect(isPushService('https://wns2-by3p.notify.windows.com/w/?token=a')).toBe(true);
  });

  it('fails and does not throw with wrong keys', async () => {
    const { fetch } = network();
    const wrong = await webWith(fetch, 'no key').send([device()], message);
    expect(wrong).toMatchObject([{ state: 'failed' }]);
    const keys = { p256dh: 'AAAA', auth: 'AAAA' };
    expect(await webWith(fetch).send([device({ web_push_keys: keys })], message)).toMatchObject([
      { state: 'failed' },
    ]);
  });
});

describe("Expo's push service", () => {
  const phone = (id: string) => ({
    id,
    kind: 'ios' as const,
    push_address: `ExponentPushToken[${id}]`,
    web_push_keys: null,
  });
  const expo = (fetch: typeof globalThis.fetch) => createExpoPush({ token: 'the token', fetch });

  it('sends with the token of the platform, and reads a ticket for each phone', async () => {
    const { asked, fetch } = network(
      Response.json({
        data: [
          { status: 'ok', id: 't1' },
          { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
          { status: 'error', message: 'slow', details: { error: 'MessageRateExceeded' } },
          { status: 'error', message: 'big', details: { error: 'MessageTooBig' } },
        ],
      }),
    );
    const outcomes = await expo(fetch).send(['a', 'b', 'c', 'd'].map(phone), message);
    expect(outcomes.map(({ state }) => state)).toEqual(['sent', 'refused', 'later', 'failed']);
    expect(asked[0]?.headers.authorization).toBe('Bearer the token');
    expect(JSON.parse(String(asked[0]?.body))[0]).toMatchObject({
      to: 'ExponentPushToken[a]',
      ttl: 600,
      priority: 'high',
      data: { url: message.url, notification_id: 'n1' },
    });
  });

  it('is asked again later when it is down', async () => {
    for (const answer of [
      new Response('', { status: 502 }),
      new TypeError('no'),
      Response.json({ odd: 1 }),
    ]) {
      expect(await expo(network(answer).fetch).send([phone('a')], message)).toMatchObject([
        { state: 'later' },
      ]);
    }
  });

  it('says afterwards what became of its tickets', async () => {
    const { fetch } = network(
      Response.json({
        data: { t1: { status: 'ok' }, t2: { status: 'error', details: { error: 'DeviceNotRegistered' } } },
      }),
    );
    expect(Object.fromEntries(await expo(fetch).receipts(['t1', 't2', 't3']))).toEqual({
      t1: 'delivered',
      t2: 'refused',
      t3: 'unknown',
    });
  });

  it('is one of two behind the port, and each answer stays with its device', async () => {
    const toExpo = network(Response.json({ data: [{ status: 'ok', id: 't1' }] }));
    const toWeb = network(new Response(null, { status: 410 }));
    const push = createPush({ expo: expo(toExpo.fetch), web: webWith(toWeb.fetch) });
    expect(await push.send([device(), phone('a')], message)).toEqual([
      { state: 'refused' },
      { state: 'sent', ticket: 't1' },
    ]);
  });
});
