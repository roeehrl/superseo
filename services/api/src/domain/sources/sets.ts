/** Page sets: many pages of one template over one dataset. Chapter 09 section 5.2. */
import type { PageSets } from '@superseo/db';
import type { Selectable } from 'kysely';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { indexedInSql } from './pages.ts';

export type PageSet = Selectable<PageSets>;
const reviewer = (set: PageSet): ActorRef => ({
  by: set.pilot_reviewed_by,
  via: set.pilot_reviewed_via_login_id,
});

/** Page sets as every answer shows them. `source.page_set_update` answers with one. */
export async function showPageSets(ctx: ReadContext, sets: readonly PageSet[]) {
  if (sets.length === 0) return [];
  const counts = await ctx.trx
    .selectFrom('site_pages')
    .select((eb) => [
      'page_set_id',
      eb.fn.countAll<number>().as('total'),
      eb.fn.countAll<number>().filterWhere(indexedInSql).as('indexed'),
      eb.fn.countAll<number>().filterWhere('state', '=', 'retired').as('retired'),
    ])
    .where('org_id', '=', ctx.orgId)
    .where(
      'page_set_id',
      'in',
      sets.map(({ id }) => id),
    )
    .groupBy('page_set_id')
    .execute();
  const countOf = new Map(counts.map((row) => [row.page_set_id, row]));
  const named = await actorsOf(ctx, sets.map(reviewer));
  return sets.map((set) => {
    const count = countOf.get(set.id);
    return {
      id: set.id,
      product_id: set.product_id,
      name: set.name,
      dataset_source: set.dataset_source,
      required_fields: set.required_fields,
      completeness_min: Number(set.completeness_min),
      intent: set.intent,
      state: set.state as 'proposed' | 'pilot' | 'expanding' | 'frozen' | 'retired',
      kill_rule: set.kill_rule,
      pilot: {
        size: set.pilot_size,
        started_at: set.pilot_started_at,
        reviewed:
          set.pilot_reviewed_at === null
            ? null
            : { by: named(reviewer(set)), at: set.pilot_reviewed_at, review: set.pilot_review },
      },
      pages: {
        total: Number(count?.total ?? 0),
        indexed: Number(count?.indexed ?? 0),
        retired: Number(count?.retired ?? 0),
      },
      created_at: set.created_at,
    };
  });
}
