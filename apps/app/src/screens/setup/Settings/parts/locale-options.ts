/** Friendly time zone and language options using Intl, keeping any existing custom values. */
import type { Option } from '@superseo/ui';

export const commonLanguages: readonly string[] = [
  'en',
  'he',
  'de',
  'es',
  'fr',
  'pt-BR',
  'it',
  'nl',
  'ja',
  'ko',
  'zh-Hans',
  'ar',
  'ru',
  'pl',
  'sv',
  'tr',
  'uk',
  'da',
  'fi',
  'nb',
  'cs',
  'ro',
  'el',
  'hu',
  'hi',
  'th',
  'vi',
  'id',
];

export function timeZoneOptions(
  formatZone: (zone: string) => string,
  extras: readonly (string | null | undefined)[] = [],
): Option<string>[] {
  const supported = 'supportedValuesOf' in Intl ? Intl.supportedValuesOf('timeZone') : [];
  const unique = new Set<string>(['UTC']);
  for (const extra of extras) {
    if (extra !== null && extra !== undefined && extra.trim() !== '') unique.add(extra.trim());
  }
  for (const zone of supported) unique.add(zone);
  return [...unique].map((value) => ({ value, label: formatZone(value) }));
}

export function languageOptions(
  formatLanguage: (code: string) => string,
  extras: readonly (string | null | undefined)[] = [],
): Option<string>[] {
  const unique = new Set<string>();
  for (const extra of extras) {
    if (extra !== null && extra !== undefined && extra.trim() !== '') unique.add(extra.trim());
  }
  for (const code of commonLanguages) unique.add(code);
  return [...unique].map((value) => ({ value, label: formatLanguage(value) }));
}
