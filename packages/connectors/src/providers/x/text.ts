/**
 * How X counts the text of a post: https://docs.x.com/fundamentals/counting-characters and version 3 of the
 * configuration of twitter-text. An address counts 23 however long it is, an emoji two, and so does every
 * letter outside the ranges below.
 */

export const longestText = 280;
/** For an account with X Premium. https://help.x.com/en/using-x/x-premium */
export const longestPremiumText = 25_000;

const addressLength = 23;
const single = [
  [0, 4351],
  [8192, 8205],
  [8208, 8223],
  [8242, 8247],
] as const;

/** An address with or without its scheme, and without the sign that ends the sentence. */
export const address = /https?:\/\/[^\s]*[^\s.,;:!?'")\]}]|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/gi;
/** Under these a bare name is an address. Under others it can be a word such as `node.js`. */
const surely =
  /^(?:https?:\/\/|(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|app|ai|co|edu|gov|info)(?![a-z0-9-]))/i;
// The compiler's target does not know the flag `v` yet, and Node does.
const flags = 'gv';
const emoji = new RegExp('\\p{RGI_Emoji}', flags);

const weigh = (text: string): number => {
  let plain = 0;
  const rest = text.replace(emoji, () => {
    plain += 2;
    return '';
  });
  for (const sign of rest) {
    const code = sign.codePointAt(0) ?? 0;
    plain += single.some(([from, to]) => code >= from && code <= to) ? 1 : 2;
  }
  return plain;
};

/** The length of a text as X counts it. */
export function lengthOf(given: string): number {
  let length = 0;
  const rest = given.normalize('NFC').replace(address, (found) => {
    // A doubtful one never counts for more than its letters: X refuses what is too long, and we do not guess.
    length += surely.test(found) ? addressLength : Math.min(addressLength, weigh(found));
    return '';
  });
  return length + weigh(rest);
}
