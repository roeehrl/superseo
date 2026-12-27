/** The signed events of the payment provider: which secrets count, and what kind of refusal each is. */
import { sign } from 'nimerpay-sdk/webhooks';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Credential } from '../src/core/adapter.ts';
import {
  CustomerStateChanged,
  customerStateSchema,
  readNotice,
  WebhookTest,
} from '../src/providers/nimerpay/notices.ts';
import { customerState, stateInEvent } from './nimerpay.recordings.ts';

/** Made of bytes, so that no text here looks like a key: the bytes 0 to 31, and others. */
const secretOf = (first: number) =>
  `whsec_${Buffer.from(Array.from({ length: 32 }, (_, at) => first + at)).toString('base64')}`;
const webhook_secret = secretOf(0);
const app = { api_key: 'np_test_made_up_71c3', webhook_secret };
const at = 1_799_744_400;
const body =
  '{"id":"evt_test_1","type":"webhook.test","timestamp":"2027-01-12T09:00:00Z","environment":"sandbox","product":"superseo","data":{"product":"superseo","endpoint_id":"whe_test_1","message":"A test from NimerPay. Nothing happened."}}';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: at * 1000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const read = (
  text: string,
  {
    signatures,
    id = 'evt_test_1',
    signed = at,
    ...credentials
  }: {
    readonly signatures?: string;
    readonly id?: string;
    readonly signed?: number;
    readonly app?: Credential | null;
    readonly previous?: Credential | null;
  } = {},
) =>
  readNotice({
    headers: {
      'webhook-id': id,
      'webhook-timestamp': `${signed}`,
      'webhook-signature': signatures ?? sign(webhook_secret, id, signed, text),
    },
    body: Buffer.from(text),
    app,
    previous: null,
    ...credentials,
  });
const event = (id: string, more: object) => {
  const envelope = { id, timestamp: '2027-01-12T09:00:00Z', environment: 'sandbox', product: 'superseo' };
  return JSON.stringify({ ...envelope, ...more });
};

describe('a signed event', () => {
  test('is read: one that was worked out by hand', () => {
    // The signature of NimerPay for these bytes, this id and this time.
    const read1 = read(body, { signatures: 'v1,uljE3LZzGATVLF/ew62gcfqZJZyZO867S+ZDkvhIqx4=' });
    expect(read1).toMatchObject({ ok: true, event: { id: 'evt_test_1', type: WebhookTest.TYPE } });
  });

  test('is refused when one byte is another, and when it was parsed and written again', () => {
    const signatures = sign(webhook_secret, 'evt_test_1', at, body);
    const no = { ok: false, reason: 'refused' };
    expect(read(body.replace('Nothing', 'Mothing'), { signatures })).toMatchObject(no);
    const spaced = body.replace(',"data"', ', "data"');
    const again = JSON.stringify(JSON.parse(spaced));
    expect(read(again, { signatures: sign(webhook_secret, 'evt_test_1', at, spaced) })).toMatchObject(no);
    expect(read(body, { id: 'evt_test_2' })).toMatchObject(no);
    expect(readNotice({ headers: {}, body: Buffer.from(body), app, previous: null })).toMatchObject(no);
  });

  test('may have two signatures, while the secret is changed there', () => {
    const [other, mine] = [secretOf(50), webhook_secret].map((one) => sign(one, 'evt_test_1', at, body));
    expect(read(body, { signatures: `${other} ${mine}` }).ok).toBe(true);
    expect(read(body, { signatures: `${other}` }).ok).toBe(false);
  });

  test.each([
    [300, true],
    [-300, true],
    [301, false],
    [-301, false],
  ])('that was signed %i seconds away is taken: %j', (seconds, isTaken) => {
    vi.setSystemTime((at + seconds) * 1000);
    expect(read(body).ok).toBe(isTaken);
  });

  test('of a type that nobody knows comes as it is', () => {
    const text = event('evt_test_1', { type: 'moon.risen', data: { is_full: true } });
    expect(read(text)).toMatchObject({ ok: true, event: { type: 'moon.risen', data: { is_full: true } } });
  });

  test('that holds no JSON, or lacks a field, is refused without what it says', () => {
    const quoted = read('a private word');
    expect(quoted).toEqual({
      ok: false,
      reason: 'refused',
      message: 'The message is signed, and is no JSON',
    });
    const lacking = read(event('evt_test_1', { type: CustomerStateChanged.TYPE, data: {} }));
    expect(lacking).toMatchObject({ reason: 'refused', message: expect.stringContaining('customer_id') });
  });

  test('of the other system is told apart', () => {
    const text = event('evt_test_1', { type: 'webhook.test', environment: 'live', data: {} });
    expect(read(text)).toMatchObject({ ok: false, reason: 'other_system' });
  });
});

describe('the secret', () => {
  test('is missing without a key, without a secret, and when it is no secret', () => {
    const none = { ok: false, reason: 'not_configured' };
    expect(read(body, { app: null })).toMatchObject(none);
    for (const wrong of [
      { webhook_secret },
      { api_key: 'a key of somebody else', webhook_secret },
      { api_key: app.api_key },
      { ...app, webhook_secret: '' },
      { ...app, webhook_secret: 'whsec_is not base64' },
    ]) {
      expect(read(body, { app: wrong })).toMatchObject(none);
    }
  });

  test('from before the change counts as long as it is of the same system', () => {
    const next = { api_key: 'np_test_of_tomorrow', webhook_secret: secretOf(90) };
    expect(read(body, { app: next }).ok).toBe(false);
    expect(read(body, { app: next, previous: app }).ok).toBe(true);
    const previous = { api_key: 'np_live_made_up', webhook_secret };
    expect(read(body, { app: next, previous })).toMatchObject({ ok: false, reason: 'refused' });
  });

  test('that is none takes no good one with it', () => {
    const broken = { ...app, webhook_secret: 'whsec_half a secret' };
    expect(read(body, { app: broken, previous: app }).ok).toBe(true);
    expect(read(body, { previous: broken }).ok).toBe(true);
  });
});

test('the state in an event is read as that of the customer is', () => {
  const read1 = read(event('evt_test_1', { type: CustomerStateChanged.TYPE, data: stateInEvent }));
  if (!read1.ok) throw new Error(read1.message);
  expect(customerStateSchema.parse(read1.event.data)).toEqual(customerState);
});
