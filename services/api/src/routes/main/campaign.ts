/** Campaigns: one product, one audience. Chapter 07 section 2, chapter 21 section 5. */
import contracts from '@superseo/api-contract/ops/main/campaign';
import { mainRoutes } from '../../declare.ts';
import {
  confirmCampaign,
  discardCampaign,
  discardWords,
  findCampaign,
  finishCampaign,
  pauseCampaign,
  resumeCampaign,
  saveCampaign,
  showCampaignFull,
  showCampaigns,
} from '../../domain/planning/index.ts';
import { findProduct } from '../../domain/products/index.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'campaign.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      const { audience_id, states } = input;
      const rows = await ctx.trx
        .selectFrom('campaigns')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .$if(productId !== null, (query) => query.where('product_id', '=', productId ?? ''))
        .$if(audience_id !== undefined, (query) => query.where('audience_id', '=', audience_id ?? ''))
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
      return { ...page, items: await showCampaigns(ctx, page.items) };
    },
  },

  'campaign.get': {
    async run(ctx, input) {
      const { id, product_id } = await findCampaign(ctx, input.campaign_id);
      await findProduct(ctx, product_id);
      return showCampaignFull(ctx, id);
    },
  },

  'campaign.save': {
    async run(ctx, input) {
      return showCampaignFull(ctx, await saveCampaign(ctx, input));
    },
  },

  'campaign.confirm': {
    async run(ctx, input) {
      const id = input.campaign_id ?? input.id ?? '';
      await confirmCampaign(ctx, id);
      return showCampaignFull(ctx, id);
    },
  },

  'campaign.pause': {
    async run(ctx, { campaign_id }) {
      const held = await pauseCampaign(ctx, campaign_id);
      return { ...(await showCampaignFull(ctx, campaign_id)), held };
    },
  },

  'campaign.resume': {
    async run(ctx, { campaign_id }) {
      const released = await resumeCampaign(ctx, campaign_id);
      return { ...(await showCampaignFull(ctx, campaign_id)), released };
    },
  },

  'campaign.finish': {
    async run(ctx, { campaign_id }) {
      await finishCampaign(ctx, campaign_id);
      return showCampaignFull(ctx, campaign_id);
    },
  },

  'campaign.discard': {
    would: async (ctx, input) => ({ what: await discardWords(ctx, input) }),
    async run(ctx, input) {
      await discardCampaign(ctx, input);
      return showCampaignFull(ctx, input.campaign_id);
    },
  },
});
