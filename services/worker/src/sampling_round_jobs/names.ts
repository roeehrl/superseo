/**
 * The first pass over an answer: whether it names the product, by plain comparison and no model. Chapter 10 section
 * 5.2. A match is unclear where the profile says that the name is a common word, where it stands inside another word,
 * as Pad in iPad, and where every place of it belongs to the longer name of another product.
 */

export const plain = (text: string): string =>
  text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A name as whole words. In the plain form of both. */
const wordOf = (name: string): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, 'gu');

const shortest = 2;
const usable = (names: readonly string[]): string[] =>
  [...new Set(names.map(plain))]
    .filter((name) => name.length >= shortest)
    .sort((a, b) => b.length - a.length);

/** Where one of these names stands first as whole words, or -1. */
export function placeOfName(text: string, names: readonly string[]): number {
  const whole = plain(text);
  const places = usable(names)
    .map((name) => whole.search(wordOf(name)))
    .filter((at) => at !== -1);
  return places.length === 0 ? -1 : Math.min(...places);
}

export interface Names {
  /** The product's name, its other spellings, and those of its row among the named products. */
  readonly own: readonly string[];
  /** The names of the other products that are known. */
  readonly others: readonly string[];
  /** The profile says that the name is an ordinary word too. */
  readonly is_ambiguous: boolean;
}

export function matchOwn(text: string, { own, others, is_ambiguous }: Names): 'yes' | 'no' | 'unclear' {
  const mine = usable(own);
  let left = plain(text);
  if (!mine.some((name) => left.includes(name))) return 'no';
  if (is_ambiguous) return 'unclear';
  for (const other of usable(others)) {
    if (mine.some((name) => other !== name && wordOf(name).test(other)))
      left = left.replace(wordOf(other), ' ');
  }
  return mine.some((name) => wordOf(name).test(left)) ? 'yes' : 'unclear';
}

/** Whether words stand in a text, whatever the spaces, the marks and the letters' case. */
export function standsIn(words: string, text: string): boolean {
  const bare = (of: string) =>
    of
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  return bare(words) !== '' && ` ${bare(text)} `.includes(` ${bare(words)} `);
}
