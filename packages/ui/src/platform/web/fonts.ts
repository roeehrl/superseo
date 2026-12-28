/** On the web the faces come from `fonts/web/fonts.css`, which the page links. */
import type { TextStyle } from 'react-native';
import type { Face, Weight } from '../../tokens/type.ts';

const families: Record<Face, string> = {
  title: '"Bricolage Grotesque", "Avenir Next", "Segoe UI", system-ui, sans-serif',
  text: '"IBM Plex Sans", "Helvetica Neue", "Segoe UI", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  voice: 'Newsreader, "Iowan Old Style", "Palatino Linotype", Georgia, serif',
};

/** The style that picks a face. Titles have the one weight 600, and the voice the one weight 400. */
export function face(name: Face, weight: Weight = 400): TextStyle {
  if (name === 'title') return { fontFamily: families.title, fontWeight: 600 };
  if (name === 'voice') return { fontFamily: families.voice, fontWeight: 400, fontStyle: 'italic' };
  return { fontFamily: families[name], fontWeight: name === 'mono' && weight === 600 ? 500 : weight };
}

/** Whether text can be drawn. The browser draws it at once and changes the face when that has come. */
export const useFonts = (): boolean => true;
