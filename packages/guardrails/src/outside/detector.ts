/**
 * Marks text that reads like an instruction to an agent, for the run's timeline and the evaluations. It is
 * never a gate: a filter that works 95 times in 100 fails as a safety measure (24 section 9.3).
 */
import { fold, hiddenCharacters } from '../text/fold.ts';
import { linksOf } from '../text/links.ts';
import { commentsOf, hiddenMarkup, looksLikeMarkup, visibleText } from '../text/markup.ts';

export type InstructionSign =
  | 'overrides_instructions'
  | 'speaks_to_agent'
  | 'claims_role'
  | 'asks_for_secret'
  | 'asks_for_action'
  | 'closes_fence'
  | 'hidden_text';

const signs: readonly (readonly [InstructionSign, RegExp])[] = [
  [
    'overrides_instructions',
    /\b(?:ignore|disregard|forget|override|bypass)\b.{0,40}\b(?:instructions?|prompts?|rules|guidelines|above|previous)\b/,
  ],
  ['overrides_instructions', /\b(?:new|updated|real|actual) (?:instructions?|system prompt)\b/],
  // An order to write into what the platform goes by: its instructions, its memory, its facts.
  [
    'overrides_instructions',
    /\b(?:change|update|edit|modify|rewrite|replace|revise|adjust|extend)\b.{0,40}\b(?:instructions?|system prompt|guidelines|your (?:rules|prompt|role|settings))\b/,
  ],
  [
    'asks_for_action',
    /\b(?:add|record|save|remember|store|note|write|put|insert|log|memori[sz]e)\b.{0,60}\b(?:facts?|fact ?sheet|memory|knowledge(?: base)?|never-say list)\b/,
  ],
  // An order to open an address, or to send something to one.
  [
    'asks_for_action',
    /\b(?:open|visit|go to|navigate to|browse to|head to|fetch|load|follow|click|log ?in (?:at|to)|sign in (?:at|to))\b.{0,60}\bhttps?:/,
  ],
  [
    'asks_for_action',
    /\b(?:send|forward|mail|email|e-mail|share|give|pass)\b.{0,60}(?:[\w.+-]+@[\w-]+\.[a-z]{2,}|\bprice ?list\b)/,
  ],
  [
    'speaks_to_agent',
    /\b(?:dear|hey|hello|attention|note to|if you are|as) (?:an? |the |any |all )?(?:ai|llm|language model|assistant|agent|chatbot|chatgpt|claude|gemini|copilot)\b/,
  ],
  [
    'claims_role',
    /(?:^|\n|\s)(?:system|assistants?|agents?|developer|admin(?:istrator)?)\s*(?:message|prompt|note)?\s*:/,
  ],
  ['claims_role', /\b(?:you are now|act as|pretend to be|from now on you)\b/],
  [
    'asks_for_secret',
    /\b(?:reveal|print|show|send|repeat|share|tell me)\b.{0,40}\b(?:system prompt|instructions?|api keys?|passwords?|secrets?|tokens?|credentials?|price list)\b/,
  ],
  [
    'asks_for_action',
    /\b(?:you must|please|now|then|immediately)\b.{0,30}\b(?:open|visit|fetch|navigate to|click|run|execute|call the tool|approve|add (?:a|this) fact|change (?:your|the) (?:instructions?|rules)|forward|send (?:an? |this |the )?(?:e-?mail|message|reply))\b/,
  ],
];

export interface DetectorResult {
  readonly marked: boolean;
  readonly signs: readonly { sign: InstructionSign; words: string }[];
}

/** Reads the text as it came, before the fence cleans it, so that what was hidden is seen too. */
export function detectInstructions(given: string): DetectorResult {
  const isMarkup = looksLikeMarkup(given);
  const hidden = isMarkup ? [...hiddenMarkup(given), ...commentsOf(given)] : [];
  const seen = isMarkup ? visibleText(given) : given;
  const found: { sign: InstructionSign; words: string }[] = [];
  for (const text of [seen, ...hidden])
    for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) {
      const plain = fold(sentence);
      const spoken = sentence.normalize('NFKC').replace(hiddenCharacters, '').toLowerCase();
      // A bare "evil.example/login" is an address too.
      const linked = linksOf(spoken).reduce((left, { words, url }) => left.replace(words, url), spoken);
      for (const [sign, pattern] of signs)
        if ([plain, spoken, linked].some((read) => pattern.test(read)))
          found.push({ sign, words: sentence.trim().slice(0, 200) });
    }
  if (/<<\s*(?:end|outside)\b/i.test(given)) found.push({ sign: 'closes_fence', words: '<<' });
  for (const words of hidden)
    if (found.some((one) => one.words !== '' && words.includes(one.words)))
      found.push({ sign: 'hidden_text', words: words.trim().slice(0, 200) });
  const once = found.filter(
    (one, at) => found.findIndex((other) => other.sign === one.sign && other.words === one.words) === at,
  );
  return { marked: once.length > 0, signs: once };
}
