/** Shared helpers for Numbers: window conversion, small-number formatting, and surface mappings. */
import type { DataOf, ParamsOf } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';

export type MetricQueried = DataOf<'main', 'metric.query'>['items'][number];
export type MetricSource = DataOf<'main', 'metric.source_list'>['items'][number];
export type NumbersWindow = ParamsOf<'Numbers'>['window'];

export const askedWindow = (window: NumbersWindow): string => window.replace('..', '_');

/** Number of inclusive calendar days in a `{ from, to }` day window. */
export function daysInWindow(window: { readonly from: string; readonly to: string }): number {
  const from = Date.parse(`${window.from}T00:00:00.000Z`);
  const to = Date.parse(`${window.to}T00:00:00.000Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
  return Math.round((to - from) / 86_400_000) + 1;
}

/** Convert a Numbers window to a screen window, preserving 12w as an explicit 84-day `from..to` range. */
export function narrowWindow(
  window: NumbersWindow,
  range?: { readonly from: string; readonly to: string } | null,
  nowMs?: number,
): '28d' | 'prev' | '6w' | `${string}..${string}` {
  if (window !== '12w') return window;
  if (range !== null && range !== undefined) return `${range.from}..${range.to}`;
  if (nowMs !== undefined && Number.isFinite(nowMs)) {
    const dayMs = 86_400_000;
    const endMs = nowMs - dayMs;
    const from = new Date(endMs - 83 * dayMs).toISOString().slice(0, 10);
    const to = new Date(endMs).toISOString().slice(0, 10);
    return `${from}..${to}`;
  }
  return '6w';
}

export const surfaceOrder = [
  'search',
  'answers',
  'stores',
  'oss',
  'communities',
  'outreach',
  'site',
] as const;
export type MatrixSurface = (typeof surfaceOrder)[number];

export const primaryMetricBySurface: Readonly<Record<MatrixSurface, readonly string[]>> = {
  search: ['search.clicks'],
  answers: ['answers.named'],
  stores: ['appstore.first_downloads', 'play.installs', 'cws.installs'],
  oss: ['github.stars'],
  communities: ['conversations.started'],
  outreach: ['conversations.started'],
  site: ['site.sessions'],
};

export const surfaceLabelKeys = {
  search: 'numbers.surface.search',
  answers: 'numbers.surface.answers',
  stores: 'numbers.surface.stores',
  oss: 'numbers.surface.oss',
  communities: 'numbers.surface.communities',
  outreach: 'numbers.surface.outreach',
  site: 'numbers.surface.site',
} as const;

export const surfaceAboutKeys = {
  search: 'numbers.surface.search_about',
  answers: 'numbers.surface.answers_about',
  stores: 'numbers.surface.stores_about',
  oss: 'numbers.surface.oss_about',
  communities: 'numbers.surface.communities_about',
  outreach: 'numbers.surface.outreach_about',
  site: 'numbers.surface.site_about',
} as const;

export const collectorStateKeys = {
  healthy: 'numbers.collectors.state.healthy',
  late: 'numbers.collectors.state.late',
  at_risk: 'numbers.collectors.state.at_risk',
  waits: 'numbers.collectors.state.waits',
  off: 'numbers.collectors.state.off',
} as const;

export const collectorNeedsKeys = {
  reconnect: 'numbers.collectors.needs.reconnect',
  resume_connection: 'numbers.collectors.needs.resume_connection',
  repair: 'numbers.collectors.needs.repair',
  turn_on: 'numbers.collectors.needs.turn_on',
} as const;

export const runStateKeys = {
  queued: 'numbers.runs.state.queued',
  running: 'numbers.runs.state.running',
  ok: 'numbers.runs.state.ok',
  failed: 'numbers.runs.state.failed',
} as const;

export const outcomeTypeKeys = {
  demo_booked: 'numbers.outcome.demo_booked',
  trial_started: 'numbers.outcome.trial_started',
  customer: 'numbers.outcome.customer',
  coverage_published: 'numbers.outcome.coverage_published',
  review_published: 'numbers.outcome.review_published',
  video_published: 'numbers.outcome.video_published',
  listing_placed: 'numbers.outcome.listing_placed',
  sponsorship_booked: 'numbers.outcome.sponsorship_booked',
  partner_active: 'numbers.outcome.partner_active',
} as const;

/** Metrics whose lower values are better. */
export const lowerIsBetter = new Set([
  'search.position',
  'search.rank',
  'store.rank',
  'cws.uninstalls',
  'ops.request_wait_hours',
]);

/** Whether a product type typically has this surface (mirrors backend surfacesOf). */
export function hasSurface(product: Product, surface: MatrixSurface): boolean {
  const type = product.type;
  if (type === null) return surface === 'search' || surface === 'answers' || surface === 'site';
  if (surface === 'stores')
    return type === 'store_app' || type === 'browser_extension' || type === 'desktop_plugin';
  if (surface === 'oss') return type === 'open_source';
  return true;
}

/** 15 §11.1: three-rung confidence ladder (18a §14 row 11). */
export type Rung = 'counted' | 'direction' | 'holds';

export function rungOf(item: MetricQueried): Rung {
  if (item.change === 'up' || item.change === 'down') {
    if (item.unit === 'share' || item.unit === 'rate') {
      return item.base !== null && item.base >= 100 ? 'holds' : 'direction';
    }
    return item.value !== null && item.value >= 30 && item.previous !== null && item.previous >= 30
      ? 'holds'
      : 'direction';
  }
  if (item.difference !== null && item.difference !== 0) {
    if (item.unit === 'share' || item.unit === 'rate') {
      return item.base !== null && item.base >= 100 ? 'direction' : 'counted';
    }
    if ((item.value !== null && item.value < 30) || (item.previous !== null && item.previous < 30)) {
      return 'counted';
    }
    return 'direction';
  }
  return 'counted';
}

export function isSmallNumber(item: MetricQueried): boolean {
  if (item.unit === 'share' || item.unit === 'rate') {
    return item.base !== null && item.base < 100;
  }
  return (item.value !== null && item.value < 30) || (item.previous !== null && item.previous < 30);
}
