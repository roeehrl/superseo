/**
 * Changing the paid plan, and ending it: what the owner approves, and what the yes then does. D33 and chapter
 * 18b section 3.4. No standing approval covers either.
 *
 * The yes writes `organizations.billing_change` and queues `billing.apply`, because the payment provider is not
 * asked while a transaction of ours is open. The job asks it with the id of the approval as the key, so that it
 * does one thing for one yes however often the job is tried, and `settleBilling` then does our part. The plan
 * that is held here is thus never one that the provider does not know of.
 *
 * Nor is it asked what a request shows: `organizations.billing_paid` holds what it said last. The jobs keep it, and
 * `billing.read` reads it again when a period is over and when the owner was on the provider's own page. Where
 * nothing is held, a request names no day, and the job finds out.
 */
import { internalPlan } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import type { planChangeSchema, planEndSchema } from '@superseo/api-contract/ops/main/billing';
import { planPriceSchema } from '@superseo/api-contract/ops/main/billing';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { canonicalJson } from '../../pipeline/canonical.ts';
import { namedBy } from '../../pipeline/who.ts';
import { readOrganization } from './customer-plan.ts';
import { readLimits } from './limits.ts';
import { type PaymentWrite, paymentWrites, type Subscription, subscriptionIsOver } from './payments.ts';
import { assignPlan, isOffered, lockPlan, type PlanTerms, priced, readOwnPlan, readPlans } from './plans.ts';

type PlanChange = z.output<typeof planChangeSchema>;
type PlanEnd = z.output<typeof planEndSchema>;

const named = ({ key, name, price }: PlanTerms & { key: string }) => ({ key, name, price });

// ---------------------------------------------------------------------------------- what was approved and waits

const billingChangeSchema = z.object({
  approval_id: z.string(),
  method: z.enum(['subscription.change', 'subscription.end']),
  args: z.record(z.string(), z.unknown()),
  /** The plan it goes to, as it was approved. Null: the paid plan ends. */
  to: z
    .object({
      key: z.string(),
      name: z.string(),
      price: planPriceSchema.nullable(),
      payment_ref: z.string().nullable(),
    })
    .nullable(),
  state: z.enum(['waiting', 'refused']),
  at: z.iso.datetime(),
  /** Why the provider refused it, in our words. */
  note: z.string().nullable(),
});
type BillingChange = z.infer<typeof billingChangeSchema>;

const readChange = (value: unknown): BillingChange | null => billingChangeSchema.nullable().parse(value);

/** For the owner: what was approved and is not carried out, and the last day of a plan that was cancelled. */
export async function readPlanAhead(ctx: ReadContext) {
  const { ends_on, billing_change } = await ctx.trx
    .selectFrom('organizations')
    .select([sql<string | null>`plan_ends_on::text`.as('ends_on'), 'billing_change'])
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const change = readChange(billing_change);
  return {
    ends_on,
    change:
      change === null
        ? null
        : {
            changes: change.to === null ? ('end' as const) : ('plan' as const),
            to: change.to === null ? null : named(change.to),
            state: change.state,
            at: change.at,
            note: change.note,
          },
  };
}

const paidStateSchema = z.object({
  ends_with_period: z.boolean(),
  period_ends_on: z.string().nullable(),
  /** Nothing is paid for: the provider knows the customer alone. */
  is_over: z.boolean(),
  read_at: z.iso.datetime(),
});
type PaidState = z.infer<typeof paidStateSchema>;

/** How the paid plan stood when the provider was read last. Null: not known, or of a period that is over. */
async function readPaidState(ctx: ReadContext): Promise<PaidState | null> {
  const { billing_paid, today } = await ctx.trx
    .selectFrom('organizations')
    .select([
      'billing_paid',
      sql<string>`(${ctx.now}::timestamptz at time zone time_zone)::date::text`.as('today'),
    ])
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const held = paidStateSchema.nullable().parse(billing_paid);
  const isPast = held?.period_ends_on != null && held.period_ends_on < today;
  return isPast && !held.is_over ? null : held;
}

const keepPaidState = (trx: Trx, orgId: string, paid: Subscription | null, now: Date) => {
  const held: PaidState | null =
    paid === null
      ? null
      : {
          ends_with_period: paid.ends_with_period,
          period_ends_on: paid.period_ends_on,
          is_over: subscriptionIsOver(paid),
          read_at: now.toISOString(),
        };
  return trx
    .updateTable('organizations')
    .set({ billing_paid: held === null ? null : json(held as unknown as JsonObject) })
    .where('id', '=', orgId)
    .execute();
};

/** The owner gets a link to the provider's page, and may change there what is held here. It is read once the link ends. */
export async function readAfterPortal(ctx: WriteContext, expires_at: string): Promise<void> {
  await keepPaidState(ctx.trx, ctx.orgId, null, ctx.now);
  await ctx.enqueue({
    kind: 'billing.read',
    payload: {},
    key: `billing.read:${ctx.orgId}`,
    run_at: new Date(expires_at),
  });
}

/** One change at a time: a second one would be asked of the provider while nobody knows how the first ended. */
async function checkNoneWaits(ctx: ReadContext): Promise<void> {
  const { change } = await readPlanAhead(ctx);
  if (change?.state !== 'waiting') return;
  throw refuse.state(
    'changing',
    'A change of the paid plan was approved and is on its way to the payment provider.',
    'billing.get',
  );
}

const keepChange = (trx: Trx, orgId: string, change: BillingChange | null) =>
  trx
    .updateTable('organizations')
    .set({ billing_change: change === null ? null : json(change as unknown as JsonObject) })
    .where('id', '=', orgId)
    .execute();

async function queueChange(
  ctx: WriteContext,
  change: Pick<BillingChange, 'approval_id' | 'args' | 'to'> & { readonly method: PaymentWrite },
): Promise<void> {
  const at = ctx.now.toISOString();
  await keepChange(ctx.trx, ctx.orgId, { ...change, state: 'waiting', at, note: null });
  const { approval_id } = change;
  await ctx.enqueue({ kind: 'billing.apply', payload: { approval_id }, key: `billing.apply:${approval_id}` });
}

// ------------------------------------------------------------------------------------ what the owner approves

async function current(ctx: ReadContext) {
  const organization = await readOrganization(ctx);
  const plans = await readPlans(ctx);
  return { organization, plans, before: named(await readOwnPlan(ctx, plans)) };
}

/**
 * Whether the owner may ask for the plan the organization is on: nobody pays for it yet, because the platform
 * assigned it, or it was cancelled and ends with its period.
 */
export const mayStartAgain = (customer: string | null, endsOn: string | null, paid: Subscription | null) =>
  customer === null ||
  endsOn !== null ||
  (paid !== null && (paid.ends_with_period || subscriptionIsOver(paid)));

/** `approved`: the yes was given, so the provider is not asked again whether the same plan may start. */
export async function planChangeOf(ctx: ReadContext, key: string, approved = false): Promise<PlanChange> {
  await checkNoneWaits(ctx);
  const { organization, plans, before } = await current(ctx);
  const plan = plans.find((one) => one.key === key);
  if (plan === undefined || !isOffered(plan)) {
    if (key === before.key) {
      throw refuse.state(`on ${before.name}`, 'Nobody can pay for it. Choose another plan.', 'billing.get');
    }
    const offered = plans.filter((one) => isOffered(one) && one.key !== before.key).map((one) => one.key);
    throw refuse.invalid(
      'plan',
      offered.length === 0
        ? 'There is no other plan to change to.'
        : `Choose one that is offered: ${offered.join(', ')}.`,
    );
  }
  const customer = organization.billing_ref;
  if (key === before.key && !approved) {
    const { ends_on } = await readPlanAhead(ctx);
    const paid = await readPaidState(ctx);
    // Asked once more, the same price changes nothing at the provider. So only what is known to go on is refused.
    const goesOn = paid !== null && !paid.ends_with_period && !paid.is_over;
    if (customer !== null && ends_on === null && goesOn) {
      throw refuse.state(`on ${before.name}`, 'Choose another plan.', 'billing.get');
    }
  }
  const limits = await readLimits(ctx);
  const goes =
    key === before.key
      ? `${priced(plan)}, is paid for ${customer === null ? 'from the day it is approved' : 'on, and no longer ends with its period'}.`
      : `From ${priced(before)}, to ${priced(plan)}, from the day it is approved.`;
  return {
    changes: 'plan',
    org_id: organization.id,
    organization: organization.name,
    before,
    after: named(plan),
    limits: limits.map(({ key: limit, name, unit, value, set_by }) => ({
      key: limit,
      name,
      unit,
      before: value,
      after: set_by === 'own' ? value : plan.limits[limit],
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
  const { after, before } = payload;
  await lockPlan(ctx, after.key);
  const { billing_ref, id, name } = await readOrganization(ctx, true);
  checkSame(payload, await planChangeOf(ctx, after.key, true), 'billing.plan_change');
  const payment_ref = (await readPlans(ctx)).find(({ key }) => key === after.key)?.payment_ref ?? null;
  await queueChange(ctx, {
    approval_id,
    method: 'subscription.change',
    args: { customer: billing_ref, organization: { id, name }, price: payment_ref },
    to: { ...after, payment_ref },
  });
  ctx.record({ kind: 'organization', id, name });
  ctx.audit({ details: { before: before.key, after: after.key } });
  return { ...payload, state: 'waiting' as const };
}

const onDay = (day: string | null): string => (day === null ? '' : `, on ${day}`);
const noPaidPlan = () => refuse.state('on a plan with no payment', 'There is no paid plan to end.');
const endsAlready = (day: string | null) =>
  refuse.state('ending', `The paid plan ends already${onDay(day)}.`, 'billing.get');

export async function planEndOf(ctx: ReadContext): Promise<PlanEnd> {
  await checkNoneWaits(ctx);
  const { organization, before } = await current(ctx);
  if (organization.billing_ref === null) throw noPaidPlan();
  const ahead = await readPlanAhead(ctx);
  if (ahead.ends_on !== null) throw endsAlready(ahead.ends_on);
  const paid = await readPaidState(ctx);
  if (paid?.is_over) throw noPaidPlan();
  if (paid?.ends_with_period) throw endsAlready(paid.period_ends_on);
  const ends_on = paid?.period_ends_on ?? null;
  return {
    changes: 'end',
    org_id: organization.id,
    organization: organization.name,
    before,
    after: null,
    ends_on,
    what: `${priced(before)}, ends with the period that is paid for${onDay(ends_on)}. Until then nothing changes, and no invoice comes after it. Then the organization is on ${internalPlan.name}, with the limits of that plan.`,
  };
}

export async function endPlan(ctx: WriteContext, payload: PlanEnd, approval_id: string) {
  const { billing_ref: customer, id, name } = await readOrganization(ctx, true);
  await checkNoneWaits(ctx);
  const { before } = await current(ctx);
  checkSame(payload.before, before, 'billing.cancel');
  if (customer === null) throw noPaidPlan();
  const { ends_on } = await readPlanAhead(ctx);
  if (ends_on !== null) throw endsAlready(ends_on);
  await queueChange(ctx, { approval_id, method: 'subscription.end', args: { customer }, to: null });
  ctx.record({ kind: 'organization', id, name });
  ctx.audit({ details: { plan: before.key, ends_on: payload.ends_on } });
  return { ...payload, state: 'waiting' as const };
}

// ------------------------------------------------------------------------------------ what the two jobs do here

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
    billing_change: unknown;
    ends_on: string | null;
    today: string;
  }>`
    select name, plan, billing_ref, billing_change, plan_ends_on::text as ends_on,
      (${call.clock.now()}::timestamptz at time zone time_zone)::date::text as today
    from organizations where id = ${orgOf(call)} for update`.execute(call.trx);
  const [row] = rows;
  if (row === undefined) throw new Error('The organization of the job is not there');
  return { ...row, billing_change: readChange(row.billing_change) };
}

/**
 * `billing.apply`, first: what to write at the payment provider, with `approval_id` as the key of the write. Null:
 * it was carried out, or refused, and there is nothing to do.
 */
export async function billingToAsk(
  call: BillingCall,
  approvalId: string,
): Promise<{ method: PaymentWrite; args: Readonly<Record<string, unknown>> } | null> {
  const { billing_change: change } = await lockBilling(call);
  if (change?.approval_id !== approvalId || change.state !== 'waiting') return null;
  return { method: change.method, args: change.args };
}

/** `billing.apply`, last: the provider did it, and this is its answer. A second time changes nothing. */
export async function settleBilling(call: BillingCall, approvalId: string, answer: unknown): Promise<void> {
  const orgId = orgOf(call);
  const { billing_change: change, today } = await lockBilling(call);
  if (change?.approval_id !== approvalId || change.state !== 'waiting') return;
  if (change.to === null) {
    const paid = paymentWrites['subscription.end'].parse(answer);
    const { period_ends_on } = paid;
    await keepPaidState(call.trx, orgId, paid, call.clock.now());
    // Without a day nothing more is paid for, so today is the last one.
    const endsOn = period_ends_on ?? today;
    await call.trx
      .updateTable('organizations')
      .set({ plan_ends_on: sql`${endsOn}::date` })
      .where('id', '=', orgId)
      .execute();
    await call.enqueue({
      kind: 'billing.period_end',
      key: `billing.period_end:${orgId}`,
      run_at: await dayAfter(call, endsOn),
    });
  } else {
    const { key, ...terms } = change.to;
    const { customer, ...paid } = paymentWrites['subscription.change'].parse(answer);
    await assignPlan(call, key);
    // The price that is charged is the approved one, also when the plan was saved again a moment ago.
    await call.trx
      .updateTable('organizations')
      .set({ billing_ref: customer, plan_terms: json(terms as unknown as JsonObject) })
      .where('id', '=', orgId)
      .execute();
    await keepGoingOn(call, paid);
  }
  await keepChange(call.trx, orgId, null);
}

/** Keeps what the provider said of a plan that goes on, and has it read again once that period is over. */
async function keepGoingOn(call: BillingCall, paid: Subscription): Promise<void> {
  const orgId = orgOf(call);
  await keepPaidState(call.trx, orgId, paid, call.clock.now());
  if (paid.period_ends_on === null || paid.ends_with_period) return;
  await call.enqueue({
    kind: 'billing.read',
    key: `billing.read:${orgId}`,
    run_at: await dayAfter(call, paid.period_ends_on),
  });
}

/** `billing.read`, first: the customer to ask `subscription.get` of. Null: nobody pays, or a change is on its way. */
export async function billingToRead(call: BillingCall): Promise<{ customer: string } | null> {
  const { billing_ref, billing_change } = await lockBilling(call);
  return billing_ref === null || billing_change?.state === 'waiting' ? null : { customer: billing_ref };
}

/**
 * `billing.read`, last: what the provider says now is kept. An end that the owner chose on the provider's page is an
 * end here too: the plan goes on until its last day, and `billing.period_end` looks at it then.
 */
export async function keepBillingRead(
  call: BillingCall,
  customer: string,
  paid: Subscription,
): Promise<void> {
  const orgId = orgOf(call);
  const { billing_ref, billing_change, plan, ends_on, today } = await lockBilling(call);
  // Changed while the provider was asked: that change keeps its own answer.
  if (billing_ref !== customer || billing_change?.state === 'waiting') return;
  const isOver = subscriptionIsOver(paid);
  if (!isOver && !paid.ends_with_period) return keepGoingOn(call, paid);
  await keepPaidState(call.trx, orgId, paid, call.clock.now());
  if (ends_on !== null || plan === internalPlan.key) return;
  const endsOn = paid.period_ends_on ?? today;
  await call.trx
    .updateTable('organizations')
    .set({ plan_ends_on: sql`${endsOn}::date` })
    .where('id', '=', orgId)
    .execute();
  await call.enqueue({
    kind: 'billing.period_end',
    key: `billing.period_end:${orgId}`,
    run_at: await dayAfter(call, endsOn),
  });
}

/** `billing.apply`, when the provider refused for good or never answered: nothing changed, and the owner sees why. */
export async function refuseBilling(call: BillingCall, approvalId: string, note: string): Promise<void> {
  const { billing_change: change } = await lockBilling(call);
  if (change?.approval_id !== approvalId || change.state !== 'waiting') return;
  const at = call.clock.now().toISOString();
  await keepChange(call.trx, orgOf(call), { ...change, state: 'refused', at, note });
}

/** The first moment after a day, where the organization is. */
async function dayAfter(call: BillingCall, day: string): Promise<Date> {
  const { rows } = await sql<{ at: Date }>`
    select (${day}::date + 1)::timestamp at time zone time_zone as at from organizations
    where id = ${orgOf(call)}`.execute(call.trx);
  if (rows[0] === undefined) throw new Error('The organization of the job is not there');
  return rows[0].at;
}

/**
 * `billing.period_end`, first. `none`: the plan goes on, because the owner took the end back or the platform
 * assigned a plan since. `running`: the last day is not over. `over`: ask `subscription.get` of the customer.
 */
export async function readPeriodEnd(
  call: BillingCall,
): Promise<{ state: 'none' } | { state: 'running'; until: Date } | { state: 'over'; customer: string }> {
  const { ends_on, today, billing_ref } = await lockBilling(call);
  if (ends_on === null || billing_ref === null) return { state: 'none' };
  if (today <= ends_on) return { state: 'running', until: await dayAfter(call, ends_on) };
  return { state: 'over', customer: billing_ref };
}

/**
 * `billing.period_end`, last: with what the provider says now. A plan that goes on there after all, because the
 * owner took the end back on its page, goes on here. Answers when to look again, or null.
 */
export async function endPaidPeriod(call: BillingCall, paid: Subscription): Promise<Date | null> {
  const orgId = orgOf(call);
  const { name, plan, ends_on, today } = await lockBilling(call);
  if (ends_on === null || today <= ends_on) return null;
  const isPaid = !subscriptionIsOver(paid) && (paid.period_ends_on === null || paid.period_ends_on >= today);
  if (isPaid) {
    await keepGoingOn(call, paid);
    const last = paid.ends_with_period ? paid.period_ends_on : null;
    await call.trx
      .updateTable('organizations')
      .set({ plan_ends_on: last === null ? null : sql`${last}::date` })
      .where('id', '=', orgId)
      .execute();
    return last === null ? null : dayAfter(call, last);
  }
  await keepPaidState(call.trx, orgId, paid, call.clock.now());
  await assignPlan(call, internalPlan.key);
  await call.trx
    .insertInto('audit_log')
    .values({
      org_id: orgId,
      operation: 'billing.cancel',
      effect: 'DANGER',
      record_kind: 'organization',
      record_id: orgId,
      record_name: name,
      channel: null,
      ...namedBy(call.caller),
      outcome: 'ok',
      details: json({ before: plan, after: internalPlan.key, ended_on: ends_on }),
    })
    .execute();
  return null;
}
