/**
 * Where a product is found, and this window's reading of each surface: the exposure rose. Chapter 18a sections
 * 2.2 and 9.1, chapter 15 section 7. Every number is one that `metric.query` answers, with its state, its source
 * and its lineage, so a petal and the screen it opens never differ.
 */
import { refuse } from '@superseo/api-contract/ops';
import {
  type Days,
  type MetricValue,
  type NamedWindow,
  namedWindows,
} from '@superseo/api-contract/ops/main/metric';
import {
  daysOfWindow,
  type ProductSurface,
  type ProductType,
  type ProductWindow,
} from '@superseo/api-contract/ops/main/product';
import type { ReadContext } from '../../context.ts';
import { zoneOf } from '../release/slots.ts';
import { addDays, localTime } from '../release/zone.ts';
import { dataOf } from '../sources/index.ts';

const withStores: readonly (ProductType | null)[] = ['store_app', 'browser_extension', 'desktop_plugin'];

/** The surfaces in the order of the rose, clockwise from the north. */
export function surfacesOf(product: {
  readonly type: ProductType | null;
  readonly traits: readonly string[];
  readonly hasRepository: boolean;
}): ProductSurface[] {
  const { type, traits, hasRepository } = product;
  const hasStores = withStores.includes(type);
  // A public repository under an open licence adds the surface to a product of another type.
  const hasCode = type === 'open_source' || (hasRepository && traits.includes('open_licence'));
  return [
    'search',
    'answers',
    ...(hasStores ? (['stores'] as const) : []),
    ...(hasCode ? (['oss'] as const) : []),
    'communities',
    'outreach',
    'site',
  ];
}

export const surfaceNames: Readonly<Record<ProductSurface, string>> = {
  search: 'Search',
  answers: 'AI answers',
  stores: 'Stores',
  oss: 'Open source',
  communities: 'Communities',
  outreach: 'Email outreach',
  site: 'Its own site',
};

const installs: Readonly<Record<string, string>> = {
  app_store: 'appstore.first_downloads',
  google_play: 'play.installs',
  chrome_web_store: 'cws.installs',
};

interface Bearing {
  /** The metrics of the petal itself. */
  readonly own: readonly string[];
  readonly beside: readonly string[];
}

const bearings: Readonly<Record<Exclude<ProductSurface, 'stores' | 'outreach'>, Bearing>> = {
  search: { own: ['search.clicks'], beside: ['search.impressions'] },
  answers: { own: ['site.sessions_ai'], beside: ['answers.named'] },
  oss: { own: ['github.cloners'], beside: ['github.stars', 'pkg.downloads'] },
  communities: { own: ['placement.visits'], beside: ['placement.live'] },
  site: { own: ['site.sessions'], beside: ['site.key_events'] },
};

/** People who answered are counted once under a placement and once by mail. These are the ones by mail. */
const conversations = 'conversations.started';

type Value = MetricValue;
export type AskedWindow = NamedWindow | Days;

/** The window of a call, as the metrics take it. */
export function askedWindow(window: ProductWindow): AskedWindow {
  const named = namedWindows.find((name) => name === window);
  if (named !== undefined) return named;
  const days = daysOfWindow(window);
  if (days === null) throw refuse.invalid('window', 'Give two days as 2026-12-15_2027-01-11.');
  return days;
}

async function query(
  ctx: ReadContext,
  productId: string,
  metrics: readonly string[],
  window: AskedWindow,
  dimensions?: Readonly<Record<string, string>>,
) {
  const { items } = dataOf(
    await ctx.call('metric.query', {
      product_id: productId,
      metrics: [...metrics],
      window: typeof window === 'string' ? window : `${window.from}_${window.to}`,
      limit: 100,
      ...(dimensions === undefined ? {} : { dimensions: { ...dimensions } }),
    }),
  );
  return items.map(({ series: _, ...value }) => value);
}

/** An agent type that has no `metric.query` in its list still reads the product, without its numbers. */
const mayReadNumbers = (ctx: ReadContext): boolean =>
  ctx.caller.kind !== 'platform_agent' || ctx.caller.operations.has('metric.query');

export interface SurfaceReading {
  readonly surface: ProductSurface;
  readonly name: string;
  readonly value: number | null;
  readonly why: string | null;
  readonly readings: Value[];
  readonly beside: Value[];
}

const noNumbers = 'This agent reads no numbers.';
const noStore = 'None of its sources is a listing in a store that counts installs.';

/** What a petal says, from its readings. Several stores are added up, and each stays in sight. */
function petal(surface: ProductSurface, readings: Value[], beside: Value[], none: string): SurfaceReading {
  const known = readings.flatMap(({ value }) => (value === null ? [] : [value]));
  const says = [...new Set(readings.flatMap(({ state_text }) => (state_text === null ? [] : [state_text])))];
  return {
    surface,
    name: surfaceNames[surface],
    value: known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0),
    why: readings.length === 0 ? none : says.length === 0 ? null : says.join(' '),
    readings,
    beside,
  };
}

/** What a rose is read from. `stores` are the stores among the product's sources. */
export interface Rose {
  readonly productId: string;
  readonly surfaces: readonly ProductSurface[];
  readonly stores: readonly (string | null)[];
}

function bearingOf(surface: ProductSurface, { stores }: Rose): Bearing {
  if (surface === 'outreach') return { own: [conversations], beside: [] };
  if (surface !== 'stores') return bearings[surface];
  const own = stores.flatMap((store) => (store === null ? [] : (installs[store] ?? [])));
  return { own: [...new Set(own)], beside: [] };
}

const metricsOf = (surfaces: readonly ProductSurface[], rose: Rose): string[] => [
  ...new Set(
    surfaces.flatMap((surface) => {
      const { own, beside } = bearingOf(surface, rose);
      return [...own, ...beside];
    }),
  ),
];

/**
 * The first day with a whole window behind it, for a product whose numbers are younger than that. Null where the
 * window is whole, or where nothing brings a number yet. Only the numbers of the rose count: what the platform
 * keeps about its own work, such as the days it runs alone, is no reading of the product.
 */
export async function firstReadingOn(
  ctx: ReadContext,
  rose: Rose,
  window: { readonly from: string; readonly to: string },
): Promise<string | null> {
  const { first } = await ctx.trx
    .selectFrom('metric_snapshots')
    .select((eb) => eb.fn.min('day').as('first'))
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', rose.productId)
    .where((eb) => eb('metric_key', '=', eb.fn.any(eb.val(metricsOf(rose.surfaces, rose)))))
    .executeTakeFirstOrThrow();
  const days = Math.round((Date.parse(window.to) - Date.parse(window.from)) / 86_400_000) + 1;
  if (first !== null) return first <= window.from ? null : addDays(first, days);
  const next = await ctx.trx
    .selectFrom('metric_sources')
    .select((eb) => eb.fn.min('next_run_at').as('at'))
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', rose.productId)
    .where('is_on', '=', true)
    .executeTakeFirstOrThrow();
  if (next.at === null) return null;
  // The first run brings the day before it.
  return addDays(localTime(next.at, await zoneOf(ctx.trx, ctx.orgId)).date, days - 1);
}

/** The reading of each surface in a window. */
export async function readSurfaces(
  ctx: ReadContext,
  rose: Rose,
  window: AskedWindow,
): Promise<SurfaceReading[]> {
  const { productId, surfaces } = rose;
  if (!mayReadNumbers(ctx)) return surfaces.map((surface) => petal(surface, [], [], noNumbers));

  const metrics = metricsOf(
    surfaces.filter((surface) => surface !== 'outreach'),
    rose,
  );
  const values = new Map(
    (await query(ctx, productId, metrics, window)).map((value) => [value.metric, value]),
  );
  if (surfaces.includes('outreach')) {
    const [mail] = await query(ctx, productId, [conversations], window, { through: 'mail' });
    if (mail !== undefined) values.set(conversations, mail);
  }
  const pick = (keys: readonly string[]) =>
    keys.flatMap((key) => {
      const value = values.get(key);
      return value === undefined ? [] : [value];
    });
  return surfaces.map((surface) => {
    const { own, beside } = bearingOf(surface, rose);
    return petal(surface, pick(own), pick(beside), surface === 'stores' ? noStore : 'Nothing is read yet.');
  });
}
