/** The rows of `model_routes`, read. Chapter 22 section 16.4. */
import { isModelTask, type ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import { type Pair, pairSchema, type RouteRule, routeRuleSchema } from '@superseo/llm';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { inScopeOf } from '../access/filters.ts';

const pairsSchema = z.array(pairSchema);
const rulesSchema = z.array(routeRuleSchema);

const joinedRoutes = (ctx: ReadContext) =>
  ctx.trx
    .selectFrom('model_routes as r')
    .leftJoin('platform_staff as changer', 'changer.identity_id', 'r.changed_by')
    .leftJoin('platform_staff as overrider', 'overrider.identity_id', 'r.gate_overridden_by')
    .leftJoin('platform_staff as returner', 'returner.identity_id', 'r.rolled_back_by')
    .selectAll('r')
    .select(['changer.email as changer', 'overrider.email as overrider', 'returner.email as returner']);

/**
 * Versions of routes with who changed them. An organization's rows are there only for a call that names it,
 * and such a call does not see the platform's, so every reader names the one or the other.
 */
export const routeRows = (ctx: ReadContext, orgId: string | null) =>
  joinedRoutes(ctx).where('r.org_id', orgId === null ? 'is' : '=', orgId);
type StoredRoute = Awaited<ReturnType<ReturnType<typeof routeRows>['execute']>>[number];

export interface RouteRow extends Omit<StoredRoute, 'task' | 'kind' | 'pairs' | 'rules'> {
  task: ModelTaskKey;
  kind: 'fixed' | 'rule' | 'decision';
  pairs: Pair[];
  rules: RouteRule[];
}

export function readRow(row: StoredRoute): RouteRow {
  if (!isModelTask(row.task)) throw new Error(`Not a model task: ${row.task}`);
  return {
    ...row,
    task: row.task,
    kind: row.kind as RouteRow['kind'],
    pairs: pairsSchema.parse(row.pairs),
    rules: rulesSchema.parse(row.rules),
  };
}

/** The active route of each task, of the platform or of one organization. A task that left the code is left out. */
export async function activeRoutes(ctx: ReadContext, orgId: string | null = null): Promise<RouteRow[]> {
  const rows = await routeRows(ctx, orgId).where('r.active', '=', true).orderBy('r.task').execute();
  return rows.filter((row) => isModelTask(row.task)).map(readRow);
}

/** The own routes that serve organizations in place of the platform's, for a call that names no organization. */
export async function ownRoutes(ctx: ReadContext): Promise<RouteRow[]> {
  const rows = await joinedRoutes(ctx)
    .where('r.org_id', 'is not', null)
    .where(inScopeOf(ctx, 'r.org_id'))
    .where('r.active', '=', true)
    .orderBy('r.task')
    .execute();
  return rows.filter((row) => isModelTask(row.task)).map(readRow);
}

/** The next number of a route's versions, drafts among them. The caller holds the lock of `lockRoute`. */
export async function nextVersion(
  ctx: ReadContext,
  task: ModelTaskKey,
  orgId: string | null,
): Promise<number> {
  const row = await ctx.trx
    .selectFrom('model_routes')
    .select((eb) => eb.fn.max('version').as('last'))
    .where('task', '=', task)
    .where('org_id', orgId === null ? 'is' : '=', orgId)
    .executeTakeFirst();
  return (row?.last ?? 0) + 1;
}

/** One change of the route of a task at a time, until the transaction ends: a version has one number. */
export async function lockRoute(ctx: ReadContext, task: ModelTaskKey, orgId: string | null): Promise<void> {
  const name = `model_routes ${orgId ?? 'platform'} ${task}`;
  await sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`.execute(ctx.trx);
}
