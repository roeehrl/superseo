/**
 * The model providers as the admin app shows them, and whether a pair of one would serve a call now. Chapter 22
 * sections 16.1, 16.6 and 16.7, chapter 18b section 5.8.
 */
import type { ModelTaskKey, ModelTier } from '@superseo/api-contract/manifest/model-tasks';
import type { OutputOf, Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/provider';
import { createHealth, dayOf, hasPrice, type KnownModels, loadModels, type Pair } from '@superseo/llm';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { missingFor, type NeedName, tierPlace } from './needs.ts';
import { activeRoutes, ownRoutes, type RouteRow } from './rows.ts';

type AiProvider = OutputOf<(typeof contracts.operations)['provider.list']>['providers'][number];
export type ProviderAnswer = Wire<AiProvider> & { readonly id: string; readonly name: string };

const day = 86_400_000;
/** Chapter 24 section 8. */
const keyLastsMs = 90 * day;

export interface ProviderStanding {
  readonly name: string;
  readonly state: AiProvider['state'];
}

/** What the platform's models, their providers and their health are at this moment. */
export interface ModelSetting {
  readonly known: KnownModels;
  readonly providers: ReadonlyMap<string, ProviderStanding>;
  /** Marked down by itself, while its provider answers. */
  isDown(pair: { provider: string; model: string }): boolean;
}

interface Answered {
  provider: string;
  last_answer_at: Date | null;
}

async function readRows(ctx: ReadContext) {
  const providers = await ctx.trx
    .selectFrom('ai_providers as p')
    .leftJoin('platform_staff as staff', 'staff.identity_id', 'p.disabled_by')
    .selectAll('p')
    .select('staff.email as disabled_by_email')
    .orderBy('p.created_at')
    .orderBy('p.key')
    .execute();
  const { rows: keys } = await sql<{
    provider: string;
    set_at: Date;
    set_by: string | null;
    last_used_at: Date | null;
  }>`select k.provider, k.set_at, staff.email as set_by, k.last_used_at
    from app.provider_key_facts() k left join platform_staff staff on staff.identity_id = k.set_by`.execute(
    ctx.trx,
  );
  const { rows: answered } = await sql<Answered>`
    select provider, max(created_at) as last_answer_at from model_calls
    where created_at >= ${new Date(ctx.now.getTime() - day)} and outcome = 'ok'
    group by provider`.execute(ctx.trx);
  return {
    providers,
    keys: new Map(keys.map((row) => [row.provider, row])),
    answered: new Map(answered.map((row) => [row.provider, row.last_answer_at])),
  };
}
type ProviderRows = Awaited<ReturnType<typeof readRows>>;

/**
 * Which pairs the router has marked down. Each process of the worker keeps that in its memory, and the ledger
 * holds the failures it comes from, so the same rule is run over them here. A call that names an organization
 * sees that organization's part of the ledger alone, and so only the failures it met itself.
 */
async function readHealth(ctx: ReadContext, { providers }: ProviderRows) {
  let at = ctx.now;
  const health = createHealth({ now: () => at });
  // A failure counts for a minute, and the rest that five of them bring lasts another.
  const failures = await ctx.trx
    .selectFrom('model_calls')
    .select(['provider', 'model', 'outcome', 'created_at', 'duration_ms'])
    .where('created_at', '>=', new Date(ctx.now.getTime() - 15 * 60_000))
    .where('outcome', 'in', ['overloaded', 'timeout', 'auth'])
    // A batch is no sign for the router: its lines fail hours later, and it goes on calling the pair.
    .where('is_batch', '=', false)
    .execute();
  const moments = [
    ...failures.map((row) => ({
      at: new Date(row.created_at.getTime() + (row.duration_ms ?? 0)),
      happened: () => health.failed(row, row.outcome as 'overloaded' | 'timeout' | 'auth'),
    })),
    ...providers.flatMap((row) =>
      row.checked_at !== null && row.check_ok
        ? [{ at: row.checked_at, happened: () => health.bringBack(row.key) }]
        : [],
    ),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const moment of moments) {
    at = moment.at;
    moment.happened();
  }
  at = ctx.now;
  return health;
}
type Health = Awaited<ReturnType<typeof readHealth>>;

/** No model has this name, so only a mark on the whole provider answers for it. */
const wholeProvider = '';

function stateOf(
  row: ProviderRows['providers'][number],
  { keys, answered }: ProviderRows,
  health: Health,
): AiProvider['state'] {
  if (!row.is_enabled) return 'off';
  const key = keys.get(row.key);
  if (key === undefined) return 'no_key';
  if (health.isDown({ provider: row.key, model: wholeProvider })) return 'marked_down';
  const answer = answered.get(row.key) ?? null;
  const checked = row.checked_at !== null && row.checked_at >= key.set_at ? row.checked_at : null;
  const isAnswered = answer !== null && answer >= (checked ?? key.set_at);
  if (checked === null) return isAnswered ? 'answering' : 'not_checked';
  return row.check_ok || isAnswered ? 'answering' : 'check_failed';
}

async function readAll(ctx: ReadContext) {
  const rows = await readRows(ctx);
  const health = await readHealth(ctx, rows);
  const known = await loadModels(ctx.trx);
  const standings = new Map(
    rows.providers.map((row) => [row.key, { name: row.name, state: stateOf(row, rows, health) }]),
  );
  const setting: ModelSetting = { known, providers: standings, isDown: (pair) => health.isDown(pair) };
  return { rows, setting };
}

export const readModelSetting = async (ctx: ReadContext): Promise<ModelSetting> =>
  (await readAll(ctx)).setting;

export type PairSkip =
  | 'no_such_model'
  | 'needs_not_covered'
  | 'no_price'
  | 'provider_off'
  | 'no_key'
  | 'provider_down'
  | 'pair_down';

/**
 * Why the router would pass over a pair now. Null: it serves. A live check that failed is the provider's own
 * state and no reason here: only calls that failed mark a pair down (22 section 16.6).
 */
export function skipOf(
  { known, providers, isDown }: ModelSetting,
  task: ModelTaskKey,
  pair: Pick<Pair, 'provider' | 'model'>,
  now: Date,
): { skipped: PairSkip | null; missing: NeedName[] } {
  const model = known.get(`${pair.provider}/${pair.model}`);
  if (model === undefined) return { skipped: 'no_such_model', missing: [] };
  const missing = missingFor(task, model.capabilities);
  const skip = (): PairSkip | null => {
    if (missing.length > 0) return 'needs_not_covered';
    if (!hasPrice(model.prices, dayOf(now), model.capabilities.embeddings)) return 'no_price';
    const state = providers.get(pair.provider)?.state;
    if (state === 'off') return 'provider_off';
    if (state === 'no_key') return 'no_key';
    if (state === 'marked_down') return 'provider_down';
    return isDown(pair) ? 'pair_down' : null;
  };
  return { skipped: skip(), missing };
}

interface Use {
  provider: string;
  today_micros: number;
  this_month_micros: number;
  calls_today: number;
}
interface Peak {
  provider: string;
  requests: number;
  requests_at: Date;
  input_tokens: number;
  input_tokens_at: Date;
  output_tokens: number;
  output_tokens_at: Date;
}

/** What was spent at each provider, on calls of every organization and of the platform itself. Days are UTC. */
async function readUse(ctx: ReadContext) {
  const { rows: use } = await sql<Use>`
    select provider, sum(cost_micros)::bigint as this_month_micros,
      coalesce(sum(cost_micros) filter (where created_at >= date_trunc('day', app.now(), 'UTC')), 0)::bigint
        as today_micros,
      (count(*) filter (where created_at >= date_trunc('day', app.now(), 'UTC')))::int as calls_today
    from model_calls where created_at >= date_trunc('month', app.now(), 'UTC') group by provider`.execute(
    ctx.trx,
  );
  const { rows: peaks } = await sql<Peak>`
    with minutes as (
      select provider, date_trunc('minute', created_at) as minute, count(*)::int as requests,
        sum(input_tokens + cache_read_tokens + cache_write_tokens)::bigint as input_tokens,
        sum(output_tokens + reasoning_tokens)::bigint as output_tokens
      from model_calls where created_at >= date_trunc('day', app.now(), 'UTC') group by 1, 2
    )
    select provider, max(requests) as requests, max(input_tokens) as input_tokens,
      max(output_tokens) as output_tokens,
      (array_agg(minute order by requests desc, minute))[1] as requests_at,
      (array_agg(minute order by input_tokens desc, minute))[1] as input_tokens_at,
      (array_agg(minute order by output_tokens desc, minute))[1] as output_tokens_at
    from minutes group by provider`.execute(ctx.trx);
  return {
    use: new Map(use.map((row) => [row.provider, row])),
    peaks: new Map(peaks.map((row) => [row.provider, row])),
  };
}

const budgetOf = (budget: number | null, spent: number) => ({
  budget_micros: budget,
  spent_micros: spent,
  left_micros: budget === null ? null : Math.max(0, budget - spent),
});

export interface ProviderTask {
  task: ModelTaskKey;
  /** Of the first pair of the provider on the route. */
  place: number;
  /** The route names no other provider. */
  is_alone: boolean;
}

/** The routes on which a provider stands, by its place there. */
function tasksOf(routes: readonly RouteRow[], provider: string): ProviderTask[] {
  return routes
    .flatMap(({ task, pairs }) => {
      const place = pairs.findIndex((pair) => pair.provider === provider);
      return place < 0 ? [] : [{ task, place, is_alone: pairs.every((pair) => pair.provider === provider) }];
    })
    .sort((a, b) => a.place - b.place);
}

/**
 * Every provider, with its state and its money. What a provider answered to a check that failed is its own
 * text, and goes to the `outside` of the answer.
 */
export async function readProviders(ctx: ReadContext, only?: string) {
  const { rows, setting } = await readAll(ctx);
  const { use, peaks } = await readUse(ctx);
  const routes = await activeRoutes(ctx);
  const own = await ownRoutes(ctx);
  const providers = rows.providers
    .filter((row) => only === undefined || row.key === only)
    .map((row): ProviderAnswer => {
      const key = rows.keys.get(row.key);
      const spent = use.get(row.key);
      const peak = peaks.get(row.key);
      const today = spent?.today_micros ?? 0;
      const month = spent?.this_month_micros ?? 0;
      const ofDay = budgetOf(row.day_budget_micros, today);
      const ofMonth = budgetOf(row.month_budget_micros, month);
      const left = [ofDay, ofMonth].flatMap(({ left_micros }) => (left_micros === null ? [] : [left_micros]));
      const models = [...setting.known.values()].filter((model) => model.provider === row.key);
      const tasks = tasksOf(routes, row.key);
      const ownTasks = tasksOf(own, row.key);
      const replaceBy = key === undefined ? null : new Date(key.set_at.getTime() + keyLastsMs);
      if (row.checked_at !== null && row.check_ok === false && row.check_detail) {
        ctx.outside({
          from: row.name,
          source: `The live check of ${row.key}`,
          read_at: row.checked_at,
          text: row.check_detail,
        });
      }
      return {
        id: row.id,
        provider: row.key,
        name: row.name,
        state: setting.providers.get(row.key)?.state ?? 'off',
        is_enabled: row.is_enabled,
        switched_off:
          row.disabled_at === null
            ? null
            : { at: row.disabled_at, by: row.disabled_by_email, reason: row.disabled_reason ?? '' },
        key:
          key === undefined || replaceBy === null
            ? null
            : {
                set_at: key.set_at,
                set_by: key.set_by,
                last_used_at: key.last_used_at,
                replace_by: replaceBy,
                is_due: replaceBy <= ctx.now,
              },
        check:
          row.checked_at === null
            ? null
            : { at: row.checked_at, ok: row.check_ok === true, ms: row.check_ms },
        budget: {
          day: ofDay,
          month: ofMonth,
          allowance_micros: row.allowance_micros,
          left_micros: left.length === 0 ? null : Math.min(...left),
        },
        today: {
          calls: spent?.calls_today ?? 0,
          requests: {
            allowed: row.requests_per_minute,
            peak: peak?.requests ?? 0,
            peak_at: peak?.requests_at ?? null,
          },
          input_tokens: {
            allowed: row.input_tokens_per_minute,
            peak: peak?.input_tokens ?? 0,
            peak_at: peak?.input_tokens_at ?? null,
          },
          output_tokens: {
            allowed: row.output_tokens_per_minute,
            peak: peak?.output_tokens ?? 0,
            peak_at: peak?.output_tokens_at ?? null,
          },
        },
        tiers: [...new Set(models.map((model) => model.tier as ModelTier))].sort(
          (a, b) => tierPlace(a) - tierPlace(b),
        ),
        routes: {
          first: tasks.filter(({ place }) => place === 0).length,
          later: tasks.filter(({ place }) => place > 0).length,
          alone: tasks.filter(({ is_alone }) => is_alone).length,
          own: ownTasks.length,
          own_alone: ownTasks.filter(({ is_alone }) => is_alone).length,
        },
        added_at: row.created_at,
      };
    });
  const second = routes.find(({ task }) => task === 'reviewer.second');
  const readers = new Set(
    (second?.pairs ?? [])
      .filter((pair) => skipOf(setting, 'reviewer.second', pair, ctx.now).skipped === null)
      .map((pair) => pair.provider),
  );
  return {
    providers,
    setting,
    tasksOf: (provider: string) => tasksOf(routes, provider),
    ownTasksOf: (provider: string) => tasksOf(own, provider),
    second_reader_can_run: readers.size > 1,
  };
}

/** One provider, for the answer of an operation that changed it. */
export async function readProvider(ctx: ReadContext, key: string): Promise<ProviderAnswer> {
  const found = (await readProviders(ctx, key)).providers[0];
  if (found === undefined) throw new Error(`${key} was not kept`);
  return found;
}
