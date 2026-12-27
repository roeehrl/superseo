/** The payment provider, behind its own SDK. What the SDK's own tests prove is not proved again here. */
import { createHash } from 'node:crypto';
import { createTestClock, createTestIds } from '@superseo/testing';
import { createFakeNimerPay } from '@superseo/testing/fakes/nimerpay';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Credential, Deployment } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/nimerpay/index.ts';
import * as said from './nimerpay.recordings.ts';

const app = { api_key: 'np_test_made_up_71c3', webhook_secret: said.madeSecret('the secret of today') };
const liveApp = { api_key: 'np_live_made_up_90d2', webhook_secret: app.webhook_secret };
const { organization, customerId, subscriptionId, byOurId, told } = said;
const system = 'sandbox';
const ours = { system, organization_id: organization } as const;
const approval_id = said.session.metadata.approval_id;
const return_url = said.session.return_url;
const checkout = {
  system,
  organization: { id: organization, name: 'Codonic' },
  contact_email: 'billing@example.com',
  payer: { email: 'dana@example.com', name: 'Dana' },
  plan: 'solo',
  per: 'month',
  return_url,
  conversation: false,
  approval_id,
  key: 'press-1',
} as const;
const cancelBody = { when: 'period_end', reason: 'requested' };

const since = { since: '2027-01-12T09:00:00Z', limit: '200' };
const invoicesRead = told(
  'one payment with its document',
  [
    'GET',
    said.eventsPath('payment.succeeded', { limit: '50' }),
    said.list([said.payment('pay_test_1')], '50'),
  ],
  ['GET', `subscriptions/${subscriptionId}`, said.subscription],
  [
    'GET',
    said.eventsPath('document.issued', since),
    said.list([
      said.happened('document.issued', '2027-01-12T09:01:00Z', {
        document_id: 'doc_test_1',
        payment_id: 'pay_test_1',
        refund_id: null,
        number: '1001',
      }),
    ]),
  ],
  ['GET', said.eventsPath('refund.succeeded', since), said.list([])],
  ['GET', said.eventsPath('refund.failed', since), said.list([])],
);
const invoice = {
  id: 'pay_test_1',
  number: '1001',
  state: 'paid',
  made_at: '2027-01-12T09:00:00.000Z',
  paid_at: '2027-01-12T09:00:00.000Z',
  period_from: '2027-01-12T09:00:00.000Z',
  period_to: '2027-02-12T09:00:00.000Z',
  amount_cents: 1_900,
  tax_included: true,
  refunded_cents: 0,
  currency: 'USD',
};

const theProduct = told('the product', ['GET', 'products/me', said.product]);
describeConnector(connector, {
  credential: null,
  app,
  check: { recording: theProduct, works: ['billing.read', 'billing.write'] },
  connect: {
    given: {
      api_key: 'np_test_of_tomorrow',
      webhook_secret: said.madeSecret('the secret of tomorrow'),
      api_host: '',
    },
    recording: theProduct,
    grant: { credential: null, external_id: 'superseo', external_name: 'SuperSEO', resources: [] },
  },
  reads: {
    product: {
      args: {},
      recording: theProduct,
      answer: { environment: 'sandbox', ...said.product },
      needs: ['environment', 'data.slug', 'data.customers_are', 'data.cancel_url'],
    },
    catalogue: {
      args: {},
      recording: told('what is sold', ['GET', 'catalogue?include_archived=true', said.catalogue]),
      answer: {
        environment: 'sandbox',
        version: 3,
        plans: [
          {
            key: 'solo',
            names: { en: 'Solo', he: 'סולו' },
            archived: false,
            gives: 'solo',
            prices: [
              {
                id: 'price_us_2',
                seller: 'us-llc',
                amount_cents: 1_900,
                currency: 'USD',
                per: 'month',
                tax: 'added',
              },
              {
                id: 'price_il_1',
                seller: 'il-dealer',
                amount_cents: 6_900,
                currency: 'ILS',
                per: 'month',
                tax: 'included',
              },
            ],
          },
          { key: 'old', names: { en: 'Solo', he: 'סולו' }, archived: true, gives: null, prices: [] },
        ],
      },
      needs: ['data.version', 'data.items', 'data.items.1.prices', 'data.items.1.prices.0.tax'],
    },
    customer: {
      args: ours,
      recording: told('a customer with a plan', ['GET', byOurId, said.customer]),
      answer: {
        environment: 'sandbox',
        customer: {
          ...said.customerState,
          seller: 'us-llc',
          has_card: true,
          contact_email: 'dana@example.com',
        },
      },
      needs: ['data.version', 'data.subscription.access_until', 'data.grants', 'data.grants.0.details'],
    },
    subscription: {
      args: { system, subscription: subscriptionId },
      recording: told('a plan', ['GET', `subscriptions/${subscriptionId}`, said.subscription]),
      answer: said.subscriptionAnswer,
      needs: ['data.price', 'data.pending_change', 'data.invoices', 'data.invoices.0.waiting_for_provider'],
    },
    invoices: {
      args: { system, customer: customerId, subscription: subscriptionId, cursor: null },
      recording: invoicesRead,
      answer: { environment: 'sandbox', invoices: [invoice], next_cursor: '50' },
      needs: ['data.items', 'data.next_cursor'],
    },
    checkout_session: {
      args: checkout,
      recording: told('a page to pay on', ['POST', 'checkout_sessions', said.session, said.sessionBody]),
      answer: {
        environment: 'sandbox',
        id: 'cs_test_1',
        url: said.session.url,
        customer_id: customerId,
        expires_at: '2027-01-13T09:00:00.000Z',
      },
      needs: ['data.id', 'data.url', 'data.customer_id', 'data.expires_at'],
      is_unkept: true,
    },
    portal_session: {
      args: { ...ours, part: 'cards', return_url, key: 'press-2' },
      recording: told("the customer's page", [
        'POST',
        'portal_sessions',
        said.portal,
        { external_id: organization, return_url, flow: 'cards', can_change_contact: true },
      ]),
      answer: {
        environment: 'sandbox',
        url: said.portal.url,
        customer_id: customerId,
        expires_at: '2027-01-12T10:00:00.000Z',
      },
      needs: ['data.url', 'data.customer_id'],
      is_unkept: true,
    },
  },
  writes: {
    cancel_subscription: {
      args: { system, subscription: subscriptionId, when: 'period_end' },
      recording: told('an end with the period', [
        'POST',
        `subscriptions/${subscriptionId}/cancel`,
        said.subscription,
        cancelBody,
      ]),
      answer: said.subscriptionAnswer,
    },
    resume_subscription: {
      args: { system, subscription: subscriptionId },
      recording: told('an end taken back', [
        'POST',
        `subscriptions/${subscriptionId}/resume`,
        said.subscription,
      ]),
      answer: said.subscriptionAnswer,
    },
    update_customer: {
      args: { ...ours, email: 'omar@example.com', locale: 'he' },
      recording: told('another contact', [
        'PATCH',
        byOurId,
        { ...said.customer, version: 8 },
        { email: 'omar@example.com', locale: 'he' },
      ]),
      answer: { environment: 'sandbox', customer_id: customerId, version: 8 },
    },
    delete_customer: {
      args: ours,
      recording: told('a customer who is forgotten', ['DELETE', byOurId, said.deleted]),
      answer: { environment: 'sandbox', id: customerId, deleted_at: '2027-01-12T09:00:00.000Z' },
    },
  },
});

function on(fetch: typeof globalThis.fetch, credential: Credential = app, deployment?: Deployment) {
  const clock = createTestClock();
  const kept: Exchange[] = [];
  const { context } = createContext(
    {
      fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
      ...(deployment === undefined ? {} : { deployment }),
    },
    connector,
    {
      orgId: organization,
      app: credential,
      capture: { keep: async (exchange) => void kept.push(exchange), finish: async () => null },
    },
  );
  return { clock, context, kept, run: <R>(work: Promise<R>) => drive(clock, work) };
}
function playing(recording: Recording, credential?: Credential, deployment?: Deployment) {
  const played = replay(recording);
  return { played, ...on(played.fetch, credential, deployment) };
}
const { reads, writes } = connector;
const warned = vi.spyOn(console, 'warn');
afterEach(() => {
  // The SDK says there when it tries again by itself. It never does: `context.http` has.
  expect(warned).not.toHaveBeenCalled();
});

describe('the system that is asked', () => {
  const liveProduct = said.toldLive('the live product', ['GET', 'products/me', said.product]);

  test('is that of the key, each at its own address', async () => {
    const test = playing(theProduct);
    expect((await test.run(reads.product.run(test.context, {}))).environment).toBe('sandbox');
    const real = playing(liveProduct, liveApp, 'production');
    expect((await real.run(reads.product.run(real.context, {}))).environment).toBe('live');
    expect(real.played.asked[0]?.headers.get('authorization')).toBe(`Bearer ${liveApp.api_key}`);
  });

  test.each([['development'], ['staging'], [undefined]] as const)(
    'with a live key where the program runs as %s: nothing is sent',
    async (deployment) => {
      const { run, context, played } = playing(liveProduct, liveApp, deployment);
      await expect(run(reads.product.run(context, {}))).rejects.toMatchObject({ kind: 'app_refused' });
      expect(played.asked).toEqual([]);
    },
  );

  test('is never the other one: with the key of that one nothing is sent, as after a change of the key', async () => {
    const real = playing(liveProduct, liveApp, 'production');
    const none = { kind: 'app_refused', message: expect.stringContaining('Nothing was sent') };
    await expect(real.run(reads.customer.run(real.context, ours))).rejects.toMatchObject(none);
    const test = playing(theProduct);
    const asked = { ...ours, system: 'live' } as const;
    await expect(test.run(reads.customer.run(test.context, asked))).rejects.toMatchObject(none);
    expect([...real.played.asked, ...test.played.asked]).toEqual([]);
  });

  test('has to be the one that answers', async () => {
    const other = structuredClone(theProduct);
    const [first] = other.exchanges;
    if (first !== undefined) first.response.json = { environment: 'live', data: said.product };
    const { run, context } = playing(other);
    const work = run(reads.product.run(context, {}));
    await expect(work).rejects.toMatchObject({
      kind: 'unexpected_answer',
      message: 'NimerPay answered as the other system',
    });
  });

  test.each([[undefined], [''], ['  '], ['a key of somebody else'], ['np_test_']])(
    'is none for the key %j, and nothing is sent',
    async (api_key) => {
      const { run, context, played } = playing(theProduct, { api_key });
      await expect(run(connector.check(context))).rejects.toMatchObject({ kind: 'app_refused' });
      expect(played.asked).toEqual([]);
    },
  );
});

test.each([
  ['a line break', '\n'],
  ['a space', ' '],
  ['a sign that is not seen', '\u200b'],
  ['a letter of another script', '\u05d0'],
])('a key with %s inside is refused in words without it, before the SDK has it', async (_, sign) => {
  const api_key = `np_test_SECRETPART${sign}SECOND`;
  const { run, context, played, clock, kept } = playing(theProduct, { ...app, api_key });
  const values = { api_key, webhook_secret: app.webhook_secret };
  const began = clock.now().getTime();
  for (const work of [
    () => connector.platform_app.check(context),
    () => reads.checkout_session.run(context, checkout),
    () => connector.connect.accept(context, { values, can_write: true }),
  ]) {
    const error = await run<unknown>(work()).catch((one: unknown) => one);
    expect(error).toMatchObject({ name: 'ConnectorError', kind: 'app_refused' });
    expect(`${(error as Error).stack} ${JSON.stringify(error)}`).not.toMatch(/SECRETPART|SECOND/);
  }
  expect([played.asked, kept]).toEqual([[], []]);
  expect(clock.now().getTime()).toBe(began);
});

test('a key that is typed is the one that is tried, and not the one of the platform', async () => {
  const typed = 'np_test_of_tomorrow';
  const { run, context, played, kept } = playing(theProduct);
  const values = { api_key: typed, webhook_secret: app.webhook_secret };
  await run(connector.connect.accept(context, { values, can_write: true }));
  expect(played.asked.map(({ headers }) => headers.get('authorization'))).toEqual([`Bearer ${typed}`]);
  expect(JSON.stringify(kept)).not.toContain(typed);
});

describe('the host of NimerPay', () => {
  const moved = structuredClone(theProduct);
  for (const { request } of moved.exchanges) request.url = 'https://pay.example.com/api/v1/products/me';

  test('is another one when the credential names it', async () => {
    const { run, context, played } = playing(moved, { ...app, api_host: ' Pay.example.com ' });
    await run(connector.check(context));
    expect(played.left()).toEqual([]);
  });

  test.each([
    ['payments'],
    ['127.0.0.1'],
    ['pay.example.com:8080'],
    ['pay.example.com/v1'],
    ['me@pay.example.com'],
    // That of the other system.
    ['billing.office.codonic.dev'],
  ])('is not %s: the key goes nowhere', async (api_host) => {
    const { run, context, played } = playing(theProduct, { ...app, api_host });
    await expect(run(connector.check(context))).rejects.toMatchObject({ kind: 'app_refused' });
    expect(played.asked).toEqual([]);
  });
});

test('a product that sells to people is refused, with what to do', async () => {
  const people = told('people', ['GET', 'products/me', { ...said.product, customers_are: 'people' }]);
  const check = playing(people);
  const text = 'customers_are: organisations';
  await expect(check.run(connector.check(check.context))).rejects.toMatchObject({
    kind: 'app_refused',
    message: expect.stringContaining(text),
  });
  const typed = playing(people);
  const values = { api_key: app.api_key, webhook_secret: app.webhook_secret };
  const work = connector.connect.accept(typed.context, { values, can_write: true });
  await expect(typed.run(work)).rejects.toThrow(text);
});

test('the check says which system it is, and that test money buys nothing real where everybody is', async () => {
  const note = async (recording: Recording, credential: Credential, deployment: Deployment) => {
    const { run, context } = playing(recording, credential, deployment);
    return (await run(connector.platform_app.check(context))).note;
  };
  const where =
    'product superseo. Customers cancel at https://sandbox.checkout.codonic.dev/pay/cancel/superseo';
  expect(await note(theProduct, app, 'staging')).toBe(`It is the sandbox of NimerPay, ${where}`);
  expect(await note(theProduct, app, 'production')).toContain('test money');
  const real = said.toldLive('the live product', ['GET', 'products/me', said.product]);
  expect(await note(real, liveApp, 'production')).toBe(`It is the live of NimerPay, ${where}`);
});

describe('a failure', () => {
  test('is tried again by our client alone: three requests for a 503 on the clock of the test', async () => {
    let count = 0;
    const { clock, context, run } = on(async () => {
      count += 1;
      return Response.json({}, { status: 503 });
    });
    const began = clock.now().getTime();
    await expect(run(reads.customer.run(context, ours))).rejects.toMatchObject({ kind: 'unavailable' });
    expect(count).toBe(3);
    expect(clock.now().getTime() - began).toBe(5_000);
  });

  test('that passes is asked again under the same key', async () => {
    const played = replay(
      told('done', ['POST', `subscriptions/${subscriptionId}/resume`, said.subscription]),
    );
    const keys: (string | null)[] = [];
    const { context, run } = on(async (input, init) => {
      keys.push(new Headers(init?.headers).get('idempotency-key'));
      return keys.length < 2 ? new Response(null, { status: 502 }) : played.fetch(input, init);
    });
    const args = { system, subscription: subscriptionId } as const;
    await run(writes.resume_subscription.run(context, args, { key: 'the-approval' }));
    const key = createHash('sha256').update('resume_subscription\nthe-approval').digest('hex');
    expect(keys).toEqual([key, key]);
  });

  test.each([
    [401, 'no_api_key', 'app_refused'],
    [401, 'bad_api_key', 'app_refused'],
    [401, 'wrong_environment', 'app_refused'],
    [401, 'another', 'credential_refused'],
    [403, 'not_live', 'forbidden'],
    [404, 'not_found', 'not_found'],
    [409, 'idempotency_in_progress', 'in_progress'],
    [409, 'subscription_over', 'invalid'],
    [409, 'not_canceling', 'invalid'],
    [409, 'payment_unresolved', 'invalid'],
    [409, 'disputed', 'invalid'],
    [422, 'return_url_not_allowed', 'invalid'],
    [500, 'internal_error', 'unavailable'],
  ])('%i %s is %s, and says its code', async (status, code, kind) => {
    const asked = ['POST', `subscriptions/${subscriptionId}/cancel`, null, cancelBody] as const;
    const one = said.refused(status, code, ...asked);
    // A broken one is asked for three times.
    const { run, context } = playing({ ...one, exchanges: Array(3).fill(one.exchanges).flat() });
    const args = { system, subscription: subscriptionId, when: 'period_end' } as const;
    await expect(run(writes.cancel_subscription.run(context, args, { key: 'k' }))).rejects.toMatchObject({
      name: 'ConnectorError',
      kind,
      code,
      status,
      message: `NimerPay answered ${status}: In words: ${code}`,
    });
  });
});

describe('a customer', () => {
  test('whom NimerPay does not know is null, and an address that is not there is a fault', async () => {
    const gone = playing(said.refused(404, 'not_found', 'GET', byOurId, null));
    const none = { environment: 'sandbox', customer: null };
    expect(await gone.run(reads.customer.run(gone.context, ours))).toEqual(none);
    const lost = playing(said.refused(404, 'no_such_address', 'GET', byOurId, null));
    await expect(lost.run(reads.customer.run(lost.context, ours))).rejects.toMatchObject({
      kind: 'not_found',
    });
  });

  test('who never was one is deleted already', async () => {
    const { run, context } = playing(said.refused(404, 'not_found', 'DELETE', byOurId, null));
    const work = writes.delete_customer.run(context, ours, { key: 'k' });
    expect(await run(work)).toEqual({ environment: 'sandbox', id: null, deleted_at: null });
  });

  test('has no card when the last one was taken out, and is told of a language only where one is known', async () => {
    const [card] = said.customer.payment_methods;
    const removed = { ...said.customer, payment_methods: [{ ...card, status: 'removed' }] };
    const { run, context } = playing(
      told('no card', ['GET', byOurId, removed], ['PATCH', byOurId, removed, { email: 'omar@example.com' }]),
    );
    expect((await run(reads.customer.run(context, ours))).customer?.has_card).toBe(false);
    const args = { ...ours, email: 'omar@example.com' };
    await run(writes.update_customer.run(context, args, { key: 'k' }));
  });
});

test('each of the six that go out under a key has one of its own operation', async () => {
  type Context = ReturnType<typeof on>['context'];
  const one = { system, subscription: subscriptionId } as const;
  const plan = `subscriptions/${subscriptionId}`;
  const contact = { email: 'omar@example.com' };
  const portalBody = { external_id: organization, return_url, can_change_contact: true };
  const all: Record<string, [Parameters<typeof told>[1], (context: Context) => Promise<unknown>]> = {
    cancel_subscription: [
      ['POST', `${plan}/cancel`, said.subscription, cancelBody],
      (context) => writes.cancel_subscription.run(context, { ...one, when: 'period_end' }, { key: 'k' }),
    ],
    resume_subscription: [
      ['POST', `${plan}/resume`, said.subscription],
      (context) => writes.resume_subscription.run(context, one, { key: 'k' }),
    ],
    update_customer: [
      ['PATCH', byOurId, said.customer, contact],
      (context) => writes.update_customer.run(context, { ...ours, ...contact }, { key: 'k' }),
    ],
    delete_customer: [
      ['DELETE', byOurId, said.deleted],
      (context) => writes.delete_customer.run(context, ours, { key: 'k' }),
    ],
    checkout_session: [
      ['POST', 'checkout_sessions', said.session, said.sessionBody],
      (context) => reads.checkout_session.run(context, { ...checkout, key: 'k' }),
    ],
    portal_session: [
      ['POST', 'portal_sessions', said.portal, portalBody],
      (context) => reads.portal_session.run(context, { ...ours, return_url, key: 'k' }),
    ],
  };
  const keys: Record<string, (string | null)[]> = {};
  for (const [operation, [exchange, work]] of Object.entries(all)) {
    const { run, context, played } = playing(told(operation, exchange));
    await run(work(context));
    keys[operation] = played.asked.map(({ headers }) => headers.get('idempotency-key'));
  }
  const expected = (operation: string) => createHash('sha256').update(`${operation}\nk`).digest('hex');
  expect(keys).toEqual(Object.fromEntries(Object.keys(all).map((name) => [name, [expected(name)]])));
});

describe('what is owed', () => {
  const owed = (state: string, ...invoices: ReturnType<typeof said.bill>[]) =>
    told('a plan', ['GET', `subscriptions/${subscriptionId}`, { ...said.subscription, state, invoices }]);
  const open = said.bill({
    id: 'inv_test_2',
    status: 'open',
    payment_id: 'pay_test_2',
    next_attempt_at: '2027-02-14T09:00:00Z',
    waiting_for_provider: true,
  });
  const read = async (recording: Recording) => {
    const { run, context } = playing(recording);
    return run(reads.subscription.run(context, { system, subscription: subscriptionId }));
  };

  test('is the open bill of a period while the plan is past due, and at no other time', async () => {
    expect((await read(owed('past_due', open, said.bill()))).unpaid).toEqual({
      amount_cents: 1_900,
      currency: 'USD',
      next_try_at: '2027-02-14T09:00:00.000Z',
      access_ends_at: null,
      is_being_tried: true,
    });
    expect((await read(owed('active', open))).unpaid).toBeNull();
    expect((await read(owed('past_due', { ...open, kind: 'change' }))).unpaid).toBeNull();
  });

  test('stands before the invoices of the first page, and a refund that came back is none', async () => {
    const refund = (refund_id: string, amount: number, payment_id = 'pay_test_1') =>
      said.happened('refund.succeeded', '2027-01-20T09:00:00Z', {
        payment_id,
        refund_id,
        refund_amount_minor: amount,
      });
    const document = (payment_id: string, number: string, refund_id: string | null) =>
      said.happened('document.issued', '2027-01-20T09:00:00Z', { payment_id, number, refund_id });
    const oldest = { since: '2027-01-10T09:00:00.5+00:00', limit: '200' };
    const { run, context, played } = playing(
      told(
        'a month with trouble',
        [
          'GET',
          said.eventsPath('payment.succeeded', { limit: '3' }),
          said.list([
            said.payment('pay_test_3', '2027-01-14T09:00:00Z'),
            said.payment('pay_test_2', '2027-01-13T09:00:00Z'),
            said.payment('pay_test_1', '2027-01-10T09:00:00.5+00:00'),
          ]),
        ],
        [
          'GET',
          `subscriptions/${subscriptionId}`,
          {
            ...said.subscription,
            state: 'past_due',
            invoices: [
              open,
              said.bill({ id: 'inv_test_3', status: 'open', kind: 'change', payment_id: null }),
              said.bill({ id: 'inv_test_4', status: 'uncollectible', payment_id: 'pay_test_9' }),
              said.bill({ id: 'inv_test_5', status: 'void', payment_id: null }),
              said.bill(),
            ],
          },
        ],
        // The number of a credit document is not that of the payment. The list has a second page.
        [
          'GET',
          said.eventsPath('document.issued', oldest),
          said.list([document('pay_test_1', 'C-1', 'ref_1')], '200'),
        ],
        [
          'GET',
          said.eventsPath('document.issued', { ...oldest, cursor: '200' }),
          said.list([document('pay_test_1', '1001', null)]),
        ],
        [
          'GET',
          said.eventsPath('refund.succeeded', oldest),
          said.list([refund('ref_1', 900), refund('ref_2', 1_900, 'pay_test_2'), refund('ref_3', 500)]),
        ],
        ['GET', said.eventsPath('refund.failed', oldest), said.list([refund('ref_3', 500)])],
      ),
    );
    const args = {
      system,
      customer: customerId,
      subscription: subscriptionId,
      limit: 3,
      cursor: null,
    } as const;
    const { invoices } = await run(reads.invoices.run(context, args));
    expect(played.left()).toEqual([]);
    expect(invoices).toMatchObject([
      { id: 'inv_test_2', state: 'open', number: null, paid_at: null, tax_included: null },
      { id: 'inv_test_4', state: 'uncollectible', refunded_cents: 0 },
      { id: 'pay_test_3', state: 'paid', number: null, period_from: null },
      { id: 'pay_test_2', state: 'refunded', refunded_cents: 1_900 },
      { id: 'pay_test_1', state: 'partly_refunded', refunded_cents: 900, number: '1001', tax_included: true },
    ]);
  });

  test('is not asked for on the next page, nor for a customer who paid nothing', async () => {
    const next = said.eventsPath('payment.succeeded', { limit: '50', cursor: 'place-2' });
    const { run, context, played } = playing(
      told(
        'nothing',
        ['GET', next, said.list([])],
        ['GET', said.eventsPath('payment.succeeded', { limit: '50' }), said.list([])],
      ),
    );
    const list = reads.invoices;
    const none = { environment: 'sandbox', invoices: [], next_cursor: null };
    const args = { system, customer: customerId, subscription: subscriptionId, cursor: 'place-2' };
    expect(await run(list.run(context, list.args.parse(args)))).toEqual(none);
    expect(
      await run(list.run(context, list.args.parse({ ...args, subscription: null, cursor: null }))),
    ).toEqual(none);
    expect(played.left()).toEqual([]);
  });
});

describe('the address of a page', () => {
  const secret = 'a-key-that-opens-the-page';
  const pageAt = (url: string) => ({ ...said.session, url });
  const asks = (data: unknown) => told('a page', ['POST', 'checkout_sessions', data, said.sessionBody]);

  test('is in the answer and in no raw file', async () => {
    const url = `https://sandbox.checkout.codonic.dev/pay/cs_test_1?key=${secret}`;
    const { run, context, kept, played } = playing(asks(pageAt(url)));
    expect((await run(reads.checkout_session.run(context, checkout))).url).toBe(url);
    expect(kept).toEqual([]);
    expect(played.asked[0]?.headers.get('authorization')).toBe(`Bearer ${app.api_key}`);
  });

  test('is in no error, also where the answer is not as expected', async () => {
    for (const data of [
      pageAt(`http://sandbox.checkout.codonic.dev/pay/cs_test_1?key=${secret}`),
      { ...pageAt(`https://sandbox.checkout.codonic.dev/pay/cs_test_1?key=${secret}`), customer_id: 7 },
    ]) {
      const { run, context } = playing(asks(data));
      const error = await run(reads.checkout_session.run(context, checkout)).catch((one: unknown) => one);
      expect(error).toMatchObject({ kind: 'unexpected_answer' });
      expect(`${(error as Error).stack} ${JSON.stringify(error)}`).not.toContain(secret);
    }
  });

  test('opens where it is asked to, and else at its top', async () => {
    const body = { external_id: organization, return_url, can_change_contact: true };
    const { run, context } = playing(told('a page', ['POST', 'portal_sessions', said.portal, body]));
    await run(reads.portal_session.run(context, { ...ours, return_url, key: 'press-3' }));
  });
});

test('a purchase, an end and its taking back, against the fake', async () => {
  const clock = createTestClock();
  const pay = createFakeNimerPay({
    clock,
    manifest: {
      customers_are: 'organisations',
      return_urls: { sandbox: ['https://app.superseo.example/settings'] },
      plans: {
        solo: {
          name: { en: 'Solo' },
          prices: [{ seller: 'us-llc', USD: 19, tax: 'added', every: 'month' }],
          grants: [{ kind: 'plan', plan: 'solo' }],
        },
      },
    },
  });
  const { context, run } = on(pay.fetch, pay.credential);
  await run(connector.check(context));
  const { version, plans } = await run(reads.catalogue.run(context, {}));
  expect(version).toBe(1);
  expect(plans).toMatchObject([
    { key: 'solo', gives: 'solo', prices: [{ amount_cents: 1_900, per: 'month' }] },
  ]);
  expect((await run(reads.customer.run(context, ours))).customer).toBeNull();

  const page = await run(reads.checkout_session.run(context, checkout));
  expect(page.url).toMatch(/^https:\/\/sandbox\.checkout\.codonic\.dev\/pay\/cs_/);
  const paid = await pay.completeCheckout(page.url);
  const { customer } = await run(reads.customer.run(context, ours));
  expect(customer).toMatchObject({
    customer_id: page.customer_id,
    contact_email: 'billing@example.com',
    has_card: true,
    seller: 'us-llc',
    subscription: { state: 'active', item_key: 'solo' },
    grants: [{ kind: 'plan', details: { plan: 'solo' } }],
  });
  const subscription = customer?.subscription?.id ?? '';
  const args = { system, subscription } as const;
  const end = { ...args, when: 'period_end' } as const;
  const ended = await run(writes.cancel_subscription.run(context, end, { key: 'an-end' }));
  expect(ended).toMatchObject({ state: 'active', bills: [{ payment_id: paid.payment_id }] });
  await run(writes.resume_subscription.run(context, args, { key: 'back' }));
  const none = writes.resume_subscription.run(context, args, { key: 'again' });
  await expect(run(none)).rejects.toMatchObject({ kind: 'invalid', code: 'not_canceling' });

  const list = reads.invoices;
  const { invoices } = await run(
    list.run(context, list.args.parse({ system, customer: page.customer_id, subscription })),
  );
  expect(invoices).toMatchObject([
    {
      id: paid.payment_id,
      number: '1001',
      state: 'paid',
      amount_cents: 1_900,
      period_to: expect.any(String),
    },
  ]);
  const portal = await run(
    reads.portal_session.run(context, { ...ours, part: 'cards', return_url, key: 'p' }),
  );
  expect(portal.url).toContain('/pay/portal/');
  const email = 'omar@example.com';
  await run(writes.update_customer.run(context, { ...ours, email }, { key: 'c' }));
  expect((await run(reads.customer.run(context, ours))).customer?.contact_email).toBe(email);
  const gone = await run(writes.delete_customer.run(context, ours, { key: 'd' }));
  expect(gone.id).toBe(page.customer_id);
  expect((await run(reads.customer.run(context, ours))).customer).toBeNull();
});

describe('redirect URL and pagination guards', () => {
  test('rejects redirect URLs with unexpected host or embedded userinfo', async () => {
    const secret = 'tok-123';
    for (const bad of [
      `https://evil.example/pay/cs_1?key=${secret}`,
      `https://user:pass@sandbox.checkout.codonic.dev/pay/cs_1?key=${secret}`,
    ]) {
      const { run, context } = playing(
        told('bad url', ['POST', 'checkout_sessions', { ...said.session, url: bad }, said.sessionBody]),
      );
      await expect(run(reads.checkout_session.run(context, checkout))).rejects.toMatchObject({
        kind: 'unexpected_answer',
      });
    }
  });

  test('stops paginating eventsList after the bounded page cap when assembling invoices', async () => {
    const paymentEvent = {
      id: 'evt_pay_1',
      type: 'payment.succeeded',
      timestamp: '2027-01-12T09:00:00Z',
      created_at: '2027-01-12T09:00:00Z',
      occurred_at: '2027-01-12T09:00:00Z',
      payload: { payment_id: 'pay_1', amount_minor: 1900, currency: 'USD' },
    };
    let pageCount = 0;
    const { run, context } = on(async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.searchParams.get('type') === 'payment.succeeded') {
        return Response.json({ environment: 'sandbox', data: { items: [paymentEvent], next_cursor: null } });
      }
      pageCount += 1;
      return Response.json({
        environment: 'sandbox',
        data: { items: [], next_cursor: `cursor-${pageCount}` },
      });
    }, app);
    const list = reads.invoices;
    await expect(
      run(list.run(context, list.args.parse({ system, customer: customerId, subscription: null }))),
    ).rejects.toMatchObject({
      kind: 'unexpected_answer',
      message: expect.stringContaining('more than 25 pages'),
    });
    expect(pageCount).toBe(25);
  });
});
