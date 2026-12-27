/** The rulebook as the organization sees it, and what it asks of the platform. Chapter 13 sections 3 and 5.12. */
import contracts from '@superseo/api-contract/ops/main/venue';
import { sql } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../../actors.ts';
import { mainPart } from '../../../declare.ts';
import { findProduct } from '../../../domain/products/index.ts';
import { runwayJob } from '../../../domain/runway/consumer.ts';
import {
  askForPlace,
  changedFrom,
  findEntry,
  pageIn,
  placeOf,
  readPlaceIn,
  refOf,
  reportEntry,
  requestsOf,
  routeInForce,
  sayAutopost,
  setAutopost,
  showOverride,
  showRequest,
  showVenue,
  showVenues,
  tighten,
} from '../../../domain/venues/index.ts';
import { actorsOfOverride } from '../../../domain/venues/override.ts';

/** Whether the product has a tie there, when it was made, and which one it is. */
const placeShape = z.tuple([z.boolean(), z.iso.datetime(), z.uuid()]);

/** For `like`, where the signs of a pattern are to be found as they are. */
const inside = (words: string): string => `%${words.replace(/[\\%_]/g, '\\$&')}%`;

export const rulebook = mainPart(contracts, {
  'venue.list': {
    async run(ctx, input) {
      const { q, route, networks, verify_states, tie_states, limit } = input;
      if (input.product_id !== undefined) await findProduct(ctx, input.product_id);
      const productId = input.product_id ?? ctx.productId;
      const after = readPlaceIn(placeShape, input.cursor);
      const tied = sql<boolean>`exists (select from product_venues tie where tie.org_id = ${ctx.orgId}
        and tie.venue_id = venue.id and (${productId}::uuid is null or tie.product_id = ${productId})
        and (${tie_states ?? null}::text[] is null or tie.state = any (${tie_states ?? null}::text[])))`;
      // PostgreSQL sorts by no constant, and without a product nothing goes first.
      const isFirst = productId === null ? sql<boolean>`(venue.id is null)` : tied;
      const rows = await ctx.trx
        .selectFrom('venues as venue')
        .leftJoin('org_venue_overrides as own', (join) =>
          join.onRef('own.venue_id', '=', 'venue.id').on('own.org_id', '=', ctx.orgId),
        )
        .leftJoin('venues as network', (join) =>
          join
            .onRef('network.network', '=', 'venue.network')
            .on('network.community', 'is', null)
            .on('venue.community', 'is not', null),
        )
        .leftJoin('org_venue_overrides as net', (join) =>
          join.onRef('net.venue_id', '=', 'network.id').on('net.org_id', '=', ctx.orgId),
        )
        .selectAll('venue')
        .select(isFirst.as('is_first'))
        .$if(input.tied || tie_states !== undefined, (query) => query.where(tied))
        .$if(networks !== undefined, (query) => query.where('venue.network', 'in', networks ?? []))
        .$if(verify_states !== undefined, (query) =>
          query.where('venue.verify_state', 'in', verify_states ?? []),
        )
        .$if(route !== undefined, (query) =>
          query.where(
            sql<boolean>`${route ?? ''} in (${routeInForce('listen_route')}, ${routeInForce('post_route')},
              ${routeInForce('reply_route')})`,
          ),
        )
        .$if(q !== undefined, (query) =>
          query.where(
            sql<boolean>`concat_ws(' ', venue.name, venue.network, venue.community) ilike ${inside(q ?? '')}`,
          ),
        )
        .$if(input.changed, (query) =>
          query.where(
            sql<boolean>`exists (select from venue_verifications v where v.venue_id = venue.id
              and v.applied_at >= ${changedFrom(ctx.now)} and v.decision is distinct from 'rejected')`,
          ),
        )
        .$if(input.overridden, (query) =>
          query.where(
            sql<boolean>`(own.listen_route is not null or own.post_route is not null
              or own.reply_route is not null or own.text_tier is not null or own.pacing is not null
              or own.paused_at is not null or own.autopost <> '{}'
              or own.autopost_off <> '{}')`,
          ),
        )
        .$if(after !== undefined, (query) =>
          query.where(
            sql<boolean>`(${isFirst}, venue.created_at, venue.id)
              < (${after?.[0] ?? false}::boolean, ${after?.[1] ?? null}::timestamptz, ${after?.[2] ?? null}::uuid)`,
          ),
        )
        .orderBy(isFirst, 'desc')
        .orderBy('venue.created_at', 'desc')
        .orderBy('venue.id', 'desc')
        .limit(limit + 1)
        .execute();
      const { shown, next_cursor } = pageIn(rows, limit, (row) => [
        row.is_first,
        row.created_at.toISOString(),
        row.id,
      ]);
      return {
        items: await showVenues(ctx, shown, productId),
        next_cursor,
        requests: input.cursor === undefined ? await requestsOf(ctx) : [],
      };
    },
  },

  'venue.get': {
    async run(ctx, { venue_id }) {
      return showVenue(ctx, await findEntry(ctx, venue_id));
    },
  },

  'venue.report': {
    async run(ctx, { venue_id, rule, url }) {
      const entry = await findEntry(ctx, venue_id);
      const row = await reportEntry(ctx, entry, { rule, url: url ?? null });
      const now = await findEntry(ctx, venue_id);
      return {
        request: await showRequest(ctx, row, entry),
        verify_state: now.verify_state as 'verified' | 'due' | 'unverified',
      };
    },
  },

  'venue.request_add': {
    async run(ctx, { name, url, detail }) {
      return showRequest(ctx, await askForPlace(ctx, { name, url: url ?? null, detail }), null);
    },
  },

  'venue.override_set': {
    async run(ctx, { venue_id, ...asked }) {
      const entry = await findEntry(ctx, venue_id);
      const id = await tighten(ctx, await placeOf(ctx, entry), asked);
      let drafts = 0;
      if (id === null) ctx.unchanged();
      else {
        const { text_tier, paused } = asked;
        ctx.audit({
          details: {
            ...(text_tier === undefined ? {} : { text_tier }),
            ...(paused === undefined ? {} : { paused }),
            ...(asked.pacing === undefined ? {} : { limits: Object.keys(asked.pacing ?? {}).length }),
          },
        });
        // The checks of a text read the override, so what waits for this place is read again.
        if (text_tier !== undefined || asked.pacing !== undefined) {
          const record = { kind: 'org_venue_override', id: entry.id };
          ({ drafts } = await ctx.guardrails.sheetChanged(ctx.port, { record, product_id: null }));
        }
        await ctx.enqueue(runwayJob(ctx.orgId));
      }
      const held = await placeOf(ctx, entry);
      return {
        venue: refOf(entry),
        override: showOverride(held.own, await actorsOf(ctx, actorsOfOverride(held.own))),
        text_tier: held.text_tier,
        pacing: held.limits,
        is_paused: held.is_paused,
        pause_of: held.pause_of,
        drafts_checked_again: drafts,
      };
    },
  },

  'venue.autopost_set': {
    async would(ctx, input) {
      return { what: await sayAutopost(ctx, input) };
    },
    async run(ctx, input) {
      return setAutopost(ctx, input);
    },
  },
});
