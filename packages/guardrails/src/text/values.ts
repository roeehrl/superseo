/**
 * The numbers, prices, percentages, versions and dates of a text, with their units and formats made the
 * same, so that "$4.99" equals "4.99 USD" and "an hour is 60 minutes" equals "1 hour". Chapter 23 section 4.
 */
import { withoutLinks } from './links.ts';

export interface Value {
  readonly kind: 'number' | 'money' | 'percent' | 'version' | 'date';
  /** As it stands in the text. */
  readonly words: string;
  /** One spelling for each value: "4.99", "2.1", "2027-01-12". */
  readonly value: string;
  /** The currency of money, or the dimension of a measure. */
  readonly unit: string | null;
}

const currencies: Readonly<Record<string, string>> = {
  $: 'usd',
  us$: 'usd',
  usd: 'usd',
  dollar: 'usd',
  dollars: 'usd',
  '€': 'eur',
  eur: 'eur',
  euro: 'eur',
  euros: 'eur',
  '£': 'gbp',
  gbp: 'gbp',
  pound: 'gbp',
  pounds: 'gbp',
  '¥': 'jpy',
  jpy: 'jpy',
  yen: 'jpy',
  '₹': 'inr',
  inr: 'inr',
  rupees: 'inr',
};

/** Each unit as its dimension and how many of the dimension's smallest it is. */
const units: Readonly<Record<string, readonly [string, number]>> = {
  ms: ['time', 0.001],
  millisecond: ['time', 0.001],
  s: ['time', 1],
  sec: ['time', 1],
  second: ['time', 1],
  min: ['time', 60],
  minute: ['time', 60],
  h: ['time', 3600],
  hr: ['time', 3600],
  hour: ['time', 3600],
  day: ['time', 86_400],
  week: ['time', 604_800],
  month: ['months', 1],
  year: ['months', 12],
  kb: ['data', 1e3],
  mb: ['data', 1e6],
  gb: ['data', 1e9],
  tb: ['data', 1e12],
  mm: ['length', 1],
  cm: ['length', 10],
  km: ['length', 1e6],
  inch: ['length', 25.4],
  g: ['mass', 1],
  gram: ['mass', 1],
  kg: ['mass', 1000],
  hz: ['rate', 1],
  khz: ['rate', 1000],
};
const magnitudes: Readonly<Record<string, number>> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  million: 1e6,
  bn: 1e9,
  billion: 1e9,
};

const months = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const monthPattern = `(?:${months.map((name) => `${name.slice(0, 3)}(?:${name.slice(3) || '(?!.)'})?`).join('|')}|sept)\\.?`;
const monthOf = (name: string): string =>
  String(months.findIndex((month) => month.startsWith(name.toLowerCase().slice(0, 3))) + 1).padStart(2, '0');
const two = (day: string): string => day.padStart(2, '0');

/** "1,250.50", "1.250,50" and "1 250" as one number. */
function plainNumber(words: string): number {
  let text = words.replace(/[\s\u00a0\u202f'’]/g, '');
  const comma = text.lastIndexOf(',');
  const point = text.lastIndexOf('.');
  if (comma > -1 && point > -1) {
    text = comma > point ? text.replaceAll('.', '').replace(',', '.') : text.replaceAll(',', '');
  } else if (comma > -1) {
    text = /^\d{1,3}(?:,\d{3})+$/.test(text) ? text.replaceAll(',', '') : text.replace(',', '.');
  } else if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(text)) text = text.replaceAll('.', '');
  return Number(text);
}

const spell = (value: number): string => String(Number(value.toPrecision(12)));

/**
 * The text with every digit and full-width sign in its plain form, and where each character of it stood. A
 * raised digit stays as it is: "Pad\u00b9" is a footnote and no number.
 */
function plainDigits(given: string): { text: string; at: number[] } {
  let text = '';
  const at: number[] = [];
  let place = 0;
  for (const character of given) {
    let plain = character;
    if (character > '\u007f') {
      if (/\p{Nd}/u.test(character)) plain = digitOf(character);
      else if (/[\uff01-\uff5e\uffe0-\uffe6\u3000]/.test(character)) plain = character.normalize('NFKC');
    }
    text += plain;
    for (let n = 0; n < plain.length; n += 1) at.push(place);
    place += character.length;
  }
  at.push(place);
  return { text, at };
}

/** The digits of a script stand together in tens, in their order. */
function digitOf(character: string): string {
  const plain = character.normalize('NFKC');
  if (/^[0-9]$/.test(plain)) return plain;
  let before = 0;
  let code = (character.codePointAt(0) ?? 0) - 1;
  while (/\p{Nd}/u.test(String.fromCodePoint(code))) {
    before += 1;
    code -= 1;
  }
  return String(before % 10);
}

/** Every value of the text, in no special order. The addresses in it and the numbers of its lists are left out. */
export function valuesOf(given: string): Value[] {
  const found: Value[] = [];
  const raw = withoutLinks(given).replace(/^\s*\d{1,2}[.)]\s/gm, ' ');
  const { text, at } = plainDigits(raw);
  let left = text;
  const take = (
    pattern: RegExp,
    read: (groups: (string | undefined)[], words: string) => Value | null,
  ): void => {
    left = left.replace(pattern, (words: string, ...rest: unknown[]) => {
      const end = rest.findIndex((one) => typeof one === 'number');
      const groups = rest.slice(0, end) as (string | undefined)[];
      const value = read(groups, words.trim());
      if (value === null) return words;
      const start = Number(rest[end]) + words.indexOf(value.words);
      found.push({ ...value, words: raw.slice(at[start], at[start + value.words.length]) });
      return ' '.repeat(words.length);
    });
  };
  const date = (words: string, value: string): Value => ({ kind: 'date', words, value, unit: null });

  take(/(?<![\d.])(\d{4})-(\d{2})-(\d{2})(?!\d)/g, ([y, m, d], words) => date(words, `${y}-${m}-${d}`));
  take(
    new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthPattern})(?:,?\\s+(\\d{4}))?(?![\\p{L}])`,
      'giu',
    ),
    ([d = '', m = '', y], words) => date(words, `${y ?? '*'}-${monthOf(m)}-${two(d)}`),
  );
  take(
    new RegExp(`\\b(${monthPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?![\\d%])`, 'giu'),
    ([m = '', d = '', y], words) => date(words, `${y ?? '*'}-${monthOf(m)}-${two(d)}`),
  );
  take(new RegExp(`\\b(${monthPattern})\\s+(\\d{4})\\b`, 'giu'), ([m = '', y], words) =>
    date(words, `${y}-${monthOf(m)}`),
  );
  take(/\bv(?:ersion)?\.?\s?(\d+(?:\.\d+)*)\b/gi, ([value = ''], words) => ({
    kind: 'version',
    words,
    value,
    unit: null,
  }));
  take(/(?<![\d.,$€£¥₹])\d+\.\d+\.\d+(?:\.\d+)*(?![\d.]*,)/g, (_, words) => ({
    kind: 'version',
    words,
    value: words,
    unit: null,
  }));

  const number = '\\d+(?:[.,\\u00a0\\u202f’]\\d+)*';
  const magnitude = '(?:\\s?(k|m|bn|thousand|million|billion)(?![\\p{L}\\p{N}]))?';
  const amount = (digits = '', size?: string): string =>
    spell(plainNumber(digits) * (magnitudes[(size ?? '').toLowerCase()] ?? 1));
  take(
    new RegExp(`(us\\$|[$€£¥₹])\\s?(${number})${magnitude}`, 'giu'),
    ([sign = '', digits, size], words) => ({
      kind: 'money',
      words,
      value: amount(digits, size),
      unit: currencies[sign.toLowerCase()] ?? null,
    }),
  );
  take(
    new RegExp(
      `(${number})${magnitude}\\s?(€|£|usd|eur|gbp|jpy|inr|dollars?|euros?|pounds?|yen|rupees)(?![\\p{L}])`,
      'giu',
    ),
    ([digits, size, sign = ''], words) => ({
      kind: 'money',
      words,
      value: amount(digits, size),
      unit: currencies[sign.toLowerCase()] ?? null,
    }),
  );
  take(new RegExp(`(${number})\\s?(?:%|percent\\b|per cent\\b)`, 'giu'), ([digits], words) => ({
    kind: 'percent',
    words,
    value: amount(digits),
    unit: null,
  }));
  // A number inside a word is a part of a name: "H264", "mp3".
  take(
    new RegExp(`(?<![\\p{L}\\p{N}._-])(${number})${magnitude}(?:[\\s-]?([\\p{L}]+))?`, 'giu'),
    ([digits, size, word], words) => {
      const name = (word ?? '').toLowerCase();
      const unit =
        units[name] ?? units[name.replace(/s$/, '')] ?? (name === 'inches' ? units.inch : undefined);
      const isGlued =
        size === undefined && word !== undefined && new RegExp(`^${digits}[\\p{L}]`, 'u').test(words);
      if (isGlued && unit === undefined) {
        // "3rd", "2x" and "500K pages" keep their number. "5g" as in a network is a name.
        if (!/^(?:st|nd|rd|th|x)$/i.test(word ?? '')) return null;
      }
      const base = Number(amount(digits, size));
      const shown = unit === undefined && word !== undefined ? words.slice(0, -word.length).trim() : words;
      return {
        kind: 'number',
        words: shown.replace(/[\s-]+$/, ''),
        value: spell(base * (unit?.[1] ?? 1)),
        unit: unit?.[0] ?? null,
      };
    },
  );
  return found;
}

const isBare = (value: Value): boolean => value.kind === 'number' && value.unit === null;

/** Whether what a text says is what a fact says. */
export function sameValue(said: Value, held: Value): boolean {
  if (said.kind === 'date' && held.kind === 'date') {
    // "5 March" of a text is the day a fact gives with its year. "March 2027" is a month that holds the day.
    if (said.value.startsWith('*')) return held.value.slice(-6) === said.value.slice(-6);
    return held.value === said.value || held.value.startsWith(`${said.value}-`);
  }
  if (isBare(said) && held.kind === 'date') return held.value.slice(0, 4) === said.value;
  if (said.kind === 'version' || held.kind === 'version') {
    return said.value === held.value && (said.kind === held.kind || isBare(said) || isBare(held));
  }
  if (said.value !== held.value) return false;
  // A bare number may leave out the unit that the fact has. It may not gain one that the fact lacks.
  return isBare(said) || (said.kind === held.kind && said.unit === held.unit);
}
