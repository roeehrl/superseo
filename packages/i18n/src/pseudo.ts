/**
 * The made-up locale of the tests. It is written from right to left, it is longer than English, and each text
 * of the catalog stands between two marks. So a test, or an eye on a screenshot, finds a text that no catalog
 * gave, a box that is too small, and a layout that knows only left and right (17 section 5, D55).
 */
import type { Message } from './message.ts';

const open = '⟦';
const close = '⟧';
/** Letters of a right-to-left script, so that the text is really laid out as one. */
const filler = 'אבגדהוזחטיכלמנסעפצקרשת';
const accented: Readonly<Record<string, string>> = {
  a: 'á',
  c: 'ç',
  d: 'đ',
  e: 'é',
  g: 'ğ',
  h: 'ĥ',
  i: 'í',
  j: 'ĵ',
  k: 'ķ',
  l: 'ł',
  n: 'ñ',
  o: 'ó',
  r: 'ř',
  s: 'š',
  t: 'ţ',
  u: 'ú',
  w: 'ŵ',
  y: 'ý',
  z: 'ž',
  A: 'Á',
  C: 'Ç',
  D: 'Đ',
  E: 'É',
  G: 'Ğ',
  H: 'Ĥ',
  I: 'Í',
  J: 'Ĵ',
  K: 'Ķ',
  L: 'Ł',
  N: 'Ñ',
  O: 'Ó',
  R: 'Ř',
  S: 'Š',
  T: 'Ţ',
  U: 'Ú',
  W: 'Ŵ',
  Y: 'Ý',
  Z: 'Ž',
};

/** One text of the catalog, with its places kept. */
export function pseudoText(text: string): string {
  const longer = filler
    .repeat(Math.ceil((text.length * 0.3) / filler.length))
    .slice(0, Math.ceil(text.length * 0.3));
  const said = text
    .split(/(\{\w+\}|<\w+>)/)
    .map((part) =>
      /^[{<]/.test(part) ? part : part.replace(/[A-Za-z]/g, (letter) => accented[letter] ?? letter),
    )
    .join('');
  return `${open}${longer} ${said}${close}`;
}

export function pseudoMessage(message: Message): Message {
  if (typeof message === 'string') return pseudoText(message);
  return Object.fromEntries(
    Object.entries(message).map(([form, text]) => [form, pseudoText(text)]),
  ) as Message;
}

/** Marks what a formatter wrote with words in it, such as a date. A plain number stays as it is. */
export const pseudoFormatted = (text: string): string =>
  /\p{L}/u.test(text) ? `${open}${text}${close}` : text;

/**
 * What is left of a drawn text when everything that a catalog or a formatter gave is taken out, and everything
 * from outside that was put into `isolate`. Empty, unless a component wrote words of its own. `data` is what
 * the test itself gave, such as the name of a product.
 */
export function untranslated(text: string, data: readonly string[] = []): string {
  let depth = 0;
  let rest = '';
  for (const letter of text) {
    if (letter === open || letter === '\u2068') depth += 1;
    else if (letter === close || letter === '\u2069') depth = Math.max(0, depth - 1);
    else if (depth === 0) rest += letter;
  }
  for (const known of [...data].sort((one, other) => other.length - one.length))
    rest = rest.replaceAll(known, ' ');
  return (rest.match(/[\p{L}\p{N}][\p{L}\p{N}\p{P}]*/gu) ?? [])
    .filter((word) => /\p{L}/u.test(word))
    .join(' ');
}
