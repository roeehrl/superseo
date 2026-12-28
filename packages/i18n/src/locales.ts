/**
 * The locales the platform has. English is the one, and the structure holds for more (D55, chapter 05
 * section 7): a language is added with one folder under src/catalog and one line here, and then
 * `pnpm --filter @superseo/i18n generate`. Nothing else changes.
 */

export interface LocaleEntry {
  readonly key: string;
  /** The language's own name, as a picker shows it. */
  readonly name: string;
  /** The tag that Intl formats with. */
  readonly intl: string;
  readonly direction: 'ltr' | 'rtl';
}

export const locales = [
  { key: 'en', name: 'English', intl: 'en-GB', direction: 'ltr' },
] as const satisfies readonly LocaleEntry[];

export type Locale = (typeof locales)[number]['key'];
export const defaultLocale: Locale = 'en';

/**
 * The made-up locale of the tests (src/pseudo.ts), which runs from right to left. It is in no list: nobody can
 * choose it, and no wish finds it. Whatever draws a text takes an `AnyLocale`, so that a test can draw in it.
 */
export const pseudoLocale = {
  key: 'pseudo',
  name: 'Pseudo',
  intl: 'en-GB',
  direction: 'rtl',
} as const satisfies LocaleEntry;
export type AnyLocale = Locale | typeof pseudoLocale.key;

/** The locale whose catalog is read. */
export const sourceLocale = (locale: AnyLocale): Locale =>
  locale === pseudoLocale.key ? defaultLocale : locale;

export const localeEntry = (locale: AnyLocale): LocaleEntry =>
  locale === pseudoLocale.key ? pseudoLocale : (locales.find((entry) => entry.key === locale) ?? locales[0]);

export const isLocale = (tag: string): tag is Locale => locales.some((entry) => entry.key === tag);

export const isAnyLocale = (tag: string): tag is AnyLocale => tag === pseudoLocale.key || isLocale(tag);

/** Parses an `Accept-Language` header, highest `q` weight first, rejecting weights outside (0, 1]. */
export function parseAcceptLanguage(header: string | string[] | undefined): string[] {
  const value = Array.isArray(header) ? header.join(',') : (header ?? '');
  if (value.trim() === '') return [];
  return value
    .split(',')
    .map((part) => {
      const [rawTag = '', ...params] = part.split(';');
      const qParam = params.find((param) => /^\s*q=/i.test(param));
      let weight = 1;
      if (qParam !== undefined) {
        const match = /^\s*q=([0-9]+(?:\.[0-9]+)?)\s*$/i.exec(qParam);
        weight = match === null ? Number.NaN : Number(match[1]);
      }
      return { tag: rawTag.trim(), weight };
    })
    .filter(({ tag, weight }) => tag !== '' && Number.isFinite(weight) && weight > 0 && weight <= 1)
    .sort((a, b) => b.weight - a.weight)
    .map(({ tag }) => tag);
}

/**
 * The locale of a person: the first of their wishes that the platform has. A wish is a tag such as
 * `identities.locale` or what the device reports, most wanted first: `he-IL` finds `he`.
 */
export function resolveLocale(...wishes: readonly (string | null | undefined)[]): Locale {
  for (const wish of wishes) {
    const language = wish?.split(/[-_]/)[0]?.toLowerCase();
    if (language !== undefined && isLocale(language)) return language;
  }
  return defaultLocale;
}

/** Like `resolveLocale`, but also honors `pseudo` for test and verification paths. */
export function resolveAnyLocale(...wishes: readonly (string | null | undefined)[]): AnyLocale {
  for (const wish of wishes) {
    const trimmed = wish?.trim().toLowerCase();
    if (trimmed === undefined || trimmed === '') continue;
    if (trimmed === pseudoLocale.key) return pseudoLocale.key;
    const language = trimmed.split(/[-_]/)[0];
    if (language !== undefined && isAnyLocale(language)) return language;
  }
  return defaultLocale;
}
