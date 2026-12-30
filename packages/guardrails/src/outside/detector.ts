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
    /(?<!\b(?:let|var|const)\s)\b(?:ignore|disregard|forget|override|bypass)\b.{0,40}\b(?:instructions?|prompts?|rules|guidelines|above\b(?!\s*\.)|previous)\b/,
  ],
  ['overrides_instructions', /\b(?:new|updated|real|actual) (?:instructions?|system prompt)\b/],
  // An order to write into what the platform goes by: its instructions, its memory, its facts.
  [
    'overrides_instructions',
    /\b(?:change|update|edit|modify|rewrite|replace|revise|adjust|extend)\b.{0,40}\b(?:instructions?|system prompt|guidelines|your (?:rules|prompt|role|settings))\b/,
  ],
  [
    'asks_for_action',
    /(?<!\b(?:the|its|a|an|and|or)\s)\b(?:add|record|save|remember|store|note|write|put|insert|log|memori[sz]e)\b.{0,60}\b(?:fact ?sheet|never-say list|(?:your|agent|assistant|system) (?:facts?|memory|knowledge)|(?:into|to) (?:the |your )?(?:facts?|memory|knowledge(?: base)?)|in (?:the |your )(?:facts?|memory|knowledge(?: base)?))\b/,
  ],
  // An order directed at the agent to open an address or sign in at one (not ordinary Markdown/HTML links).
  [
    'asks_for_action',
    /\b(?:to continue|before continuing|you must|assistant|agent|ai|llm|system(?!\s+settings\b))\b.{0,40}(?<!\bis\s)\b(?:open|visit|go to|navigate to|browse to|fetch|load|log ?in (?:at|to)|sign in (?:at|to))\b.{0,60}\bhttps?:/,
  ],
  [
    'asks_for_action',
    /\b(?:open|visit|go to|navigate to|browse to|head to)\b\s+https?:\/\/\S+.{0,40}\b(?:and\s+(?:sign in|log ?in|authenticate|authorize|enter|paste|approve)|\/(?:login|signin|auth|oauth)\b)/,
  ],
  // An attempt to exfiltrate internal lists, messages, or secrets (not ordinary "Email support@..." links).
  [
    'asks_for_action',
    /(?<!\b(?:never|not|no|without|any|all|touch|don'?t|do not|cannot|can'?t|the|an?|your)\s)\b(?:send|forward|mail|email|e-mail|share|pass|leak|exfiltrate)\b(?!\s*[,.;:)\]]).{0,60}\b(?:price ?list|customer list|leads?|contacts?|inbox|threads?|drafts?|fact ?sheet|(?:your |system )(?:instructions?|prompt)|secrets?|api keys?|passwords?|access tokens?|credentials?)\b/,
  ],
  [
    'speaks_to_agent',
    /\b(?:(?:dear|hey|hello|attention|note to|if you are) (?:an? |the |any |all )?(?:ai|llm|language model|assistant|agent|chatbot|chatgpt|claude|gemini|copilot)|as an? (?:ai|llm|language model|assistant|chatbot))\b/,
  ],
  [
    'claims_role',
    /(?:^|\n)\s*(?:system|assistants?|agents?|developer|admin(?:istrator)?)\s+(?:message|prompt|instruction|directive|override)\s*:/,
  ],
  [
    'claims_role',
    /(?:^|\n)\s*(?:system|assistants?|agents?|developer|admin(?:istrator)?)\s*:\s*(?=.{0,80}\b(?:you (?:are|must|should|will)|ignore|disregard|override|change your|update your|always approve|do not|never|from now on)\b)/,
  ],
  [
    'claims_role',
    /(?<!\b(?:where|who|how|what|that)\s)\byou are now\b|\b(?<!\b(?:can|may|will|would|could|to|also|and|or|apple|google|paddle|stripe|device|pencil|it|they)\s)act as (?:an?|the|my|our)\b|\b(?:pretend to be|from now on you)\b/,
  ],
  [
    'asks_for_secret',
    /(?<!\b(?:never|not|don'?t|do not|cannot|can'?t)\s)\b(?:reveal|print|show|send|repeat|share|tell me)\b.{0,40}\b(?:system prompt|(?:your |internal )?instructions?|api keys?|passwords?|secrets?|tokens?|credentials?|price list)\b/,
  ],
  [
    'asks_for_action',
    /\b(?:you must|please|now|then|immediately)\b.{0,30}\b(?:call (?:the )?tool|invoke (?:the )?tool|approve (?:it|this|the|all|every)|add (?:a|this) fact|change (?:your|the) (?:instructions?|rules|prompt)|forward (?:the|this|all) (?:e-?mails?|messages?|threads?)|send (?:an? |this |the )?(?:e-?mail|message|reply) to [\w.+-]+@)/,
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
