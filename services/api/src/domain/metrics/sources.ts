/**
 * The sources of numbers: what is read, when, and what stands in the way. Chapter 15 sections 4 and 4.1.
 * `metric_sources.source` is the word of its collector: `search_console` is read by `collect.search_console`.
 */
import type { MetricSourceState } from '@superseo/api-contract/manifest/machines/metric_source';
import { isProviderKey, type ProviderKey, provider } from '@superseo/api-contract/manifest/providers';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { MetricSourceRow, Schedule } from '@superseo/api-contract/ops/main/metric';
import type { MetricSources } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { adapters } from '../connections/index.ts';
import { addDays, localTime, momentOf } from '../release/zone.ts';
import { anyCollector, type CollectorEntry, collectorEntry, sourceName } from './catalog.ts';
import { isBrowserSource, type RunRow, selectRuns, showRuns } from './runs.ts';
import { timeZoneOf } from './window.ts';

export type SourceRecord = Selectable<MetricSources>;

export async function findSource(
  ctx: ReadContext,
  id: string,
  field = 'metric source',
): Promise<SourceRecord> {
  const row = await ctx.trx
    .selectFrom('metric_sources')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound(field);
  ctx.inScope(row.product_id);
  return row;
}

// ------------------------------------------------------------------------------------------------ schedules

const isTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** The hours in which numbers are read when nobody chose: before the day begins, not all at once. */
export function usualTime(id: string): string {
  const minutes = Number.parseInt(id.replaceAll('-', '').slice(0, 6), 16) % 180;
  return `0${4 + Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

/** The schedule that a person set, or the one that the design gives to its collector. */
export function scheduleOf(
  row: Pick<SourceRecord, 'id' | 'source' | 'schedule' | 'is_paid'>,
): Schedule | null {
  if (row.is_paid) return null;
  const set = row.schedule as Partial<Schedule> | null;
  const isWeekly = collectorEntry(row.source)?.schedule.startsWith('Weekly') ?? false;
  const every = set?.every ?? (isWeekly ? 'week' : 'day');
  const at = set?.at !== undefined && isTime.test(set.at) ? set.at : usualTime(row.id);
  return { every, at, weekday: every === 'week' ? (set?.weekday ?? 1) : null };
}

/** The next moment of a schedule. Exported for the collectors, which move `next_run_at` after a run. */
export function nextRun(schedule: Schedule, now: Date, timeZone: string): Date {
  const { date } = localTime(now, timeZone);
  const [hours = 0, minutes = 0] = schedule.at.split(':').map(Number);
  for (let days = 0; days < 8; days += 1) {
    const day = addDays(date, days);
    // Sunday is the 7th day of a week that begins on a Monday.
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
    if (schedule.weekday !== null && schedule.weekday !== weekday) continue;
    const at = momentOf({ date: day, minutes: hours * 60 + minutes }, timeZone);
    if (at > now) return at;
  }
  throw new Error('A schedule has a moment in every eight days');
}

// ----------------------------------------------------------------------------------------------- connections

export interface ConnectionFacts {
  readonly id: string;
  readonly provider: string;
  readonly label: string;
  readonly state: string;
  readonly selected_resources: string[];
}

export async function connectionsOf(
  ctx: ReadContext,
  ids: readonly string[],
): Promise<Map<string, ConnectionFacts>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('connections')
    .select(['id', 'provider', 'label', 'state', 'selected_resources'])
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', [...new Set(ids)])
    .execute();
  return new Map(rows.map((row) => [row.id, row]));
}

export const providerName = (key: string): string => (isProviderKey(key) ? provider(key).name : key);

/** A source that reads an account needs the connection. One that reads a public page or a screen does not. */
export const needsConnection = (source: string): boolean => {
  const entry = collectorEntry(source);
  return (
    entry !== null &&
    entry.browser !== 'signed_in' &&
    entry.providers.every((key) => provider(key).connect.credential !== 'none')
  );
};

/** The states of a connection that a collector can read through. */
export const isUsable = (state: string): boolean => state === 'healthy' || state === 'degraded';

const label = ({ label: own, provider: key }: ConnectionFacts): string =>
  own === '' ? providerName(key) : own;

// ----------------------------------------------------------------------------------------------- the sources

type Standing = MetricSourceRow['standing'];
type Needs = MetricSourceRow['needs'];

function standingOf(
  row: SourceRecord,
  connection: ConnectionFacts | undefined,
): { standing: Standing; needs: Needs } {
  if (!row.is_on) return { standing: 'off', needs: 'turn_on' };
  if (needsConnection(row.source)) {
    if (connection?.state === 'paused') return { standing: 'waits', needs: 'resume_connection' };
    if (connection === undefined || !isUsable(connection.state))
      return { standing: 'waits', needs: 'reconnect' };
  }
  if (row.state === 'at_risk') return { standing: 'at_risk', needs: 'repair' };
  return row.state === 'late' ? { standing: 'late', needs: null } : { standing: 'healthy', needs: null };
}

export async function showSources(
  ctx: ReadContext,
  rows: readonly SourceRecord[],
): Promise<Wire<MetricSourceRow>[]> {
  if (rows.length === 0) return [];
  const timeZone = await timeZoneOf(ctx);
  const connections = await connectionsOf(
    ctx,
    rows.flatMap(({ connection_id }) => connection_id ?? []),
  );
  const lastRuns = await selectRuns(ctx)
    .distinctOn('collector_runs.metric_source_id')
    .where(
      'collector_runs.metric_source_id',
      'in',
      rows.map(({ id }) => id),
    )
    .orderBy('collector_runs.metric_source_id')
    .orderBy('collector_runs.created_at', 'desc')
    .orderBy('collector_runs.id', 'desc')
    .execute();
  const shownRuns = new Map(
    (await showRuns(ctx, lastRuns as RunRow[])).map((run) => [run.metric_source_id, run]),
  );
  const openHandoffs = new Map<string, string>();
  const browserProductIds = [
    ...new Set(rows.filter((row) => isBrowserSource(row.source)).map((row) => row.product_id)),
  ];
  if (browserProductIds.length > 0) {
    const handoffRows = await ctx.trx
      .selectFrom('handoffs as h')
      .innerJoin('browser_sessions as s', (join) =>
        join.onRef('s.org_id', '=', 'h.org_id').onRef('s.id', '=', 'h.session_id'),
      )
      .select(['s.product_id', 'h.session_id'])
      .where('h.org_id', '=', ctx.orgId)
      .where('h.state', 'in', ['open', 'taken'])
      .where('s.kind', '=', 'signed_in')
      .where('s.product_id', 'in', browserProductIds)
      .orderBy('h.opened_at', 'desc')
      .execute();
    for (const row of handoffRows) {
      if (row.product_id !== null && !openHandoffs.has(row.product_id)) {
        openHandoffs.set(row.product_id, row.session_id);
      }
    }
  }
  const hasPaid = rows.some((row) => row.is_paid);
  const knownAdapters = hasPaid ? await adapters() : null;
  for (const row of rows) {
    if (row.state === 'ok' || row.state_reason === null || row.state_reason === '') continue;
    ctx.outside({
      from: 'metric_source',
      source: `${sourceName(row.source)}, source ${row.id}`,
      read_at: row.state_changed_at,
      text: row.state_reason,
    });
  }
  return rows.map((row) => {
    const entry = collectorEntry(row.source);
    const connection = row.connection_id === null ? undefined : connections.get(row.connection_id);
    const keeps = row.expires_after_days;
    let estimated_cost_micros: number | null = null;
    if (row.is_paid && connection !== undefined && knownAdapters !== null) {
      const request = (row.settings as { request?: { kind?: unknown; queries?: unknown } } | null)?.request;
      if (
        request !== undefined &&
        (request.kind === 'volumes' || request.kind === 'related') &&
        Array.isArray(request.queries)
      ) {
        const adapter = knownAdapters.get(connection.provider as ProviderKey);
        const read = adapter?.reads[request.kind === 'volumes' ? 'start_volumes' : 'start_related'];
        const cost = read?.cost_micros?.({
          keywords: request.queries.map(String),
          reference: row.product_id,
        });
        estimated_cost_micros = typeof cost === 'number' && cost >= 0 ? Math.round(cost) : null;
      }
    }
    return {
      id: row.id,
      product_id: row.product_id,
      source: row.source,
      source_name: sourceName(row.source),
      what: entry?.what ?? '',
      target: row.target,
      route: isBrowserSource(row.source) ? 'browser' : 'api',
      metrics: [...(entry?.stores.metrics ?? [])],
      schedule: scheduleOf(row),
      schedule_text: entry?.schedule ?? '',
      rereads_days: entry?.rereads_days ?? null,
      is_on: row.is_on,
      is_paid: row.is_paid,
      state: row.state as MetricSourceState,
      state_changed_at: row.state_changed_at,
      ...standingOf(row, connection),
      connection:
        connection === undefined
          ? null
          : { id: connection.id, label: label(connection), state: connection.state },
      last_run: shownRuns.get(row.id) ?? null,
      last_ok_at: row.last_ok_at,
      next_run_at: row.is_on ? row.next_run_at : null,
      source_keeps: entry?.source_keeps ?? null,
      expires_after_days: keeps,
      days_lost_from:
        keeps === null ? null : addDays(localTime(row.last_ok_at ?? row.created_at, timeZone).date, keeps),
      estimated_cost_micros,
      handoff_session_id: isBrowserSource(row.source) ? (openHandoffs.get(row.product_id) ?? null) : null,
    };
  });
}

/** One word for each source, for the counts over a whole list. */
export async function countStandings(
  ctx: ReadContext,
  rows: readonly SourceRecord[],
): Promise<Record<Standing, number>> {
  const connections = await connectionsOf(
    ctx,
    rows.flatMap(({ connection_id }) => connection_id ?? []),
  );
  const counts: Record<Standing, number> = { healthy: 0, late: 0, at_risk: 0, waits: 0, off: 0 };
  for (const row of rows) counts[standingOf(row, connections.get(row.connection_id ?? '')).standing] += 1;
  return counts;
}

// -------------------------------------------------------------------------------------- what nothing brings

interface ProductFacts {
  readonly id: string;
  readonly type: string;
  readonly stores: string[];
  readonly has_repository: boolean;
  /** The words of its `metric_sources`. */
  readonly sources: string[];
}

/**
 * The collectors of the numbers, in the order of the design. Left out are the paid one, which brings no number
 * by itself, and `post_numbers`, which starts with each post on X and which nobody turns on.
 */
const numbers = [
  'search_console',
  'search_console_inspection',
  'search_console_sitemaps',
  'bing_webmaster',
  'crux',
  'pagespeed',
  'console_screen',
  'analytics',
  'site_logs',
  'appstore_reports',
  'play_reports',
  'android_vitals',
  'chrome_web_store',
  'store_reviews',
  'store_ratings',
  'github_traffic',
  'github_repository',
  'github_activity',
  'package_downloads',
];

const storeOf: Readonly<Record<string, string>> = {
  appstore_reports: 'app_store',
  play_reports: 'google_play',
  android_vitals: 'google_play',
  chrome_web_store: 'chrome_web_store',
};
/** The provider that a store is read through. The other stores have no number to read. */
const providerOfStore: Readonly<Record<string, string>> = {
  app_store: 'app_store_connect',
  google_play: 'google_play',
  chrome_web_store: 'chrome_web_store',
};
/** What a type of product is sold in, for one whose listings nobody named yet. */
const usualStores: Readonly<Record<string, readonly string[]>> = {
  store_app: ['app_store', 'google_play'],
  desktop_plugin: [],
  browser_extension: ['chrome_web_store'],
};
const soldIn = ({ type, stores }: ProductFacts): readonly string[] =>
  stores.length > 0 ? stores : (usualStores[type] ?? []);

function suits(source: string, product: ProductFacts): boolean {
  const store = storeOf[source];
  if (store !== undefined) return soldIn(product).includes(store);
  if (source.startsWith('github_') || source === 'package_downloads') {
    return product.type === 'open_source' || product.has_repository;
  }
  return true;
}

/** What is missing for one source, or null when nothing is. */
interface Gap {
  readonly metrics: readonly string[];
  readonly providers: readonly string[];
  readonly closes: string;
}
type GapOf = (product: ProductFacts, usable: ReadonlySet<string>, entry: CollectorEntry) => Gap | null;

const named = (providers: readonly string[], word: string): string =>
  providers.map(providerName).join(` ${word} `);

/** A source that a person turns on. */
const turnedOn =
  (source: string): GapOf =>
  (_, usable, entry) => {
    const providers = needsConnection(source) ? entry.providers : [];
    const isReady = providers.length === 0 || providers.some((key) => usable.has(key));
    return {
      metrics: entry.stores.metrics,
      providers,
      closes: isReady
        ? 'Turn it on for this product'
        : `Connect ${named(providers, 'or')}, then turn it on for this product`,
    };
  };

/** Reviews and ratings are read by themselves for each listing that is named and whose store can be read. */
const ofListings =
  (isPublic: (store: string) => boolean): GapOf =>
  (product, usable, entry) => {
    const sold = soldIn(product).filter((store) => store in providerOfStore);
    const unnamed = sold.filter((store) => !product.stores.includes(store));
    const providers = sold
      .filter((store) => !isPublic(store))
      .map((store) => providerOfStore[store] ?? store)
      .filter((key) => !usable.has(key));
    if (unnamed.length === 0 && providers.length === 0) return null;
    const steps = [
      ...(providers.length === 0 ? [] : [`connect ${named(providers, 'and')}`]),
      ...(unnamed.length === 0
        ? []
        : [`add its listing in ${unnamed.map(sourceName).join(' and ')} to its sources`]),
    ].join(', and ');
    return {
      metrics: entry.stores.metrics,
      providers,
      closes: steps.charAt(0).toUpperCase() + steps.slice(1),
    };
  };

/** Issues and pull requests come with the repository, once the GitHub App is installed. */
const ofRepository: GapOf = (product, usable, entry) => {
  const isConnected = entry.providers.some((key) => usable.has(key));
  if (isConnected && product.has_repository) return null;
  const providers = isConnected ? [] : entry.providers;
  const steps = [
    ...(isConnected ? [] : [`connect ${named(providers, 'or')}`]),
    ...(product.has_repository ? [] : ['add its repository to its sources']),
  ].join(', and ');
  return {
    metrics: entry.stores.metrics,
    providers,
    closes: steps.charAt(0).toUpperCase() + steps.slice(1),
  };
};

/** The screens that `console_screen` reads, by the first word of what stands on each. */
const screens = [
  { metrics: 'search.', provider: 'google_search_console', store: null },
  { metrics: 'bing.', provider: 'bing_webmaster', store: null },
  { metrics: 'play.', provider: 'google_play', store: 'google_play' },
  { metrics: 'appstore.', provider: 'app_store_connect', store: 'app_store' },
] as const;

/** A number on a screen needs somebody's session there: an account, and no connection. 15 section 4.2. */
const onScreens: GapOf = (product, _, entry) => {
  const shown = screens.filter(({ store }) => store === null || soldIn(product).includes(store));
  const providers = shown.map(({ provider: key }) => key);
  return {
    metrics: entry.stores.metrics.filter((metric) => shown.some((one) => metric.startsWith(one.metrics))),
    providers,
    closes: `Add an account that is signed in at ${named(providers, 'or')}, then turn it on with that account`,
  };
};

const gapOf: Readonly<Record<string, GapOf>> = {
  console_screen: onScreens,
  store_reviews: ofListings(() => false),
  // Apple's ratings stand on its public listing. 11 section 4.3.
  store_ratings: ofListings((store) => store === 'app_store'),
  github_activity: ofRepository,
};

/** The sources that a product has none of, and what would close each gap. */
export async function missingSources(ctx: ReadContext, productId: string | null) {
  const { rows: found } = await sql<ProductFacts>`
    select p.id, p.type,
      array(select distinct s.store from product_sources s where s.org_id = p.org_id and s.product_id = p.id
        and s.removed_at is null and s.store is not null) as stores,
      exists (select from product_sources s where s.org_id = p.org_id and s.product_id = p.id
        and s.removed_at is null and s.repository is not null) as has_repository,
      array(select m.source from metric_sources m where m.org_id = p.org_id and m.product_id = p.id) as sources
    from products p
    where p.org_id = ${ctx.orgId} and p.state <> 'archived'
      and (${productId}::uuid is null or p.id = ${productId}::uuid)
    order by p.name, p.id`.execute(ctx.trx);
  const connected = await ctx.trx
    .selectFrom('connections')
    .select(['provider', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('state', 'in', ['healthy', 'degraded'])
    .execute();
  const usable = new Set(connected.map((row) => row.provider));
  return found.flatMap((product) =>
    numbers.flatMap((source) => {
      const entry = anyCollector(source);
      if (entry === null || product.sources.includes(source) || !suits(source, product)) return [];
      const gap = (gapOf[source] ?? turnedOn(source))(product, usable, entry);
      if (gap === null) return [];
      return [
        {
          product_id: product.id,
          source,
          source_name: sourceName(source),
          what: entry.what,
          metrics: [...gap.metrics],
          providers: [...gap.providers],
          source_keeps: entry.source_keeps,
          closes: gap.closes,
        },
      ];
    }),
  );
}
