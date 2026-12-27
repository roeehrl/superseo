import contracts from '@superseo/api-contract/ops/main/store';
import { mainPart } from '../../../declare.ts';
import { findProduct } from '../../../domain/products/index.ts';
import { readReviews, replyLimits, showReview } from '../../../domain/stores/index.ts';
import { readCursor, toPage } from '../../../page.ts';

export default mainPart(contracts, {
  'store.review_list': {
    async run(ctx, { cursor, limit, ...filter }) {
      await findProduct(ctx, filter.product_id);
      if (filter.store !== undefined) ctx.show({ store: filter.store });
      const rows = await readReviews(ctx, filter, { after: readCursor(cursor), limit });
      const limits = await replyLimits(ctx, rows);
      return toPage(
        rows,
        limit,
        (row) => [row.written_at, row.id],
        (row) => showReview(ctx, row, limits),
      );
    },
  },
});
