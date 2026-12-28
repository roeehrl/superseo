/** Which language a text is in, as far as code can tell: by its script, then by its commonest small words. */
import { withoutLinks } from './links.ts';

const small: Readonly<Record<string, readonly string[]>> = {
  en: 'the and of to in is it that for with you this on are was be have not we your my from but they an'.split(
    ' ',
  ),
  de: 'der die das und ist nicht ein eine ich mit für auf den von zu wir sie es im dem auch wie bei'.split(
    ' ',
  ),
  fr: 'le la les et est une des dans pour que qui pas je vous nous sur avec du ce au il sont mais'.split(' '),
  es: 'el la los las y es una de en que por con para no se lo mi su del al como pero más'.split(' '),
  it: 'il lo gli e è una di in che per con non si mi del della sono come ma più anche nel'.split(' '),
  pt: 'o os as e é uma de em que por com para não se do da no na como mas mais eu você'.split(' '),
  nl: 'de het een en is van niet dat ik met voor op zijn te je wij ook aan maar naar deze bij'.split(' '),
  sv: 'och att det som en är jag inte på med för av den till har vi ett men om kan'.split(' '),
  da: 'og at det som en er jeg ikke på med for af den til har vi et men om kan'.split(' '),
  pl: 'i w nie na się z jest do to że jak o ale dla po czy od tak przez ten'.split(' '),
  tr: 've bir bu için ile çok da de ne ama gibi daha var en olarak kadar ben değil'.split(' '),
};

const scripts: readonly (readonly [string, RegExp])[] = [
  ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
  ['ko', /\p{Script=Hangul}/gu],
  ['zh', /\p{Script=Han}/gu],
  ['he', /\p{Script=Hebrew}/gu],
  ['ar', /\p{Script=Arabic}/gu],
  ['hi', /\p{Script=Devanagari}/gu],
  ['th', /\p{Script=Thai}/gu],
  ['el', /\p{Script=Greek}/gu],
  ['ru', /\p{Script=Cyrillic}/gu],
];
/** Languages that share a script with the one that stands for it. */
const alsoIn: Readonly<Record<string, readonly string[]>> = {
  ru: ['uk', 'bg', 'sr', 'be', 'mk', 'kk'],
  ar: ['fa', 'ur'],
  hi: ['mr', 'ne'],
  da: ['nb', 'no', 'nn', 'sv'],
  sv: ['nb', 'no', 'nn', 'da'],
  es: ['ca', 'gl'],
  pt: ['gl'],
};

const base = (tag: string): string => tag.toLowerCase().split(/[-_]/)[0] ?? tag;

/** The language, or null when the text is too short or too mixed to say. */
export function detectLanguage(given: string): string | null {
  const text = withoutLinks(given);
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (letters === 0) return null;
  for (const [language, script] of scripts) {
    const share = (text.match(script)?.length ?? 0) / letters;
    // Japanese is written with Chinese characters too, so a few of its own letters decide.
    if (share > (language === 'ja' ? 0.1 : 0.5)) return language;
  }
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 8) return null;
  const scores = Object.entries(small)
    .map(([language, list]) => ({
      language,
      share: words.filter((word) => list.includes(word)).length / words.length,
    }))
    .sort((a, b) => b.share - a.share);
  const [first, second] = scores;
  if (first === undefined || first.share < 0.12 || first.share - (second?.share ?? 0) < 0.05) return null;
  return first.language;
}

/** False only when code is sure: a text it cannot read may be in the language asked for. */
export function isIn(text: string, language: string): boolean {
  const asked = base(language);
  const read = detectLanguage(text);
  if (read === null || read === asked || (alsoIn[read] ?? []).includes(asked)) return true;
  // A language this file has no words of cannot be told from its neighbours.
  return (
    !(asked in small) && !scripts.some(([name]) => name === asked) && read in small && !strongly(text, read)
  );
}

function strongly(text: string, language: string): boolean {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const list = small[language] ?? [];
  return words.length >= 12 && words.filter((word) => list.includes(word)).length / words.length > 0.25;
}
