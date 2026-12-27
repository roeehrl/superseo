/** What a search is aimed at, in the words of Brave: the lists of its OpenAPI document. */

const countries = new Set(
  'AR AU AT BE BR CA CL DK FI FR DE GR HK IN ID IT JP KR MY MX NL NZ NO CN PL PT PH RU SA ZA ES SE CH TW TR GB US'.split(
    ' ',
  ),
);

const languages = new Set(
  (
    'ar eu bn bg ca zh-hans zh-hant hr cs da nl en en-gb et fi fr gl de el gu he hi hu is it ja kn ko lv lt ms ' +
    'ml mr nb pl pt-br pt-pt pa ro ru sr sk sl es sv ta te th tr uk vi'
  ).split(' '),
);

/** Tags that Brave writes in another way. */
const otherwise: Readonly<Record<string, string>> = {
  zh: 'zh-hans',
  'zh-cn': 'zh-hans',
  'zh-sg': 'zh-hans',
  'zh-tw': 'zh-hant',
  'zh-hk': 'zh-hant',
  'zh-mo': 'zh-hant',
  pt: 'pt-pt',
  no: 'nb',
  nn: 'nb',
  iw: 'he',
};

/** Brave's own, for a search that names none. Its list has no word for every language. */
export const defaultLanguage = 'en';

/** Null for a country that Brave cannot search from: the search is then of the whole world. */
export const countryOf = (country: string | null): string | null =>
  country !== null && countries.has(country) ? country : null;

/** `de-AT` is searched as `de`. Null for a language that Brave does not know. */
export function languageOf(language: string | null): string | null {
  if (language === null) return null;
  const tag = language.toLowerCase();
  const [base = ''] = tag.split('-');
  for (const name of [tag, base]) {
    const known = otherwise[name] ?? name;
    if (languages.has(known)) return known;
  }
  return null;
}
