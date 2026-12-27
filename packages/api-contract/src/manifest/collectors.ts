/**
 * Every collector: a scheduled job with no model that reads from outside, except that a number on a screen
 * is read by the Operator. Chapter 04 section 5, chapter 15 section 4, chapter 09 section 4, chapter 10
 * section 4, chapter 11 section 4.3, chapter 12 section 4.2, chapter 13 sections 4.1 and 4.3 and chapter 14
 * section 4.1. Where the table of chapter 15 and an engine chapter differ, the engine chapter is followed.
 *
 * A collector's key is its job kind in `jobs.ts`. Table names are those of chapter 27 and metric keys those
 * of chapter 15 section 7. Every run of a collector of numbers is a row of `collector_runs` with its raw
 * response, so that table is not repeated in an entry that writes elsewhere.
 */
import type { MainOperationName } from '../registry/index.ts';
import type { JobKind } from './jobs.ts';
import type { ProviderKey } from './providers.ts';

/** Whether a run opens a browser, and which kind of session. `sometimes_open_web`: only where a fetch or an API is not enough. */
export type CollectorBrowser =
  'no' | 'open_web' | 'sometimes_open_web' | 'signed_in' | 'open_web_and_signed_in';

interface CollectorEntry {
  /** A job kind of `jobs.ts`. */
  key: JobKind;
  providers: readonly ProviderKey[];
  what: string;
  schedule: string;
  /** The operation that asks for a run beside the schedule. */
  on_demand: MainOperationName | null;
  /** The days a later run reads again, because the source revises them. */
  rereads_days: number | 'all_kept' | null;
  stores: {
    tables: readonly string[];
    metrics: readonly string[];
    /** `samples.kind`, for a collector of samples. */
    sample_kind: 'ai_answer' | 'web_rank' | 'store_rank' | null;
  };
  /** How long the source itself remembers, in words. Null where the design states nothing. */
  source_keeps: string | null;
  /** The same in days (`metric_sources.expires_after_days`), where the design states a number. */
  expires_after_days: number | null;
  /** `metric_sources.state` is `at_risk` after so many days with no good run. */
  at_risk_after_days: number | null;
  browser: CollectorBrowser;
  chapter: string;
  source: string;
  note?: string;
}

const numbers = (tables: readonly string[], metrics: readonly string[] = []) => ({
  tables,
  metrics,
  sample_kind: null,
});

const plain = {
  on_demand: null,
  rereads_days: null,
  source_keeps: null,
  expires_after_days: null,
  at_risk_after_days: null,
  browser: 'no',
} as const;

const answerEngines = ['chatgpt', 'perplexity', 'gemini', 'claude', 'google_ai_overviews'] as const;

export const collectors = [
  // Search
  {
    ...plain,
    key: 'collect.search_console',
    providers: ['google_search_console'],
    what: 'Rows by date, query, page, country and device for each search type, property totals, the branded split and the generative AI scope',
    schedule: 'Daily, one day at a time for each search type',
    on_demand: 'metric.collect',
    rereads_days: 5,
    stores: numbers(
      ['search_rows', 'search_queries', 'metric_sources', 'metric_snapshots'],
      [
        'search.clicks',
        'search.impressions',
        'search.position',
        'search.clicks_branded',
        'search.clicks_unbranded',
        'search.ai_impressions',
        'search.ai_clicks',
      ],
    ),
    chapter: '09',
    source: '09 §3 and §4, 15 §4.2 and §7.1',
  },
  {
    ...plain,
    key: 'collect.search_console_inspection',
    providers: ['google_search_console'],
    what: 'Index state, chosen canonical and last crawl of new and changed pages and of pages with an open finding',
    schedule: 'Daily',
    stores: numbers(
      ['site_pages', 'metric_sources', 'mechanism_checks', 'metric_snapshots'],
      ['search.indexed'],
    ),
    chapter: '09',
    source: '09 §4, 15 §7.1',
  },
  {
    ...plain,
    key: 'collect.search_console_sitemaps',
    providers: ['google_search_console'],
    what: 'Each sitemap’s errors, warnings and last download',
    schedule: 'Daily',
    stores: numbers(['collector_runs', 'metric_sources']),
    chapter: '09',
    source: '09 §4',
    note: 'The chapter names no table for the values',
  },
  {
    ...plain,
    key: 'collect.bing_webmaster',
    providers: ['bing_webmaster'],
    what: 'Query, page, rank, crawl and link methods, and the index state of an address',
    schedule: 'Daily',
    on_demand: 'metric.collect',
    rereads_days: 5,
    stores: numbers(
      ['search_rows', 'search_queries', 'earned_links', 'metric_sources', 'metric_snapshots'],
      ['bing.clicks', 'bing.impressions'],
    ),
    chapter: '09',
    source: '09 §4, 15 §4.2',
    note: 'The chapters state no retention. The mockup Connections says Bing keeps six months',
  },
  {
    ...plain,
    key: 'collect.site_crawl',
    providers: ['customer_site'],
    what: 'Every page from the sitemap and the home page, and one rendered page of each template',
    schedule: 'A full crawl weekly, new and changed pages daily',
    stores: numbers(['site_pages', 'product_sources']),
    browser: 'open_web',
    chapter: '09',
    source: '09 §4',
  },
  {
    ...plain,
    key: 'collect.pagespeed',
    providers: ['pagespeed_insights'],
    what: 'A lab run for one page of each template',
    schedule: 'Weekly',
    stores: numbers(['metric_snapshots', 'annotations'], ['site.speed_lab']),
    chapter: '09',
    source: '09 §4, 15 §7.2',
  },
  {
    ...plain,
    key: 'collect.crux',
    providers: ['crux'],
    what: 'Field Core Web Vitals per page and per site, and their history',
    schedule: 'Weekly',
    stores: numbers(['metric_snapshots'], ['site.speed_field']),
    source_keeps: 'A rolling 28 days',
    expires_after_days: 28,
    at_risk_after_days: 14,
    chapter: '09',
    source: '09 §4, 15 §7.2',
  },
  {
    ...plain,
    key: 'collect.search_status',
    providers: ['google_search_status'],
    what: 'Ranking updates, each recorded as an annotation',
    schedule: 'Daily',
    stores: numbers(['annotations']),
    chapter: '09',
    source: '09 §3 and §4',
  },
  {
    ...plain,
    key: 'sample.web_search',
    providers: ['search_results'],
    what: 'Whether the product is in the top 10 for a tracked query, and whether an AI Overview appeared',
    schedule:
      'Weekly. Daily for up to 10 queries, for 14 days around a change. A changed reading is taken again the next day',
    stores: { tables: ['samples'], metrics: ['search.rank'], sample_kind: 'web_rank' },
    browser: 'open_web',
    chapter: '09',
    source: '09 §4, 15 §4.2',
  },
  {
    ...plain,
    key: 'collect.keyword_data',
    providers: ['keyword_data', 'bing_webmaster'],
    what: 'Volumes and related terms for a batch of candidate queries',
    schedule: 'On demand',
    on_demand: 'metric.collect_paid',
    stores: numbers(['search_queries']),
    chapter: '09',
    source: '09 §3 and §4',
  },
  {
    ...plain,
    key: 'collect.console_screen',
    providers: ['google_search_console', 'bing_webmaster', 'google_play', 'app_store_connect'],
    what: 'Numbers that exist only on a screen: Search Console’s AI query groups, manual actions and links, Bing’s AI report, Play’s listing clicks and benchmarks, both stores’ experiment results',
    schedule: 'Weekly, on reading days and on the day an experiment may be read',
    on_demand: 'metric.collect',
    stores: numbers(
      [
        'metric_snapshots',
        'store_experiments',
        'earned_links',
        'annotations',
        'tasks',
        'chat_threads',
        'chat_messages',
        'metric_sources',
      ],
      ['search.ai_groups', 'bing.ai_citations', 'play.install_clicks', 'play.listing_ctr', 'play.benchmarks'],
    ),
    source_keeps: 'Bing’s AI report shows about 3 months',
    browser: 'signed_in',
    chapter: '04',
    source: '04 §5, 09 §4, 10 §4.4, 11 §4.3, 15 §4.2',
  },

  // Analytics and site logs
  {
    ...plain,
    key: 'collect.analytics',
    providers: ['google_analytics'],
    what: 'Report data, the AI Assistant channel included',
    schedule: 'Daily',
    on_demand: 'metric.collect',
    rereads_days: 14,
    stores: numbers(
      ['metric_snapshots', 'mechanism_checks', 'metric_sources'],
      ['site.sessions', 'site.sessions_ai', 'site.key_events', 'placement.visits'],
    ),
    source_keeps: 'By the property’s own setting',
    chapter: '15',
    source: '15 §4.2 and §7.2',
  },
  {
    ...plain,
    key: 'collect.site_logs',
    providers: ['cdn_logs'],
    what: 'Hits by search crawlers and user fetchers, checked against the addresses each engine publishes',
    schedule: 'Daily',
    stores: numbers(
      ['metric_snapshots', 'audits', 'audit_findings', 'annotations', 'metric_sources'],
      ['site.ai_fetches'],
    ),
    source_keeps: '31 days at the CDN the research read',
    expires_after_days: 31,
    chapter: '10',
    source: '10 §4.4, 15 §4.2',
  },

  // AI answers
  {
    ...plain,
    key: 'sample.answer',
    providers: answerEngines,
    what: 'One prompt asked once on one engine through its consumer interface, with the answer, its sources, a screenshot and the accessibility tree',
    schedule:
      'A weekly round that opens on Monday at 00:00 UTC, each active prompt twice on each engine, at least 6 hours apart',
    on_demand: null,
    stores: {
      tables: ['samples', 'answer_mentions', 'answer_citations'],
      metrics: [
        'answers.named',
        'answers.named_first',
        'answers.cited',
        'answers.sources',
        'answers.no_search',
        'answers.others',
      ],
      sample_kind: 'ai_answer',
    },
    browser: 'open_web_and_signed_in',
    chapter: '10',
    source: '10 §4.1 to §4.3, 15 §4.2 and §7.3',
    note: 'Triggered indirectly by `sample.run` through `sample.round_plan`. An API reading is a separate series with `interface` = `api`, only by a person’s choice. Text is kept as long as the product, screenshots and trees 13 months by default',
  },

  // Stores
  {
    ...plain,
    key: 'collect.appstore_reports',
    providers: ['app_store_connect'],
    what: 'Every new analytics report file: impressions, page views, downloads by source, territory, campaign and page, and usage',
    schedule: 'Daily',
    on_demand: 'metric.collect',
    rereads_days: 5,
    stores: numbers(
      ['metric_snapshots', 'annotations', 'tasks', 'metric_sources'],
      [
        'appstore.impressions',
        'appstore.page_views',
        'appstore.first_downloads',
        'appstore.sessions',
        'appstore.kept_7d',
      ],
    ),
    source_keeps: 'Files are deleted after 35 days, and a report request nobody reads is stopped',
    expires_after_days: 35,
    at_risk_after_days: 9,
    chapter: '11',
    source: '04 §5, 11 §4.3, 15 §4 and §7.4',
  },
  {
    ...plain,
    key: 'collect.play_reports',
    providers: ['google_play'],
    what: 'Each changed monthly report file: visitors and acquisitions by country, traffic source, search term and campaign',
    schedule: 'Daily',
    on_demand: 'metric.collect',
    rereads_days: 'all_kept',
    stores: numbers(['metric_snapshots'], ['play.installs', 'play.listing_visitors']),
    source_keeps: 'Kept. Files appear 3 to 7 days late',
    chapter: '11',
    source: '11 §4.3, 15 §4.2',
  },
  {
    ...plain,
    key: 'collect.android_vitals',
    providers: ['google_play'],
    what: 'Android vitals from the reporting API',
    schedule: 'Daily',
    stores: numbers(['metric_sources', 'audits', 'audit_findings']),
    source_keeps: '28-day figures',
    chapter: '11',
    source: '11 §4.3',
    note: 'Chapter 15 gives no metric key for them. The newest figures are in the settings of the source, and the two gates of 11 §2 row 4 are findings of the listing',
  },
  {
    ...plain,
    key: 'collect.chrome_web_store',
    providers: ['chrome_web_store'],
    what: 'Impressions, page views, installs, uninstalls and users, one call for each dimension',
    schedule: 'Daily',
    on_demand: 'metric.collect',
    rereads_days: 5,
    stores: numbers(
      ['metric_snapshots', 'audits', 'audit_findings'],
      ['cws.impressions', 'cws.page_views', 'cws.installs', 'cws.uninstalls', 'cws.users'],
    ),
    source_keeps: '2 months',
    expires_after_days: 60,
    chapter: '11',
    source: '04 §5, 11 §4.3, 15 §4.2',
    note: 'Two months is assumed for the API itself (11 §4.3). It is written here as 60 days',
  },
  {
    ...plain,
    key: 'collect.store_reviews',
    providers: ['app_store_connect', 'google_play', 'chrome_web_store'],
    what: 'New and changed reviews',
    schedule: 'Every four hours (assumed)',
    stores: numbers(['store_reviews', 'placements'], ['store.reviews']),
    source_keeps: 'Play’s API forgets a review a week after it was written',
    expires_after_days: 7,
    chapter: '11',
    source: '11 §4.3',
    note: 'The week is that of Google Play. The other two stores keep every review. `expires_after_days` is advisory here because this collector is keyed by `product_source_id` rather than `metric_sources`; `metric_source_at_risk` does not monitor it, and `store_reviews` logs `collector_missed_day` in `reviewsUnread`. `store.reviews` is projected at read time from `store_reviews`.',
  },
  {
    ...plain,
    key: 'collect.store_listing',
    providers: [
      'app_store_connect',
      'google_play',
      'chrome_web_store',
      'edge_addons',
      'microsoft_store',
      'firefox_addons',
      'setapp',
      'kvr_audio',
    ],
    what: 'The listing as the store shows it, by the API or the public page. A row only when it differs from the last',
    schedule: 'Daily, every hour after a change is sent until it is live, and on request',
    on_demand: 'store.listing_refresh',
    stores: numbers(['store_listings', 'product_sources', 'placements']),
    browser: 'sometimes_open_web',
    chapter: '11',
    source: '11 §3 and §4.3',
  },
  {
    ...plain,
    key: 'collect.store_ratings',
    providers: ['app_store_connect', 'google_play', 'chrome_web_store'],
    what: 'Ratings: Apple’s public listing per territory, Play’s ratings file, the Chrome Web Store’s API',
    schedule: 'Daily',
    stores: numbers(['metric_snapshots'], ['store.rating']),
    chapter: '11',
    source: '11 §4.3, 15 §7.4',
  },
  {
    ...plain,
    key: 'sample.store_search',
    providers: ['google_play', 'chrome_web_store', 'store_rank_vendor'],
    what: 'Where an app shows for a keyword in one storefront',
    schedule: 'Twice a week per term and storefront. A changed reading is taken again the next day',
    stores: { tables: ['samples'], metrics: ['store.rank'], sample_kind: 'store_rank' },
    browser: 'sometimes_open_web',
    chapter: '11',
    source: '11 §4.3',
    note: '15 §4.2 says weekly. The engine chapter is followed',
  },

  // Open source
  {
    ...plain,
    key: 'collect.github_traffic',
    providers: ['github'],
    what: 'Views, visitors, clones, cloners, per day and for the trailing 14 days, and the top 10 referrers and paths',
    schedule: 'Daily, all 14 days each time, from the hour the App is installed',
    rereads_days: 14,
    stores: numbers(
      ['metric_snapshots', 'mechanism_checks'],
      [
        'github.views',
        'github.visitors',
        'github.clones',
        'github.cloners',
        'github.referrers',
        'github.paths',
      ],
    ),
    source_keeps: '14 days only',
    expires_after_days: 14,
    at_risk_after_days: 3,
    chapter: '12',
    source: '04 §5, 12 §4.2, 15 §4 and §7.5',
  },
  {
    ...plain,
    key: 'collect.github_repository',
    providers: ['github'],
    what: 'Star count and history, forks and release downloads',
    schedule: 'Daily, the star history weekly, and on the `star` event',
    stores: numbers(['metric_snapshots'], ['github.stars', 'github.forks', 'github.release_downloads']),
    source_keeps: 'The history is kept. A download count is a running total',
    chapter: '12',
    source: '12 §4.2, 15 §4.2 and §7.5',
  },
  {
    ...plain,
    key: 'collect.github_activity',
    providers: ['github'],
    what: 'Issues, pull requests, discussions and merges',
    schedule: 'As the App’s events come, and a daily sweep',
    stores: numbers(
      ['opportunities', 'metric_snapshots'],
      ['github.outside_issues', 'github.outside_prs', 'github.new_contributors'],
    ),
    chapter: '12',
    source: '12 §3 and §4.2, 15 §7.5',
    note: 'When no `github_repository` source is active, falls back to writing `github.release_downloads` under `kind: collect.github_repository`. `github_jobs/people.ts` also keeps uncataloged hooks for `github.first_response_hours`, `github.returning_people_28d`, and `github.returning_people_90d` guarded by `metricOfKey`.',
  },
  {
    ...plain,
    key: 'collect.community_profile',
    providers: ['github'],
    what: 'A repository’s community profile',
    schedule: 'Weekly',
    stores: numbers(['audits', 'audit_findings']),
    chapter: '12',
    source: '12 §4.2 and §5.1',
    note: 'The findings are those of the check `community_files`',
  },
  {
    ...plain,
    key: 'collect.security_scorecard',
    providers: ['security_scorecard'],
    what: 'A repository’s public security scorecard',
    schedule: 'Weekly',
    stores: numbers(['audits', 'audit_findings']),
    chapter: '12',
    source: '12 §4.2',
    note: 'The chapter names no table for the value. It is kept as the check `scorecard` of the repository',
  },
  {
    ...plain,
    key: 'collect.package_downloads',
    providers: ['package_registries'],
    what: 'Public download counts of Homebrew, npm, PyPI and crates.io',
    schedule: 'Daily',
    stores: numbers(['metric_snapshots'], ['pkg.downloads']),
    source_keeps: 'PyPI 180 days, crates.io 90 days per version, Homebrew rolling 30, 90 and 365 days',
    expires_after_days: 90,
    at_risk_after_days: 23,
    chapter: '12',
    source: '04 §5, 12 §4.2, 15 §4.2',
    note: 'Set to crates.io (90 days), the shortest expiring daily registry, matching `sourceSchedules` in `metrics.ts`',
  },
  {
    ...plain,
    key: 'collect.list_pull_request',
    providers: ['github'],
    what: 'A pull request on a curated list, with the maintainer’s comments',
    schedule: 'Daily while it is open',
    stores: numbers(['placements', 'venue_listings', 'tasks']),
    chapter: '12',
    source: '12 §4.2 and §5.4',
  },

  // Communities
  {
    ...plain,
    key: 'listen.search',
    providers: [
      'hacker_news',
      'bluesky',
      'mastodon',
      'github',
      'dev_to',
      'stack_exchange',
      'lobsters',
      'product_hunt',
      'youtube',
      'x',
      'threads',
      'web_search',
      'reddit_alert_service',
    ],
    what: 'Candidate conversations for a listening query, by an API, a feed or a plain fetch, inside the paid read budget',
    schedule: 'At the query’s `next_poll_at`. Hacker News every 10 minutes (assumed)',
    stores: numbers(['opportunities', 'listening_queries']),
    browser: 'sometimes_open_web',
    chapter: '13',
    source: '13 §4.1',
    note: 'Open-web search uses `web_search` (SearXNG). Quora, Indie Hackers, Medium, Substack and forums are read by feed or open-web browser and have no provider entry',
  },
  {
    ...plain,
    key: 'listen.keyword_monitor',
    providers: ['reddit'],
    what: 'Reddit’s own keyword monitor, in a session that only reads',
    schedule: 'At the query’s `next_poll_at`',
    stores: numbers(['opportunities', 'listening_queries']),
    browser: 'signed_in',
    chapter: '13',
    source: '13 §4.1 and §4.2',
  },
  {
    ...plain,
    key: 'collect.account_activity',
    providers: [
      'x',
      'bluesky',
      'mastodon',
      'linkedin',
      'youtube',
      'github',
      'dev_to',
      'reddit',
      'hacker_news',
      'product_hunt',
      'threads',
      'lobsters',
    ],
    what: 'A connected account’s public activity and numbers, for its standing and promotional share',
    schedule: 'Daily, and on a standing check',
    on_demand: 'account.standing_check',
    stores: numbers(['accounts']),
    browser: 'sometimes_open_web',
    chapter: '13',
    source: '13 §4.3 and §5.5',
    note: 'Also reads public profiles for Indie Hackers, Medium and Substack (which have no provider entry). Where it cannot be read, as on LinkedIn, the share is `unknown`',
  },
  {
    ...plain,
    key: 'collect.post_numbers',
    providers: ['x'],
    what: 'Numbers of the organization’s own posts on X',
    schedule: 'Daily for 30 days after a post',
    stores: numbers(['metric_snapshots'], ['placement.reactions']),
    source_keeps: 'Private numbers exist only for posts of the last 30 days',
    expires_after_days: 30,
    chapter: '13',
    source: '13 §4.3, 15 §7.6',
    note: '`expires_after_days` is advisory here because this collector is keyed by `placement_id` rather than `metric_sources`; `metric_source_at_risk` does not monitor it, and `gaveUp` logs `collector_missed_day`.',
  },
  {
    ...plain,
    key: 'placement.check_live',
    providers: [
      'x',
      'bluesky',
      'mastodon',
      'linkedin',
      'youtube',
      'github',
      'dev_to',
      'reddit',
      'hacker_news',
      'product_hunt',
      'threads',
      'lobsters',
      'stack_exchange',
    ],
    what: 'Whether a placement is live, by the network’s API, a fetch or an open-web session that is not signed in',
    schedule: '10 minutes, 2, 24 and 48 hours after it is recorded, then day 7 and day 28',
    on_demand: 'placement.check',
    stores: numbers(['placements'], ['placement.live', 'placement.reactions']),
    browser: 'sometimes_open_web',
    chapter: '13',
    source: '13 §4.3',
  },
  {
    ...plain,
    key: 'placement.read_replies',
    providers: [
      'x',
      'bluesky',
      'mastodon',
      'youtube',
      'github',
      'dev_to',
      'reddit',
      'hacker_news',
      'product_hunt',
      'threads',
      'lobsters',
      'stack_exchange',
    ],
    what: 'Replies under a placement',
    schedule:
      'Every few minutes for the first two hours of a launch, hourly for the first day, daily for 14 days (assumed)',
    stores: numbers(['opportunities'], ['conversations.started']),
    browser: 'sometimes_open_web',
    chapter: '13',
    source: '13 §4.3 and §5.10',
    note: 'Comments on LinkedIn cannot be read: the person brings them in',
  },

  // The outreach mailbox
  {
    ...plain,
    key: 'mail.sync',
    providers: ['gmail'],
    what: 'The changes since the last stored point: replies, bounces, complaints and unsubscribes',
    schedule: 'On Gmail’s push notice, and every 10 minutes',
    stores: numbers(
      [
        'mail_threads',
        'mail_messages',
        'mail_health',
        'mailboxes',
        'lead_people',
        'lead_events',
        'mechanism_checks',
        'sequence_enrollments',
        'sequence_messages',
        'suppression',
        'tasks',
      ],
      ['conversations.started'],
    ),
    chapter: '14',
    source: '14 §4.1, 15 §4.2',
  },
  {
    ...plain,
    key: 'mail.full_check',
    providers: ['gmail'],
    what: 'Every open thread checked against the mailbox',
    schedule: 'Each night',
    stores: numbers(['mail_threads', 'mail_messages']),
    chapter: '14',
    source: '14 §4.1',
  },
  {
    ...plain,
    key: 'collect.google_postmaster',
    providers: ['google_postmaster'],
    what: 'Google’s reported spam rate of the sending domain',
    schedule: 'Once a day',
    stores: numbers(['mail_health']),
    chapter: '14',
    source: '14 §4.4 and §12',
    note: 'The pause at 0.3% acts on it',
  },
] as const satisfies readonly CollectorEntry[];

export type CollectorKey = (typeof collectors)[number]['key'];

/** The rules that hold for every collector. Chapter 15 section 4.1. */
export const collectorRules = {
  tries_in_a_day: 5,
  /** When a source is `at_risk`. */
  at_risk_when: "A quarter of the source's memory has passed with no good run",
  /** The raw response is stored first, then values are read from it. Raw files are kept so long by default. */
  raw_file_kept_months: 13,
  states: ['ok', 'late', 'at_risk'],
  /** On first connection it takes everything the source still has, and a source's own day is never converted. */
  first_connection: 'Everything the source still has',
  source: '15 §3 and §4.1, 02 §5',
} as const;

const collectorByKey = new Map<string, CollectorEntry>(collectors.map((entry) => [entry.key, entry]));

export const isCollectorKey = (key: string): key is CollectorKey => collectorByKey.has(key);

export function collector(key: CollectorKey): CollectorEntry {
  const entry = collectorByKey.get(key);
  if (entry === undefined) throw new Error(`Not in the manifest: ${key}`);
  return entry;
}

export const collectorsOf = (key: ProviderKey): readonly CollectorEntry[] =>
  collectors.map((entry): CollectorEntry => entry).filter((entry) => entry.providers.includes(key));
