/**
 * What a search is aimed at, in the words of SearXNG: one tag for the language and the region, such as `de-AT`. Each
 * engine behind it takes from the tag what comes nearest among its own. The lists are what the engines of
 * infra/searxng/settings.yml have (`/config` of the instance names them).
 */

const languages = new Set(
  (
    'af ar az be bg bn br bs ca cs cy da de el en eo es et eu fa fi fil fr ga gd gl he hi hr hu hy id is it ja kn ' +
    'ko ku lt lv ml mr ms nb nl nn pl pt ro ru si sk sl sq sr sv ta te th tr uk ur vi zh'
  ).split(' '),
);

/**
 * The languages in which DuckDuckGo, on which the search hangs, searches from a country (its traits in SearXNG
 * 2026.12.26). For a pair that is not here it leaves the country out without a word: it searches the whole world for
 * `he-IL` and Germany for `de-US`. The first language is the country's own.
 */
const searchedFrom: Readonly<Record<string, string>> = {
  AR: 'es',
  AT: 'de en',
  AU: 'en',
  BE: 'nl de en fr',
  BG: 'bg',
  BR: 'pt es',
  CA: 'en fr',
  CH: 'de en fr it pt',
  CL: 'es',
  CN: 'zh ko',
  CO: 'es',
  CZ: 'cs en',
  DE: 'de en',
  DK: 'da en',
  EE: 'et en',
  ES: 'es ca en eu gl',
  FI: 'fi en sv',
  FR: 'fr br ca en',
  GB: 'en cy ga gd',
  GR: 'el',
  HK: 'zh',
  HR: 'hr',
  HU: 'hu en',
  ID: 'id en ms',
  IE: 'en ga',
  IL: 'en',
  IN: 'en bn hi kn ml mr ta te ur',
  IS: 'is',
  IT: 'it ca de en',
  JP: 'ja en',
  KR: 'ko',
  LT: 'lt en',
  LV: 'lv en',
  MX: 'es',
  MY: 'en',
  NL: 'nl en',
  NO: 'nb en nn',
  NZ: 'en',
  PE: 'es',
  PH: 'en es fil',
  PK: 'en ur',
  PL: 'pl en',
  PT: 'pt en',
  RO: 'ro en',
  RU: 'ru',
  SA: 'ar',
  SE: 'sv en',
  SG: 'en ms ta zh',
  SI: 'sl en',
  SK: 'sk en',
  TH: 'th',
  TR: 'tr ku',
  TW: 'zh',
  UA: 'uk en ru',
  US: 'en es',
  VN: 'vi',
  ZA: 'en af',
};

/** Tags that SearXNG writes in another way. */
const otherwise: Readonly<Record<string, string>> = { no: 'nb', iw: 'he', in: 'id', tl: 'fil' };

/** A script says which of the two countries is meant. */
const byScript: Readonly<Record<string, string>> = { hans: 'CN', hant: 'TW' };

/** For a search that names no language. */
export const defaultLanguage = 'en';

export interface Target {
  /** The parameter `language`. */
  readonly tag: string;
  readonly language: string;
  /** False: another language took the place of the one that was asked for. */
  readonly language_known: boolean;
  /** Null: none was asked for, or one that no engine can search from. */
  readonly country: string | null;
}

/**
 * A country that is asked for wins over the one in the tag of the language, such as BR in `pt-BR`. It wins over the
 * language too: the words of a search say their language themselves, and nothing in them says the country. So Hebrew in
 * Israel is asked for as `en-IL`.
 */
export function targetOf(asked: string | null, country: string | null): Target {
  const [given = '', ...rest] = (asked ?? defaultLanguage).toLowerCase().split(/[-_]/);
  const found = otherwise[given] ?? given;
  const wanted = languages.has(found) ? found : defaultLanguage;
  const inTag = languages.has(found) ? rest.map((part) => byScript[part] ?? part.toUpperCase()) : [];
  const from = [country, ...inTag].find((one) => one !== null && searchedFrom[one] !== undefined) ?? null;
  const there = from === null ? [wanted] : (searchedFrom[from] ?? '').split(' ');
  const language = there.includes(wanted) ? wanted : (there[0] ?? defaultLanguage);
  return {
    tag: from === null ? language : `${language}-${from}`,
    language,
    language_known: asked === null || language === found,
    country: from,
  };
}
