import type { ViewStyle } from 'react-native';
import type { Theme } from '../theme/theme.ts';
import { touchTarget } from '../tokens/space.ts';

/**
 * The size of a control that is the words of a row: its title, or the name on a card. On a phone it is as high as a
 * finger needs and as wide as its place, and it reaches into the space around the words, so that the row does not
 * grow. Words of two lines take the room of two. `drawn` is its height with a pointer, or the height that the row
 * gives it.
 */
export function reach({ width }: Theme, drawn: number): ViewStyle {
  const around = (touchTarget - drawn) / 2;
  return width === 'phone'
    ? {
        alignSelf: 'stretch',
        justifyContent: 'center',
        minHeight: touchTarget,
        minWidth: touchTarget,
        paddingVertical: around,
        marginVertical: -around,
      }
    : { alignSelf: 'flex-start', justifyContent: 'center', maxWidth: '100%', minHeight: drawn };
}
