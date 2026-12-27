/** How rows become the number of one window, and what two windows may be called. 15 sections 7 and 11. */
import { isCountChange, smallNumberRules } from '@superseo/api-contract/manifest/metrics';
import type { Change, Days } from '@superseo/api-contract/ops/main/metric';
import type { Definition } from './catalog.ts';
import {
  averageDifference,
  median,
  medianDifference,
  type Range,
  rateDifference,
  type Weighed,
} from './chance.ts';
import { groupBy } from './groups.ts';
import type { DayRow } from './rows.ts';
import type { Dimensions } from './types.ts';

/** What a rate is made of. For each store it is that store's own two numbers. 15 section 7.4. */
interface Made {
  readonly counted: string;
  readonly base: string;
  /** The dimensions that this pair stands for. */
  readonly is: Dimensions;
}
export const madeOf: Readonly<Record<string, readonly Made[]>> = {
  'search.ctr': [{ counted: 'search.clicks', base: 'search.impressions', is: {} }],
  'search.position': [{ counted: 'search.position', base: 'search.impressions', is: {} }],
  'store.page_to_install': [
    { counted: 'appstore.first_downloads', base: 'appstore.page_views', is: { store: 'app_store' } },
    { counted: 'play.installs', base: 'play.listing_visitors', is: { store: 'google_play' } },
    { counted: 'cws.installs', base: 'cws.page_views', is: { store: 'chrome_web_store' } },
  ],
};
/** The metrics whose rows a metric is made of. */
export const componentsOf = (metric: string): string[] =>
  metric in madeOf
    ? [...new Set((madeOf[metric] ?? []).flatMap(({ counted, base }) => [counted, base]))]
    : [metric];

export const inDays = (day: string, { from, to }: Days): boolean => day >= from && day <= to;
export const sum = (values: readonly number[]): number => values.reduce((total, one) => total + one, 0);
export const latestOf = <Row extends { day: string }>(rows: readonly Row[]): Row | undefined =>
  rows.reduce<Row | undefined>(
    (last, row) => (last === undefined || row.day >= last.day ? row : last),
    undefined,
  );
export const seriesKey = ({ source, dimensions }: DayRow): string =>
  `${source} ${JSON.stringify(Object.entries(dimensions).sort())}`;
export const matches = (row: DayRow, wanted: Dimensions): boolean =>
  Object.entries(wanted).every(([key, value]) => row.dimensions[key] === value);

/** The number of one window. */
export interface Figure {
  readonly value: number | null;
  readonly text: string | null;
  readonly count: number | null;
  readonly base: number | null;
  /** For a median: what it is of. */
  readonly all: readonly number[];
  /** For a weighted average: its days. */
  readonly weighed: readonly Weighed[];
  /** For one last reading: it was not seen on a second day yet, or the source may still revise it. */
  readonly isUnconfirmed: boolean;
}
export const nothing: Figure = {
  value: null,
  text: null,
  count: null,
  base: null,
  all: [],
  weighed: [],
  isUnconfirmed: false,
};

export type Rule = 'sum' | 'latest' | 'latest_sum' | 'yes_of' | 'rate' | 'average' | 'median';

export function ruleOf({ key, aggregation, unit }: Definition): Rule {
  if (key === 'agents.completed' || (aggregation === 'latest' && unit === 'yes_no')) return 'yes_of';
  if (aggregation === 'latest') return unit === 'count' ? 'latest_sum' : 'latest';
  if (aggregation === 'ratio') return 'rate';
  if (aggregation === 'weighted_average') return 'average';
  return aggregation === 'median' ? 'median' : 'sum';
}

/** A number that is shown as read, and never added up over days. */
export const isLastReading = (rule: Rule): boolean => ['latest', 'latest_sum', 'yes_of'].includes(rule);

export const numbersOf = (rows: readonly DayRow[]): number[] =>
  rows.flatMap(({ value }) => (value === null ? [] : [value]));

/** The last reading of each series. Two sources that read the same thing, such as a placement, are one. */
const readings = (rows: readonly DayRow[], isOneThing: boolean): DayRow[] =>
  [
    ...groupBy(rows, (row) =>
      isOneThing ? JSON.stringify(Object.entries(row.dimensions).sort()) : seriesKey(row),
    ).values(),
  ].flatMap((series) => latestOf(series) ?? []);

/** Rows of a base that belong to the same day, source and dimensions as a row of what is counted. */
const pairKey = (row: DayRow): string => `${row.day} ${seriesKey(row)}`;

export function figureOf(rule: Rule, metric: string, rows: readonly DayRow[]): Figure {
  if (rows.length === 0) return nothing;
  switch (rule) {
    case 'sum': {
      const values = numbersOf(rows);
      return values.length === 0 ? nothing : { ...nothing, value: sum(values) };
    }
    case 'median': {
      const all = numbersOf(rows);
      return { ...nothing, value: median(all), count: all.length, base: all.length, all };
    }
    case 'latest': {
      const last = latestOf(rows);
      return {
        ...nothing,
        value: last?.value ?? null,
        text: last?.text ?? null,
        isUnconfirmed: last?.provisional ?? false,
      };
    }
    case 'latest_sum': {
      const last = readings(rows, false);
      const values = numbersOf(last);
      const [first] = last;
      return {
        ...nothing,
        value: values.length === 0 ? null : sum(values),
        text: values.length === 0 && last.length === 1 ? (first?.text ?? null) : null,
      };
    }
    case 'yes_of': {
      const values = numbersOf(readings(rows, true));
      if (values.length === 0) return nothing;
      const count = sum(values);
      return { ...nothing, value: count, count, base: values.length };
    }
    case 'rate':
    case 'average': {
      const pairs = madeOf[metric] ?? [];
      const counted = rows.filter((row) => pairs.some((pair) => pair.counted === row.metric));
      const under = rows.filter((row) => pairs.some((pair) => pair.base === row.metric));
      if (rule === 'rate') {
        const base = sum(numbersOf(under));
        if (numbersOf(under).length === 0 || numbersOf(counted).length === 0) return nothing;
        const count = sum(numbersOf(counted));
        return { ...nothing, value: base === 0 ? null : count / base, count, base };
      }
      const weights = new Map(under.map((row) => [pairKey(row), row.value ?? 0]));
      const weighed = counted.flatMap((row) =>
        row.value === null
          ? []
          : [{ day: row.day, value: row.value, weight: weights.get(pairKey(row)) ?? 0 }],
      );
      const base = sum(weighed.map(({ weight }) => weight));
      if (weighed.length === 0) return nothing;
      const value = base === 0 ? null : sum(weighed.map(({ value: one, weight }) => one * weight)) / base;
      return { ...nothing, value, base, weighed: weighed.filter(({ weight }) => weight > 0) };
    }
  }
}

export const unshown = smallNumberRules.rate_percentage_min_base;
const least = smallNumberRules.percentage_min_each_window;

export interface Compared {
  readonly difference: number | null;
  readonly range: Range | null;
  readonly percent: number | null;
  readonly change: Change | null;
}
export const notCompared: Compared = { difference: null, range: null, percent: null, change: null };

export const outside = ({ low, high }: Range): Change => (low > 0 ? 'up' : high < 0 ? 'down' : 'within');

/** The first page of results. Nothing is concluded below it, and no place there is a rank. 09 section 7. */
const firstPage = 10;
/** The days that an average needs in each window, so that a weekday alone does not move it. */
const leastDays = 7;
const daysOf = (all: readonly Weighed[]): number => new Set(all.map(({ day }) => day)).size;

/**
 * Two last readings of a place. A place is read as it stands and not counted, so a move is no matter of chance:
 * it is a change once both places were seen on two days. 09 section 7, 15 section 8.2.
 */
function comparePlaces(metric: string, now: Figure, before: Figure): Change | null {
  if (now.value === null || before.value === null || now.isUnconfirmed || before.isUnconfirmed) return null;
  if (metric === 'search.rank' && Math.min(now.value, before.value) > firstPage) return null;
  return now.value === before.value ? 'within' : now.value > before.value ? 'up' : 'down';
}

export function compare(
  rule: Rule,
  { metric, unit }: { readonly metric: string; readonly unit: string },
  now: Figure,
  before: Figure,
): Compared {
  if (now.value === null || before.value === null) return notCompared;
  const difference = now.value - before.value;
  const plain = { ...notCompared, difference };
  switch (rule) {
    case 'rate': {
      const [count, base] = [now.count ?? 0, now.base ?? 0];
      const [earlier, earlierBase] = [before.count ?? 0, before.base ?? 0];
      if (base < unshown || earlierBase < unshown) return { ...plain, change: 'too_few' };
      const range = rateDifference(count, base, earlier, earlierBase);
      return { ...plain, range, change: outside(range) };
    }
    case 'median': {
      if (now.all.length < least || before.all.length < least) return { ...plain, change: 'too_few' };
      const range = medianDifference(now.all, before.all);
      return { ...plain, range, change: range === null ? null : outside(range) };
    }
    case 'sum':
    case 'latest_sum': {
      if (unit !== 'count') return plain;
      if (now.value < least || before.value < least) return { ...plain, change: 'too_few' };
      return {
        ...plain,
        percent: difference / before.value,
        change: isCountChange(before.value, now.value) ? (difference > 0 ? 'up' : 'down') : 'within',
      };
    }
    case 'yes_of':
      return { ...plain, change: 'too_few' };
    case 'average': {
      if (daysOf(now.weighed) < leastDays || daysOf(before.weighed) < leastDays) {
        return { ...plain, change: 'too_few' };
      }
      const range = averageDifference(now.weighed, before.weighed);
      return { ...plain, range, change: outside(range) };
    }
    case 'latest':
      return unit === 'place' ? { ...plain, change: comparePlaces(metric, now, before) } : plain;
  }
}
