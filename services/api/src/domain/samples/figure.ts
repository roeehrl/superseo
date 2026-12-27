/**
 * One share out of the counted answers, with its range and with what changed. Chapter 10 section 7.2. The rules are
 * those of `metric.query`, and so is the code, so that one figure is the same in both.
 */
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import type { MainData } from '@superseo/api-contract/ops';
import { type AnswerRow, type Share as SharePart, shareDifference, shareIn } from '../metrics/answers.ts';
import { drawAgain, drawSeed, type Range, rateDifference, wilson } from '../metrics/chance.ts';
import { groupBy } from '../metrics/groups.ts';
import { type Interface, isAssistant } from './engines.ts';
import type { Reading } from './readings.ts';
import { rounded } from './window.ts';

type Shared = MainData<'sample.share'>;
type SharedItem = Shared['items'][number];
export type ShownShare = SharedItem['named_first'];
export type Compared = Pick<
  SharedItem,
  | 'previous'
  | 'previous_count'
  | 'previous_base'
  | 'difference'
  | 'difference_low'
  | 'difference_high'
  | 'change'
  | 'not_compared_because'
>;

/** What a share is taken over. */
export interface Scope {
  /** Null: the four assistants together. */
  readonly engine: string | null;
  readonly by: Interface;
  /** Whether these are the answers to one prompt, whose range is a Wilson score interval. */
  readonly is_one_prompt: boolean;
}

export type Hits = (reading: Reading) => number;

export interface Figure {
  readonly shown: ShownShare;
  /** The cells of the scope that are not thin and not of an incomplete engine. */
  readonly good: readonly Reading[];
  readonly engines_left_out: readonly string[];
  readonly part: SharePart;
}

export const method: Shared['method'] = {
  level: answerSampling.range_level,
  draws: answerSampling.range_draws,
  seed: drawSeed,
};

export const inScope =
  (scope: Scope) =>
  (reading: Reading): boolean =>
    reading.by === scope.by &&
    (scope.engine === null ? isAssistant(reading.engine) : reading.engine === scope.engine);

const add = (readings: readonly Reading[], hits: Hits): number =>
  readings.reduce((all, one) => all + hits(one), 0);
export const answersOf: Hits = ({ answers }) => answers;

const noDay = new Date(0);
const rowOf = (reading: Reading, hits: number): AnswerRow => ({
  product_id: '',
  engine: reading.engine,
  prompt: reading.prompt,
  need: reading.need,
  country: '',
  day: '',
  answers: reading.answers,
  named: hits,
  named_first: 0,
  cited: 0,
  no_search: 0,
  hosts: {},
  products: {},
  last_at: noDay,
});

const show = (
  { count, base }: { count: number; base: number },
  state: ShownShare['state'],
  range: Range | null = null,
): ShownShare => {
  const isShown = state === 'ok' || state === 'incomplete';
  return {
    count,
    base,
    value: isShown ? rounded(count / base) : null,
    low: isShown && range !== null ? rounded(range.low) : null,
    high: isShown && range !== null ? rounded(range.high) : null,
    state,
  };
};

/** The share of the answers in this scope that `hits` counts. */
export function figureOf(readings: readonly Reading[], hits: Hits, scope: Scope): Figure {
  const own = readings.filter(inScope(scope));
  const part = shareIn(
    own.map((reading) => rowOf(reading, hits(reading))),
    'answers.named',
    '',
    { engine: scope.engine, prompt: scope.is_one_prompt ? 'one' : null },
  );
  const inPart = new Set(part.cells.map(({ engine, prompt }) => `${engine} ${prompt}`));
  const good = own.filter(({ engine, prompt }) => inPart.has(`${engine} ${prompt}`));
  const counts = { count: add(good, hits), base: add(good, answersOf) };
  const isIncomplete = scope.engine !== null && part.incomplete.includes(scope.engine);
  const shown =
    add(own, answersOf) === 0
      ? show({ count: 0, base: 0 }, 'no_answers')
      : good.length === 0
        ? show({ count: add(own, hits), base: add(own, answersOf) }, 'thin')
        : scope.is_one_prompt
          ? show(counts, 'ok', wilson(counts.count, counts.base))
          : part.value === null
            ? show(counts, 'few_needs')
            : show(counts, isIncomplete ? 'incomplete' : 'ok', part.range);
  return { shown, good, engines_left_out: scope.engine === null ? part.incomplete : [], part };
}

/**
 * A share out of a part of the answers, such as those that searched. The cells are thin or not as a whole, because
 * a part of one is nearly always below the floor. The range draws the needs again, and one prompt has the interval
 * of its own answers.
 */
export function partShare(figure: Figure, base: Hits, hits: Hits, scope: Scope): ShownShare {
  const counts = { count: add(figure.good, hits), base: add(figure.good, base) };
  if (counts.base === 0) return show(counts, 'no_answers');
  if (scope.is_one_prompt) {
    return counts.base < answerSampling.cell_thin_below_good_runs
      ? show(counts, 'thin')
      : show(counts, 'ok', wilson(counts.count, counts.base));
  }
  const needs = [...groupBy(figure.good, ({ need }) => need).values()]
    .map((readings) => ({ count: add(readings, hits), base: add(readings, base) }))
    .filter((need) => need.base > 0);
  if (needs.length < answerSampling.min_needs_for_pooled_range) return show(counts, 'few_needs');
  const range = drawAgain(needs, (drawn) => {
    const all = drawn.reduce((sum, need) => sum + need.base, 0);
    return all === 0 ? null : drawn.reduce((sum, need) => sum + need.count, 0) / all;
  });
  return show(counts, 'ok', range);
}

export const notCompared: Compared = {
  previous: null,
  previous_count: null,
  previous_base: null,
  difference: null,
  difference_low: null,
  difference_high: null,
  change: null,
  not_compared_because: null,
};

/** One prompt, on the engines that both windows have. */
function promptDifference(now: SharePart, before: SharePart) {
  const shared = (one: SharePart, other: SharePart) => {
    const cells = one.cells.filter(({ engine }) => other.cells.some((cell) => cell.engine === engine));
    return {
      hits: cells.reduce((all, cell) => all + cell.hits, 0),
      answers: cells.reduce((all, cell) => all + cell.answers, 0),
    };
  };
  const [after, earlier] = [shared(now, before), shared(before, now)];
  if (after.answers === 0) return null;
  return {
    difference: after.hits / after.answers - earlier.hits / earlier.answers,
    range: rateDifference(after.hits, after.answers, earlier.hits, earlier.answers),
  };
}

/** This window against the one before. `broken` is the mark that keeps them apart. */
export function compareFigures(now: Figure, before: Figure, broken: string | null, scope: Scope): Compared {
  if (now.shown.state === 'no_answers') return notCompared;
  if (before.shown.state === 'no_answers') {
    return { ...notCompared, change: 'not_compared', not_compared_because: 'no_earlier_data' };
  }
  const { value, count, base } = before.shown;
  const plain = { ...notCompared, previous: value, previous_count: count, previous_base: base };
  if (broken !== null) return { ...plain, change: 'not_compared', not_compared_because: broken };
  if (now.shown.value === null || value === null) return { ...plain, change: 'too_few' };
  const found = scope.is_one_prompt
    ? promptDifference(now.part, before.part)
    : shareDifference(now.part, before.part);
  if (found === null) return { ...plain, change: 'not_compared', not_compared_because: 'other_prompts' };
  const { difference, range } = found;
  return {
    ...plain,
    difference: rounded(difference),
    difference_low: range === null ? null : rounded(range.low),
    difference_high: range === null ? null : rounded(range.high),
    change: range === null ? 'too_few' : range.low > 0 ? 'up' : range.high < 0 ? 'down' : 'within',
  };
}
