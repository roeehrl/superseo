/**
 * Whether somebody asks for no more mail, in words that need no reading. Chapter 14 sections 7 and 8.1, chapter 22
 * section 12: the rule is for plain opt-out wording alone.
 *
 * The word "unsubscribe" is a request where it stands alone or is asked of us. In other text it may be about the
 * product, as in "does it let our readers unsubscribe?": that person is stopped as anybody who wrote is, and the
 * Sorter says what they want.
 */
import { optsOut } from './rules.ts';

const word = `(?:unsubscribe|opt(?:ing)?[ -]?out)`;
const please = `(?:please|pls|plz|kindly)`;
/** What may stand beside the word where it is the whole line. */
const thanks = `(?:please|pls|plz|thanks?|thank you|now|immediately|asap)`;

const asked = [
  // Alone on its line, with a name after it or without.
  new RegExp(
    String.raw`^\W*(?:(?:hi|hello|hey|dear)\b[^,!]{0,30}[,!]\s*)?(?:(?:${please}|just)\s+)*${word}(?:[\s,!]+${thanks})*\s*(?:[-–—,]\s*.{0,30})?\W*$`,
    'i',
  ),
  new RegExp(String.raw`\b${please},? (?:just |do )?${word}\b`, 'i'),
  new RegExp(
    String.raw`\b${word} (?:me|us|my|this (?:e-?mail|address)|from (?:this|the|your|all|any|these|those|future)|please)\b`,
    'i',
  ),
  new RegExp(
    String.raw`\b(?:i|we)(?:['’]d| would| do)?(?: like| want| wish| need| prefer| ask| asked| tried|['’]m trying| am trying)(?: \w+)? to ${word}\b`,
    'i',
  ),
  new RegExp(String.raw`\b(?:how|where) (?:do|can|could|may) (?:i|we) ${word}(?:[\s?!.]*$|\s+from\b)`, 'i'),
];
/** Somebody else would do it, or nobody should, in the clause before the word. */
const ofOthers =
  /\b(?:(?:lets?|allows?|enables?|helps?)(?! (?:me|us)\b)|(?:users?|readers?|subscribers?|customers?|clients?|recipients?|visitors?|people|they|someone|anyone|everyone))\b[^,;]*$/i;
const denied = /(?:\b(?:not|never|without|no need)|n['’]t)\b[^,;]*$/i;

function isAsked(sentence: string): boolean {
  const before = sentence.slice(0, new RegExp(word, 'i').exec(sentence)?.index ?? 0);
  if (ofOthers.test(before) || denied.test(before)) return false;
  return asked.some((one) => one.test(sentence));
}

/** The words that ask for it, or null. `said` is the message without what it quotes of ours. */
export function plainOptOut(said: string): string | null {
  const asks = said
    .split(/(?<=[.!?])\s+|\n/)
    // What only speaks of the word is taken out, and any other wording in the same sentence still counts.
    .map((sentence) => (isAsked(sentence) ? sentence : sentence.replace(new RegExp(word, 'gi'), ' ')))
    .join('\n');
  return optsOut(asks);
}
