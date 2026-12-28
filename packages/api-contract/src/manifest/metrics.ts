/**
 * Every number the product shows, and the rules that say how a number may be read. Chapter 15, with the
 * section "The numbers" of each engine chapter (09 §7, 10 §7, 11 §7, 12 §7, 13 §7, 14 §12).
 *
 * `metrics` is the catalog of `metric_defs` (15 §7): one entry for each key, in the chapter's order, in
 * words the seed of that table is made from. `engineMeasures` holds the rows of the engine chapters' tables,
 * in the names those tables write. A row that has no metric key in chapter 15 has an empty `metrics`.
 *
 * What chapter 15 leaves to the columns of `metric_defs`, and how it is filled here:
 *   `surface`      an engine key. Chapter 15 gives it only for the numbers of §7.9 (`measure`).
 *   `name`         the words the chapters use for the number.
 *   `unit` and `aggregation`  read from the row's own words ("yes or no", "as daily differences", "median").
 * A `collector` is a job kind of `jobs.ts`. Null means that no scheduled job brings the value: a person
 * enters it, or it is counted from the platform's own records.
 *
 * Data only, with lookups.
 */
import { z } from 'zod';
import type { MainOperationName } from '../registry/index.ts';
import type { JobKind } from './jobs.ts';
import type { EngineKey } from './task-kinds.ts';

/** The screens that draw a number. Chapters 18a and 18b, and section "The screens" of each engine chapter. */
export type MeasureScreen =
  | 'Main'
  | 'WeeklyReview'
  | 'ProductOverview'
  | 'ProductNumbers'
  | 'ProductSearch'
  | 'ProductAIAnswers'
  | 'AnswerPrompt'
  | 'AnswerSources'
  | 'AgentReadiness'
  | 'ProductStores'
  | 'ProductOpenSource'
  | 'ProductCommunities'
  | 'Opportunities'
  | 'Placements'
  | 'Leads'
  | 'LeadDetail'
  | 'Sequences'
  | 'SequenceDetail'
  | 'Mailboxes'
  | 'Accounts'
  | 'Connections'
  | 'Numbers'
  | 'NumberLineage'
  | 'Insights'
  | 'StandingApprovals'
  | 'StandingApprovalDetail'
  | 'AdminCustomers';

// ---------------------------------------------------------------------------------------------------
// Windows, readings and small numbers
// ---------------------------------------------------------------------------------------------------

/** Windows and readings. Chapter 15 section 5. */
export const windowRules = {
  window_days: 28,
  compared_with_days: 28,
  window: 'The 28 days that ended yesterday, beside the 28 days before them',
  block:
    'A fixed 28 days for one product, counted from the day the product was registered. Blocks do not move',
  block_days: 28,
  sampling_rounds_in_block: 4,
  reading_after_close_days: 7,
  late_source_wait_days: 7,
  read_again: 'At the next reading, the block before is read once more',
  changes_per_subject_per_block: 1,
  provisional:
    "The value's last days can still be revised by its source. It is shown, and marked. A window ends on the last final day",
  days: "A value keeps the source's own day and time zone. Days are never converted",
  source: '15 §5',
  note: 'The late source wait is from 15 §18',
} as const;

/** How a number is shown. Chapter 15 section 11.1. */
export const smallNumberRules = {
  percentage_min_each_window: 30,
  rate_percentage_min_base: 100,
  change_rule: 'The difference is more than twice the square root of the two counts added together',
  cases: [
    {
      case: 'A count under 30 in either window',
      shown_as: 'The count and the difference in units: "23, 9 more"',
    },
    { case: 'A percentage change', shown_as: 'Only when both windows hold 30 or more' },
    { case: 'A rate with under 100 in its base', shown_as: '"9 of 38"' },
    { case: 'A rate with 100 or more in its base', shown_as: 'A percentage with its range' },
    { case: 'A value the source withheld', shown_as: '"under 5", or "withheld", never 0' },
    {
      case: '"A change"',
      shown_as:
        'Said only when the difference is more than twice the square root of the two counts added together',
    },
  ],
  never: [
    'A withheld value is never a zero',
    'A missing value is never estimated or filled in',
    'A value that cannot name its source and its last day is not shown',
  ],
  source: '15 §11.1',
} as const;

/** Whether a difference between two counts may be called a change. Chapter 15 section 11.1. */
export function isCountChange(before: number, after: number): boolean {
  return Math.abs(after - before) > 2 * Math.sqrt(before + after);
}

// ---------------------------------------------------------------------------------------------------
// The metric catalog
// ---------------------------------------------------------------------------------------------------

export type MetricUnit =
  | 'count'
  | 'share'
  | 'rate'
  | 'place'
  | 'yes_no'
  | 'share_band'
  | 'web_vitals'
  | 'stars'
  | 'days'
  | 'hours'
  | 'words';

export type MetricAggregation =
  /** The days of the window are added up. */
  | 'sum'
  /** One count over another, over the window. */
  | 'ratio'
  /** Averaged, weighted by impressions. */
  | 'weighted_average'
  /** The last value read. Days are not added up. */
  | 'latest'
  /** The difference of a running total between two readings, added up. */
  | 'daily_difference'
  /** Answers that name or cite, over all good answers. */
  | 'share_of_answers'
  | 'median';

export type MetricProvider =
  | 'search_console'
  | 'bing_webmaster'
  | 'analytics'
  | 'cdn_logs'
  | 'crux'
  | 'pagespeed'
  | 'results_page'
  | 'ai_engine'
  | 'coding_agent'
  | 'appstore_reports'
  | 'play_reports'
  | 'play_console_screen'
  | 'chrome_web_store'
  | 'store'
  | 'store_search'
  | 'github'
  | 'homebrew'
  | 'npm'
  | 'pypi'
  | 'crates'
  | 'network'
  | 'x'
  | 'listener'
  | 'mailbox'
  | 'person'
  | 'product_form'
  | 'platform';

export interface MetricSource {
  provider: MetricProvider;
  collector: JobKind | null;
}

export type MetricWindow =
  /** The 28 days of chapter 15 section 5. */
  | 'days_28'
  /** As read, with its date. */
  | 'as_read'
  /** One reading a week. */
  | 'weekly_reading'
  /** The source's own rolling 28 days. */
  | 'rolling_28'
  /** Each run of a trial. */
  | 'per_trial'
  /** The value at the end of a day. */
  | 'day_value';

export interface MetricEntry {
  /** `metric_defs.key`. */
  key: string;
  surface: EngineKey;
  name: string;
  unit: MetricUnit;
  aggregation: MetricAggregation;
  /** How it is computed. Null: it is read as is. */
  computed: string | null;
  sources: readonly MetricSource[];
  /** How far behind the source runs, in the chapter's words, and in days where it is a matter of days. */
  fresh: string;
  fresh_days: number | null;
  window: MetricWindow;
  /** `metric_defs.floor`: the base under which a value or a rate is not shown. Null: no number is given. */
  floor: number | null;
  /** The floor and threshold rules, the general ones of `smallNumberRules` apart. */
  rules: readonly string[];
  how_to_read: string;
  never_conclude: string;
  screens: readonly MeasureScreen[];
  source: string;
  note?: string;
}

const searchConsole = [{ provider: 'search_console', collector: 'collect.search_console' }] as const;
const bingApi = [{ provider: 'bing_webmaster', collector: 'collect.bing_webmaster' }] as const;
const analytics = [{ provider: 'analytics', collector: 'collect.analytics' }] as const;
const aiEngines = [{ provider: 'ai_engine', collector: 'sample.answer' }] as const;
const appleReports = [{ provider: 'appstore_reports', collector: 'collect.appstore_reports' }] as const;
const chromeStore = [{ provider: 'chrome_web_store', collector: 'collect.chrome_web_store' }] as const;
const playReports = [{ provider: 'play_reports', collector: 'collect.play_reports' }] as const;
const playScreen = [{ provider: 'play_console_screen', collector: 'collect.console_screen' }] as const;
const githubTraffic = [{ provider: 'github', collector: 'collect.github_traffic' }] as const;
const githubRepository = [{ provider: 'github', collector: 'collect.github_repository' }] as const;
const githubActivity = [{ provider: 'github', collector: 'collect.github_activity' }] as const;
const platformRecords = [{ provider: 'platform', collector: null }] as const;

const searchScreens = ['ProductSearch', 'ProductNumbers', 'Numbers', 'NumberLineage'] as const;
const siteScreens = ['ProductNumbers', 'Numbers', 'NumberLineage'] as const;
const storeScreens = ['ProductStores', 'ProductNumbers', 'Numbers', 'NumberLineage'] as const;
const ossScreens = ['ProductOpenSource', 'ProductNumbers', 'Numbers', 'NumberLineage'] as const;

const noSearchRankNote = 'A place below 10 is kept and marked low confidence (15 §8.2)';
const sampleRules = [
  'One prompt on one engine is always "3 of 8", with a Wilson score interval',
  'Under 10 needs: no pooled range, counts per prompt only',
  'A cell with fewer than 6 good runs of 8 is "thin" and stays out of pooled figures',
  'An engine with over a fifth of its cells thin is "incomplete" for that block',
] as const;
const appleFloor = [
  'Apple withholds a value under 5: it reads "under 5", never 0',
  'Small values also carry noise',
] as const;
const storeChannelFloor = 'Apple shows a campaign only after five first-time downloads';
const githubForgets = 'GitHub returns the last 14 days only. A site outside the top 10 is unseen, not zero';

/** The whole catalog of `metric_defs`. Chapter 15 section 7. */
export const metrics = [
  // 7.1 Search
  {
    key: 'search.clicks',
    surface: 'search',
    name: 'Clicks',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: searchConsole,
    fresh: '3 days',
    fresh_days: 3,
    window: 'days_28',
    floor: null,
    rules: ['Below 30 in a window, the count is shown and no percentage', 'Final days only'],
    how_to_read:
      "Visits from Google's results. Totals are read without the query and page breakdown, which drops rows",
    never_conclude:
      'Anything from a break in the series that an annotation explains, such as the fall in impressions when 100-result pages ended. That a move from 3 to 6 is growth',
    screens: ['ProductSearch', 'ProductNumbers', 'Numbers', 'NumberLineage', 'ProductOverview', 'Main'],
    source: '15 §7.1',
  },
  {
    key: 'search.impressions',
    surface: 'search',
    name: 'Impressions',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: searchConsole,
    fresh: '3 days',
    fresh_days: 3,
    window: 'days_28',
    floor: null,
    rules: ['It includes being shown inside AI features'],
    how_to_read: 'Times a page was shown. Totals are read without the query and page breakdown',
    never_conclude:
      'Anything from a break in the series that an annotation explains. That people read the page',
    screens: searchScreens,
    source: '15 §7.1',
  },
  {
    key: 'search.ctr',
    surface: 'search',
    name: 'Click rate',
    unit: 'rate',
    aggregation: 'ratio',
    computed: 'Clicks over impressions',
    sources: searchConsole,
    fresh: '3 days',
    fresh_days: 3,
    window: 'days_28',
    floor: 100,
    rules: ['Shown from 100 impressions'],
    how_to_read: 'Clicks over impressions. Read beside whether an AI Overview was shown',
    never_conclude: 'A cause. It moves with the mix of queries. That the title got worse',
    screens: searchScreens,
    source: '15 §7.1',
  },
  {
    key: 'search.position',
    surface: 'search',
    name: 'Average position',
    unit: 'place',
    aggregation: 'weighted_average',
    computed: "The average place of the organization's own pages, weighted by impressions",
    sources: searchConsole,
    fresh: '3 days',
    fresh_days: 3,
    window: 'days_28',
    floor: 100,
    rules: ['Shown with its impressions, and only from 100 impressions'],
    how_to_read: "The average place of the organization's own pages, weighted by impressions",
    never_conclude:
      'A rank. It says nothing where the site was not shown, and nothing about others. That the product "ranks number 4"',
    screens: searchScreens,
    source: '15 §7.1',
    note: 'The floor of 100 impressions is from 09 §7',
  },
  {
    key: 'search.clicks_branded',
    surface: 'search',
    name: 'Branded clicks',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: searchConsole,
    fresh: '3 days',
    fresh_days: 3,
    window: 'days_28',
    floor: null,
    rules: ["The platform's own list of the product's names where volume is too low for the source's split"],
    how_to_read:
      'Branded clicks are the trace of everything that cannot be tagged: word of mouth, an assistant naming the product',
    never_conclude: 'That a rise came from one action. That non-branded pages caused branded demand',
    screens: searchScreens,
    source: '15 §7.1',
  },
  {
    key: 'search.clicks_unbranded',
    surface: 'search',
    name: 'Non-branded clicks',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: searchConsole,
    fresh: '3 days',
    fresh_days: 3,
    window: 'days_28',
    floor: null,
    rules: ["The platform's own list of the product's names where volume is too low for the source's split"],
    how_to_read: "Clicks outside Search Console's branded filter",
    never_conclude: 'That a rise came from one action. That non-branded pages caused branded demand',
    screens: searchScreens,
    source: '15 §7.1',
  },
  {
    key: 'search.indexed',
    surface: 'search',
    name: 'Index state',
    unit: 'yes_no',
    aggregation: 'latest',
    computed: null,
    sources: [{ provider: 'search_console', collector: 'collect.search_console_inspection' }],
    fresh: 'Same day',
    fresh_days: 0,
    window: 'as_read',
    floor: null,
    rules: ['It reports the indexed copy only'],
    how_to_read: 'Yes or no for one address. A mechanism, not a statistic',
    never_conclude: '',
    screens: ['ProductSearch', 'ProductNumbers', 'NumberLineage', 'WeeklyReview'],
    source: '15 §7.1',
    note: 'The chapter leaves "never conclude" empty for this metric',
  },
  {
    key: 'search.ai_impressions',
    surface: 'answers',
    name: "Impressions inside Google's AI features",
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: searchConsole,
    fresh: '3 days',
    fresh_days: 3,
    window: 'days_28',
    floor: null,
    rules: [],
    how_to_read:
      "Pages shown inside Google's AI features. AI Overviews and AI Mode together, with no query and no position",
    never_conclude: 'Which queries, or which of the two features',
    screens: ['ProductAIAnswers', 'ProductSearch', 'NumberLineage'],
    source: '15 §7.1',
  },
  {
    key: 'search.ai_clicks',
    surface: 'answers',
    name: "Clicks from Google's AI features",
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: searchConsole,
    fresh: '3 days',
    fresh_days: 3,
    window: 'days_28',
    floor: null,
    rules: ['Clicks through the API are unconfirmed (test 6 of chapter 06)'],
    how_to_read: "Clicks from Google's AI features, AI Overviews and AI Mode together",
    never_conclude: 'Which queries, or which of the two features',
    screens: ['ProductAIAnswers', 'ProductSearch', 'NumberLineage'],
    source: '15 §7.1',
  },
  {
    key: 'search.ai_groups',
    surface: 'answers',
    name: 'Query groups in AI features',
    unit: 'share_band',
    aggregation: 'latest',
    computed: null,
    sources: [{ provider: 'search_console', collector: 'collect.console_screen' }],
    fresh: 'Weekly',
    fresh_days: 7,
    window: 'weekly_reading',
    floor: 100,
    rules: ['Shares in bands of 20 points, and only for groups over 100 impressions'],
    how_to_read: 'Grouped queries with a share in 20-point bands',
    never_conclude: 'A precise share',
    screens: ['ProductAIAnswers', 'ProductSearch', 'NumberLineage'],
    source: '15 §7.1',
  },
  {
    key: 'search.rank',
    surface: 'search',
    name: 'Top 10 or not',
    unit: 'place',
    aggregation: 'latest',
    computed: null,
    sources: [{ provider: 'results_page', collector: 'sample.web_search' }],
    fresh: 'Weekly',
    fresh_days: 7,
    window: 'weekly_reading',
    floor: null,
    rules: ['A change is reported only after it was seen on two separate days', noSearchRankNote],
    how_to_read: 'In the top 10 or not, and where',
    never_conclude: 'A change seen on one day. A place below 10 as exact',
    screens: searchScreens,
    source: '15 §7.1',
  },
  {
    key: 'bing.clicks',
    surface: 'search',
    name: 'Bing clicks',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: bingApi,
    fresh: '3 days',
    fresh_days: 3,
    window: 'days_28',
    floor: null,
    rules: [],
    how_to_read: 'As for Google, on a smaller share of searches',
    never_conclude:
      'Anything from a break in the series that an annotation explains. That a move from 3 to 6 is growth',
    screens: searchScreens,
    source: '15 §7.1',
    note: 'The chapter reads it "as for Google"',
  },
  {
    key: 'bing.impressions',
    surface: 'search',
    name: 'Bing impressions',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: bingApi,
    fresh: '3 days',
    fresh_days: 3,
    window: 'days_28',
    floor: null,
    rules: [],
    how_to_read: 'As for Google, on a smaller share of searches',
    never_conclude: 'That people read the page',
    screens: searchScreens,
    source: '15 §7.1',
    note: 'The chapter reads it "as for Google"',
  },
  {
    key: 'bing.ai_citations',
    surface: 'answers',
    name: 'Bing citations and grounding queries',
    unit: 'count',
    aggregation: 'latest',
    computed: null,
    sources: [{ provider: 'bing_webmaster', collector: 'collect.console_screen' }],
    fresh: 'Weekly',
    fresh_days: 7,
    window: 'weekly_reading',
    floor: null,
    rules: ['A sample. About three months are kept on screen'],
    how_to_read:
      "How often a page was cited in Copilot and Bing's answers, and the phrases the AI searched for. Good material for prompts",
    never_conclude: 'Clicks. Bing does not report them. Anything about other sites',
    screens: ['ProductAIAnswers', 'ProductSearch', 'NumberLineage'],
    source: '15 §7.1',
  },

  // 7.2 The product's own site
  {
    key: 'site.sessions',
    surface: 'search',
    name: 'Visits',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: analytics,
    fresh: '1 day, settling for 2',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: ['Split by channel, source and tag'],
    how_to_read: 'Visits, split by how they arrived',
    never_conclude: 'That "direct" means typed in. It holds every visit with no referrer',
    screens: siteScreens,
    source: '15 §7.2',
  },
  {
    key: 'site.sessions_ai',
    surface: 'answers',
    name: 'Visits from assistants',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: analytics,
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: ['A floor: apps that pass no referrer land in direct'],
    how_to_read: 'Visits sent by assistants that pass a referrer',
    never_conclude: 'The size of AI traffic. That few visits mean few answers',
    screens: ['ProductAIAnswers', 'ProductNumbers', 'NumberLineage'],
    source: '15 §7.2',
  },
  {
    key: 'site.key_events',
    surface: 'search',
    name: 'Key events',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: analytics,
    fresh: 'Provisional for 12 days',
    fresh_days: 12,
    window: 'days_28',
    floor: null,
    rules: ['By tag. Credit is provisional for 12 days'],
    how_to_read: 'Sign-ups, demo requests, download clicks, as the organization defined them',
    never_conclude: 'Credit for a recent event before it settles',
    screens: siteScreens,
    source: '15 §7.2',
  },
  {
    key: 'site.ai_fetches',
    surface: 'answers',
    name: 'Fetches by AI engines',
    unit: 'count',
    aggregation: 'sum',
    computed: "Hits checked against the engines' published addresses",
    sources: [{ provider: 'cdn_logs', collector: 'collect.site_logs' }],
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: [
      'Three kinds of visit: training crawls, search-index crawls, and fetches made while answering a person',
      'A site with no such CDN shows "not connected"',
    ],
    how_to_read: 'The third kind is the nearest sign that an assistant used the page',
    never_conclude: 'That a person saw the answer. A count of people',
    screens: ['ProductAIAnswers', 'ProductNumbers', 'NumberLineage'],
    source: '15 §7.2',
  },
  {
    key: 'site.speed_field',
    surface: 'search',
    name: 'Core Web Vitals',
    unit: 'web_vitals',
    aggregation: 'latest',
    computed: null,
    sources: [{ provider: 'crux', collector: 'collect.crux' }],
    fresh: '28 days, rolling',
    fresh_days: 28,
    window: 'rolling_28',
    floor: null,
    rules: [
      'At the 75th percentile: largest paint within 2.5 seconds, interaction under 200 milliseconds, layout shift under 0.1',
    ],
    how_to_read: 'Loading, response and stability for real visitors. A fix shows fully after 28 days',
    never_conclude:
      'That a missing record is a fault. It means too little traffic. That a lab pass means a field pass',
    screens: ['ProductSearch', 'NumberLineage'],
    source: '15 §7.2',
    note: 'The passing levels are the Speed check of 09 §5.1',
  },
  {
    key: 'site.speed_lab',
    surface: 'search',
    name: 'Lab speed',
    unit: 'web_vitals',
    aggregation: 'latest',
    computed: null,
    sources: [{ provider: 'pagespeed', collector: 'collect.pagespeed' }],
    fresh: 'On demand',
    fresh_days: null,
    window: 'as_read',
    floor: null,
    rules: ['One page of each template'],
    how_to_read: 'The same measures on a simulated phone',
    never_conclude: 'Real-user speed',
    screens: ['ProductSearch', 'NumberLineage'],
    source: '15 §7.2',
  },

  // 7.3 AI answers
  {
    key: 'answers.named',
    surface: 'answers',
    name: 'Share of answers that name the product',
    unit: 'share',
    aggregation: 'share_of_answers',
    computed: 'Named answers over all good answers, with its range',
    sources: aiEngines,
    fresh: 'Weekly rounds',
    fresh_days: 7,
    window: 'days_28',
    floor: null,
    rules: sampleRules,
    how_to_read: 'The share of answers that name the product, with its range. Stored per engine',
    never_conclude:
      "A rank in an engine. One engine's figure from another's. A leader among products whose ranges overlap. A change that is inside the range",
    screens: ['ProductAIAnswers', 'AnswerPrompt', 'Numbers', 'NumberLineage', 'ProductOverview', 'Main'],
    source: '15 §7.3',
  },
  {
    key: 'answers.named_first',
    surface: 'answers',
    name: 'Named first',
    unit: 'share',
    aggregation: 'share_of_answers',
    computed: 'Answers that name the product first over all good answers',
    sources: aiEngines,
    fresh: 'Weekly rounds',
    fresh_days: 7,
    window: 'days_28',
    floor: null,
    rules: sampleRules,
    how_to_read: 'The share that name it first. Much less stable than being named',
    never_conclude: 'A leader, when two shares are close. That the product "is number one"',
    screens: ['ProductAIAnswers', 'AnswerPrompt', 'NumberLineage'],
    source: '15 §7.3',
  },
  {
    key: 'answers.cited',
    surface: 'answers',
    name: "The product's own pages cited",
    unit: 'share',
    aggregation: 'share_of_answers',
    computed: "Answers that cite one of the organization's pages over all good answers",
    sources: aiEngines,
    fresh: 'Weekly rounds',
    fresh_days: 7,
    window: 'days_28',
    floor: null,
    rules: sampleRules,
    how_to_read: "The share that cite one of the organization's pages",
    never_conclude: 'A rank in an engine',
    screens: ['ProductAIAnswers', 'AnswerPrompt', 'AnswerSources', 'NumberLineage'],
    source: '15 §7.3',
    note: 'The chapter leaves "never conclude" empty; the rule on ranks of 15 §12.2 is given',
  },
  {
    key: 'answers.sources',
    surface: 'answers',
    name: 'Sources, and whether the product is on them',
    unit: 'share',
    aggregation: 'share_of_answers',
    computed: 'For each cited site, the answers that cite it over all good answers',
    sources: aiEngines,
    fresh: 'Weekly rounds',
    fresh_days: 7,
    window: 'days_28',
    floor: null,
    rules: ['A source that at least 3% of answers cite is fetched and checked for the product'],
    how_to_read: 'For each cited site, the share of answers that cite it, and whether the product is on it',
    never_conclude:
      'That being listed there will change the answer, or that being added to a page will move the share by that much',
    screens: ['AnswerSources', 'ProductAIAnswers', 'NumberLineage'],
    source: '15 §7.3',
  },
  {
    key: 'answers.no_search',
    surface: 'answers',
    name: 'Answers with no search',
    unit: 'share',
    aggregation: 'share_of_answers',
    computed: 'Answers for which the engine did not search over all good answers',
    sources: aiEngines,
    fresh: 'Weekly rounds',
    fresh_days: 7,
    window: 'days_28',
    floor: null,
    rules: sampleRules,
    how_to_read:
      'The share where the engine did not search. These count, since a new product is invisible there',
    never_conclude: 'A rank in an engine',
    screens: ['ProductAIAnswers', 'NumberLineage'],
    source: '15 §7.3',
    note: 'The chapter leaves "never conclude" empty; the rule on ranks of 15 §12.2 is given',
  },
  {
    key: 'answers.others',
    surface: 'answers',
    name: "Other products' shares",
    unit: 'share',
    aggregation: 'share_of_answers',
    computed: 'For each other product named, the answers that name it over all good answers',
    sources: aiEngines,
    fresh: 'Weekly rounds',
    fresh_days: 7,
    window: 'days_28',
    floor: null,
    rules: ['The shares overlap, because one answer can name several'],
    how_to_read: 'The share for each other product named',
    never_conclude: 'Anything about that product beyond these prompts. A share of the market',
    screens: ['ProductAIAnswers', 'NumberLineage'],
    source: '15 §7.3',
  },
  {
    key: 'agents.completed',
    surface: 'answers',
    name: 'Agent trials',
    unit: 'count',
    aggregation: 'latest',
    computed: 'Of the coding agents asked to install and use it from its documents alone, how many did',
    sources: [{ provider: 'coding_agent', collector: 'trial.run' }],
    fresh: 'After each release, once a month, and on request',
    fresh_days: null,
    window: 'per_trial',
    floor: null,
    rules: ['Written "2 of 3"'],
    how_to_read: 'For a developer tool: how many agents completed, and where one stopped',
    never_conclude: 'A rate',
    screens: ['AgentReadiness', 'ProductOpenSource', 'NumberLineage'],
    source: '15 §7.3',
  },

  // 7.4 Stores
  {
    key: 'appstore.impressions',
    surface: 'stores',
    name: 'Impressions',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: appleReports,
    fresh: '2 days',
    fresh_days: 2,
    window: 'days_28',
    floor: 5,
    rules: appleFloor,
    how_to_read: 'The top of the funnel on the App Store, by source kind, territory and channel token',
    never_conclude:
      'A search term: Apple gives none. A zero where a value under 5 was withheld. That the stores count the same thing',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'appstore.page_views',
    surface: 'stores',
    name: 'Page views',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: appleReports,
    fresh: '2 days',
    fresh_days: 2,
    window: 'days_28',
    floor: 5,
    rules: appleFloor,
    how_to_read: 'Product page views, by source: search, browse, web referrer and app referrer',
    never_conclude:
      'A search term: Apple gives none. A zero where a value under 5 was withheld. A share by source where a count is under five',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'appstore.first_downloads',
    surface: 'stores',
    name: 'First-time downloads',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: appleReports,
    fresh: '2 days',
    fresh_days: 2,
    window: 'days_28',
    floor: 5,
    rules: [...appleFloor, storeChannelFloor],
    how_to_read: 'Installs on the App Store, by source kind, territory and channel token',
    never_conclude:
      'A search term: Apple gives none. A zero where a value under 5 was withheld. That an install is a user',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'appstore.sessions',
    surface: 'stores',
    name: 'First use',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: appleReports,
    fresh: '2 days',
    fresh_days: 2,
    window: 'days_28',
    floor: 5,
    rules: ['From people who agreed to share usage only', ...appleFloor],
    how_to_read: 'First use and return',
    never_conclude: "The whole user base. Anything from Apple's opted-in share about all users",
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'appstore.kept_7d',
    surface: 'stores',
    name: 'Kept after 7 days',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: appleReports,
    fresh: '2 days',
    fresh_days: 2,
    window: 'days_28',
    floor: 5,
    rules: ['From people who agreed to share usage only', ...appleFloor],
    how_to_read: 'Return after 7 days',
    never_conclude: "The whole user base. Anything from Apple's opted-in share about all users",
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'play.installs',
    surface: 'stores',
    name: 'Installs',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: playReports,
    fresh: '3 to 7 days after the period',
    fresh_days: 7,
    window: 'days_28',
    floor: null,
    rules: [
      'Google Play hides small numbers under an unpublished level. Small terms and campaigns are grouped as "Other"',
    ],
    how_to_read: 'Store listing acquisitions, by search term and channel',
    never_conclude: 'A place in search results. That an install is a user',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'play.listing_visitors',
    surface: 'stores',
    name: 'Store listing visitors',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: playReports,
    fresh: '3 to 7 days after the period',
    fresh_days: 7,
    window: 'days_28',
    floor: null,
    rules: ['Small terms and campaigns are grouped as "Other", shown as "Other"'],
    how_to_read: 'Acquisition by source, search term and channel',
    never_conclude: 'A place in search results',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'play.install_clicks',
    surface: 'stores',
    name: 'Install clicks',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: playScreen,
    fresh: 'Weekly',
    fresh_days: 7,
    window: 'weekly_reading',
    floor: null,
    rules: ['A `source_break` annotation marks the change of June and July 2026'],
    how_to_read: 'The click measures Google moved to in June and July 2026',
    never_conclude: 'A comparison across that change. Anything about a named competitor',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'play.listing_ctr',
    surface: 'stores',
    name: 'Listing click rate',
    unit: 'rate',
    aggregation: 'latest',
    computed: null,
    sources: playScreen,
    fresh: 'Weekly',
    fresh_days: 7,
    window: 'weekly_reading',
    floor: null,
    rules: ['A `source_break` annotation marks the change of June and July 2026'],
    how_to_read: 'The click measures Google moved to in June and July 2026',
    never_conclude: 'A comparison across that change. Anything about a named competitor',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'play.benchmarks',
    surface: 'stores',
    name: 'Peer benchmarks',
    unit: 'share_band',
    aggregation: 'latest',
    computed: null,
    sources: playScreen,
    fresh: 'Weekly',
    fresh_days: 7,
    window: 'weekly_reading',
    floor: null,
    rules: ["A store's peer bands are shown as the store gives them: anonymous"],
    how_to_read: 'Anonymous peer bands',
    never_conclude:
      "A comparison across the change of 2026. Anything about a named competitor. Success or failure against a vendor's benchmark",
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'cws.impressions',
    surface: 'stores',
    name: 'Impressions',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: chromeStore,
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: ['By source and channel. The source forgets after 2 months'],
    how_to_read: 'Collections and direct visits',
    never_conclude: 'That the three stores count the same thing. They are never summed',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'cws.page_views',
    surface: 'stores',
    name: 'Page views',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: chromeStore,
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: ['By source and channel'],
    how_to_read: 'Views of the listing',
    never_conclude: 'That the three stores count the same thing',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'cws.installs',
    surface: 'stores',
    name: 'Installs',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: chromeStore,
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: ['By source and channel'],
    how_to_read: 'The whole funnel of an extension',
    never_conclude: 'That an install is a user',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'cws.uninstalls',
    surface: 'stores',
    name: 'Uninstalls',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: chromeStore,
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: ['Read beside installs'],
    how_to_read: 'The whole funnel of an extension',
    never_conclude: 'That an install is a user',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'cws.users',
    surface: 'stores',
    name: 'Weekly users',
    unit: 'count',
    aggregation: 'latest',
    computed: null,
    sources: chromeStore,
    fresh: '1 day',
    fresh_days: 1,
    window: 'as_read',
    floor: null,
    rules: [],
    how_to_read: 'The whole funnel of an extension',
    never_conclude: 'That the three stores count the same thing',
    screens: storeScreens,
    source: '15 §7.4',
  },
  {
    key: 'store.rating',
    surface: 'stores',
    name: 'Rating',
    unit: 'stars',
    aggregation: 'latest',
    computed: null,
    sources: [{ provider: 'store', collector: 'collect.store_ratings' }],
    fresh: '1 day',
    fresh_days: 1,
    window: 'as_read',
    floor: null,
    rules: ["Per store and territory. Apple's rating can be reset with a new version"],
    how_to_read: 'As read, with its date',
    never_conclude: 'A trend from a handful of reviews. That replies caused a change in the rating',
    screens: ['ProductStores', 'ProductNumbers', 'Numbers', 'NumberLineage'],
    source: '15 §7.4',
  },
  {
    key: 'store.reviews',
    surface: 'stores',
    name: 'Review count',
    unit: 'count',
    aggregation: 'latest',
    computed: null,
    sources: [{ provider: 'store', collector: 'collect.store_reviews' }],
    fresh: '1 day',
    fresh_days: 1,
    window: 'as_read',
    floor: null,
    rules: ['Per store and territory'],
    how_to_read: 'As read, with its date',
    never_conclude: 'A trend from a handful of reviews',
    screens: ['ProductStores', 'ProductNumbers', 'NumberLineage'],
    source: '15 §7.4',
  },
  {
    key: 'store.rank',
    surface: 'stores',
    name: 'Position for a keyword',
    unit: 'place',
    aggregation: 'latest',
    computed: null,
    sources: [{ provider: 'store_search', collector: 'sample.store_search' }],
    fresh: 'Weekly',
    fresh_days: 7,
    window: 'weekly_reading',
    floor: null,
    rules: [
      'A change is reported only after it was seen on two separate days',
      "A reading from Apple's public search is marked approximate",
    ],
    how_to_read: 'Where the app shows for a keyword in one country',
    never_conclude:
      'A fact the store confirms. Results differ by person and by experiment. One reading as a position',
    screens: ['ProductStores', 'ProductNumbers', 'NumberLineage'],
    source: '15 §7.4',
    note: '15 §4.2 says weekly and 11 §4.3 twice a week. The engine chapter wins on the schedule',
  },
  {
    key: 'store.page_to_install',
    surface: 'stores',
    name: 'Page to install',
    unit: 'rate',
    aggregation: 'ratio',
    computed: 'Installs over page views, with its range, per store',
    sources: platformRecords,
    fresh: '2 days',
    fresh_days: 2,
    window: 'days_28',
    floor: 100,
    rules: ['From 100 page views', 'A figure over two stores is labelled "two stores, two definitions"'],
    how_to_read: 'Installs over page views, with its range',
    never_conclude: 'A cause. That one store converts better than the other. The definitions differ',
    screens: storeScreens,
    source: '15 §7.4',
  },

  // 7.5 Open source
  {
    key: 'github.views',
    surface: 'oss',
    name: 'Views',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: githubTraffic,
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: [githubForgets],
    how_to_read: 'People who looked',
    never_conclude: 'Users',
    screens: ossScreens,
    source: '15 §7.5',
  },
  {
    key: 'github.visitors',
    surface: 'oss',
    name: 'Unique visitors',
    unit: 'count',
    aggregation: 'latest',
    computed: "GitHub's own trailing 14-day figure, stored each day",
    sources: githubTraffic,
    fresh: '1 day',
    fresh_days: 1,
    window: 'as_read',
    floor: null,
    rules: ['Summed daily uniques are labelled an upper bound', githubForgets],
    how_to_read:
      'People who looked. Visitors against cloners shows whether the page turns a reader into a try',
    never_conclude: 'Users. A 28-day unique figure: it does not exist',
    screens: ossScreens,
    source: '15 §7.5',
    note: 'The window is the trailing 14 days of 12 §7',
  },
  {
    key: 'github.clones',
    surface: 'oss',
    name: 'Clones',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: githubTraffic,
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: [githubForgets],
    how_to_read: 'People who took the code',
    never_conclude: 'Users. Clones include machines',
    screens: ossScreens,
    source: '15 §7.5',
  },
  {
    key: 'github.cloners',
    surface: 'oss',
    name: 'Unique cloners',
    unit: 'count',
    aggregation: 'latest',
    computed: "GitHub's own trailing 14-day figure, stored each day",
    sources: githubTraffic,
    fresh: '1 day',
    fresh_days: 1,
    window: 'as_read',
    floor: null,
    rules: ['Summed daily uniques are labelled an upper bound', githubForgets],
    how_to_read: 'The closest count of real interest. Compare one 14-day figure with the one 14 days before',
    never_conclude: 'Users. Clones include machines. A 28-day unique figure: it does not exist',
    screens: ['ProductOpenSource', 'ProductNumbers', 'Numbers', 'NumberLineage', 'ProductOverview', 'Main'],
    source: '15 §7.5',
    note: 'The window is the trailing 14 days of 12 §7',
  },
  {
    key: 'github.referrers',
    surface: 'oss',
    name: 'Where visitors came from',
    unit: 'count',
    aggregation: 'latest',
    computed: null,
    sources: githubTraffic,
    fresh: '1 day',
    fresh_days: 1,
    window: 'as_read',
    floor: null,
    rules: ['The top 10 only', githubForgets],
    how_to_read: 'Which placements sent readers. A new name in the list is a mechanism that fired',
    never_conclude:
      "That an absent referrer sent nobody. A day's count from the difference of two rolling lists. Anything about search engines: GitHub leaves them out",
    screens: ossScreens,
    source: '15 §7.5',
  },
  {
    key: 'github.paths',
    surface: 'oss',
    name: 'Paths visited',
    unit: 'count',
    aggregation: 'latest',
    computed: null,
    sources: githubTraffic,
    fresh: '1 day',
    fresh_days: 1,
    window: 'as_read',
    floor: null,
    rules: ['The top 10 only', githubForgets],
    how_to_read: 'Where visitors went',
    never_conclude: 'That an absent path had no visit',
    screens: ossScreens,
    source: '15 §7.5',
  },
  {
    key: 'github.stars',
    surface: 'oss',
    name: 'Stars',
    unit: 'count',
    aggregation: 'latest',
    computed: null,
    sources: githubRepository,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'as_read',
    floor: null,
    rules: ['Counts and the difference in units: "17, now 23". Never percentages at this size'],
    how_to_read: 'A weak signal: it shows attention, mostly within 48 hours of a launch',
    never_conclude:
      'Why. A star cannot be tied to a placement. Who starred is not readable. That stars are users. That a spike is a trend',
    screens: ossScreens,
    source: '15 §7.5',
  },
  {
    key: 'github.forks',
    surface: 'oss',
    name: 'Forks',
    unit: 'count',
    aggregation: 'latest',
    computed: null,
    sources: githubRepository,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'as_read',
    floor: null,
    rules: ['Counts and the difference in units'],
    how_to_read: 'Counts, and the difference in units',
    never_conclude: 'Why. A fork cannot be tied to a placement',
    screens: ossScreens,
    source: '15 §7.5',
  },
  {
    key: 'github.release_downloads',
    surface: 'oss',
    name: 'Release downloads',
    unit: 'count',
    aggregation: 'daily_difference',
    computed: 'The difference between two readings of the running total',
    sources: githubRepository,
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: ['Per release and per file'],
    how_to_read: 'Downloads per release, as daily differences',
    never_conclude: 'People',
    screens: ossScreens,
    source: '15 §7.5',
  },
  {
    key: 'pkg.downloads',
    surface: 'oss',
    name: 'Package installs',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: [
      { provider: 'homebrew', collector: 'collect.package_downloads' },
      { provider: 'npm', collector: 'collect.package_downloads' },
      { provider: 'pypi', collector: 'collect.package_downloads' },
      { provider: 'crates', collector: 'collect.package_downloads' },
    ],
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: [
      'Per registry. PyPI keeps 180 days, crates.io 90 days per version, Homebrew rolling 30, 90 and 365 days',
      'Scoop and winget publish nothing: release downloads stand in for Scoop',
    ],
    how_to_read: 'A trend line per path',
    never_conclude:
      'Users. Counts include mirrors, build machines and bots, and Homebrew counts installs, not people',
    screens: ossScreens,
    source: '15 §7.5',
    note: '12 §7 reads Homebrew over 30 days. Homebrew emits rolling 30d/90d/365d rows with a period dimension and a withheld day placeholder so rolling snapshots are not summed',
  },
  {
    key: 'github.outside_issues',
    surface: 'oss',
    name: 'Issues from outside',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: githubActivity,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'days_28',
    floor: null,
    rules: [],
    how_to_read: 'The contributor side of the goal',
    never_conclude: '',
    screens: ossScreens,
    source: '15 §7.5',
    note: 'The chapter leaves "never conclude" empty for this metric',
  },
  {
    key: 'github.outside_prs',
    surface: 'oss',
    name: 'Pull requests from outside',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: githubActivity,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'days_28',
    floor: null,
    rules: [],
    how_to_read: 'The contributor side of the goal',
    never_conclude: '',
    screens: ossScreens,
    source: '15 §7.5',
    note: 'The chapter leaves "never conclude" empty for this metric',
  },
  {
    key: 'github.new_contributors',
    surface: 'oss',
    name: 'New contributors',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: githubActivity,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'days_28',
    floor: null,
    rules: [],
    how_to_read: 'The contributor side of the goal',
    never_conclude: '',
    screens: ossScreens,
    source: '15 §7.5',
    note: 'The chapter leaves "never conclude" empty for this metric',
  },
  {
    key: 'github.first_response_hours',
    surface: 'oss',
    name: 'Human time to first response',
    unit: 'hours',
    aggregation: 'median',
    computed: null,
    sources: githubActivity,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'days_28',
    floor: null,
    rules: ['Median hours from an outside issue or PR to the first non-bot member comment'],
    how_to_read: 'Under 48 hours is the target',
    never_conclude: '',
    screens: ossScreens,
    source: '12 §7',
  },
  {
    key: 'github.returning_people_28d',
    surface: 'oss',
    name: 'Returning people (28 days)',
    unit: 'count',
    aggregation: 'latest',
    computed: null,
    sources: githubActivity,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'days_28',
    floor: null,
    rules: ['Authors with a second issue or pull request within 28 days'],
    how_to_read: 'A count',
    never_conclude: '',
    screens: ossScreens,
    source: '12 §7',
  },
  {
    key: 'github.returning_people_90d',
    surface: 'oss',
    name: 'Returning people (90 days)',
    unit: 'count',
    aggregation: 'latest',
    computed: null,
    sources: githubActivity,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'as_read',
    floor: null,
    rules: ['Authors with a second issue or pull request within 90 days'],
    how_to_read: 'A count',
    never_conclude: '',
    screens: ossScreens,
    source: '12 §7',
  },

  // 7.6 Communities and placements
  {
    key: 'placement.live',
    surface: 'communities',
    name: 'Placements live',
    unit: 'yes_no',
    aggregation: 'latest',
    computed: null,
    sources: [
      { provider: 'listener', collector: 'placement.check_live' },
      { provider: 'person', collector: null },
    ],
    fresh: 'Same day',
    fresh_days: 0,
    window: 'as_read',
    floor: null,
    rules: ['Says how it was checked: the Listener saw it, the API returned it, or the person said so'],
    how_to_read: 'Yes or no, and how it was checked',
    never_conclude: 'That "said so" is as strong as "seen"',
    screens: ['Placements', 'WeeklyReview', 'ProductNumbers', 'NumberLineage'],
    source: '15 §7.6',
  },
  {
    key: 'placement.visits',
    surface: 'communities',
    name: 'Clicks on the tagged link',
    unit: 'count',
    aggregation: 'sum',
    computed: "Analytics sessions with the placement's tag, or the short link's clicks",
    sources: [
      { provider: 'analytics', collector: 'collect.analytics' },
      { provider: 'platform', collector: null },
    ],
    fresh: '1 day',
    fresh_days: 1,
    window: 'days_28',
    floor: null,
    rules: [
      'Many places strip or hide tags, so a low count is a floor',
      'Where analytics is not connected it reads "not connected", never zero',
    ],
    how_to_read:
      'Visits through a link that exists in one place. Ten of them are plain evidence about that placement',
    never_conclude: 'Reach. Most readers never click. Zero as "nobody came" where analytics is not connected',
    screens: ['Placements', 'WeeklyReview', 'ProductNumbers', 'NumberLineage'],
    source: '15 §7.6',
  },
  {
    key: 'placement.reactions',
    surface: 'communities',
    name: 'Points, likes and comments',
    unit: 'count',
    aggregation: 'latest',
    computed: null,
    sources: [
      { provider: 'network', collector: 'placement.check_live' },
      { provider: 'x', collector: 'collect.post_numbers' },
    ],
    fresh: '1 day',
    fresh_days: 1,
    window: 'as_read',
    floor: null,
    rules: ['Recorded and not judged'],
    how_to_read: 'Points, likes, comments, as the place counts them',
    never_conclude: 'Value. That a score is success',
    screens: ['Placements', 'NumberLineage'],
    source: '15 §7.6',
  },
  {
    key: 'conversations.started',
    surface: 'communities',
    name: 'Replies and conversations',
    unit: 'count',
    aggregation: 'sum',
    computed: 'Replies to placements and to mail, from people',
    sources: [
      { provider: 'network', collector: 'placement.read_replies' },
      { provider: 'mailbox', collector: 'mail.sync' },
    ],
    fresh: 'Same day',
    fresh_days: 0,
    window: 'days_28',
    floor: null,
    rules: ['Replies by people other than the maker. Automatic replies and bounces are not replies'],
    how_to_read: 'People who answered. One of the figures on the Today screen',
    never_conclude: 'A rate from one list',
    screens: ['Main', 'WeeklyReview', 'Placements', 'Numbers', 'NumberLineage'],
    source: '15 §7.6',
    note: '14 §12 counts conversations as leads in conversation',
  },

  // 7.8 What a person enters
  {
    key: 'outcome.*',
    surface: 'measure',
    name: 'Outcomes, by type',
    unit: 'count',
    aggregation: 'sum',
    computed: null,
    sources: [{ provider: 'person', collector: null }],
    fresh: 'As entered',
    fresh_days: null,
    window: 'days_28',
    floor: null,
    rules: [
      'Entered with `lead.outcome_record` or `metric.value_record`. The source reads "entered by Dana Reyes, 11 Jan"',
      'A wrong entry can be corrected. The old entry stays as superseded',
    ],
    how_to_read: 'Demos, customers, coverage. The end of a funnel that no provider reports',
    never_conclude: 'That an outcome came from the message alone',
    screens: ['ProductNumbers', 'Numbers', 'NumberLineage', 'LeadDetail'],
    source: '15 §7.8',
    note: 'A family of keys: `outcome.` and the type of the outcome',
  },
  {
    key: 'selfreport.source',
    surface: 'measure',
    name: 'How people say they heard of us',
    unit: 'words',
    aggregation: 'latest',
    computed: null,
    sources: [{ provider: 'product_form', collector: null }],
    fresh: 'As entered',
    fresh_days: null,
    window: 'days_28',
    floor: null,
    rules: ['Kept word for word, by `metric.answer_record`. Read one by one at this scale'],
    how_to_read: 'The answer to "how did you hear about us", read as a hint and not as a share',
    never_conclude: 'A share for a place from a handful of answers',
    screens: ['ProductNumbers', 'NumberLineage'],
    source: '15 §7.8',
  },

  // 7.9 Running alone
  {
    key: 'ops.runway_days',
    surface: 'measure',
    name: 'Days it runs alone',
    unit: 'days',
    aggregation: 'latest',
    computed:
      'Whole days until "Runs alone until" if no person does anything. A stream\'s date is the earliest of the end of its standing approval, the day its planned items run out of approvals, the day its budget runs out, the day a connection or sign-in lapses and a decision that keeps waiting. A product takes its earliest running stream; the organization the latest of its products, read beside the earliest, its "First stop"',
    sources: [{ provider: 'platform', collector: 'runway.compute' }],
    fresh: 'Same day',
    fresh_days: 0,
    window: 'day_value',
    floor: null,
    rules: [
      'For each product and for the organization. The value at the end of each day is kept as a snapshot',
      'A stream under 2 days from its date raises `runway.low`, once, with a `stop` notice',
      'A stopped stream has no date',
      'Screens say "Runs alone until" and "First stop", never "runway"',
    ],
    how_to_read: 'Read by `queue.runway_get`',
    never_conclude:
      "That nothing can stop sooner: a standing approval that trips, a challenge at a sign-in or a provider's failure cannot be foreseen. That a long figure means the work is good",
    screens: ['Main', 'ProductOverview', 'WeeklyReview', 'AdminCustomers'],
    source: '15 §7.9',
  },
  {
    key: 'ops.released_standing',
    surface: 'measure',
    name: 'Went out by itself',
    unit: 'count',
    aggregation: 'sum',
    computed:
      'One for each `standing.released` event, by product, kind of standing approval and place, with its `approvals` row of kind `standing`',
    sources: platformRecords,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'days_28',
    floor: null,
    rules: ['A count. Every item behind it is listed in the weekly review and by `standing.release_list`'],
    how_to_read: '"20 since Mon 4 Jan: 4 on Bluesky, 3 on Mastodon, 11 review replies, 2 on X"',
    never_conclude:
      "What the items brought: that is read from each placement's own numbers. That more is better: the caps set the most there can be",
    screens: ['Main', 'WeeklyReview', 'ProductCommunities', 'ProductStores', 'Sequences', 'AdminCustomers'],
    source: '15 §7.9',
    note: 'The weekly review reads it for its week',
  },
  {
    key: 'ops.held_for_person',
    surface: 'measure',
    name: 'Held for you',
    unit: 'count',
    aggregation: 'sum',
    computed:
      'Approval requests for an item inside the scope of an active standing approval that still could not leave by itself, by reason: a check, the second reader, or the writer',
    sources: platformRecords,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'days_28',
    floor: null,
    rules: [
      'An item that waits for tomorrow because a cap is full is not counted',
      'No rate while fewer than 100 items were read',
    ],
    how_to_read:
      'Read beside what went out: "20 went out, 5 were held: 3 by a check, 2 by the second reader"',
    never_conclude:
      'A fault: a held item is the checks doing their work. A rate, while fewer than 100 items were read',
    screens: ['Main', 'WeeklyReview', 'AdminCustomers'],
    source: '15 §7.9',
  },
  {
    key: 'ops.decided_by_default',
    surface: 'measure',
    name: 'Decided without you',
    unit: 'count',
    aggregation: 'sum',
    computed:
      'The `decision.defaulted` events, by kind of decision, with `decision.undo` for those taken back',
    sources: platformRecords,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'days_28',
    floor: null,
    rules: ['Always shown with how many were undone: "4, none undone"'],
    how_to_read: "Decisions the platform took after the organization's wait because nobody answered",
    never_conclude:
      'That the person agreed. A decision taken by default is never evidence of what the person wants. Many undone says the wait is too short or the recommendations are off, and not which',
    screens: ['Main', 'WeeklyReview', 'AdminCustomers'],
    source: '15 §7.9',
  },
  {
    key: 'ops.request_wait_hours',
    surface: 'measure',
    name: 'Hours a request waited',
    unit: 'hours',
    aggregation: 'median',
    computed:
      'From the time a request was asked to the time a person approved it or sent it back, the median in the window',
    sources: platformRecords,
    fresh: 'Same day',
    fresh_days: 0,
    window: 'days_28',
    floor: null,
    rules: [
      'Always with the count: "median 6 hours, 14 requests"',
      'Expired and withdrawn requests are counted beside it, not inside it',
      'No change is said with under 30 requests in either window',
    ],
    how_to_read: 'The median hours a request waited for a person, with the count',
    never_conclude:
      'A change from one window to the next with under 30 requests in either. A fault of the person: a long wait for one kind of item is a reason to propose a standing approval for it',
    screens: ['WeeklyReview'],
    source: '15 §7.9',
  },
] as const satisfies readonly MetricEntry[];

export const metricKeySchema = z.enum(metrics.map((metric) => metric.key));
export type MetricKey = z.infer<typeof metricKeySchema>;

const metricByKey = new Map<string, MetricEntry>(metrics.map((entry) => [entry.key, entry]));

export function metric(key: MetricKey): MetricEntry {
  const entry = metricByKey.get(key);
  if (entry === undefined) throw new Error(`Not in the manifest: ${key}`);
  return entry;
}

/**
 * The entry of a key as `metric_snapshots` writes it: an `outcome.<type>` key belongs to `outcome.*`. The column
 * `metric_snapshots.metric_def_key` follows the same rule.
 */
export function metricOfKey(key: string): MetricEntry | undefined {
  return metricByKey.get(key.startsWith('outcome.') ? 'outcome.*' : key);
}

export function metricsOfSurface(surface: EngineKey): readonly MetricEntry[] {
  return metrics.filter((entry) => entry.surface === surface);
}

// ---------------------------------------------------------------------------------------------------
// The numbers of each engine chapter
// ---------------------------------------------------------------------------------------------------

export interface EngineMeasureEntry {
  engine: EngineKey;
  /** The first column of the chapter's table. */
  name: string;
  /** The metric keys of chapter 15 that hold it. Empty: chapter 15 gives it no key. */
  metrics: readonly MetricKey[];
  /** The source, in the chapter's words. */
  from: string;
  /** Empty: the chapter's table gives no window of its own, so the 28 days of chapter 15 section 5 hold. */
  window: string;
  how_to_read: string;
  never_conclude: string;
  screens: readonly MeasureScreen[];
  source: string;
  note?: string;
}

/** The sections "The numbers" of chapters 09 to 14, row by row. */
export const engineMeasures = [
  // Search. Chapter 09 section 7
  {
    engine: 'search',
    name: 'Clicks',
    metrics: ['search.clicks'],
    from: 'Search Console, final days only',
    window: '',
    how_to_read: 'A count. Below 30 in a window, the screen shows the count and no percentage',
    never_conclude: 'That a move from 3 to 6 is growth',
    screens: ['ProductSearch', 'ProductNumbers', 'Numbers'],
    source: '09 §7',
  },
  {
    engine: 'search',
    name: 'Impressions',
    metrics: ['search.impressions'],
    from: 'Search Console',
    window: '',
    how_to_read: 'How often a page was shown. It includes being shown inside AI features',
    never_conclude: 'That people read the page',
    screens: ['ProductSearch', 'ProductNumbers'],
    source: '09 §7',
  },
  {
    engine: 'search',
    name: 'Click rate',
    metrics: ['search.ctr'],
    from: 'Clicks over impressions',
    window: '',
    how_to_read:
      'Shown from 100 impressions. Read beside `ai_overview_shown`. A falling rate at a steady position is usually the results page and not the page',
    never_conclude: 'That the title got worse',
    screens: ['ProductSearch', 'ProductNumbers'],
    source: '09 §7',
  },
  {
    engine: 'search',
    name: 'Average position',
    metrics: ['search.position'],
    from: 'Search Console',
    window: '',
    how_to_read:
      "An average over the impressions a page did get, for the product's own pages only. Shown with its impressions, and only from 100 impressions",
    never_conclude:
      'That the product "ranks number 4". Anything about other products, or about queries with no impressions',
    screens: ['ProductSearch', 'ProductNumbers'],
    source: '09 §7',
  },
  {
    engine: 'search',
    name: 'Top 10 or not',
    metrics: ['search.rank'],
    from: '`samples` of kind `web_rank`',
    window: '',
    how_to_read:
      'A yes or no per tracked query, and the position only from 1 to 10. A change is reported after it was seen on two different days',
    never_conclude: 'Anything below the first page',
    screens: ['ProductSearch', 'ProductNumbers'],
    source: '09 §7',
  },
  {
    engine: 'search',
    name: 'Branded and non-branded',
    metrics: ['search.clicks_branded', 'search.clicks_unbranded'],
    from: "Search Console's own split, or the platform's list of the product's names where volume is too low",
    window: '',
    how_to_read: 'Branded impressions are the reading of how many people look for the product by name',
    never_conclude: 'That non-branded pages caused branded demand',
    screens: ['ProductSearch', 'ProductNumbers'],
    source: '09 §7',
  },
  {
    engine: 'search',
    name: 'Index state',
    metrics: ['search.indexed'],
    from: 'URL Inspection',
    window: '',
    how_to_read: 'A fact per page: indexed or the reason why not',
    never_conclude: '',
    screens: ['ProductSearch'],
    source: '09 §7',
  },
  {
    engine: 'search',
    name: 'Core Web Vitals',
    metrics: ['site.speed_field', 'site.speed_lab'],
    from: 'Chrome UX Report',
    window: '',
    how_to_read: 'A fix shows fully after 28 days',
    never_conclude: 'That a lab pass means a field pass',
    screens: ['ProductSearch'],
    source: '09 §7',
  },
  {
    engine: 'search',
    name: 'Links and mentions',
    metrics: [],
    from: '`earned_links`',
    window: '',
    how_to_read: 'Counts of new referring sites and of visits through them',
    never_conclude: 'An "authority" score. None is stored',
    screens: ['ProductSearch'],
    source: '09 §7',
  },
  {
    engine: 'search',
    name: 'Changes live',
    metrics: ['placement.live'],
    from: '`placements`',
    window: '',
    how_to_read: 'A count of merged changes seen live',
    never_conclude: '',
    screens: ['ProductSearch', 'Placements'],
    source: '09 §7',
  },
  {
    engine: 'search',
    name: 'Search visits that did something',
    metrics: ['site.sessions', 'site.key_events'],
    from: 'Analytics',
    window: '',
    how_to_read: 'Sessions from organic search and their key events. The last 12 days are provisional',
    never_conclude: 'Cause, from the last two weeks',
    screens: ['ProductSearch', 'ProductNumbers'],
    source: '09 §7',
  },

  // AI answers. Chapter 10 section 7.1
  {
    engine: 'answers',
    name: 'Share of answers that name the product',
    metrics: ['answers.named'],
    from: '`samples`, the last four rounds',
    window: 'The last four closed rounds, as "28 days to" the day the last one closed',
    how_to_read: 'For each engine, and across the four assistants, with its range. AI Overviews apart',
    never_conclude: 'A rank. A leader among products whose ranges overlap. A change that is inside the range',
    screens: ['ProductAIAnswers', 'AnswerPrompt', 'Numbers'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: 'Named first',
    metrics: ['answers.named_first'],
    from: '`samples`, the last four rounds',
    window: 'The last four closed rounds',
    how_to_read: 'Shown with more caution: the first name changes in about a third of repeats',
    never_conclude: 'That the product "is number one"',
    screens: ['ProductAIAnswers', 'AnswerPrompt'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: 'Named with a search, and without',
    metrics: ['answers.no_search'],
    from: '`searched`',
    window: 'The last four closed rounds',
    how_to_read: 'Tells mechanism A from mechanism B',
    never_conclude: '',
    screens: ['ProductAIAnswers'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: "Other products' shares",
    metrics: ['answers.others'],
    from: '`answer_mentions`',
    window: 'The last four closed rounds',
    how_to_read: 'The shares overlap, because one answer can name several',
    never_conclude: 'A share of the market',
    screens: ['ProductAIAnswers'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: 'How the product is described',
    metrics: [],
    from: '`brand` prompts',
    window: 'The last four closed rounds',
    how_to_read: 'Counts by `described`, with the sentences',
    never_conclude: '',
    screens: ['ProductAIAnswers', 'AnswerPrompt'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: 'Sources, and whether the product is on them',
    metrics: ['answers.sources'],
    from: '`cited_sources`',
    window: 'The last four closed rounds',
    how_to_read: 'The share of answers that cite each, by page and by site',
    never_conclude: 'That being added to a page will move the share by that much',
    screens: ['AnswerSources', 'ProductAIAnswers'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: "The product's own pages cited",
    metrics: ['answers.cited'],
    from: '`answer_citations`',
    window: 'The last four closed rounds',
    how_to_read: 'How many of its pages are cited, and the share of answers that cite its site',
    never_conclude: '',
    screens: ['AnswerSources'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: 'Gaps closed',
    metrics: [],
    from: '`cited_sources`, `venue_listings`, `placements`',
    window: '',
    how_to_read: 'A count of mechanisms that fired',
    never_conclude: '',
    screens: ['AnswerSources'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: "Impressions inside Google's AI features",
    metrics: ['search.ai_impressions'],
    from: 'Search Console',
    window: '',
    how_to_read: 'By page. AI Overviews and AI Mode together',
    never_conclude: 'Which question was asked',
    screens: ['ProductAIAnswers'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: 'Bing citations and grounding queries',
    metrics: ['bing.ai_citations'],
    from: "Bing's screen",
    window: '',
    how_to_read: "A sample of what Copilot and Bing's summaries used",
    never_conclude: 'Clicks, or anything about other sites',
    screens: ['ProductAIAnswers'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: 'Visits from assistants',
    metrics: ['site.sessions_ai'],
    from: 'Analytics',
    window: '',
    how_to_read:
      'A late and partial sign. Visits from assistants were about 0.32% of all traffic in one study',
    never_conclude: 'That few visits mean few answers',
    screens: ['ProductAIAnswers', 'ProductNumbers'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: 'Fetches made for a user',
    metrics: ['site.ai_fetches'],
    from: 'Logs',
    window: '',
    how_to_read: 'The nearest sign that an assistant read a page while it answered someone',
    never_conclude: 'A count of people',
    screens: ['ProductAIAnswers'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: 'Agent readiness',
    metrics: ['agents.completed'],
    from: '`audit_findings`, `agent_trials`',
    window: '',
    how_to_read: 'Checks passed out of those that apply. Trials that succeeded out of trials run',
    never_conclude: 'A rate',
    screens: ['AgentReadiness'],
    source: '10 §7.1',
  },
  {
    engine: 'answers',
    name: 'Use of a directory listing',
    metrics: [],
    from: "The directory's own screen",
    window: 'As read on the date shown',
    how_to_read: 'Installs and runs',
    never_conclude: '',
    screens: ['AgentReadiness'],
    source: '10 §7.1',
  },

  // Stores. Chapter 11 section 7
  {
    engine: 'stores',
    name: 'Impressions',
    metrics: ['appstore.impressions', 'cws.impressions'],
    from: 'Apple: the discovery report. Chrome Web Store: `impressions`. Play: on screen only',
    window: '28 days',
    how_to_read:
      'Apple counts devices that saw the app anywhere in the store. The Chrome Web Store counts collections and direct visits',
    never_conclude:
      'That the three stores count the same thing. They are shown side by side and never summed',
    screens: ['ProductStores', 'ProductNumbers'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'Page views',
    metrics: ['appstore.page_views', 'play.listing_visitors', 'cws.page_views'],
    from: 'Apple: product page views. Play: store listing visitors. Chrome Web Store: `page-views`',
    window: '28 days',
    how_to_read: 'By source: search, browse, another app, the web',
    never_conclude: 'A share by source where a count is under five',
    screens: ['ProductStores', 'ProductNumbers'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'Installs',
    metrics: ['appstore.first_downloads', 'play.installs', 'cws.installs'],
    from: 'Apple: first-time downloads. Play: store listing acquisitions. Chrome Web Store: `installs`',
    window: '28 days',
    how_to_read: 'Summed over stores, with each part shown',
    never_conclude: 'That an install is a user',
    screens: ['ProductStores', 'ProductNumbers', 'Numbers', 'NumberLineage'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'Page to install',
    metrics: ['store.page_to_install'],
    from: 'Installs over page views, per store',
    window: '28 days',
    how_to_read: 'A figure over both stores is labelled "two stores, two definitions"',
    never_conclude: 'That one store converts better than the other. The definitions differ',
    screens: ['ProductStores', 'ProductNumbers'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'First use, and kept after 7 days',
    metrics: ['appstore.sessions', 'appstore.kept_7d'],
    from: "The product's own analytics, or Apple's usage reports for people who agreed to share",
    window: '28 days',
    how_to_read: 'Often "not connected" at first. The gap stays visible',
    never_conclude: "Anything from Apple's opted-in share about all users",
    screens: ['ProductNumbers'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'By campaign',
    metrics: ['appstore.first_downloads', 'play.installs', 'cws.installs'],
    from: 'The campaign tokens per channel',
    window: '28 days',
    how_to_read: 'One row per channel',
    never_conclude: 'Zero for a channel under the floor. It reads "under 5"',
    screens: ['ProductNumbers'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'By search term',
    metrics: ['play.installs', 'play.listing_visitors', 'store.rank'],
    from: "Play's monthly file. Samples for position",
    window: 'Month, and dated readings',
    how_to_read: 'Visitors and acquisitions for a term. "Other" is shown as "Other"',
    never_conclude: 'A rank from the console: neither store reports one. One reading as a position',
    screens: ['ProductStores', 'ProductNumbers'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'Rating and review count',
    metrics: ['store.rating', 'store.reviews'],
    from: "Each store's collectors",
    window: 'As read, with date',
    how_to_read: 'Per store and territory',
    never_conclude: 'That replies caused a change in the rating',
    screens: ['ProductStores'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'Reviews answered, and hours to a reply',
    metrics: [],
    from: '`store_reviews`',
    window: '28 days',
    how_to_read:
      "A mechanism count: it is ours to control. Split by how the reply left: by itself under a standing approval, or after a person's yes for it",
    never_conclude: 'That a fast reply is a good one',
    screens: ['ProductStores', 'WeeklyReview'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'Went out by itself, and held for a person',
    metrics: ['ops.released_standing', 'ops.held_for_person'],
    from: '`ops.released_standing` and `ops.held_for_person`, by standing approval',
    window: '28 days, and since the standing approval was given',
    how_to_read: 'A held reply names what held it: a check, the second reader, or the scope',
    never_conclude: 'A rate from so few. They are counts',
    screens: ['ProductStores', 'WeeklyReview'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'Crash and not-responding rates',
    metrics: [],
    from: 'Android vitals',
    window: '28 days',
    how_to_read:
      "Against Play's two gates: a user-perceived crash rate of 1.09% and a not-responding rate of 0.47%",
    never_conclude: '',
    screens: ['ProductStores', 'ProductNumbers'],
    source: '11 §7',
    note: 'The gates are in 11 §2',
  },
  {
    engine: 'stores',
    name: 'Uninstalls',
    metrics: ['cws.uninstalls'],
    from: 'Play, Chrome Web Store',
    window: '28 days',
    how_to_read: 'Beside installs',
    never_conclude: '',
    screens: ['ProductStores', 'ProductNumbers'],
    source: '11 §7',
  },
  {
    engine: 'stores',
    name: 'Experiment result',
    metrics: [],
    from: 'The console, as read',
    window: 'The run',
    how_to_read: "The store's verdict, the range it shows, the day it was read",
    never_conclude: 'Anything before `read_after`. That the gain will hold on all visitors',
    screens: ['ProductStores'],
    source: '11 §7',
  },

  // Open source. Chapter 12 section 7
  {
    engine: 'oss',
    name: 'Unique cloners',
    metrics: ['github.cloners'],
    from: 'GitHub traffic',
    window: 'Trailing 14 days, read daily',
    how_to_read:
      'The best free sign that someone tried it. Compare one 14-day figure with the one 14 days before',
    never_conclude:
      'That that many people cloned it: build machines and mirrors clone too. A 28-day unique figure: it does not exist. Summed daily uniques are labelled an upper bound',
    screens: ['ProductOpenSource', 'ProductNumbers', 'Numbers'],
    source: '12 §7',
  },
  {
    engine: 'oss',
    name: 'Unique visitors and views',
    metrics: ['github.visitors', 'github.views'],
    from: 'GitHub traffic',
    window: 'Trailing 14 days, read daily',
    how_to_read: 'Visitors against cloners shows whether the page turns a reader into a try',
    never_conclude: 'A 28-day unique figure: it does not exist',
    screens: ['ProductOpenSource', 'ProductNumbers'],
    source: '12 §7',
  },
  {
    engine: 'oss',
    name: 'Where visitors came from',
    metrics: ['github.referrers'],
    from: 'The top 10 referrers',
    window: 'Stored daily',
    how_to_read: 'Which placements sent readers. A new name in the list is a mechanism that fired',
    never_conclude:
      "A day's count from the difference of two rolling lists. That an absent site sent nobody. Anything about search engines: GitHub leaves them out",
    screens: ['ProductOpenSource'],
    source: '12 §7',
  },
  {
    engine: 'oss',
    name: 'Stars',
    metrics: ['github.stars'],
    from: 'Count, history and the `star` event',
    window: 'Over time, with a mark for each placement',
    how_to_read:
      'A weak signal: it shows attention, mostly within 48 hours of a launch. Counts, never percentages, at this size',
    never_conclude: 'That stars are users. That a spike is a trend. Who starred',
    screens: ['ProductOpenSource'],
    source: '12 §7',
  },
  {
    engine: 'oss',
    name: 'Release downloads',
    metrics: ['github.release_downloads'],
    from: '`download_count`',
    window: 'Daily differences',
    how_to_read: 'Per release and per file',
    never_conclude: 'That downloads are people',
    screens: ['ProductOpenSource', 'ProductNumbers'],
    source: '12 §7',
  },
  {
    engine: 'oss',
    name: 'Package installs',
    metrics: ['pkg.downloads'],
    from: "The registries' public counts",
    window: '30 days',
    how_to_read: 'A trend line per path',
    never_conclude: 'A user count: Homebrew counts operations',
    screens: ['ProductOpenSource', 'ProductNumbers'],
    source: '12 §7',
  },
  {
    engine: 'oss',
    name: 'Human time to first response',
    metrics: ['github.first_response_hours'],
    from: 'Issues and pull requests from outside, to the first comment by a member who is not a bot',
    window: '28 days, as a median',
    how_to_read: 'Under 48 hours is the target',
    never_conclude: '',
    screens: ['ProductOpenSource'],
    source: '12 §7',
  },
  {
    engine: 'oss',
    name: 'People from outside who came back',
    metrics: ['github.returning_people_28d', 'github.returning_people_90d'],
    from: 'Authors with a second issue or pull request',
    window: '28 days and 90 days',
    how_to_read: 'A count',
    never_conclude: '',
    screens: ['ProductOpenSource'],
    source: '12 §7',
  },
  {
    engine: 'oss',
    name: 'List entries',
    metrics: [],
    from: 'Placements and `venue_listings`',
    window: 'As they change',
    how_to_read: 'Submitted, listed, rejected',
    never_conclude: '',
    screens: ['ProductOpenSource'],
    source: '12 §7',
  },
  {
    engine: 'oss',
    name: 'Agent trials',
    metrics: ['agents.completed'],
    from: '`agent_trials`',
    window: 'Per trial',
    how_to_read: '"2 of 3", and where the third stopped',
    never_conclude: 'A rate from three trials',
    screens: ['AgentReadiness', 'ProductOpenSource'],
    source: '12 §7',
  },
  {
    engine: 'oss',
    name: 'Launch, first 48 hours',
    metrics: [],
    from: 'Stars, visitors, cloners, referrers, comments',
    window: '48 hours',
    how_to_read: 'Which mechanisms fired',
    never_conclude: "That the post's score measures the launch",
    screens: ['ProductOpenSource'],
    source: '12 §7',
  },

  // Communities. Chapter 13 section 7
  {
    engine: 'communities',
    name: 'Placements live',
    metrics: ['placement.live'],
    from: '`placements` in the state `live`',
    window: '28 days',
    how_to_read: 'A count of mechanisms that fired, by product, place and route',
    never_conclude: '',
    screens: ['Placements', 'ProductCommunities'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Placements removed or never found',
    metrics: [],
    from: 'The states `removed` and `not_found`',
    window: '28 days, and per account over 90',
    how_to_read: 'Each one is read, not averaged. One removal is a signal about the place or the account',
    never_conclude: 'That a removed post "did not work". It broke a rule, written or not',
    screens: ['Placements'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Clicks on the tagged link',
    metrics: ['placement.visits'],
    from: "The site's analytics, by tag",
    window: '28 days',
    how_to_read: 'Counts. Many places strip or hide tags, so a low count is a floor',
    never_conclude: 'Zero as "nobody came" where analytics is not connected: it reads "not connected"',
    screens: ['Placements'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Replies and conversations',
    metrics: ['conversations.started'],
    from: 'The thread under the placement',
    window: '14 days from the post',
    how_to_read: 'Replies from people other than the maker, by kind',
    never_conclude: '',
    screens: ['Placements'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'What people say brought them',
    metrics: ['selfreport.source'],
    from: 'The product\'s own "how did you hear of us" answers, where it asks',
    window: '28 days',
    how_to_read: 'Names of places, as given',
    never_conclude: 'A share for a place from a handful of answers',
    screens: ['ProductNumbers'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'What they did after arriving',
    metrics: ['site.key_events'],
    from: "Sign-ups and first use by tag, from the product's analytics",
    window: '28 days',
    how_to_read: 'The measure a channel is judged on',
    never_conclude: "A channel's worth from visits or points",
    screens: ['ProductNumbers'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Opportunities found, queued, dismissed, expired',
    metrics: [],
    from: '`opportunities`',
    window: '28 days',
    how_to_read:
      "The Listener's aim: of those queued, how many the person did not dismiss. Expired ones show a queue that is too slow",
    never_conclude: '',
    screens: ['Opportunities'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Hours from found to posted',
    metrics: [],
    from: '`opportunities.seen_at` to the placement',
    window: '28 days, median',
    how_to_read: "Against each venue's reply window",
    never_conclude: '',
    screens: ['Opportunities'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Promotional share, per account',
    metrics: [],
    from: "The account's activity",
    window: '30 days',
    how_to_read:
      'Against its limit: at most 20% (Assumed), under 25% on Lobsters, at most 40% for a brand account. `unknown` is shown as unknown',
    never_conclude: '',
    screens: ['ProductCommunities', 'Accounts'],
    source: '13 §7',
    note: 'The limits are in 13 §5.5',
  },
  {
    engine: 'communities',
    name: 'Pacing used',
    metrics: [],
    from: 'Placements per community and account',
    window: 'This week',
    how_to_read: 'Against the limits of 13 §5.5',
    never_conclude: '',
    screens: ['ProductCommunities', 'Accounts'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'A launch',
    metrics: ['placement.reactions', 'placement.visits'],
    from: "The post's points and comments, visits, sign-ups",
    window: '48 hours, then 28 days',
    how_to_read: 'Which mechanisms fired. Points are recorded and not judged',
    never_conclude: 'That a score is success: the median Show HN scores 2',
    screens: ['Placements'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: "The organization's own posts on X",
    metrics: ['placement.reactions'],
    from: 'The API, within 30 days of a post',
    window: '30 days',
    how_to_read: 'Impressions and replies',
    never_conclude: 'That a post reached people on a network that gives no numbers',
    screens: ['Placements'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Paid reads',
    metrics: [],
    from: '`budgets`',
    window: 'The month',
    how_to_read: 'Spent against the budget, per connection',
    never_conclude: '',
    screens: ['Opportunities', 'ProductCommunities', 'Connections'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Challenges per site',
    metrics: [],
    from: '`handoffs`',
    window: '28 days',
    how_to_read: 'How often a person was interrupted',
    never_conclude: '',
    screens: ['Accounts'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Went out by itself',
    metrics: ['ops.released_standing'],
    from: '`approvals` with `kind = standing`, by place and account',
    window: '28 days, and since the standing approval was given',
    how_to_read: 'A count. Each item is listed in `standing.release_list`',
    never_conclude: 'That more is better. Pacing sets the pace, not the cap of the standing approval',
    screens: ['ProductCommunities', 'WeeklyReview', 'StandingApprovalDetail'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Held for a person',
    metrics: ['ops.held_for_person'],
    from: "Items inside an active standing approval's scope that became an ordinary request",
    window: '28 days',
    how_to_read: 'Each one is read: which check flagged, or that the second reader disagreed',
    never_conclude: 'A fault of the scope from one held item. Three in a row trip `sent_back`',
    screens: ['WeeklyReview', 'StandingApprovalDetail'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'Trips',
    metrics: [],
    from: '`standing.paused` events with their trip',
    window: '28 days, and per account over 90',
    how_to_read:
      'Each is read, like a removal. `removed` and `account_warning` are signals about the place or the account',
    never_conclude: '',
    screens: ['StandingApprovals', 'StandingApprovalDetail', 'WeeklyReview'],
    source: '13 §7',
  },
  {
    engine: 'communities',
    name: 'By-hand work offered, taken, not posted',
    metrics: [],
    from: '`tasks` by state, for the route By hand',
    window: '28 days',
    how_to_read:
      'What was offered and what the person chose to do. `not_posted` is optional work that was not taken',
    never_conclude: 'A failure, or a debt to catch up',
    screens: ['ProductCommunities', 'WeeklyReview'],
    source: '13 §7',
  },

  // Outreach. Chapter 14 section 12
  {
    engine: 'outreach',
    name: 'Sent, by step',
    metrics: [],
    from: '`mail_health`, `lead_events`',
    window: 'Per sequence, and 28 days',
    how_to_read: 'What left',
    never_conclude: '',
    screens: ['Sequences', 'SequenceDetail'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'Replies from people',
    metrics: ['conversations.started'],
    from: '`mail_messages` sorted by the Sorter',
    window: 'Per sequence',
    how_to_read: '"9 of 38". Automatic replies and bounces are not replies',
    never_conclude: "A rate from one list. A comparison with a vendor's benchmark",
    screens: ['Sequences', 'SequenceDetail'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'Replies by kind',
    metrics: [],
    from: '`mail_messages` sorted by the Sorter',
    window: 'Per sequence',
    how_to_read: 'Interested counts, the rest explains',
    never_conclude: 'That "not now" means no',
    screens: ['Sequences', 'SequenceDetail'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'No reply',
    metrics: [],
    from: 'Enrollments that are Done',
    window: 'Per sequence',
    how_to_read: 'Silence',
    never_conclude: 'That silence means no interest. Nothing says whether mail was opened',
    screens: ['SequenceDetail'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'Conversations',
    metrics: ['conversations.started'],
    from: 'Leads In conversation',
    window: '28 days',
    how_to_read: 'The count that matters before outcomes',
    never_conclude: '',
    screens: ['Leads', 'Numbers'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'Outcomes, by type',
    metrics: ['outcome.*'],
    from: '`lead_events`, recorded by a person',
    window: '28 days and all time',
    how_to_read: 'The result',
    never_conclude: 'That an outcome came from the message alone',
    screens: ['LeadDetail', 'Numbers', 'ProductNumbers'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'Time to first reply',
    metrics: [],
    from: 'Thread times',
    window: 'Per sequence',
    how_to_read: 'Most replies come within two days. After 14 days, close',
    never_conclude: '',
    screens: ['SequenceDetail'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'Hard bounces, complaints, unsubscribes',
    metrics: [],
    from: '`mail_health`',
    window: 'Day, 7 days, 30 days',
    how_to_read:
      'Against the levels of 14 §4.4. Hard bounces warn at 1 in a day and pause at 2 in a day, 3 in 7 days, or over 2% of the last 7 days once 100 were sent. A policy block pauses at once. A complaint pauses its sequence, and 2 in 30 days pause the mailbox. Unsubscribes in one sequence warn at 2 and pause it at 3',
    never_conclude: 'A percentage, below 100 sent',
    screens: ['Mailboxes', 'Sequences', 'SequenceDetail'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: "Google's reported spam rate",
    metrics: [],
    from: "Google's postmaster data, once a day",
    window: 'Day',
    how_to_read:
      'Present only at a volume Google reports on. Absent is normal. It warns at 0.1% and pauses the mailbox at 0.3%',
    never_conclude: 'That absent means zero',
    screens: ['Mailboxes'],
    source: '14 §12',
    note: 'The levels are in 14 §4.4',
  },
  {
    engine: 'outreach',
    name: 'Stage counts',
    metrics: [],
    from: '`leads`',
    window: 'Now',
    how_to_read: 'Where the list stands',
    never_conclude: '',
    screens: ['Leads'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'Step that drew the reply',
    metrics: [],
    from: 'The step before each reply',
    window: 'All sequences of one kind',
    how_to_read: 'Whether the third message earns its place',
    never_conclude: 'A winner between two texts on fewer than 100 people each',
    screens: ['SequenceDetail'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'How much the person rewrote',
    metrics: [],
    from: '`draft_versions`',
    window: '28 days',
    how_to_read: "A quality signal for the Outreach agent's route",
    never_conclude: '',
    screens: [],
    source: '14 §12',
    note: 'No chapter draws it on a screen',
  },
  {
    engine: 'outreach',
    name: 'Went out by itself',
    metrics: ['ops.released_standing'],
    from: '`approvals` with `kind = standing`: waves started and answers sent, with the people in them',
    window: '28 days, and since the standing approval was given',
    how_to_read: 'Counts. Each wave and answer is listed in `standing.release_list`',
    never_conclude:
      'That a standing approval "works" because much left under it. Replies and outcomes say that',
    screens: ['Sequences', 'WeeklyReview', 'StandingApprovalDetail'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'Held for a person',
    metrics: ['ops.held_for_person'],
    from: 'Waves and answers inside an active scope that became an ordinary request',
    window: '28 days',
    how_to_read: 'Each is read: which check flagged, or that the second reader disagreed',
    never_conclude: 'A fault of the scope from one held wave. Three in a row trip `sent_back`',
    screens: ['WeeklyReview', 'StandingApprovalDetail'],
    source: '14 §12',
  },
  {
    engine: 'outreach',
    name: 'Trips',
    metrics: [],
    from: '`standing.paused` events with their trip',
    window: '28 days',
    how_to_read: 'Each is read. `mail_health` and `complaint` are signals about the mailbox and the text',
    never_conclude: '',
    screens: ['StandingApprovals', 'StandingApprovalDetail', 'Mailboxes'],
    source: '14 §12',
    note: 'Opens and clicks inside mail are not measured. A tagged visit counts in the site analytics',
  },
] as const satisfies readonly EngineMeasureEntry[];

export function engineMeasuresOfEngine(engine: EngineKey): readonly EngineMeasureEntry[] {
  return engineMeasures.filter((entry) => entry.engine === engine);
}

export function engineMeasuresOfMetric(key: MetricKey): readonly EngineMeasureEntry[] {
  return engineMeasures.filter((entry) => (entry.metrics as readonly MetricKey[]).includes(key));
}

// ---------------------------------------------------------------------------------------------------
// Collectors: schedules, and what expires where
// ---------------------------------------------------------------------------------------------------

interface SourceScheduleEntry {
  name: string;
  collectors: readonly JobKind[];
  schedule: string;
  /** The days read again on each run. Null: none, or not a number of days. */
  collected_again_days: number | null;
  expires: string;
  /** `metric_sources.expires_after_days`. Null: it does not forget, or it is not stated. */
  expires_after_days: number | null;
  /** After this many days with no good run the source is at risk. Null: the chapter gives no number. */
  at_risk_after_days: number | null;
  cost: string;
  source: string;
  note?: string;
}

/** Chapter 15 section 4.2, with the days at risk of section 4.1. */
export const sourceSchedules = [
  {
    name: 'Search Console',
    collectors: ['collect.search_console'],
    schedule: 'Daily, one day at a time for each search type',
    collected_again_days: 5,
    expires: 'Not stated on any page read',
    expires_after_days: null,
    at_risk_after_days: null,
    cost: 'Free',
    source: '15 §4.2',
  },
  {
    name: 'Google Analytics',
    collectors: ['collect.analytics'],
    schedule: 'Daily',
    collected_again_days: 14,
    expires: "By the property's own setting",
    expires_after_days: null,
    at_risk_after_days: null,
    cost: "Free, within the property's quota",
    source: '15 §4.2',
  },
  {
    name: 'Bing Webmaster Tools',
    collectors: ['collect.bing_webmaster'],
    schedule: 'Daily',
    collected_again_days: 5,
    expires: 'Not stated',
    expires_after_days: null,
    at_risk_after_days: null,
    cost: 'Free',
    source: '15 §4.2',
  },
  {
    name: 'GitHub traffic',
    collectors: ['collect.github_traffic'],
    schedule: 'Daily, all 14 days each time',
    collected_again_days: 14,
    expires: 'After 14 days, and only the top 10 referrers and paths',
    expires_after_days: 14,
    at_risk_after_days: 1,
    cost: 'Free',
    source: '15 §4.2',
  },
  {
    name: 'GitHub stars, forks, release downloads',
    collectors: ['collect.github_repository'],
    schedule: 'Daily count. The weekly star history once a week',
    collected_again_days: null,
    expires: 'The history is kept',
    expires_after_days: null,
    at_risk_after_days: null,
    cost: 'Free',
    source: '15 §4.2',
  },
  {
    name: 'Apple report files',
    collectors: ['collect.appstore_reports'],
    schedule: 'Daily. Every new file is fetched',
    collected_again_days: 5,
    expires: 'Files are deleted after 35 days, and Apple stops making reports if they are left unread',
    expires_after_days: 35,
    at_risk_after_days: 9,
    cost: 'Free',
    source: '15 §4.2',
  },
  {
    name: 'Google Play report files',
    collectors: ['collect.play_reports'],
    schedule: 'Daily look at the storage bucket',
    collected_again_days: null,
    expires: 'Kept. Files appear 3 to 7 days late',
    expires_after_days: null,
    at_risk_after_days: null,
    cost: 'Free',
    source: '15 §4.2',
    note: 'Any file that changed is read again',
  },
  {
    name: 'Chrome Web Store',
    collectors: ['collect.chrome_web_store'],
    schedule: 'Daily, one call for each dimension',
    collected_again_days: 5,
    expires: 'After 2 months',
    expires_after_days: 60,
    at_risk_after_days: null,
    cost: 'Free',
    source: '15 §4.2',
    note: 'Two months is written as 60 days (11 §4.3 marks the span Assumed)',
  },
  {
    name: 'Package counters: npm, PyPI, crates.io, Homebrew',
    collectors: ['collect.package_downloads'],
    schedule: 'Daily',
    collected_again_days: null,
    expires: 'PyPI 180 days, crates.io 90 days per version, Homebrew rolling 30, 90 and 365 days',
    expires_after_days: 90,
    at_risk_after_days: null,
    cost: 'Free',
    source: '15 §4.2',
    note: 'The days are the shortest of the registries, crates.io',
  },
  {
    name: "Site logs through a CDN's analytics API",
    collectors: ['collect.site_logs'],
    schedule: 'Daily',
    collected_again_days: null,
    expires: '31 days at the CDN the research read',
    expires_after_days: 31,
    at_risk_after_days: null,
    cost: 'Free on its basic plan',
    source: '15 §4.2',
  },
  {
    name: 'Numbers that exist only on a screen',
    collectors: ['collect.console_screen'],
    schedule: 'Weekly, and on reading days',
    collected_again_days: null,
    expires: "Bing's AI report shows about 3 months",
    expires_after_days: null,
    at_risk_after_days: null,
    cost: 'A browser session',
    source: '15 §4.2',
  },
  {
    name: 'Web rank readings',
    collectors: ['sample.web_search'],
    schedule:
      'Weekly for each target query. Daily for up to 10 queries, for 14 days around a change. A changed reading is taken again the next day',
    collected_again_days: null,
    expires: '',
    expires_after_days: null,
    at_risk_after_days: null,
    cost: "About $0.0012 for a first results page at one vendor's standard rate",
    source: '15 §4.2',
  },
  {
    name: 'Store rank readings',
    collectors: ['sample.store_search'],
    schedule: 'Twice a week per term and storefront',
    collected_again_days: null,
    expires: '',
    expires_after_days: null,
    at_risk_after_days: null,
    cost: 'About the same as a web rank reading for a Google Play results page',
    source: '15 §4.2',
    note: '15 §4.2 says weekly and 11 §4.3 twice a week. The engine chapter wins where a detail differs',
  },
  {
    name: 'AI answer samples',
    collectors: ['sample.round_plan', 'sample.answer', 'sample.read_answer', 'sample.round_close'],
    schedule:
      'A weekly sampling day for each product: each prompt twice on each engine, at least 6 hours apart',
    collected_again_days: null,
    expires: '',
    expires_after_days: null,
    at_risk_after_days: null,
    cost: 'Browser time and one model reading per answer',
    source: '15 §4.2',
  },
  {
    name: 'The outreach mailbox',
    collectors: ['mail.sync'],
    schedule: 'Push, and a poll every 10 minutes',
    collected_again_days: null,
    expires: '',
    expires_after_days: null,
    at_risk_after_days: null,
    cost: 'Free',
    source: '15 §4.2',
  },
] as const satisfies readonly SourceScheduleEntry[];

// ---------------------------------------------------------------------------------------------------
// Attribution: tagged links and store tokens
// ---------------------------------------------------------------------------------------------------

/** `utm_medium`, a closed list. Chapter 15 section 9.1. */
export const utmMediums = [
  'community',
  'social',
  'email',
  'directory',
  'creator',
  'press',
  'listing',
  'docs',
] as const;
export const utmMediumSchema = z.enum(utmMediums);
export type UtmMedium = z.infer<typeof utmMediumSchema>;

/** The parts of a tagged link. Chapter 15 section 9.1. */
export const tagParts = [
  {
    part: 'tag',
    value:
      "The product's short name and five characters, such as pad-7k2qf. One per placement, never used twice",
  },
  { part: 'utm_source', value: 'The network: reddit, hackernews, linkedin, email' },
  { part: 'utm_medium', value: 'One of the closed list `utmMediums`' },
  { part: 'utm_campaign', value: "The campaign's short name" },
  { part: 'utm_content', value: 'The tag' },
] as const;

export const tagRules = {
  suffix_characters: 5,
  lower_case: true,
  per_placement: 1,
  reused: false,
  made_by: 'link.mint' satisfies MainOperationName,
  made_when: 'When the task is queued, so the draft already carries it',
  source: '15 §9.1',
} as const;

/** `links.form`. Chapter 15 section 9.2, with the store token of section 9.3. */
export const linkForms = [
  {
    key: 'tagged',
    used: 'The default, and the only form in email. The real address with the parameters',
    counted_by: 'Analytics sessions that carry the tag',
    source: '15 §9.2',
  },
  {
    key: 'short',
    used: "Where the destination is not the organization's own site, or a long address will not do. A subdomain the organization points at the platform, which redirects once. A place that bans shortened links gets the tagged form, and a short link never hides a destination on another domain from a venue that forbids it",
    counted_by:
      'The platform, in `link_clicks`. Clicks minus sessions is a rough measure of previews and bots',
    source: '15 §9.2',
  },
  {
    key: 'store_token',
    used: 'One token for each channel of a store listing, never one per post',
    counted_by: "The store's own reports",
    source: '15 §9.3',
  },
] as const;

interface StoreTokenEntry {
  store: 'app_store' | 'google_play' | 'chrome_web_store';
  token: string;
  parameters: readonly string[];
  max_length: number | null;
  floor: string | null;
  why_per_channel: string;
  source: string;
}

/** Store campaign tokens, one per channel. Chapter 15 section 9.3 and chapter 11 section 4.4. */
export const storeTokens = [
  {
    store: 'app_store',
    token: 'A campaign token of up to 30 characters in the link, one for each channel',
    parameters: ['pt', 'ct'],
    max_length: 30,
    floor: 'Apple shows a campaign only after 5 first-time downloads and 24 hours',
    why_per_channel: 'A token per post would never appear',
    source: '15 §9.3',
  },
  {
    store: 'google_play',
    token: "The channel and campaign in the link's referrer, encoded",
    parameters: ['referrer', 'utm_source', 'utm_campaign'],
    max_length: 512,
    floor: 'Small campaigns are grouped as "Other"',
    why_per_channel: 'Whether these values reach the Console is test 2 of chapter 06',
    source: '15 §9.3',
  },
  {
    store: 'chrome_web_store',
    token: 'The same campaign parameters on the listing link',
    parameters: ['utm_source', 'utm_campaign'],
    max_length: null,
    floor: null,
    why_per_channel: 'The API reports by each of them, one dimension per call',
    source: '15 §9.3',
  },
] as const satisfies readonly StoreTokenEntry[];

interface AttributionEntry {
  result: string;
  /** Whether it can be tied to one placement. */
  per_placement: 'yes' | 'no' | 'channel_only' | 'app_reports' | 'by_record';
  how: string;
}

/**
 * What can and cannot be attributed. Chapter 15 section 9.4. The Placements screen shows for a row only what
 * this allows; where the answer is no, the cell is empty and says why.
 */
export const attributionRules = [
  { result: 'A visit', per_placement: 'yes', how: 'The tag' },
  {
    result: 'A sign-up or key event in that visit',
    per_placement: 'yes',
    how: 'Analytics, after 12 days, once it has settled',
  },
  { result: 'A reply to an email', per_placement: 'yes', how: 'The thread' },
  { result: 'A reply in a community thread', per_placement: 'yes', how: 'The Listener reads the thread' },
  { result: 'A store install', per_placement: 'channel_only', how: "The token, above the store's floor" },
  {
    result: 'An install on one Android device',
    per_placement: 'app_reports',
    how: 'Only if the app reads the install referrer and reports it. Optional, built by the organization',
  },
  {
    result: 'A star, a clone, a package download',
    per_placement: 'no',
    how: "A mark on the chart at the time of the placement, and the repository's referrers. Shown beside each other, never as cause",
  },
  {
    result: 'Being named in an AI answer',
    per_placement: 'no',
    how: 'The share before and after, for the prompts a change aimed at',
  },
  {
    result: 'Word of mouth, a shared bare address, an assistant naming the product',
    per_placement: 'no',
    how: 'A rise in direct visits and in branded search, read as a whole',
  },
  {
    result: 'A customer',
    per_placement: 'by_record',
    how: "By the lead's record, or by what they said when asked (`selfreport.source`)",
  },
] as const satisfies readonly AttributionEntry[];

// ---------------------------------------------------------------------------------------------------
// Samples: AI answers and results pages
// ---------------------------------------------------------------------------------------------------

/** `samples.kind`. Chapter 15 section 3 and chapter 27. */
export const sampleKinds = ['ai_answer', 'web_rank', 'store_rank'] as const;
export type SampleKind = (typeof sampleKinds)[number];

interface AnswerEngineEntry {
  key: string;
  name: string;
  read: string;
  sign_in: 'sampling_account' | 'none';
  /** Whether it is one of the four assistants of the pooled figure. */
  in_pooled_figure: boolean;
}

/**
 * The engines that are sampled. Chapter 10 section 4.1 and chapter 15 sections 7.3 and 8.1. The chapters
 * name them in words; the keys are the values of `samples.engine` for an answer.
 */
export const answerEngines = [
  {
    key: 'chatgpt',
    name: 'ChatGPT',
    read: 'The web app, a new conversation for each run',
    sign_in: 'sampling_account',
    in_pooled_figure: true,
  },
  { key: 'perplexity', name: 'Perplexity', read: 'The web app', sign_in: 'none', in_pooled_figure: true },
  { key: 'gemini', name: 'Gemini', read: 'The web app', sign_in: 'sampling_account', in_pooled_figure: true },
  { key: 'claude', name: 'Claude', read: 'The web app', sign_in: 'sampling_account', in_pooled_figure: true },
  {
    key: 'ai_overviews',
    name: 'Google AI Overviews',
    read: 'The results page for the prompt, typed as a search',
    sign_in: 'none',
    in_pooled_figure: false,
  },
] as const satisfies readonly AnswerEngineEntry[];

export const answerEngineSchema = z.enum(answerEngines.map((engine) => engine.key));
export type AnswerEngine = z.infer<typeof answerEngineSchema>;

/** Sampling of AI answers. Chapter 15 section 8.1, chapter 10 sections 4, 5.1 and 7. */
export const answerSampling = {
  runs_per_round_default: 2,
  runs_per_round_near_the_middle: [3, 4],
  rounds_per_block: 4,
  runs_per_block_default: 8,
  near_the_middle_share: { from: 0.3, to: 0.7 },
  hours_between_runs_of_a_prompt: 6,
  conversations_per_account_per_hour: 20,
  run_timeout_seconds: 180,
  retries_in_round: 1,
  round_opens: 'Monday 00:00 UTC, the day being a setting of the product',
  round_closes_at_latest_hours: 48,
  failed_run_reasons: [
    'challenged',
    'signed_out',
    'rate_limited',
    'timeout',
    'interface_changed',
    'setting_mismatch',
  ],
  cell: 'One prompt on one engine in one block',
  cell_thin_below_good_runs: 6,
  engine_incomplete_over_thin_cell_share: 0.2,
  range_one_prompt: 'Wilson score interval',
  range_pooled:
    'Draw as many needs as the set has, with replacement, each with all its wordings and all their answers',
  range_draws: 2000,
  range_percentiles: [5, 95],
  range_level: 0.9,
  range_seed_stored: true,
  min_needs_for_pooled_range: 10,
  change:
    'Computed on the prompts present in both blocks, with its own range by the same draw. A change only when that range leaves out zero; otherwise the difference and "within the range"',
  change_outside_both: 'within the range',
  new_model_annotation: 'engine_release',
  extra_round_in_headline: false,
  brand_prompts_in_share: false,
  pilot_rounds_before_headline: 4,
  needs_per_product: { from: 12, to: 20 },
  wordings_per_need: { from: 3, to: 5 },
  brand_prompts_max: 8,
  prompts_per_product_max: 120,
  release_windows: 6,
  new_baseline_when_changed_share_over: 0.2,
  source_fetched_from_cited_share: 0.03,
  series_never_joined:
    'Consumer and API answers, two countries, or the two sides of an engine_release annotation',
  source: '15 §8.1',
  note: 'The values not in 15 §8.1 are from 10 §4.2, §5.1, §5.3 and §7. Pacing, the prompt set sizes and the new baseline share are marked Assumed',
} as const;

/** Rank readings. Chapter 15 section 8.2, chapter 09 section 4 and chapter 11 section 4.3. */
export const rankSampling = {
  unit: 'One results page for one query, country, language and device, with its time',
  kept: "In the top 10 or not, the place if so, and which of the organization's pages. Below 10 the place is kept and marked low confidence",
  confirm:
    'A reading that differs from the last one is taken again the next day. Only a change seen on two separate days is reported',
  confirmed_after_days_seen: 2,
  daily_queries_max: 10,
  daily_days_around_a_change: 14,
  cross_check:
    'Where Search Console has impressions for the query, its average position must agree in direction. If it does not, Search Console wins and the reading is flagged',
  store: "The same rules. A reading from Apple's public search is marked approximate",
  range: null,
  source: '15 §8.2',
} as const;

// ---------------------------------------------------------------------------------------------------
// Tests, mechanisms and what may be concluded
// ---------------------------------------------------------------------------------------------------

/** Listing tests and before-and-after comparisons. Chapter 15 section 10. */
export const testRules = {
  read_after_days: 14,
  whole_weeks: true,
  extend_step_days: 7,
  max_days: 42,
  no_verdict: 'no difference shown',
  nothing_shown_before_read_after: true,
  answers_verdict_after_windows: 2,
  email_texts_min_people_each: 100,
  annotation_while_running: 'test_running',
  source: '15 §10',
} as const;

/** The mechanism checks: what proves an action fired, and by when. Chapter 15 section 11.2. */
export const mechanisms = [
  {
    action: 'A page published or changed',
    check: 'It is indexed',
    evidence: 'search.indexed',
    due: '14 days',
  },
  {
    action: 'A post or answer placed',
    check: 'It is live. Its link was used at least once',
    evidence: 'placement.live, placement.visits',
    due: '2 days, 14 days',
  },
  {
    action: 'A listing changed',
    check: 'The store shows the new text',
    evidence: 'The listing read back',
    due: '3 days',
  },
  {
    action: 'A submission to a directory or a list',
    check: 'It is listed, or the pull request is merged',
    evidence: 'The page read back',
    due: "The venue's lead time",
  },
  {
    action: 'An email sequence',
    check: 'Delivered, and a person replied',
    evidence: 'No bounce. A reply',
    due: '14 days after the last step',
  },
  {
    action: 'A source that AI engines cite now names the product',
    check: 'The page names it. The engines name the product on a prompt where they did not',
    evidence: 'The page read back. 2 or more of 8 runs',
    due: 'The next block',
  },
  {
    action: 'A launch',
    check: "The thread is live, and the repository's referrers show it",
    evidence: "The network's API. github.referrers",
    due: '2 days',
  },
] as const;

/** `insights.confidence`, the strongest first, with the rung the screens draw. Chapter 15 section 12.2. */
export const confidenceLevels = [
  { key: 'fact', label: 'Fact', requires: 'A mechanism check and its evidence', rung: null },
  {
    key: 'measured',
    label: 'Measured',
    requires:
      'A test read on its date, as its source states it. Or a paired difference whose range leaves out zero',
    rung: 'Holds',
  },
  {
    key: 'likely',
    label: 'Likely',
    requires:
      'Counts above the floor. The same direction in two independent sources. One change on the subject in the block. No outside event marked',
    rung: 'Direction',
  },
  {
    key: 'possible',
    label: 'Possible',
    requires: 'One source only, or an overlapping change or event, or counts near the floor',
    rung: 'Counted',
  },
  {
    key: 'too_few_to_tell',
    label: 'Too few to tell',
    requires: 'Under the floor. Mechanisms are counted instead',
    rung: 'Counted',
  },
] as const;

export const confidenceSchema = z.enum(confidenceLevels.map((level) => level.key));
export type Confidence = z.infer<typeof confidenceSchema>;

/** What the Analyst may never conclude. Chapter 15 section 12.2. */
export const neverConcluded = [
  'A cause from timing alone, or anything stronger than Possible from one source',
  'A rank in an AI engine, or a winner between two close shares',
  'A change that sits inside the range',
  'A per-placement effect on installs, stars or AI answers',
  'Anything from a test before its date',
  "Success or failure against a vendor's benchmark",
  'Anything about a named competitor from a store console, which holds none',
  'That a missing or withheld value is zero',
] as const;

/** The funnel of each product type, as ProductNumbers shows it. Chapter 15 section 17 (Assumed). */
export const funnels = [
  {
    product_type: 'Store apps',
    steps: ['Impressions', 'page views', 'installs', 'first use', 'kept after 7 days'],
  },
  {
    product_type: 'Browser extensions',
    steps: ['Impressions', 'page views', 'installs', 'weekly users', 'uninstalls'],
  },
  {
    product_type: 'Desktop software and plugins',
    steps: ['Site visits', 'download clicks', 'first runs if the product reports them'],
  },
  {
    product_type: 'Open source',
    steps: [
      'Repository visitors',
      'unique cloners and package installs',
      'stars',
      'issues and pull requests from outside',
      'new contributors',
    ],
  },
  {
    product_type: 'Security and office appliances',
    steps: ['Impressions', 'visits', 'image downloads or demo requests', 'pilots', 'customers'],
  },
  { product_type: 'Business platforms', steps: ['Impressions', 'visits', 'demo requests', 'customers'] },
] as const;
