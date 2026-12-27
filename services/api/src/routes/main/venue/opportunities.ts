/** The conversations that were found, and what becomes of them. Chapter 13 section 5.1, screen `Opportunities`. */
import contracts from '@superseo/api-contract/ops/main/venue';
import { mainPart } from '../../../declare.ts';
import { findProduct } from '../../../domain/products/index.ts';
import {
  addConversation,
  dismissConversation,
  listOpportunities,
  queueActsOn,
  queueConversation,
  showOpportunity,
  showWhole,
  whyNotQueued,
} from '../../../domain/venues/index.ts';

export const opportunities = mainPart(contracts, {
  'venue.opportunity_list': {
    async run(ctx, input) {
      if (input.product_id !== undefined) await findProduct(ctx, input.product_id);
      return listOpportunities(ctx, input);
    },
  },

  'venue.opportunity_get': {
    async run(ctx, { opportunity_id }) {
      return showWhole(ctx, opportunity_id, await whyNotQueued(ctx, opportunity_id));
    },
  },

  'venue.opportunity_add': {
    async run(ctx, input) {
      return showOpportunity(ctx, await addConversation(ctx, input));
    },
  },

  'venue.opportunity_queue': {
    acts_on: queueActsOn,
    async run(ctx, input) {
      const task = await queueConversation(ctx, input);
      return { opportunity: await showOpportunity(ctx, input.opportunity_id), task };
    },
  },

  'venue.opportunity_dismiss': {
    async run(ctx, input) {
      const done = await dismissConversation(ctx, input);
      return { opportunity: await showOpportunity(ctx, input.opportunity_id), ...done };
    },
  },
});
