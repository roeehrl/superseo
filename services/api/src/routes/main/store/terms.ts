import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/store';
import { json } from '@superseo/db';
import type { WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/index.ts';
import {
  findTerm,
  type ListingSource,
  listingSources,
  pickSource,
  showTerms,
  type Term,
  termText,
} from '../../../domain/stores/index.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** The days of readings that the answer of a change shows, as many as the list does when nobody says. */
const shownDays = 90;

const about = (term: Term) => ({
  kind: 'tracked_query',
  id: term.id,
  name: term.text,
  product_id: term.product_id,
});

interface Added {
  readonly text: string;
  readonly setting: Readonly<Record<string, string>>;
}

/** The term is there once for one listing and setting. One that was removed comes back with its readings. */
async function addTerm(ctx: WriteContext, source: ListingSource, { text, setting }: Added): Promise<Term> {
  const there = await ctx.trx
    .selectFrom('tracked_queries')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', source.product_id)
    .where('source_id', '=', source.id)
    .where('engine', '=', source.store)
    .where('text', '=', text)
    .where('setting', '=', json(setting))
    .orderBy('state')
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (there?.state === 'active') {
    ctx.unchanged();
    return there;
  }
  const added = { added_by: ctx.who.membership_id, added_via_login_id: ctx.who.login_id };
  const term =
    there === undefined
      ? await ctx.trx
          .insertInto('tracked_queries')
          .values({
            id: ctx.ids.next(),
            org_id: ctx.orgId,
            product_id: source.product_id,
            source_id: source.id,
            engine: source.store,
            text,
            setting: json(setting),
            ...added,
          })
          .returningAll()
          .executeTakeFirstOrThrow()
      : await ctx.trx
          .updateTable('tracked_queries')
          .set({
            state: 'active',
            removed_at: null,
            removed_by: null,
            removed_via_login_id: null,
            ...added,
          })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', there.id)
          .returningAll()
          .executeTakeFirstOrThrow();
  ctx.record(about(term));
  return term;
}

async function removeTerm(ctx: WriteContext, term: Term): Promise<Term> {
  if (term.state === 'removed') {
    ctx.unchanged();
    return term;
  }
  const removed = await ctx.trx
    .updateTable('tracked_queries')
    .set({
      state: 'removed',
      removed_at: ctx.now,
      removed_by: ctx.who.membership_id,
      removed_via_login_id: ctx.who.login_id,
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', term.id)
    .returningAll()
    .executeTakeFirstOrThrow();
  ctx.record(about(removed));
  return removed;
}

async function answer(ctx: WriteContext, term: Term) {
  ctx.show({ store: term.engine });
  const [shown] = await showTerms(ctx, [term], shownDays);
  if (shown === undefined) throw new Error('One term is shown for one term');
  return shown;
}

export default mainPart(contracts, {
  'store.keyword_list': {
    async run(ctx, input) {
      const { product_id, store, source_id, limit } = input;
      await findProduct(ctx, product_id);
      await mustBeThere(ctx, { product_source_id: source_id });
      if (store !== undefined) ctx.show({ store });
      const rows = await ctx.trx
        .selectFrom('tracked_queries')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where('product_id', '=', product_id)
        .where('source_id', 'is not', null)
        .where('state', '=', input.state)
        .$if(store !== undefined, (query) => query.where('engine', '=', store ?? ''))
        .$if(source_id !== undefined, (query) => query.where('source_id', '=', source_id ?? ''))
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      const shown = new Map(
        (await showTerms(ctx, rows.slice(0, limit), input.days)).map((term) => [term.id, term] as const),
      );
      return toPage(
        rows,
        limit,
        (row) => [row.created_at, row.id],
        ({ id }) => {
          const term = shown.get(id);
          if (term === undefined) throw new Error(`The term ${id} of the page was not shown`);
          return term;
        },
      );
    },
  },

  'store.keyword_save': {
    async run(ctx, input) {
      const { product_id, store, text, source_id } = input;
      // The lock keeps two calls from adding one term twice.
      mustBeInUse(await findProduct(ctx, product_id, true));
      if (input.action === 'remove') {
        if (input.term_id === undefined) throw refuse.invalid('term_id', 'Name the term to remove.');
        return answer(ctx, await removeTerm(ctx, await findTerm(ctx, input.term_id, product_id)));
      }
      if (input.term_id !== undefined) {
        throw refuse.invalid('term_id', 'A term is added by its text, with its store.');
      }
      if (store === undefined) throw refuse.invalid('store', 'Name the store in which it is searched.');
      if (text === undefined) throw refuse.invalid('text', 'Give the words that a person types.');
      const source = pickSource(await listingSources(ctx, { product_id, store }), source_id);
      const setting = {
        country: (input.country ?? source.storefront ?? 'us').toLowerCase(),
        ...(input.language === undefined ? {} : { language: input.language }),
        ...(input.device === undefined ? {} : { device: input.device }),
      };
      return answer(ctx, await addTerm(ctx, source, { text: termText(text), setting }));
    },
  },
});
