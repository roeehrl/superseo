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

function accentPlain(text: string): string {
  return text.replace(/[A-Za-z]/g, (letter) => accented[letter] ?? letter);
}

function closingBrace(text: string, from: number): number {
  let depth = 1;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === '{') depth += 1;
    else if (text[at] === '}') depth -= 1;
    if (depth === 0) return at;
  }
  throw new Error(`A brace is not closed: ${text}`);
}

/** Transforms literal segments inside an ICU MessageFormat string while keeping syntax and keys intact. */
function transformIcuBody(text: string): { text: string; literalLength: number } {
  let out = '';
  let literalLength = 0;
  let at = 0;
  while (at < text.length) {
    const openAt = text.indexOf('{', at);
    if (openAt === -1) {
      const tail = text.slice(at);
      literalLength += tail.length;
      out += accentPlain(tail);
      return { text: out, literalLength };
    }
    const head = text.slice(at, openAt);
    literalLength += head.length;
    out += accentPlain(head);
    const closeAt = closingBrace(text, openAt + 1);
    const inner = text.slice(openAt + 1, closeAt);
    const parts = inner.split(',');
    const kind = parts[1]?.trim();
    if (kind === 'plural' || kind === 'select') {
      const header = `${parts[0] ?? ''},${parts[1] ?? ''},`;
      const rest = parts.slice(2).join(',');
      let branches = '';
      let pos = 0;
      for (;;) {
        const branchOpen = rest.indexOf('{', pos);
        if (branchOpen === -1) {
          branches += rest.slice(pos);
          break;
        }
        const branchClose = closingBrace(rest, branchOpen + 1);
        const body = transformIcuBody(rest.slice(branchOpen + 1, branchClose));
        literalLength += body.literalLength;
        branches += `${rest.slice(pos, branchOpen + 1)}${body.text}}`;
        pos = branchClose + 1;
      }
      out += `{${header}${branches}}`;
    } else {
      out += `{${inner}}`;
    }
    at = closeAt + 1;
  }
  return { text: out, literalLength };
}

/**
 * Pseudo-transforms an ICU MessageFormat string: wraps the whole message in `⟦...⟧`, adds RTL filler
 * proportional to visible literal text, accents literal segments, and leaves `{var}`, `date`/`time`/`datetime`,
 * `plural`/`select` keywords, option keys, and `#` untouched.
 */
export function pseudoIcuText(text: string): string {
  const transformed = transformIcuBody(text);
  const fillerLength = Math.ceil(transformed.literalLength * 0.3);
  const longer =
    fillerLength === 0
      ? ''
      : `${filler.repeat(Math.ceil(fillerLength / filler.length)).slice(0, fillerLength)} `;
  return `${open}${longer}${transformed.text}${close}`;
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
