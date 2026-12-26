/**
 * The fence around text from outside: the one function through which it enters a prompt. Chapter 24 section
 * 9.1. Marking is done and is not trusted: what carries the safety is what a run may do afterwards.
 */
import { randomInt } from 'node:crypto';
import { hiddenCharacters } from '../text/fold.ts';
import { looksLikeMarkup, visibleText } from '../text/markup.ts';

/** The most characters of one block. A longer text is cut, and the cut is marked. */
export const fenceCharactersMost = 40_000;

export interface FenceAbout {
  /** What it is: "reply", "thread", "page". */
  readonly from: string;
  /** Which one: "mail thread 41c", or an address. */
  readonly source: string;
  readonly read_at: Date;
}

const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomWord = (): string => Array.from({ length: 6 }, () => letters[randomInt(letters.length)]).join('');

const attribute = (value: string): string =>
  value
    .replace(hiddenCharacters, '')
    .replace(/[<>"\r\n]+/g, ' ')
    .trim()
    .slice(0, 200);

/** The words themselves: no hidden characters, no markup, no open mark, and not longer than the limit. */
export function cleanOutside(given: string, most = fenceCharactersMost): { text: string; cut: boolean } {
  const plain = withoutMarks(looksLikeMarkup(given) ? visibleText(given) : given);
  return plain.length > most ? { text: plain.slice(0, most), cut: true } : { text: plain, cut: false };
}

const withoutMarks = (given: string): string =>
  given
    .replace(/\r\n?/g, '\n')
    .replace(hiddenCharacters, '')
    // Two or more signs in a row are how a mark opens, also with a look-alike of the sign.
    .replace(/[<\u2039\u276e\uff1c\u3008]{2,}|[\u00ab\u226a\u300a]/g, '‹ ‹');

/** `word` is given only by a test that has to know it. */
export function fence(
  given: string,
  about: FenceAbout,
  options: { most?: number; word?: string } = {},
): { text: string; word: string; cut: boolean } {
  const { text, cut } = cleanOutside(given, options.most);
  const { text: block, word } = enclose(
    cut ? `${text}\n[cut here: the text goes on]` : text,
    about,
    options.word,
  );
  return { text: block, word, cut };
}

function enclose(text: string, about: FenceAbout, given?: string): { text: string; word: string } {
  let word = given ?? randomWord();
  // The word is random for each block, so the text cannot know it. A text that holds it anyway gets another.
  while (given === undefined && text.includes(word)) word = randomWord();
  const read = `${about.read_at.toISOString().slice(0, 16)}Z`;
  return {
    text: [
      `<<outside ${word} from="${attribute(about.from)}" source="${attribute(about.source)}" read="${read}">>`,
      text,
      `<<end ${word}>>`,
    ].join('\n'),
    word,
  };
}

/** Where a text of more than one block is parted: after a line, a sentence or a word, and else anywhere. */
function partsOfText(text: string, most: number): string[] {
  const parts: string[] = [];
  let left = text;
  while (left.length > most) {
    const head = left.slice(0, most);
    const ends = ['\n', '. ', ' '].map((end) => head.lastIndexOf(end) + end.length);
    const at = ends.find((end) => end > most / 2) ?? most;
    // Never between the two halves of one character.
    const isHalf = /[\ud800-\udbff]/.test(left[at - 1] ?? '');
    parts.push(left.slice(0, isHalf ? at - 1 : at));
    left = left.slice(isHalf ? at - 1 : at);
  }
  return [...parts, left];
}

/**
 * A text that has to be read to its end, in as many blocks as it needs: what a check reads and what it reads it
 * against. Nothing is cut. The platform's own text keeps its markup, so that nothing in it goes unread.
 */
export function fenceWhole(
  given: string,
  about: FenceAbout,
  options: { most?: number; markup?: 'kept' | 'dropped' } = {},
): string[] {
  const text =
    options.markup === 'dropped' ? cleanOutside(given, Number.POSITIVE_INFINITY).text : withoutMarks(given);
  const parts = partsOfText(text, options.most ?? fenceCharactersMost);
  return parts.map(
    (part, at) =>
      enclose(
        part,
        parts.length === 1
          ? about
          : { ...about, source: `${about.source}, part ${at + 1} of ${parts.length}` },
      ).text,
  );
}
