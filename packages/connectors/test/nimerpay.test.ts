/** The payment provider. Its API is the one that the adapter defines: see the head of its file. */
import { createHash } from 'node:crypto';
import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/nimerpay/index.ts';

const app = { api_key: 'made-up-payment-key-71c3' };
const api = 'https://api.nimerpay.com/v1';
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
    given: { api_key: 'made-up-payment-key-of-tomorrow' },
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
      connector.writes['change_subscription'].run(context, args, { key: 'the-approval' }),
    );
    expect(answer).toEqual({ ...paid, needs_card: true, customer });
    const keys = played.asked.map(({ headers }) => headers.get('idempotency-key'));
    const keyOf = (step: string) => createHash('sha256').update(`${step}\nthe-approval`).digest('hex');
    expect(keys).toEqual([keyOf('customer'), keyOf('subscription')]);
  });

  test('a customer who pays for nothing is answered too', async () => {
    const { context, run } = at(['GET', `customers/${customer}/subscription`, nothing]);
    expect(await run(connector.reads['subscription'].run(context, { customer }))).toEqual(nothing);
  });

  test('an end that did not end the plan is no answer', async () => {
    const { context, run } = at(['DELETE', `customers/${customer}/subscription`, paid]);
    const work = connector.writes['end_subscription'].run(context, { customer }, { key: 'k' });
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
    const work = connector.writes['change_subscription'].run(context, args, { key: 'k' });
    await expect(run(work)).rejects.toMatchObject({ kind: 'invalid', code: 'price_unknown', happened: 'no' });
    expect(connector.writes['change_subscription'].args.safeParse({ ...args, price: null }).success).toBe(
      false,
    );
  });
});

test('a cursor that NimerPay did not give is invalid, and the next page is asked for with the one it gave', async () => {
  const wrong = { error: { code: 'cursor_unknown', message: 'No such cursor' } };
  const { context, run } = at(
    ['GET', `customers/${customer}/invoices?limit=50&cursor=before-102`, { invoices: [], next_cursor: null }],
    ['GET', `customers/${customer}/invoices?limit=50&cursor=made-up`, wrong, undefined, 400],
  );
  const list = connector.reads['invoices'];
  const next = list.args.parse({ customer, cursor: 'before-102' });
  expect(await run(list.run(context, next))).toEqual({ invoices: [], next_cursor: null });
  const work = list.run(context, list.args.parse({ customer, cursor: 'made-up' }));
  await expect(run(work)).rejects.toMatchObject({ kind: 'invalid' });
});

test('the address of the page is in no raw file, and works only over https', async () => {
  const { context, run, played } = at(['POST', `customers/${customer}/portal_sessions`, page]);
  expect(await run(connector.reads['portal_session'].run(context, { customer }))).toEqual(page);
  expect(played.asked[0]?.headers.get('authorization')).toBe(`Bearer ${app.api_key}`);
  const plain = { ...page, url: 'http://billing.nimerpay.com/s/made-up' };
  const other = at(['POST', `customers/${customer}/portal_sessions`, plain]);
  const work = connector.reads['portal_session'].run(other.context, { customer });
  await expect(other.run(work)).rejects.toMatchObject({ kind: 'unexpected_answer' });
});
