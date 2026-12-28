/**
 * The organization's own rules for a place, and what holds there once they are applied. A community takes over
 * what its network's entry was given, and its own stands before it: that is how the checks read them
 * (13 section 5.2). The pause of a whole site holds in each community of it, and so does the switch "Let the
 * platform post here as me", for every account that the community has no switch of its own for (13 section 5.13).
 */
import { type TextTier, textTier, textTiers } from '@superseo/api-contract/manifest/guardrails';
import type { VenueOverride, VenueRef } from '@superseo/api-contract/ops/main/venue';
import type { OrgVenueOverrides } from '@superseo/db';
import { autopostShape, type Pacing } from '@superseo/guardrails/shapes';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import type { ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { type Entry, type Routes, refOf, routesOf, tierOfEntry, writtenPacingOf } from './entry.ts';
import { type Limits, limitsOf } from './pacing.ts';

export type OverrideRow = Selectable<OrgVenueOverrides>;
export type Named = Awaited<ReturnType<typeof actorsOf>>;

/** Whether the platform posts in a place as one account, who said so, and for which entry they said it. */
export interface Switch {
  readonly is_on: boolean;
  readonly by: string;
  readonly at: string;
  /** Said for the whole site, and taken over by the community. */
  readonly is_of_network: boolean;
}

export interface Held {
  readonly entry: Entry;
  /** The organization's row for this entry, and for the network that the community is on. */
  readonly own: OverrideRow | null;
  readonly network: OverrideRow | null;
  readonly routes: Routes;
  readonly text_tier: TextTier;
  /** The organization's own limits, those of the community before those of the network. */
  readonly own_pacing: Pacing;
  readonly limits: Limits;
  /** Those of the entry alone. The pace of "Let the platform post here as me" is half of them. */
  readonly entry_limits: Limits;
  /** What would hold here if the organization's own row for this entry said nothing. It may only be tightened. */
  readonly without: { readonly text_tier: TextTier; readonly limits: Limits };
  readonly is_paused: boolean;
  /** The entry that the organization paused: this one, or the site that it is on. Null: it is open. */
  readonly pause_of: VenueRef | null;
  /** By the id of the account. One that is in no entry was never switched. */
  readonly switches: ReadonlyMap<string, Switch>;
  /** The accounts for which the switch is on. */
  readonly posts_as: ReadonlySet<string>;
}

type OnAndOff = Pick<OverrideRow, 'autopost' | 'autopost_off'>;
const said = (row: OnAndOff | null, column: keyof OnAndOff) =>
  Object.entries(autopostShape.parse(row?.[column] ?? {}));

/** The community's entry is read before the site's: "an admin can keep one subreddit by hand". */
function switchesOf(own: OnAndOff | null, network: OnAndOff | null): Map<string, Switch> {
  const switches = new Map<string, Switch>();
  const keep = (row: OnAndOff | null, is_of_network: boolean) => {
    for (const [id, one] of said(row, 'autopost_off'))
      switches.set(id, { ...one, is_on: false, is_of_network });
    for (const [id, one] of said(row, 'autopost')) switches.set(id, { ...one, is_on: true, is_of_network });
  };
  keep(network, true);
  keep(own, false);
  return switches;
}

/** The switch for the account in `account`, for a query: the same rule, with the same names of the tables. */
export const postsAsInForce = (account: RawBuilder<string>): RawBuilder<boolean> =>
  sql<boolean>`coalesce(jsonb_exists(own.autopost, ${account})
    or (jsonb_exists(net.autopost, ${account}) and not coalesce(jsonb_exists(own.autopost_off, ${account}), false)),
    false)`;

/** On X the switch is for replies alone (13 section 5.13): a post leaves by the route of the place. */
export const switchCovers = ({ network }: Pick<Entry, 'network'>, what: 'post' | 'reply'): boolean =>
  what === 'reply' || network !== 'x';

/** The two routes and the tier of a place for one account. Unverified entries always fall back (13 §5.13, 16 §12). */
export function heldFor(held: Held, accountId: string | null, what: 'post' | 'reply' = 'reply') {
  const isOn = held.entry.verify_state !== 'unverified' && accountId !== null && held.posts_as.has(accountId);
  const { post_route, reply_route } = held.routes;
  const route = (kind: 'post' | 'reply', without: Routes['post_route']) =>
    isOn && switchCovers(held.entry, kind) ? ('browser' as const) : without;
  return {
    post_route: route('post', post_route),
    reply_route: route('reply', reply_route),
    text_tier:
      isOn && switchCovers(held.entry, what) ? (textTier('draft_ok').key as TextTier) : held.text_tier,
  };
}

const fallsToHand = new Set<string>(['api', 'browser']);

/**
 * A route as it holds, for a filter: the same rule as `heldOf`. `venue`, `own` and `net` are the names of the
 * entry, of the organization's row for it and of the one for its network.
 */
export function routeInForce(column: keyof Routes): RawBuilder<string> {
  const [venue, own, net] = ['venue', 'own', 'net'].map((table) => sql.ref(`${table}.${column}`));
  const known = sql<string>`coalesce(${own}, ${net}, ${venue})`;
  return column === 'listen_route'
    ? known
    : sql<string>`case when venue.verify_state <> 'unverified' then ${known}
        when ${venue} in ('api', 'browser') then 'by_hand' else ${venue} end`;
}

const cases = (of: RawBuilder<string | null>, to: (tier: (typeof textTiers)[number]) => string | number) =>
  sql`case ${of} ${sql.join(
    textTiers.map((tier) => sql`when ${sql.lit(tier.key)} then ${sql.lit(to(tier))}`),
    sql` `,
  )} end`;

/** The tier as it holds, for a filter: the same rule as `heldOf`, with the same names of the tables. */
export function tierInForce(): RawBuilder<TextTier> {
  const written = sql<string>`${sql.ref('venue.text_tier')}`;
  const set = sql<string | null>`coalesce(${sql.ref('own.text_tier')}, ${sql.ref('net.text_tier')})`;
  const base = sql<string>`case when venue.verify_state = 'unverified'
    then ${cases(written, (tier) => tier.unverified_as)} else ${written} end`;
  const strictness = (of: RawBuilder<string | null>) => cases(of, (tier) => tier.strictness);
  return sql<TextTier>`case when ${strictness(set)} > ${strictness(base)} then ${set} else ${base} end`;
}

/** The tier of the entry for everybody: one that nobody verified falls back. */
export function tierHeld(entry: Entry): TextTier {
  const written = textTier(tierOfEntry(entry));
  return (entry.verify_state === 'unverified' ? written.unverified_as : written.key) as TextTier;
}

export function heldOf(
  entry: Entry,
  own: OverrideRow | null,
  network: OverrideRow | null,
  site: VenueRef | null,
): Held {
  const switches = switchesOf(own, network);
  const book = routesOf(entry);
  const isKnown = entry.verify_state !== 'unverified';
  // An override changes the route of an entry whose rules are known. By hand is what stands until then.
  const written = <Route extends Routes['post_route']>(column: 'post_route' | 'reply_route', route: Route) =>
    isKnown
      ? ((own?.[column] ?? network?.[column] ?? route) as Routes['post_route'])
      : fallsToHand.has(route)
        ? 'by_hand'
        : route;
  const tier = tierHeld(entry);
  const tighter = (set: string | null | undefined): TextTier =>
    set != null && textTier(set as TextTier).strictness > textTier(tier).strictness
      ? (set as TextTier)
      : tier;
  const own_pacing = { ...writtenPacingOf(network?.pacing), ...writtenPacingOf(own?.pacing) };
  return {
    entry,
    own,
    network,
    routes: {
      listen_route: (own?.listen_route ??
        network?.listen_route ??
        book.listen_route) as Routes['listen_route'],
      post_route: written('post_route', book.post_route),
      reply_route: written('reply_route', book.reply_route),
    },
    text_tier: tighter(own?.text_tier ?? network?.text_tier),
    own_pacing,
    limits: limitsOf(entry, own_pacing),
    entry_limits: limitsOf(entry),
    without: {
      text_tier: tighter(network?.text_tier),
      limits: limitsOf(entry, writtenPacingOf(network?.pacing)),
    },
    is_paused: own?.paused_at != null || network?.paused_at != null,
    pause_of: own?.paused_at != null ? refOf(entry) : network?.paused_at != null ? site : null,
    switches,
    posts_as: new Set([...switches].filter(([, { is_on }]) => is_on).map(([id]) => id)),
  };
}

/** The entries as they hold for the organization of the call, in the order they were given. */
export async function placesOf(
  ctx: Pick<ReadContext, 'trx' | 'orgId'>,
  entries: readonly Entry[],
): Promise<Held[]> {
  if (entries.length === 0) return [];
  const networks = [...new Set(entries.filter(({ is_network }) => !is_network).map((one) => one.network))];
  const rows = await ctx.trx
    .selectFrom('org_venue_overrides as own')
    .innerJoin('venues as venue', 'venue.id', 'own.venue_id')
    .selectAll('own')
    .select(['venue.network', 'venue.is_network', 'venue.name', 'venue.community'])
    .where('own.org_id', '=', ctx.orgId)
    .where((eb) =>
      eb.or([
        eb(
          'own.venue_id',
          'in',
          entries.map(({ id }) => id),
        ),
        ...(networks.length === 0
          ? []
          : [eb.and([eb('venue.community', 'is', null), eb('venue.network', 'in', networks)])]),
      ]),
    )
    .execute();
  const byVenue = new Map<string, OverrideRow>(rows.map((row) => [row.venue_id, row]));
  const byNetwork = new Map(rows.filter((row) => row.is_network).map((row) => [row.network, row]));
  return entries.map((entry) => {
    const network = entry.is_network ? undefined : byNetwork.get(entry.network);
    return heldOf(
      entry,
      byVenue.get(entry.id) ?? null,
      network ?? null,
      network === undefined ? null : refOf({ ...network, id: network.venue_id }),
    );
  });
}

export async function placeOf(ctx: ReadContext, entry: Entry): Promise<Held> {
  const [held] = await placesOf(ctx, [entry]);
  if (held === undefined) throw new Error('A place was read and is not there');
  return held;
}

/** Everybody that an override names. */
export const actorsOfOverride = (row: OverrideRow | null): ActorRef[] =>
  row === null
    ? []
    : [
        { by: row.tightened_by, via: row.tightened_via_login_id },
        { by: row.paused_by, via: row.paused_via_login_id },
        { by: row.route_set_by, via: row.route_set_via_login_id },
        ...[...switchesOf(row, null).values()].map(({ by }) => ({ by })),
      ];

const setBy = (named: Named, by: string | null, via: string | null, at: Date | null) =>
  at === null ? null : { by: named({ by, via }), at: at.toISOString() };

/** Null: the row holds nothing, or there is none. The switch for posting as a person is shown apart. */
export function showOverride(row: OverrideRow | null, named: Named): VenueOverride | null {
  if (row === null) return null;
  const routes = {
    ...(row.listen_route === null ? {} : { listen_route: row.listen_route }),
    ...(row.post_route === null ? {} : { post_route: row.post_route }),
    ...(row.reply_route === null ? {} : { reply_route: row.reply_route }),
  } as Partial<Routes>;
  const hasRoutes = Object.keys(routes).length > 0;
  if (row.text_tier === null && row.pacing === null && row.paused_at === null && !hasRoutes) return null;
  return {
    text_tier: row.text_tier as TextTier | null,
    pacing: row.pacing === null ? null : writtenPacingOf(row.pacing),
    tightened:
      row.text_tier === null && row.pacing === null
        ? null
        : setBy(named, row.tightened_by, row.tightened_via_login_id, row.tightened_at),
    paused: setBy(named, row.paused_by, row.paused_via_login_id, row.paused_at),
    routes: hasRoutes ? routes : null,
    routes_set: hasRoutes
      ? setBy(named, row.route_set_by, row.route_set_via_login_id, row.route_set_at)
      : null,
    review_asked_at: row.review_asked_at?.toISOString() ?? null,
  };
}
