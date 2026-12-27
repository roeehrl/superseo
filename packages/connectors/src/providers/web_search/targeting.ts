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

const countries = new Set(
  (
    'AR AT AU BE BG BR CA CH CL CN CO CZ DE DK EE ES FI FR GB GR HK HR HU ID IE IL IN IS IT JP KR LT LV MX MY NL ' +
    'NO NZ PE PH PK PL PT RO RU SA SE SG SI SK TH TR TW UA US VN ZA'
  ).split(' '),
);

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
  /** False: a language was asked for that no engine has, and English took its place. */
  readonly language_known: boolean;
  /** Null: none was asked for, or one that no engine can search from. */
  readonly country: string | null;
}

/** A country that is asked for wins over the one in the tag of the language, such as BR in `pt-BR`. */
export function targetOf(asked: string | null, country: string | null): Target {
  const [given = '', ...rest] = (asked ?? defaultLanguage).toLowerCase().split(/[-_]/);
  const found = otherwise[given] ?? given;
  const language_known = languages.has(found);
  const language = language_known ? found : defaultLanguage;
  const inTag = language_known ? rest.map((part) => byScript[part] ?? part.toUpperCase()) : [];
  const from = [country, ...inTag].find((one) => one !== null && countries.has(one)) ?? null;
  return { tag: from === null ? language : `${language}-${from}`, language, language_known, country: from };
}
