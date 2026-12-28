/** The plan of one organization, and the limits it was given of its own. Chapter 18b section 5.2. */
import type { PlanLimitKey } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import type { ReadContext, WriteContext } from '../../context.ts';
import { billingStateSchema, isPaid } from './billing-shapes.ts';
import { type CustomerLimit, readLimits } from './limits.ts';
import { priceOf } from './payments.ts';
import {
  assignPlan,
  lockPlan,
  type PlanFacts,
  type PlanTerms,
  readOwnPlan,
  readPlans,
  sameTerms,
  sayLimit,
} from './plans.ts';

export async function readOrganization(ctx: ReadContext, lock = false) {
  return ctx.trx
    .selectFrom('organizations')
    .select(['id', 'name', 'plan', 'billing_ref', 'billing_state', 'billing_contact', 'time_zone'])
    .where('id', '=', ctx.orgId)
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirstOrThrow();
}

/** The plan and its limits, with who gave the organization one of its own. */
export async function readCustomerPlan(ctx: ReadContext) {
  const { id, name, billing_state } = await readOrganization(ctx);
  const own = await readOwnPlan(ctx, await readPlans(ctx));
  const state = billingStateSchema.nullable().parse(billing_state);
  const prices =
    state !== null &&
    !state.deleted &&
    state.applied !== null &&
    state.applied === own.key &&
    state.subscription?.per != null &&
    state.more?.price != null
      ? [
          priceOf({
            amount_cents: state.more.price.amount_cents,
            currency: state.more.price.currency,
            per: state.subscription.per,
            tax: state.more.price.tax,
          }),
        ]
      : [];
  return {
    org_id: id,
    org_name: name,
    plan: { ...own, prices },
    limits: await readLimits(ctx),
  };
}

async function planOf(ctx: ReadContext, key: string): Promise<PlanFacts> {
  const plans = await readPlans(ctx);
  const plan = plans.find((one) => one.key === key);
  if (plan !== undefined) return plan;
  throw refuse.invalid('plan', `There is no such plan. There are ${plans.map((one) => one.key).join(', ')}.`);
}

/** What the plan would change: the limits it gives, and those of them that then hold here. */
function changesOf(limits: readonly CustomerLimit[], plan: PlanFacts) {
  const given = limits.filter(({ key, plan_value }) => plan_value !== plan.limits[key]);
  return { given, inForce: given.filter(({ set_by }) => set_by === 'plan') };
}

/** The same plan under another name. */
function sayTerms(own: PlanTerms, plan: PlanTerms): string {
  return `It is named "${own.name}", and would be named "${plan.name}".`;
}

const over = (used: number, value: number | null): string =>
  value !== null && used > value
    ? ' It uses more than that now: what is there stays, and more is refused.'
    : '';

export async function sayPlanAssign(ctx: ReadContext, key: string): Promise<{ what: string }> {
  const plans = await readPlans(ctx);
  const plan = plans.find((one) => one.key === key);
  if (plan === undefined) {
    throw refuse.invalid(
      'plan',
      `There is no such plan. There are ${plans.map((one) => one.key).join(', ')}.`,
    );
  }
  const { org_name, plan: now, limits } = await readCustomerPlan(ctx);
  const { given, inForce } = changesOf(limits, plan);
  const own = await readOwnPlan(ctx, [plan]);
  const newTerms = now.key === key && !sameTerms(own, plan);
  if (now.key === key && given.length === 0 && !newTerms) {
    return { what: `${org_name} is on ${plan.name} already, with its limits as they are now.` };
  }
  const { billing_state } = await readOrganization(ctx);
  const state = billingStateSchema.nullable().parse(billing_state);
  const paidName = isPaid(state)
    ? (plans.find(({ key: one }) => one === state.applied)?.name ?? state.applied)
    : null;
  const kept = limits.filter(({ set_by }) => set_by === 'own').length;
  const changes = inForce.map(({ name, unit, value, used, key: limit }) => {
    const after = plan.limits[limit];
    const uses = after !== null && used > after ? ` (it uses ${sayLimit(unit, used)} now)` : '';
    return `${name}: ${sayLimit(unit, value)} to ${sayLimit(unit, after)}${uses}`;
  });
  return {
    what: [
      now.key === key
        ? `${org_name} would get ${plan.name} as it is now.`
        : `${org_name} would go from ${now.name} to ${plan.name}.`,
      ...(newTerms ? [sayTerms(own, plan)] : []),
      changes.length === 0 ? 'No limit in force changes.' : `${changes.join('. ')}.`,
      ...(kept === 0
        ? []
        : [`${kept === 1 ? 'One limit of its own stays' : `${kept} limits of its own stay`}.`]),
      ...(paidName === null ? [] : [`It pays NimerPay for ${paidName}, and goes on paying.`]),
    ].join(' '),
  };
}

export async function setPlan(ctx: WriteContext, input: { plan: string; reason: string }) {
  await lockPlan(ctx, input.plan);
  const plan = await planOf(ctx, input.plan);
  const before = await readOrganization(ctx, true);
  const { given } = changesOf(await readLimits(ctx), plan);
  const own = await readOwnPlan(ctx, await readPlans(ctx));
  const newTerms = before.plan !== plan.key || !sameTerms(own, plan);
  if (!newTerms && given.length === 0) ctx.unchanged();
  else await assignPlan(ctx, plan.key);
  ctx.record({ kind: 'organization', id: before.id, name: before.name });
  ctx.audit({
    reason: input.reason,
    details: {
      before: before.plan,
      after: plan.key,
      limits_changed: given.map(({ key }) => key),
    },
  });
  return readCustomerPlan(ctx);
}

/** `plan`: its own limit goes, and the plan's holds again. */
export type NewLimit = number | null | 'plan';

async function limitOf(ctx: ReadContext, key: PlanLimitKey): Promise<CustomerLimit> {
  const limit = (await readLimits(ctx)).find((one) => one.key === key);
  if (limit === undefined) throw new Error(`Not a limit: ${key}`);
  return limit;
}

const isSo = (limit: CustomerLimit, value: NewLimit): boolean =>
  value === 'plan' ? limit.set_by === 'plan' : limit.set_by === 'own' && limit.value === value;

export async function sayLimitSet(
  ctx: ReadContext,
  key: PlanLimitKey,
  value: NewLimit,
): Promise<{ what: string }> {
  const { name: org } = await readOrganization(ctx);
  const limit = await limitOf(ctx, key);
  const { name, unit, plan_value, used } = limit;
  if (isSo(limit, value)) {
    const whose = value === 'plan' ? 'the limit of its plan' : 'this limit of its own';
    return { what: `${name}: ${org} has ${whose} already, ${sayLimit(unit, limit.value)}.` };
  }
  const after = value === 'plan' ? plan_value : value;
  const whose = value === 'plan' ? ', as its plan has it' : `. Its plan gives ${sayLimit(unit, plan_value)}`;
  return {
    what: `${name} of ${org} would go from ${sayLimit(unit, limit.value)} to ${sayLimit(unit, after)}${whose}. It uses ${sayLimit(unit, used)} now.${over(used, after)}`,
  };
}

export async function setLimit(
  ctx: WriteContext,
  input: { key: PlanLimitKey; value: NewLimit; reason: string },
) {
  const { key, value, reason } = input;
  const { id: org_id, name: org_name } = await readOrganization(ctx, true);
  const before = await limitOf(ctx, key);
  if (isSo(before, value)) ctx.unchanged();
  else if (value === 'plan') {
    await ctx.trx
      .deleteFrom('plan_limits')
      .where('org_id', '=', org_id)
      .where('source', '=', 'own')
      .where('key', '=', key)
      .execute();
  } else {
    const set = { value, reason, set_by: ctx.who.identity_id };
    await ctx.trx
      .insertInto('plan_limits')
      .values({ source: 'own', org_id, key, ...set })
      .onConflict((conflict) => conflict.columns(['source', 'plan', 'org_id', 'key']).doUpdateSet(set))
      .execute();
  }
  const limit = await limitOf(ctx, key);
  ctx.record({ kind: 'organization', id: org_id, name: org_name });
  ctx.audit({
    reason,
    details: { limit: key, before: before.value, after: limit.value, set_by: limit.set_by },
  });
  return { org_id, org_name, limit };
}
