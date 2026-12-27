/** The four faces and their steps: chapter 17 section 4, with the sizes of the mockups' kit. */

/** Bricolage Grotesque, IBM Plex Sans, IBM Plex Mono and Newsreader italic, by what each is for. */
export type Face = 'title' | 'text' | 'mono' | 'voice';
export type Weight = 400 | 500 | 600;

export interface Step {
  readonly fontSize: number;
  readonly lineHeight: number;
  /** In points, as React Native takes it. */
  readonly letterSpacing?: number;
}

const step = (fontSize: number, lineHeight: number, spacing = 0): Step =>
  spacing === 0
    ? { fontSize, lineHeight }
    : { fontSize, lineHeight, letterSpacing: Math.round(fontSize * spacing * 100) / 100 };

export const steps = {
  /** A hero figure. One on a screen at most. */
  hero: step(88, 84, -0.015),
  /** A page title. */
  title: step(30, 36, -0.02),
  /** A page title on a phone. */
  titlePhone: step(24, 30, -0.02),
  heading: step(20, 26, -0.01),
  /** The figure of a key number. */
  figure: step(32, 36, -0.02),
  large: step(16, 24),
  prose: step(15, 25),
  body: step(14, 20),
  control: step(13, 18),
  small: step(12, 17),
  tiny: step(11, 16),
  /** Capitals over a block, and the heads of a table. */
  label: step(11, 16, 0.08),
  /** What the outside world wrote. */
  voice: step(16, 24),
  voiceSmall: step(14.5, 21),
  voiceLarge: step(19, 28),
} as const satisfies Record<string, Step>;

export type StepName = keyof typeof steps;

/** The value in a field. Under 16 points a phone's browser comes nearer whenever a field is touched. */
export const valueSizes = {
  phone: steps.large.fontSize,
  text: steps.control.fontSize,
  mono: steps.small.fontSize,
} as const;

/**
 * The letters inside a small mark: a person's initials, an agent's two letters, a product's one. They are part of
 * the mark, whose name stands beside it or is its label, so they go by its size and not by the steps of text.
 */
export const letterSizes = { 18: 9, 24: 11, 36: 13, 40: 20 } as const;
