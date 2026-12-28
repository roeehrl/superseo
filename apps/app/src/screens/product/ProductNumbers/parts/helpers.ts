/** Funnel step definitions and helpers for ProductNumbers. */
import type { DataOf, ParamsOf } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';

export type MetricQueried = DataOf<'main', 'metric.query'>['items'][number];
export type MetricSource = DataOf<'main', 'metric.source_list'>['items'][number];
export type ProductNumbersWindow = ParamsOf<'ProductNumbers'>['window'];
export type ProductType = NonNullable<Product['type']>;

export const askedWindow = (window: ProductNumbersWindow): string => window.replace('..', '_');

export interface FunnelStep {
  readonly key: keyof typeof stepLabelKeys;
  readonly primaryMetric: string;
  readonly metrics: readonly string[];
  /** No metric exists yet in the platform metric catalog for this funnel step. */
  readonly unmeasured?: true;
}

export const storeComparisonRows = [
  { key: 'impressions', apple: 'appstore.impressions', play: null },
  { key: 'page_views', apple: 'appstore.page_views', play: 'play.listing_visitors' },
  { key: 'installs', apple: 'appstore.first_downloads', play: 'play.installs' },
] as const;

export const stepLabelKeys = {
  impressions: 'productNumbers.step.impressions',
  store_shown: 'productNumbers.step.impressions',
  page_views: 'productNumbers.step.page_views',
  installs: 'productNumbers.step.installs',
  first_use: 'productNumbers.step.first_use',
  kept: 'productNumbers.step.kept',
  weekly_users: 'productNumbers.step.weekly_users',
  uninstalls: 'productNumbers.step.uninstalls',
  visits: 'productNumbers.step.visits',
  downloads: 'productNumbers.step.downloads',
  first_runs: 'productNumbers.step.first_runs',
  visitors: 'productNumbers.step.visitors',
  cloners: 'productNumbers.step.cloners',
  stars: 'productNumbers.step.stars',
  outside_work: 'productNumbers.step.outside_work',
  contributors: 'productNumbers.step.contributors',
  demos: 'productNumbers.step.demos',
  pilots: 'productNumbers.step.pilots',
  customers: 'productNumbers.step.customers',
} as const;

export const funnels: Readonly<Record<ProductType, readonly FunnelStep[]>> = {
  store_app: [
    { key: 'store_shown', primaryMetric: 'appstore.impressions', metrics: ['appstore.impressions'] },
    {
      key: 'page_views',
      primaryMetric: 'appstore.page_views',
      metrics: ['appstore.page_views', 'play.listing_visitors'],
    },
    {
      key: 'installs',
      primaryMetric: 'appstore.first_downloads',
      metrics: ['appstore.first_downloads', 'play.installs'],
    },
    { key: 'first_use', primaryMetric: 'appstore.sessions', metrics: ['appstore.sessions'] },
    { key: 'kept', primaryMetric: 'appstore.kept_7d', metrics: ['appstore.kept_7d'] },
  ],
  browser_extension: [
    { key: 'store_shown', primaryMetric: 'cws.impressions', metrics: ['cws.impressions'] },
    { key: 'page_views', primaryMetric: 'cws.page_views', metrics: ['cws.page_views'] },
    { key: 'installs', primaryMetric: 'cws.installs', metrics: ['cws.installs'] },
    { key: 'weekly_users', primaryMetric: 'cws.users', metrics: ['cws.users'] },
    { key: 'uninstalls', primaryMetric: 'cws.uninstalls', metrics: ['cws.uninstalls'] },
  ],
  desktop_plugin: [
    { key: 'visits', primaryMetric: 'site.sessions', metrics: ['site.sessions'] },
    { key: 'downloads', primaryMetric: 'site.key_events', metrics: ['site.key_events'] },
    // `site.first_runs` is not defined in `packages/api-contract/src/manifest/metrics.ts`.
    { key: 'first_runs', primaryMetric: 'site.first_runs', metrics: [], unmeasured: true },
  ],
  open_source: [
    { key: 'visitors', primaryMetric: 'github.visitors', metrics: ['github.visitors'] },
    { key: 'cloners', primaryMetric: 'github.cloners', metrics: ['github.cloners', 'pkg.downloads'] },
    { key: 'stars', primaryMetric: 'github.stars', metrics: ['github.stars'] },
    {
      key: 'outside_work',
      primaryMetric: 'github.outside_issues',
      metrics: ['github.outside_issues', 'github.outside_prs'],
    },
    { key: 'contributors', primaryMetric: 'github.new_contributors', metrics: ['github.new_contributors'] },
  ],
  appliance: [
    { key: 'impressions', primaryMetric: 'search.impressions', metrics: ['search.impressions'] },
    { key: 'visits', primaryMetric: 'site.sessions', metrics: ['site.sessions'] },
    { key: 'demos', primaryMetric: 'site.key_events', metrics: ['site.key_events'] },
    { key: 'pilots', primaryMetric: 'outcome.trial_started', metrics: ['outcome.trial_started'] },
    { key: 'customers', primaryMetric: 'outcome.customer', metrics: ['outcome.customer'] },
  ],
  business_platform: [
    { key: 'impressions', primaryMetric: 'search.impressions', metrics: ['search.impressions'] },
    { key: 'visits', primaryMetric: 'site.sessions', metrics: ['site.sessions'] },
    { key: 'demos', primaryMetric: 'site.key_events', metrics: ['site.key_events'] },
    { key: 'customers', primaryMetric: 'outcome.customer', metrics: ['outcome.customer'] },
  ],
};

export const collectorStateKeys = {
  healthy: 'productNumbers.collectors.state.healthy',
  late: 'productNumbers.collectors.state.late',
  at_risk: 'productNumbers.collectors.state.at_risk',
  waits: 'productNumbers.collectors.state.waits',
  off: 'productNumbers.collectors.state.off',
} as const;

export const keywordChangeKeys = {
  same: 'productNumbers.keywords.change.same',
  better: 'productNumbers.keywords.change.better',
  worse: 'productNumbers.keywords.change.worse',
  seen_once: 'productNumbers.keywords.change.seen_once',
} as const;
