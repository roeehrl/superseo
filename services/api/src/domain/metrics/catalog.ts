/** The catalog of metrics, and the names of what brings a number. Chapter 15 sections 3 and 7. */
import { type collector, collectors } from '@superseo/api-contract/manifest/collectors';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import { metricOfKey } from '@superseo/api-contract/manifest/metrics';
import type { MetricDefinition } from '@superseo/api-contract/ops/main/metric';
import type { MetricDefs, Trx } from '@superseo/db';
import type { Selectable } from 'kysely';
import { collectorOf } from '../machines/finders.ts';

export type Definition = Selectable<MetricDefs>;

/** The names of what stands in `metric_snapshots.source` and in `metric_sources.source`. */
const names: Readonly<Record<string, string>> = {
  search_console: 'Google Search Console',
  search_console_inspection: 'Google URL Inspection',
  search_console_sitemaps: 'Search Console sitemaps',
  bing_webmaster: 'Bing Webmaster Tools',
  analytics: 'Google Analytics',
  ga4: 'Google Analytics',
  cdn_logs: 'Site logs',
  site_logs: 'Site logs',
  site_crawl: 'The crawl of the site',
  crux: 'Chrome UX Report',
  pagespeed: 'PageSpeed Insights',
  search_status: 'Google Search Status',
  results_page: 'Results page',
  ai_engine: 'AI answer samples',
  coding_agent: 'Trials of coding agents',
  appstore_reports: 'App Store Connect',
  play_reports: 'Google Play reports',
  play_console_screen: 'Play Console, on screen',
  console_screen: 'Numbers on a screen',
  android_vitals: 'Android vitals',
  chrome_web_store: 'Chrome Web Store',
  store: 'The store',
  app_store: 'App Store',
  google_play: 'Google Play',
  store_reviews: 'Store reviews',
  store_ratings: 'Store ratings',
  store_listing: 'The listing in the store',
  store_search: 'Store search',
  github: 'GitHub',
  github_traffic: 'GitHub traffic',
  github_repository: 'GitHub repository',
  github_activity: 'GitHub activity',
  community_profile: 'GitHub community profile',
  security_scorecard: 'Security scorecard',
  homebrew: 'Homebrew',
  npm: 'npm',
  pypi: 'PyPI',
  crates: 'crates.io',
  package_downloads: 'Package registries',
  keyword_data: 'Keyword data',
  post_numbers: 'Numbers of posts',
  network: 'The network',
  listener: 'The Listener',
  mailbox: 'The outreach mailbox',
  person: 'Entered by a person',
  product_form: "The product's own form",
  platform: "The platform's own records",
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  gemini: 'Gemini',
  claude: 'Claude',
  ai_overviews: 'Google AI Overviews',
};

export function sourceName(source: string): string {
  const words = source.replaceAll('_', ' ');
  return names[source] ?? words.charAt(0).toUpperCase() + words.slice(1);
}

export type CollectorEntry = ReturnType<typeof collector>;
const entries: readonly CollectorEntry[] = collectors;

/**
 * What the manifest says of any collector: also of one that starts from a listing or a repository of the product,
 * for which nobody makes a row of `metric_sources`.
 */
export const anyCollector = (source: string): CollectorEntry | null =>
  entries.find(({ key }) => key === `collect.${source}`) ?? null;

/** What the manifest says of the collector behind a word of `metric_sources.source`. */
export function collectorEntry(source: string): CollectorEntry | null {
  const kind = collectorOf(source);
  return kind === null ? null : (entries.find(({ key }) => key === kind) ?? null);
}

/** `search_console` of `collect.search_console`: the word of `metric_sources.source`. Null: no such job. */
export const wordOf = (collector: JobKind | null): string | null =>
  collector?.startsWith('collect.') === true ? collector.slice('collect.'.length) : null;

/** The words of the sources that can bring a metric. */
export const sourcesOf = (metric: string): string[] => [
  ...new Set(
    (metricOfKey(metric)?.sources ?? []).flatMap(({ collector }) => {
      const word = wordOf(collector);
      return word === null ? [] : [word];
    }),
  ),
];

/** The source whose collector writes this part of a metric: that of `homebrew` is `package_downloads`. */
export function collectorOfPart(metric: string, source: string): string | null {
  const found = metricOfKey(metric)?.sources.find(({ provider }) => provider === source);
  return found === undefined ? source : wordOf(found.collector);
}

export const definitionKey = (metric: string): string =>
  metric.startsWith('outcome.') ? 'outcome.*' : metric;

/** The rows of the catalog, by their keys. */
export async function definitionsOf(
  trx: Trx,
  metrics: readonly string[],
): Promise<ReadonlyMap<string, Definition>> {
  const keys = [...new Set(metrics.map(definitionKey))];
  if (keys.length === 0) return new Map();
  const rows = await trx.selectFrom('metric_defs').selectAll().where('key', 'in', keys).execute();
  return new Map(rows.map((row) => [row.key, row]));
}

/** `demo_booked` of `outcome.demo_booked`, in words. */
export const metricName = (metric: string, definition: Definition): string =>
  definition.key === 'outcome.*' && metric !== 'outcome.*'
    ? sourceName(metric.slice('outcome.'.length))
    : definition.name === ''
      ? metric
      : definition.name;

export function showDefinition(row: Definition): MetricDefinition {
  const entry = metricOfKey(row.key);
  return {
    key: row.key,
    name: row.name === '' ? row.key : row.name,
    surface: row.surface,
    unit: row.unit,
    aggregation: row.aggregation,
    definition: row.definition,
    sources: (entry?.sources ?? row.sources.map((provider) => ({ provider, collector: null }))).map(
      ({ provider, collector }) => ({
        source: provider,
        name: sourceName(provider),
        collector: wordOf(collector),
      }),
    ),
    floor: row.floor === null ? null : Number(row.floor),
    fresh_days: row.fresh_days,
    fresh: entry?.fresh ?? null,
    rules: [...(entry?.rules ?? [])],
    how_to_read: row.how_to_read,
    never_conclude: row.never_conclude,
  };
}
