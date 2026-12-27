import type { ViewProps } from 'react-native';
import type { Moving } from '../web/keys.ts';

/** A phone has no such keys. What reads the screen aloud moves by itself. */
export const movingKeys = (_moving: Moving): Pick<ViewProps, 'onKeyDown'> => ({});
export const rowMark = {} as { readonly dataSet?: { readonly row: string } };
