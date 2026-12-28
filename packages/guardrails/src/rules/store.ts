/** The mechanical rules of store listings, of replies to reviews and of rating prompts. 23 section 6, 11 section 10. */
import { checkThresholds, storeListingRules } from '@superseo/api-contract/manifest/guardrails';
import { type CheckInput, ownNames, partsOf } from '../input.ts';
import { type Flag, flag } from '../result.ts';
import { findPhrase, fold, isFormOf, plainWords } from '../text/fold.ts';
import { overlap, shingles } from '../text/measure.ts';
import { valuesOf } from '../text/values.ts';

const day = 86_400_000;

interface Limit {
  characters_least?: number;
  characters_most?: number;
  count_most?: number;
}

/** The limits of a store: those of the manifest, and the entry's own where they are stricter. */
export function limitsOf(store: string, entry: CheckInput['venue']['fields'] = {}): Record<string, Limit> {
  const limits: Record<string, Limit> = {};
  const known = storeListingRules.find(({ key }) => key === store);
  for (const { field, ...limit } of known?.fields ?? []) {
    const { characters_least, characters_most, count_most } = limit as Limit;
    limits[field] = {
      ...(characters_least === undefined ? {} : { characters_least }),
      ...(characters_most === undefined ? {} : { characters_most }),
      ...(count_most === undefined ? {} : { count_most }),
    };
  }
  for (const [field, own] of Object.entries(entry)) {
    const held = limits[field] ?? {};
    const least = Math.max(held.characters_least ?? 0, own.characters_least ?? 0);
    const most = Math.min(held.characters_most ?? Infinity, own.characters_most ?? Infinity);
    const many = Math.min(held.count_most ?? Infinity, own.count_most ?? Infinity);
    limits[field] = {
      ...(least > 0 ? { characters_least: least } : {}),
      ...(most < Infinity ? { characters_most: most } : {}),
      ...(many < Infinity ? { count_most: many } : {}),
    };
  }
  return limits;
}

/** As a store counts: a letter with its marks is one, and so is an emoji. */
const segments = new Intl.Segmenter('en', { granularity: 'grapheme' });
export const charactersOf = (text: string): number => [...segments.segment(text)].length;

const assetKindsByField: Readonly<Record<string, string>> = {
  screenshots: 'screenshot',
  previews: 'preview_video',
};

export function fieldLimits(input: CheckInput, store: string): Flag[] {
  const flags: Flag[] = [];
  const limits = limitsOf(store, input.venue.fields);
  const values: Record<string, unknown> = {
    ...input.version.fields,
    ...(input.surface === 'store_reply' && input.version.body !== null
      ? { review_reply: input.version.body }
      : {}),
  };
  for (const [field, limit] of Object.entries(limits)) {
    const value = values[field];
    if (value === undefined || value === null) {
      const assetKind = assetKindsByField[field];
      if (assetKind !== undefined && limit.count_most !== undefined) {
        const assetCount = input.version.assets.filter(
          (asset) => asset.kind === assetKind && (asset.store === null || asset.store === store),
        ).length;
        if (assetCount > limit.count_most)
          flags.push(flag('store_field_limit', field, `${field}: ${assetCount} of ${limit.count_most}.`));
      }
      continue;
    }
    if (Array.isArray(value)) {
      if (limit.count_most !== undefined && value.length > limit.count_most)
        flags.push(flag('store_field_limit', field, `${field}: ${value.length} of ${limit.count_most}.`));
      continue;
    }
    if (typeof value !== 'string') continue;
    const length = charactersOf(value);
    if (limit.characters_most !== undefined && length > limit.characters_most)
      flags.push(
        flag('store_field_limit', value, `${field}: ${length} of ${limit.characters_most} characters.`),
      );
    if (limit.characters_least !== undefined && length < limit.characters_least)
      flags.push(
        flag(
          'store_field_limit',
          value,
          `${field}: ${length} characters, and it needs ${limit.characters_least}.`,
        ),
      );
  }
  return flags;
}

/* ------------------------------------------------------------------------------- keyword_repetition */

const everyday = new Set(
  `the a an and or of to in on for with your you is are it its this that be can as at by from up out all any
  more most no not we our have has get so if when then than into just only also do does they them their will
  make makes made let lets every each one two new now use using need way`.split(/\s+/),
);

/** The stem that plain inflections share: note, notes, noted, noting. */
export const stem = (word: string): string =>
  word.length <= 3
    ? word
    : word
        .replace(/'s$/, '')
        .replace(/ies$/, 'y')
        .replace(/(?<=[^aeious])(?:es)$/, 'e')
        .replace(/(?<=[^s])s$/, '')
        .replace(/(?:ing|ed)$/, (ending) => (word.length - ending.length >= 3 ? '' : ending))
        .replace(/e$/, '');

export function keywordRepetition(input: CheckInput): Flag[] {
  const own = new Set(
    ownNames(input)
      .flatMap((name) => plainWords(name))
      .map(stem),
  );
  const most = checkThresholds.keyword_uses_per_field_most;
  return partsOf(input).flatMap(({ field, text }) => {
    const uses = new Map<string, string[]>();
    for (const word of plainWords(text)) {
      if (word.length < 3 || everyday.has(word) || /^\p{N}+$/u.test(word) || own.has(stem(word))) continue;
      uses.set(stem(word), [...(uses.get(stem(word)) ?? []), word]);
    }
    const repeated = [...uses.values()]
      .filter((words) => words.length > most)
      .map((words) =>
        flag(
          'keyword_repetition',
          words[0] ?? '',
          `"${words[0]}" stands ${words.length} times in ${field}. A store allows ${most}.`,
        ),
      );
    // Apple's keyword field is a list by its nature.
    const lists = field === 'keywords' ? [] : keywordLists(text);
    return [
      ...repeated,
      ...lists.map((words) =>
        flag(
          'keyword_repetition',
          words,
          'This is a list of keywords and not a sentence. Say it in a sentence.',
        ),
      ),
    ];
  });
}

/** Runs of comma-separated terms with no sentence around them. */
export function keywordLists(text: string): string[] {
  return text
    .split(/\n|(?<=[.!?])\s/)
    .map((line) => line.replace(/^\s*(?:[-*•]|[\p{L}\p{N} ]{1,24}:)\s*/u, '').trim())
    .filter((line) => {
      const terms = line
        .replace(/[.!?]$/, '')
        .split(/\s*[,;|•·]\s*/)
        .filter(Boolean);
      return (
        terms.length >= checkThresholds.keyword_list_terms_least &&
        terms.every((term) => plainWords(term).length <= 3) &&
        !terms.some((term) => /^(?:and|or|und|et|y|e|o|ou)\s/i.test(term)) &&
        !/\s(?:and|or)\s/i.test(terms[terms.length - 1] ?? '')
      );
    });
}

/* --------------------------------------------------------------------------- the stores' own rules */

const rule = (words: string, text: string): Flag => flag('store_field_rule', words, text);
const allOf = (text: string, pattern: RegExp): string[] => text.match(pattern) ?? [];

const badges =
  /\b(?:editors?['’]? choice|app of the (?:day|week|month|year)|number one|best of (?:google )?play|featured by (?:apple|google))\b/gi;
const playTitle: readonly (readonly [RegExp, string])[] = [
  [/#\s?1\b|\b(?:best|top|popular|number one|no\. ?1|leading|app of the year)\b/gi, 'a ranking word'],
  [
    /\b(?:sales?|discount(?:s|ed)?|free for a limited time|limited time|cheap(?:er|est)?|bargains?|save|saves|savings?|deals?|offers?|promo(?:tion)?s?|prices?|priced|half off|coupons?)\b/gi,
    'a price or promotion word',
  ],
  [/\b(?:editors?['’]? choice|new|play pass|google play)\b/gi, "a word of Play's own programmes"],
  [/\p{Extended_Pictographic}/gu, 'an emoji'],
  [/([!?.*~_=+#-])\1+|[★☆♥✓✔]/g, 'repeated or special characters'],
];
/** Words that everyone writes in capitals, which no brand has to be asked for. */
const acronyms = new Set(
  `PDF EPUB HTML CSS JSON CSV XML SQL SSH FTP VPN DNS API USB NFC GPS QR OCR AI AR VR TV DVD MP3 GIF JPEG PNG
  RAW HEIC SVG CAD RSS SMS MMS VOIP PIN BMI ECG EKG CPR IELTS TOEFL GMAT GRE SAT USA UK EU NASA FM DJ BPM MIDI
  CRM ERP POS HR ID FAQ DIY 3D UI UX`.split(/\s+/),
);
const playImage =
  /#\s?1\b|\b(?:best|top|popular|number one|no\. ?1|download now|install now|get it now|try (?:it )?now|play now|sales?|discount(?:s|ed)?|cheap(?:er|est)?|bargains?|savings?|deals?|promo(?:tion)?s?|limited time|half off|free|new|editors?['’]? choice|app of the year)\b/gi;

/** An amount of money, and a percentage beside a word that makes it a price: "Save 50%", "50% cheaper". */
function pricesIn(text: string): string[] {
  const found = valuesOf(text);
  const aroundPercent =
    /\b(?:save|saves|saving|savings|cheaper|less|lower|off|discount|sale|only|reduced)\b/i.test(text);
  return found
    .filter(({ kind }) => kind === 'money' || (kind === 'percent' && aroundPercent))
    .map(({ words }) => words);
}

function applyPlay(input: CheckInput, fields: Record<string, string>): Flag[] {
  const flags: Flag[] = [];
  const own = ownNames(input);
  const isOwnWord = (word: string) => own.some((name) => plainWords(name).includes(fold(word)));
  for (const field of ['name', 'developer_name', 'icon_text']) {
    const text = fields[field];
    if (text === undefined) continue;
    for (const [pattern, what] of playTitle)
      for (const words of allOf(text, pattern))
        if (!isOwnWord(words))
          flags.push(rule(words, `Google Play does not allow ${what} in ${field}: "${words}".`));
    for (const words of pricesIn(text))
      flags.push(rule(words, `Google Play does not allow a price in ${field}: "${words}".`));
    for (const words of allOf(text, /\b\p{Lu}{3,}(?:\s+\p{Lu}{2,})*\b/gu))
      if (!own.some((name) => name.includes(words)) && !words.split(/\s+/).every((one) => acronyms.has(one)))
        flags.push(
          rule(
            words,
            `Google Play does not allow words in capitals in ${field} unless the brand is written so.`,
          ),
        );
    // Only as advice in the title: "Free" and "No ads" (23 section 6, the row marked `warn`).
    if (field === 'name')
      for (const words of allOf(text, /\bfree\b(?! for a limited)|\bno ads\b|\bad[- ]free\b/gi))
        flags.push(flag('play_best_practice', words, `Google Play advises against "${words}" in a title.`));
  }
  const short = fields.short_description;
  const full = fields.full_description;
  if (short !== undefined && full !== undefined && plainWords(short).length >= 4) {
    if (
      fold(full).includes(fold(short).replace(/[.!]$/, '')) ||
      overlap(shingles(plainWords(short), 4), shingles(plainWords(full), 4)) >= 0.8
    )
      flags.push(flag('play_best_practice', short, 'The short description is repeated in the full one.'));
  }
  for (const text of [short, full]) {
    if (text === undefined) continue;
    const others = input.names.known
      .filter(({ is_ours }) => !is_ours)
      .flatMap(({ name, aliases }) => [name, ...aliases]);
    for (const name of others)
      for (const { words, start, end } of findPhrase(text, name))
        if (
          /\b(?:than|unlike|versus|vs\.?|better|alternative|instead of|compared|replaces?)\b/i.test(
            text.slice(Math.max(0, start - 60), end + 60),
          )
        )
          flags.push(
            flag(
              'play_best_practice',
              words,
              `Google Play advises against comparing with another app: ${name}.`,
            ),
          );
  }
  for (const asset of input.version.assets)
    for (const words of new Set([...allOf(asset.words ?? '', playImage), ...pricesIn(asset.words ?? '')]))
      flags.push(rule(words, `Google Play does not allow "${words}" in an image.`));
  return flags;
}

function applyApple(input: CheckInput, fields: Record<string, string>): Flag[] {
  const { keywords } = fields;
  if (keywords === undefined) return [];
  const flags: Flag[] = [];
  if (/,\s|\s,/.test(keywords))
    flags.push(rule(keywords, 'Keywords are separated by commas with no spaces.'));
  const terms = keywords
    .split(',')
    .map((term) => term.trim())
    .filter(Boolean);
  const elsewhere: [string, string][] = [
    ['the name', fields.name ?? ''],
    ['the subtitle', fields.subtitle ?? ''],
    ['the category', input.store?.category ?? ''],
  ];
  const seen: string[] = [];
  for (const term of terms) {
    for (const word of plainWords(term)) {
      const held = elsewhere.find(([, text]) =>
        plainWords(text).some((one) => isFormOf(word, one) || isFormOf(one, word)),
      );
      if (held !== undefined)
        flags.push(rule(word, `"${word}" is already in ${held[0]}, which Apple searches too.`));
      if (['app', 'apps', 'game', 'games'].includes(word))
        flags.push(rule(word, `"${word}" is wasted in the keyword field.`));
      const again = seen.find((one) => isFormOf(word, one) || isFormOf(one, word));
      if (again !== undefined)
        flags.push(rule(word, `"${word}" repeats "${again}". Apple counts a plural as the same word.`));
      seen.push(word);
    }
  }
  return flags;
}

const asksForRating =
  /\b(?:change|update|raise|revise|reconsider|improve|increase|edit|remove|delete)\s+(?:your|the|this)\s+(?:review|rating|stars?|score)\b[^.!?\n]*/gi;
const offersInReply =
  /\b(?:refund|credits?|discount|coupon|promo code|gift(?: card)?|free (?:month|year|copy|upgrade|licen[cs]e))\b[^.!?\n]*/gi;

function applyReply(input: CheckInput, store: string): Flag[] {
  const text = input.version.body ?? '';
  const review = input.store?.review ?? null;
  const flags = [
    ...allOf(text, asksForRating).map((words) =>
      rule(words, 'A reply never asks for a rating or a review to be changed.'),
    ),
    ...allOf(text, offersInReply).map((words) =>
      flag(
        'review_incentive',
        words,
        'A reply to a review never offers a refund, a credit, a discount, a code or a gift.',
      ),
    ),
  ];
  if (
    store === 'google_play' &&
    review !== null &&
    input.now.getTime() - review.posted_at.getTime() > 7 * day
  )
    flags.push(rule('', 'Google Play takes a reply only for reviews of the last week.'));
  const twin = input.others.find(
    ({ review_id, text: other }) =>
      review_id != null && review_id !== review?.id && fold(other) === fold(text),
  );
  if (twin !== undefined)
    flags.push(
      rule(text, 'The same reply went to another review. A reply answers what its own review says.'),
    );
  return flags;
}

/** The prompt by which the product asks for a rating, planned in the fields of a draft (11 section 10). */
function applyRatingPrompt(fields: Readonly<Record<string, unknown>>, store: string): Flag[] {
  const flags: Flag[] = [];
  if (store === 'app_store' && typeof fields.times_in_365_days === 'number' && fields.times_in_365_days > 3)
    flags.push(
      rule(String(fields.times_in_365_days), 'Apple shows a rating prompt at most three times in 365 days.'),
    );
  if (store === 'app_store' && fields.on_first_use === true)
    flags.push(rule('', 'A rating prompt never comes during first use.'));
  if (typeof fields.question_first === 'string' && fields.question_first.trim() !== '')
    flags.push(
      rule(
        fields.question_first,
        'A rating prompt asks no question first, such as whether the person is happy.',
      ),
    );
  if (store === 'google_play' && fields.on_button === true)
    flags.push(rule('', "Google Play's rating prompt is never bound to a button."));
  return flags;
}

export function storeRules(input: CheckInput): Flag[] {
  const store = input.store?.store;
  if (store === undefined) return [];
  if (input.draft.text_kind === 'rating_prompt') return applyRatingPrompt(input.version.fields ?? {}, store);
  if (input.surface === 'store_reply') return [...fieldLimits(input, store), ...applyReply(input, store)];
  const fields = Object.fromEntries(
    Object.entries(input.version.fields ?? {}).filter(
      (pair): pair is [string, string] => typeof pair[1] === 'string',
    ),
  );
  return [
    ...fieldLimits(input, store),
    ...keywordRepetition(input),
    ...Object.values(fields)
      .flatMap((text) => allOf(text, badges))
      .map((words) => rule(words, `No listing may claim a badge of the store: "${words}".`)),
    ...(store === 'google_play' ? applyPlay(input, fields) : []),
    ...(store === 'app_store' ? applyApple(input, fields) : []),
  ];
}
