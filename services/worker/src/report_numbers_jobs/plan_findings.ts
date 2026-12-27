/**
 * A finding that failed asks for its plan item. Chapter 11 section 2 row 4: a product above a gate gets a plan item saying
 * that no listing work will help until it is fixed. The Planner is started as `plan.replan` does it, with the open
 * findings of the product, once for each time that a check begins to fail and once more when it goes from near the gate
 * to above it. Where nothing can be planned today, as while the Planner is at work or the budget is spent, the run of the
 * next day asks again. A finding that a person dismissed asks for nothing.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import type { CollectorRun } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { putSettings } from '../search_numbers_jobs/rows.ts';
import type { Payload } from './run_row.ts';
import type { Check } from './store_findings.ts';

const failures = z.enum(['warn', 'fail']);
type Failure = z.infer<typeof failures>;
/** What the Planner was told of each check: in `metric_sources.settings.planned`. */
const plannedSchema = z.record(z.string(), failures);

type At = Pick<PortCall<Trx>, 'trx' | 'orgId'>;

const settingsOf = async ({ trx, orgId }: At, id: string) => {
  const source = await trx
    .selectFrom('metric_sources')
    .select(['product_id', 'target', 'settings'])
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (source === undefined) return null;
  const { planned } = source.settings as { planned?: unknown };
  return { ...source, planned: plannedSchema.catch({}).parse(planned ?? {}) };
};

const findingsOf = (
  { trx, orgId }: At,
  productId: string,
  { checks, address }: { readonly checks: readonly Check[]; readonly address: string },
) =>
  trx
    .selectFrom('audit_findings')
    .select(['check', 'result', 'state'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('check', 'in', [...checks])
    .where('template', '=', address)
    .execute();

/** A check that passes again is forgotten, so that its next failure is planned for. In the transaction of the run. */
export async function unplan(
  call: PortCall<Trx>,
  { source, product_id }: CollectorRun,
  of: { readonly checks: readonly Check[]; readonly address: string },
): Promise<void> {
  const held = await settingsOf(call, source.id);
  if (held === null) return;
  const passed = (await findingsOf(call, product_id, of)).flatMap(({ check, result }) =>
    result === 'pass' ? [check] : [],
  );
  const left = Object.entries(held.planned).filter(([check]) => !passed.includes(check));
  if (left.length === Object.keys(held.planned).length) return;
  await putSettings(call, source.id, { planned: Object.fromEntries(left) });
}

/** After the run, in transactions of its own: a refusal of the Planner undoes nothing of what was read. */
export async function planFindings(
  ctx: JobContext,
  { org_id, metric_source_id }: Payload,
  {
    checks,
    addressOf,
  }: { readonly checks: readonly Check[]; readonly addressOf: (target: string) => string },
): Promise<void> {
  const asked = await ctx.inOrg(org_id, async (call) => {
    const source = await settingsOf(call, metric_source_id);
    if (source === null) return null;
    const { product_id, planned } = source;
    const found = await findingsOf(call, product_id, { checks, address: addressOf(source.target) });
    const fresh = found.flatMap(({ check, result, state }): [string, Failure][] => {
      if (state !== 'open' && state !== 'task_queued') return [];
      const failure = failures.safeParse(result);
      if (!failure.success) return [];
      const before = planned[check];
      const isTold = before === failure.data || before === 'fail';
      return isTold ? [] : [[check, failure.data]];
    });
    return fresh.length === 0 ? null : { product_id, planned, fresh };
  });
  if (asked === null) return;
  const { product_id, planned, fresh } = asked;
  // The same try of the same day finds what the one before it started.
  const key = `${metric_source_id}:${ctx.now.toISOString().slice(0, 10)}:${fresh.flat().join(':')}`;
  const answer = await ctx.routes.asSystem({ org_id, kind: ctx.kind, key }, 'plan.replan', { product_id });
  // A Planner that was at work already was told what was open before this.
  if (answer.status !== 'ok' || answer.data.was_running) {
    ctx.log.info({ org_id, product_id, answer: answer.status }, 'A finding waits for the Planner');
    return;
  }
  await ctx.inOrg(org_id, (call) =>
    putSettings(call, metric_source_id, { planned: { ...planned, ...Object.fromEntries(fresh) } }),
  );
}
