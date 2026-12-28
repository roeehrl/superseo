/**
 * What a trial costs, kept while it runs: on its own row, from which the next try reads what is left of its ceiling,
 * and as a row of the ledger for each call. So every budget and every sum of what models cost has it. Chapter 10
 * section 4.5, chapter 22 section 16.7.
 */
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import { type KnownModels, readBudgets } from '@superseo/llm';
import { markCrossings } from '../../../../packages/llm/src/budget.ts';
import type { JobContext } from '../context.ts';
import type { TrialCall, TrialWork } from './trial-machine.ts';

/** The agent is started by its adapter, so no model task has its calls: the ledger names the job. */
const task: JobKind = 'trial.run';

interface Payer {
  readonly org_id: string;
  readonly product_id: string;
  readonly trial_id: string;
  readonly run_id: string | null;
  /** Whose key the agent uses, as the providers are named. */
  readonly provider: string;
  /** What earlier tries of this trial cost. */
  readonly before: number;
  readonly models: KnownModels;
}

/** What the organization may still spend on a trial of this product. */
export async function moneyLeft(ctx: JobContext, org_id: string, product_id: string): Promise<number> {
  const budgets = await ctx.inOrg(org_id, ({ trx }) =>
    readBudgets(trx, { orgId: org_id, productId: product_id, campaignId: null, runId: null }),
  );
  return Math.min(
    Number.POSITIVE_INFINITY,
    ...budgets.map(({ amountMicros, spentMicros }) => amountMicros - spentMicros),
  );
}

export function keepSpending(ctx: JobContext, payer: Payer): TrialWork['spending'] {
  const { org_id, product_id, trial_id, run_id, provider, before, models } = payer;
  const rowOf = ({ at, model, usage, cost_micros, ms, is_whole }: TrialCall) => ({
    id: ctx.ids.next(),
    created_at: at,
    org_id,
    product_id,
    run_id,
    task,
    provider,
    model: model === '' ? provider : model,
    tier: models.get(`${provider}/${model}`)?.tier ?? null,
    input_tokens: usage.input,
    output_tokens: usage.output,
    cache_read_tokens: usage.cacheRead,
    cache_write_tokens: usage.cacheWrite,
    reasoning_tokens: usage.reasoning,
    cost_micros,
    duration_ms: Math.max(0, Math.round(ms)),
    outcome: is_whole ? 'ok' : 'cancelled',
  });
  return (micros, calls) =>
    ctx.inOrg(org_id, async (call) => {
      const { trx } = call;
      await trx
        .updateTable('agent_trials')
        .set({ cost_micros: before + micros })
        .where('org_id', '=', org_id)
        .where('id', '=', trial_id)
        .where('finished_at', 'is', null)
        .execute();
      if (calls.length === 0) return;
      await trx.insertInto('model_calls').values(calls.map(rowOf)).execute();
      const budgets = await readBudgets(trx, {
        orgId: org_id,
        productId: product_id,
        campaignId: null,
        runId: null,
      });
      for (const crossing of await markCrossings(trx, org_id, budgets)) {
        await call.emit({
          name: crossing.passed === 'warned' ? 'budget.warned' : 'budget.spent',
          record: { kind: 'budget', id: crossing.budgetId },
          product_id: crossing.subject === 'product' ? product_id : null,
          params: {
            subject: crossing.subject,
            period: crossing.period,
            period_start: crossing.periodStart,
            amount_micros: crossing.amountMicros,
            spent_micros: crossing.spentMicros,
          },
        });
      }
    });
}
