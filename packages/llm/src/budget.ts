/** Budgets: whether a call fits, and when one passes 80% and 100%. Chapters 22 section 16.7 and 23 section 16. */
import { type ModelTaskKey, modelTask, modelTaskDefaults } from '@superseo/api-contract/manifest/model-tasks';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { GenerateRequest } from './provider.ts';

/** The part of a budget at which the event and the notice are raised. */
export const warnsAt = 0.8;

/** An answer shorter than this is of use only where the caller said that it is all it wants. */
const leastAnswerTokens = 1_000;
/** An image is taken to be this large. Providers scale a bigger one down to about this. */
const imageTokens = 1_600;
/** Fewer characters to a token than English has, because other languages have fewer. */
const charactersToAToken = 3.5;

/** The size of a request, without asking the provider. It errs on the large side. */
export function estimateInput(
  request: Pick<GenerateRequest, 'system' | 'messages' | 'tools' | 'output'>,
): number {
  let characters = 0;
  let images = 0;
  for (const block of request.system) characters += block.text.length;
  for (const message of request.messages) {
    for (const part of message.parts) {
      if (part.type === 'text') characters += part.text.length;
      else if (part.type === 'image') images += 1;
      else if (part.type === 'tool_result') characters += part.output.length;
      else if (part.type === 'tool_call') characters += part.name.length + JSON.stringify(part.input).length;
      else characters += JSON.stringify(part.data).length;
    }
  }
  if (request.tools !== undefined) characters += JSON.stringify(request.tools).length;
  if (request.output !== undefined) characters += JSON.stringify(request.output).length;
  return Math.ceil(characters / charactersToAToken) + images * imageTokens;
}

/** The least room an answer needs to be worth asking for. A call whose budget holds less is not made. */
export const fewestOutput = (maxOutputTokens: number | undefined) =>
  Math.min(maxOutputTokens ?? leastAnswerTokens, leastAnswerTokens);
/** The room of an answer in a batch, where the caller set no limit. */
export const usualOutputTokens = 16_000;

/** Whose budgets a call counts against. */
export interface Spender {
  orgId: string;
  productId: string | null;
  campaignId: string | null;
  runId: string | null;
}

export type BudgetSubject = 'organization' | 'product' | 'campaign' | 'agent' | 'run';

export interface BudgetState {
  /** The row of `budgets`. Null for the budget of one run, a column of `runs`, and for the limit of the plan. */
  id: string | null;
  subject: BudgetSubject;
  period: 'day' | 'month' | 'run';
  amountMicros: number;
  spentMicros: number;
  /** The first day of the period in the organization's time zone. */
  periodStart: string | null;
  warnedPeriod: string | null;
  spentPeriod: string | null;
}

/** Each budget over this spender, with what was spent under it since its period began. */
export async function readBudgets(trx: Trx, spender: Spender): Promise<BudgetState[]> {
  const { rows } = await sql<{
    id: string;
    subject: BudgetSubject;
    period: 'day' | 'month';
    amount_micros: number;
    spent_micros: number;
    period_start: string;
    warned_period: string | null;
    spent_period: string | null;
  }>`
    with run as (
      select agent_id from runs where org_id = ${spender.orgId}::uuid and id = ${spender.runId}::uuid
    ), mine as (
      select b.id, b.subject, b.period, b.amount_micros, b.product_id, b.campaign_id, b.agent_id,
        b.warned_period, b.spent_period, o.time_zone,
        date_trunc(b.period, app.now() at time zone o.time_zone) as starts
      from budgets b join organizations o on o.id = b.org_id
      where b.org_id = ${spender.orgId}::uuid and (
        b.subject = 'organization'
        or (b.subject = 'product' and b.product_id = ${spender.productId}::uuid)
        or (b.subject = 'campaign' and b.campaign_id = ${spender.campaignId}::uuid)
        or (b.subject = 'agent' and b.agent_id = (select agent_id from run)))
    )
    select m.id, m.subject, m.period, m.amount_micros, m.starts::date as period_start,
      m.warned_period, m.spent_period,
      (select coalesce(sum(c.cost_micros), 0)::bigint from model_calls c
        where c.org_id = ${spender.orgId}::uuid and c.created_at >= m.starts at time zone m.time_zone
          and (m.subject <> 'product' or c.product_id = m.product_id)
          and (m.subject <> 'campaign' or c.campaign_id = m.campaign_id)
          and (m.subject <> 'agent' or c.run_id in (
            select r.id from runs r where r.org_id = c.org_id and r.agent_id = m.agent_id))
      ) as spent_micros
    from mine m`.execute(trx);
  const states: BudgetState[] = rows.map((row) => ({
    id: row.id,
    subject: row.subject,
    period: row.period,
    amountMicros: row.amount_micros,
    spentMicros: row.spent_micros,
    periodStart: row.period_start,
    warnedPeriod: row.warned_period,
    spentPeriod: row.spent_period,
  }));
  // The limit of the plan holds beside the organization's own budget. 18b section 5.2.
  const { rows: limits } = await sql<{ amount: string; spent: string; starts: string }>`
    with mine as (
      select o.time_zone, date_trunc('day', app.now() at time zone o.time_zone) as starts,
        (select l.value from plan_limits l
          where l.key = 'model_spend_day' and (l.org_id = o.id or (l.source = 'plan' and l.plan = o.plan))
          order by array_position(array['own', 'assigned', 'plan'], l.source) limit 1) as amount
      from organizations o where o.id = ${spender.orgId}::uuid
    )
    select m.amount, m.starts::date as starts,
      (select coalesce(sum(c.cost_micros), 0) from model_calls c
        where c.org_id = ${spender.orgId}::uuid and c.created_at >= m.starts at time zone m.time_zone) as spent
    from mine m where m.amount is not null`.execute(trx);
  for (const { amount, spent, starts } of limits) {
    states.push({
      id: null,
      subject: 'organization',
      period: 'day',
      amountMicros: Number(amount),
      spentMicros: Number(spent),
      periodStart: starts,
      warnedPeriod: null,
      spentPeriod: null,
    });
  }
  if (spender.runId !== null) {
    const run = await trx
      .selectFrom('runs')
      .select((row) => [
        'budget_micros',
        row
          .selectFrom('model_calls')
          .select((call) => sql<number>`coalesce(sum(${call.ref('cost_micros')}), 0)::bigint`.as('sum'))
          .where('org_id', '=', spender.orgId)
          .where('run_id', '=', spender.runId)
          .as('spent'),
      ])
      .where('org_id', '=', spender.orgId)
      .where('id', '=', spender.runId)
      .executeTakeFirst();
    if (run !== undefined) {
      states.push({
        id: null,
        subject: 'run',
        period: 'run',
        amountMicros: run.budget_micros,
        spentMicros: run.spent ?? 0,
        periodStart: null,
        warnedPeriod: null,
        spentPeriod: null,
      });
    }
  }
  return states;
}

/**
 * What a task may still spend under a budget. A part of the organization's day is kept for the tasks that
 * let a reply be sorted and a person's own text be checked when the rest is gone.
 */
export function leftFor(task: ModelTaskKey, budget: BudgetState): number {
  const kept = budget.subject === 'organization' && budget.period === 'day' && !modelTask(task).from_reserve;
  const amount = kept
    ? Math.floor(budget.amountMicros * (1 - modelTaskDefaults.reserve_share))
    : budget.amountMicros;
  return amount - budget.spentMicros;
}

/** The budget that leaves the least for a task. Null without a budget. */
export function tightest(
  task: ModelTaskKey,
  budgets: readonly BudgetState[],
): { budget: BudgetState; left: number } | null {
  const all = budgets.map((budget) => ({ budget, left: leftFor(task, budget) }));
  return all.sort((a, b) => a.left - b.left)[0] ?? null;
}

/** What a call may still cost, and what is said when that is not enough. */
export interface MoneyLeft {
  /** Infinity where no budget stands over it. */
  micros: number;
  refusal: string;
}
/** Even a call that costs nothing is not made on a spent budget. */
export const holds = (left: MoneyLeft, costMicros: number) => left.micros >= Math.max(1, costMicros);

/** The smallest share that is left, from 0 to 1. Null without a budget. */
export function shareLeft(budgets: readonly BudgetState[]): number | null {
  const shares = budgets.map((budget) =>
    budget.amountMicros === 0 ? 0 : Math.max(0, 1 - budget.spentMicros / budget.amountMicros),
  );
  return shares.length === 0 ? null : Math.min(...shares);
}

export interface BudgetCrossing {
  orgId: string;
  budgetId: string;
  subject: BudgetSubject;
  period: 'day' | 'month';
  periodStart: string;
  passed: 'warned' | 'spent';
  amountMicros: number;
  spentMicros: number;
}

/**
 * Marks the budgets that a new call took past 80% or 100%. Each is answered once in a period, however many
 * calls land at the same moment, because the row itself says whether it was raised.
 */
export async function markCrossings(
  trx: Trx,
  orgId: string,
  budgets: readonly BudgetState[],
): Promise<BudgetCrossing[]> {
  const crossings: BudgetCrossing[] = [];
  for (const budget of budgets) {
    const { id, period, periodStart } = budget;
    if (id === null || period === 'run' || periodStart === null) continue;
    const share = budget.amountMicros === 0 ? 1 : budget.spentMicros / budget.amountMicros;
    for (const [passed, column, at, marked] of [
      ['warned', 'warned_period', warnsAt, budget.warnedPeriod],
      ['spent', 'spent_period', 1, budget.spentPeriod],
    ] as const) {
      if (share < at || marked === periodStart) continue;
      const marks = await trx
        .updateTable('budgets')
        .set({ [column]: periodStart })
        .where('id', '=', id)
        .where((row) => row(column, 'is distinct from', periodStart))
        .executeTakeFirst();
      if (marks.numUpdatedRows === 0n) continue;
      crossings.push({
        orgId,
        budgetId: id,
        subject: budget.subject,
        period,
        periodStart,
        passed,
        amountMicros: budget.amountMicros,
        spentMicros: budget.spentMicros,
      });
    }
  }
  return crossings;
}

/**
 * What the platform itself may still spend at a provider, on every organization's calls and its own: the smaller
 * remainder of its day and its month, which are those of UTC. Null where no budget is set. It reads the calls of
 * every organization, so it runs on the admin app's handle.
 */
export async function providerLeft(trx: Trx, provider: string): Promise<number | null> {
  const { rows } = await sql<{ day: number | null; month: number | null; today: number; this_month: number }>`
    select p.day_budget_micros as day, p.month_budget_micros as month,
      coalesce(sum(c.cost_micros) filter (where c.created_at >= date_trunc('day', app.now(), 'UTC')), 0)::bigint
        as today,
      coalesce(sum(c.cost_micros), 0)::bigint as this_month
    from ai_providers p
      left join model_calls c on c.provider = p.key and c.created_at >= date_trunc('month', app.now(), 'UTC')
    where p.key = ${provider}
      and (p.day_budget_micros is not null or p.month_budget_micros is not null)
    group by p.id`.execute(trx);
  const [row] = rows;
  if (row === undefined) return null;
  return Math.min(
    row.day === null ? Infinity : row.day - row.today,
    row.month === null ? Infinity : row.month - row.this_month,
  );
}
