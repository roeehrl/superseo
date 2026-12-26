/** What a text says of the product, which decides whose pace it counts against. Chapter 23 section 8. */
import { type CheckInput, isOwnLink, linksIn, ownNames, partsOf } from '../input.ts';
import { findPhrase } from '../text/fold.ts';

/** A word that is written like the name and not merely like the everyday word: "Pad", not "a pad". */
export const isNamed = (text: string, name: string): boolean =>
  findPhrase(text, name).some(
    ({ words }) => !(words === words.toLowerCase() && /^\p{Lu}\p{Ll}+$/u.test(name)),
  );

/** A text is promotional when it names the product or carries its link. It then speaks for the product. */
export const isPromotional = (input: CheckInput): boolean =>
  partsOf(input).some(({ text }) => ownNames(input).some((name) => isNamed(text, name))) ||
  input.draft.link !== null ||
  linksIn(input).some(({ url }) => isOwnLink(input, url));
