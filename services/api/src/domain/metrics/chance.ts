/** What chance alone would do to a number. Chapter 15 sections 8.1 and 11.1. */
import { answerSampling } from '@superseo/api-contract/manifest/metrics';

/** Of a two-sided range at 90%, the level of every range on a screen. */
const z = 1.645;

export interface Range {
  readonly low: number;
  readonly high: number;
}

/** The Wilson score interval, which behaves at 0 of 8 and at 8 of 8. */
export function wilson(count: number, base: number): Range {
  const share = count / base;
  const spread = z * Math.sqrt((share * (1 - share)) / base + (z * z) / (4 * base * base));
  const middle = share + (z * z) / (2 * base);
  const scale = 1 + (z * z) / base;
  return { low: Math.max(0, (middle - spread) / scale), high: Math.min(1, (middle + spread) / scale) };
}

/**
 * The Newcombe (Wilson-score) range of the difference between two independent rates, which avoids variance
 * collapse at 0/n or n/n and stays inside [-1, 1].
 */
export function rateDifference(count: number, base: number, before: number, beforeBase: number): Range {
  const now = count / base;
  const then = before / beforeBase;
  const nowRange = wilson(count, base);
  const thenRange = wilson(before, beforeBase);
  const lowSpread = Math.sqrt((now - nowRange.low) ** 2 + (thenRange.high - then) ** 2);
  const highSpread = Math.sqrt((nowRange.high - now) ** 2 + (then - thenRange.low) ** 2);
  return {
    low: Math.max(-1, now - then - lowSpread),
    high: Math.min(1, now - then + highSpread),
  };
}

/** One day of an average: what it was, and how much it weighs. */
export interface Weighed {
  readonly day: string;
  readonly value: number;
  readonly weight: number;
}

/** How far an average that is weighted would move if other days of the same kind had been counted. */
function varianceOf(all: readonly Weighed[]): number {
  const total = all.reduce((sum, { weight }) => sum + weight, 0);
  const mean = all.reduce((sum, { value, weight }) => sum + value * weight, 0) / total;
  const byDay = new Map<string, number>();
  for (const { day, value, weight } of all) {
    byDay.set(day, (byDay.get(day) ?? 0) + weight * (value - mean));
  }
  const days = byDay.size;
  const squares = [...byDay.values()].reduce((sum, one) => sum + one * one, 0);
  return ((days / (days - 1)) * squares) / (total * total);
}

/** The range of the difference between two weighted averages. The days are what chance draws. */
export function averageDifference(now: readonly Weighed[], before: readonly Weighed[]): Range {
  const mean = (all: readonly Weighed[]) =>
    all.reduce((sum, { value, weight }) => sum + value * weight, 0) /
    all.reduce((sum, { weight }) => sum + weight, 0);
  const spread = z * Math.sqrt(varianceOf(now) + varianceOf(before));
  const exact = mean(now) - mean(before);
  // The same days weighed in another order differ in the last bits, and that is no change.
  const difference = Math.abs(exact) < 1e-9 ? 0 : exact;
  return { low: difference - spread, high: difference + spread };
}

/** The seed of every draw. It never changes, so the same data always gives the same range. */
export const drawSeed = 20_270_112;

function createDraw(): () => number {
  let state = drawSeed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Draws as many units as there are, with replacement, and takes the 5th and the 95th percentile of `figure`. */
export function drawAgain<Unit>(
  units: readonly Unit[],
  figure: (drawn: readonly Unit[]) => number | null,
): Range | null {
  const draw = createDraw();
  const figures: number[] = [];
  for (let n = 0; n < answerSampling.range_draws; n++) {
    const drawn = units.map(() => units[Math.floor(draw() * units.length)] as Unit);
    const one = figure(drawn);
    if (one !== null) figures.push(one);
  }
  if (figures.length === 0) return null;
  figures.sort((a, b) => a - b);
  const [low, high] = answerSampling.range_percentiles;
  const at = (percentile: number) =>
    figures[Math.min(figures.length - 1, Math.floor((percentile / 100) * figures.length))] as number;
  return { low: at(low), high: at(high) };
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half] as number;
  return sorted.length % 2 === 1 ? upper : ((sorted[half - 1] as number) + upper) / 2;
}

/** The range of the difference between two medians, by drawing both again. */
export function medianDifference(now: readonly number[], before: readonly number[]): Range | null {
  const draw = createDraw();
  const again = (values: readonly number[]) =>
    median(values.map(() => values[Math.floor(draw() * values.length)] as number)) ?? 0;
  if (now.length === 0 || before.length === 0) return null;
  const differences = Array.from({ length: 1_000 }, () => again(now) - again(before)).sort((a, b) => a - b);
  return { low: differences[50] as number, high: differences[949] as number };
}
