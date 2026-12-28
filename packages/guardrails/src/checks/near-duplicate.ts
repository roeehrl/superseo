/** Check 7. Two measures, and the stricter result wins. Chapter 23 section 9. */
import { checkThresholds } from '@superseo/api-contract/manifest/guardrails';
import { type CheckInput, type OtherText, ownNames, type VariableLine, wholeText } from '../input.ts';
import { dayWords, type Flag, finding, flag } from '../result.ts';
import { findPhrase, fold, plainWords } from '../text/fold.ts';
import { withoutLinks } from '../text/links.ts';
import { cosine, overlap, sharedPassages, shingles } from '../text/measure.ts';
import { makerDisclosure } from './rulebook.ts';

const {
  near_duplicate_shingle_words: size,
  near_duplicate_overlap_fail: overlapFail,
  near_duplicate_overlap_warn: overlapWarn,
  near_duplicate_cosine_fail: cosineFail,
  near_duplicate_cosine_warn: cosineWarn,
} = checkThresholds;

/** The words of a launch's opening that are compared by themselves (13 section 5.11). */
const openingWords = 50;

/** The sentence that holds these words. */
function sentenceWith(text: string, words: string): string {
  const at = text.indexOf(words);
  if (at < 0) return words;
  const before = Math.max(...['.', '!', '?', '\n'].map((end) => text.lastIndexOf(end, at - 1)));
  const after = /[.!?\n]/.exec(text.slice(at + words.length));
  return text.slice(before + 1, after === null ? undefined : at + words.length + after.index + 1);
}

/**
 * What is compared: the text without the disclosure line, the opt-out line, quoted facts, and the product's
 * name and link, which every honest text about the product shares.
 */
export function comparable(input: CheckInput, text: string): string {
  const drop = [
    ...(input.mail?.opt_out_line ? [input.mail.opt_out_line] : []),
    ...input.facts
      .filter(({ state }) => state === 'confirmed')
      .map(({ statement }) => statement.replace(/[.!]$/, ''))
      .filter((one) => plainWords(one).length >= 3),
    ...ownNames(input),
  ];
  const disclosure = makerDisclosure({
    ...input,
    draft: { ...input.draft, title: '' },
    version: { ...input.version, body: text, fields: null, change_set: null },
  });
  let left = disclosure === null ? text : text.replace(sentenceWith(text, disclosure).trim(), ' ');
  left = withoutLinks(left);
  for (const words of drop)
    for (const found of findPhrase(left, words)) left = left.replace(found.words, ' ');
  return left;
}

/** What the vector is made from. */
export const textToEmbed = (input: CheckInput): string => comparable(input, wholeText(input)).trim();

interface Compared {
  other: OtherText;
  overlap: number;
  cosine: number | null;
  level: 'fail' | 'warn' | null;
}

function compare(input: CheckInput, own: string, other: OtherText): Compared {
  const theirs = comparable(input, other.text);
  const ownWords = plainWords(own);
  const theirWords = plainWords(theirs);
  let words = overlap(shingles(ownWords, size), shingles(theirWords, size));
  if (input.draft.is_launch)
    words = Math.max(
      words,
      overlap(
        shingles(ownWords.slice(0, openingWords), size),
        shingles(theirWords.slice(0, openingWords), size),
      ),
    );
  const meaning =
    input.embedding !== null && other.embedding !== null && input.embedding.model === other.embedding.model
      ? cosine(input.embedding.vector, other.embedding.vector)
      : null;
  const level =
    words >= overlapFail || (meaning ?? 0) >= cosineFail
      ? 'fail'
      : words >= overlapWarn || (meaning ?? 0) >= cosineWarn
        ? 'warn'
        : null;
  return { other, overlap: words, cosine: meaning, level };
}

const whereItWent = ({ kind, place, at }: OtherText): string =>
  kind === 'draft'
    ? `a draft for ${place} that waits`
    : kind === 'message'
      ? `what ${place} was sent on ${dayWords(at)}`
      : `what you posted in ${place} on ${dayWords(at)}`;

/** In a sequence the line written for one person differs from every other, unless one fact is true of both. */
export function repeatedLines(lines: readonly VariableLine[]): Flag[] {
  const flags: Flag[] = [];
  const seen = new Map<string, VariableLine>();
  for (const line of lines) {
    const key = plainWords(line.line).join(' ');
    if (key === '') continue;
    const held = seen.get(key);
    if (held === undefined) seen.set(key, line);
    else if (held.person !== line.person) {
      const sameFact =
        (held.lead_fact_id !== null && held.lead_fact_id === line.lead_fact_id) ||
        (held.claim !== null && line.claim !== null && fold(held.claim) === fold(line.claim));
      if (!sameFact)
        flags.push(
          flag(
            'variable_line_repeated',
            line.line,
            `${line.person} and ${held.person} get the same line, and no one fact is true of both.`,
          ),
        );
    }
  }
  return flags;
}

export function checkNearDuplicate(input: CheckInput) {
  const lines = repeatedLines(input.mail?.variable_lines ?? []);
  const own = textToEmbed(input);
  // A brief is not posted, a store's listing repeats itself by design, and a reply to a review has its own rule.
  if (
    input.draft.kind === 'brief' ||
    own === '' ||
    input.surface === 'store' ||
    input.surface === 'store_reply'
  )
    return finding('near_duplicate', lines, {});
  const compared = input.others
    .filter(({ kind }) => (input.surface === 'mail' ? kind === 'message' : kind !== 'message'))
    .map((other) => compare(input, own, other));
  const close = compared
    .filter(({ level }) => level !== null)
    .sort((a, b) => Math.max(b.overlap, b.cosine ?? 0) - Math.max(a.overlap, a.cosine ?? 0));
  const flags = close.flatMap(({ other, level }) => {
    const passages = sharedPassages(own, comparable(input, other.text), size);
    return (passages.length > 0 ? passages.slice(0, 5) : ['']).map((words) =>
      flag(level === 'fail' ? 'duplicate' : 'near_duplicate', words, `Close to ${whereItWent(other)}.`),
    );
  });
  const byWordsAlone = input.embedding === null && compared.length > 0;
  return finding('near_duplicate', [...lines, ...flags], {
    compared: compared.length,
    ...(byWordsAlone
      ? {
          word_overlap_alone: true,
          note: 'No embedding could be made, so the overlap of words decided alone.',
        }
      : input.embedding === null
        ? {}
        : { embedding_model: input.embedding.model }),
    close: close.map(({ other, overlap: words, cosine: meaning }) => ({
      kind: other.kind,
      id: other.id,
      place: other.place,
      at: other.at.toISOString(),
      overlap: Number(words.toFixed(3)),
      cosine: meaning === null ? null : Number(meaning.toFixed(3)),
      text: other.text.slice(0, 4000),
    })),
  });
}
