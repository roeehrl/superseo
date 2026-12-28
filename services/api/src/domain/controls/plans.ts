/**
 * The plans. Chapter 18b section 5.2 and chapter 27 section 18: the limits of a plan are the rows of
 * `plan_limits` with the source `plan`. Its name and whether it is offered are the setting `plan.<key>`.
 * What it costs is not kept here: NimerPay sells it (D47), and `billing.catalogue` holds what is sold now.
 * What one organization was given of a plan is its own copy: rows with the source `assigned`, and `plan_terms`.
 */
import { internalPlan, type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import {
  type ObservabilityLevel,
  observabilityLevelSchema,
} from '@superseo/api-contract/manifest/guardrails';
import type { AdminInput } from '@superseo/api-contract/ops';
import type { planSchema } from '@superseo/api-contract/ops/admin/plan';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { staffNames } from '../fleet/names.ts';
import {
  type BillingCatalogue,
  type BillingSystem,
  billingCatalogueKey,
  billingCatalogueSchema,
} from './billing-shapes.ts';
import {
  isSoldPlan,
  type nimerpayAnswers,
  type PlanPeriod,
  type PlanPrice,
  priceOf,
  pricesFor,
  readCatalogue,
  soldPlanOf,
  taxIncludedFrom,
} from './payments.ts';
import { scopeOf } from './scope.ts';
import { lockSetting, saveSetting } from './setting.ts';

const settingPrefix = 'plan.';
/** Parsed without `strict` so older rows that still carry `price` or `payment_ref` are accepted cleanly. */
const planSettingSchema = z.object({
  name: z.string(),
  is_offered: z.boolean(),
});

export type LimitValues = Readonly<Record<PlanLimitKey, number | null>>;

export interface PlanFacts extends z.infer<typeof planSettingSchema> {
  readonly key: string;
  readonly limits: LimitValues;
  readonly changed_by: string | null;
  readonly changed_at: Date | null;
}

export type PlanShown = Omit<z.output<typeof planSchema>, 'changed_at'> & { changed_at: Date | null };

/** Whether an owner can ask for it: it is offered here, and NimerPay sells it with its own grant and a price. */
export const isOffered = (
  plan: Pick<PlanFacts, 'key' | 'is_offered'>,
  catalogue: BillingCatalogue | null,
  per?: PlanPeriod | null,
): boolean =>
  plan.is_offered &&
  isSoldPlan(catalogue, plan.key) &&
  (per == null || pricesFor(catalogue, plan.key, { per }).length > 0);

/** What an organization was given with its plan, beside the limits: `organizations.plan_terms`. */
const planTermsSchema = z.object({ name: z.string() });
export type PlanTerms = z.infer<typeof planTermsSchema>;

const termsOf = ({ name }: PlanTerms): PlanTerms => ({ name });

export const sameTerms = (a: PlanTerms, b: PlanTerms): boolean => a.name === b.name;

const taxWords = (tax: PlanPrice['tax']): string => {
  const included = taxIncludedFrom(tax);
  if (included === true) return ' (tax included)';
  if (included === false) return ' before tax';
  return '';
};

/** A plan with its prices, in words. */
export const priced = ({ name }: Pick<PlanTerms, 'name'>, prices: readonly PlanPrice[]): string =>
  prices.length === 0
    ? `${name}, which has no price`
    : `${name} at ${prices
        .map(
          (price) =>
            `${(price.amount_cents / 100).toFixed(2)} ${price.currency} a ${price.per}${taxWords(price.tax)}`,
        )
        .join(' or ')}`;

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
  return { key, ...(plan === undefined ? { name: key } : termsOf(plan)) };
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

/** Every plan: Internal, those that were saved, and any other that has plan limits. */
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
              is_offered: false,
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

/** The display name of a plan key, from our saved plans, the held catalogue, or the key itself. */
export function planNameOf(
  plans: readonly Pick<PlanFacts, 'key' | 'name'>[],
  catalogue: BillingCatalogue | null,
  key: string,
): string {
  const saved = plans.find((one) => one.key === key);
  if (saved !== undefined) return saved.name;
  const sold = soldPlanOf(catalogue, key);
  return sold?.names.en ?? Object.values(sold?.names ?? {})[0] ?? key;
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

const emptyLimits = (): LimitValues =>
  Object.fromEntries(planLimits.map(({ key }) => [key, null])) as LimitValues;

export async function showPlans(ctx: ReadContext, only?: string): Promise<PlanShown[]> {
  const savedPlans = await readPlans(ctx);
  const catalogue = await readCatalogue(ctx.trx);
  const savedKeys = new Set(savedPlans.map(({ key }) => key));
  // Plans that NimerPay sells and nobody saved here are listed too, with `changed_at: null`.
  const unsavedSold: PlanFacts[] = (catalogue?.plans ?? [])
    .filter((sold) => !sold.archived && !savedKeys.has(sold.key))
    .map((sold) => ({
      key: sold.key,
      name: sold.names.en ?? Object.values(sold.names)[0] ?? sold.key,
      is_offered: false,
      limits: emptyLimits(),
      changed_by: null,
      changed_at: null,
    }));
  const plans = [...savedPlans, ...unsavedSold].filter(({ key }) => only === undefined || key === only);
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
  return plans.map(({ limits, changed_by, ...plan }) => {
    const sold = soldPlanOf(catalogue, plan.key);
    const is_sold = isSoldPlan(catalogue, plan.key);
    const prices = sold !== null && !sold.archived ? sold.prices.map(priceOf) : [];
    return {
      ...plan,
      prices,
      is_sold,
      limits: limitRows(limits),
      starting_level: level(plan.key),
      organizations: on.get(plan.key) ?? 0,
      changed_by: changed_by === null ? null : (staff.get(changed_by) ?? null),
    };
  });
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

/** The same for its name. */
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
  const { key, name, limits } = input;
  await lockPlan(ctx, key);
  const before = (await readPlans(ctx)).find((plan) => plan.key === key);
  const value = {
    name,
    is_offered: input.is_offered ?? false,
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
    await ctx.enqueue({ kind: 'billing.catalogue', payload: {}, key: 'billing.catalogue' });
    // Whoever paid for this plan before it was saved gets it now.
    const { rows: waiting } = await sql<{ id: string }>`
      select id from organizations
      where billing_state ->> 'gives' = ${key}
        and billing_state ->> 'applied' is distinct from ${key}`.execute(ctx.trx);
    for (const { id: org_id } of waiting) {
      await ctx.enqueue({ kind: 'billing.read', payload: { org_id }, key: `billing.read:${org_id}` });
    }
    ctx.audit({
      details: {
        plan: key,
        made: before === undefined,
        limits_changed: changed,
        organizations_that_keep_their_limits: kept,
        organizations_that_keep_their_name: keptTerms,
        organizations_that_waited: waiting.length,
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

/** What `billing.catalogue` writes into `platform_settings`. Runs as the platform (admin role). */
type CatalogueCall = Pick<PortCall<Trx>, 'trx' | 'clock' | 'enqueue'>;

/**
 * Keeps the catalogue read from NimerPay, refusing to switch from live to sandbox or to another product while any
 * organization holds a live copy. When the system changes, queues `billing.read` for every organization with a
 * `billing_ref`.
 */
export async function keepCatalogue(
  call: CatalogueCall,
  read: {
    readonly product: z.output<(typeof nimerpayAnswers)['product']>;
    readonly catalogue: z.output<(typeof nimerpayAnswers)['catalogue']>;
  },
): Promise<{
  readonly environment: BillingSystem;
  readonly changed_system: boolean;
  readonly queued: number;
}> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${billingCatalogueKey}, 0))`.execute(call.trx);
  const held = await readCatalogue(call.trx);
  const next = billingCatalogueSchema.parse({
    environment: read.catalogue.environment,
    product: read.product.slug,
    version: read.catalogue.version,
    read_at: call.clock.now().toISOString(),
    cancel_url: read.product.cancel_url,
    plans: read.catalogue.plans,
  });

  if (
    held !== null &&
    ((held.environment === 'live' && next.environment === 'sandbox') || held.product !== next.product)
  ) {
    const { rows } = await sql<{ any_live: boolean }>`
      select exists (
        select 1 from organizations
        where billing_state ->> 'environment' = 'live'
          or billing_ref is not null
          or (billing_change is not null and billing_change ->> 'environment' = 'live')
      ) as any_live`.execute(call.trx);
    if (rows[0]?.any_live === true) {
      const reason =
        held.product !== next.product
          ? `Refused to switch billing catalogue from product "${held.product}" to "${next.product}" while live customer copies or active checkouts exist.`
          : 'Refused to switch billing catalogue from live to sandbox while live customer copies or active checkouts exist.';
      throw new Error(reason);
    }
  }

  const now = call.clock.now();
  await call.trx
    .insertInto('platform_settings')
    .values({
      key: billingCatalogueKey,
      value: json(next as unknown as JsonObject),
      changed_by: null,
      changed_at: now,
    })
    .onConflict((conflict) =>
      conflict.column('key').doUpdateSet({
        value: json(next as unknown as JsonObject),
        changed_by: null,
        changed_at: now,
      }),
    )
    .execute();

  const changed_system = held !== null && held.environment !== next.environment;
  let queued = 0;
  if (changed_system) {
    // Include orgs with a `to_pay` approval from the previous environment (even when billing_ref is still null)
    // so `billing.read` clears the stale approval under the organization's own transaction.
    const { rows: orgs } = await sql<{ id: string }>`
      select id from organizations
      where billing_ref is not null
        or (
          billing_change is not null
          and billing_change ->> 'does' = 'pay'
          and (billing_change ->> 'environment' is null or billing_change ->> 'environment' <> ${next.environment})
        )`.execute(call.trx);
    for (const { id } of orgs) {
      await call.enqueue({
        kind: 'billing.read',
        payload: { org_id: id },
        key: `billing.read:${id}`,
      });
      queued += 1;
    }
  }
  return { environment: next.environment, changed_system, queued };
}
