/** One object with everything a piece draws with. There is one for each scheme and width class, made once. */
import { type Colors, day, night } from '../tokens/colors.ts';
import { motion } from '../tokens/motion.ts';
import { radius, space, touchTarget, type Width } from '../tokens/space.ts';
import { steps } from '../tokens/type.ts';

export type Scheme = 'day' | 'night';

export interface Theme {
  readonly scheme: Scheme;
  /** The width class of the window. A piece draws its phone form under `phone`. */
  readonly width: Width;
  readonly colors: Colors;
  readonly steps: typeof steps;
  readonly space: typeof space;
  readonly radius: typeof radius;
  readonly motion: typeof motion;
  /** The heights of controls: on a phone all are as high as a finger needs. */
  readonly control: { readonly small: number; readonly medium: number; readonly large: number };
  /** Under what floats: a menu, a dialog, a mark's note. */
  readonly shadow: { readonly note: string; readonly float: string; readonly dialog: string };
}

function make(scheme: Scheme, width: Width): Theme {
  const colors = scheme === 'day' ? day : night;
  const phone = width === 'phone';
  return {
    scheme,
    width,
    colors,
    steps,
    space,
    radius,
    motion,
    control: phone
      ? { small: touchTarget, medium: touchTarget, large: 48 }
      : { small: 26, medium: 32, large: 40 },
    shadow: {
      note: `0px 6px 18px ${colors.shade}`,
      float: `0px 12px 32px ${colors.shade}`,
      dialog: `0px 24px 64px ${colors.shade}`,
    },
  };
}

const made = new Map<string, Theme>();

/** The same object for the same two words, so that what is computed from a theme is computed once. */
export function themeOf(scheme: Scheme, width: Width): Theme {
  const key = `${scheme} ${width}`;
  const theme = made.get(key) ?? make(scheme, width);
  made.set(key, theme);
  return theme;
}
