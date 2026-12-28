/**
 * LinkedIn reads the text of a post as "little", a small language in which brackets, stars and more are
 * signs. A text that is not escaped is cut off at the first of them.
 */
const signs = /[|{}@[\]()<>#\\*_~]/g;
const escaped = (text: string): string => text.replace(signs, String.raw`\$&`);

/** A hashtag stands at the beginning of a word and holds a letter, so that `#1` and `C#` stay as they are. */
const hashtag = /(?<![\p{L}\p{N}_&/])#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu;

export function toLittle(text: string): string {
  let made = '';
  let at = 0;
  for (const found of text.matchAll(hashtag)) {
    made += `${escaped(text.slice(at, found.index))}{hashtag|\\#|${escaped(found[1] ?? '')}}`;
    at = found.index + found[0].length;
  }
  return made + escaped(text.slice(at));
}
