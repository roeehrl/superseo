/**
 * The budget of a run: the smallest of the type's default, what the parent passed and what is left today at every
 * level. Chapter 22 section 1.6. The model layer holds each call to it before it is made.
 */
import {
  type AgentTypeKey,
  agentType,
  orchestratorDayBudgetMicros,
} from '@superseo/api-contract/manifest/agents';
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import type { Trx } from '@superseo/db';
import { leftFor, readBudgets } from '@superseo/llm';
import { sql } from 'kysely';

export interface BudgetFor {
  readonly orgId: string;
  readonly productId: string | null;
  readonly campaignId: string | null;
  readonly agentId: string | null;
  /** The type whose default and whose model tasks count. */
  readonly type: AgentTypeKey;
  readonly task: ModelTaskKey;
  readonly passedMicros: number | null;
}

/**
 * What a parent may pass to a child: what it has left itself (23 section 16). 22 section 1.6 also gives some
 * subagents a budget that no turn of a supervisor holds, such as $1.50 for a Learner under a turn of $0.25, and
 * charges a child to its own run and not to its parent's. For those the limit is what the product, the campaign
 * and the organization have left today, which `budgetFor` holds every run to.
 */
export function leftOfParent(
  parent: { readonly base: AgentTypeKey; readonly budgetMicros: number; readonly spentMicros: number },
  child: AgentTypeKey,
): number | null {
  if (agentType(child).budget.budget_micros > agentType(parent.base).budget.budget_micros) return null;
  return Math.max(0, parent.budgetMicros - parent.spentMicros);
}

/** What all runs of the Orchestrator cost since midnight in the organization's time zone. */
async function orchestratorSpentToday(trx: Trx, orgId: string): Promise<number> {
  const { rows } = await sql<{ spent: number }>`
    select coalesce(sum(c.cost_micros), 0)::bigint as spent
    from model_calls c join organizations o on o.id = c.org_id
    where c.org_id = ${orgId}::uuid and c.agent_type = 'orchestrator'
      and c.created_at >= date_trunc('day', app.now() at time zone o.time_zone) at time zone o.time_zone`.execute(
    trx,
  );
  return Number(rows[0]?.spent ?? 0);
}

/** What is left today of the agent's own budgets, which are found by the agent and not by a run. */
async function agentLeft(trx: Trx, orgId: string, agentId: string): Promise<number[]> {
  const { rows } = await sql<{ left: number }>`
    select (b.amount_micros - coalesce((
      select sum(c.cost_micros) from model_calls c join runs r on r.id = c.run_id and r.org_id = c.org_id
      where c.org_id = b.org_id and r.agent_id = b.agent_id
        and c.created_at >= date_trunc(b.period, app.now() at time zone o.time_zone) at time zone o.time_zone
    ), 0))::bigint as left
    from budgets b join organizations o on o.id = b.org_id
    where b.org_id = ${orgId}::uuid and b.subject = 'agent' and b.agent_id = ${agentId}::uuid`.execute(trx);
  return rows.map(({ left }) => Number(left));
}

export async function budgetFor(trx: Trx, asked: BudgetFor): Promise<number> {
  const { orgId, productId, campaignId, agentId, type, task, passedMicros } = asked;
  const levels = await readBudgets(trx, { orgId, productId, campaignId, runId: null });
  const agentLimits = agentId === null ? [] : await agentLeft(trx, orgId, agentId);
  const hasConfiguredBudget = levels.some((level) => level.id !== null) || agentLimits.length > 0;
  const amounts = [
    ...(hasConfiguredBudget
      ? passedMicros === null
        ? []
        : [passedMicros]
      : [agentType(type).budget.budget_micros, ...(passedMicros === null ? [] : [passedMicros])]),
    ...levels.map((level) => leftFor(task, level)),
    ...agentLimits,
    ...(!hasConfiguredBudget && type === 'orchestrator'
      ? [orchestratorDayBudgetMicros - (await orchestratorSpentToday(trx, orgId))]
      : []),
  ];
  return Math.max(0, Math.floor(Math.min(...amounts)));
}
