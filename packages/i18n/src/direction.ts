/**
 * Right-to-left. Layout uses start and end, never left and right (17 section 5), so that a language such as
 * Hebrew works when it is added. These helpers are for the few places that need the physical side, and for
 * text of one direction inside a sentence of the other.
 */
import { type AnyLocale, localeEntry } from './locales.ts';

/** The languages that are written from right to left, by their ISO 639 code. */
const rightToLeft = new Set(['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'iw', 'ks', 'ps', 'sd', 'ug', 'ur', 'yi']);

export type Direction = 'ltr' | 'rtl';

/** The direction of any language tag, also of one the app has no catalog for, such as a draft's. */
export function directionOfTag(tag: string): Direction {
  const [language = '', ...rest] = tag.toLowerCase().split(/[-_]/);
  // A script in the tag says more than the language does: `az-Arab`, `ks-Deva`.
  const script = rest.find((part) => part.length === 4);
  if (script !== undefined) return ['arab', 'hebr', 'thaa', 'syrc'].includes(script) ? 'rtl' : 'ltr';
  return rightToLeft.has(language) ? 'rtl' : 'ltr';
}

export const directionOf = (locale: AnyLocale): Direction => localeEntry(locale).direction;

/** The physical side of a logical one, for what a platform cannot take as start or end. */
export function physicalSide(direction: Direction, side: 'start' | 'end'): 'left' | 'right' {
  return (side === 'start') === (direction === 'ltr') ? 'left' : 'right';
}

/** Puts text of unknown direction, such as a name or a lead's words, into a sentence without reordering it. */
export const isolate = (text: string): string => `⁨${text}⁩`;
