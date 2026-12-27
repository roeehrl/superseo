/** The community map: each place by how well it fits and by how open it is to makers. Chapter 13 sections 3 and 10. */
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import type { Asked, Behind, Drawing } from './drawing.ts';
import { type Place, placesById, readPlanItems, sourcesOfPlaces } from './records.ts';

/** `venues.self_promotion`, from a place that bans makers to one that welcomes them, in equal steps. */
const openness: Readonly<Record<string, number>> = {
  banned: 0,
  limited: 1 / 3,
  case_by_case: 2 / 3,
  welcome: 1,
};
const openWords: Readonly<Record<string, string>> = {
  banned: 'Bans self-promotion',
  limited: 'Limits self-promotion',
  case_by_case: 'Judges self-promotion case by case',
  welcome: 'Welcomes makers',
};
const stateWords: Readonly<Record<string, string>> = {
  watching: 'Watched',
  active: 'We take part',
  paused: 'Paused',
  closed: 'Closed',
};

export async function drawCommunities(ctx: ReadContext, { product }: Asked, drawing: Drawing): Promise<void> {
  const { rows } = await sql<{
    venue_id: string;
    account_id: string | null;
    handle: string | null;
    fit: string | null;
    fit_reason: string;
    state: string;
    state_reason: string | null;
    live: number;
    last_live: string | null;
  }>`
    select v.venue_id, a.id as account_id, a.handle, v.fit, v.fit_reason, v.state, v.state_reason,
      coalesce(p.live, 0) as live, p.last_live
    from product_venues v
      left join accounts a on a.org_id = v.org_id and a.id = v.account_id and a.removed_at is null
      left join lateral (select count(*)::integer as live, max(x.posted_at)::date as last_live from placements x
        where x.org_id = v.org_id and x.product_id = v.product_id and x.venue_id = v.venue_id
          and x.state = 'live') p on true
    where v.org_id = ${ctx.orgId} and v.product_id = ${product.id}
    order by v.fit desc nulls last, v.id`.execute(ctx.trx);
  const ids = rows.map(({ venue_id }) => venue_id);
  const places = await placesById(ctx, ids);
  const cited = await sourcesOfPlaces(ctx, product.id, ids);
  const items = await readPlanItems(ctx, product.id);
  const isOurs = await ourPlaces(ctx, product.id);
  drawing.columns = [
    { id: 'places', name: 'Places' },
    { id: 'accounts', name: 'Accounts' },
  ];
  for (const row of rows) {
    const place = places.get(row.venue_id);
    if (place === undefined) continue;
    const behind: Behind = {
      what: [row.fit_reason, row.state_reason].filter(Boolean).join(' ') || null,
      numbers: [
        {
          name: 'Placements that are live',
          value: row.live,
          unit: 'count',
          metric: null,
          source: "The platform's own records",
          as_of: row.last_live,
          why: null,
        },
      ],
      plan_items: items
        .filter(({ venue_id }) => venue_id === place.id)
        .map(({ id, title, state }) => ({ id, title, state })),
      sources: [
        { kind: 'venue', id: place.id, name: place.name, url: place.url },
        ...(cited.get(place.id) ?? []),
      ],
    };
    const open = place.self_promotion;
    drawing.node(
      {
        id: place.id,
        title: place.name,
        detail: [stateWords[row.state], open === null ? 'Its rules were not read yet' : openWords[open]]
          .filter(Boolean)
          .join('. '),
        kind: 'outside',
        column: 'places',
        route: place.route,
        text_tier: place.text_tier,
        record: { kind: 'venue', id: place.id },
        community: {
          fit: row.fit === null ? null : Number(row.fit),
          openness: open === null ? null : (openness[open] ?? null),
          taking: isOurs(place) ? 'ours' : row.state === 'active' || row.live > 0 ? 'part' : 'none',
        },
      },
      behind,
    );
    if (row.account_id === null) continue;
    drawing.node(
      {
        id: row.account_id,
        title: row.handle,
        kind: 'person',
        column: 'accounts',
        record: { kind: 'account', id: row.account_id },
      },
      { sources: [{ kind: 'account', id: row.account_id, name: row.handle ?? '', url: null }] },
    );
    drawing.link(place.id, row.account_id, { label: 'takes part as' });
  }
  if (rows.length === 0) {
    drawing.missing.push({ part: 'Places', why: 'No place was found for this product yet.' });
  }
}

/** A place of the product itself: the discussions of its repository, or a forum on its own site. */
async function ourPlaces(ctx: ReadContext, productId: string): Promise<(place: Place) => boolean> {
  const sources = await ctx.trx
    .selectFrom('product_sources')
    .select(['kind', 'url', 'repository'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('removed_at', 'is', null)
    .execute();
  const repositories = new Set(
    sources.flatMap(({ repository }) => (repository === null ? [] : [repository.toLowerCase()])),
  );
  const hosts = new Set(
    sources.flatMap(({ kind, url }) => (kind === 'site' && url !== null ? [hostOf(url)] : [])),
  );
  return ({ community, url, hosts: own }) =>
    (community !== null && repositories.has(community.toLowerCase())) ||
    (url !== null && hosts.has(hostOf(url))) ||
    own.some((host) => hosts.has(host));
}

const hostOf = (url: string): string =>
  URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, '') : url;
