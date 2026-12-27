/** What a product does at a place: its tie, what is listened for there, and a search. Chapter 13 sections 3 and 4. */
import contracts from '@superseo/api-contract/ops/main/venue';
import { mainPart } from '../../../declare.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/index.ts';
import {
  findEntry,
  placeOf,
  searchPlace,
  setListening,
  setTie,
  showListening,
  showTie,
} from '../../../domain/venues/index.ts';

export const places = mainPart(contracts, {
  'venue.search': {
    async run(ctx, { venue_id, query, since, language, limit }) {
      const held = await placeOf(ctx, await findEntry(ctx, venue_id));
      return searchPlace(ctx, held, {
        community: held.entry.community,
        query,
        since: since === undefined ? null : new Date(since),
        language: language ?? null,
        limit,
      });
    },
  },

  'venue.listen_set': {
    async run(ctx, { product_id, venue_id, queries }) {
      const product = await findProduct(ctx, product_id, true);
      mustBeInUse(product);
      const held = await placeOf(ctx, await findEntry(ctx, venue_id));
      if (await setListening(ctx, product, held, queries)) {
        ctx.record({ kind: 'venue', id: held.entry.id, name: held.entry.name, product_id });
        ctx.audit({ details: { queries: queries.length } });
      } else ctx.unchanged();
      return showListening(ctx, product_id, held);
    },
  },

  'venue.listen_get': {
    async run(ctx, { product_id, venue_id }) {
      const product = await findProduct(ctx, product_id);
      return showListening(ctx, product.id, await placeOf(ctx, await findEntry(ctx, venue_id)));
    },
  },

  'venue.product_set': {
    async run(ctx, { product_id, venue_id, ...change }) {
      const product = await findProduct(ctx, product_id, true);
      mustBeInUse(product);
      const entry = await findEntry(ctx, venue_id);
      if (!(await setTie(ctx, product, entry, change))) ctx.unchanged();
      return showTie(ctx, product_id, venue_id);
    },
  },
});
