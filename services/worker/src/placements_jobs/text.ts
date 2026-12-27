/** How a text of ours is known again where a network has set it in its own way. Chapter 13 section 5.9. */
import { folded } from '../approved_sends_jobs/networks.ts';

/**
 * Without its addresses, which a network shortens or shows without their `https://`, and without marks and spaces,
 * which it sets itself. An address with no path is shown whole everywhere, and stays.
 */
export const plainText = (text: string): string =>
  folded(
    text.replaceAll(/https?:\/\//giu, '').replaceAll(/(?<![\p{L}\p{N}@.])(?:[\w-]+\.)+[a-z]{2,}\/\S+/giu, ''),
  );

const words = (text: string): string[] =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [];

/** Every run of so many words. */
export function runsOf(text: string, size: number): Set<string> {
  const all = words(text);
  const runs = new Set<string>();
  for (let first = 0; first + size <= all.length; first += 1) {
    runs.add(all.slice(first, first + size).join(' '));
  }
  return runs;
}

/**
 * Chapter 23 section 3: 1 minus L divided by N, where L is the length of the longest sequence of words that both
 * hold in the same order, and N the number of words of the text that was posted.
 */
export function distanceFrom(posted: string, suggestion: string): number {
  const own = words(posted);
  const theirs = words(suggestion);
  if (own.length === 0) return 1;
  let above = new Uint32Array(theirs.length + 1);
  for (const word of own) {
    const row = new Uint32Array(theirs.length + 1);
    for (let at = 1; at <= theirs.length; at += 1) {
      row[at] =
        theirs[at - 1] === word ? (above[at - 1] ?? 0) + 1 : Math.max(above[at] ?? 0, row[at - 1] ?? 0);
    }
    above = row;
  }
  return 1 - (above[theirs.length] ?? 0) / own.length;
}

export interface TaggedLink {
  readonly url: string;
  readonly tag: string;
}
/** The link itself, or its tag where the network wraps the address in one of its own. */
export const linkIsIn = ({ url, tag }: TaggedLink, places: readonly string[]): boolean => {
  const bare = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return places.some((place) => {
    const shown = place.replaceAll('&amp;', '&');
    return shown.includes(bare) || (tag.length >= 6 && shown.includes(tag));
  });
};
