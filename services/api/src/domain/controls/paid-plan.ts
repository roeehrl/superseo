/**
 * Changing the paid plan, and ending it: what the owner approves, and what the yes then does. D33 and chapter
 * 18b section 3.4. No standing approval covers either.
 *
 * NimerPay sells the plans on its own page: a purchase or change to another plan waits as `to_pay` until the owner
 * opens the payment page via `billing.portal_open` and pays there, and the signed event updates `billing_state`.
 * Ending a paid plan or taking that end back waits as `waiting` and is carried out by `billing.apply`.
 */
import { internalPlan } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import type {
  namedPlanSchema,
  planChangeSchema,
  planEndSchema,
} from '@superseo/api-contract/ops/main/billing';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { canonicalJson } from '../../pipeline/canonical.ts';
import {
  type BillingCatalogue,
  type BillingChange,
  type BillingState,
  type BillingSystem,
  billingChangeSchema,
  billingStateSchema,
  customerIn,
} from './billing-shapes.ts';
import { readOrganization } from './customer-plan.ts';
import { readLimits } from './limits.ts';
import {
  dayInZone,
  type PlanPeriod,
  priceOf,
  pricesFor,
  readCatalogue,
  sellerZone,
  taxIncludedFrom,
} from './payments.ts';
import { isOffered, lockPlan, type PlanFacts, planNameOf, priced, readOwnPlan, readPlans } from './plans.ts';

type NamedPlan = z.output<typeof namedPlanSchema>;
type PlanChange = z.output<typeof planChangeSchema>;
type PlanEnd = z.output<typeof planEndSchema>;

/** An approved purchase waits for payment for 72 hours (chapter 21 section 8). */
export const billingToPayMs = 72 * 3_600_000;
/** NimerPay keeps the answer to a write key for ever, so a broken key gets at most four keys. */
export const maxBillingKeyNumber = 4;

const runningStates: ReadonlySet<string> = new Set(['trialing', 'active', 'past_due', 'paused']);
export const isRunningSubscription = (state: string | null | undefined): boolean =>
  state != null && runningStates.has(state);

const readChange = (value: unknown): BillingChange | null => billingChangeSchema.nullable().parse(value);

/** A `to_pay` older than 72 hours counts as gone when read. */
export function activeChangeOf(change: BillingChange | null, now: Date): BillingChange | null {
  if (change === null) return null;
  if (change.does === 'pay' && change.state === 'to_pay') {
    if (Date.parse(change.at) + billingToPayMs <= now.getTime()) return null;
  }
  return change;
}

const untilOf = (change: BillingChange): string | null =>
  change.state === 'to_pay' ? new Date(Date.parse(change.at) + billingToPayMs).toISOString() : null;

export interface BillingSnapshot {
  readonly id: string;
  readonly name: string;
  readonly time_zone: string;
  readonly billing_ref: string | null;
  readonly ends_on: string | null;
  readonly state: BillingState | null;
  readonly live: BillingState | null;
  readonly change: BillingChange | null;
  readonly catalogue: BillingCatalogue | null;
}

/** Reads the held billing copy, active change, and catalogue in the current transaction. */
export async function readBillingSnapshot(ctx: ReadContext): Promise<BillingSnapshot> {
  const row = await ctx.trx
    .selectFrom('organizations')
    .select([
      'id',
      'name',
      'time_zone',
      'billing_ref',
      'billing_state',
      'billing_change',
      sql<string | null>`plan_ends_on::text`.as('ends_on'),
    ])
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const catalogue = await readCatalogue(ctx.trx);
  const state = billingStateSchema.nullable().parse(row.billing_state);
  const live = customerIn(catalogue, state);
  const change = activeChangeOf(readChange(row.billing_change), ctx.now);
  return {
    id: row.id,
    name: row.name,
    time_zone: row.time_zone,
    billing_ref: row.billing_ref,
    ends_on: row.ends_on,
    state,
    live,
    change,
    catalogue,
  };
}

/** A named plan with its catalogue prices (narrowed by seller when known). */
export function namedPlanFor(
  catalogue: BillingCatalogue | null,
  plans: readonly Pick<PlanFacts, 'key' | 'name'>[],
  key: string,
  per: PlanPeriod | null,
  seller: string | null,
): NamedPlan {
  return {
    key,
    name: planNameOf(plans, catalogue, key),
    per,
    prices: per === null ? [] : pricesFor(catalogue, key, { per, seller }),
  };
}

/** For the owner: the active plan change formatted for `billing.get`. */
export function changeShownOf(snapshot: BillingSnapshot, plans: readonly Pick<PlanFacts, 'key' | 'name'>[]) {
  const { change, catalogue, live } = snapshot;
  if (change === null) return null;
  const seller = live?.more?.seller ?? null;
  return {
    changes: change.does === 'end' ? ('end' as const) : ('plan' as const),
    to: change.to === null ? null : namedPlanFor(catalogue, plans, change.to.key, change.to.per, seller),
    state: change.state,
    at: change.at,
    until: untilOf(change),
    note: change.note,
  };
}

/** The `payment` block of `billing.get`, built solely from the held copy. */
export function paymentShownOf(snapshot: BillingSnapshot, plans: readonly Pick<PlanFacts, 'key' | 'name'>[]) {
  const { live, catalogue, time_zone } = snapshot;
  const sub = live?.subscription ?? null;
  const more = live?.more ?? null;
  const zone = sellerZone(more?.seller ?? null, time_zone);
  const priceTax = more?.price?.tax ?? null;
  const priceTaxIncluded = taxIncludedFrom(priceTax);

  let next_invoice: {
    on: string;
    amount_cents: number;
    currency: string;
    tax_included: boolean | null;
  } | null = null;
  if (sub !== null && sub.renews_at !== null && !sub.cancel_at_period_end) {
    if (
      more?.price_change != null &&
      Date.parse(more.price_change.effective_at) <= Date.parse(sub.renews_at)
    ) {
      next_invoice = {
        on: dayInZone(sub.renews_at, zone),
        amount_cents: more.price_change.amount_cents,
        currency: more.price_change.currency,
        tax_included: true,
      };
    } else if (more?.price != null) {
      next_invoice = {
        on: dayInZone(sub.renews_at, zone),
        amount_cents: more.price.amount_cents,
        currency: more.price.currency,
        tax_included: priceTaxIncluded,
      };
    }
  }

  const unpaid =
    sub?.state === 'past_due' && more?.unpaid != null
      ? {
          amount_cents: more.unpaid.amount_cents,
          currency: more.unpaid.currency,
          tax_included: priceTaxIncluded,
          next_try_on: more.unpaid.next_try_at === null ? null : dayInZone(more.unpaid.next_try_at, zone),
          is_being_tried: more.unpaid.is_being_tried,
        }
      : null;

  const pending_change =
    sub !== null && more?.pending_change != null && more.pending_change.per !== null
      ? {
          key: more.pending_change.plan,
          name: planNameOf(plans, catalogue, more.pending_change.plan),
          per: more.pending_change.per,
          on: dayInZone(sub.period_end, zone),
        }
      : null;

  const price_change =
    more?.price_change != null
      ? {
          amount_cents: more.price_change.amount_cents,
          currency: more.price_change.currency,
          tax_included: true,
          on: dayInZone(more.price_change.effective_at, zone),
          needs_consent: more.price_change.needs_consent,
          answer: more.price_change.answer,
        }
      : null;

  const accessUntil = live?.access_until ?? sub?.access_until ?? null;

  return {
    state: sub === null ? ('none' as const) : sub.state,
    is_test: live !== null && live.environment === 'sandbox',
    next_invoice,
    period_ends_on: sub === null ? null : dayInZone(sub.period_end, zone),
    ends_with_period: sub === null ? null : sub.cancel_at_period_end,
    access_ends_on: accessUntil === null ? null : dayInZone(accessUntil, zone),
    needs_card: sub === null ? null : sub.state === 'past_due' || (more !== null ? !more.has_card : false),
    unpaid,
    pending_change,
    price_change,
  };
}

/** The owner gets a link to NimerPay's page; read again once the link ends under its own key. */
export async function keepPortalRead(ctx: WriteContext, expiresAt: string): Promise<void> {
  await ctx.enqueue({
    kind: 'billing.read',
    payload: { org_id: ctx.orgId },
    key: `billing.read:${ctx.orgId}:link`,
    run_at: new Date(expiresAt),
  });
}

/** Whether the owner may ask for the same plan they are on now. */
export function mayStartOwnPlan(
  snapshot: BillingSnapshot,
  ownKey: string,
  livePlan: PlanFacts | undefined,
): boolean {
  if (snapshot.change?.state === 'waiting') return false;
  if (livePlan === undefined || !isOffered(livePlan, snapshot.catalogue)) return false;
  const sub = snapshot.live?.subscription ?? null;
  if (sub === null || !isRunningSubscription(sub.state)) return true;
  if (sub.state === 'trialing' && snapshot.live?.more?.has_card === false) return true;
  return sub.cancel_at_period_end && sub.item_key === ownKey;
}

/** One change at a time: block while a cancel/resume is waiting on the provider or a purchase awaits payment. */
function checkNoneWaiting(change: BillingChange | null): void {
  if (change === null) return;
  if (change.state === 'waiting') {
    throw refuse.state(
      'changing',
      'A change of the paid plan was approved and is on its way to the payment provider.',
      'billing.get',
    );
  }
  if (change.state === 'to_pay') {
    throw refuse.state(
      'changing',
      'A change of the paid plan is already approved and waiting for payment. Open the payment page to complete it or wait until it expires.',
      'billing.portal_open',
    );
  }
}

const keepChange = (trx: Trx, orgId: string, change: BillingChange | null) =>
  trx
    .updateTable('organizations')
    .set({ billing_change: change === null ? null : json(change as unknown as JsonObject) })
    .where('id', '=', orgId)
    .execute();

async function askedByAgent(trx: Trx, orgId: string, approvalId: string): Promise<boolean> {
  const row = await trx
    .selectFrom('approvals')
    .select('asked_by_kind')
    .where('org_id', '=', orgId)
    .where('id', '=', approvalId)
    .executeTakeFirst();
  return row !== undefined && row.asked_by_kind !== 'person';
}

function currentNamedPlan(
  snapshot: BillingSnapshot,
  own: { readonly key: string; readonly name: string },
): NamedPlan {
  const { live, catalogue } = snapshot;
  const sub = live?.subscription ?? null;
  const isCurrentPaid = live !== null && live.applied === own.key && sub?.item_key === own.key;
  if (isCurrentPaid && sub !== null && sub.per !== null) {
    const prices =
      live.more?.price != null
        ? [
            priceOf({
              amount_cents: live.more.price.amount_cents,
              currency: live.more.price.currency,
              per: sub.per,
              tax: live.more.price.tax,
            }),
          ]
        : pricesFor(catalogue, own.key, { per: sub.per, seller: live.more?.seller ?? null });
    return { key: own.key, name: own.name, per: sub.per, prices };
  }
  return {
    key: own.key,
    name: own.name,
    per: null,
    prices: pricesFor(catalogue, own.key, { seller: live?.more?.seller ?? null }),
  };
}

/**
 * Resolves and validates a `billing.plan_change` request against the held copy and catalogue.
 * `approved`: the yes was already given, so the same-plan check lets it pass to `checkSame`.
 */
export async function planChangeOf(
  ctx: ReadContext,
  key: string,
  askedPer?: PlanPeriod,
  approved = false,
): Promise<PlanChange> {
  const snapshot = await readBillingSnapshot(ctx);
  checkNoneWaiting(snapshot.change);
  const { live, catalogue, time_zone } = snapshot;
  const sub = live?.subscription ?? null;
  const more = live?.more ?? null;
  const zone = sellerZone(more?.seller ?? null, time_zone);
  const plans = await readPlans(ctx);
  const own = await readOwnPlan(ctx, plans);
  const before = currentNamedPlan(snapshot, own);

  if (sub?.state === 'past_due') {
    throw refuse.state(
      'unpaid',
      'The last bill is not paid. Open the payment page and save a card first.',
      'billing.portal_open',
    );
  }
  if (sub?.state === 'paused') {
    throw refuse.state(
      'paused',
      'The paid plan is paused. Open the payment page first.',
      'billing.portal_open',
    );
  }

  const plan = plans.find((one) => one.key === key);
  const isEnding = sub !== null && isRunningSubscription(sub.state) && sub.cancel_at_period_end;
  const isResuming =
    isEnding && sub.item_key === key && sub.per !== null && (askedPer === undefined || askedPer === sub.per);

  if (!isResuming && (plan === undefined || !isOffered(plan, catalogue))) {
    if (key === before.key) {
      throw refuse.state(`on ${before.name}`, 'Nobody can pay for it. Choose another plan.', 'billing.get');
    }
    const offered = plans
      .filter((one) => isOffered(one, catalogue) && one.key !== before.key)
      .map((one) => one.key);
    throw refuse.invalid(
      'plan',
      offered.length === 0
        ? 'There is no other plan to change to.'
        : `Choose one that is offered: ${offered.join(', ')}.`,
    );
  }

  const seller = more?.seller ?? null;
  let per: PlanPeriod;
  if (isResuming && sub?.per != null) {
    per = sub.per;
  } else {
    const periods = [...new Set(pricesFor(catalogue, key, { seller }).map((one) => one.per))];
    if (askedPer !== undefined) {
      if (!periods.includes(askedPer)) {
        throw refuse.invalid('per', `This plan is offered for: ${periods.join(', ')}.`);
      }
      per = askedPer;
    } else if (periods.length === 1 && periods[0] !== undefined) {
      per = periods[0];
    } else if (periods.length > 1) {
      throw refuse.invalid('per', `Choose one period: ${periods.join(', ')}.`);
    } else {
      throw refuse.invalid('plan', 'This plan has no price to buy.');
    }
  }

  const afterName = plan?.name ?? planNameOf(plans, catalogue, key);
  const afterPrices = pricesFor(catalogue, key, { per, seller });
  const after: NamedPlan = { key, name: afterName, per, prices: afterPrices };

  let does: 'pay' | 'resume';
  if (isEnding) {
    if (sub.item_key === key && sub.per === per) {
      does = 'resume';
    } else {
      throw refuse.state(
        'ending',
        `The plan ends on ${dayInZone(sub.period_end, zone)}. Ask for ${before.name} again first, and change it then.`,
        'billing.get',
      );
    }
  } else if (
    sub !== null &&
    isRunningSubscription(sub.state) &&
    !(sub.state === 'trialing' && more?.has_card === false)
  ) {
    if (sub.item_key === key && sub.per === per && !approved) {
      throw refuse.state(`on ${before.name}`, 'Choose another plan.', 'billing.get');
    }
    if (more?.pending_change != null && key === sub.item_key && !approved) {
      throw refuse.state(
        'changing',
        `The plan changes on ${dayInZone(sub.period_end, zone)}, and can be changed back then.`,
        'billing.get',
      );
    }
    does = 'pay';
  } else {
    does = 'pay';
  }

  const limits = await readLimits(ctx);
  const targetLimits = plan?.limits ?? null;
  const goes =
    does === 'resume'
      ? `${priced(after, after.prices)} goes on, and no longer ends with its period.`
      : key === before.key
        ? `${priced(after, after.prices)}, paid for on the payment provider's page.`
        : `From ${priced(before, before.prices)}, to ${priced(after, after.prices)}, paid for on the payment provider's page.`;
  return {
    changes: 'plan',
    does,
    org_id: snapshot.id,
    organization: snapshot.name,
    before,
    after,
    limits: limits.map(({ key: limit, name, unit, value, set_by }) => ({
      key: limit,
      name,
      unit,
      before: value,
      after: set_by === 'own' ? value : (targetLimits?.[limit] ?? value),
    })),
    what: `${goes} A limit below what is used now removes nothing: it refuses more.`,
  };
}

/** What was approved is what is done. When it would be something else by now, the owner is asked again. */
function checkSame(approved: object, now: object, operation: string): void {
  if (canonicalJson(approved) === canonicalJson(now)) return;
  throw refuse.state(
    'changed',
    'The plan, its price or its limits are not what the request showed. Ask again.',
    operation,
  );
}

export async function changePlan(ctx: WriteContext, payload: PlanChange, approval_id: string) {
  const { after, before, does } = payload;
  await lockPlan(ctx, after.key);
  const org = await readOrganization(ctx, true);
  checkSame(payload, await planChangeOf(ctx, after.key, after.per ?? undefined, true), 'billing.plan_change');
  const by_agent = await askedByAgent(ctx.trx, ctx.orgId, approval_id);
  const catalogue = await readCatalogue(ctx.trx);
  if (does === 'pay' && catalogue === null) {
    throw refuse.state('on a plan with no payment', 'Nothing is offered to pay for yet.');
  }
  const state = does === 'pay' ? ('to_pay' as const) : ('waiting' as const);
  const change: BillingChange = billingChangeSchema.parse({
    approval_id,
    does,
    ...(catalogue === null ? {} : { environment: catalogue.environment }),
    to: { key: after.key, name: after.name, per: after.per ?? 'month' },
    by_agent,
    state,
    at: ctx.now.toISOString(),
    key_number: 1,
    note: null,
  });
  await keepChange(ctx.trx, ctx.orgId, change);
  if (state === 'waiting') {
    await ctx.enqueue({
      kind: 'billing.apply',
      payload: { org_id: ctx.orgId, approval_id },
      key: `billing.apply:${approval_id}`,
    });
  }
  ctx.record({ kind: 'organization', id: org.id, name: org.name });
  // Only keepCustomer writes `before` and `after`, which `planSince` reads as the day the plan changed.
  ctx.audit({ details: { plan: before.key, asked: after.key, does } });
  return { ...payload, state };
}

const noPaidPlan = () => refuse.state('on a plan with no payment', 'There is no paid plan to end.');
const endsAlready = (day: string | null) =>
  refuse.state('ending', `The paid plan ends already${day === null ? '' : `, on ${day}`}.`, 'billing.get');

export async function planEndOf(ctx: ReadContext): Promise<PlanEnd> {
  const snapshot = await readBillingSnapshot(ctx);
  checkNoneWaiting(snapshot.change);
  const { live, time_zone } = snapshot;
  const sub = live?.subscription ?? null;
  if (sub === null || !isRunningSubscription(sub.state)) throw noPaidPlan();
  const zone = sellerZone(live?.more?.seller ?? null, time_zone);
  if (sub.cancel_at_period_end) throw endsAlready(dayInZone(sub.period_end, zone));
  const plans = await readPlans(ctx);
  const own = await readOwnPlan(ctx, plans);
  const before = currentNamedPlan(snapshot, own);
  const at_once = sub.state === 'past_due';
  const ends_on = at_once ? null : dayInZone(sub.period_end, zone);
  const what = at_once
    ? `The last bill is not paid, so the plan ends at once. Then the organization is on ${internalPlan.name}, with the limits of that plan.`
    : `${priced(before, before.prices)}, ends with the period that is paid for on ${ends_on}. Until then nothing changes, and no invoice comes after it. Then the organization is on ${internalPlan.name}, with the limits of that plan.`;
  return {
    changes: 'end',
    org_id: snapshot.id,
    organization: snapshot.name,
    before,
    after: null,
    ends_on,
    at_once,
    what,
  };
}

export async function endPlan(ctx: WriteContext, payload: PlanEnd, approval_id: string) {
  const { id, name } = await readOrganization(ctx, true);
  const snapshot = await readBillingSnapshot(ctx);
  checkNoneWaiting(snapshot.change);
  const sub = snapshot.live?.subscription ?? null;
  if (sub === null || !isRunningSubscription(sub.state)) throw noPaidPlan();
  if (sub.cancel_at_period_end) {
    const zone = sellerZone(snapshot.live?.more?.seller ?? null, snapshot.time_zone);
    throw endsAlready(dayInZone(sub.period_end, zone));
  }
  const plans = await readPlans(ctx);
  const own = await readOwnPlan(ctx, plans);
  const before = currentNamedPlan(snapshot, own);
  checkSame(payload.before, before, 'billing.cancel');
  const by_agent = await askedByAgent(ctx.trx, ctx.orgId, approval_id);
  const change: BillingChange = billingChangeSchema.parse({
    approval_id,
    does: 'end',
    ...(snapshot.catalogue === null ? {} : { environment: snapshot.catalogue.environment }),
    to: null,
    by_agent,
    state: 'waiting',
    at: ctx.now.toISOString(),
    key_number: 1,
    note: null,
  });
  await keepChange(ctx.trx, ctx.orgId, change);
  await ctx.enqueue({
    kind: 'billing.apply',
    payload: { org_id: ctx.orgId, approval_id },
    key: `billing.apply:${approval_id}`,
  });
  ctx.record({ kind: 'organization', id, name });
  ctx.audit({ details: { plan: before.key, ends_on: payload.ends_on } });
  return { ...payload, state: 'waiting' as const };
}

// ------------------------------------------------------------------------------------ what the jobs do here

/** The part of a job's call that these need. The job is of one organization. */
type BillingCall = Pick<PortCall<Trx>, 'trx' | 'orgId' | 'clock' | 'caller' | 'enqueue'>;

function orgOf({ orgId }: BillingCall): string {
  if (orgId === null) throw new Error('The paid plan is that of an organization');
  return orgId;
}

async function lockBilling(call: BillingCall) {
  const { rows } = await sql<{
    name: string;
    plan: string;
    billing_ref: string | null;
    billing_state: unknown;
    billing_change: unknown;
    ends_on: string | null;
  }>`
    select name, plan, billing_ref, billing_state, billing_change, plan_ends_on::text as ends_on
    from organizations where id = ${orgOf(call)} for update`.execute(call.trx);
  const [row] = rows;
  if (row === undefined) throw new Error('The organization of the job is not there');
  return {
    ...row,
    billing_state: billingStateSchema.nullable().parse(row.billing_state),
    billing_change: readChange(row.billing_change),
  };
}

const keyFor = (approvalId: string, keyNumber: number): string =>
  keyNumber === 1 ? approvalId : `${approvalId}:${keyNumber}`;

export type BillingAsk =
  | {
      readonly method: 'cancel_subscription';
      readonly args: {
        readonly system: BillingSystem;
        readonly subscription: string;
        readonly when: 'period_end';
      };
      readonly key: string;
    }
  | {
      readonly method: 'resume_subscription';
      readonly args: { readonly system: BillingSystem; readonly subscription: string };
      readonly key: string;
    };

/**
 * `billing.apply`, first: what to write at NimerPay, with `key` as the idempotency key of the write.
 * Null: it was carried out, refused, is a purchase waiting on the owner's page, or has no active subscription.
 */
export async function billingToAsk(call: BillingCall, approvalId: string): Promise<BillingAsk | null> {
  const { billing_change: change, billing_state: state } = await lockBilling(call);
  if (change?.approval_id !== approvalId || change.state !== 'waiting' || change.does === 'pay') return null;
  const catalogue = await readCatalogue(call.trx);
  const live = customerIn(catalogue, state);
  const sub = live?.subscription ?? null;
  if (catalogue === null || sub === null) return null;
  const key = keyFor(approvalId, change.key_number);
  if (change.does === 'end') {
    return {
      method: 'cancel_subscription',
      args: { system: catalogue.environment, subscription: sub.id, when: 'period_end' },
      key,
    };
  }
  return {
    method: 'resume_subscription',
    args: { system: catalogue.environment, subscription: sub.id },
    key,
  };
}

/**
 * Moves a waiting change to its next write key after NimerPay kept `idempotency_in_progress` or `internal_error`.
 * Answers null when the change is gone or already on key 4 (then the caller refuses it).
 */
export async function nextBillingKey(
  call: BillingCall,
  approvalId: string,
): Promise<{ readonly key_number: number; readonly key: string } | null> {
  const { billing_change: change } = await lockBilling(call);
  if (change?.approval_id !== approvalId || change.state !== 'waiting') return null;
  if (change.key_number >= maxBillingKeyNumber) return null;
  const key_number = change.key_number + 1;
  await keepChange(call.trx, orgOf(call), { ...change, key_number });
  return { key_number, key: keyFor(approvalId, key_number) };
}

/** `billing.apply`, when the provider refused for good or never answered: nothing changed, and the owner sees why. */
export async function refuseBilling(call: BillingCall, approvalId: string, note: string): Promise<void> {
  const { billing_change: change } = await lockBilling(call);
  if (change?.approval_id !== approvalId || change.state !== 'waiting') return;
  const at = call.clock.now().toISOString();
  await keepChange(call.trx, orgOf(call), { ...change, state: 'refused', at, note });
}

export interface BillingReadTarget {
  readonly system: BillingSystem;
  readonly customer_id: string | null;
  readonly version: number | null;
  readonly environment: BillingSystem | null;
  readonly deleted: boolean;
  readonly subscription_id: string | null;
  readonly access_until: string | null;
  readonly billing_ref: string | null;
  readonly has_change: boolean;
  readonly catalogue: BillingCatalogue;
}

/**
 * `billing.read` and `billing.period_end`, first: what is held before asking NimerPay, so a late 404 knows whether
 * the copy changed meanwhile. Null: nothing is sold yet.
 */
export async function toRead(call: BillingCall): Promise<BillingReadTarget | null> {
  const { billing_state: state, billing_change: change, billing_ref } = await lockBilling(call);
  const catalogue = await readCatalogue(call.trx);
  if (catalogue === null) return null;
  return {
    system: catalogue.environment,
    customer_id: state?.customer_id ?? null,
    version: state?.version ?? null,
    environment: state?.environment ?? null,
    deleted: state?.deleted ?? false,
    subscription_id: state?.subscription?.id ?? null,
    access_until: state?.access_until ?? null,
    billing_ref,
    has_change: change !== null,
    catalogue,
  };
}
