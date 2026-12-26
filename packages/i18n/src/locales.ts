/**
 * The locales the platform has. English is the one, and the structure holds for more (D55, chapter 05
 * section 7): a language is added with one folder under src/catalog, one line here and one line in
 * catalog/index.ts. Nothing else changes.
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

export const localeEntry = (locale: Locale): LocaleEntry =>
  locales.find((entry) => entry.key === locale) ?? locales[0];

export const isLocale = (tag: string): tag is Locale => locales.some((entry) => entry.key === tag);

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
