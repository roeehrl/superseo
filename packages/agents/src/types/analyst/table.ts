/** The table that the Analyst reads, and what code holds an insight to. Chapter 15 sections 11.1 and 12.2. */
import { numberOf, type Row, textOf } from '../shared.ts';
import type { Insight } from './index.ts';

export type Change = 'a change' | 'inside the range' | 'too few' | 'missing';

export interface TableRow {
  readonly ref: string;
  readonly metric: string;
  readonly now: number | null;
  readonly before: number | null;
  readonly difference: number | null;
  readonly change: Change;
  /** A paired difference of samples whose range leaves out zero. */
  readonly isPaired: boolean;
  readonly source: string;
  readonly last_day: string;
  readonly is_provisional: boolean;
}

/** Under so many in either window a difference is shown in units and proves nothing. */
const countFloor = 30;

export function rowsForTable(values: readonly Row[]): TableRow[] {
  return values.map((value, index) => {
    const now = numberOf(value, 'value') ?? numberOf(value, 'share');
    const before = numberOf(value, 'previous');
    const low = numberOf(value, 'difference_low');
    const high = numberOf(value, 'difference_high');
    const isPaired = low !== null && high !== null;
    const difference = now === null || before === null ? null : Number((now - before).toFixed(4));
    return {
      ref: `m${index + 1}`,
      metric: textOf(value, 'metric') ?? textOf(value, 'key') ?? 'share of answers',
      now,
      before,
      difference,
      change: isPaired
        ? low > 0 || high < 0
          ? 'a change'
          : 'inside the range'
        : changeOf(value, now, before),
      isPaired,
      source: textOf(value, 'source') ?? 'not named',
      last_day: textOf(value, 'last_day') ?? 'not named',
      is_provisional: value.is_provisional === true,
    };
  });
}

function changeOf(value: Row, now: number | null, before: number | null): Change {
  if (now === null || before === null) return 'missing';
  // A rate is judged on what it was counted from, and a source that gives no base proves nothing by it.
  const isRate = textOf(value, 'unit') === 'rate';
  const [a, b] = isRate
    ? [numberOf(value, 'base') ?? 0, numberOf(value, 'previous_base') ?? 0]
    : [now, before];
  if (Math.min(a, b) < (isRate ? 100 : countFloor)) return 'too few';
  if (isRate) {
    const spread = 2 * Math.sqrt((now * (1 - now)) / a + (before * (1 - before)) / b);
    return Math.abs(now - before) > spread ? 'a change' : 'inside the range';
  }
  return Math.abs(now - before) > 2 * Math.sqrt(now + before) ? 'a change' : 'inside the range';
}

const rank = /\brank(?:s|ed|ing)?\b|\bposition\b|\bnumber one\b|\bfirst place\b|\btop (?:spot|\w+)\b|#\s*\d/i;
export const saysRank = (text: string): boolean => rank.test(text);

/** Sources of one collection path are one source. */
const pathOf = ({ source }: TableRow): string => source.toLowerCase();

export function insightProblems(insight: Insight, table: ReadonlyMap<string, TableRow>): string[] {
  const { sentence, slots, rows, confidence, kind } = insight;
  const problems: string[] = [];
  const named = [...new Set([...rows, ...slots.map(({ row }) => row)])];
  const unknown = named.filter((ref) => !table.has(ref));
  if (unknown.length > 0) problems.push(`the table has no row ${unknown.join(', ')}`);
  const used = named.flatMap((ref) => table.get(ref) ?? []);
  const inText = [...sentence.matchAll(/\{([a-z_]+)\}/g)].map(([, slot]) => slot);
  const held = new Set(slots.map(({ slot }) => slot));
  if (inText.some((slot) => !held.has(slot ?? '')) || slots.some(({ slot }) => !inText.includes(slot))) {
    problems.push('the slots of the sentence and of the list are not the same');
  }
  // "28 days" is the name of the window and no measured value.
  if (/\d/.test(sentence.replace(/\{[a-z_]+\}/g, '').replace(/\b28[- ]days?\b/g, ''))) {
    problems.push('a number is typed in the sentence. Use a slot');
  }
  for (const { slot, row, value } of slots) {
    const found = table.get(row);
    if (found !== undefined && found[value] === null) problems.push(`the value of {${slot}} is missing`);
  }
  if (used.some(({ metric }) => /^answers\.|share of answers/.test(metric)) && saysRank(sentence)) {
    problems.push('an AI engine has no rank');
  }
  if (/%|\bper ?cent\b/i.test(sentence) && used.some(({ change }) => change === 'too few')) {
    problems.push('a percentage on so small a base says nothing. Give the counts');
  }
  const real = used.filter(({ change }) => change === 'a change');
  if (kind === 'change' && real.length === 0 && confidence !== 'too_few_to_tell') {
    problems.push('no row that it rests on shows a change');
  }
  if (confidence === 'measured' && kind !== 'test' && !real.some(({ isPaired }) => isPaired)) {
    problems.push('measured needs a test, or a paired difference whose range leaves out zero');
  }
  if (confidence === 'likely') {
    const up = real.filter(({ difference }) => (difference ?? 0) > 0);
    const down = real.filter(({ difference }) => (difference ?? 0) < 0);
    const agreeing = Math.max(...[up, down].map((side) => new Set(side.map(pathOf)).size));
    if (agreeing < 2 || (up.length > 0 && down.length > 0))
      problems.push('likely needs the same direction in two sources');
  }
  if (confidence === 'fact' && kind !== 'mechanism') problems.push('only a mechanism check is a fact');
  return problems;
}
