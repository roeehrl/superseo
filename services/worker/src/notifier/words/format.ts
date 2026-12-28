/**
 * Fills a sentence of the catalog: a small part of ICU MessageFormat, which the catalogs are written in.
 * Delegates to `@superseo/i18n`'s notifier formatter so formatting and cache bounds live in one place.
 */
import {
  formatNotifierIcu,
  formatNotifierWhen,
  type NotifierValue,
  type NotifierValues,
} from '../../../../../packages/i18n/src/catalog/en/server/notifier.ts';
import { localeEntry, resolveAnyLocale } from '../../../../../packages/i18n/src/index.ts';

export type Value = NotifierValue;
export type Values = NotifierValues;

export interface Reader {
  readonly locale: string;
  readonly zone: string;
}

const intlOf = (locale: string): string => localeEntry(resolveAnyLocale(locale)).intl;

export function when(at: Date, form: 'date' | 'time' | 'datetime', { locale, zone }: Reader): string {
  return formatNotifierWhen(at, form, intlOf(locale), zone);
}

export function format(message: string, values: Values, reader: Reader): string {
  return formatNotifierIcu(message, values, intlOf(reader.locale), reader.zone);
}
