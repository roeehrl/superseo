/**
 * NimerPay, the payment provider (D47): its API, its pages, its renewals and refunds, and its signed events.
 *
 *   const pay = createFakeNimerPay({ clock, manifest: 'billing/catalogue.yaml' });
 *   const app = await createTestApp({ outside: pay.fetch });       // its credential is `pay.credential`
 *   pay.eventsTo((body, headers) => post('/hooks/nimerpay', body, headers));
 *   await pay.completeCheckout(url);                               // the owner pays on the page that `url` is of
 *
 * It is the fake of NimerPay's own SDK with a layer around it. The SDK's one does the envelopes, the keys against a
 * second write, sessions, purchases, renewals, refunds, disputes, deletions and test runs. The layer adds what the
 * platform stands on and what that one leaves out: our clock, the real addresses, the refusal of a field that does not
 * exist, whole answers, the seller by the country, the moments of a real period, a move to another plan, and documents.
 * Each has its reason where it is.
 *
 * What a page does is a method here, and each ends when the events of it were answered. They go out in the order in
 * which NimerPay writes them, after everything that they tell of has happened. No promise of NimerPay covers that order.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { type Clock, systemClock } from '@superseo/api-contract/primitives';
import { load } from 'nimerpay-sdk/catalogue';
import type { NimerPay } from 'nimerpay-sdk/client';
import { ADDRESSES, type Environment } from 'nimerpay-sdk/keys';
import { ADDRESS, LIVE, FakeNimerPay as SdkFake } from 'nimerpay-sdk/testing';
import { sign } from 'nimerpay-sdk/webhooks';

type Api = NimerPay['api'];
/** What an operation answers, by the types that the SDK makes from NimerPay's own description. */
type Answer<Name extends keyof Api> = Awaited<ReturnType<Api[Name]>>;
type Body<Name extends keyof Api, At extends 0 | 1> = NonNullable<Parameters<Api[Name]>[At]>;
/** A record of the SDK's fake, and a catalogue file as data. Neither has a type there. */
type Row = SdkFake['manifest'];
type Bill = Answer<'subscriptionsGet'>['invoices'][number];
type Card = Answer<'customersGet'>['payment_methods'][number];
type Interval = 'month' | 'year';

const day = 86_400_000;

// ------------------------------------------------------------------------------------------------ our clock

/**
 * The SDK's fake reads the time of the machine and takes no clock. So while it runs, and for what it starts alone, `Date`
 * is a stand-in that tells the time of ours. Everybody else who asks meanwhile gets the time of the machine as before.
 * The day that the SDK takes a clock, this goes.
 */
const running = new AsyncLocalStorage<Clock>();
let runs = 0;
let machine: DateConstructor | null = null;
let standIn: DateConstructor | null = null;

async function atTimeOf<Result>(clock: Clock, work: () => Promise<Result>): Promise<Result> {
  runs += 1;
  if (runs === 1) {
    const real = globalThis.Date;
    // A clock may itself ask the machine, and must not be asked by its own question.
    const now = (): number | null => {
      const ours = running.getStore();
      return ours === undefined ? null : running.exit(() => ours.now().getTime());
    };
    machine = real;
    standIn = new Proxy(real, {
      construct(target, given: unknown[]) {
        const at = given.length === 0 ? now() : null;
        return Reflect.construct(target, at === null ? given : [at]) as Date;
      },
      get: (target, name) =>
        name === 'now' ? () => now() ?? target.now() : (Reflect.get(target, name) as unknown),
    });
    globalThis.Date = standIn;
  }
  try {
    return await running.run(clock, work);
  } finally {
    runs -= 1;
    // A test may have put a `Date` of its own there meanwhile, and that one stays.
    if (runs === 0 && machine !== null && globalThis.Date === standIn) globalThis.Date = machine;
  }
}

/** Months later at the same hour, and on the last day of a month that has no such day. */
function monthsAfter(at: string, months: number): string {
  const then = new Date(at);
  const wanted = then.getUTCDate();
  then.setUTCDate(1);
  then.setUTCMonth(then.getUTCMonth() + months);
  const last = new Date(Date.UTC(then.getUTCFullYear(), then.getUTCMonth() + 1, 0)).getUTCDate();
  then.setUTCDate(Math.min(wanted, last));
  return then.toISOString();
}
const daysAfter = (at: string, days: number): string => new Date(Date.parse(at) + days * day).toISOString();
const monthsOf = { month: 1, year: 12 } as const;

/** In most events a moment has an offset, and the parts of a second only where there are any. */
const withOffset = (value: unknown): unknown => {
  if (typeof value === 'string') {
    const parts = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{3}))?Z$/.exec(value);
    if (parts === null) return value;
    return `${parts[1]}${(parts[2] ?? '000') === '000' ? '' : `.${parts[2]}000`}+00:00`;
  }
  if (Array.isArray(value)) return value.map(withOffset);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, withOffset(item)]));
};

// ---------------------------------------------------------------------------------------- what may be asked

/** The real one refuses a field that an operation does not have. `satisfies` holds the names to the SDK's types. */
interface Fields {
  readonly [name: string]: true | Fields;
}
const contact = { email: true, locale: true, name: true } as const;
const bodies = {
  'POST /checkout_sessions': {
    automatic_charges: true,
    conversation: true,
    coupon: true,
    customer: {
      ...contact,
      billing_country: true,
      buyer: true,
      external_id: true,
    } satisfies Record<keyof Body<'checkoutSessionsCreate', 0>['customer'], true>,
    items: { interval: true, key: true, or_plan: true, quantity: true } satisfies Record<
      keyof Body<'checkoutSessionsCreate', 0>['items'][number],
      true
    >,
    locale: true,
    metadata: true,
    payer: contact satisfies Record<keyof NonNullable<Body<'checkoutSessionsCreate', 0>['payer']>, true>,
    product: true,
    return_url: true,
  } satisfies Record<keyof Body<'checkoutSessionsCreate', 0>, true | Fields>,
  'POST /portal_sessions': {
    can_change_contact: true,
    customer_id: true,
    external_id: true,
    flow: true,
    locale: true,
    product: true,
    return_url: true,
  } satisfies Record<keyof Body<'checkoutPortalSessionsCreate', 0>, true>,
  'PATCH /customers/*': {
    ...contact,
    billing_country: true,
    expected_version: true,
    product: true,
  } satisfies Record<keyof Body<'customersUpdate', 1>, true>,
  'POST /subscriptions/*/cancel': { channel: true, reason: true, when: true } satisfies Record<
    keyof Body<'subscriptionsCancel', 1>,
    true
  >,
} as const satisfies Record<string, Fields>;
const queries = {
  'GET /events': {
    limit: true,
    cursor: true,
    product: true,
    type: true,
    customer_id: true,
    since: true,
    until: true,
  } satisfies Record<keyof Body<'eventsList', 0>, true>,
  'GET /catalogue': { product: true, include_archived: true } satisfies Record<
    keyof Body<'catalogueGet', 0>,
    true
  >,
  'GET /customers/*': { product: true } satisfies Record<keyof Body<'customersGet', 1>, true>,
  'GET /products/me': { product: true } satisfies Record<keyof Body<'productsMe', 0>, true>,
} as const satisfies Record<string, Fields>;

/** The first field that is not among these, with its place. */
function unknownIn(value: unknown, fields: Fields, place = ''): string | null {
  if (Array.isArray(value)) return value.map((one) => unknownIn(one, fields, place)).find(Boolean) ?? null;
  if (typeof value !== 'object' || value === null) return null;
  for (const [name, inside] of Object.entries(value)) {
    const known = Object.hasOwn(fields, name) ? fields[name] : undefined;
    if (known === undefined) return `${place}${name}`;
    const deeper = known === true ? null : unknownIn(inside, known, `${place}${name}.`);
    if (deeper !== null) return deeper;
  }
  return null;
}

class Refusal extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ----------------------------------------------------------------------------------------------- the prices

interface Price {
  /** Another one after each change of the amount, as there. Who pays the old one goes on paying it. */
  readonly id: string;
  readonly seller: string;
  readonly amount_minor: number;
  readonly currency: string;
  readonly every: Interval;
  readonly tax: 'included' | 'added' | null;
}

function pricesOf(manifest: Row, key: string): Price[] {
  const prices = (manifest.plans?.[key]?.prices ?? []) as Row[];
  return prices.map((price) => {
    const currency = Object.keys(price).find((name) => /^[A-Z]{3}$/.test(name)) ?? '';
    const amount_minor = Math.round(Number(price[currency]) * 100);
    const every = (price.every ?? 'month') as Interval;
    const seller = String(price.seller);
    const id = `price_test_${key}_${seller}_${every}_${amount_minor}`;
    return { id, seller, amount_minor, currency, every, tax: price.tax ?? null };
  });
}

/** Which of the two companies sells, as NimerPay starts: it knows no other country yet. */
const sellerOf: Readonly<Record<string, string>> = { US: 'us-llc', IL: 'il-dealer' };

// ------------------------------------------------------------------------------------------- what is kept beside

/** What the SDK's fake does not keep of a customer. */
interface Beside {
  seller: string | null;
  cards: Card[];
  price: Price | null;
  /** The newest first. */
  bills: Bill[];
  /** The smaller plan that waits for the end of the period. */
  pending: { readonly key: string; readonly price: Price } | null;
  /** The periods are counted from here each time: a plan from 31 January renews on 28 February and on 31 March. */
  anchor: string;
  period: number;
  readonly created_at: string;
}

export interface AskedRequest {
  readonly method: string;
  /** With what follows it, as it came: `/api/v1/customers/ext%3A…`. */
  readonly path: string;
  readonly body: unknown;
  /** Null for a read. */
  readonly idempotency_key: string | null;
}

/** An event as it was sent. */
export interface SentEvent {
  readonly id: string;
  readonly type: string;
  readonly timestamp: string;
  readonly environment: Environment;
  readonly product: string;
  readonly data: Readonly<Record<string, unknown>>;
}

/** What receives the events: the raw body with its headers. It answers a status, or a response that has one. */
export type EventsTarget = (
  body: Uint8Array,
  headers: Readonly<Record<string, string>>,
) => unknown | Promise<unknown>;

export interface FakeNimerPayOptions {
  readonly clock: Clock;
  /** What is sold: the path of a catalogue file, or what is in one. */
  readonly manifest: string | Readonly<Record<string, unknown>>;
  /** The slug. */
  readonly product?: string;
  /**
   * `sandbox` when it is left out. As `live` it has the address and the key of the real system, for a test of the change
   * from the one to the other: two of them, each with the requests of its own host. The ids stay those of the sandbox.
   */
  readonly environment?: Environment;
}

/** The days after which an unpaid bill is tried again, and those that access still lasts after the last of them. */
const tries = [2, 7, 14, 21] as const;
const grace = 3;
/** The access of an unpaid plan. */
const unpaidDays = tries[3] + grace;

const newId = (kind: string) => `${kind}_test_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
/** That many days of a period, to the nearest cent. */
const part = (amount: number, days: number, of: number) => Math.floor((2 * amount * days + of) / (2 * of));

export function createFakeNimerPay(options: FakeNimerPayOptions) {
  const { clock, product = 'superseo', environment = 'sandbox' } = options;
  const dataOf = (manifest: string | Readonly<Record<string, unknown>>): Row =>
    typeof manifest === 'string' ? load(manifest) : structuredClone(manifest);
  const sdk = new SdkFake({ product, manifest: dataOf(options.manifest) });
  const isLive = environment === 'live';
  const credential = {
    api_key: isLive ? 'np_live_fake' : sdk.api_key,
    webhook_secret: isLive
      ? `whsec_${Buffer.from('the live secret of the fake NimerPay').toString('base64')}`
      : sdk.webhook_secret,
  } as const;
  const api = new URL(ADDRESSES[environment]);
  /** The origin of the pages. The SDK's fake writes one of its own. */
  const pages = isLive ? 'https://checkout.codonic.dev' : 'https://sandbox.checkout.codonic.dev';

  const asked: AskedRequest[] = [];
  const events: SentEvent[] = [];
  const answers: number[] = [];
  const beside = new Map<string, Beside>();
  /** What was answered to each key of a write, and to which call. It is the answer for ever, a refusal too. */
  const settled = new Map<
    string,
    { readonly call: string; readonly status: number; readonly text: string }
  >();
  /** The keys of writes that broke off while they ran. */
  const interrupted = new Set<string>();
  const disputes = new Map<string, string>();
  let toBreak: { times: number; as: 'running' | 'broken' } = { times: 0, as: 'running' };
  let isOffline = false;
  let target: EventsTarget | null = null;
  let documents = 0;
  let waiting: SentEvent[] = [];
  /** A dispute that was told of already is not told of again when it ends. */
  let isHushed = (_: string): boolean => false;
  let turn: Promise<unknown> = Promise.resolve();

  const now = (): string => clock.now().toISOString();

  // ------------------------------------------------------------------------------------- one thing at a time

  /** Runs `work` alone, at our time, and then sends the events of it, as nobody holds anything any more. */
  async function act<Result>(work: () => Promise<Result>): Promise<Result> {
    let batch: SentEvent[] = [];
    const mine = turn.then(async () => {
      try {
        return await atTimeOf(clock, work);
      } finally {
        batch = waiting;
        waiting = [];
      }
    });
    turn = mine.catch(() => undefined);
    const result = await mine;
    for (const event of batch) await post(event);
    return result;
  }

  async function post(event: SentEvent): Promise<void> {
    if (target === null) return;
    const body = Buffer.from(JSON.stringify(event), 'utf8');
    // Of the machine and not of our clock: a signature has the time of the world, and is checked against it.
    const at = Math.floor(systemClock.now().getTime() / 1000);
    const answer = await target(body, {
      'content-type': 'application/json',
      'user-agent': 'NimerPay-Webhooks/1',
      'webhook-id': event.id,
      'webhook-timestamp': `${at}`,
      'webhook-signature': sign(credential.webhook_secret, event.id, at, body),
    });
    const { status } = (typeof answer === 'object' && answer !== null ? answer : {}) as { status?: unknown };
    answers.push(typeof answer === 'number' ? answer : typeof status === 'number' ? status : 200);
  }

  // ------------------------------------------------------------------------------------------- the customers

  const customerOf = (organization: string): Row => {
    const found = [...sdk.customers.values()].find(
      ({ external_id, deleted_at }) => external_id === organization && !deleted_at,
    );
    if (found === undefined) throw new Error(`NimerPay has no customer for the organization ${organization}`);
    return found;
  };
  function besideOf(customer: Row): Beside {
    const held = beside.get(customer.id);
    if (held !== undefined) return held;
    const at = now();
    const made: Beside = {
      seller: null,
      cards: [],
      price: null,
      bills: [],
      pending: null,
      anchor: at,
      period: 0,
      created_at: at,
    };
    beside.set(customer.id, made);
    return made;
  }
  /** A plan that runs. */
  function planOf(organization: string): { customer: Row; plan: Row; held: Beside } {
    const customer = customerOf(organization);
    const plan = customer.subscription as Row | null;
    if (plan === null || !LIVE.includes(plan.state))
      throw new Error(`${organization} has no plan at NimerPay`);
    return { customer, plan, held: besideOf(customer) };
  }

  /** Access goes on for a day after a period that is renewed, and for weeks after one that nobody paid. */
  function accessOf(plan: Row): string {
    const end = plan.period_end as string;
    if (!LIVE.includes(plan.state)) {
      return plan.cancel_at_period_end && end < plan.access_until ? end : plan.access_until;
    }
    if (plan.state === 'past_due') return daysAfter(end, unpaidDays);
    return plan.state === 'paused' || plan.renews_at === null ? end : daysAfter(end, 1);
  }
  const stateOf = (plan: Row, held: Beside) =>
    ({
      id: plan.id,
      item_key: plan.item_key,
      interval: plan.interval,
      quantity: plan.quantity,
      price_id: plan.price_id === null ? null : (held.price?.id ?? plan.price_id),
      state: plan.state,
      access_until: accessOf(plan),
      period_start: plan.period_start,
      period_end: plan.period_end,
      renews_at: plan.renews_at,
      cancel_at_period_end: plan.cancel_at_period_end,
      resumes_at: plan.resumes_at,
      ended_at: plan.ended_at,
      ended_reason: plan.ended_reason,
    }) satisfies NonNullable<Answer<'customersGet'>['subscription']>;
  /** The active ones, the newest first. */
  const grantsOf = (customer: Row) =>
    [...sdk.grants.values()]
      .filter((grant) => grant.customer_id === customer.id && grant.status === 'active')
      .reverse()
      .map(
        (grant) =>
          ({
            id: grant.id,
            kind: grant.kind,
            amount: grant.amount,
            revoked_amount: grant.revoked_amount,
            details: grant.details,
            expires_at: grant.expires_at,
            issued_at: grant.issued_at,
            source: grant.source,
            item_key: grant.item_key,
            trial: grant.trial,
          }) satisfies Answer<'customersGet'>['grants'][number],
      );

  /** What the SDK's fake tells of a customer and what this one adds, in the form of the event. */
  const factsOf = (customer: Row) => {
    const subscription = customer.subscription ? stateOf(customer.subscription, besideOf(customer)) : null;
    return {
      external_id: customer.external_id as string,
      version: customer.version as number,
      access_until: subscription?.access_until ?? null,
      subscription,
      grants: grantsOf(customer),
    };
  };
  async function tellState(customer: Row): Promise<void> {
    customer.version += 1;
    await sdk.send('customer.state_changed', { customer_id: customer.id, ...factsOf(customer) });
  }

  // ---------------------------------------------------------------------------------------------- the events

  /** Every event of the SDK's fake comes by here, and becomes what the real one tells. */
  function hear(event: Row): void {
    const { type } = event;
    if (isHushed(type)) return;
    const customer = sdk.customers.get(event.data.customer_id);
    const held = customer === undefined ? null : besideOf(customer);
    let data: Row = event.data;
    if (customer !== undefined && held !== null) {
      if (type === 'customer.state_changed') data = { ...data, ...factsOf(customer), version: data.version };
      else if (type.startsWith('subscription.')) data = { ...data, ...ofPlan(type, customer, held) };
      else if (type === 'checkout.completed') {
        const items = (data.items as Row[]).map((item) => ({ ...item, price_id: held.price?.id }));
        data = { ...data, items };
      } else if (data.purpose === 'renewal') {
        const bill = held.bills.find(({ status }) => status === 'open');
        const source = { kind: 'subscription_invoice', id: bill?.id ?? data.source.id };
        data = {
          ...data,
          source,
          attempt: bill?.attempts,
          metadata: { subscription_id: customer.subscription.id },
        };
      }
    }
    const sent: SentEvent = {
      id: event.id,
      type,
      timestamp: event.timestamp,
      environment,
      product,
      data: (type === 'customer.state_changed' ? data : withOffset(data)) as SentEvent['data'],
    };
    // As it was then, whatever happens to the records of the fake since.
    const copy = structuredClone(sent);
    events.push(copy);
    waiting.push(copy);
  }

  /** The SDK's fake counts 30 days for a period of any length. This is where a plan gets its real one. */
  function ofPlan(type: string, customer: Row, held: Beside): Row {
    const plan = customer.subscription as Row;
    if (type === 'subscription.created' && plan.state === 'active') {
      held.anchor = plan.period_start;
      held.period = 0;
      putPeriod(plan, held);
    }
    if (type === 'subscription.renewed') {
      held.period += 1;
      putPeriod(plan, held);
    }
    if (type === 'subscription.cancel_scheduled' || type === 'subscription.canceled') held.pending = null;
    if (type === 'subscription.canceled') {
      for (const bill of held.bills) if (bill.status === 'open') bill.status = 'void';
    }
    const { id: _, access_until, price_id, period_start, period_end } = stateOf(plan, held);
    return { price_id, period_start, period_end, access_until };
  }
  function putPeriod(plan: Row, held: Beside): void {
    const months = monthsOf[plan.interval as Interval];
    plan.period_start = monthsAfter(held.anchor, months * held.period);
    plan.period_end = monthsAfter(held.anchor, months * (held.period + 1));
    plan.renews_at = plan.period_end;
  }

  sdk.webhooksTo((body) => {
    hear(JSON.parse(Buffer.from(body).toString('utf8')) as Row);
    return 200;
  });

  /** Each payment gets a document. NimerPay tells of it without our id of the organization. */
  async function sendDocument(payment: Row): Promise<void> {
    documents += 1;
    await sdk.send('document.issued', {
      document_id: newId('doc'),
      payment_id: payment.id,
      refund_id: null,
      kind: 'receipt',
      number: `${1000 + documents}`,
      seller: payment.seller,
      customer_id: payment.customer_id,
    });
  }

  // ----------------------------------------------------------------------------------------------- the bills

  function billFor(customer: Row, held: Beside, more: Partial<Bill> = {}): Bill {
    const plan = customer.subscription as Row;
    const price = held.price;
    if (price === null) throw new Error('A plan without a price has no bill');
    const months = monthsOf[plan.interval as Interval];
    const bill: Bill = {
      id: newId('inv'),
      kind: 'period',
      status: 'open',
      item_key: plan.item_key,
      amount_minor: price.amount_minor,
      subtotal_minor: price.amount_minor,
      credit_minor: 0,
      discount_minor: 0,
      currency: price.currency,
      period_start: plan.period_end,
      period_end: monthsAfter(held.anchor, months * (held.period + 2)),
      attempts: 0,
      created_at: now(),
      paid_at: null,
      last_attempt_at: null,
      next_attempt_at: null,
      access_ends_at: null,
      waiting_for_provider: false,
      payment_id: null,
      failure: null,
      customer_id: customer.id,
      subscription_id: plan.id,
      product,
      description: product,
      ...more,
    };
    held.bills.unshift(bill);
    return bill;
  }
  const openBill = (held: Beside): Bill | undefined =>
    held.bills.find(({ status, kind }) => status === 'open' && kind === 'period');

  /** The bill of the next period, on the plan that holds from then on. */
  async function dueBill(customer: Row, plan: Row, held: Beside): Promise<Bill> {
    const open = openBill(held);
    if (open !== undefined) return open;
    if (held.pending !== null) {
      const { key, price } = held.pending;
      held.pending = null;
      if (price.every !== plan.interval) {
        held.anchor = plan.period_end;
        held.period = -1;
      }
      await putOnPlan(customer, plan, held, key, price);
    }
    return billFor(customer, held);
  }

  /** The SDK's fake takes the first price that fits its seller. So while it works, the catalogue has this one alone. */
  async function atPrice<Result>(key: string, price: Price, work: () => Promise<Result>): Promise<Result> {
    const { manifest, seller } = sdk;
    const { currency, amount_minor, every, tax } = price;
    const one = { seller: price.seller, [currency]: (amount_minor / 100).toFixed(2), every, tax };
    const item = { grants: [], ...manifest.plans?.[key], prices: [one] };
    sdk.manifest = { ...manifest, plans: { ...manifest.plans, [key]: item } };
    sdk.seller = price.seller;
    try {
      return await work();
    } finally {
      sdk.manifest = manifest;
      sdk.seller = seller;
    }
  }

  // --------------------------------------------------------------------------------- moving to another plan

  const standingOf = (key: string): Row[] =>
    ((sdk.manifest.plans?.[key]?.grants ?? []) as Row[]).filter(({ per }) => per !== 'period');
  const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
  const grantData = (customer: Row, grant: Row): Row => ({
    ...grant.details,
    grant_id: grant.id,
    external_id: customer.external_id,
    customer_id: customer.id,
    kind: grant.kind,
    amount: grant.amount,
    expires_at: grant.expires_at,
    source: grant.source,
    payment_id: grant.payment_id,
    item_key: grant.item_key,
    trial: grant.trial,
  });

  /** What two plans give alike is kept over a change, and goes on naming the old one. */
  async function putOnPlan(customer: Row, plan: Row, held: Beside, key: string, price: Price): Promise<void> {
    plan.item_key = key;
    plan.interval = price.every;
    held.price = price;
    const wanted = standingOf(key).map(({ kind, amount = null, per: _, grant_every: __, ...details }) => ({
      kind,
      amount,
      details,
    }));
    const theirs = [...sdk.grants.values()].filter(
      (grant) => grant.subscription_id === plan.id && grant.status === 'active',
    );
    const isLike = (grant: Row) => (one: Row) =>
      same([grant.kind, grant.amount, grant.details], [one.kind, one.amount, one.details]);
    for (const grant of theirs.filter((one) => !wanted.some(isLike(one)))) {
      grant.status = 'revoked';
      const more = { reason: 'plan_changed', partial: false };
      await sdk.send('grant.revoked', { ...grantData(customer, grant), ...more });
    }
    for (const one of wanted.filter((entry) => !theirs.some((grant) => isLike(grant)(entry)))) {
      const grant = {
        ...one,
        id: newId('grt'),
        customer_id: customer.id,
        revoked_amount: 0,
        item_key: key,
        payment_id: null,
        subscription_id: plan.id,
        source: { kind: 'subscription', id: plan.id },
        status: 'active',
        issued_at: now(),
        expires_at: null,
        trial: false,
      };
      sdk.grants.set(grant.id, grant);
      await sdk.send('grant.issued', grantData(customer, grant));
    }
  }

  interface Move {
    /** Null: the card was declined, and nothing changed. */
    readonly change: Row | null;
    readonly amount: { readonly amount_minor: number; readonly currency: string };
    readonly payment_id: string | null;
  }
  /**
   * A dearer plan holds at once, for the difference of the days that are left. A cheaper one, by the price of a month,
   * waits for the end of the period, and so does one that would give money back.
   */
  async function move(customer: Row, key: string, price: Price, isDeclined: boolean): Promise<Move> {
    const plan = customer.subscription as Row;
    const held = besideOf(customer);
    const old = held.price;
    if (old === null || plan.state !== 'active' || plan.cancel_at_period_end || openBill(held)) {
      throw new Error(`The page does not let a plan be changed that is ${plan.state}, unpaid or ending`);
    }
    const isSame = key === plan.item_key && price.every === plan.interval;
    if (isSame && held.pending === null) throw new Error(`The page says that they have ${key} already`);
    const told = (effective_at: string): Row => ({
      subscription_id: plan.id,
      item_key: key,
      interval: price.every,
      effective_at,
    });
    const free = { amount_minor: 0, currency: price.currency };
    const isNew = price.every !== plan.interval;
    const days = Math.max(Math.round((Date.parse(plan.period_end) - Date.parse(plan.period_start)) / day), 1);
    const used = Math.floor((clock.now().getTime() - Date.parse(plan.period_start)) / day);
    const left = Math.max(days - used, 0);
    const credit = part(old.amount_minor, left, days);
    const due = (isNew ? price.amount_minor : part(price.amount_minor, left, days)) - credit;
    const isDearer = price.amount_minor * monthsOf[old.every] >= old.amount_minor * monthsOf[price.every];
    if (isSame || !isDearer || (isNew && due <= 0)) {
      held.pending = isSame ? null : { key, price };
      await tellState(customer);
      return { change: told(isSame ? now() : plan.period_end), amount: free, payment_id: null };
    }
    const amount = { amount_minor: Math.max(due, 0), currency: price.currency };
    const bill = billFor(customer, held, {
      kind: 'change',
      item_key: key,
      amount_minor: amount.amount_minor,
      subtotal_minor: amount.amount_minor + credit,
      credit_minor: credit,
      period_start: now(),
      period_end: isNew ? monthsAfter(now(), monthsOf[price.every]) : plan.period_end,
      attempts: 1,
      last_attempt_at: now(),
    });
    let payment: Row | null = null;
    if (amount.amount_minor > 0) {
      payment = {
        id: newId('pay'),
        product,
        customer_id: customer.id,
        seller: price.seller,
        amount,
        ...amount,
        purpose: 'renewal',
        status: isDeclined ? 'failed' : 'succeeded',
        method_id: held.cards[0]?.id ?? null,
        source: { kind: 'subscription_invoice', id: bill.id },
        failure: isDeclined ? { code: 'card_declined', kind: 'soft' } : null,
        payer: null,
        description: product,
        metadata: { subscription_id: plan.id },
        returned: 0,
      };
      sdk.payments.set(payment.id, payment);
      bill.payment_id = payment.id;
      await sdk.send(`payment.${payment.status}`, paymentData(customer, payment));
    }
    if (isDeclined) {
      // Nothing is owed, and no state is told: only the bill says what became of it.
      bill.status = 'void';
      bill.failure = { code: 'card_declined', kind: 'soft' };
      return { change: null, amount, payment_id: payment?.id ?? null };
    }
    bill.status = 'paid';
    bill.paid_at = now();
    held.pending = null;
    if (isNew) {
      held.anchor = now();
      held.period = 0;
    }
    await putOnPlan(customer, plan, held, key, price);
    if (isNew) putPeriod(plan, held);
    await tellState(customer);
    return { change: told(now()), amount, payment_id: payment?.id ?? null };
  }
  const paymentData = (customer: Row, payment: Row): Row => {
    const { amount_minor } = payment;
    return {
      payment_id: payment.id,
      external_id: customer.external_id,
      customer_id: customer.id,
      seller: payment.seller,
      amount_minor,
      currency: payment.currency,
      purpose: payment.purpose,
      source: payment.source,
      description: payment.description,
      metadata: payment.metadata,
      ...(payment.failure === null ? {} : { failure: payment.failure }),
      attempt: 1,
      card_brand: 'visa',
      platform: 'card',
      fee: null,
      tax: {
        net_minor: amount_minor,
        tax_minor: 0,
        gross_minor: amount_minor,
        rate_bp: 0,
        mode: 'vat_exempt',
      },
      occurred_at: now(),
    };
  };

  // ----------------------------------------------------------------------------------------------- the pages

  function sessionAt(url: string): { session: Row; customer: Row; line: Row } {
    const session = [...sdk.sessions.values()].find((one) => one.url.replace(ADDRESS, pages) === url);
    if (session === undefined) throw new Error('There is no such page. Give the whole address, with its key');
    if (session.state !== 'open') throw new Error(`The page is ${session.state}`);
    if (Date.parse(session.expires_at) <= clock.now().getTime())
      throw new Error('The page ended after 24 hours');
    const customer = sdk.customers.get(session.customer_id) as Row;
    if (customer.deleted_at) throw new Error('customer_deleted: the page can no longer be paid');
    return { session, customer, line: session.items[0] };
  }
  /** The country decides the seller, and the first payment fixes it. */
  function priceAt(held: Beside, key: string, per: Interval | null, country: string): Price {
    const seller = held.seller ?? sellerOf[country];
    if (seller === undefined) throw new Error(`The page says: we do not sell to ${country} yet`);
    const found = pricesOf(sdk.manifest, key).find(
      (one) => one.seller === seller && (per === null || one.every === per),
    );
    if (found === undefined) throw new Error(`The page says: ${key} is not offered in ${country}`);
    return found;
  }
  const isRunning = (customer: Row): boolean =>
    customer.subscription !== null &&
    customer.subscription !== undefined &&
    customer.subscription.state !== 'trialing' &&
    LIVE.includes(customer.subscription.state);

  async function moveAt(session: Row, customer: Row, line: Row, isDeclined: boolean): Promise<Move> {
    const held = besideOf(customer);
    const made = await move(customer, line.key, priceAt(held, line.key, line.interval, ''), isDeclined);
    if (made.change === null) return made;
    Object.assign(session, { state: 'completed', completed_at: now(), seller: held.seller });
    await sdk.send('checkout.completed', {
      session_id: session.id,
      customer_id: customer.id,
      external_id: customer.external_id,
      // Also when the difference was paid: that payment is the one of the bill.
      payment_id: null,
      seller: held.seller,
      items: [],
      change: made.change,
      coupon: null,
      payment_method_id: null,
      ...made.amount,
      metadata: session.metadata,
      completed_at: session.completed_at,
    });
    return made;
  }
  async function documentOf(payment_id: string | null): Promise<void> {
    const payment = payment_id === null ? undefined : sdk.payments.get(payment_id);
    if (payment?.status === 'succeeded') await sendDocument(payment);
  }

  /** A request of ours from inside, as what a page does and an API can do as well. Its refusal is a fault of the test. */
  async function ask(method: string, path: string, body: object = {}): Promise<Row> {
    const headers = { authorization: `Bearer ${sdk.api_key}`, 'idempotency-key': randomUUID() };
    const sent = Buffer.from(JSON.stringify(body));
    const [status, answer] = await sdk.handle(method, `/api/v1${path}`, headers, sent);
    if (status !== 200) throw new Error(`${answer.error.code}: ${answer.error.message}`);
    return answer.data as Row;
  }

  // --------------------------------------------------------------------------------------------- the answers

  const customerAnswer = (customer: Row) => {
    const held = besideOf(customer);
    return {
      id: customer.id,
      product,
      ...factsOf(customer),
      state: customer.deleted_at ? 'deleted' : 'active',
      deleted_at: customer.deleted_at ?? null,
      created_at: held.created_at,
      email: customer.email ?? null,
      email_waits: null,
      name: customer.name ?? null,
      locale: customer.locale ?? null,
      billing_country: customer.billing_country ?? null,
      buyer: null,
      buyer_version: 0,
      seller: held.seller,
      payment_methods: held.cards,
      cards_version: `v${held.cards.length}`,
      edit_version: `v${customer.version}`,
      extended_cancellation_right: false,
      extended_cancellation_reason: null,
    } satisfies Answer<'customersGet'>;
  };
  const subscriptionAnswer = (customer: Row) => {
    const plan = customer.subscription as Row;
    const held = besideOf(customer);
    const { price, pending } = held;
    const { resumes_at, ...state } = stateOf(plan, held);
    return {
      ...state,
      product,
      customer_id: customer.id,
      created_at: held.bills.at(-1)?.created_at ?? plan.period_start,
      seller: held.seller ?? '',
      price: price === null ? null : { amount_minor: price.amount_minor, currency: price.currency },
      price_change: null,
      pending_change:
        pending === null
          ? null
          : {
              item_key: pending.key,
              price_id: pending.price.id,
              interval: pending.price.every,
              quantity: 1,
            },
      invoices: held.bills.filter(({ subscription_id }) => subscription_id === plan.id).slice(0, 12),
      coupon: null,
      cancel_requested_at: plan.cancel_requested_at,
      cancel_method: plan.cancel_method,
      cancel_channel: plan.cancel_channel,
      cycles_paid: held.period + 1,
      cycles_total: null,
      gives_at: null,
      paused_at: null,
      pause_ends_at: resumes_at,
      trial_end: plan.state === 'trialing' ? plan.period_end : null,
    } satisfies Answer<'subscriptionsGet'>;
  };
  const began = now();
  /** The pinned SDK's fake answers the file alone. A newer one has the items too, and this function goes with it. */
  const catalogueAnswer = (isWhole: boolean) => {
    const version = Number(String(sdk.manifest.based_on ?? 'v1').replace(/^v/, ''));
    const items = Object.entries((sdk.manifest.plans ?? {}) as Row).map(
      ([key, plan]: [string, Row]) =>
        ({
          id: `item_test_${key}`,
          key,
          kind: 'plan',
          names: { ...plan.name },
          archived: plan.archived ?? false,
          grants: plan.grants ?? [],
          prices: pricesOf(sdk.manifest, key).map(({ id, seller, amount_minor, currency, every, tax }) => ({
            id,
            seller,
            amount: { amount_minor, currency },
            every,
            tax,
            active: true,
            version: 1,
            created_at: began,
          })),
          rules: {},
          cycles: null,
          on_refund: 'proportional',
          pausable: plan.pausable ?? false,
          max_pause_days: plan.max_pause_days ?? null,
          trial_days: plan.trial_days ?? null,
          trial_requires_card: plan.trial_requires_card ?? true,
          when_below: null,
          max_per_month: null,
          max_amount_per_month: [],
          edit_version: `v${version}`,
        }) satisfies Answer<'catalogueGet'>['items'][number],
    );
    return {
      product,
      version,
      manifest: sdk.manifest,
      file: JSON.stringify(sdk.manifest),
      items: items.filter(({ archived }) => isWhole || !archived),
    } satisfies Answer<'catalogueGet'>;
  };
  const listed = ({ id, type, timestamp, data }: SentEvent) =>
    ({
      id,
      type,
      environment,
      product,
      payload: data,
      occurred_at: timestamp,
      created_at: timestamp,
    }) satisfies Answer<'eventsGet'>;
  function eventsAnswer(query: URLSearchParams) {
    const [type, customer, since, until] = ['type', 'customer_id', 'since', 'until'].map((name) =>
      query.get(name),
    );
    const found = events
      .filter(
        (event) =>
          (type === null || event.type === type) &&
          (customer === null || event.data.customer_id === customer) &&
          (since == null || Date.parse(event.timestamp) >= Date.parse(since)) &&
          (until == null || Date.parse(event.timestamp) < Date.parse(until)),
      )
      .reverse();
    const start = Number(query.get('cursor') ?? 0);
    const end = start + Number(query.get('limit') ?? 50);
    return {
      items: found.slice(start, end).map(listed),
      next_cursor: found.length > end ? `${end}` : null,
    } satisfies Answer<'eventsList'>;
  }

  /** A field that does not exist. The real one looks for it before it takes the key, so the key stays free. */
  function checkFields(route: string, url: URL, body: Row): void {
    const known = (table: Readonly<Record<string, Fields>>, given: object) => {
      const fields = Object.hasOwn(table, route) ? table[route] : undefined;
      const extra = fields === undefined ? null : unknownIn(given, fields);
      if (extra !== null) throw new Refusal(422, 'invalid_input', `There is no field ${extra}.`);
    };
    known(bodies, body);
    known(queries, Object.fromEntries(url.searchParams));
  }

  /** What the real one refuses while it does the work, and the SDK's fake lets through. The key keeps it. */
  function check(route: string, url: URL, body: Row): void {
    if (typeof body.return_url === 'string') {
      const allowed = (sdk.manifest.return_urls?.[environment] ?? []) as string[];
      const to = new URL(body.return_url);
      const isBelow = allowed.some((one) => {
        const base = new URL(one);
        const path = base.pathname.replace(/\/+$/, '');
        return to.origin === base.origin && (to.pathname === path || to.pathname.startsWith(`${path}/`));
      });
      if (!isBelow) {
        const text = `${body.return_url} is not at or below one of the return addresses of ${product}.`;
        throw new Refusal(422, 'return_url_not_allowed', text);
      }
    }
    for (const { key } of (route === 'POST /checkout_sessions' ? (body.items ?? []) : []) as Row[]) {
      if (sdk.manifest.plans?.[key]?.archived) {
        throw new Refusal(409, 'item_archived', `${key} is archived and is no longer sold.`);
      }
    }
    if (route === 'DELETE /customers/*') {
      const who = decodeURIComponent(url.pathname.split('/').at(-1) ?? '');
      const isTheirs = (payment: string) => {
        const customer = sdk.customers.get(sdk.payments.get(payment)?.customer_id);
        return customer !== undefined && [customer.id, `ext:${customer.external_id}`].includes(who);
      };
      const open = [...disputes].find(([payment]) => isTheirs(payment));
      if (open !== undefined) {
        throw new Refusal(
          409,
          'disputed',
          `${open[1]} is open. The bank may still ask who this customer is.`,
        );
      }
    }
  }

  /** The answer of the SDK's fake, made whole. */
  function whole(route: string, url: URL, data: Row): unknown {
    if (route === 'GET /catalogue')
      return catalogueAnswer(url.searchParams.get('include_archived') === 'true');
    if (route === 'GET /events') return eventsAnswer(url.searchParams);
    if (route === 'GET /events/*') {
      const found = events.find(({ id }) => id === data.id);
      return found === undefined ? data : listed(found);
    }
    if (route === 'GET /customers/*' || route === 'PATCH /customers/*') {
      return customerAnswer(sdk.customers.get(data.id) as Row);
    }
    if (/^(?:GET \/subscriptions\/\*|POST \/subscriptions\/\*\/(?:cancel|resume))$/.test(route)) {
      const customer = [...sdk.customers.values()].find((one) => one.subscription?.id === data.id);
      return subscriptionAnswer(customer as Row);
    }
    return data;
  }

  const refusalText = (status: number, code: string, message: string) => ({
    status,
    text: JSON.stringify({ environment, error: { code, message } }),
  });

  /** The refusals after which a key can still be used: nothing had begun. */
  const beforeTheKey = new Set(['invalid_input', 'no_such_address']);
  const stillRunning = () => refusalText(409, 'idempotency_in_progress', 'This call is still running.');

  async function answerOf(
    method: string,
    url: URL,
    headers: Headers,
    text: string,
  ): Promise<{ status: number; text: string }> {
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const route = `${method} ${path.replace(/^(\/(?:customers|subscriptions|events)\/)[^/]+/, '$1*')}`;
    const key = headers.get('idempotency-key');
    const given = headers.get('authorization') ?? '';
    // The SDK's fake is a sandbox, whatever this one stands for.
    const isOurs = given === `Bearer ${credential.api_key}`;
    const once = isOurs && method !== 'GET' ? key : null;
    if (isLive && given.startsWith('Bearer np_test_')) {
      return refusalText(401, 'wrong_environment', 'This is a sandbox key, and this address is live.');
    }
    const passed = {
      ...Object.fromEntries(headers),
      authorization: isOurs ? `Bearer ${sdk.api_key}` : given,
      // The keys are kept here. The SDK's fake would also keep a refusal that comes before the key.
      ...(once === null ? {} : { 'idempotency-key': randomUUID() }),
    };
    const body = (text === '' ? {} : JSON.parse(text)) as Row;
    const call = JSON.stringify([method, path, body]);
    const settle = (status: number, said: string) => {
      if (once !== null) settled.set(once, { call, status, text: said });
      return { status, text: said };
    };
    try {
      if (isOurs) checkFields(route, url, body);
      if (once !== null) {
        if (interrupted.has(once)) return stillRunning();
        const before = settled.get(once);
        if (before !== undefined && before.call !== call) {
          const words = 'This Idempotency-Key was used for a different call.';
          return refusalText(409, 'idempotency_key_reused', words);
        }
        // Whatever has changed since.
        if (before !== undefined) return { status: before.status, text: before.text };
        if (toBreak.times > 0) {
          toBreak = { ...toBreak, times: toBreak.times - 1 };
          if (toBreak.as === 'broken') {
            const { status, text: said } = refusalText(
              500,
              'internal_error',
              'The call failed unexpectedly.',
            );
            return settle(status, said);
          }
          interrupted.add(once);
          return stillRunning();
        }
      }
      if (isOurs) check(route, url, body);
      const [status, answer] = await sdk.handle(
        method,
        `${url.pathname}${url.search}`,
        passed,
        Buffer.from(text),
      );
      if (status !== 200) throw new Refusal(status, answer.error.code, answer.error.message);
      const said = JSON.stringify({ environment, data: whole(route, url, answer.data as Row) });
      return settle(status, said.replaceAll(`"${ADDRESS}/`, `"${pages}/`));
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      const { status, text: said } = refusalText(error.status, error.code, error.message);
      // These are said before a key is taken.
      return beforeTheKey.has(error.code) ? { status, text: said } : settle(status, said);
    }
  }

  /** The outside of a test. Any other address is refused as one that is not public, which nobody asks again. */
  const fetchHere: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host !== api.host) {
      throw Object.assign(new Error(`The fake NimerPay does not know ${url.host}`), {
        code: 'BLOCKED_ADDRESS',
      });
    }
    const headers = new Headers(init.headers);
    const method = init.method ?? 'GET';
    const text = typeof init.body === 'string' ? init.body : '';
    asked.push({
      method,
      path: `${url.pathname}${url.search}`,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      idempotency_key: headers.get('idempotency-key'),
    });
    if (isOffline) {
      // Away for an hour, and it says so. Whoever asks would else wait on the test's clock, which stands still.
      return new Response('Service Unavailable', { status: 503, headers: { 'retry-after': '3600' } });
    }
    const { status, text: said } = await act(() => answerOf(method, url, headers, text));
    return new Response(said, {
      status,
      headers: {
        'content-type': 'application/json',
        // For the same reason: a kept failure is the same at the next try.
        ...(status === 500 ? { 'retry-after': '3600' } : {}),
      },
    });
  };

  return {
    /** What `provider_apps` holds of it, as `connector.key_set` takes it. */
    credential,
    environment,
    fetch: fetchHere,
    /** Where the events go. Before it is said they are written down and nobody is told. */
    eventsTo(next: EventsTarget): void {
      target = next;
    },
    /** Every request, the first one first. */
    asked: asked as readonly AskedRequest[],
    /** Every event, the first one first. */
    events: events as readonly SentEvent[],
    /** What the receiver of the events answered to each. */
    answers: answers as readonly number[],

    /**
     * The owner pays on the page that they were sent to, or moves to the plan on it. The country decides who sells, and
     * with it the currency. `return_to` is where the browser then goes.
     */
    completeCheckout: (
      url: string,
      { email = null, country = 'US' }: { readonly email?: string | null; readonly country?: string } = {},
    ): Promise<{ payment_id: string | null; return_to: string }> =>
      act(async () => {
        const { session, customer, line } = sessionAt(url);
        const held = besideOf(customer);
        const back = new URL(session.return_url);
        back.searchParams.set('session_id', session.id);
        const return_to = back.href;
        if (isRunning(customer)) {
          const { payment_id } = await moveAt(session, customer, line, false);
          await documentOf(payment_id);
          return { payment_id, return_to };
        }
        const price = priceAt(held, line.key, line.interval, country);
        Object.assign(held, { seller: price.seller, price, pending: null });
        customer.billing_country = country;
        session.seller = price.seller;
        if (session.amount.amount_minor > 0) {
          session.amount = { amount_minor: price.amount_minor, currency: price.currency };
        }
        held.cards = [
          {
            id: newId('pm'),
            customer_id: customer.id,
            seller: price.seller,
            status: 'active',
            is_default: true,
            brand: 'visa',
            last4: '4242',
            card_country: country,
            exp_month: 12,
            exp_year: 2030,
            created_at: now(),
          },
        ];
        // The country and the card are told before the plan is.
        await tellState(customer);
        const payment = await atPrice(line.key, price, () => sdk.completeCheckout(session.url, { email }));
        if (payment !== null) {
          const { period_start, period_end } = customer.subscription as Row;
          const paid = { status: 'paid', payment_id: payment.id, paid_at: now(), attempts: 1 };
          billFor(customer, held, { ...paid, period_start, period_end });
          await sendDocument(payment);
        }
        return { payment_id: payment?.id ?? null, return_to };
      }),
    /** The card is declined on the page. It stays open for another try. */
    failPayment: (url: string, code = 'card_declined'): Promise<{ payment_id: string | null }> =>
      act(async () => {
        const { session, customer, line } = sessionAt(url);
        if (isRunning(customer)) {
          const { payment_id } = await moveAt(session, customer, line, true);
          return { payment_id };
        }
        const { id } = await sdk.failPayment(session.url, { code });
        return { payment_id: id };
      }),
    /** The same, for a page that is to move a customer to another plan: the bill of the move is void, and no state is told. */
    declineChange: (url: string): Promise<{ payment_id: string | null }> =>
      act(async () => {
        const { session, customer, line } = sessionAt(url);
        if (!isRunning(customer)) throw new Error('They have no plan that could be changed');
        const { payment_id } = await moveAt(session, customer, line, true);
        return { payment_id };
      }),
    /** The owner takes another plan on their own page, where no checkout and no request of ours is behind it. */
    changePlanAtPage: (
      organization: string,
      plan: string,
      per: Interval = 'month',
    ): Promise<{ payment_id: string | null }> =>
      act(async () => {
        const { customer, held } = planOf(organization);
        const { payment_id } = await move(customer, plan, priceAt(held, plan, per, ''), false);
        await documentOf(payment_id);
        return { payment_id };
      }),

    /** The next period is paid, also the one that was not. A smaller plan that waited holds from here on. */
    renew: (organization: string): Promise<{ payment_id: string }> =>
      act(async () => {
        const { customer, plan, held } = planOf(organization);
        if (plan.cancel_at_period_end) throw new Error('The plan ends with its period. Call endPeriod');
        const bill = await dueBill(customer, plan, held);
        bill.attempts += 1;
        const payment = await atPrice(plan.item_key, held.price as Price, () => sdk.renew(customer.id));
        payment.source = { kind: 'subscription_invoice', id: bill.id };
        const paid = { status: 'paid', payment_id: payment.id, paid_at: now(), last_attempt_at: now() };
        Object.assign(bill, paid, { next_attempt_at: null, access_ends_at: null, failure: null });
        await sendDocument(payment);
        return { payment_id: payment.id };
      }),
    /** The charge for the next period is declined, for the first time or once more. Access goes on for some weeks. */
    failRenewal: (organization: string, code = 'card_declined'): Promise<{ payment_id: string }> =>
      act(async () => {
        const { customer, plan, held } = planOf(organization);
        const bill = await dueBill(customer, plan, held);
        bill.attempts += 1;
        const payment = await atPrice(plan.item_key, held.price as Price, () =>
          sdk.failRenewal(customer.id, { code }),
        );
        const next = tries.map((days) => daysAfter(bill.period_start, days)).find((at) => at > now());
        Object.assign(bill, {
          payment_id: payment.id,
          failure: { code, kind: 'soft' },
          last_attempt_at: now(),
          next_attempt_at: next ?? null,
          access_ends_at: next === undefined ? daysAfter(now(), grace) : null,
        });
        return { payment_id: payment.id };
      }),
    /** The provider of the cards does not say what became of a charge for the next period. Nothing is told. */
    renewWithoutOutcome: (organization: string): Promise<{ payment_id: string }> =>
      act(async () => {
        const { customer, plan, held } = planOf(organization);
        const bill = await dueBill(customer, plan, held);
        const id = newId('pay');
        const { amount_minor, currency } = bill;
        const source = { kind: 'subscription_invoice', id: bill.id };
        const status = 'unknown';
        sdk.payments.set(id, { id, customer_id: customer.id, status, amount_minor, currency, source });
        Object.assign(bill, { payment_id: id, waiting_for_provider: true, last_attempt_at: now() });
        return { payment_id: id };
      }),
    /** The question of `renewWithoutOutcome` is closed. What became of it is told by `renew` or `failRenewal`, called next. */
    forgetOutcome: (organization: string): Promise<void> =>
      act(async () => {
        const { held } = planOf(organization);
        const bill = openBill(held);
        if (bill === undefined || !bill.waiting_for_provider)
          throw new Error('No charge is without an outcome');
        sdk.payments.delete(bill.payment_id ?? '');
        Object.assign(bill, { payment_id: null, waiting_for_provider: false });
      }),

    /** The owner ends the plan on their own page: with its period, or at once when it is not paid. */
    cancelAtPage: (organization: string): Promise<void> =>
      act(async () => {
        const { plan } = planOf(organization);
        await ask('POST', `/subscriptions/${plan.id}/cancel`, { when: 'period_end' });
        plan.cancel_method = 'page';
      }),
    resumeAtPage: (organization: string): Promise<void> =>
      act(async () => {
        const { plan } = planOf(organization);
        await ask('POST', `/subscriptions/${plan.id}/resume`);
      }),
    pauseAtPage: (organization: string, days?: number): Promise<void> =>
      act(async () => {
        const { customer } = planOf(organization);
        await sdk.pauseSubscription(customer.id, days === undefined ? {} : { days });
      }),
    /** NimerPay sees that the period of a cancelled plan is over, some minutes after it is. Until then the plan is `active`. */
    endPeriod: (organization: string): Promise<void> =>
      act(async () => {
        const { customer, plan } = planOf(organization);
        if (!plan.cancel_at_period_end) throw new Error('The plan goes on. Call renew');
        await sdk.cancelSubscription(customer.id, { reason: 'requested' });
      }),
    /** Every try to charge was in vain. */
    endUnpaid: (organization: string): Promise<void> =>
      act(async () => {
        const { customer, plan, held } = planOf(organization);
        if (plan.state !== 'past_due') throw new Error(`The plan is ${plan.state}, and nothing is unpaid`);
        const bill = openBill(held);
        if (bill !== undefined) Object.assign(bill, { status: 'uncollectible', next_attempt_at: null });
        await sdk.cancelSubscription(customer.id, { reason: 'payment_failed' });
      }),

    /**
     * Money goes back. An ordinary refund ends no plan, and the next period is charged. `withdrawal`: the buyer backs out
     * of the purchase on their page, and the plan is over with it.
     */
    refund: (
      payment: string,
      { amount, withdrawal = false }: { readonly amount?: number; readonly withdrawal?: boolean } = {},
    ): Promise<{ refund_id: string }> =>
      act(async () => {
        const customer = sdk.customers.get(sdk.payments.get(payment)?.customer_id) ?? null;
        const plan = customer?.subscription as Row | null | undefined;
        const ends =
          withdrawal &&
          plan != null &&
          LIVE.includes(plan.state) &&
          besideOf(customer as Row).bills.some(
            (bill) => bill.payment_id === payment && bill.subscription_id === plan.id,
          );
        if (ends && !plan.cancel_at_period_end) {
          await ask('POST', `/subscriptions/${plan.id}/cancel`, { when: 'period_end' });
        }
        const refund_id = await sdk.refund(payment, { amount_minor: amount ?? null, withdrawal });
        if (ends) await sdk.cancelSubscription((customer as Row).id, { reason: 'withdrawal' });
        return { refund_id };
      }),
    /** The bank sends a refund back, days after it had succeeded. */
    failRefund: (refund: string): Promise<void> => act(() => sdk.failRefund(refund)),
    /** The customer contests a payment at their bank. While it is open the customer cannot be deleted. Lost: the plan is over. */
    dispute: (payment: string, state: 'open' | 'won' | 'lost'): Promise<void> =>
      act(async () => {
        const known = disputes.get(payment);
        if (state === 'open') {
          disputes.set(payment, await sdk.dispute(payment));
          return;
        }
        isHushed = (type) => known !== undefined && type === 'dispute.opened';
        try {
          await sdk.dispute(payment, { outcome: state });
        } finally {
          isHushed = () => false;
        }
        disputes.delete(payment);
      }),
    /** An operator deletes the customer in the console. */
    deleteCustomer: (organization: string): Promise<void> =>
      act(async () => {
        const { id } = customerOf(organization);
        await ask('DELETE', `/customers/${id}`);
      }),

    /** The catalogue is changed: another version of it, and `catalogue.updated`. Who has a plan keeps their price. */
    changeCatalogue: (manifest: FakeNimerPayOptions['manifest']): Promise<void> =>
      act(() => sdk.changeCatalogue(dataOf(manifest))),
    /** Any event at all, signed. */
    send: (type: string, data: Readonly<Record<string, unknown>>): Promise<SentEvent> =>
      act(async () => {
        const { id } = await sdk.send(type, { ...data });
        return events.find((event) => event.id === id) as SentEvent;
      }),
    /** The same event again, under the same id, as after a lost answer. */
    async resend(event: string): Promise<void> {
      const found = events.find(({ id }) => id === event);
      if (found === undefined) throw new Error(`There is no event ${event}`);
      await post(found);
    },
    /**
     * The next writes break off there, and nothing of them is done. NimerPay clears no such key: it answers
     * `idempotency_in_progress` to it for ever, or `internal_error` when it is `broken`.
     */
    breakOff(times = 1, as: 'running' | 'broken' = 'running'): void {
      toBreak = { times, as };
    },
    /** While `work` runs NimerPay is away: 503, to be asked again in an hour. */
    async offline<Result>(work: () => Result | Promise<Result>): Promise<Result> {
      isOffline = true;
      try {
        return await work();
      } finally {
        isOffline = false;
      }
    },
    /** The background work of a test run, of those that `testRuns.start` began. */
    finishTestRun: (run: string, status = 'passed'): Promise<void> =>
      act(async () => sdk.finishTestRun(run, { status })),
  };
}
export type FakeNimerPay = ReturnType<typeof createFakeNimerPay>;
