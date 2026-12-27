/**
 * Answers of NimerPay, written from the types of its SDK: nobody has an account of ours there yet. `satisfies` holds each
 * one to what the operation promises, so a field that is missing or of another type fails the type check.
 */
import type { NimerPay } from 'nimerpay-sdk/client';
import type { Exchange } from '../src/core/exchange.ts';
import type { Recording } from '../src/core/recording.ts';

type Api = NimerPay['api'];
export type Answer<Name extends keyof Api> = Awaited<ReturnType<Api[Name]>>;

export const sandbox = 'https://sandbox.billing.office.codonic.dev';
export const live = 'https://billing.office.codonic.dev';

type Asked = [method: string, path: string, data: unknown, body?: unknown];

const exchange = (
  [method, path, json, body]: Asked,
  { status = 200, origin = sandbox }: { status?: number; origin?: string } = {},
): Exchange => ({
  request: { method, url: `${origin}/api/v1/${path}`, ...(body === undefined ? {} : { body }) },
  response: { status, headers: { 'content-type': 'application/json' }, json },
});

const recording = (name: string, exchanges: Exchange[]): Recording => ({
  provider: 'nimerpay',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'The types of nimerpay-sdk 0.3.0 at f9adbf1',
  exchanges,
});

/** What the sandbox answers, each in its envelope. */
export const told = (name: string, ...asked: Asked[]): Recording =>
  recording(
    name,
    asked.map(([method, path, data, body]) =>
      exchange([method, path, { environment: 'sandbox', data }, body]),
    ),
  );
/** The same of the live system. */
export const toldLive = (name: string, ...asked: Asked[]): Recording =>
  recording(
    name,
    asked.map(([method, path, data, body]) =>
      exchange([method, path, { environment: 'live', data }, body], { origin: live }),
    ),
  );
/** A refusal, in the form that every one has. */
export const refused = (status: number, code: string, ...[method, path, , body]: Asked): Recording =>
  recording(code, [
    exchange(
      [method, path, { environment: 'sandbox', error: { code, message: `In words: ${code}` } }, body],
      { status },
    ),
  ]);

/** A secret as NimerPay writes one, made here of words: a text of that form would look like a key to whoever scans for them. */
export const madeSecret = (words: string) => `whsec_${Buffer.from(words).toString('base64')}`;

export const organization = 'c0000000-0000-4000-8000-000000000001';
/** `ext:` and our id, as the SDK writes it into a path. */
export const byOurId = `customers/ext%3A${organization}`;
export const customerId = 'cus_test_8Xk2';
export const subscriptionId = 'sub_test_41Wz';

export const product = {
  slug: 'superseo',
  name: 'SuperSEO',
  default_locale: 'en',
  locales: ['en', 'he'],
  customers_are: 'organisations',
  cancel_url: 'https://sandbox.checkout.codonic.dev/pay/cancel/superseo',
} satisfies Answer<'productsMe'>;

const plan = {
  id: 'item_solo',
  key: 'solo',
  kind: 'plan',
  names: { en: 'Solo', he: 'סולו' },
  archived: false,
  grants: [{ kind: 'plan', plan: 'solo' }],
  prices: [
    {
      id: 'price_us_2',
      seller: 'us-llc',
      amount: { amount_minor: 1_900, currency: 'USD' },
      every: 'month',
      tax: 'added',
      active: true,
      version: 2,
      created_at: '2027-01-02T09:00:00Z',
    },
    {
      id: 'price_us_1',
      seller: 'us-llc',
      amount: { amount_minor: 1_500, currency: 'USD' },
      every: 'month',
      tax: 'added',
      active: false,
      version: 1,
      created_at: '2027-01-01T09:00:00Z',
    },
    {
      id: 'price_il_1',
      seller: 'il-dealer',
      amount: { amount_minor: 6_900, currency: 'ILS' },
      every: 'month',
      tax: 'included',
      active: true,
      version: 1,
      created_at: '2027-01-01T09:00:00Z',
    },
  ],
  rules: {},
  cycles: null,
  on_refund: 'proportional',
  pausable: false,
  max_pause_days: null,
  trial_days: null,
  trial_requires_card: true,
  when_below: null,
  max_per_month: null,
  max_amount_per_month: [],
  edit_version: 'v3',
} satisfies Answer<'catalogueGet'>['items'][number];

export const catalogue = {
  product: 'superseo',
  version: 3,
  file: 'plans: {}\n',
  manifest: {},
  items: [
    { ...plan, id: 'item_pack', key: 'pack-1', kind: 'pack', grants: [{ kind: 'credits', amount: 5 }] },
    plan,
    // Taken off sale, and by a fault of the file it gives nothing.
    { ...plan, id: 'item_old', key: 'old', archived: true, grants: [], prices: [] },
  ],
} satisfies Answer<'catalogueGet'>;

const state = {
  access_until: '2027-02-13T09:00:00.123456+00:00',
  external_id: organization,
  version: 7,
  subscription: {
    id: subscriptionId,
    item_key: 'solo',
    interval: 'month',
    quantity: 1,
    price_id: 'price_us_2',
    state: 'active',
    access_until: '2027-02-13T09:00:00.123456+00:00',
    period_start: '2027-01-12T09:00:00Z',
    period_end: '2027-02-12T09:00:00Z',
    renews_at: '2027-02-12T09:00:00Z',
    cancel_at_period_end: false,
    resumes_at: null,
    ended_at: null,
    ended_reason: null,
  },
  grants: [
    {
      id: 'grt_test_1',
      kind: 'plan',
      amount: null,
      revoked_amount: 0,
      details: { plan: 'solo' },
      expires_at: null,
      issued_at: '2027-01-12T09:00:00Z',
      source: { kind: 'subscription', id: subscriptionId },
      item_key: 'solo',
      trial: false,
    },
  ],
} satisfies Partial<Answer<'customersGet'>>;

export const customer = {
  ...state,
  id: customerId,
  product: 'superseo',
  state: 'active',
  deleted_at: null,
  created_at: '2027-01-12T08:59:00Z',
  email: 'dana@example.com',
  email_waits: null,
  name: 'Codonic',
  locale: 'en',
  billing_country: 'US',
  buyer: null,
  buyer_version: 0,
  seller: 'us-llc',
  payment_methods: [
    {
      id: 'pm_test_1',
      customer_id: customerId,
      seller: 'us-llc',
      status: 'active',
      is_default: true,
      brand: 'visa',
      last4: '4242',
      card_country: 'US',
      exp_month: 12,
      exp_year: 2030,
      created_at: '2027-01-12T09:00:00Z',
    },
  ],
  cards_version: 'v1',
  edit_version: 'v7',
  extended_cancellation_right: false,
  extended_cancellation_reason: null,
} satisfies Answer<'customersGet'>;

const moment = '2027-01-12T09:00:00.000Z';
const end = '2027-02-12T09:00:00.000Z';
/** The same as the adapter answers it, and as it reads it out of the event. */
export const customerState = {
  customer_id: customerId,
  external_id: organization,
  version: 7,
  access_until: '2027-02-13T09:00:00.123Z',
  subscription: {
    ...state.subscription,
    access_until: '2027-02-13T09:00:00.123Z',
    period_start: moment,
    period_end: end,
    renews_at: end,
  },
  grants: [{ ...state.grants[0], issued_at: moment }],
};
export const stateInEvent = { product: 'superseo', customer_id: customerId, ...state };

type Bill = Answer<'subscriptionsGet'>['invoices'][number];
export const bill = (more: Partial<Bill> = {}): Bill => ({
  id: 'inv_test_1',
  kind: 'period',
  status: 'paid',
  item_key: 'solo',
  amount_minor: 1_900,
  subtotal_minor: 1_900,
  credit_minor: 0,
  discount_minor: 0,
  currency: 'USD',
  period_start: '2027-01-12T09:00:00Z',
  period_end: '2027-02-12T09:00:00Z',
  attempts: 1,
  created_at: '2027-01-12T09:00:00Z',
  paid_at: '2027-01-12T09:00:00Z',
  last_attempt_at: '2027-01-12T09:00:00Z',
  next_attempt_at: null,
  access_ends_at: null,
  waiting_for_provider: false,
  payment_id: 'pay_test_1',
  failure: null,
  customer_id: customerId,
  subscription_id: subscriptionId,
  product: 'superseo',
  description: 'SuperSEO Solo',
  ...more,
});

const { resumes_at: _, ...running } = state.subscription;
export const subscription = {
  ...running,
  product: 'superseo',
  customer_id: customerId,
  created_at: '2027-01-12T09:00:00Z',
  seller: 'us-llc',
  price: { amount_minor: 1_900, currency: 'USD' },
  price_change: {
    answer: null,
    answered_at: null,
    currency: 'USD',
    effective_at: '2027-04-12T09:00:00Z',
    needs_consent: true,
    new_amount_minor: 2_300,
    old_amount_minor: 1_900,
    price_id: 'price_us_3',
    told_at: '2027-01-12T09:00:00Z',
  },
  pending_change: { interval: 'month', item_key: 'mini', price_id: 'price_mini', quantity: 1 },
  invoices: [bill()],
  coupon: null,
  cancel_requested_at: null,
  cancel_method: null,
  cancel_channel: null,
  cycles_paid: 1,
  cycles_total: null,
  gives_at: null,
  paused_at: null,
  pause_ends_at: null,
  trial_end: null,
} satisfies Answer<'subscriptionsGet'>;

export const subscriptionAnswer = {
  environment: 'sandbox',
  id: subscriptionId,
  item_key: 'solo',
  per: 'month',
  state: 'active',
  price: { amount_cents: 1_900, currency: 'USD' },
  price_id: 'price_us_2',
  seller: 'us-llc',
  pending_change: { plan: 'mini', per: 'month' },
  price_change: {
    amount_cents: 2_300,
    currency: 'USD',
    effective_at: '2027-04-12T09:00:00.000Z',
    needs_consent: true,
    answer: null,
  },
  unpaid: null,
  bills: [
    {
      id: 'inv_test_1',
      kind: 'period',
      item_key: 'solo',
      state: 'paid',
      is_being_tried: false,
      payment_id: 'pay_test_1',
      period_from: moment,
      period_to: end,
      amount_cents: 1_900,
      currency: 'USD',
      made_at: moment,
    },
  ],
};

/** One thing that happened, as the list of events has it. */
export const happened = (type: string, at: string, payload: Record<string, unknown>) =>
  ({
    id: `evt_test_${type}_${at}`,
    type,
    environment: 'sandbox',
    product: 'superseo',
    occurred_at: at,
    created_at: at,
    payload: { product: 'superseo', customer_id: customerId, ...payload },
  }) satisfies Answer<'eventsGet'>;
export const list = (items: Answer<'eventsList'>['items'], next_cursor: string | null = null) =>
  ({ items, next_cursor }) satisfies Answer<'eventsList'>;

const paidAt = '2027-01-12T09:00:00Z';
export const payment = (id: string, at = paidAt) =>
  happened('payment.succeeded', at, { payment_id: id, amount_minor: 1_900, currency: 'USD' });
export const eventsPath = (type: string, more: Record<string, string>) =>
  `events?${new URLSearchParams({ type, customer_id: customerId, ...more })}`;

/** The key in the address of a page stands as what a recording may have of one. */
export const session = {
  id: 'cs_test_1',
  url: 'https://sandbox.checkout.codonic.dev/pay/cs_test_1?key=[hidden]',
  state: 'open',
  product: 'superseo',
  customer_id: customerId,
  external_id: organization,
  payer: { email: 'dana@example.com', name: 'Dana', locale: null },
  items: [{ key: 'solo', interval: 'month', quantity: 1, or_plan: null }],
  coupon: null,
  seller: null,
  amount: null,
  payment_id: null,
  extra_payment_ids: [],
  return_url: 'https://app.superseo.example/settings?section=billing',
  locale: null,
  metadata: { approval_id: 'a0000000-0000-4000-8000-0000000000aa' },
  conversation: false,
  cancel_url: 'https://sandbox.checkout.codonic.dev/pay/cancel/superseo',
  created_at: '2027-01-12T09:00:00Z',
  expires_at: '2027-01-13T09:00:00Z',
  completed_at: null,
} satisfies Answer<'checkoutSessionsCreate'>;
/** Exactly what is sent for it. */
export const sessionBody = {
  items: [{ key: 'solo', interval: 'month' }],
  customer: { external_id: organization, email: 'billing@example.com', name: 'Codonic' },
  payer: { email: 'dana@example.com', name: 'Dana' },
  return_url: session.return_url,
  conversation: false,
  metadata: session.metadata,
};

export const portal = {
  id: 'pts_test_1',
  url: 'https://sandbox.checkout.codonic.dev/pay/portal/pts_test_1?key=[hidden]',
  customer_id: customerId,
  created_at: '2027-01-12T09:00:00Z',
  expires_at: '2027-01-12T10:00:00Z',
} satisfies Answer<'checkoutPortalSessionsCreate'>;

export const deleted = {
  id: customerId,
  external_id: organization,
  deleted_at: '2027-01-12T09:00:00Z',
} satisfies Answer<'customersDelete'>;
