/**
 * The answer of a chat as the person sees it being written. Chapter 22 section 16.3: the first words come within
 * 10 seconds. Chapter 05 section 4: an answer is checked for the text of a layer that the level hides.
 *
 * With nothing hidden each part is shown as it comes. Otherwise the newest words are held back, as many as make
 * a copy of a hidden layer, so that code sees a copy before its last word is shown. The model's own check comes
 * when the answer is whole, and what it finds takes back what was shown.
 */
import type { ModelCall } from '@superseo/llm';
import type { ChatPart } from './session.ts';

/** This many words in a row, the same as in a hidden layer, are that layer's text. */
export const wordsInARow = 12;

const word = /[\p{L}\p{N}]+/gu;
const wordsOf = (text: string): string[] => text.toLowerCase().match(word) ?? [];
function runsOf(text: string): string[] {
  const words = wordsOf(text);
  return words
    .slice(0, Math.max(0, words.length - wordsInARow + 1))
    .map((_word, at) => words.slice(at, at + wordsInARow).join(' '));
}
/** Whether a text repeats a stretch of a hidden one word for word. */
export function repeats(hidden: readonly string[], text: string): boolean {
  const known = new Set(hidden.flatMap(runsOf));
  return runsOf(text).some((run) => known.has(run));
}

/** The text without its last words, which may be the beginning of a copy. */
function withoutLastWords(text: string): string {
  const starts = [...text.matchAll(word)].map(({ index }) => index);
  return starts.length <= wordsInARow ? '' : text.slice(0, starts.at(-wordsInARow));
}

export interface ShownText {
  /** For the model layer. */
  readonly stream: NonNullable<ModelCall['stream']>;
  /** Before each model call: what the one before said is no part of the answer. */
  begin(): void;
  /** The answer that was checked: shows what is missing of it, or all of it where something else was shown. */
  settle(text: string): void;
  /** The thread holds the answer, or says why there is none. */
  done(): void;
}

export function createShownText(
  hidden: readonly string[],
  send: (part: ChatPart) => void,
  /** The run is taken up again: an earlier worker may have shown the beginning of something. */
  isAgain: boolean,
): ShownText {
  let written = '';
  let shown = '';
  let isStale = isAgain;
  let isBlocked = false;

  function clear(): void {
    if (isStale || shown !== '') send({ type: 'restart' });
    isStale = false;
    shown = '';
  }
  function begin(): void {
    clear();
    written = '';
    isBlocked = false;
  }
  function show(text: string): void {
    if (text.length <= shown.length) return;
    send({ type: 'text', text: text.slice(shown.length) });
    shown = text;
  }

  return {
    stream(part) {
      if (part.type === 'restart') begin();
      if (part.type !== 'text' || isBlocked) return;
      written += part.text;
      if (hidden.length === 0) show(written);
      else if (repeats(hidden, written)) {
        isBlocked = true;
        clear();
      } else show(withoutLastWords(written));
    },
    begin,
    settle(text) {
      if (isStale || !text.startsWith(shown)) clear();
      show(text);
    },
    done() {
      if (isStale) clear();
      send({ type: 'done' });
    },
  };
}
