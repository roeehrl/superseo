/** A key and its values, in a locale. */
import { catalogs, type EnglishCatalog, type WordKey } from './catalog/index.ts';
import {
  type AnyLocale,
  defaultLocale,
  type Locale,
  localeEntry,
  pseudoLocale,
  sourceLocale,
} from './locales.ts';
import type { Message, ParamNames, Params } from './message.ts';
import { pseudoMessage } from './pseudo.ts';
import { loadedMessage } from './screen-files.ts';

/** Nothing for a message with no places, and else one object with a value for each. */
export type Args<Key extends WordKey> = [ParamNames<EnglishCatalog[Key]>] extends [never]
  ? []
  : [values: Params<EnglishCatalog[Key]>];

export type Translator = <Key extends WordKey>(key: Key, ...args: Args<Key>) => string;

export function formatMessage(
  locale: AnyLocale,
  message: Message,
  values: Readonly<Record<string, string | number>> = {},
): string {
  const { intl } = localeEntry(locale);
  let text: string;
  if (typeof message === 'string') text = message;
  else {
    const form = new Intl.PluralRules(intl).select(Number(values.count));
    text = message[form] ?? message.other;
  }
  return text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`No value for {${name}}`);
    return typeof value === 'number' ? new Intl.NumberFormat(intl).format(value) : value;
  });
}

const messageOf = (locale: Locale, key: string): Message | undefined =>
  (catalogs[locale] as Readonly<Record<string, Message | undefined>>)[key] ?? loadedMessage(locale, key);

export function translate<Key extends WordKey>(locale: AnyLocale, key: Key, ...args: Args<Key>): string {
  const message = messageOf(sourceLocale(locale), key) ?? messageOf(defaultLocale, key);
  if (message === undefined) {
    throw new Error(
      `No words for ${key}. A screen's own words are loaded before it is drawn: mainWords.load`,
    );
  }
  return formatMessage(
    locale,
    locale === pseudoLocale.key ? pseudoMessage(message) : message,
    args[0] as Readonly<Record<string, string | number>> | undefined,
  );
}

export const createTranslator =
  (locale: AnyLocale): Translator =>
  (key, ...args) =>
    translate(locale, key, ...args);
