/** The table that the Analyst reads, and what code holds an insight to. Chapter 15 sections 11.1 and 12.2. */
import { metricOfKey } from '@superseo/api-contract/manifest/metrics';
import { numberOf, type Row, textOf } from '../shared.ts';
import type { Insight } from './index.ts';

const changes = {
  up: 'a change',
  down: 'a change',
  within: 'inside the range',
  too_few: 'too few',
  not_compared: 'not compared',
} as const;
export type Change = (typeof changes)[keyof typeof changes];

export interface TableRow {
  readonly ref: string;
  /** What it is evidence as: the lineage of a value, `check:<id>` or `experiment:<id>`. */
  readonly evidence: string;
  readonly kind: 'value' | 'check' | 'experiment';
  readonly metric: string;
  readonly now: number | null;
  readonly before: number | null;
  readonly difference: number | null;
  /** How many of how many, in both windows, for a rate and a share. */
  readonly counts: string;
  readonly range: string;
  readonly change: Change;
  /** Where the thing itself went: a place in the results that goes down is a better one. */
  readonly way: 'better' | 'worse' | null;
  /** The difference of the same prompts in both windows, whose range leaves out zero. */
  readonly isPaired: boolean;
  /** It says whether something happened, and is no count. */
  readonly isFact: boolean;
  readonly source: string;
  readonly last_day: string;
  readonly fetched_at: string;
  readonly is_provisional: boolean;
  /** Why there is no value, or what to know of it. */
  readonly note: string;
  /** The source gave no value. One that is under its floor was counted, and too little. */
  readonly isMissing: boolean;
}

const isOfAnswers = (metric: string): boolean => metric.startsWith('answers.');

/** What a value is split by, such as the country or the engine. */
function splitOf(value: Row): string {
  const dimensions = Object.values((value.dimensions as Row | undefined) ?? {});
  const engine = textOf(value, 'engine_name');
  const words = [...dimensions, ...(engine === null ? [] : [engine])].map(String);
  return words.length === 0 ? '' : ` (${words.join(', ')})`;
}

const round = (value: number): string => String(Number(value.toFixed(4)));

/** One row for each value of `metric.query` and `sample.share`. One that nothing can point at is left out. */
export function rowsForTable(values: readonly Row[]): TableRow[] {
  return values.flatMap((value, index) => {
    const evidence = textOf(value, 'lineage');
    const metric = textOf(value, 'metric');
    if (evidence === null || metric === null) return [];
    const [now, before] = [numberOf(value, 'value'), numberOf(value, 'previous')];
    const base = numberOf(value, 'base');
    const previousBase = numberOf(value, 'previous_base');
    const [low, high] = [numberOf(value, 'low'), numberOf(value, 'high')];
    const [lowest, highest] = [numberOf(value, 'difference_low'), numberOf(value, 'difference_high')];
    const said = textOf(value, 'change') ?? 'not_compared';
    const change = changes[said as keyof typeof changes] ?? 'not compared';
    const isUp = said === 'up';
    const text = textOf(value, 'text');
    const notes = [text, textOf(value, 'state_text'), textOf(value, 'not_compared_because')];
    return [
      {
        ref: `m${index + 1}`,
        evidence,
        kind: 'value',
        metric: `${metric}${splitOf(value)}`,
        now,
        before,
        difference: numberOf(value, 'difference'),
        counts: [
          ...(base === null ? [] : [`${value.count ?? '?'} of ${base}`]),
          ...(previousBase === null ? [] : [`before ${value.previous_count ?? '?'} of ${previousBase}`]),
        ].join(', '),
        range: [
          ...(low === null || high === null ? [] : [`${round(low)} to ${round(high)}`]),
          ...(lowest === null || highest === null
            ? []
            : [`difference ${round(lowest)} to ${round(highest)}`]),
        ].join(', '),
        change,
        way: change !== 'a change' ? null : isUp === (value.unit === 'place') ? 'worse' : 'better',
        isPaired: change === 'a change' && isOfAnswers(metric),
        isFact: value.unit === 'yes_no' && now !== null,
        source: textOf(value, 'source') ?? 'not named',
        last_day: textOf(value, 'last_day') ?? 'none',
        fetched_at: textOf(value, 'fetched_at')?.slice(0, 16) ?? 'never',
        is_provisional: value.is_provisional === true,
        note: notes.filter((one) => one !== null).join('. '),
        isMissing: now === null && text === null && value.state !== 'under_floor',
      } satisfies TableRow,
    ];
  });
}

/** What was looked at and is no number: a mechanism check that fell due, or a listing test that was read. */
export interface Seen {
  readonly id: string;
  readonly what: string;
  readonly result: string;
  readonly on: string;
}

export const rowsOfSeen = (kind: 'check' | 'experiment', seen: readonly Seen[]): TableRow[] =>
  seen.map(({ id, what, result, on }, index) => ({
    ref: `${kind === 'check' ? 'c' : 't'}${index + 1}`,
    evidence: `${kind}:${id}`,
    kind,
    metric: what,
    now: null,
    before: null,
    difference: null,
    counts: '',
    range: '',
    change: 'not compared',
    way: null,
    isPaired: false,
    isFact: kind === 'check',
    source: kind === 'check' ? 'a mechanism check' : 'a listing test',
    last_day: on,
    fetched_at: on,
    is_provisional: false,
    note: result,
    isMissing: false,
  }));

const rank = /\brank(?:s|ed|ing)?\b|\bposition\b|\bnumber one\b|\bfirst place\b|\btop (?:spot|\w+)\b|#\s*\d/i;
export const saysRank = (text: string): boolean => rank.test(text);

const sourceKeysByName: Readonly<Record<string, string>> = {
  'google search console': 'search_console',
  'search console': 'search_console',
  'google url inspection': 'search_console_inspection',
  'search console sitemaps': 'search_console_sitemaps',
  'bing webmaster tools': 'bing_webmaster',
  'google analytics': 'analytics',
  analytics: 'analytics',
  'site logs': 'cdn_logs',
  'the crawl of the site': 'site_crawl',
  'chrome ux report': 'crux',
  'pagespeed insights': 'pagespeed',
  'google search status': 'search_status',
  'results page': 'results_page',
  'ai answer samples': 'ai_engine',
  'trials of coding agents': 'coding_agent',
  'app store connect': 'appstore_reports',
  'google play reports': 'play_reports',
  'play console, on screen': 'play_console_screen',
  'numbers on a screen': 'console_screen',
  'android vitals': 'android_vitals',
  'chrome web store': 'chrome_web_store',
  github: 'github',
  'github traffic': 'github_traffic',
  'github repository': 'github_repository',
  'github activity': 'github_activity',
  'github community profile': 'community_profile',
  'security scorecard': 'security_scorecard',
  homebrew: 'homebrew',
  npm: 'npm',
  pypi: 'pypi',
  'crates.io': 'crates',
  'package registries': 'package_downloads',
};

const collectorWord = (collector: string | null | undefined): string | null =>
  collector?.startsWith('collect.') === true ? collector.slice('collect.'.length) : (collector ?? null);

/** Matches services/api/src/domain/metrics/catalog.ts `collectorOfPart` so shared collectors count as one path. */
function collectorOfPart(metricKey: string, source: string): string {
  const normalized = source.trim().toLowerCase();
  const provider = sourceKeysByName[normalized] ?? normalized.replace(/\s+/g, '_');
  const entry = metricOfKey(metricKey)?.sources.find((one) => one.provider === provider);
  if (entry !== undefined) {
    return collectorWord(entry.collector) ?? provider;
  }
  if (provider === 'homebrew' || provider === 'npm' || provider === 'pypi' || provider === 'crates') {
    return 'package_downloads';
  }
  return provider;
}

/** Sources of one collection path are one source. Every answer of an engine is read by one sampler. */
const pathOf = ({ metric, source }: TableRow): string => {
  if (isOfAnswers(metric)) return 'answers';
  const metricKey = metric.replace(/\s*\([^)]*\)$/, '').trim();
  return collectorOfPart(metricKey, source);
};

/** What the insight rests on: the rows that it names, and those of its slots. */
export const rowNames = ({ rows, slots }: Pick<Insight, 'rows' | 'slots'>): string[] => [
  ...new Set([...rows, ...slots.map(({ row }) => row)]),
];

export function insightProblems(insight: Insight, table: ReadonlyMap<string, TableRow>): string[] {
  const { sentence, mechanism, confidence_reason, other_explanations, slots, confidence, kind } = insight;
  const problems: string[] = [];
  const named = rowNames(insight);
  if (named.length === 0) problems.push('it rests on no row');
  const unknown = named.filter((ref) => !table.has(ref));
  if (unknown.length > 0) problems.push(`the table has no row ${unknown.join(', ')}`);
  const used = named.flatMap((ref) => table.get(ref) ?? []);
  const texts = [sentence, mechanism, confidence_reason, ...other_explanations];
  const inText = new Set(
    texts.flatMap((text) => [...text.matchAll(/\{([a-z_]+)\}/g)].map(([, slot]) => slot)),
  );
  const held = new Set<string | undefined>(slots.map(({ slot }) => slot));
  if ([...inText].some((slot) => !held.has(slot)) || slots.some(({ slot }) => !inText.has(slot))) {
    problems.push('the slots of the texts and of the list are not the same');
  }
  if (held.size < slots.length) problems.push('two slots have one name');
  // "28 days" is the name of the window and no measured value.
  const hasDigit = (text: string) =>
    /\d/.test(text.replace(/\{[a-z_]+\}/g, '').replace(/\b28[- ]days?\b/g, ''));
  if (texts.some(hasDigit)) problems.push('a number is typed in a text. Use a slot');
  for (const { slot, row, value } of slots) {
    const found = table.get(row);
    if (found !== undefined && found[value] === null) problems.push(`the value of {${slot}} is missing`);
  }
  const missing = used.filter(({ isMissing }) => isMissing);
  if (kind !== 'missing_number' && missing.length > 0) {
    problems.push(`${missing.map(({ ref }) => ref).join(', ')} has no value to rest on`);
  }
  if (used.some(({ metric }) => isOfAnswers(metric)) && texts.some(saysRank)) {
    problems.push('an AI engine has no rank');
  }
  if (
    texts.some((text) => /%|\bper ?cent\b/i.test(text)) &&
    used.some(({ change }) => change === 'too few')
  ) {
    problems.push('a percentage on so small a base says nothing. Give the counts');
  }
  const real = used.filter(({ change }) => change === 'a change');
  const compared = new Set(slots.filter(({ value }) => value !== 'now').map(({ row }) => row));
  const isSaidToMove = kind === 'change' || (kind !== 'no_change' && compared.size > 0);
  const told = compared.size === 0 ? real : real.filter(({ ref }) => compared.has(ref));
  if (isSaidToMove && told.length === 0) {
    problems.push(
      'no row that it sets side by side shows a change. Call it no_change, or give the counts of now',
    );
  }
  // What a test or a check found is its own result, and not what a number did beside it.
  const isRead = kind === 'test' && compared.size === 0 && used.some((row) => row.kind === 'experiment');
  if (confidence === 'measured' && !isRead && !(told.length > 0 && told.every(({ isPaired }) => isPaired))) {
    problems.push('measured needs a test that was read, or a paired difference whose range leaves out zero');
  }
  if (confidence === 'likely') {
    const ways = new Set(real.map(({ way }) => way));
    if (ways.size !== 1 || new Set(real.map(pathOf)).size < 2)
      problems.push('likely needs the same direction in two sources');
  }
  const isLookedAt = kind === 'mechanism' && compared.size === 0 && used.some(({ isFact }) => isFact);
  if (confidence === 'fact' && !isLookedAt) {
    problems.push('only a mechanism check is a fact, and nothing that sets two windows side by side');
  }
  return problems;
}
