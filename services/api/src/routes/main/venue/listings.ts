/** Where the product stands in directories, registries and lists. Chapter 10 section 5.4, screen `AnswerSources`. */
import contracts from '@superseo/api-contract/ops/main/venue';
import { mainPart } from '../../../declare.ts';
import { gatesInPlaces, placeKey } from '../../../domain/planning/index.ts';
import { findProduct } from '../../../domain/products/index.ts';
import { askToCheck, listListings, rulesOf, showListing } from '../../../domain/venues/index.ts';

export const listings = mainPart(contracts, {
  'venue.listing_list': {
    async run(ctx, input) {
      if (input.product_id !== undefined) await findProduct(ctx, input.product_id);
      const page = await listListings(ctx, input);
      const places = page.items.map(({ product_id, venue }) => ({ product_id, venue_id: venue.id }));
      const gates = await gatesInPlaces(ctx, places);
      const rules = await rulesOf(ctx, places);
      return {
        ...page,
        items: page.items.map((listing) => ({
          ...listing,
          rule: rules.get(listing.venue.id) ?? null,
          gate: gates.get(placeKey({ product_id: listing.product_id, venue_id: listing.venue.id })) ?? null,
        })),
      };
    },
  },

  'venue.listing_check': {
    async run(ctx, { listing_id }) {
      const row = await askToCheck(ctx, listing_id);
      return { listing: await showListing(ctx, row), queued_at: ctx.now.toISOString() };
    },
  },
});
