/** Shape and space: chapter 17 section 5. */

/**
 * The steps of the chapter are 4, 8, 12, 16, 24 and 32. Four more are named, each for one thing that a step of the
 * chapter does not do:
 *   2   between the lines of one cell or one title, which are read as one
 *   6   between a small mark and its word, in a chip, a tag or a button
 *   20  round the inside of a dialog, and between the parts of a phone's page
 *   48  over a page and over a sheet that comes from the bottom of a phone
 * `scripts/check-conventions.ts` refuses every other number as a space.
 */
export const space = {
  0: 0,
  2: 2,
  4: 4,
  6: 6,
  8: 8,
  12: 12,
  16: 16,
  20: 20,
  24: 24,
  32: 32,
  48: 48,
} as const;
export type Space = keyof typeof space;

export const radius = {
  /** Tags. */
  tag: 3,
  /** Controls and cards. */
  control: 6,
  /** A dialog. */
  dialog: 10,
  /** States and people. */
  round: 999,
} as const;

export const hairline = 1;

/** The three width classes of chapter 18a section 5. */
export type Width = 'wide' | 'medium' | 'phone';
export const widthFrom = { wide: 1200, medium: 720 } as const;
export const widthOf = (points: number): Width =>
  points >= widthFrom.wide ? 'wide' : points >= widthFrom.medium ? 'medium' : 'phone';

/** What a finger can hit. Every control of a phone is at least so high. */
export const touchTarget = 44;
