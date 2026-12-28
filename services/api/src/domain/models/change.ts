/** Which version of a route serves. Chapter 22 sections 16.4 and 16.8, steps 3 and 6. */
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/model';
import { checkRoute, dayOf, hasPrice, type KnownModels, loadModels, type Pair } from '@superseo/llm';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { missingFor } from './needs.ts';
import { type RouteRow, readRow, routeRows } from './rows.ts';
import { followRoute } from './shadows.ts';

type PairInput = InputOf<(typeof contracts.operations)['model.route_draft_save']>['pairs'][number];

export async function activeRoute(
  ctx: ReadContext,
  task: ModelTaskKey,
  orgId: string | null,
): Promise<RouteRow | null> {
  const row = await routeRows(ctx, orgId)
    .where('r.task', '=', task)
    .where('r.active', '=', true)
    .executeTakeFirst();
  return row === undefined ? null : readRow(row);
}

export async function routeVersion(
  ctx: ReadContext,
  { task, orgId, version }: { task: ModelTaskKey; orgId: string | null; version: number },
): Promise<RouteRow> {
  const row = await routeRows(ctx, orgId)
    .where('r.task', '=', task)
    .where('r.version', '=', version)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('version of this route');
  return readRow(row);
}

/**
 * The pairs as a route keeps them, with the model of each. A tier stands for the newest model of it that can
 * do the task and has a price. The version keeps that model, so a later one changes nothing by itself.
 */
export async function resolvePairs(
  ctx: ReadContext,
  known: KnownModels,
  task: ModelTaskKey,
  pairs: readonly PairInput[],
): Promise<Pair[]> {
  const added = await ctx.trx
    .selectFrom('models')
    .innerJoin('ai_providers', 'ai_providers.id', 'models.provider_id')
    .select(['ai_providers.key as provider', 'models.key as model'])
    .orderBy('models.created_at', 'desc')
    .orderBy('models.key')
    .execute();
  const day = dayOf(ctx.now);
  const resolved = pairs.map(({ provider, tier, model, settings }, place): Pair => {
    const { effort = null, max_output_tokens = null } = settings ?? {};
    const found = added
      .filter((one) => one.provider === provider)
      .flatMap((one) => known.get(`${provider}/${one.model}`) ?? [])
      .find((one) =>
        tier === undefined
          ? one.model === model
          : one.tier === tier &&
            missingFor(task, one.capabilities).length === 0 &&
            hasPrice(one.prices, day, one.capabilities.embeddings),
      );
    if (found === undefined) {
      const why =
        tier === undefined
          ? `${provider} has no model ${model} here. Add it first.`
          : `${provider} has no ${tier} model with a price that offers what ${task} needs.`;
      throw refuse.invalid('pairs', `Pair ${place}: ${why}`);
    }
    const most = found.capabilities.maxOutputTokens;
    if (max_output_tokens !== null && max_output_tokens > most) {
      throw refuse.invalid('pairs', `Pair ${place}: ${found.model} answers with at most ${most} tokens.`);
    }
    return {
      provider,
      model: found.model,
      settings: {
        ...(effort === null ? {} : { effort }),
        ...(max_output_tokens === null ? {} : { max_output_tokens }),
      },
    };
  });
  // The router tells two pairs apart by provider and model, so of two alike the second would never serve.
  const names = resolved.map(({ provider, model }) => `${provider}/${model}`);
  const twice = names.find((name, place) => names.indexOf(name) !== place);
  if (twice !== undefined) throw refuse.invalid('pairs', `${twice} stands on the route twice.`);
  return resolved;
}

export async function problemsOf(
  ctx: ReadContext,
  route: Pick<RouteRow, 'task' | 'kind' | 'pairs' | 'rules'>,
  known?: KnownModels,
) {
  const problems = checkRoute(route, known ?? (await loadModels(ctx.trx)), dayOf(ctx.now));
  return problems.map(({ pair, refuses, why }) => ({ place: pair, refuses, why }));
}

/** A route that would serve nothing, or against the rule of its task, is not made active, nor returned to. */
export async function checkFit(ctx: ReadContext, route: RouteRow): Promise<void> {
  const against = (await problemsOf(ctx, route)).filter(({ refuses }) => refuses);
  if (against.length === 0) return;
  throw refuse.state(
    'not fit to serve',
    `${against.map(({ why }) => why).join('. ')}.`,
    'model.route_draft_save',
  );
}

export const wordsOfPairs = (route: Pick<RouteRow, 'pairs'>) =>
  route.pairs.map(({ provider, model }) => `${provider} / ${model}`).join(', then ');

/** The deadline and the tries that serve a task now: of the own route, or of the platform's where there is none. */
export async function limitsInForce(
  ctx: ReadContext,
  task: ModelTaskKey,
  orgId: string | null,
): Promise<{ deadline_ms: number; retries: number } | null> {
  const active = await activeRoute(ctx, task, orgId);
  if (active !== null || orgId === null) return active;
  const { rows } = await sql<{ deadline_ms: number; retries: number }>`
    select deadline_ms, retries from app.platform_route_limits(${task})`.execute(ctx.trx);
  return rows[0] ?? null;
}

/**
 * Takes the active version out of service and puts `next` in its place, or nothing. Answers the shadow run that
 * ended by it. The caller holds the lock of `lockRoute`.
 */
export async function putInService(
  ctx: WriteContext,
  { from, next }: { from: RouteRow | null; next: RouteRow | null },
  set: Partial<
    Pick<
      RouteRow,
      | 'draft'
      | 'is_starting_guess'
      | 'eval_run_id'
      | 'gate_override_reason'
      | 'gate_overridden_by'
      | 'gate_overridden_at'
      | 'promoted_at'
      | 'previous_id'
      | 'changed_by'
    >
  > = {},
  /** Given where the version that leaves is rolled back. It keeps who did it, and why. */
  rolledBack: { reason: string } | null = null,
): Promise<string | null> {
  if (from !== null) {
    await ctx.trx
      .updateTable('model_routes')
      .set({
        active: false,
        ...(rolledBack === null
          ? {}
          : {
              rolled_back_at: ctx.now,
              rolled_back_by: ctx.who.identity_id,
              rolled_back_reason: rolledBack.reason,
            }),
      })
      .where('id', '=', from.id)
      .execute();
  }
  if (next === null) return null;
  await ctx.trx
    .updateTable('model_routes')
    .set({
      ...set,
      active: true,
      activated_at: ctx.now,
      rolled_back_at: null,
      rolled_back_by: null,
      rolled_back_reason: null,
    })
    .where('id', '=', next.id)
    .execute();
  if (next.org_id !== null) return null;
  if (next.task === 'embed.text' && from?.pairs[0]?.model !== next.pairs[0]?.model) {
    // The vectors of two models cannot be compared, so all of the knowledge gets new ones (22 section 16.2).
    await ctx.enqueue({ kind: 'knowledge.embed', payload: {}, key: 'knowledge.embed:all' });
  }
  return followRoute(ctx, next.task, next.id);
}
