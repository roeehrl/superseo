/**
 * What each link brought in a window: the clicks that the platform counts, the sessions that analytics counts,
 * and the installs that a store counts. Chapter 15 sections 7.4, 7.6 and 9, chapter 11 section 7. A number that
 * cannot be known is null with its reason, and never a zero.
 */
import { metricOfKey } from '@superseo/api-contract/manifest/metrics';
import type { MainData, Wire } from '@superseo/api-contract/ops';
import type { Days } from '@superseo/api-contract/ops/main/metric';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { sourcesOf } from '../metrics/catalog.ts';
import { type DayRow, isCurrent, snapshotRows } from '../metrics/rows.ts';
import type { Window } from '../metrics/window.ts';
import { type LinkView, showLinks } from './links.ts';

type Stats = Wire<MainData<'link.stats'>['items'][number]>;
type Count = NonNullable<Stats['visits']>;

const visits = 'placement.visits';

/** The installs of each store, and the dimension in which its report names the token of a channel. */
const installsOf = {
  app_store: { metric: 'appstore.first_downloads', dimension: 'campaign' },
  google_play: { metric: 'play.installs', dimension: 'utm_source' },
  chrome_web_store: { metric: 'cws.installs', dimension: 'utm_source' },
} as const;
type Store = keyof typeof installsOf;
const isStore = (store: string | null): store is Store => store !== null && store in installsOf;

const none = (why_none: NonNullable<Count['why_none']>, floor: number | null = null): Count => ({
  value: null,
  why_none,
  is_least: false,
  floor,
  sources: [],
  last_day: null,
  read_at: null,
});

interface Clicked {
  link_id: string;
  clicks: number;
  automatic: number;
  last_day: string | null;
}

async function clicksOf({ trx, orgId }: ReadContext, links: readonly LinkView[], { from, to }: Days) {
  const ids = links.flatMap(({ id, form }) => (form === 'short' ? [id] : []));
  if (ids.length === 0) return new Map<string, Clicked>();
  const { rows } = await sql<Clicked>`
    select c.link_id, sum(c.clicks - c.clicks_automatic)::integer as clicks,
      sum(c.clicks_automatic)::integer as automatic,
      max(c.day) filter (where c.clicks > c.clicks_automatic) as last_day
    from link_clicks c
    where c.org_id = ${orgId} and c.link_id = any(${ids}::uuid[])
      and c.day between ${from}::date and ${to}::date
    group by c.link_id`.execute(trx);
  return new Map(rows.map((row) => [row.link_id, row]));
}

interface Visited {
  link_id: string;
  value: number;
  sources: string[];
  last_day: string;
  read_at: Date;
}

/** A row names the placement, or the tag where it was read before the post was recorded. */
async function visitsOf({ trx, orgId }: ReadContext, links: readonly LinkView[], { from, to }: Days) {
  const ids = links.flatMap(({ id, form }) => (form === 'store_token' ? [] : [id]));
  if (ids.length === 0) return new Map<string, Visited>();
  const { rows } = await sql<Visited>`
    select l.id as link_id, sum(s.value)::integer as value, array_agg(distinct s.source) as sources,
      max(s.day) filter (where s.value > 0) as last_day, max(s.fetched_at) as read_at
    from links l join metric_snapshots s on s.org_id = l.org_id and s.product_id = l.product_id
      and s.metric_key = ${visits}
      and (s.dimensions ->> 'placement' = l.placement_id::text
        or (s.dimensions ->> 'placement' is null and s.dimensions ->> 'tag' = l.tag))
    where l.org_id = ${orgId} and l.id = any(${ids}::uuid[]) and s.value is not null
      and s.day between ${from}::date and ${to}::date and ${isCurrent}
    group by l.id`.execute(trx);
  return new Map(rows.map((row) => [row.link_id, row]));
}

/** The sources that are on for a product, and when each was last read. */
async function sourcesOn({ trx, orgId }: ReadContext, products: readonly string[]) {
  const rows =
    products.length === 0
      ? []
      : await trx
          .selectFrom('metric_sources')
          .select(['product_id', 'source', 'last_ok_at'])
          .where('org_id', '=', orgId)
          .where('product_id', 'in', products)
          .where('is_on', '=', true)
          .execute();
  return (productId: string | null, metric: string) => {
    const wanted = sourcesOf(metric);
    const on = rows.filter((row) => row.product_id === productId && wanted.includes(row.source));
    const times = on.flatMap(({ last_ok_at }) => (last_ok_at === null ? [] : [last_ok_at.getTime()]));
    return {
      isOn: on.length > 0,
      sources: [...new Set(on.map(({ source }) => source))].sort(),
      read_at: times.length === 0 ? null : new Date(Math.max(...times)),
    };
  };
}

/** Of a source that was read and names nothing, nothing came. Of one that was not read, nobody knows. */
function nothingFound(
  source: { isOn: boolean; sources: string[]; read_at: Date | null },
  floor: number | null,
): Count {
  if (!source.isOn) return none('not_connected', floor);
  if (source.read_at === null) return none('not_read', floor);
  // Under the floor of a store an empty report is no zero either.
  if (floor !== null) return { ...none('withheld', floor), sources: source.sources, read_at: source.read_at };
  const { sources, read_at } = source;
  return { value: 0, why_none: null, is_least: false, floor, sources, last_day: null, read_at };
}

function addUp(rows: readonly DayRow[], floor: number | null): Count {
  const counted = rows.filter(({ value }) => value !== null);
  const isWithheld = rows.some(({ withheld }) => withheld);
  return {
    value: counted.length === 0 ? null : counted.reduce((sum, { value }) => sum + (value ?? 0), 0),
    why_none: counted.length === 0 ? 'withheld' : null,
    is_least: counted.length > 0 && isWithheld,
    floor,
    sources: [...new Set(rows.map(({ source }) => source))].sort(),
    last_day:
      counted
        .map(({ day }) => day)
        .sort()
        .at(-1) ?? null,
    read_at: new Date(Math.max(...rows.map(({ fetched_at }) => fetched_at.getTime()))),
  };
}

export async function showStats(
  ctx: ReadContext,
  links: readonly LinkView[],
  { days, today }: Window,
): Promise<(row: LinkView) => Stats> {
  const show = await showLinks(ctx, links);
  const clicked = await clicksOf(ctx, links, days);
  const visited = await visitsOf(ctx, links, days);
  const products = [...new Set(links.flatMap(({ product_id }) => product_id ?? []))];
  const on = await sourcesOn(ctx, products);

  const installed = new Map<Store, DayRow[]>();
  for (const store of Object.keys(installsOf) as Store[]) {
    const { metric, dimension } = installsOf[store];
    const ofStore = links.filter((link) => link.form === 'store_token' && link.store === store);
    const subjects = [...new Set(ofStore.map(({ product_id }) => product_id))].map((product_id) => ({
      metric,
      product_id,
    }));
    installed.set(
      store,
      await snapshotRows(ctx.trx, { orgId: ctx.orgId, today, days, subjects, has: () => [dimension] }),
    );
  }

  const installsFor = (link: LinkView): Count | null => {
    if (link.form !== 'store_token' || !isStore(link.store)) return null;
    const { metric, dimension } = installsOf[link.store];
    const floor = metricOfKey(metric)?.floor ?? null;
    const rows = (installed.get(link.store) ?? []).filter(
      ({ product_id, dimensions }) => product_id === link.product_id && dimensions[dimension] === link.tag,
    );
    return rows.length > 0 ? addUp(rows, floor) : nothingFound(on(link.product_id, metric), floor);
  };
  const visitsFor = (link: LinkView): Count | null => {
    if (link.form === 'store_token') return null;
    const found = visited.get(link.id);
    if (found === undefined) return nothingFound(on(link.product_id, visits), null);
    const { value, sources, last_day, read_at } = found;
    return { value, why_none: null, is_least: false, floor: null, sources, last_day, read_at };
  };

  return (link) => {
    const click = clicked.get(link.id);
    const isShort = link.form === 'short';
    return {
      link: show(link),
      clicks: isShort
        ? {
            value: click?.clicks ?? 0,
            why_none: null,
            is_least: false,
            floor: null,
            sources: ['platform'],
            last_day: click?.last_day ?? null,
            read_at: ctx.now,
          }
        : null,
      automatic_clicks: isShort ? (click?.automatic ?? 0) : null,
      visits: visitsFor(link),
      installs: installsFor(link),
    };
  };
}
