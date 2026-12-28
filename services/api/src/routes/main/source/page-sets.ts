/** The change of a page set. Chapter 09 section 5.2, chapter 21 section 25. */
import type { PageSetState } from '@superseo/api-contract/manifest/machines/page_set';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/source';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { type PageSet, showPageSets, workOn } from '../../../domain/sources/index.ts';

async function findSet(ctx: ReadContext, id: string, lock = false): Promise<PageSet> {
  let query = ctx.trx
    .selectFrom('page_sets')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const set = await query.executeTakeFirst();
  if (set === undefined) throw refuse.notFound('page set');
  ctx.inScope(set.product_id);
  return set;
}

const columns = [
  'name',
  'dataset_source',
  'required_fields',
  'completeness_min',
  'intent',
  'pilot_size',
  'kill_rule',
] as const;
/** What a planned set has from its first day. The kill rule is written before the first page (09 section 5.2). */
const needed = columns.filter((column) => column !== 'intent');

const isSame = (before: unknown, after: unknown): boolean =>
  typeof after === 'number' ? Number(before) === after : JSON.stringify(before) === JSON.stringify(after);

export default mainPart(contracts, {
  'source.page_set_update': {
    async acts_on(ctx, input) {
      if (input.page_set_id === undefined) return { product_id: input.product_id ?? null };
      const set = await findSet(ctx, input.page_set_id);
      return { product_id: set.product_id, record: { kind: 'page_set', id: set.id } };
    },
    async run(ctx, input) {
      const { page_set_id: id, product_id: productId, state, review } = input;
      if (review !== undefined && ctx.caller.kind === 'platform_agent') {
        throw refuse.role('member', 'A person reads ten pages of the pilot and says what they found.');
      }
      const given = Object.fromEntries(
        columns.flatMap((column) => (input[column] === undefined ? [] : [[column, input[column]]])),
      );
      let set: PageSet;
      const changed: string[] = [];
      if (id === undefined) {
        if (productId === undefined) {
          throw refuse.invalid('page_set_id', 'Give page_set_id, or product_id for a new set.');
        }
        await workOn(ctx, productId);
        const [missing] = needed.filter((column) => input[column] === undefined);
        if (missing !== undefined) throw refuse.invalid(missing, 'A new set needs it.');
        const {
          dataset_source = '',
          completeness_min = 1,
          pilot_size = 25,
          kill_rule = '',
          ...others
        } = input;
        set = await ctx.trx
          .insertInto('page_sets')
          .values({
            org_id: ctx.orgId,
            product_id: productId,
            name: others.name ?? '',
            dataset_source,
            required_fields: others.required_fields ?? [],
            completeness_min,
            intent: others.intent ?? '',
            pilot_size,
            kill_rule,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await ctx.created({ table: 'page_sets', id: set.id, state: 'proposed', product_id: productId });
        changed.push('created');
      } else {
        set = await findSet(ctx, id, true);
        if (productId !== undefined && productId !== set.product_id) {
          throw refuse.invalid('product_id', 'A set stays with its product.');
        }
        if (Object.keys(given).length === 0 && state === undefined && review === undefined) {
          throw refuse.invalid('state', 'Give a field to change, state or review.');
        }
        await workOn(ctx, set.product_id);
        if (set.state === 'retired' && state !== undefined && state !== 'retired') {
          throw refuse.state('retired', 'A set that was given up does not come back. Plan a new one.');
        }
        const before: Record<string, unknown> = { ...set };
        const fields = Object.entries(given).filter(([column, value]) => !isSame(before[column], value));
        if (fields.length > 0) {
          if (set.state === 'retired') throw refuse.state('retired', 'It is not changed any more.');
          await ctx.trx
            .updateTable('page_sets')
            .set(Object.fromEntries(fields))
            .where('org_id', '=', ctx.orgId)
            .where('id', '=', set.id)
            .execute();
          changed.push(...fields.map(([column]) => column));
        }
      }
      ctx.record({ kind: 'page_set', id: set.id, name: input.name ?? set.name, product_id: set.product_id });

      // What was read before the set was frozen is no answer to why it was frozen (09 section 11).
      const isReviewed =
        set.pilot_reviewed_at !== null && (set.frozen_at === null || set.pilot_reviewed_at > set.frozen_at);
      if (review !== undefined && !(isReviewed && set.pilot_review === review)) {
        if (set.state !== 'pilot' && set.state !== 'frozen') {
          throw refuse.state(set.state, 'A review is of a pilot whose pages are out.');
        }
        await ctx.trx
          .updateTable('page_sets')
          .set({
            pilot_review: review,
            pilot_reviewed_at: ctx.now,
            pilot_reviewed_by: ctx.who.membership_id,
            pilot_reviewed_via_login_id: ctx.who.login_id,
          })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', set.id)
          .execute();
        changed.push('review');
      }
      if (state !== undefined && state !== set.state) {
        if (state === 'expanding' && !isReviewed && review === undefined) {
          throw refuse.state(
            set.state,
            'Read ten of its pages and record the review first.',
            'source.page_set_update',
          );
        }
        const from = set.state as PageSetState;
        const set_ = {
          ...(state === 'pilot' ? { pilot_started_at: ctx.now } : {}),
          ...(state === 'frozen' ? { frozen_at: ctx.now } : {}),
        };
        await ctx.transition({ table: 'page_sets', id: set.id, from: [from], to: state, set: set_ });
        changed.push('state');
        ctx.audit({ details: { from, to: state } });
      }
      if (changed.length === 0) ctx.unchanged();
      else ctx.audit({ details: { changed } });
      const [shown] = await showPageSets(ctx, [await findSet(ctx, set.id)]);
      if (shown === undefined) throw refuse.notFound('page set');
      return shown;
    },
  },
});
