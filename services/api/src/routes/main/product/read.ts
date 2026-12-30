/** Products as they stand: the list, one of them with its readings, its profile and its drawings. */

import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/product';
import { mainPart } from '../../../declare.ts';
import { windowOf } from '../../../domain/metrics/window.ts';
import {
  askedWindow,
  drawDiagram,
  findProduct,
  firstReadingOn,
  isAnswered,
  namesOfProfiles,
  proposedNow,
  questionsOf,
  readSurfaces,
  roseOf,
  showProduct,
  showProfile,
  showQuestion,
  showRows,
  showVersion,
  versionsOf,
} from '../../../domain/products/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

export const read = mainPart(contracts, {
  'product.list': {
    async run(ctx, input) {
      const { states, key } = input;
      const rows = await ctx.trx
        .selectFrom('products')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .$if(ctx.productId !== null, (query) => query.where('id', '=', ctx.productId ?? ''))
        .$if(states === undefined, (query) => query.where('state', '<>', 'archived'))
        .$if(states !== undefined, (query) => query.where('state', 'in', states ?? []))
        .$if(key !== undefined, (query) => query.where('key', '=', key ?? ''))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return { ...page, items: await showRows(ctx, page.items) };
    },
  },

  'product.get': {
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id);
      const window = askedWindow(input.window);
      const { days } = await windowOf(ctx, window);
      const rose = await roseOf(ctx, product);
      return {
        ...(await showProduct(ctx, product)),
        window: days,
        readings: await readSurfaces(ctx, rose, window),
        first_reading_on: await firstReadingOn(ctx, rose, days),
      };
    },
  },

  'product.diagram_get': {
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id);
      ctx.show({ diagram: input.diagram, ...(input.node === undefined ? {} : { node: input.node }) });
      return drawDiagram(ctx, product, { ...input, window: askedWindow(input.window) });
    },
  },

  'product.profile_get': {
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id);
      const versions = await versionsOf(ctx.trx, ctx.orgId, product.id);
      const [newest] = versions;
      const wanted =
        input.version === undefined ? newest : versions.find(({ version }) => version === input.version);
      if (input.version !== undefined && wanted === undefined)
        throw refuse.notFound('version of the profile');
      const named = await namesOfProfiles(ctx, versions);
      const proposed = await proposedNow(ctx, product, newest);
      return {
        product_id: product.id,
        product_state: product.state as 'registered',
        note_for_learner: product.note_for_learner,
        profile: wanted === undefined ? null : showProfile(ctx, wanted, named),
        one_line: wanted === undefined || wanted.one_line === '' ? null : wanted.one_line,
        versions: versions.map((row) => showVersion(row, named)),
        open_questions:
          newest === undefined
            ? []
            : questionsOf(newest)
                .filter((question) => !isAnswered(question))
                .map((question) => showQuestion(question, ctx.now, named)),
        answered_questions:
          newest === undefined
            ? []
            : questionsOf(newest)
                .filter((question) => isAnswered(question))
                .map((question) => showQuestion(question, ctx.now, named)),
        proposed: {
          facts: proposed.facts.length,
          never_say: proposed.never_say.length,
          audiences: proposed.audiences.length,
          fingerprint: proposed.fingerprint,
        },
      };
    },
  },
});
