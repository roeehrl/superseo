/** The colours and faces of a drawing: names of the theme's own, turned into what is drawn at the last moment. */
import type { TextStyle } from 'react-native';
import { face as faceOf, type Theme, useTheme } from '../theme/index.ts';
import { type Colors, productColor } from '../tokens/index.ts';
import type { Face } from './text.ts';

/** A role of chapter 17 section 3, or the colour of a product by its place in the organization. */
export type Paint = keyof Colors | `product-${number}`;

export interface Painter {
  paint(name: Paint): string;
  font(face: Face, strong: boolean): Pick<TextStyle, 'fontFamily' | 'fontWeight' | 'fontStyle'>;
}

function painterOf({ colors }: Theme): Painter {
  return {
    paint: (name) =>
      name in colors ? colors[name as keyof Colors] : productColor(Number(name.slice('product-'.length))),
    font(face, strong) {
      const { fontFamily, fontWeight, fontStyle } = faceOf(face, strong ? 600 : 400);
      return { fontFamily, fontWeight, fontStyle };
    },
  };
}

const made = new WeakMap<Theme, Painter>();

export function painterFor(theme: Theme): Painter {
  const painter = made.get(theme) ?? painterOf(theme);
  made.set(theme, painter);
  return painter;
}

export const usePainter = (): Painter => painterFor(useTheme());
