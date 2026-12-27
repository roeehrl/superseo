/** The fake of the payment provider: that it does what the platform stands on, by our clock. */
import { systemClock } from '@superseo/api-contract/primitives';
import { verifyWebhook } from 'nimerpay-sdk/webhooks';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createFakeNimerPay, type FakeNimerPay, type SentEvent } from '../src/fakes/nimerpay.ts';
import { createTestClock, days, type TestClock } from '../src/index.ts';

const organization = 'c0000000-0000-4000-8000-000000000001';
const plan = (key: string, usd: number, ils: number, more: object = {}) => ({
  name: { en: key },
  prices: [
    { seller: 'us-llc', USD: usd, tax: 'added', every: 'month' },
    { seller: 'us-llc', USD: usd * 10, tax: 'added', every: 'year' },
    { seller: 'il-dealer', ILS: ils, tax: 'included', every: 'month' },
  ],
  grants: [{ kind: 'plan', plan: key }],
  ...more,
});
const manifest = {
  customers_are: 'organisations',
  return_urls: { sandbox: ['https://app.superseo.example/settings'], live: [] },
  plans: { solo: plan('solo', 19, 69), studio: plan('studio', 49, 179) },
};
const return_url = 'https://app.superseo.example/settings?section=billing';
const origin = 'https://sandbox.billing.office.codonic.dev';

interface Told {
  readonly status: number;
  readonly environment: string;
  // biome-ignore lint/suspicious/noExplicitAny: an answer is looked at field by field, and each test names its own.
  readonly data: any;
  readonly error?: { readonly code: string };
}

let clock: TestClock;
let pay: FakeNimerPay;
let keys = 0;
beforeEach(() => {
  clock = createTestClock();
  pay = createFakeNimerPay({ clock, manifest });
});

async function call(
  method: string,
  path: string,
  body?: object,
  { key = `key-${++keys}`, of = pay, at = origin, bearer = of.credential.api_key as string } = {},
): Promise<Told> {
  const response = await of.fetch(`${at}/api/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${bearer}`,
      ...(method === 'GET' ? {} : { 'idempotency-key': key }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, ...((await response.json()) as Omit<Told, 'status'>) };
}
const asked = (key: string, per = 'month', more: object = {}) => ({
  items: [{ key, interval: per }],
  customer: { external_id: organization, email: 'billing@example.com', name: 'Codonic' },
  return_url,
  metadata: { approval_id: 'the-approval' },
  ...more,
});
const pageFor = async (key: string, per?: string): Promise<string> =>
  (await call('POST', '/checkout_sessions', asked(key, per))).data.url;
const buy = async (key: string, { country = 'US', per = 'month' } = {}): Promise<string> =>
  (await pay.completeCheckout(await pageFor(key, per), { country })).payment_id ?? '';
const customer = async () => (await call('GET', `/customers/ext%3A${organization}`)).data;
const subscription = async () =>
  (await call('GET', `/subscriptions/${(await customer()).subscription.id}`)).data;
/** What happened from here on, by its type and by why. */
async function during(work: () => Promise<unknown>): Promise<string[]> {
  const from = pay.events.length;
  await work();
  return pay.events.slice(from).map(({ type, data }) => {
    const why = data.reason ?? (type.startsWith('payment.') ? data.purpose : undefined);
    return why === undefined ? type : `${type} ${why}`;
  });
}
const last = (type: string): SentEvent => {
  const found = pay.events.findLast((event) => event.type === type);
  if (found === undefined) throw new Error(`There was no ${type}`);
  return found;
};

describe('the clock', () => {
  test('is ours in all that it says, and the time of the machine stays that of everybody else', async () => {
    const real = globalThis.Date;
    const before = systemClock.now().getTime();
    const other = createFakeNimerPay({ clock: createTestClock('2030-06-01T00:00:00Z'), manifest });
    const buying = async (of: FakeNimerPay) => {
      const { data } = await call('POST', '/checkout_sessions', asked('solo'), { of });
      await of.completeCheckout(data.url);
      return of.events.map(({ timestamp }) => timestamp.slice(0, 10));
    };
    const [ours, theirs] = await Promise.all([buying(pay), buying(other)]);
    expect(new Set(ours)).toEqual(new Set(['2027-01-12']));
    expect(new Set(theirs)).toEqual(new Set(['2030-06-01']));
    expect(globalThis.Date).toBe(real);
    expect(systemClock.now().getTime() - before).toBeLessThan(60_000);
  });

  test('counts a period by the calendar, from the day of the first', async () => {
    clock.set('2027-01-31T10:00:00Z');
    await buy('solo');
    const ends = [(await customer()).subscription.period_end];
    for (let month = 0; month < 2; month += 1) {
      clock.set(ends.at(-1));
      await pay.renew(organization);
      ends.push((await customer()).subscription.period_end);
    }
    expect(ends.map((end) => end.slice(0, 10))).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
    pay = createFakeNimerPay({ clock, manifest });
    await buy('solo', { per: 'year' });
    expect((await customer()).subscription).toMatchObject({
      interval: 'year',
      period_end: '2028-03-31T10:00:00.000Z',
    });
  });
});

describe('the order of the events', () => {
  test('of a purchase, a renewal, one that failed, and the end of an unpaid plan', async () => {
    const url = await pageFor('solo');
    const state = 'customer.state_changed';
    expect(await during(() => pay.completeCheckout(url))).toEqual([
      state,
      'payment.succeeded checkout',
      'checkout.completed',
      'subscription.created',
      'grant.issued',
      state,
      'document.issued',
    ]);
    expect(await during(() => pay.renew(organization))).toEqual([
      'payment.succeeded renewal',
      'subscription.renewed',
      state,
      'document.issued',
    ]);
    const failed = 'payment.failed renewal';
    const pastDue = 'subscription.past_due card_declined';
    expect(await during(() => pay.failRenewal(organization))).toEqual([failed, pastDue, state]);
    expect(await during(() => pay.failRenewal(organization))).toEqual([failed, state]);
    expect(await during(() => pay.endUnpaid(organization))).toEqual([
      'grant.revoked subscription_payment_failed',
      'subscription.canceled payment_failed',
      state,
    ]);
  });

  test('of a cancellation, its taking back, a plain refund, a withdrawal and a deletion', async () => {
    const payment = await buy('solo');
    const state = 'customer.state_changed';
    const scheduled = ['subscription.cancel_scheduled requested', state];
    expect(await during(() => pay.cancelAtPage(organization))).toEqual(scheduled);
    expect(await during(() => pay.resumeAtPage(organization))).toEqual([state]);
    expect(await during(() => pay.refund(payment, { amount: 500 }))).toEqual(['refund.succeeded']);
    expect((await customer()).subscription.state).toBe('active');
    const over = (why: string) => [
      `grant.revoked subscription_${why}`,
      `subscription.canceled ${why}`,
      state,
    ];
    expect(await during(() => pay.refund(payment, { withdrawal: true }))).toEqual([
      ...scheduled,
      'refund.succeeded',
      ...over('withdrawal'),
    ]);
    await buy('solo');
    expect(await during(() => pay.deleteCustomer(organization))).toEqual([
      ...over('customer_deleted'),
      'customer.deleted',
    ]);
    expect((await call('GET', `/customers/ext%3A${organization}`)).error?.code).toBe('not_found');
  });
});

describe('an event', () => {
  test('is signed at the time of the world, comes when all of it has happened, and again under its id', async () => {
    const got: string[] = [];
    pay.eventsTo(async (body, headers) => {
      const event = verifyWebhook(body, headers, pay.credential.webhook_secret, { environment: 'sandbox' });
      got.push(event.id);
      // Whoever is told of the first one finds the whole.
      if (got.length === 1) expect((await customer()).subscription.state).toBe('active');
      return got.length === 2 ? { status: 503 } : 204;
    });
    await buy('solo');
    expect(got).toEqual(pay.events.map(({ id }) => id));
    expect(pay.answers.slice(0, 3)).toEqual([204, 503, 204]);
    await pay.resend(got[1] ?? '');
    expect(got.at(-1)).toBe(got[1]);
  });

  test('has its moments with an offset, but for the state, and names the organization but for a document', async () => {
    clock.set('2027-01-12T09:00:00.120Z');
    await buy('solo');
    expect(last('subscription.created').data).toMatchObject({
      external_id: organization,
      period_start: '2027-01-12T09:00:00.120000+00:00',
      access_until: '2027-02-13T09:00:00.120000+00:00',
    });
    expect(last('customer.state_changed').data).toMatchObject({
      version: 3,
      access_until: '2027-02-13T09:00:00.120Z',
    });
    expect(last('document.issued').data.external_id).toBeUndefined();
    const sent = await pay.send('payment_method.expiring', { external_id: organization });
    expect(pay.events.at(-1)).toBe(sent);
  });
});

test('access lasts a day longer while the plan renews, to the end once it does not, and weeks when unpaid', async () => {
  await buy('solo');
  const access = async () => {
    const { access_until, subscription: plan } = await customer();
    expect(plan.access_until).toBe(access_until);
    return access_until.slice(0, 10);
  };
  expect(await access()).toBe('2027-02-13');
  await pay.cancelAtPage(organization);
  expect(await access()).toBe('2027-02-12');
  await pay.resumeAtPage(organization);
  await clock.advanceTo('2027-02-12T09:00:00Z');
  await pay.failRenewal(organization);
  expect(await access()).toBe('2027-03-08');
  await pay.renew(organization);
  await pay.pauseAtPage(organization);
  expect(await access()).toBe('2027-03-12');
});

test('a cancelled plan is active for some minutes after its period, until NimerPay has looked', async () => {
  await buy('solo');
  const { id } = (await customer()).subscription;
  const { data } = await call('POST', `/subscriptions/${id}/cancel`, { when: 'period_end' });
  expect(data).toMatchObject({ state: 'active', cancel_at_period_end: true, renews_at: null });
  await clock.advanceTo('2027-02-12T09:04:00Z');
  expect((await customer()).subscription.state).toBe('active');
  await expect(pay.renew(organization)).rejects.toThrow('endPeriod');
  await pay.endPeriod(organization);
  expect(await customer()).toMatchObject({
    access_until: '2027-02-12T09:00:00.000Z',
    grants: [],
    subscription: { state: 'canceled', ended_reason: 'requested', ended_at: '2027-02-12T09:04:00.000Z' },
  });
});

describe('a bill', () => {
  test('is open while it is not paid, with the next try, and uncollectible in the end', async () => {
    await buy('solo');
    await clock.advanceTo('2027-02-12T09:00:00Z');
    await pay.failRenewal(organization);
    const { invoices } = await subscription();
    expect(invoices).toMatchObject([
      { status: 'open', kind: 'period', attempts: 1, next_attempt_at: '2027-02-14T09:00:00.000Z' },
      { status: 'paid' },
    ]);
    // Each try of one bill has the same source.
    await pay.failRenewal(organization);
    const [first, second] = pay.events.filter(({ type }) => type === 'payment.failed');
    expect([first?.data.source, second?.data.source]).toEqual(
      Array(2).fill({ kind: 'subscription_invoice', id: invoices[0].id }),
    );
    expect([first?.data.attempt, second?.data.attempt]).toEqual([1, 2]);
    await pay.endUnpaid(organization);
    expect((await subscription()).invoices[0]).toMatchObject({ status: 'uncollectible', attempts: 2 });
  });

  test('may have a charge without an outcome, and then the customer cannot be deleted', async () => {
    await buy('solo');
    expect(await during(() => pay.renewWithoutOutcome(organization))).toEqual([]);
    expect((await subscription()).invoices[0]).toMatchObject({ status: 'open', waiting_for_provider: true });
    const gone = () => call('DELETE', `/customers/ext%3A${organization}`);
    expect((await gone()).error?.code).toBe('payment_unresolved');
    await pay.forgetOutcome(organization);
    const payment = (await pay.renew(organization)).payment_id;
    await pay.dispute(payment, 'open');
    expect((await gone()).error?.code).toBe('disputed');
    expect(await during(() => pay.dispute(payment, 'won'))).toEqual(['dispute.won fraudulent']);
    expect((await gone()).status).toBe(200);
  });
});

test('a dispute that is lost ends the plan, and a refund that came back is told', async () => {
  const payment = await buy('solo');
  const { refund_id } = await pay.refund(payment);
  await pay.failRefund(refund_id);
  expect(last('refund.failed').data).toMatchObject({ refund_id, refund_amount_minor: 1_900 });
  await pay.dispute(payment, 'lost');
  expect((await customer()).subscription).toMatchObject({ state: 'canceled', ended_reason: 'dispute_lost' });
});

describe('the seller', () => {
  test('is that of the country, with its currency, and stays', async () => {
    const url = await pageFor('solo');
    await expect(pay.completeCheckout(url, { country: 'FR' })).rejects.toThrow('do not sell to FR');
    const { payment_id, return_to } = await pay.completeCheckout(url, { country: 'IL' });
    expect(new URL(return_to).searchParams.get('session_id')).toMatch(/^cs_/);
    expect(last('payment.succeeded').data).toMatchObject({
      payment_id,
      seller: 'il-dealer',
      amount_minor: 6_900,
      currency: 'ILS',
      metadata: { approval_id: 'the-approval' },
    });
    await pay.renew(organization);
    expect(last('payment.succeeded').data).toMatchObject({
      amount_minor: 6_900,
      metadata: { subscription_id: (await subscription()).id },
    });
    expect(await customer()).toMatchObject({ seller: 'il-dealer', payment_methods: [{ status: 'active' }] });
  });

  test('sells at the interval that was asked for', async () => {
    await buy('solo', { per: 'year' });
    expect(last('payment.succeeded').data.amount_minor).toBe(19_000);
    expect((await subscription()).price).toEqual({ amount_minor: 19_000, currency: 'USD' });
    await pay.renew(organization);
    expect(last('payment.succeeded').data.amount_minor).toBe(19_000);
  });
});

describe('another plan on the page', () => {
  test('that is dearer holds at once, for the days that are left', async () => {
    await buy('solo');
    await clock.advance(days(10));
    const url = await pageFor('studio');
    expect(await during(() => pay.completeCheckout(url))).toEqual([
      'payment.succeeded renewal',
      'grant.revoked plan_changed',
      'grant.issued',
      'customer.state_changed',
      'checkout.completed',
      'document.issued',
    ]);
    // 21 of 31 days, at 49 and at 19 dollars.
    expect(last('payment.succeeded').data).toMatchObject({ amount_minor: 3_319 - 1_287 });
    expect(last('payment.succeeded').data.metadata).not.toHaveProperty('approval_id');
    expect(last('checkout.completed').data).toMatchObject({
      items: [],
      payment_id: null,
      change: { item_key: 'studio', effective_at: '2027-01-22T09:00:00+00:00' },
      metadata: { approval_id: 'the-approval' },
    });
    expect(await customer()).toMatchObject({
      subscription: { item_key: 'studio', period_end: '2027-02-12T09:00:00.000Z' },
      grants: [{ details: { plan: 'studio' }, item_key: 'studio' }],
    });
  });

  test('that is declined leaves everything, but for a bill that is void', async () => {
    await buy('solo');
    const url = await pageFor('studio');
    expect(await during(() => pay.declineChange(url))).toEqual(['payment.failed renewal']);
    expect(await subscription()).toMatchObject({
      item_key: 'solo',
      state: 'active',
      invoices: [{ kind: 'change', status: 'void', item_key: 'studio' }, { status: 'paid' }],
    });
    // The page stays open.
    await pay.completeCheckout(url);
    expect((await customer()).subscription.item_key).toBe('studio');
  });

  test('that is cheaper waits for the end of the period', async () => {
    await buy('studio');
    const url = await pageFor('solo');
    expect(await during(() => pay.completeCheckout(url))).toEqual([
      'customer.state_changed',
      'checkout.completed',
    ]);
    expect(await subscription()).toMatchObject({ item_key: 'studio', pending_change: { item_key: 'solo' } });
    expect(await during(() => pay.renew(organization))).toEqual([
      'grant.revoked plan_changed',
      'grant.issued',
      'payment.succeeded renewal',
      'subscription.renewed',
      'customer.state_changed',
      'document.issued',
    ]);
    expect(last('payment.succeeded').data.amount_minor).toBe(1_900);
    expect(await subscription()).toMatchObject({ item_key: 'solo', pending_change: null });
    await pay.changePlanAtPage(organization, 'studio');
    expect((await customer()).grants).toMatchObject([{ details: { plan: 'studio' } }]);
  });
});

describe('a question', () => {
  test('with a field that does not exist is refused, and one with an address that was not declared', async () => {
    const code = async (path: string, body: object, method = 'POST') =>
      (await call(method, path, body)).error?.code;
    expect(await code('/checkout_sessions', asked('solo', 'month', { plan: 'solo' }))).toBe('invalid_input');
    const customerToo = { customer: { external_id: organization, mail: 'a@example.com' } };
    expect(await code('/checkout_sessions', asked('solo', 'month', customerToo))).toBe('invalid_input');
    expect((await call('GET', '/events?kind=payment.succeeded')).error?.code).toBe('invalid_input');
    for (const elsewhere of ['https://app.superseo.example/settings-2', 'https://evil.example/settings']) {
      const body = asked('solo', 'month', { return_url: elsewhere });
      expect(await code('/checkout_sessions', body)).toBe('return_url_not_allowed');
    }
    await buy('solo');
    expect(await code(`/customers/ext%3A${organization}`, { phone: '1' }, 'PATCH')).toBe('invalid_input');
  });

  test('about what is sold has every item with its prices, and a changed price is another one', async () => {
    const [solo] = (await call('GET', '/catalogue')).data.items;
    expect(solo).toMatchObject({ key: 'solo', kind: 'plan', prices: [{ every: 'month' }, {}, {}] });
    await buy('solo');
    const dearer = {
      ...manifest,
      plans: { solo: plan('solo', 29, 99), studio: { ...plan('studio', 49, 179), archived: true } },
    };
    expect(await during(() => pay.changeCatalogue(dearer))).toEqual(['catalogue.updated']);
    const { version, items } = (await call('GET', '/catalogue')).data;
    expect([version, items.length]).toEqual([2, 1]);
    expect(items[0].prices[0].id).not.toBe(solo.prices[0].id);
    expect((await call('GET', '/catalogue?include_archived=true')).data.items).toHaveLength(2);
    expect((await call('POST', '/checkout_sessions', asked('studio'))).error?.code).toBe('item_archived');
    // Who has it pays what they paid.
    await pay.renew(organization);
    expect(last('payment.succeeded').data.amount_minor).toBe(1_900);
    expect((await subscription()).price_id).toBe(solo.prices[0].id);
  });

  test('about what happened is answered by customer, by kind and by time, in pages', async () => {
    await buy('solo');
    const { id } = await customer();
    await clock.advanceTo('2027-02-12T09:00:00Z');
    const { payment_id } = await pay.renew(organization);
    const list = async (more: string) =>
      (await call('GET', `/events?type=payment.succeeded&customer_id=${id}${more}`)).data;
    const first = await list('&limit=1');
    expect(first.items).toMatchObject([{ payload: { payment_id }, occurred_at: '2027-02-12T09:00:00.000Z' }]);
    expect((await list(`&limit=1&cursor=${first.next_cursor}`)).next_cursor).toBeNull();
    expect((await list('&since=2027-02-01T00:00:00Z')).items).toHaveLength(1);
    expect((await list('&until=2027-01-01T00:00:00Z')).items).toEqual([]);
    expect((await call('GET', '/events?customer_id=cus_other')).data.items).toEqual([]);
    const one = first.items[0];
    expect((await call('GET', `/events/${one.id}`)).data).toEqual(one);
  });
});

describe('a key of a write', () => {
  test('is answered the same for ever, a refusal too', async () => {
    await buy('solo');
    const path = `/subscriptions/${(await customer()).subscription.id}`;
    const early = await call('POST', `${path}/resume`, undefined, { key: 'early' });
    expect(early).toMatchObject({ status: 409, error: { code: 'not_canceling' } });
    const cancelled = await call('POST', `${path}/cancel`, { when: 'period_end' }, { key: 'cancel' });
    expect(await call('POST', `${path}/resume`, undefined, { key: 'early' })).toEqual(early);
    await pay.resumeAtPage(organization);
    expect(await call('POST', `${path}/cancel`, { when: 'period_end' }, { key: 'cancel' })).toEqual(
      cancelled,
    );
    const other = await call('POST', `${path}/cancel`, { when: 'now' }, { key: 'cancel' });
    expect(other.error?.code).toBe('idempotency_key_reused');
    expect((await customer()).subscription.cancel_at_period_end).toBe(false);
  });

  test('keeps the refusal of a deletion that a dispute stopped, and of a plan that was off sale', async () => {
    const payment = await buy('solo');
    const gone = (key: string) => call('DELETE', `/customers/ext%3A${organization}`, undefined, { key });
    await pay.dispute(payment, 'open');
    const refused = await gone('early');
    expect(refused).toMatchObject({ status: 409, error: { code: 'disputed' } });
    await pay.dispute(payment, 'won');
    expect(await gone('early')).toEqual(refused);

    const offSale = {
      ...manifest,
      plans: { ...manifest.plans, solo: { ...plan('solo', 19, 69), archived: true } },
    };
    const press = (key: string, body = asked('solo')) => call('POST', '/checkout_sessions', body, { key });
    const page = await press('before');
    await pay.changeCatalogue(offSale);
    const archived = await press('during');
    expect(archived).toMatchObject({ status: 409, error: { code: 'item_archived' } });
    // What was answered before it was taken off sale is still the answer.
    expect(await press('before')).toEqual(page);
    await pay.changeCatalogue(manifest);
    expect(await press('during')).toEqual(archived);
    expect((await press('during', asked('studio'))).error?.code).toBe('idempotency_key_reused');
    expect((await press('after')).status).toBe(200);
    expect((await gone('late')).status).toBe(200);
  });

  test('keeps the refusal of an address, and none for a field that does not exist', async () => {
    const press = (body: object) => call('POST', '/checkout_sessions', body, { key: 'a-press' });
    const wrong = asked('solo', 'month', { plan: 'solo' });
    expect((await press(wrong)).error?.code).toBe('invalid_input');
    const elsewhere = asked('solo', 'month', { return_url: 'https://evil.example/settings' });
    const refused = await press(elsewhere);
    expect(refused).toMatchObject({ status: 422, error: { code: 'return_url_not_allowed' } });
    expect(await press(elsewhere)).toEqual(refused);
    expect((await press(asked('solo'))).error?.code).toBe('idempotency_key_reused');
  });

  test('that broke off there stays so, and nothing of it was done', async () => {
    await buy('solo');
    const cancel = (key: string) =>
      customer().then(({ subscription: { id } }) =>
        call('POST', `/subscriptions/${id}/cancel`, { when: 'period_end' }, { key }),
      );
    pay.breakOff(1);
    for (let time = 0; time < 2; time += 1) {
      expect(await cancel('first')).toMatchObject({
        status: 409,
        error: { code: 'idempotency_in_progress' },
      });
    }
    pay.breakOff(1, 'broken');
    for (let time = 0; time < 2; time += 1) {
      expect(await cancel('second')).toMatchObject({ status: 500, error: { code: 'internal_error' } });
    }
    expect((await customer()).subscription.cancel_at_period_end).toBe(false);
    expect((await cancel('third')).status).toBe(200);
  });
});

test('it is away for an hour, answers no other address, and knows its own key alone', async () => {
  const away = await pay.offline(() => pay.fetch(`${origin}/api/v1/products/me`));
  expect([away.status, away.headers.get('retry-after')]).toEqual([503, '3600']);
  for (const address of ['https://billing.office.codonic.dev/api/v1/products/me', 'https://example.com/']) {
    await expect(pay.fetch(address)).rejects.toMatchObject({ code: 'BLOCKED_ADDRESS' });
  }
  const wrong = (bearer: string) => call('GET', '/products/me', undefined, { bearer });
  expect((await wrong('np_test_other')).error?.code).toBe('bad_api_key');
  expect((await wrong('np_live_other')).error?.code).toBe('wrong_environment');
  expect(pay.asked.at(-1)).toEqual({
    method: 'GET',
    path: '/api/v1/products/me',
    body: null,
    idempotency_key: null,
  });
});

test('as the live system it has another address, another key and events of its own', async () => {
  const real = createFakeNimerPay({
    clock,
    environment: 'live',
    manifest: { ...manifest, return_urls: { live: ['https://app.superseo.example/settings'] } },
  });
  const at = 'https://billing.office.codonic.dev';
  const { data, environment } = await call('POST', '/checkout_sessions', asked('solo'), { of: real, at });
  expect(environment).toBe('live');
  expect(data.url).toMatch(/^https:\/\/checkout\.codonic\.dev\/pay\//);
  real.eventsTo((body, headers) => {
    verifyWebhook(body, headers, real.credential.webhook_secret, { environment: 'live' });
  });
  await real.completeCheckout(data.url);
  expect(real.answers).toHaveLength(real.events.length);
  const wrong = { of: real, at, bearer: pay.credential.api_key as string };
  expect((await call('GET', '/products/me', undefined, wrong)).error?.code).toBe('wrong_environment');
});

test('a page ends after a day, and with its customer', async () => {
  const [late, orphan] = [await pageFor('solo'), await pageFor('solo')];
  await pay.failPayment(orphan);
  expect(last('payment.failed').data).toMatchObject({
    purpose: 'checkout',
    metadata: { approval_id: 'the-approval' },
  });
  await expect(pay.completeCheckout(late.replace(/key=.*/, 'key=guessed'))).rejects.toThrow('no such page');
  await pay.deleteCustomer(organization);
  await expect(pay.completeCheckout(orphan)).rejects.toThrow('customer_deleted');
  const page = await pageFor('solo');
  await clock.advance(days(1));
  await expect(pay.completeCheckout(page)).rejects.toThrow('24 hours');
});

test('a test run is begun by a product and ends in the background', async () => {
  const { data } = await call('POST', '/sandbox/test_runs', { sellers: ['us-llc'], ref: 'superseo@1' });
  await pay.finishTestRun(data.id);
  const run = (await call('GET', `/sandbox/test_runs/${data.id}`)).data;
  expect(run).toMatchObject({ status: 'passed', attestation: expect.any(String) });
});

afterEach(() => {
  // Every state says of itself that it is newer than the one before.
  const versions = pay.events.filter(({ type }) => type === 'customer.state_changed');
  const seen = new Map<unknown, number>();
  for (const { data } of versions) {
    expect(data.version).toBeGreaterThan(seen.get(data.customer_id) ?? 0);
    seen.set(data.customer_id, Number(data.version));
  }
});
