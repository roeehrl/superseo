/** The plan of a product and its versions. Chapter 18a section 9.3: earlier versions with what changed. */
import type { Actor } from '@superseo/api-contract/ops';
import { leftOutTacticSchema, type PlanChange, planChangeSchema } from '@superseo/api-contract/ops/main/plan';
import { json, type Plans } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import type { ActorRef } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { some } from '../products/index.ts';
import { isSame } from '../venues/entry.ts';

export type PlanRow = Selectable<Plans>;

const storedVersionSchema = z.strictObject({
  version: z.int().positive(),
  at: z.iso.datetime(),
  by: z.uuid().nullable(),
  via: z.uuid().nullable(),
  run_id: z.uuid().nullable(),
  change_summary: z.string().nullable(),
  changes: z.array(planChangeSchema),
});
export type StoredVersion = z.infer<typeof storedVersionSchema>;

const changesOf = (value: unknown): PlanChange[] => z.array(planChangeSchema).parse(value);
/** The oldest first. */
export const earlierVersions = (plan: PlanRow): StoredVersion[] =>
  z.array(storedVersionSchema).parse(plan.earlier_versions);
export const leftOutOf = (plan: PlanRow | undefined) =>
  plan === undefined ? [] : z.array(leftOutTacticSchema).parse(plan.left_out);

export const currentVersion = (plan: PlanRow): StoredVersion => ({
  version: plan.version,
  at: plan.version_at.toISOString(),
  by: plan.version_by,
  via: plan.version_via_login_id,
  run_id: plan.run_id,
  change_summary: plan.change_summary,
  changes: changesOf(plan.changes),
});

export const makerOf = ({ by, via, run_id }: StoredVersion): ActorRef => ({ by, via, run: run_id });

export const showVersion = (row: StoredVersion, by: Actor | null) => ({
  version: row.version,
  made: { by, at: row.at, run_id: row.run_id },
  change_summary: row.change_summary,
  changes: row.changes,
});

export async function findPlan(
  ctx: ReadContext,
  productId: string,
  lock = false,
): Promise<PlanRow | undefined> {
  const query = ctx.trx
    .selectFrom('plans')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId);
  return (lock ? query.forUpdate() : query).executeTakeFirst();
}

/** Serializes concurrent plan-item writes for one product to prevent cross-row deadlocks. */
export async function lockProductPlan(ctx: WriteContext, productId: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtext('plan:' || ${productId}))`.execute(ctx.trx);
}

/** The plan, begun with its first version where the product has none. The product's row is locked by the caller. */
export async function openPlan(ctx: WriteContext, productId: string, runId: string | null): Promise<PlanRow> {
  const held = await findPlan(ctx, productId, true);
  if (held !== undefined) return held;
  return ctx.trx
    .insertInto('plans')
    .values({
      org_id: ctx.orgId,
      product_id: productId,
      run_id: runId,
      version_at: ctx.now,
      version_by: ctx.who.membership_id,
      version_via_login_id: ctx.who.login_id,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
}

/** Writes what a run left out, where it is another list than before. Answers whether it was. */
export async function keepLeftOut(
  ctx: WriteContext,
  plan: PlanRow,
  leftOut: readonly { what: string; why: string }[],
): Promise<boolean> {
  if (isSame(leftOutOf(plan), leftOut)) return false;
  await ctx.trx
    .updateTable('plans')
    .set({ left_out: json([...leftOut]) })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', plan.id)
    .execute();
  return true;
}

/** For so long the changes of one person are one version of the plan. */
const sittingMs = 86_400_000;

function continues(ctx: WriteContext, plan: PlanRow, runId: string | null): boolean {
  if (changesOf(plan.changes).length === 0) return true;
  if (runId !== null || plan.run_id !== null) return runId === plan.run_id;
  return (
    plan.version_by === ctx.who.membership_id &&
    plan.version_via_login_id === ctx.who.login_id &&
    ctx.now.getTime() - plan.version_at.getTime() < sittingMs
  );
}

/** One line for each item: the last thing that happened to it, but a new item that is changed is still new. */
function withChange(changes: readonly PlanChange[], next: PlanChange): PlanChange[] {
  const held = changes.find(({ item_id }) => item_id === next.item_id);
  if (held === undefined) return [...changes, next];
  const change = held.change === 'proposed' && next.change === 'revised' ? 'proposed' : next.change;
  return changes.map((one) => (one === held ? { ...next, change } : one));
}

function summaryOf(changes: readonly PlanChange[]): string {
  const of = (kind: PlanChange['change']) => changes.filter(({ change }) => change === kind).length;
  const [first, ...rest] = (['proposed', 'revised', 'withdrawn'] as const).filter((kind) => of(kind) > 0);
  if (first === undefined) return '';
  return [`${some(of(first), 'item', 'items')} ${first}`, ...rest.map((kind) => `${of(kind)} ${kind}`)].join(
    ', ',
  );
}

/**
 * Writes down what was done to an item. All that one run changes is one version of the plan, and so is what one
 * person changes in a day. Anything else begins the next version and keeps this one among the earlier.
 */
export async function recordPlanChange(
  ctx: WriteContext,
  plan: PlanRow,
  change: PlanChange,
  runId: string | null = ctx.who.run_id,
  leftOut?: readonly { what: string; why: string }[],
): Promise<void> {
  const goesOn = continues(ctx, plan, runId);
  const changes = withChange(goesOn ? changesOf(plan.changes) : [], change);
  const isNew = !goesOn || changesOf(plan.changes).length === 0;
  await ctx.trx
    .updateTable('plans')
    .set({
      changes: json(changes),
      change_summary: summaryOf(changes),
      ...(leftOut === undefined ? {} : { left_out: json([...leftOut]) }),
      ...(isNew
        ? {
            version_at: ctx.now,
            version_by: ctx.who.membership_id,
            version_via_login_id: ctx.who.login_id,
            run_id: runId,
          }
        : {}),
      ...(goesOn
        ? {}
        : {
            version: plan.version + 1,
            earlier_versions: json([...earlierVersions(plan), currentVersion(plan)]),
          }),
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', plan.id)
    .execute();
}
