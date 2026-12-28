import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/venue';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import {
  approveChange,
  checkCostMost,
  type Decided,
  datedChanges,
  findChange,
  findEntry,
  pageIn,
  plainAddress,
  propose,
  queueCheckOf,
  readPlaceIn,
  refOf,
  rejectChange,
  sayApprove,
  showAdminRows,
  showAdminVenue,
  showAskedOf,
  showChecks,
  showProposals,
  showReports,
  verificationOf,
  waitingChange,
  waitingChanges,
} from '../../domain/venues/index.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

/** What is due before what was never verified, and in each the oldest first. */
const duePlace = z.tuple([z.int(), z.iso.datetime(), z.uuid()]);
/** How many organizations asked, and what the requests of one place have in common. */
const askedPlace = z.tuple([z.int(), z.string()]);
const mostChecks = 50;
/** The requests of one place whose words `venue.request_list` tells. */
const mostDetails = 20;

/** For `like`, where the signs of a pattern are to be found as they are. */
const inside = (words: string): string => `%${words.replace(/[\\%_]/g, '\\$&')}%`;

interface Asked {
  readonly place: string;
  readonly id: string;
  readonly venue_id: string | null;
  readonly name: string;
  readonly url: string | null;
  readonly organizations: number;
  readonly requests: number;
  readonly newest: readonly string[];
  readonly first_asked_at: Date;
  readonly last_asked_at: Date;
}

/** The change and the entry, as both stand after a decision. */
async function showDecided(
  ctx: ReadContext,
  changeId: string,
  { venue_id, requests_answered }: Pick<Decided, 'venue_id' | 'requests_answered'>,
) {
  const [change] = await showChecks(ctx, [await findChange(ctx, changeId)]);
  if (change === undefined) throw new Error('The change was decided and is not there');
  const venue = venue_id === null ? null : await showAdminVenue(ctx, await findEntry(ctx, venue_id));
  return { change, venue, requests_answered };
}

export default adminRoutes(contracts, {
  'venue.list': {
    async run(ctx, input) {
      const { q, networks, route, text_tiers, verify_states, limit } = input;
      const rows = await ctx.trx
        .selectFrom('venues as venue')
        .selectAll('venue')
        .where(isAfter('venue.created_at', 'venue.id', readCursor(input.cursor)))
        .$if(networks !== undefined, (query) => query.where('venue.network', 'in', networks ?? []))
        .$if(text_tiers !== undefined, (query) => query.where('venue.text_tier', 'in', text_tiers ?? []))
        .$if(verify_states !== undefined, (query) =>
          query.where('venue.verify_state', 'in', verify_states ?? []),
        )
        .$if(route !== undefined, (query) =>
          query.where(
            sql<boolean>`${route ?? ''} in (venue.listen_route, venue.post_route, venue.reply_route)`,
          ),
        )
        .$if(q !== undefined, (query) =>
          query.where(
            sql<boolean>`concat_ws(' ', venue.name, venue.network, venue.community) ilike ${inside(q ?? '')}`,
          ),
        )
        .$if(input.waiting, (query) =>
          query.where(
            sql<boolean>`exists (select from venue_verifications v where v.venue_id = venue.id
              and v.diff is not null and v.decision is null)`,
          ),
        )
        .orderBy('venue.created_at', 'desc')
        .orderBy('venue.id', 'desc')
        .limit(limit + 1)
        .execute();
      const { items, next_cursor } = toPage(
        rows,
        limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return {
        items: await showAdminRows(ctx, items),
        next_cursor,
        waiting_changes: await showProposals(ctx, await waitingChanges(ctx)),
        dated_changes: await datedChanges(ctx),
      };
    },
  },

  'venue.get': {
    async run(ctx, { venue_id, change_id }) {
      const change = change_id === undefined ? null : await findChange(ctx, change_id);
      const id = change === null ? venue_id : change.venue_id;
      if (id === undefined) throw refuse.invalid('venue_id', 'Give either venue_id or change_id');
      if (id === null) {
        const shown = change === null ? [] : await showChecks(ctx, [change]);
        return {
          venue: null,
          proposed: shown.filter(({ decision }) => decision === null),
          checks: shown,
          reports: [],
          check_cost_most_micros: checkCostMost(),
        };
      }
      const entry = await findEntry(ctx, id);
      const checks = await ctx.trx
        .selectFrom('venue_verifications')
        .selectAll()
        .where('venue_id', '=', id)
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(mostChecks)
        .execute();
      const waiting =
        change === null
          ? (await waitingChanges(ctx)).filter((row) => row.venue_id === id)
          : [change].filter(({ diff, decision }) => diff !== null && decision === null);
      return {
        venue: await showAdminVenue(ctx, entry),
        proposed: await showChecks(ctx, waiting),
        checks: await showChecks(ctx, checks),
        reports: await showReports(ctx, id),
        check_cost_most_micros: checkCostMost(),
      };
    },
  },

  'venue.due': {
    async run(ctx, { states = ['due', 'unverified'], limit, cursor }) {
      const after = readPlaceIn(duePlace, cursor);
      const rank = sql<number>`case venue.verify_state when 'due' then 0 else 1 end`;
      const since = sql<Date>`coalesce(venue.due_at, venue.created_at)`;
      const rows = await ctx.trx
        .selectFrom('venues as venue')
        .selectAll('venue')
        .select([rank.as('rank'), since.as('since')])
        .where('venue.verify_state', 'in', states)
        .$if(after !== undefined, (query) =>
          query.where(
            sql<boolean>`(${rank}, ${since}, venue.id)
              > (${after?.[0] ?? 0}::int, ${after?.[1] ?? null}::timestamptz, ${after?.[2] ?? null}::uuid)`,
          ),
        )
        .orderBy(rank)
        .orderBy(since)
        .orderBy('venue.id')
        .limit(limit + 1)
        .execute();
      const { shown, next_cursor } = pageIn(rows, limit, (row) => [
        row.rank,
        row.since.toISOString(),
        row.id,
      ]);
      return { items: await showAdminRows(ctx, shown), next_cursor };
    },
  },

  'venue.request_list': {
    async run(ctx, { kind, state, limit, cursor }) {
      const after = readPlaceIn(askedPlace, cursor);
      const scope = ctx.scopeOrgIds === null ? null : [...ctx.scopeOrgIds];
      // Two organizations that name one address ask for one place. Without an address the name says it.
      const place =
        kind === 'report'
          ? sql<string>`r.venue_id::text`
          : sql<string>`coalesce(${plainAddress('r.url')}, lower(r.name))`;
      const { rows } = await sql<Asked>`
        select * from (
          select ${place} as place,
                 (array_agg(r.id order by r.created_at desc, r.id desc))[1] as id,
                 (array_agg(r.venue_id))[1] as venue_id,
                 (array_agg(r.name order by r.created_at desc, r.id desc))[1] as name,
                 (array_agg(r.url order by r.created_at desc, r.id desc))[1] as url,
                 count(distinct r.org_id)::int as organizations,
                 count(*)::int as requests,
                 (array_agg(r.id::text order by r.created_at desc, r.id desc))[1:${mostDetails}] as newest,
                 min(r.created_at) as first_asked_at,
                 max(r.created_at) as last_asked_at
            from venue_requests r
           where r.kind = ${kind} and r.state = ${state}
             and (${scope}::uuid[] is null or r.org_id = any (${scope}::uuid[]))
           group by 1) asked
         where ${
           after === undefined
             ? sql`true`
             : sql`(asked.organizations < ${after[0]}
                 or (asked.organizations = ${after[0]} and asked.place > ${after[1]}))`
         }
         order by asked.organizations desc, asked.place
         limit ${limit + 1}`.execute(ctx.trx);
      const { shown, next_cursor } = pageIn(rows, limit, (row) => [row.organizations, row.place]);
      const ids = shown.flatMap(({ venue_id }) => (venue_id === null ? [] : [venue_id]));
      const entries =
        ids.length === 0
          ? []
          : await ctx.trx
              .selectFrom('venues')
              .select(['id', 'name', 'network', 'community'])
              .where('id', 'in', ids)
              .execute();
      const details = await showAskedOf(
        ctx,
        shown.flatMap(({ newest }) => newest),
      );
      return {
        items: shown.map(({ place: _place, venue_id, newest, first_asked_at, last_asked_at, ...row }) => {
          const entry = entries.find(({ id }) => id === venue_id);
          return {
            ...row,
            venue: entry === undefined ? null : refOf(entry),
            first_asked_at: first_asked_at.toISOString(),
            last_asked_at: last_asked_at.toISOString(),
            details: newest.flatMap((id) => details.get(id) ?? []),
          };
        }),
        next_cursor,
      };
    },
  },

  'venue.propose': {
    async run(ctx, input) {
      const [shown] = await showProposals(ctx, [await propose(ctx, input)]);
      if (shown === undefined) throw new Error('The proposal was not kept');
      return shown;
    },
  },

  'venue.verify': {
    async run(ctx, { venue_id }) {
      const entry = await findEntry(ctx, venue_id);
      await queueCheckOf(ctx, entry.id, 'admin');
      ctx.record({ kind: 'venue', id: entry.id, name: entry.name });
      return {
        venue: refOf(entry),
        verification: verificationOf(entry),
        queued_at: ctx.now.toISOString(),
        cost_most_micros: checkCostMost(),
      };
    },
  },

  'venue.change_approve': {
    async would(ctx, { change_id }) {
      return { what: sayApprove(await waitingChange(ctx, change_id)) };
    },
    async run(ctx, { change_id, ...given }) {
      const { was_undone: _none, ...decided } = await approveChange(ctx, change_id, given);
      return showDecided(ctx, change_id, decided);
    },
  },

  'venue.change_reject': {
    async run(ctx, { change_id, ...given }) {
      const { was_undone, ...decided } = await rejectChange(ctx, change_id, given);
      return { ...(await showDecided(ctx, change_id, decided)), was_undone };
    },
  },
});
