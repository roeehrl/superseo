/** The payment provider. Its API is the one that the adapter defines: see the head of its file. */
import { createHash, createHmac } from 'node:crypto';
import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { Credential } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/nimerpay/index.ts';
import { readNotice } from '../src/providers/nimerpay/notices.ts';

const app = { api_key: 'made-up-payment-key-71c3', api_host: 'api.payments.example' };
const api = 'https://api.payments.example/v1';
const customer = 'cus_8Xk2';

type Asked = [method: string, path: string, json: unknown, body?: unknown, status?: number];
const recording = (name: string, ...asked: Asked[]): Recording => ({
  provider: 'nimerpay',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'The definition at the head of src/providers/nimerpay/index.ts',
  exchanges: asked.map(
    ([method, path, json, body, status = 200]): Exchange => ({
      request: { method, url: `${api}/${path}`, ...(body === undefined ? {} : { body }) },
      response: { status, headers: { 'content-type': 'application/json' }, json },
    }),
  ),
});

const account = { id: 'acc_superseo', name: 'SuperSEO' };
const paid = {
  next_invoice: { on: '2027-02-01', amount_cents: 9_900, currency: 'USD' },
  period_ends_on: '2027-02-01',
  ends_with_period: false,
  needs_card: false,
};
const ending = { ...paid, next_invoice: null, ends_with_period: true };
const nothing = { next_invoice: null, period_ends_on: null, ends_with_period: false, needs_card: true };
const invoice = {
  id: 'inv_102',
  number: '2027-0102',
  state: 'paid',
  issued_on: '2027-01-01',
  due_on: '2027-01-15',
  paid_on: '2027-01-01',
  period_from: '2027-01-01',
  period_to: '2027-01-31',
  amount_cents: 9_900,
  currency: 'USD',
  file_url: 'https://files.nimerpay.com/inv_102.pdf',
};
const draft = {
  ...invoice,
  id: 'inv_103',
  number: null,
  state: 'draft',
  due_on: null,
  paid_on: null,
  file_url: null,
};
const page = { url: 'https://billing.nimerpay.com/s/made-up', expires_at: '2027-01-12T09:10:00Z' };
const organization = { id: 'c0000000-0000-4000-8000-000000000001', name: 'Codonic' };

describeConnector(connector, {
  credential: null,
  app,
  check: {
    recording: recording('the account', ['GET', 'account', account]),
    works: ['billing.read', 'billing.write'],
  },
  connect: {
    given: { api_key: 'made-up-payment-key-of-tomorrow', api_host: app.api_host },
    recording: recording('the account', ['GET', 'account', account]),
    grant: { credential: null, external_id: 'acc_superseo', external_name: 'SuperSEO', resources: [] },
  },
  reads: {
    subscription: {
      args: { customer },
      recording: recording('a paid plan', ['GET', `customers/${customer}/subscription`, paid]),
      answer: paid,
      needs: ['next_invoice', 'next_invoice.on', 'period_ends_on', 'ends_with_period', 'needs_card'],
    },
    invoices: {
      args: { customer, limit: 2, cursor: null },
      recording: recording('the newest two', [
        'GET',
        `customers/${customer}/invoices?limit=2`,
        { invoices: [draft, invoice], next_cursor: 'before-102' },
      ]),
      answer: { invoices: [draft, invoice], next_cursor: 'before-102' },
      needs: [
        'invoices',
        'next_cursor',
        'invoices.0.state',
        'invoices.0.amount_cents',
        'invoices.1.issued_on',
      ],
    },
    portal_session: {
      args: { customer },
      recording: recording('a page', ['POST', `customers/${customer}/portal_sessions`, page]),
      answer: page,
      needs: ['url', 'expires_at'],
      is_unkept: true,
    },
  },
  writes: {
    change_subscription: {
      args: { customer, organization, price: 'price_team' },
      recording: recording('another price', [
        'PUT',
        `customers/${customer}/subscription`,
        paid,
        { price: 'price_team' },
      ]),
      answer: { ...paid, customer },
    },
    end_subscription: {
      args: { customer },
      recording: recording('an end', ['DELETE', `customers/${customer}/subscription`, ending]),
      answer: ending,
    },
  },
});

function at(...asked: Asked[]) {
  return atWith(app, ...asked);
}
function atWith(app: Credential, ...asked: Asked[]) {
  const clock = createTestClock();
  const played = replay(recording('a test', ...asked));
  const { context } = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: organization.id, app },
  );
  return { context, played, run: <R>(work: Promise<R>) => drive(clock, work) };
}

describe('the paid plan', () => {
  test('one who never paid is made a customer first, each step under a key of its own', async () => {
    const { context, played, run } = at(
      ['POST', 'customers', { id: customer }, { reference: organization.id, name: 'Codonic' }],
      ['PUT', `customers/${customer}/subscription`, { ...paid, needs_card: true }, { price: 'price_team' }],
    );
    const args = { customer: null, organization, price: 'price_team' };
    const answer = await run(
      connector.writes.change_subscription.run(context, args, { key: 'the-approval' }),
    );
    expect(answer).toEqual({ ...paid, needs_card: true, customer });
    const keys = played.asked.map(({ headers }) => headers.get('idempotency-key'));
    const keyOf = (step: string) => createHash('sha256').update(`${step}\nthe-approval`).digest('hex');
    expect(keys).toEqual([keyOf('customer'), keyOf('subscription')]);
  });

  test('a customer who pays for nothing is answered too', async () => {
    const { context, run } = at(['GET', `customers/${customer}/subscription`, nothing]);
    expect(await run(connector.reads.subscription.run(context, { customer }))).toEqual(nothing);
  });

  test('an end that did not end the plan is no answer', async () => {
    const { context, run } = at(['DELETE', `customers/${customer}/subscription`, paid]);
    const work = connector.writes.end_subscription.run(context, { customer }, { key: 'k' });
    await expect(run(work)).rejects.toMatchObject({ kind: 'unexpected_answer' });
  });

  test('a price that NimerPay does not have is refused with its words, and nothing happened', async () => {
    const error = { error: { code: 'price_unknown', message: 'There is no such price' } };
    const { context, run } = at([
      'PUT',
      `customers/${customer}/subscription`,
      error,
      { price: 'price_gone' },
      422,
    ]);
    const args = { customer, organization, price: 'price_gone' };
    const work = connector.writes.change_subscription.run(context, args, { key: 'k' });
    await expect(run(work)).rejects.toMatchObject({ kind: 'invalid', code: 'price_unknown', happened: 'no' });
    expect(connector.writes.change_subscription.args.safeParse({ ...args, price: null }).success).toBe(false);
  });
});

test('a cursor that NimerPay did not give is invalid, and the next page is asked for with the one it gave', async () => {
  const wrong = { error: { code: 'cursor_unknown', message: 'No such cursor' } };
  const { context, run } = at(
    ['GET', `customers/${customer}/invoices?limit=50&cursor=before-102`, { invoices: [], next_cursor: null }],
    ['GET', `customers/${customer}/invoices?limit=50&cursor=made-up`, wrong, undefined, 400],
  );
  const list = connector.reads.invoices;
  const next = list.args.parse({ customer, cursor: 'before-102' });
  expect(await run(list.run(context, next))).toEqual({ invoices: [], next_cursor: null });
  const work = list.run(context, list.args.parse({ customer, cursor: 'made-up' }));
  await expect(run(work)).rejects.toMatchObject({ kind: 'invalid' });
});

test('the address of the page is in no raw file, and works only over https', async () => {
  const { context, run, played } = at(['POST', `customers/${customer}/portal_sessions`, page]);
  expect(await run(connector.reads.portal_session.run(context, { customer }))).toEqual(page);
  expect(played.asked[0]?.headers.get('authorization')).toBe(`Bearer ${app.api_key}`);
  const plain = { ...page, url: 'http://billing.nimerpay.com/s/made-up' };
  const other = at(['POST', `customers/${customer}/portal_sessions`, plain]);
  const work = connector.reads.portal_session.run(other.context, { customer });
  await expect(other.run(work)).rejects.toMatchObject({ kind: 'unexpected_answer' });
});

describe('the host of NimerPay', () => {
  const asks = (credential: Credential) => {
    const { context, played, run } = atWith(credential, ['GET', 'account', account]);
    return { played, work: run(connector.check(context)) };
  };

  test('is the one that the credential names', async () => {
    const { played, work } = asks({ ...app, api_host: ' API.payments.example ' });
    await work;
    expect(played.left()).toEqual([]);
  });

  test.each([
    [undefined],
    [''],
    ['payments'],
    ['127.0.0.1'],
    ['api.payments.example:8080'],
    ['api.payments.example/v1'],
    ['me@api.payments.example'],
  ])('is not guessed: with %j the key goes nowhere', async (api_host) => {
    const { played, work } = asks({ api_key: app.api_key, api_host });
    await expect(work).rejects.toMatchObject({ kind: 'app_refused' });
    expect(played.asked).toEqual([]);
  });

  test('is no host that a file or a page of an answer may name', () => {
    expect(connector.hosts).toEqual([]);
    expect(connector.platform_app.hosts).toEqual([]);
  });
});

describe('a notice', () => {
  const webhook_secret = 'made-up-secret-of-the-notices';
  const now = new Date('2027-01-12T09:00:00Z');
  const said = { id: 'ntc_1', type: 'invoice.charge_failed', customer };
  const sign = (body: string, { secret = webhook_secret, at = now } = {}) => {
    const seconds = Math.floor(at.getTime() / 1000);
    return `t=${seconds},v1=${createHmac('sha256', secret).update(`${seconds}.${body}`).digest('hex')}`;
  };
  const given = (body: string, signature: string | null = sign(body), credential: Credential = {}) =>
    readNotice({
      headers: new Headers(signature === null ? {} : { 'nimerpay-signature': signature }),
      body: Buffer.from(body),
      app: { ...app, webhook_secret, ...credential },
      now,
    });

  test('names the customer, and what happened for the log', () => {
    expect(given(JSON.stringify({ ...said, amount: 1 }))).toEqual({
      ok: true,
      notice: { delivery_id: 'ntc_1', event: 'invoice.charge_failed', customer },
    });
    expect(given(JSON.stringify({ ...said, customer: null }))).toMatchObject({ notice: { customer: null } });
  });

  test('is taken while the secret is changed, when one of two signatures is ours', () => {
    const body = JSON.stringify(said);
    const both = `${sign(body, { secret: 'another' })},${sign(body).split(',')[1]}`;
    expect(given(body, both).ok).toBe(true);
  });

  test('that NimerPay did not sign is not read', () => {
    const body = JSON.stringify(said);
    const wrong: [string | null, Credential?][] = [
      [null],
      [''],
      ['t=,v1='],
      [sign(body, { secret: 'another' })],
      [sign(JSON.stringify({ ...said, customer: 'cus_other' }))],
      [sign(body).replace(/^t=\d+/, 't=1')],
      [sign(body, { at: new Date('2027-01-12T08:54:59Z') })],
      [sign(body, { at: new Date('2027-01-12T09:05:01Z') })],
      // Without a secret nobody can have signed it.
      [sign(body, { secret: '' }), { webhook_secret: undefined }],
      [sign(body, { secret: '' }), { webhook_secret: '' }],
    ];
    for (const [signature, credential] of wrong) {
      expect(given(body, signature, credential)).toMatchObject({ ok: false, reason: 'unsigned' });
    }
    expect(given(body, sign(body, { at: new Date('2027-01-12T08:55:01Z') })).ok).toBe(true);
  });

  test('in another form says which field, and not what it holds', () => {
    expect(given('no JSON')).toMatchObject({ ok: false, reason: 'unreadable' });
    const read = given(JSON.stringify({ id: 'ntc_1', type: 'a private word', customer: 7 }));
    expect(read).toEqual({
      ok: false,
      reason: 'unreadable',
      message: 'The notice is not as expected: type, customer',
    });
  });
});
