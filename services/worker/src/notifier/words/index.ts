/** The sentences of the notifier in a reader's language, backed by `@superseo/i18n`. */
import {
  type AnyLocale,
  formatNotifierMessage,
  getNotifierCatalog,
  type NotifierCatalog,
  type NotifierWordKey,
  notifierCatalogs,
  notifierEn,
  resolveAnyLocale,
} from '../../../../../packages/i18n/src/index.ts';
import type { Reader, Values } from './format.ts';

export type { Reader, Value, Values } from './format.ts';
export type WordKey = NotifierWordKey;
export type Catalog = NotifierCatalog;
/** A language is added in `packages/i18n` and flows through here automatically. */
export const catalogs: Readonly<Record<string, Catalog>> = notifierCatalogs;

export type Words = (key: WordKey, values?: Values) => string;

/** The language of the person (supporting `pseudo` for tests), else English. */
export function localeOf(locale: string | null): AnyLocale {
  return resolveAnyLocale(locale);
}

export function wordsFor(reader: Reader): Words {
  const locale = resolveAnyLocale(reader.locale);
  // Warm/validate the catalog for the reader's locale (including pseudo transformation).
  getNotifierCatalog(locale);
  return (key, values = {}) => formatNotifierMessage(locale, key, values, reader.zone);
}

export type NoticePart = 'subject' | 'line' | 'why' | 'if_nobody_acts' | 'action';
export function noticeWords(words: Words, event: string, part: NoticePart, values: Values): string {
  const key = `notice.${event}.${part}`;
  if (!(key in notifierEn)) throw new Error(`The catalog has no ${key}`);
  return words(key as WordKey, values);
}
