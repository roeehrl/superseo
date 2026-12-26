/** A key and its values, in a locale. */
import { catalogs, type EnglishCatalog, type MessageKey } from './catalog/index.ts';
import { defaultLocale, type Locale, localeEntry } from './locales.ts';
import type { Message, ParamNames, Params } from './message.ts';

/** Nothing for a message with no places, and else one object with a value for each. */
export type Args<Key extends MessageKey> = [ParamNames<EnglishCatalog[Key]>] extends [never]
  ? []
  : [values: Params<EnglishCatalog[Key]>];

export type Translator = <Key extends MessageKey>(key: Key, ...args: Args<Key>) => string;

export function formatMessage(
  locale: Locale,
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

export function translate<Key extends MessageKey>(locale: Locale, key: Key, ...args: Args<Key>): string {
  const message = catalogs[locale][key] ?? catalogs[defaultLocale][key];
  return formatMessage(locale, message, args[0] as Readonly<Record<string, string | number>> | undefined);
}

export const createTranslator =
  (locale: Locale): Translator =>
  (key, ...args) =>
    translate(locale, key, ...args);
