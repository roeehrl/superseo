/**
 * How a number is shown (15 section 11.1): counts before rates. The rules answer which form a value takes. The
 * words are the caller's, from the catalogs.
 */

/** A count under this in either window is shown with its difference in units. */
const enoughForPercent = 30;
/** A rate with less than this in its base is shown as "9 of 38". */
const enoughForRate = 100;

export type ChangeForm =
  /** "23, 9 more". */
  | { form: 'count'; now: number; difference: number }
  /** "+8%", of the window before. */
  | { form: 'percent'; now: number; share: number };

export function changeForm(now: number, before: number): ChangeForm {
  return now < enoughForPercent || before < enoughForPercent
    ? { form: 'count', now, difference: now - before }
    : { form: 'percent', now, share: (now - before) / before };
}

/**
 * Whether two counts may be called a change: only when they differ by more than twice the square root of their
 * sum. From 3 to 6 is not a change. From 1,640 to 1,840 is.
 */
export const isChange = (now: number, before: number): boolean =>
  Math.abs(now - before) > 2 * Math.sqrt(now + before);

export type RateForm =
  /** "9 of 38". */
  | { form: 'count'; part: number; base: number }
  /** A percentage, with its range. */
  | { form: 'share'; share: number; low: number; high: number };

/** The range of a rate with a large base is a Wilson score interval at 90%, as the samples have (15 section 8.1). */
export function rateForm(part: number, base: number): RateForm {
  if (base < enoughForRate) return { form: 'count', part, base };
  const z = 1.6448536269514722;
  const share = part / base;
  const under = 1 + (z * z) / base;
  const middle = (share + (z * z) / (2 * base)) / under;
  const half = (z * Math.sqrt((share * (1 - share)) / base + (z * z) / (4 * base * base))) / under;
  return { form: 'share', share, low: Math.max(0, middle - half), high: Math.min(1, middle + half) };
}
