/** Proposed changes to a campaign. Chapter 15 section 12.3, chapter 21 section 19. */
import contracts from '@superseo/api-contract/ops/main/revision';
import { sql } from 'kysely';
import { mainRoutes } from '../../declare.ts';
import {
  acceptRevision,
  discussRevision,
  findRevision,
  proposeRevision,
  rejectRevision,
  restsOn,
  showRevisionFull,
  showRevisions,
} from '../../domain/planning/index.ts';
import { findProduct } from '../../domain/products/index.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'revision.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      const { campaign_id, reading_id, insight_id, states } = input;
      const rows = await ctx.trx
        .selectFrom('revisions')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .$if(productId !== null, (query) => query.where('product_id', '=', productId ?? ''))
        .$if(campaign_id !== undefined, (query) => query.where('campaign_id', '=', campaign_id ?? ''))
        .$if(reading_id !== undefined, (query) => query.where('reading_id', '=', reading_id ?? ''))
        .$if(insight_id !== undefined, (query) =>
          query.where(sql<boolean>`${insight_id ?? ''}::uuid = any(insight_ids)`),
        )
        .$if(states !== undefined, (query) => query.where('state', 'in', states ?? []))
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
      const evidence = await restsOn(ctx, page.items);
      const items = await showRevisions(ctx, page.items);
      return {
        ...page,
        items: items.map((one) => ({ ...one, rests_on: evidence.get(String(one.id)) ?? [] })),
      };
    },
  },

  'revision.get': {
    async run(ctx, input) {
      const { id, product_id } = await findRevision(ctx, input.revision_id);
      await findProduct(ctx, product_id);
      return showRevisionFull(ctx, id);
    },
  },

  'revision.propose': {
    async run(ctx, input) {
      return showRevisionFull(ctx, await proposeRevision(ctx, input));
    },
  },

  'revision.accept': {
    async run(ctx, input) {
      const id = input.revision_id ?? input.id ?? '';
      await acceptRevision(ctx, id);
      return showRevisionFull(ctx, id);
    },
  },

  'revision.reject': {
    async run(ctx, { revision_id, reason }) {
      await rejectRevision(ctx, revision_id, reason);
      return showRevisionFull(ctx, revision_id);
    },
  },

  'revision.discuss': {
    async run(ctx, { revision_id }) {
      const thread_id = await discussRevision(ctx, revision_id);
      return { ...(await showRevisionFull(ctx, revision_id)), thread_id };
    },
  },
});
