/**
 * How two spellings of one text become one, and how a phrase is found in it. Chapter 23 section 5: one
 * case, one Unicode form, look-alike letters mapped to one, hidden characters and extra spacing removed,
 * and words matched at their boundaries with their plain inflections.
 */

/** Letters of Cyrillic, Greek and other scripts that look like a Latin one. */
const lookalikes = new Map(
  Object.entries({
    а: 'a',
    в: 'b',
    с: 'c',
    ԁ: 'd',
    е: 'e',
    һ: 'h',
    і: 'i',
    ј: 'j',
    к: 'k',
    ӏ: 'l',
    м: 'm',
    н: 'h',
    о: 'o',
    р: 'p',
    ԛ: 'q',
    г: 'r',
    ѕ: 's',
    т: 't',
    ѵ: 'v',
    ԝ: 'w',
    х: 'x',
    у: 'y',
    α: 'a',
    β: 'b',
    ε: 'e',
    η: 'n',
    ι: 'i',
    κ: 'k',
    μ: 'u',
    ν: 'v',
    ο: 'o',
    ρ: 'p',
    τ: 't',
    υ: 'u',
    χ: 'x',
    ω: 'w',
    ı: 'i',
    ł: 'l',
    ø: 'o',
    ß: 'ss',
    đ: 'd',
    ɑ: 'a',
    ɡ: 'g',
    ɪ: 'i',
    ʟ: 'l',
    ʀ: 'r',
  }),
);

/** A digit or a sign that stands in for a letter, only where the word also has letters: "mi1itary". */
const inWords = new Map(
  Object.entries({ '0': 'o', '1': 'i', '|': 'i', '3': 'e', '4': 'a', '5': 's', '@': 'a', $: 's' }),
);

/** Zero-width characters, direction marks and overrides, soft hyphens, tags and control characters. */
const hiddenRanges: readonly (readonly [number, number])[] = [
  [0x0000, 0x0008],
  [0x000b, 0x000c],
  [0x000e, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x206f],
  [0x3164, 0x3164],
  // Variation selectors: a run of them after one letter can carry a whole message.
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff9, 0xfffb],
  [0xe0000, 0xe007f],
  [0xe0100, 0xe01ef],
];
const escaped = (code: number): string => `\\u{${code.toString(16)}}`;
export const hiddenCharacters = new RegExp(
  `[${hiddenRanges.map(([from, to]) => `${escaped(from)}-${escaped(to)}`).join('')}]`,
  'gu',
);

interface Folded {
  readonly text: string;
  /** For each character of `text`: where it stood in the text that was given. */
  readonly at: readonly number[];
}

function foldWithPlaces(given: string): Folded {
  let text = '';
  const at: number[] = [];
  let place = 0;
  for (const character of given) {
    if (character.search(hiddenCharacters) === -1) {
      const plain = character.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().normalize('NFKC');
      for (const one of plain) {
        const mapped = lookalikes.get(one) ?? one;
        text += mapped;
        for (let n = 0; n < mapped.length; n += 1) at.push(place);
      }
    }
    place += character.length;
  }
  return { text, at };
}

/** One case, one form, no look-alikes, no hidden characters, single spaces. */
export const fold = (text: string): string => foldWithPlaces(text).text.replace(/\s+/g, ' ').trim();

export interface Word {
  /** Folded. */
  readonly word: string;
  /** The places in `word` that a reader may take for an i as well as for an l. */
  readonly either: readonly number[];
  /** Where it stands in the text that was given. */
  readonly start: number;
  readonly end: number;
}

/** Capitals of three scripts, and small letters, that look like an l or an i. */
const upright = new Set(['I', '\u0406', '\u0399', '\u04c0', '\u04cf', '\u0131', '\u026a']);

/**
 * The places of a word where an i and an l look the same: a "1" or a "|" among letters, a capital I in a word
 * that is not written in capitals, and a small l in one that is. A plain i and a plain l do not look the same,
 * so "mail" is never "mall".
 */
function eitherIn(letters: readonly string[]): number[] {
  const plain = letters.filter((one) => /\p{L}/u.test(one) && !upright.has(one) && one !== 'l');
  const isCapitals = plain.length > 0 && plain.every((one) => one !== one.toLowerCase());
  return letters.flatMap((one, place) => {
    const isEither =
      one === '1' ||
      one === '|' ||
      (upright.has(one) && !isCapitals && letters.length > 1) ||
      (one === 'l' && isCapitals);
    return isEither ? [place] : [];
  });
}

/** What stands between two parts of one word: a bar only where the bar is read as a letter. */
const wordPattern = {
  apart: /[\p{L}\p{N}]+(?:[@$][\p{L}\p{N}]+)*(?:['’][\p{L}]+)*/gu,
  joined: /[\p{L}\p{N}]+(?:[@$|][\p{L}\p{N}]+)*(?:['’][\p{L}]+)*/gu,
};

/** The words of a text in their order, folded, with their places. */
export function wordsOf(given: string, bars: keyof typeof wordPattern = 'apart'): Word[] {
  const { text, at } = foldWithPlaces(given);
  const words: Word[] = [];
  // The look-alike signs belong to a word only between letters, so that a price keeps its dollar.
  for (const found of text.matchAll(wordPattern[bars])) {
    const first = at[found.index];
    const last = at[found.index + found[0].length - 1];
    if (first === undefined || last === undefined) continue;
    let word = found[0].replace(/['’]/g, "'");
    let either: number[] = [];
    if (/\p{L}/u.test(word)) {
      word = Array.from(word, (one) => inWords.get(one) ?? one).join('');
      if (/[il]/.test(word)) {
        const letters = Array.from({ length: found[0].length }, (_, place) =>
          String.fromCodePoint(given.codePointAt(at[found.index + place] ?? 0) ?? 32).normalize('NFKC'),
        );
        either = eitherIn(letters);
      }
    }
    words.push({
      word,
      either,
      start: first,
      end: last + String.fromCodePoint(given.codePointAt(last) ?? 32).length,
    });
  }
  return words;
}

export const plainWords = (text: string): string[] => wordsOf(text).map(({ word }) => word);

/** Scripts that write no space between words. */
const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

const endings = ["'s", "s'", 's', 'es', 'ed', 'd', 'ing', 'er', 'est', 'ly'];

/** Whether `word` is `base` with a plain ending: pencil, pencils, pencil's. */
export function isFormOf(word: string, base: string): boolean {
  if (word === base) return true;
  if (base.length < 3 || /^\p{N}+$/u.test(base)) return false;
  if (word.startsWith(base) && endings.includes(word.slice(base.length))) return true;
  // rate, rated, rating. try, tries, tried.
  if (base.endsWith('e') && word.startsWith(base.slice(0, -1)))
    return ['ed', 'ing', 'er', 'est'].includes(word.slice(base.length - 1));
  if (base.endsWith('y') && word.startsWith(base.slice(0, -1)))
    return ['ies', 'ied', 'ier', 'iest'].includes(word.slice(base.length - 1));
  // ship, shipped, shipping, shipper. big, biggest.
  const last = base.at(-1) ?? '';
  return (
    /[aeiou][bdfgklmnprtvz]$/.test(base) &&
    word.startsWith(`${base}${last}`) &&
    ['ed', 'ing', 'er', 'est'].includes(word.slice(base.length + 1))
  );
}

/** The word with each place that may be an i or an l read as `other` has it, and past its end as given. */
const readLike = (word: string, either: readonly number[], other: string, rest: 'i' | 'l'): string =>
  either.length === 0
    ? word
    : Array.from({ length: word.length }, (_, place) => {
        if (!either.includes(place)) return word[place];
        const there = other[place];
        return there === 'i' || there === 'l' ? there : rest;
      }).join('');

export interface Found {
  /** The words as they stand in the text. */
  readonly words: string;
  readonly start: number;
  readonly end: number;
}

/**
 * Every place where the phrase stands in the text, whatever its case, spacing, hyphens or look-alike
 * letters: "military-grade" is found in "Military Grade", "militarygrade" and "m i l i t a r y grade".
 */
export function findPhrase(text: string, phrase: string): Found[] {
  if (unspaced.test(phrase)) return findLetters(text, phrase);
  const found = findWords(text, wordsOf(text), phrase);
  if (!text.includes('|')) return found;
  // "mi|itary" is one word with a bar for a letter, and "Pad|Reader" is two.
  const more = findWords(text, wordsOf(text, 'joined'), phrase).filter(
    ({ start, end }) => !found.some((one) => one.start < end && start < one.end),
  );
  return [...found, ...more].sort((a, b) => a.start - b.start);
}

function findWords(text: string, words: readonly Word[], phrase: string): Found[] {
  const asked = joinWords(wordsOf(phrase));
  if (asked.word === '') return [];
  const found: Found[] = [];
  for (let first = 0; first < words.length; first += 1) {
    let joined: Pick<Word, 'word' | 'either'> = { word: '', either: [] };
    for (let last = first; last < words.length; last += 1) {
      const from = words[first];
      const to = words[last];
      if (from === undefined || to === undefined) break;
      joined = joinWords([joined, to]);
      if (isSameOrForm(joined, asked)) {
        found.push({ words: text.slice(from.start, to.end), start: from.start, end: to.end });
        first = last;
        break;
      }
      if (joined.word.length > asked.word.length + 4) break;
    }
  }
  return found;
}

const joinWords = (words: readonly Pick<Word, 'word' | 'either'>[]): Pick<Word, 'word' | 'either'> => {
  let word = '';
  const either: number[] = [];
  for (const one of words) {
    for (const place of one.either) either.push(word.length + place);
    word += one.word;
  }
  return { word, either };
};

function isSameOrForm(given: Pick<Word, 'word' | 'either'>, asked: Pick<Word, 'word' | 'either'>): boolean {
  if (given.either.length === 0 && asked.either.length === 0) return isFormOf(given.word, asked.word);
  const base = readLike(asked.word, asked.either, given.word, 'i');
  return (['i', 'l'] as const).some((rest) => isFormOf(readLike(given.word, given.either, base, rest), base));
}

/** The text with its case, look-alikes and hidden characters folded, for a pattern that `lettersLike` made. */
export function findFolded(given: string, pattern: RegExp): Found[] {
  const { text, at } = foldWithPlaces(given);
  // Every i or l that may be the other is one sign, which the pattern takes for both.
  const signs = text.split('');
  let from = 0;
  for (const { start, either } of wordsOf(given)) {
    while (from < at.length && (at[from] ?? 0) < start) from += 1;
    for (const place of either) signs[from + place] = eitherSign;
  }
  return [...signs.join('').matchAll(pattern)].map((match) => {
    const start = at[match.index] ?? 0;
    const last = at[match.index + match[0].length - 1] ?? start;
    const end = last + String.fromCodePoint(given.codePointAt(last) ?? 32).length;
    return { words: given.slice(start, end), start, end };
  });
}

/** A sign of the private range, which no text that was folded holds for anything else. */
const eitherSign = '\ue000';
/** What stands for one word of a pattern in a folded text. */
export const anyWord = `[\\p{L}\\p{N}${eitherSign}@$'’-]+`;

/** Literal words as a pattern over a folded text: each letter, or the sign that looks like it. */
export const lettersLike = (words: string): string =>
  Array.from(fold(words), (one) => {
    const signs = [...inWords].filter(([, letter]) => letter === one).map(([sign]) => sign);
    if (one === 'i' || one === 'l') signs.push('1', '|', eitherSign);
    return `[${[one, ...signs].map((sign) => escaped(sign.codePointAt(0) ?? 0)).join('')}]`;
  }).join('');

function findLetters(given: string, phrase: string): Found[] {
  const { text, at } = foldWithPlaces(given);
  const target = fold(phrase);
  const found: Found[] = [];
  for (let from = text.indexOf(target); from !== -1; from = text.indexOf(target, from + target.length)) {
    const start = at[from] ?? 0;
    const last = at[from + target.length - 1] ?? start;
    const end = last + String.fromCodePoint(given.codePointAt(last) ?? 32).length;
    found.push({ words: given.slice(start, end), start, end });
  }
  return found;
}
