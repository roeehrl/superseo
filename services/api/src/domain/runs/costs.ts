/** What a run has cost so far, for the texts and the sequences that it wrote. Chapter 22 section 16.7. */
import type { ReadContext } from '../../context.ts';

/** The cost of each of these runs, in millionths of a dollar. One that is not kept any more is not in it. */
export async function costsOf(
  ctx: ReadContext,
  runIds: readonly (string | null)[],
): Promise<ReadonlyMap<string, number>> {
  const ids = [...new Set(runIds.filter((id) => id !== null))];
  if (ids.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('runs')
    .select(['id', 'spent_micros'])
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', ids)
    .execute();
  return new Map(rows.map(({ id, spent_micros }) => [id, Number(spent_micros)]));
}
