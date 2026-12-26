/** The sentences of the notifier in a reader's language. English is the first catalog (chapter 05 section 7). */
import { en, type WordKey } from './en.ts';
import { format, type Reader, type Values } from './format.ts';

export type { WordKey } from './en.ts';
export type { Reader, Value, Values } from './format.ts';

export type Catalog = Readonly<Record<WordKey, string>>;
/** A language is added by its catalog and its line here. */
export const catalogs: Readonly<Record<string, Catalog>> = { en };

export type Words = (key: WordKey, values?: Values) => string;

/** The language of the person, else that language without its region, else English. */
export function localeOf(locale: string | null): string {
  if (locale === null) return 'en';
  if (locale in catalogs) return locale;
  const language = locale.split('-')[0] ?? 'en';
  return language in catalogs ? language : 'en';
}

export function wordsFor(reader: Reader): Words {
  const catalog = catalogs[reader.locale] ?? en;
  return (key, values = {}) => format(catalog[key], values, reader);
}

export type NoticePart = 'subject' | 'line' | 'why' | 'if_nobody_acts' | 'action';
export function noticeWords(words: Words, event: string, part: NoticePart, values: Values): string {
  const key = `notice.${event}.${part}`;
  if (!(key in en)) throw new Error(`The catalog has no ${key}`);
  return words(key as WordKey, values);
}
