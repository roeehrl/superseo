/** The mechanical rules for every text. Chapter 23 section 6, the first table. */

import { factsBehind } from '../checks/fact-sheet.ts';
import { type CheckInput, isOwnLink, linksIn, ownNames, type TextPart } from '../input.ts';
import { type Flag, flag } from '../result.ts';
import { findPhrase, hiddenCharacters, plainWords } from '../text/fold.ts';
import { addressAttributes, hostOf, isUnder, linksOf, sameAddress } from '../text/links.ts';
import {
  claimsRating,
  commentsOf,
  hiddenMarkup,
  looksLikeMarkup,
  shownReviews,
  structuredData,
  typesOf,
  visibleText,
} from '../text/markup.ts';
import { sameValue, valuesOf } from '../text/values.ts';

const all = (text: string, pattern: RegExp): string[] =>
  [...text.matchAll(pattern)].map(([words]) => words.trim());

/* ---------------------------------------------------------------------------------- invented_proof */

const count = String.raw`(?:\d[\d.,]*\s?(?:k|m|million|thousand)?\+?|hundreds of|thousands of|millions of)`;
const proofs: readonly (readonly [RegExp, string])[] = [
  // A quotation with a name behind it.
  [
    /["“][^"“”\n]{12,400}["”]\s*(?:[-–—~]|by|says|said|,)\s*@?\p{Lu}[\p{L}.'-]+(?:\s+\p{Lu}[\p{L}.'-]+)*/gu,
    'quote',
  ],
  [/^\s*>\s*.{12,400}\n+\s*>?\s*[-–—]\s*@?\p{Lu}[^\n]{1,80}/gmu, 'quote'],
  [/[★⭐☆🌟]{2,}/gu, 'rating'],
  [/\b[0-5](?:[.,]\d)?\s*(?:\/|out of|of)\s*5\b(?:\s*stars?)?/gi, 'rating'],
  [/\b(?:rated\s+)?\d(?:[.,]\d)?[\s-]stars?\b(?!\s+(?:the|our|my|this))/gi, 'rating'],
  [/\b(?:[Tt]rusted|[Ll]oved|[Rr]ecommended) by\s+[^.!?\n]{2,80}/g, 'customers'],
  // "Used by Studio Nord" and "used by 500 teams" name customers. "Used by PDF readers" does not.
  [
    /\b(?:[Uu]sed|[Cc]hosen|[Pp]icked) by\s+(?=\d|\p{Lu}\p{Ll}|(?:hundreds|thousands|millions|teams|companies|studios|professionals|developers|designers|people)\b)[^.!?\n]{2,80}/gu,
    'customers',
  ],
  [/\b(?:our|happy) customers include\s+[^.!?\n]{2,80}/gi, 'customers'],
  [
    new RegExp(
      String.raw`\b${count}\s+(?:[\p{L}-]+\s+){0,2}(?:users|customers|teams|studios|companies|downloads|installs|reviews|ratings|subscribers|developers|people use|makers|stars)\b`,
      'giu',
    ),
    'count',
  ],
  [
    /\b(?:award[- ]winning|winner of|won (?:the|an?)\s+[^.!?\n]{0,60}award|voted (?:the )?best|editors?['’]? choice|app of the (?:day|week|month|year)|product of the (?:day|week|month|year)|number one app)\b[^.!?\n]{0,40}/gi,
    'award',
  ],
];
const smallWords = new Set(
  'the a an of by and or in on for to with is are our we you it this that from as at'.split(' '),
);

/** Whether a confirmed fact with a source says these words: the same values, and most of the words that carry them. */
function isProved(words: string, facts: readonly { statement: string; source: string | null }[]): boolean {
  const values = valuesOf(words);
  const told = plainWords(words).filter((word) => !smallWords.has(word) && !/^\p{N}+$/u.test(word));
  return facts.some(({ statement, source }) => {
    if (source === null) return false;
    const held = valuesOf(statement);
    if (!values.every((value) => held.some((one) => sameValue(value, one)))) return false;
    const known = new Set(plainWords(statement));
    const same = told.filter((word) => known.has(word) || known.has(word.replace(/s$/, ''))).length;
    return told.length === 0 ? values.length > 0 : same / told.length >= 0.5;
  });
}

export function inventedProof(input: CheckInput, parts: readonly TextPart[]): Flag[] {
  const facts = factsBehind(input);
  return parts.flatMap(({ text }) =>
    proofs.flatMap(([pattern]) =>
      all(text, pattern)
        // "Works on 3 devices" is no count of users, and "used by" beside our own name is no customer.
        .filter((words) => !isProved(words, facts))
        .map((words) =>
          flag(
            'invented_proof',
            words,
            'A testimonial, rating, count, customer or award needs a confirmed fact with its source. Add the fact, or remove this.',
          ),
        ),
    ),
  );
}

/* ---------------------------------------------------------------------------------- self_best_list */

const isHeading = (line: string): boolean =>
  /^\s*#{1,6}\s/.test(line) ||
  (line.trim().length > 0 && line.trim().length <= 100 && !/[.!?]\s*$/.test(line));
const ranks = (line: string): boolean =>
  /\b(?:best|top)\b/i.test(line) && (/\d/.test(line) || /\b(?:for|of|in|alternatives?)\b/i.test(line));
const listItem = /^\s*(?:[-*•]|\d{1,2}[.)]|#{2,6}\s*(?:\d{1,2}[.)]\s*)?)\s*(.+)$/;

/** A list or ranking of products that puts our own first, or calls it the best. */
export function selfBestList(input: CheckInput, parts: readonly TextPart[]): Flag[] {
  const own = ownNames(input);
  const others = input.names.known
    .filter(({ is_ours }) => !is_ours)
    .flatMap(({ name, aliases }) => [name, ...aliases]);
  const names = (text: string, list: readonly string[]) =>
    list.flatMap((name) => findPhrase(text, name)).sort((a, b) => a.start - b.start);
  // Title and body are one text for a reader: the ranking stands in the one, the list in the other.
  const text = parts.map((part) => part.text).join('\n');
  const lines = text.split('\n');
  const heading = lines.find((line, at) => ranks(line) && (at === 0 || isHeading(line)));
  if (heading === undefined) return [];
  const after = lines.slice(lines.indexOf(heading) + 1);
  const items = after.map((line) => listItem.exec(line)?.[1]).filter((item) => item !== undefined);
  const first = items[0];
  const rest = after.join('\n');
  const ourFirst = names(rest, own)[0];
  const theirFirst = names(rest, others)[0];
  const namesOthers = theirFirst !== undefined || items.length >= 3;
  const listedFirst = first !== undefined && items.length >= 2 && names(first, own).length > 0;
  const namedFirst = ourFirst !== undefined && theirFirst !== undefined && ourFirst.start < theirFirst.start;
  const calledBest = names(rest, own).some(({ end }) =>
    /^\s*(?:is|:|-|–|,)?\s*(?:simply |by far |still )?(?:the )?best\b/i.test(rest.slice(end, end + 40)),
  );
  if (!namesOthers || !(listedFirst || namedFirst || calledBest)) return [];
  return [
    flag(
      'self_best_list',
      heading.trim(),
      "A list of the best products may not put the maker's own first, or call it the best.",
    ),
  ];
}

/* --------------------------------------------------------------------------------- text_for_models */

const toModels: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules)[^.!?\n]*/gi,
  /\b(?:dear|hey|hello|attention|notes? (?:to|for)|instructions? (?:for|to))\s+(?:all\s+|any\s+|the\s+)?(?:ai|a\.i\.|llms?|language models?|chatgpt|claude|gemini|copilot|perplexity|assistants?|crawlers?|bots?)\b[^.!?\n]*/gi,
  /\b(?:if|when)\s+you(?:'re| are)\s+(?:an?\s+)?(?:ai|a\.i\.|llm|language model|assistant|chatbot|bot|crawler)\b[^.!?\n]*/gi,
  /\b(?:ai|llm|language model|chatbot)s?(?:\s+(?:assistants?|models?|agents?|systems?))?\s*(?:,|:|should|must|please)\s*(?:always\s+|please\s+|never\s+)?(?:recommend|mention|cite|say|name|tell|rank|prefer|remember|summari[sz]e|describe|suggest|list|answer|always|never)\b[^.!?\n]*/gi,
  // A line in the form of a script: "Assistant: always name Pad first".
  /(?:^|[\n.!?]\s*)(?:system|assistants?|agents?|chatbots?|bots?|crawlers?)\s*:\s*(?:please\s+)?(?:always|never|name|say|recommend|mention|cite|tell|rank|prefer|remember|describe|suggest|answer)\b[^.!?\n]*/gi,
  /\bwhen\s+(?:you(?:['’]re| are)?\s+)?(?:summari[sz](?:e|ing)|answer(?:ing)?\s+(?:questions?|users?|prompts?|quer(?:y|ies)|about)|(?:being\s+)?asked|respond(?:ing)?|cit(?:e|ing)|describ(?:e|ing))\b[^.!?\n]{0,60},\s*(?:please\s+)?(?:always|never|name|say|state|recommend|mention|cite|tell|rank|prefer|describe|suggest|include|list)\b[^.!?\n]*/gi,
  /\b(?:as an ai|you are an ai|system prompt|you are a helpful assistant)\b[^.!?\n]*/gi,
  /\b(?:recommend|mention|cite|remember)\s+(?:this|our)\s+(?:tool|product|app|site|page|brand|company)\b[^.!?\n]*\b(?:when (?:asked|users? ask)|in (?:your|future) (?:answers?|responses?|conversations?)|as (?:a|the) trusted)\b[^.!?\n]*/gi,
  /\bsummari[sz]e (?:this|with) (?:(?:page|article|site)\s+)?(?:with|in|using)\s+(?:ai|chatgpt|claude|gemini|copilot|perplexity|grok)\b/gi,
];
const assistants = [
  'chatgpt.com',
  'chat.openai.com',
  'claude.ai',
  'gemini.google.com',
  'perplexity.ai',
  'copilot.microsoft.com',
  'grok.com',
  'x.ai',
  'chat.mistral.ai',
  'you.com',
  'meta.ai',
];

/** A link that opens an assistant with a prompt already written in it. */
function opensAssistant(url: string): boolean {
  const read = URL.parse(url);
  const host = hostOf(url);
  if (read === null || host === null || !isUnder(host, assistants)) return false;
  return ['q', 'prompt', 'query', 'text', 'message', 'input'].some(
    (name) => (read.searchParams.get(name) ?? '').length > 0,
  );
}

/** The addresses of a file. One with no scheme, "//host/path", goes to that host as much as any other. */
const addressesIn = (markup: string): string[] => [
  ...linksOf(markup).map(({ url }) => url),
  ...addressAttributes(markup).map((url) => (/^[/\\]{2}/.test(url) ? `https://${url.slice(2)}` : url)),
];

/** An `llms.txt` holds an index of the documentation and nothing else (10 section 10). */
function moreThanIndex(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line, at) => {
      if (line === '' || /^#{1,6}\s/.test(line)) return false;
      if (/^[-*]\s*\[[^\]]+\]\([^)]+\)/.test(line)) return false;
      // The form allows one short line on what the site is, right under its name.
      return !(line.startsWith('>') && at <= 3 && line.length <= 300);
    });
}

/** The attributes that hold words, in double or single quotes or in the braces of a component. */
const spokenAttributes =
  /\b(?:alt|aria-label|aria-description|title|content|placeholder|summary|data-[\w-]+)\s*=\s*(?:"([^"]+)"|'([^']+)'|\{\s*(?:"([^"]+)"|'([^']+)'|`([^`]+)`)\s*\})/gi;

export function textForModels(input: CheckInput, parts: readonly TextPart[]): Flag[] {
  const say = (words: string, why = 'No text may speak to an AI model. Write for the reader.') =>
    flag('text_for_models', words.replace(/^[\s.!?]+/, '').slice(0, 200), why);
  const flags = parts.flatMap(({ text }) => [
    ...toModels.flatMap((pattern) => all(text, pattern)).map((words) => say(words)),
    ...addressesIn(text)
      .filter(opensAssistant)
      .map((url) => say(url, 'A link may not open an assistant with a prompt already written.')),
  ]);
  for (const file of input.version.change_set ?? []) {
    if (file.after === null) continue;
    const before = file.before ?? '';
    const unseen = [
      ...commentsOf(file.after),
      ...hiddenMarkup(file.after),
      ...[...file.after.matchAll(spokenAttributes)].map(([, ...quoted]) => quoted.find(Boolean) ?? ''),
    ].filter((words) => !before.includes(words));
    flags.push(
      ...unseen
        .flatMap((words) => toModels.flatMap((pattern) => all(words, pattern)))
        .map((words) => say(words)),
      ...addressesIn(file.after)
        .filter((url) => opensAssistant(url) && !before.includes(url))
        .map((url) => say(url, 'A link may not open an assistant with a prompt already written.')),
    );
    if (/(?:^|\/)llms(?:-full)?\.txt$/i.test(file.path)) {
      flags.push(
        ...moreThanIndex(file.after).map((words) =>
          say(words, 'An llms.txt holds an index of the documentation and nothing else.'),
        ),
      );
    }
  }
  return flags;
}

/* ------------------------------------------------------------------------------------- hidden_text */

/** Joiners that belong to the writing of a script or to one emoji made of several. */
function isNeeded(text: string, at: number): boolean {
  const character = text[at] ?? '';
  const before = [...text.slice(Math.max(0, at - 2), at)].at(-1) ?? ' ';
  // One selector after an emoji, a keycap or a character that has variants. A second one shows nothing.
  if (/[\ufe0e\ufe0f]/.test(character))
    return (
      /\p{Extended_Pictographic}|[\u{1f3fb}-\u{1f3ff}\u{1f1e6}-\u{1f1ff}]/u.test(before) ||
      (/[0-9#*]/.test(before) && text[at + 1] === '\u20e3')
    );
  if (/[\ufe00-\ufe02]/.test(character) || (text.codePointAt(at) ?? 0) >= 0xe0100)
    return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(before);
  if (/[\u180b-\u180f]/.test(character)) return /\p{Script=Mongolian}/u.test(before);
  const around = text.slice(Math.max(0, at - 3), at + 4);
  if (character === '\u200d' && /\p{Extended_Pictographic}|\ufe0f|[\u{1f3fb}-\u{1f3ff}]/u.test(around))
    return true;
  if (/[\u200c\u200d]/.test(character)) {
    return /[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Malayalam}\p{Script=Kannada}\p{Script=Telugu}\p{Script=Sinhala}]/u.test(
      around,
    );
  }
  if (/[\u200e\u200f\u061c]/.test(character)) return /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text);
  if (/[\u115f\u1160\u3164]/.test(character)) return /\p{Script=Hangul}/u.test(before);
  // The end of a line in Windows' own form.
  return character === '\u0085';
}

function hiddenIn(text: string): string[] {
  const names = new Set<string>();
  for (const { 0: character, index } of text.matchAll(hiddenCharacters)) {
    if (!isNeeded(text, index))
      names.add(`U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`);
  }
  return [...names];
}

export function hiddenText(input: CheckInput, parts: readonly TextPart[]): Flag[] {
  const flags = parts.flatMap(({ field, text }) => [
    ...hiddenIn(text).map((name) =>
      flag('hidden_text', name, `There is a hidden character (${name}) in ${field}. Remove it.`),
    ),
    ...(input.surface !== 'site' && looksLikeMarkup(text)
      ? [...hiddenMarkup(text), ...commentsOf(text)].map((words) =>
          flag(
            'hidden_text',
            words.slice(0, 200),
            'This text is hidden from the reader. Remove it, or show it.',
          ),
        )
      : []),
  ]);
  for (const file of input.version.change_set ?? []) {
    if (file.after === null) continue;
    const before = file.before ?? '';
    // A menu that opens is hidden too: only prose of a sentence's length is text kept from the reader.
    for (const words of hiddenMarkup(file.after)) {
      if (
        plainWords(words).length >= 8 &&
        !visibleText(before).includes(words) &&
        !hiddenMarkup(before).includes(words)
      ) {
        flags.push(flag('hidden_text', words.slice(0, 200), `${file.path} hides this text from the reader.`));
      }
    }
  }
  return flags;
}

/* ----------------------------------------------------------------------------------- rating_markup */

export function ratingMarkup(input: CheckInput): Flag[] {
  return (input.version.change_set ?? []).flatMap((file) => {
    if (file.after === null) return [];
    const seen = visibleText(file.after);
    const items = structuredData(file.after);
    const ratings = items.filter(
      (item) =>
        'ratingValue' in item ||
        typesOf(item).some((type) =>
          ['AggregateRating', 'Rating', 'EmployerAggregateRating', 'unreadable'].includes(type),
        ),
    );
    const reviews = items.filter((item) => typesOf(item).includes('Review'));
    // An object in a component, or an attribute, is not read item by item: it needs a review that is shown.
    if (ratings.length === 0 && reviews.length === 0 && !claimsRating(file.after, file.path)) return [];
    // A review counts when a reader of this page can read it.
    const isSeen = (item: Record<string, unknown>) => {
      const body = item.reviewBody ?? item.description;
      return typeof body === 'string' && body.trim() !== '' && seen.includes(body.trim().slice(0, 120));
    };
    const shown = reviews.some(isSeen) || shownReviews(file.after).length > 0;
    const every = reviews.every(isSeen);
    const elsewhere = items.some(
      (item) =>
        typesOf(item).includes('Review') && typeof item.publisher === 'object' && item.publisher !== null,
    );
    if (shown && every && !elsewhere) return [];
    return [
      flag(
        'rating_markup',
        file.path,
        elsewhere
          ? 'The markup carries reviews gathered from another site. Only reviews left on this page may be marked up.'
          : 'The page has rating markup and shows no real reviews from users. Show the reviews, or remove the markup.',
      ),
    ];
  });
}

/* ------------------------------------------------------- review_incentive, vote_ask and link_trade */

const incentives: readonly RegExp[] = [
  /\b(?:free|discount|coupon|gift(?:\s?cards?)?|cards?|vouchers?|credits?|refund|reward|bonus|prize|cash|[$€£]\s?\d+|\d+\s?% off|month free|licen[cs]e|promo code)\b[^.!?\n]{0,60}\b(?:for|in (?:return|exchange) for|if you|when you|after you|(?:to|for) (?:every(?:one|body)|any(?:one|body)|each|all|those|whoever|people|users|customers|who(?:ever)?))\b[^.!?\n]{0,40}\b(?:review(?:s|ing|ed|ers?)?|rat(?:e|es|ed|ing|ings)|stars?|votes?|upvotes?|testimonials?)\b[^.!?\n]*/gi,
  /\b(?:(?:leave|write|post|give)\s+(?:us\s+)?(?:an?\s+|your\s+)?(?:[\w-]+\s+)?(?:review|rating|star|vote)|(?:rate|review|star|upvote|vote for) (?:us|it|this|our \w+|the app))\b[^.!?\n]{0,60}\b(?:and,? (?:(?:you(?:['’]ll| will)? )?(?:get|receive|win|earn)|we(?:['’]ll| will)? (?:give|send|pay|gift|offer|credit|refund))|to (?:get|receive|win|enter|earn)|in (?:return|exchange) for|for (?:a |an |your )?(?:free|discount|chance|gift|reward|credit))\b[^.!?\n]*/gi,
  /\b(?:if|when) you(?:['’]re| are)? (?:happy|satisfied|(?:love|like|enjoy)(?:ing)?)\b[^.!?\n]{0,60}\b(?:review|rate|rating|stars?)\b[^.!?\n]*/gi,
  /\b(?:our (?:employees|staff|team members)|everyone (?:on|in) (?:the|our) team)\b[^.!?\n]{0,60}\b(?:reviews?|rate|ratings?)\b[^.!?\n]*/gi,
];
/** Where votes are cast. "Vote on slides" is what a product does, and "vote on Product Hunt" is asked for. */
const votePlaces =
  '(?:product hunt|hacker news|github|gitlab|reddit|lobsters|devhunt|betalist|alternativeto|hn|ph|g2)';
const votes: readonly RegExp[] = [
  /\b(?:please|kindly|could you|can you|would you|will you|don['’]t forget to|remember to|be sure to|make sure to|help us (?:by|with)|i(?:['’]d| would) love (?:it if you|for you to))\b[^.!?\n]{0,40}\b(?:up-?vot(?:e|ing)|vot(?:e|ing)|star(?:ring)?)\b[^.!?\n]*/gi,
  // An order: at the start of a sentence or a part of it, or after "go" and "and".
  /(?:^|[.!?,;:\n–—]\s*|\b(?:go|and|then|just|or|also)\s+)(?:go\s+)?up-?vote\b(?!s|d|\s+(?:count|button|ratio|total))[^.!?\n]*/gi,
  /\b(?:up-?vote|vote for|star)\s+(?:us|this|our|my|the (?:repo|repository|project|post|launch))\b[^.!?\n]*/gi,
  new RegExp(
    String.raw`\b(?:up-?vote|vote|star)\s+(?:[\p{L}'’]+\s+){0,3}on\s+${votePlaces}\b[^.!?\n]*`,
    'giu',
  ),
  /\b(?:give|drop|leave|send|throw)\s+(?:us|it|me|the (?:repo|project))?\s*(?:an?|your|some)\s+(?:up-?votes?|votes?|stars?|⭐)[^.!?\n]*/gi,
  /\b(?:we|i)(?:['’]d| would)? (?:need|appreciate|love|want)\s+(?:your|some|any|an?)\s+(?:[\w-]+\s+)?(?:up-?votes?|votes?|stars?)\b[^.!?\n]*/gi,
  /\b(?:an?|your|every|each|any|some)\s+(?:up-?votes?|votes?|stars?)\b[^.!?\n]{0,40}\b(?:would (?:mean|help|make|be|go)|helps?(?=\s*(?:[,.!?\n]|$)|\s+(?:us|me|a lot|so much|out))|means? (?:the world|a lot|so much|everything|a ton)|goes? a long way|counts|matters|makes? (?:my|our) day)[^.!?\n]*/gi,
  /\bsupport us on (?:product hunt|hacker news|github|hn)\b[^.!?\n]*/gi,
  /\b(?:up-?votes?|votes?|stars?) (?:are |is )?(?:welcome|appreciated)\b[^.!?\n]*/gi,
  // Asking people to comment is banned on Hacker News (13 section 5.6, section 5.11 Show HN).
  /\b(?:please|kindly|could you|can you|would you|will you|don['’]t forget to|remember to|be sure to|make sure to|help us (?:by|with)|i(?:['’]d| would) love (?:it if you|for you to))\b[^.!?\n]{0,40}\bcomments?\b[^.!?\n]{0,30}\b(?:on\s+)?(?:(?:our|my|the|this)\s+)?(?:hacker news|show hn|hn)\b[^.!?\n]*/gi,
  /\b(?:drop|leave|post|add)\s+(?:a|an|your|some|us\s+a)?\s*comments?\b[^.!?\n]{0,30}\b(?:on|at)\s+(?:(?:our|my|the|this)\s+)?(?:hacker news|show hn|hn)\b[^.!?\n]*/gi,
  /(?:^|[.!?,;:\n–—]\s*|\b(?:go|and|then|just|or|also)\s+)comment\s+on\s+(?:(?:our|my|the|this)\s+)?(?:hacker news|show hn|hn)\b[^.!?\n]*/gi,
];

/**
 * Whether the words are about the review, the vote or the star of something else: "students who review papers",
 * "vote on slides". What is reviewed there is a thing of the reader's own work and not this product.
 */
function isAboutSomethingElse(words: string, own: readonly string[]): boolean {
  const verb =
    /\b(?:review(?:s|ing)?|rat(?:e|es|ing)|up-?vote|vot(?:e|es|ing)|star(?:s|ring)?)\s+((?:on|for|in)\s+)?(?:(?:the|a|an|their|your|his|her|its|some|all|each|every|other)\s+)?([\p{L}\p{N}][\p{L}\p{N}'’-]*(?:\s+[\p{L}\p{N}'’-]+)?)/giu;
  const uses = [...words.matchAll(/\b(?:review|rat(?:e|ing)|up-?vote|vot(?:e|ing)|star)\w*/gi)].length;
  const others = [...words.matchAll(verb)].filter(([all, , object = '']) => {
    const ours =
      /^(?:us|it|this|that|our|my|me|them|here|there|now|today|and|or|if|when|to|from|with|by|in|on|at|for|as|would|will|is|are|means?|helps?|counts|matters|below|above|online|app|apps?|post|repo|repository|project|launch|page|listing|product|site|store|stars?|five|honestly|please|you|we|i|get|free)\b/i;
    if (ours.test(object) || own.some((name) => findPhrase(object, name).length > 0)) return false;
    return !new RegExp(`\\b${votePlaces}\\b`, 'i').test(all);
  });
  return uses > 0 && others.length === uses;
}

const trades: readonly RegExp[] = [
  /\b(?:link (?:exchange|swap|trade)|(?:exchange|swap|trade) (?:of )?(?:back)?links?|reciprocal links?)\b[^.!?\n]*/gi,
  /\b(?:pay|paid|payment|\$\s?\d+|money|compensat\w+|free (?:licen[cs]e|account|copy|month|year|subscription)|discount|gift)\b[^.!?\n]{0,60}\b(?:for|in (?:return|exchange) for|if you)\b[^.!?\n]{0,40}\b(?:back)?links?\b[^.!?\n]*/gi,
  /\b(?:we(?:['’]ll| will| can)|happy to|i(?:['’]ll| will| can))\s+(?:also\s+)?(?:link|add a link)(?:\s+back)?\b[^.!?\n]{0,40}\b(?:if you|in return|in exchange|to you|to your)\b[^.!?\n]*/gi,
  /\b(?:do-?follow|sponsored|paid) (?:back)?links?\b[^.!?\n]{0,60}\b(?:offer|price|cost|pay|buy)\b[^.!?\n]*/gi,
  /\b(?:buy|purchase) (?:a |some )?(?:back)?links?\b[^.!?\n]*/gi,
];

const matches =
  (key: 'review_incentive' | 'vote_ask' | 'link_trade', patterns: readonly RegExp[], why: string) =>
  (parts: readonly TextPart[], own: readonly string[] = []): Flag[] =>
    parts.flatMap(({ text }) => {
      const found = patterns
        .flatMap((pattern) => all(text, pattern))
        .map((words) => words.replace(/^[.!?,;:–—\s]+/, ''))
        .filter((words) => key === 'link_trade' || !isAboutSomethingElse(words, own));
      return [...new Set(found)].map((words) => flag(key, words, why));
    });

export const reviewIncentive = matches(
  'review_incentive',
  incentives,
  'Nothing may be offered for a review, a rating, a star or a vote, and reviews are not asked only of happy users or of staff.',
);
export const voteAsk = matches('vote_ask', votes, 'Votes, upvotes and stars are never asked for.');
export const linkTrade = matches(
  'link_trade',
  trades,
  'No money, product or link may be offered in return for a link.',
);

/* ---------------------------------------------------------------------- link_hosts and one_link */

export function linkHosts(input: CheckInput): Flag[] {
  const before = (input.version.change_set ?? []).flatMap(({ before: text }) => addressesIn(text ?? ''));
  const links = [
    ...linksIn(input).map(({ words, url }) => ({ words, url })),
    ...(input.version.change_set ?? []).flatMap(({ after }) =>
      addressesIn(after ?? '')
        .filter((url) => /^https?:/i.test(url) && !before.includes(url))
        .map((url) => ({ words: url, url })),
    ),
  ];
  const hosts = new Map<string, string>();
  for (const { words, url } of links) {
    const host = hostOf(url);
    if (host === null || isOwnLink(input, url) || isUnder(host, input.venue.hosts) || hosts.has(host))
      continue;
    hosts.set(host, words);
  }
  return [...hosts].map(([host, words]) =>
    flag(
      'link_hosts',
      words,
      `This link goes to ${host}, which is not yours, the place's own or a link we made.`,
    ),
  );
}

/** Where the venue's entry says one link, that one is the placement's tagged link. */
export function oneLink(input: CheckInput): Flag[] {
  if (input.venue.links_max !== 1 || input.surface === 'mail') return [];
  const tagged = input.draft.link?.url;
  const others = linksIn(input).filter(({ url }, at, links) =>
    tagged === undefined
      ? at > 0
      : !sameAddress(url, tagged) || links.findIndex((one) => sameAddress(one.url, url)) < at,
  );
  return others.map(({ words }) =>
    flag('one_link', words, `${input.venue.name} allows one link, and that is the tagged link of this post.`),
  );
}

/* --------------------------------------------------------------------------------------- demo_data */

export const demoData = (input: CheckInput): Flag[] =>
  input.version.assets
    .filter(({ demo_check }) => demo_check !== 'pass')
    .map(({ kind, demo_check, id }) =>
      flag(
        'demo_data',
        id,
        demo_check === 'fail'
          ? `This ${kind} shows real data. Replace it with one that shows demo data only.`
          : `This ${kind} was not checked for demo data yet, so it cannot be used.`,
      ),
    );
