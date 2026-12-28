/** Health metrics for model providers, routes, budgets, model spending, and paid reads (25 sections 9 and 11). */
import type { Database } from '@superseo/db';
import { sql } from 'kysely';
import { organizationIds } from '../context.ts';
import { formatLabels, type Gauge, toSeconds } from './format.ts';

const minuteMs = 60_000;
const hourMs = 3_600_000;
const tenMinutesMs = 10 * minuteMs;
const sevenDaysMs = 7 * 24 * hourMs;
const failuresThatMark = 5;
const downMs = minuteMs;
const failedOutcomes = new Set(['overloaded', 'timeout', 'auth', 'bad_request', 'rate_limited']);
const pairDownOutcomes = new Set(['overloaded', 'timeout', 'auth']);

export interface ModelNumbers {
  readonly calls_10m: readonly { readonly provider: string; readonly ok: number; readonly failed: number }[];
  readonly pairs_down: readonly { readonly provider: string; readonly count: number }[];
  readonly route_failing_ms: readonly { readonly task: string; readonly failing_ms: number }[];
  readonly tasks_last_hour: readonly {
    readonly task: string;
    readonly first: number;
    readonly fallback: number;
  }[];
  readonly budget_ratios: readonly {
    readonly org_id: string;
    readonly subject: string;
    readonly period: string;
    readonly ratio: number;
  }[];
  readonly platform_budget_ratios: readonly { readonly provider: string; readonly ratio: number }[];
  readonly cost_last_hour_micros: number;
  readonly cost_usual_hour_micros: number | null;
  readonly cost_month: readonly { readonly payer: string; readonly agent: string; readonly micros: number }[];
  readonly paid_reads_month: readonly { readonly provider: string; readonly micros: number }[];
}

interface RoutePair {
  readonly provider?: string;
  readonly model?: string;
}

/** Matches `packages/llm/src/health.ts`: 5 counted failures in 60s mark a pair down for 60s; auth marks provider. */
function countPairsDown(
  enabledProviders: readonly string[],
  calls: readonly { provider: string; model: string; outcome: string; created_at: Date }[],
  now: Date,
): { provider: string; count: number }[] {
  const nowMs = now.getTime();
  const failuresByPair = new Map<string, number[]>();
  const pairDownUntil = new Map<string, number>();
  const providerDownUntil = new Map<string, number>();
  const modelsByProvider = new Map<string, Set<string>>();

  for (const call of calls) {
    const models = modelsByProvider.get(call.provider) ?? new Set<string>();
    models.add(call.model);
    modelsByProvider.set(call.provider, models);
    if (!pairDownOutcomes.has(call.outcome)) continue;
    const at = call.created_at.getTime();
    if (call.outcome === 'auth') {
      providerDownUntil.set(call.provider, Math.max(providerDownUntil.get(call.provider) ?? 0, at + downMs));
    }
    const key = `${call.provider}\0${call.model}`;
    const recent = [...(failuresByPair.get(key) ?? []).filter((seen) => seen > at - minuteMs), at];
    if (recent.length < failuresThatMark) {
      failuresByPair.set(key, recent);
      continue;
    }
    failuresByPair.delete(key);
    pairDownUntil.set(key, Math.max(pairDownUntil.get(key) ?? 0, at + downMs));
  }

  return enabledProviders.map((provider) => {
    const models = modelsByProvider.get(provider);
    if (models === undefined || models.size === 0) return { provider, count: 0 };
    const wholeDown = (providerDownUntil.get(provider) ?? 0) > nowMs;
    let count = 0;
    for (const model of models) {
      if (wholeDown || (pairDownUntil.get(`${provider}\0${model}`) ?? 0) > nowMs) count += 1;
    }
    return { provider, count };
  });
}

function firstPairKeyOf(pairs: unknown): string | null {
  if (!Array.isArray(pairs) || pairs.length === 0) return null;
  const first = pairs[0] as RoutePair | undefined;
  if (first?.provider === undefined || first.model === undefined) return null;
  return `${first.provider}\0${first.model}`;
}

export async function readModelNumbers(
  { app, admin, system }: { readonly app: Database; readonly admin: Database; readonly system: Database },
  now: Date,
): Promise<ModelNumbers> {
  const tenAgo = new Date(now.getTime() - tenMinutesMs);
  const twoAgo = new Date(now.getTime() - 2 * minuteMs);
  const hourAgo = new Date(now.getTime() - hourMs);
  const currentHourStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours()),
  );
  const sevenDaysAgo = new Date(currentHourStart.getTime() - sevenDaysMs);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const [
    orgIds,
    providers,
    activeRoutes,
    calls10m,
    recentPairCalls,
    hourCalls,
    costHourResult,
    usualHourResult,
    costMonthResult,
    providerSpendResult,
  ] = await Promise.all([
    organizationIds(system),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        trx
          .selectFrom('ai_providers')
          .select(['key', 'is_enabled', 'day_budget_micros', 'month_budget_micros'])
          .orderBy('key')
          .execute(),
      { readOnly: true },
    ),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        trx
          .selectFrom('model_routes')
          .select(['task', 'pairs'])
          .where('active', '=', true)
          .where('org_id', 'is', null)
          .execute(),
      { readOnly: true },
    ),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        sql<{ provider: string; outcome: string; count: number }>`
          select provider, outcome, count(*)::integer as count
          from model_calls
          where not is_shadow and not is_batch
            and created_at > ${tenAgo} and created_at <= ${now}
          group by provider, outcome`.execute(trx),
      { readOnly: true },
    ),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        sql<{ provider: string; model: string; outcome: string; created_at: Date }>`
          select provider, model, outcome, created_at
          from model_calls
          where not is_shadow and not is_batch
            and created_at > ${twoAgo} and created_at <= ${now}
          order by created_at asc`.execute(trx),
      { readOnly: true },
    ),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        sql<{
          task: string;
          provider: string;
          model: string;
          outcome: string;
          attempt: number;
          created_at: Date;
        }>`
          select task, provider, model, outcome, attempt, created_at
          from model_calls
          where not is_shadow and not is_batch
            and created_at > ${hourAgo} and created_at <= ${now}
          order by created_at asc`.execute(trx),
      { readOnly: true },
    ),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        sql<{ micros: string }>`
          select coalesce(sum(cost_micros), 0)::bigint as micros
          from model_calls
          where created_at > ${hourAgo} and created_at <= ${now}`.execute(trx),
      { readOnly: true },
    ),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        sql<{ hours: number; mean_micros: number | null }>`
          with hourly as (
            select date_trunc('hour', created_at) as hour, sum(cost_micros)::float8 as micros
            from model_calls
            where created_at >= ${sevenDaysAgo} and created_at < ${currentHourStart}
            group by 1
          )
          select count(*)::integer as hours, avg(micros)::float8 as mean_micros
          from hourly`.execute(trx),
      { readOnly: true },
    ),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        sql<{ payer: string; agent: string; micros: string }>`
          select
            case when org_id is null then 'platform' else 'organization' end as payer,
            coalesce(nullif(agent_type, ''), 'none') as agent,
            sum(cost_micros)::bigint as micros
          from model_calls
          where created_at >= ${monthStart} and created_at <= ${now}
          group by 1, 2
          order by 1, 2`.execute(trx),
      { readOnly: true },
    ),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        sql<{ provider: string; day_micros: string; month_micros: string }>`
          select
            provider,
            coalesce(sum(cost_micros) filter (where created_at >= ${dayStart}), 0)::bigint as day_micros,
            coalesce(sum(cost_micros), 0)::bigint as month_micros
          from model_calls
          where org_id is null
            and created_at >= ${monthStart} and created_at <= ${now}
          group by provider`.execute(trx),
      { readOnly: true },
    ),
  ]);

  const enabledProviders = providers.filter((p) => p.is_enabled).map((p) => p.key);
  const callsByProvider = new Map<string, { provider: string; ok: number; failed: number }>(
    enabledProviders.map((provider) => [provider, { provider, ok: 0, failed: 0 }]),
  );
  for (const row of calls10m.rows) {
    const entry = callsByProvider.get(row.provider);
    if (entry === undefined) continue;
    if (row.outcome === 'ok') entry.ok += row.count;
    else if (failedOutcomes.has(row.outcome)) entry.failed += row.count;
  }

  const firstPairByTask = new Map(activeRoutes.map((route) => [route.task, firstPairKeyOf(route.pairs)]));
  const activeTasks = new Set(activeRoutes.map((route) => route.task));
  const taskOutcomes = new Map<
    string,
    { first: number; fallback: number; lastOk: boolean; failingSince: number | null }
  >();
  for (const call of hourCalls.rows) {
    const entry = taskOutcomes.get(call.task) ?? {
      first: 0,
      fallback: 0,
      lastOk: true,
      failingSince: null,
    };
    const at = call.created_at.getTime();
    if (call.outcome === 'ok') {
      const firstPair = firstPairByTask.get(call.task);
      const isFirst =
        firstPair !== null && firstPair !== undefined
          ? `${call.provider}\0${call.model}` === firstPair
          : call.attempt === 1;
      if (isFirst) entry.first += 1;
      else entry.fallback += 1;
      entry.lastOk = true;
      entry.failingSince = null;
    } else if (failedOutcomes.has(call.outcome)) {
      entry.lastOk = false;
      entry.failingSince ??= at;
    }
    taskOutcomes.set(call.task, entry);
  }

  const routeFailing = [...taskOutcomes.entries()]
    .filter(([task]) => activeTasks.has(task))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([task, state]) => ({
      task,
      failing_ms:
        state.lastOk || state.failingSince === null ? 0 : Math.max(0, now.getTime() - state.failingSince),
    }));

  const tasksLastHour = [...taskOutcomes.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([task, state]) => ({ task, first: state.first, fallback: state.fallback }));

  const spendByProvider = new Map(providerSpendResult.rows.map((row) => [row.provider, row]));
  const platformBudgetRatios: { provider: string; ratio: number }[] = [];
  for (const provider of providers) {
    const spend = spendByProvider.get(provider.key);
    const ratios: number[] = [];
    if (provider.day_budget_micros !== null) {
      const limit = Number(provider.day_budget_micros);
      const used = Number(spend?.day_micros ?? 0);
      ratios.push(limit === 0 ? (used > 0 ? 1 : 0) : used / limit);
    }
    if (provider.month_budget_micros !== null) {
      const limit = Number(provider.month_budget_micros);
      const used = Number(spend?.month_micros ?? 0);
      ratios.push(limit === 0 ? (used > 0 ? 1 : 0) : used / limit);
    }
    if (ratios.length > 0) {
      platformBudgetRatios.push({
        provider: provider.key,
        ratio: Math.round(Math.max(...ratios) * 10_000) / 10_000,
      });
    }
  }

  const budgetRatios: { org_id: string; subject: string; period: string; ratio: number }[] = [];
  const paidByProvider = new Map<string, number>();

  for (const orgId of orgIds) {
    const found = await app.transaction(
      { kind: 'job', app: 'app', orgId },
      async (trx) => {
        const [budgetsResult, paidResult] = await Promise.all([
          sql<{ subject: string; period: string; amount_micros: string; spent_micros: string }>`
            with own as (
              select b.*, case when b.subject = 'connection' then 'UTC' else o.time_zone end as zone
              from budgets b join organizations o on o.id = b.org_id
              where b.org_id = ${orgId}
            ), mine as (
              select own.*,
                date_trunc(period, ${now}::timestamptz at time zone zone) at time zone zone as starts
              from own
            )
            select b.subject, b.period, b.amount_micros,
              case when b.subject = 'connection'
                then case when n.quota#>>'{paid,month}' = to_char(b.starts at time zone 'UTC', 'YYYY-MM')
                  then coalesce((n.quota#>>'{paid,spent_micros}')::numeric::bigint, 0) else 0 end
                else (select coalesce(sum(m.cost_micros), 0)::bigint from model_calls m
                  where m.org_id = ${orgId} and m.created_at >= b.starts
                    and (b.subject <> 'product' or m.product_id = b.product_id)
                    and (b.subject <> 'campaign' or m.campaign_id = b.campaign_id)
                    and (b.subject <> 'agent' or m.run_id in (
                      select r.id from runs r where r.org_id = m.org_id and r.agent_id = b.agent_id)))
              end as spent_micros
            from mine b
            left join connections n on n.org_id = b.org_id and n.id = b.connection_id`.execute(trx),
          sql<{ provider: string; micros: string }>`
            select coalesce(c.provider, s.source) as provider, sum(r.cost_micros)::bigint as micros
            from collector_runs r
            join metric_sources s on s.org_id = r.org_id and s.id = r.metric_source_id
            left join connections c on c.org_id = s.org_id and c.id = s.connection_id
            where r.org_id = ${orgId}
              and r.cost_micros > 0
              and r.created_at >= ${monthStart} and r.created_at <= ${now}
            group by 1`.execute(trx),
        ]);
        return { budgets: budgetsResult.rows, paid: paidResult.rows };
      },
      { readOnly: true },
    );

    const maxByKey = new Map<string, { subject: string; period: string; ratio: number }>();
    for (const row of found.budgets) {
      const amount = Number(row.amount_micros);
      const spent = Number(row.spent_micros);
      const ratio = amount === 0 ? (spent > 0 ? 1 : 0) : spent / amount;
      const key = `${row.subject}\0${row.period}`;
      const existing = maxByKey.get(key);
      if (existing === undefined || ratio > existing.ratio) {
        maxByKey.set(key, { subject: row.subject, period: row.period, ratio });
      }
    }
    for (const entry of maxByKey.values()) {
      budgetRatios.push({
        org_id: orgId,
        subject: entry.subject,
        period: entry.period,
        ratio: Math.round(entry.ratio * 10_000) / 10_000,
      });
    }
    for (const row of found.paid) {
      paidByProvider.set(row.provider, (paidByProvider.get(row.provider) ?? 0) + Number(row.micros));
    }
  }

  const usual = usualHourResult.rows[0];
  return {
    calls_10m: [...callsByProvider.values()],
    pairs_down: countPairsDown(enabledProviders, recentPairCalls.rows, now),
    route_failing_ms: routeFailing,
    tasks_last_hour: tasksLastHour,
    budget_ratios: budgetRatios,
    platform_budget_ratios: platformBudgetRatios,
    cost_last_hour_micros: Number(costHourResult.rows[0]?.micros ?? 0),
    cost_usual_hour_micros:
      usual === undefined || usual.hours < 24 || usual.mean_micros === null
        ? null
        : Math.round(usual.mean_micros),
    cost_month: costMonthResult.rows.map((row) => ({
      payer: row.payer,
      agent: row.agent,
      micros: Number(row.micros),
    })),
    paid_reads_month: [...paidByProvider.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([provider, micros]) => ({ provider, micros })),
  };
}

export function renderModels(gauge: Gauge, models: ModelNumbers): void {
  gauge(
    'model_calls_10m',
    'Model calls in the last 10 minutes by enabled provider and outcome.',
    models.calls_10m.flatMap((row) => [
      [formatLabels({ provider: row.provider, outcome: 'ok' }), row.ok] as const,
      [formatLabels({ provider: row.provider, outcome: 'failed' }), row.failed] as const,
    ]),
  );
  gauge(
    'model_pairs_down',
    'Model pairs of an enabled provider marked down by the 5-in-a-minute rule.',
    models.pairs_down.map((row) => [formatLabels({ provider: row.provider }), row.count]),
  );
  gauge(
    'model_route_failing_seconds',
    'Seconds since the first failure on an active route called in the last hour with none answered since.',
    models.route_failing_ms.map((row) => [formatLabels({ task: row.task }), toSeconds(row.failing_ms)]),
  );
  gauge(
    'model_tasks_last_hour',
    'Answered model calls in the last hour by task and whether the first pair or a fallback served.',
    models.tasks_last_hour.flatMap((row) => [
      [formatLabels({ task: row.task, served_by: 'first' }), row.first] as const,
      [formatLabels({ task: row.task, served_by: 'fallback' }), row.fallback] as const,
    ]),
  );
  gauge(
    'budget_used_ratio',
    'Largest share spent of an organization budget in its current period.',
    models.budget_ratios.map((row) => [
      formatLabels({ organization: row.org_id, subject: row.subject, period: row.period }),
      row.ratio,
    ]),
  );
  gauge(
    'platform_budget_used_ratio',
    'Share spent of the platform budget at a provider in its current period.',
    models.platform_budget_ratios.map((row) => [formatLabels({ provider: row.provider }), row.ratio]),
  );
  gauge(
    'model_cost_last_hour_micros',
    'Cost of all model calls of the last hour in millionths of a dollar.',
    [['', models.cost_last_hour_micros]],
  );
  gauge(
    'model_cost_usual_hour_micros',
    'Mean hourly model cost over active hours in the previous 7 days.',
    models.cost_usual_hour_micros === null ? [] : [['', models.cost_usual_hour_micros]],
  );
  gauge(
    'model_cost_month_micros',
    'Cost of model calls since the first of the UTC month by payer and agent.',
    models.cost_month.map((row) => [formatLabels({ payer: row.payer, agent: row.agent }), row.micros]),
  );
  gauge(
    'paid_reads_month_micros',
    'Cost of paid reads since the first of the UTC month by provider.',
    models.paid_reads_month.map((row) => [formatLabels({ provider: row.provider }), row.micros]),
  );
}
