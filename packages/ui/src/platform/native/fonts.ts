/// <reference path="./assets.d.ts" />
/** On a phone each weight of a face is a file of its own, inside the app, and is chosen by its name alone. */
import { useFonts as useExpoFonts } from 'expo-font';
import type { TextStyle } from 'react-native';
import bricolage600 from '../../../fonts/native/bricolage-grotesque-600.ttf';
import mono400 from '../../../fonts/native/ibm-plex-mono-400.ttf';
import mono500 from '../../../fonts/native/ibm-plex-mono-500.ttf';
import sans400 from '../../../fonts/native/ibm-plex-sans-400.ttf';
import sans500 from '../../../fonts/native/ibm-plex-sans-500.ttf';
import sans600 from '../../../fonts/native/ibm-plex-sans-600.ttf';
import newsreader400 from '../../../fonts/native/newsreader-400-italic.ttf';
import type { Face, Weight } from '../../tokens/type.ts';

const files = {
  'Bricolage-600': bricolage600,
  'PlexSans-400': sans400,
  'PlexSans-500': sans500,
  'PlexSans-600': sans600,
  'PlexMono-400': mono400,
  'PlexMono-500': mono500,
  'Newsreader-400i': newsreader400,
};
type Name = keyof typeof files;

/** A weight or a slant beside the name would make the system draw a second, false one over it. */
export function face(name: Face, weight: Weight = 400): TextStyle {
  const family: Name =
    name === 'title'
      ? 'Bricolage-600'
      : name === 'voice'
        ? 'Newsreader-400i'
        : name === 'mono'
          ? weight === 400
            ? 'PlexMono-400'
            : 'PlexMono-500'
          : `PlexSans-${weight}`;
  return { fontFamily: family, fontWeight: 'normal', fontStyle: 'normal' };
}

/** Whether text can be drawn. A face that cannot be read must not keep the app shut: the system's stands in. */
export function useFonts(): boolean {
  const [loaded, error] = useExpoFonts(files);
  return loaded || error !== null;
}
