/**
 * The plans. Chapter 18b section 5.2 and chapter 27 section 18: the limits of a plan are the rows of
 * `plan_limits` with the source `plan`. Its name and its price are the setting `plan.<key>`. What one
 * organization was given of a plan is its own copy: rows with the source `assigned`, and `plan_terms`.
 */
import { internalPlan, type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import {
  type ObservabilityLevel,
  observabilityLevelSchema,
} from '@superseo/api-contract/manifest/guardrails';
import type { AdminInput } from '@superseo/api-contract/ops';
import type { planSchema } from '@superseo/api-contract/ops/admin/plan';
import { planPriceSchema } from '@superseo/api-contract/ops/main/billing';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { canonicalJson } from '../../pipeline/canonical.ts';
import { staffNames } from '../fleet/names.ts';
import { scopeOf } from './scope.ts';
import { lockSetting, saveSetting } from './setting.ts';

const settingPrefix = 'plan.';
const planSettingSchema = z.object({
  name: z.string(),
  price: planPriceSchema.nullable(),
  is_offered: z.boolean(),
  payment_ref: z.string().nullable(),
});

export type LimitValues = Readonly<Record<PlanLimitKey, number | null>>;

export interface PlanFacts extends z.infer<typeof planSettingSchema> {
  readonly key: string;
  readonly limits: LimitValues;
  readonly changed_by: string | null;
  readonly changed_at: Date | null;
}

export type PlanShown = Omit<z.output<typeof planSchema>, 'changed_at'> & { changed_at: Date | null };

/** Whether an owner can change to it: it is offered, it costs something, and the payment provider knows it. */
export const isOffered = ({ is_offered, price, payment_ref }: PlanFacts): boolean =>
  is_offered && price !== null && payment_ref !== null;

/** What an organization was given with its plan, beside the limits: `organizations.plan_terms`. */
const planTermsSchema = planSettingSchema.omit({ is_offered: true });
export type PlanTerms = z.infer<typeof planTermsSchema>;

const termsOf = ({ name, price, payment_ref }: PlanTerms): PlanTerms => ({ name, price, payment_ref });

export const sameTerms = (a: PlanTerms, b: PlanTerms): boolean =>
  canonicalJson(termsOf(a)) === canonicalJson(termsOf(b));

/** A plan with its price, in words. */
export const priced = ({ name, price }: Pick<PlanTerms, 'name' | 'price'>): string =>
  price === null
    ? `${name}, which has no price`
    : `${name} at ${(price.amount_cents / 100).toFixed(2)} ${price.currency} a ${price.per}`;

/**
 * The plan of `ctx.orgId` as it was assigned: a plan that is saved again reaches those on it only when it is
 * assigned to them again (chapter 20). One that was never assigned its plan has the plan as it is.
 */
export async function readOwnPlan(
  ctx: ReadContext,
  plans: readonly PlanFacts[],
): Promise<PlanTerms & { readonly key: string }> {
  const { plan: key, plan_terms } = await ctx.trx
    .selectFrom('organizations')
    .select(['plan', 'plan_terms'])
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  if (plan_terms !== null) return { key, ...planTermsSchema.parse(plan_terms) };
  const plan = plans.find((one) => one.key === key);
  return { key, ...(plan === undefined ? { name: key, price: null, payment_ref: null } : termsOf(plan)) };
}

/** A limit in words, in its unit. */
export function sayLimit(unit: 'count' | 'micros' | 'bytes', value: number | null): string {
  if (value === null) return 'no limit';
  if (unit === 'micros') return `$${(value / 1_000_000).toFixed(2)}`;
  if (unit === 'count') return String(value);
  const megabytes = value / 1024 ** 2;
  return megabytes >= 1024
    ? `${Number((megabytes / 1024).toFixed(1))} GB`
    : `${Number(megabytes.toFixed(1))} MB`;
}

export const limitRows = (limits: LimitValues) =>
  planLimits.map(({ key, name, counts, unit }) => ({ key, name, counts, unit, value: limits[key] }));

/** Every plan: Internal, those that were saved, and any other that an organization is on. */
export async function readPlans(ctx: ReadContext): Promise<PlanFacts[]> {
  const settings = await ctx.trx
    .selectFrom('platform_settings')
    .select(['key', 'value', 'changed_by', 'changed_at'])
    .where('key', 'like', `${settingPrefix}%`)
    .execute();
  const limits = await ctx.trx
    .selectFrom('plan_limits')
    .select(['plan', 'key', 'value'])
    .where('source', '=', 'plan')
    .execute();
  const saved = new Map(settings.map((row) => [row.key.slice(settingPrefix.length), row]));
  const keys = new Set([
    internalPlan.key,
    ...[...saved.keys()].sort(),
    ...limits.map(({ plan }) => plan ?? ''),
  ]);
  return [...keys]
    .filter((key) => key !== '')
    .map((key): PlanFacts => {
      const row = saved.get(key);
      const own = new Map(limits.filter(({ plan }) => plan === key).map((one) => [one.key, one.value]));
      const facts =
        row === undefined
          ? {
              name: key === internalPlan.key ? internalPlan.name : key,
              price: null,
              is_offered: false,
              payment_ref: null,
            }
          : planSettingSchema.parse(row.value);
      return {
        ...facts,
        key,
        limits: Object.fromEntries(
          planLimits.map((limit) => {
            const value = own.get(limit.key) ?? null;
            return [limit.key, value === null ? null : Number(value)];
          }),
        ) as Record<PlanLimitKey, number | null>,
        changed_by: row?.changed_by ?? null,
        changed_at: row?.changed_at ?? null,
      };
    });
}

/** The setting of the ceilings that new organizations start with. `app.start_level_ceiling()` reads the same. */
export const startingLevelsKey = 'level.default';

/** By the key of a plan, and under `default` for every other plan. Null where none was set. */
export async function readStartingLevels(ctx: ReadContext) {
  const row = await ctx.trx
    .selectFrom('platform_settings')
    .select(['value', 'changed_by', 'changed_at'])
    .where('key', '=', startingLevelsKey)
    .executeTakeFirst();
  const levels = z.record(z.string(), observabilityLevelSchema).parse(row?.value ?? {});
  return {
    levels: { default: 'summaries' as ObservabilityLevel, ...levels },
    changed_by: row?.changed_by ?? null,
    changed_at: row?.changed_at ?? null,
  };
}

/** The ceiling that a new organization on each plan starts with. */
export async function startingLevels(ctx: ReadContext): Promise<(plan: string) => ObservabilityLevel> {
  const { levels } = await readStartingLevels(ctx);
  return (plan) => (levels as Readonly<Record<string, ObservabilityLevel>>)[plan] ?? levels.default;
}

export async function showPlans(ctx: ReadContext, only?: string): Promise<PlanShown[]> {
  const plans = (await readPlans(ctx)).filter(({ key }) => only === undefined || key === only);
  const counted = await sql<{ plan: string; organizations: string }>`
    select plan, count(*) as organizations from organizations
    where (${scopeOf(ctx)}::uuid[] is null or id = any (${scopeOf(ctx)}::uuid[])) group by plan`.execute(
    ctx.trx,
  );
  const on = new Map(counted.rows.map((row) => [row.plan, Number(row.organizations)]));
  const staff = await staffNames(
    ctx,
    plans.map((plan) => plan.changed_by),
  );
  const level = await startingLevels(ctx);
  return plans.map(({ limits, changed_by, ...plan }) => ({
    ...plan,
    limits: limitRows(limits),
    starting_level: level(plan.key),
    organizations: on.get(plan.key) ?? 0,
    changed_by: changed_by === null ? null : (staff.get(changed_by) ?? null),
  }));
}

/**
 * An organization keeps the limits it has until the plan is assigned to it again (chapter 20). One that was
 * never assigned a plan reads the plan's own rows, so before these change it gets a copy of what they were.
 */
async function keepLimitsOfThoseOnIt(ctx: WriteContext, plan: string, before: LimitValues): Promise<number> {
  const { rows } = await sql<{ org_id: string }>`
    insert into plan_limits (source, plan, org_id, key, value, set_by)
    select 'assigned', o.plan, o.id, l.key, l.value, ${ctx.who.identity_id}
    from organizations o
    cross join jsonb_to_recordset(${JSON.stringify(
      planLimits.map(({ key }) => ({ key, value: before[key] })),
    )}::jsonb) as l (key text, value bigint)
    where o.plan = ${plan}
      and not exists (select from plan_limits a where a.source = 'assigned' and a.org_id = o.id)
    returning org_id`.execute(ctx.trx);
  return new Set(rows.map(({ org_id }) => org_id)).size;
}

/** The same for its name and its price. */
async function keepTermsOfThoseOnIt(ctx: WriteContext, plan: string, before: PlanTerms): Promise<number> {
  const { rows } = await sql<{ kept: number }>`
    select app.keep_plan_terms(${plan}, ${JSON.stringify(termsOf(before))}::jsonb) as kept`.execute(ctx.trx);
  return rows[0]?.kept ?? 0;
}

/** One change of a plan at a time: two saves at once would each keep what the other one replaced. */
export async function lockPlan(ctx: ReadContext, plan: string): Promise<void> {
  await lockSetting(ctx, `${settingPrefix}${plan}`);
}

/** Puts the organization of the call on a plan, with a copy of its terms and its limits as they are now. */
export async function assignPlan(ctx: { readonly trx: Trx }, plan: string): Promise<void> {
  const keys = planLimits.map(({ key }) => key);
  await sql`select app.assign_plan(${plan}, ${keys}::text[])`.execute(ctx.trx);
}

export async function savePlan(ctx: WriteContext, input: AdminInput<'plan.save'>): Promise<PlanShown> {
  const { key, name, price, limits } = input;
  await lockPlan(ctx, key);
  const before = (await readPlans(ctx)).find((plan) => plan.key === key);
  const value = {
    name,
    price,
    is_offered: input.is_offered ?? false,
    payment_ref: input.payment_ref ?? null,
  };
  const changed = planLimits
    .filter((limit) => (before?.limits[limit.key] ?? null) !== limits[limit.key])
    .map((limit) => limit.key);
  const same =
    before?.changed_at != null &&
    changed.length === 0 &&
    before.is_offered === value.is_offered &&
    sameTerms(before, value);

  let id = await settingId(ctx, key);
  if (!same) {
    const kept =
      before === undefined || changed.length === 0 ? 0 : await keepLimitsOfThoseOnIt(ctx, key, before.limits);
    const keptTerms =
      before === undefined || sameTerms(before, value) ? 0 : await keepTermsOfThoseOnIt(ctx, key, before);
    for (const limit of planLimits) {
      const set = { value: limits[limit.key], set_by: ctx.who.identity_id };
      await ctx.trx
        .insertInto('plan_limits')
        .values({ source: 'plan', plan: key, key: limit.key, ...set })
        .onConflict((conflict) => conflict.columns(['source', 'plan', 'org_id', 'key']).doUpdateSet(set))
        .execute();
    }
    id = await saveSetting(ctx, `${settingPrefix}${key}`, value);
    ctx.audit({
      details: {
        plan: key,
        made: before === undefined,
        limits_changed: changed,
        organizations_that_keep_their_limits: kept,
        organizations_that_keep_their_name_and_price: keptTerms,
      },
    });
  } else ctx.unchanged();
  if (id === undefined) throw new Error('The plan was not kept');
  ctx.record({ kind: 'platform_setting', id, name });
  const [shown] = await showPlans(ctx, key);
  if (shown === undefined) throw new Error('The plan was not kept');
  return shown;
}

async function settingId(ctx: ReadContext, plan: string): Promise<string | undefined> {
  const row = await ctx.trx
    .selectFrom('platform_settings')
    .select('id')
    .where('key', '=', `${settingPrefix}${plan}`)
    .executeTakeFirst();
  return row?.id;
}
