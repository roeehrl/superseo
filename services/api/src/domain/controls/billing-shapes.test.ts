/** What is held of the paid plan, and the plan that follows from it by the clock (D47). */
import { describe, expect, it } from 'vitest';
import {
  type BillingState,
  billingCatalogueSchema,
  billingChangeSchema,
  billingStateSchema,
  customerIn,
  heldPlan,
  isPaid,
  planGrantsOf,
} from './billing-shapes.ts';

const now = new Date('2027-01-12T09:00:00.000Z');
const before = '2027-01-12T08:59:59.999Z';
const after = '2027-01-12T09:00:00.001Z';

const given = (plan: unknown, more: Record<string, unknown> = {}) => ({
  id: 'gr_1',
  kind: 'plan',
  amount: null,
  revoked_amount: 0,
  details: { plan },
  expires_at: null as string | null,
  issued_at: '2027-01-01T10:00:00.123456+00:00',
  source: { kind: 'subscription', id: 'sub_1' } as Record<string, string>,
  item_key: 'solo',
  trial: false,
  ...more,
});
const subscription = (access_until: string | null, id = 'sub_1') => ({ id, access_until });
const byHand = { source: { kind: 'manual', id: 'user_1' } };

describe('planGrantsOf', () => {
  it('takes what gives a plan, with where it came from, and holds moments in UTC', () => {
    expect(
      planGrantsOf([
        given('solo'),
        given('solo', { id: 'gr_2', kind: 'credits', amount: 5000 }),
        given(undefined, { id: 'gr_3' }),
        given(7, { id: 'gr_4' }),
        given('', { id: 'gr_5' }),
        given('studio', { id: 'gr_6', expires_at: '2027-02-01T02:00:00+02:00', source: {}, trial: true }),
      ]),
    ).toEqual([
      {
        id: 'gr_1',
        plan: 'solo',
        expires_at: null,
        issued_at: '2027-01-01T10:00:00.123Z',
        source_kind: 'subscription',
        source_id: 'sub_1',
        trial: false,
      },
      {
        id: 'gr_6',
        plan: 'studio',
        expires_at: '2027-02-01T00:00:00.000Z',
        issued_at: '2027-01-01T10:00:00.123Z',
        source_kind: null,
        source_id: null,
        trial: true,
      },
    ]);
  });
});

describe('heldPlan', () => {
  const held = (sub: ReturnType<typeof subscription> | null, grants: ReturnType<typeof given>[]) =>
    heldPlan({ subscription: sub, grants: planGrantsOf(grants) }, now);

  it.each([
    ['nothing was given', null, [], null],
    ['the subscription gives it and has access', subscription(after), [given('solo')], 'solo'],
    ['the subscription names no end of the access', subscription(null), [given('solo')], 'solo'],
    ['the access ended, and the grant was not taken back yet', subscription(before), [given('solo')], null],
    ['the access ends at this moment', subscription(now.toISOString()), [given('solo')], null],
    ['it was given by hand and has no end', null, [given('solo', byHand)], 'solo'],
    ['it was given by hand and is over', null, [given('solo', { ...byHand, expires_at: before })], null],
    ['it was given by hand and goes on', null, [given('solo', { ...byHand, expires_at: after })], 'solo'],
    [
      'it was given by hand, beside a subscription that is over',
      subscription(before),
      [given('solo'), given('studio', byHand)],
      'studio',
    ],
    [
      'the subscription is not the newest of two',
      subscription(after),
      [given('studio', byHand), given('solo')],
      'solo',
    ],
    [
      'none of two is of the subscription that is shown: the newest holds',
      subscription(after, 'sub_9'),
      [given('studio', byHand), given('solo', byHand)],
      'studio',
    ],
    [
      'the grant is of another subscription than the one that is over',
      subscription(before, 'sub_9'),
      [given('solo')],
      'solo',
    ],
    ['a trial has ended by its own day', subscription(after), [given('solo', { expires_at: before })], null],
  ])('where %s', (_words, sub, grants, plan) => {
    expect(held(sub, grants)).toBe(plan);
  });

  it('answers another plan later for the same copy', () => {
    const copy = { subscription: subscription(after), grants: planGrantsOf([given('solo')]) };
    expect(heldPlan(copy, now)).toBe('solo');
    expect(heldPlan(copy, new Date(after))).toBeNull();
  });
});

const state = (more: Partial<BillingState> = {}): BillingState => ({
  environment: 'live',
  customer_id: 'cus_1',
  version: 3,
  deleted: false,
  gives: 'solo',
  applied: 'solo',
  access_until: after,
  subscription: null,
  grants: [],
  kept_at: now.toISOString(),
  more: null,
  ...more,
});

describe('billingStateSchema', () => {
  it('holds the moments of the provider in one way, so that two copies can be compared', () => {
    const sent = {
      ...state(),
      access_until: '2027-02-02T02:00:00.000999+02:00',
      subscription: {
        id: 'sub_1',
        item_key: 'solo',
        per: 'month',
        state: 'past_due',
        period_start: '2027-01-01T00:00:00+00:00',
        period_end: '2027-02-01T00:00:00Z',
        renews_at: null,
        access_until: '2027-02-02T00:00:00+00:00',
        cancel_at_period_end: false,
        resumes_at: null,
        ended_at: null,
        ended_reason: null,
      },
      more: {
        of_version: 3,
        seller: 'us-llc',
        has_card: true,
        price: { amount_cents: 1900, currency: 'USD', tax: 'added' },
        pending_change: { plan: 'studio', per: 'month' },
        price_change: {
          amount_cents: 2500,
          currency: 'USD',
          effective_at: '2027-03-01T00:00:00+00:00',
          needs_consent: true,
          answer: null,
        },
        unpaid: {
          amount_cents: 1900,
          currency: 'USD',
          next_try_at: '2027-01-15T00:00:00+00:00',
          access_ends_at: null,
          is_being_tried: false,
        },
        read_at: now.toISOString(),
      },
    };
    const kept = billingStateSchema.parse(sent);
    expect(kept).toMatchObject({
      access_until: '2027-02-02T00:00:00.000Z',
      subscription: { period_end: '2027-02-01T00:00:00.000Z', access_until: '2027-02-02T00:00:00.000Z' },
      more: { unpaid: { next_try_at: '2027-01-15T00:00:00.000Z' } },
    });
    expect(billingStateSchema.parse(kept)).toEqual(kept);
  });
});

describe('isPaid', () => {
  it('goes by the plan that was given because of the provider', () => {
    expect(isPaid(null)).toBe(false);
    expect(isPaid(state({ applied: null }))).toBe(false);
    expect(isPaid(state({ gives: null }))).toBe(true);
  });
});

describe('billingChangeSchema', () => {
  const change = {
    approval_id: '018f3c1e-0000-7000-8000-000000000001',
    does: 'pay',
    to: { key: 'solo', name: 'Solo', per: 'month' },
    by_agent: false,
    state: 'to_pay',
    at: now.toISOString(),
    key_number: 1,
    note: null,
  };
  it('has a plan for everything but an end, and lets a purchase, and nothing else, wait for a payment', () => {
    const fits = (more: object) => billingChangeSchema.safeParse({ ...change, ...more }).success;
    expect(fits({})).toBe(true);
    expect(fits({ does: 'resume', state: 'waiting' })).toBe(true);
    expect(fits({ does: 'end', to: null, state: 'waiting' })).toBe(true);
    expect(fits({ does: 'end', state: 'waiting' })).toBe(false);
    expect(fits({ to: null })).toBe(false);
    expect(fits({ does: 'resume' })).toBe(false);
    expect(fits({ does: 'end', to: null })).toBe(false);
    expect(fits({ state: 'waiting' })).toBe(false);
    expect(fits({ state: 'refused' })).toBe(true);
    expect(fits({ does: 'resume', state: 'refused' })).toBe(true);
    expect(fits({ does: 'end', to: null, state: 'refused' })).toBe(true);
    expect(fits({ key_number: 0 })).toBe(false);
  });
});

describe('customerIn', () => {
  const sells = (environment: 'sandbox' | 'live') => ({ environment });
  it('is the copy, where it is of the system in use', () => {
    expect(customerIn(sells('live'), state())).toEqual(state());
    expect(customerIn(sells('sandbox'), state({ environment: 'sandbox' }))?.customer_id).toBe('cus_1');
  });
  it('is nobody once the platform sells for real and the copy is of test money', () => {
    expect(customerIn(sells('live'), state({ environment: 'sandbox' }))).toBeNull();
    expect(customerIn(sells('live'), state({ environment: 'sandbox', deleted: true }))).toBeNull();
  });
  it('is nobody for a customer who was deleted, without a copy, and while nothing is sold', () => {
    expect(customerIn(sells('live'), state({ deleted: true }))).toBeNull();
    expect(customerIn(sells('live'), null)).toBeNull();
    expect(customerIn(null, state())).toBeNull();
  });
});

describe('billingCatalogueSchema', () => {
  const monthly = {
    id: 'pr_1',
    seller: 'us-llc',
    amount_cents: 1900,
    currency: 'USD',
    per: 'month',
    tax: 'added',
  };
  const catalogue = {
    environment: 'sandbox',
    product: 'superseo',
    version: 4,
    read_at: '2027-01-12T09:00:00+00:00',
    cancel_url: 'https://sandbox.example.com/pay/cancel/superseo',
    plans: [
      {
        key: 'solo',
        names: { en: 'Solo', he: 'סולו' },
        archived: false,
        gives: 'solo',
        prices: [monthly],
      },
    ],
  };
  it('keeps every plan that the provider can sell, with a price of 0 or a key that no plan here has', () => {
    const [solo] = catalogue.plans;
    const free = { ...solo, key: 'team-2', prices: [{ ...monthly, id: 'pr_2', amount_cents: 0 }] };
    const kept = billingCatalogueSchema.parse({ ...catalogue, plans: [solo, free] });
    expect(kept.plans).toEqual([solo, free]);
  });
  it('says of which system and which product the platform’s key is', () => {
    expect(billingCatalogueSchema.parse(catalogue)).toEqual({
      ...catalogue,
      read_at: '2027-01-12T09:00:00.000Z',
    });
    expect(billingCatalogueSchema.safeParse({ ...catalogue, product: undefined }).success).toBe(false);
    expect(billingCatalogueSchema.safeParse({ ...catalogue, cancel_url: 'http://example.com' }).success).toBe(
      false,
    );
  });
});
