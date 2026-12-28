/** Check 3: never say, and trademark rules. Chapter 23 section 5. */
import type { Trademark } from '@superseo/api-contract/ops';
import { type CheckInput, isPage, type NeverSayInput, ownNames, partsOf, type TextPart } from '../input.ts';
import { dayWords, type Flag, finding, flag } from '../result.ts';
import { anyWord, findFolded, findPhrase, fold, lettersLike } from '../text/fold.ts';
import { linksOf, withoutLinks } from '../text/links.ts';
import { valuesOf } from '../text/values.ts';

const added = (entry: NeverSayInput): string => {
  const who = entry.added_by === null ? '' : ` by ${entry.added_by}`;
  const when = entry.added_at === null ? '' : ` on ${dayWords(entry.added_at)}`;
  return who === '' && when === '' ? '' : ` Added${who}${when}.`;
};

/** The forms that an entry of the kind `pattern` may name in words. */
const forms: readonly (readonly [RegExp, (text: string) => string[]])[] = [
  [
    /\bprices?\b|\bpricing\b/,
    (text) =>
      valuesOf(text)
        .filter(({ kind }) => kind === 'money')
        .map(wordsOfValue),
  ],
  [
    /\bpercent(?:age)?s?\b/,
    (text) =>
      valuesOf(text)
        .filter(({ kind }) => kind === 'percent')
        .map(wordsOfValue),
  ],
  [
    /\bversions?\b/,
    (text) =>
      valuesOf(text)
        .filter(({ kind }) => kind === 'version')
        .map(wordsOfValue),
  ],
  [
    /\bdates?\b/,
    (text) =>
      valuesOf(text)
        .filter(({ kind }) => kind === 'date')
        .map(wordsOfValue),
  ],
  [/\bnumbers?\b/, (text) => valuesOf(text).map(wordsOfValue)],
  [
    /\be-?mails?(?: address(?:es)?)?\b/,
    (text) => text.match(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu) ?? [],
  ],
  [/\blinks?\b|\baddress(?:es)?\b|\burls?\b/, (text) => linksOf(text).map(({ words }) => words)],
  [/\bphone\b/, (text) => text.match(/\+?\d[\d\s().-]{7,}\d/g) ?? []],
  [/\bemojis?\b/, (text) => text.match(/\p{Extended_Pictographic}/gu) ?? []],
  [/\bexclamation marks?\b/, (text) => text.match(/!+/g) ?? []],
];
function wordsOfValue({ words }: { words: string }): string {
  return words;
}

/** A pattern with `*` for any one word and `#` for any one number: "* months free", "save #%". */
function findPattern(text: string, pattern: string): string[] {
  const parts = pattern
    .trim()
    .split(/\s+/)
    .map((part) =>
      part
        .split(/([*#])/)
        .filter(Boolean)
        .map((one) => {
          if (one === '*') return anyWord;
          if (one === '#') return '\\d+(?:[.,]\\d+)*\\s?';
          return lettersLike(one);
        })
        .join(''),
    );
  const between = '(?:\\s+|\\s*[\\p{Pd}_]\\s*)';
  return findFolded(
    text,
    new RegExp(`(?<![\\p{L}\\p{N}])${parts.join(between)}(?![\\p{L}\\p{N}])`, 'gu'),
  ).map(({ words }) => words.trim());
}

const formOf = (value: string) =>
  /^\s*(?:any|all|every|a|an|the|no)\b/i.test(value)
    ? forms.find(([name]) => name.test(fold(value)))?.[1]
    : undefined;

/** Whether code can match a pattern. One it cannot goes to the Reviewer as a rule, like a topic. */
export const isReadPattern = (value: string): boolean => /[*#]/.test(value) || formOf(value) !== undefined;

function entryFlags(entry: NeverSayInput, { field, text }: TextPart): Flag[] {
  const where = field === 'body' ? '' : ` In ${field}.`;
  const say = (words: string) =>
    `On your never-say list: "${entry.value}".${added(entry)}${where}`.concat(words);
  if (entry.kind === 'phrase')
    return findPhrase(text, entry.value).map(({ words }) => flag('never_say_phrase', words, say('')));
  if (entry.kind === 'name')
    return findPhrase(text, entry.value).map(({ words }) => flag('never_say_name', words, say('')));
  if (entry.kind !== 'pattern') return [];
  const found =
    formOf(entry.value)?.(text) ?? (/[*#]/.test(entry.value) ? findPattern(text, entry.value) : []);
  return found.map((words) => flag('never_say_pattern', words, say('')));
}

/**
 * A word that is an everyday word in lower case, such as "pad" beside Pad, or a multi-word mark written
 * in all lower case ("app store", "app stores", "model context protocol"): no wrong spelling of the name.
 * Single mixed-case or all-caps words ("github", "iphone", "vst") stay wrong spellings.
 */
const isEverydayForm = (words: string, spelling: string): boolean =>
  words === words.toLowerCase() &&
  (/^\p{Lu}\p{Ll}+$/u.test(spelling) || (spelling.trim().split(/\s+/).length > 1 && /\s/.test(words.trim())));

/** Whether a match for a multi-word mark spans punctuation that separates two phrases. */
const spansPunctuation = (words: string, mark: string): boolean =>
  /\s/.test(mark.trim()) && /[,.;:!?()[\]{}/\\—–]|\n\s*\n/.test(words);

/** Matches for a trademark, ignoring multi-word matches that cross punctuation. */
const findMark = (text: string, mark: string) =>
  findPhrase(text, mark).filter(({ words }) => !spansPunctuation(words, mark));

const blank = (words: string): string => ' '.repeat(words.length);

/** Mail addresses, handles and tags, whose letters are not chosen by whoever writes the text. */
const withoutHandles = (text: string): string =>
  text
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, blank)
    .replace(/(?<![\p{L}\p{N}])[@#][\p{L}\p{N}_][\p{L}\p{N}_.-]*/gu, blank);

/**
 * Code blocks, inline code, HTML comments and tags (with their attributes), links, handles, file paths,
 * and code identifiers, whose spelling is fixed outside prose.
 */
const withoutNonProse = (text: string): string =>
  withoutLinks(
    withoutHandles(
      text
        .replace(/(`{3,}|~{3,})(?![`~])[^\n]*\n(?:[\s\S]*?\n)?[ \t]*\1[`~]*[ \t]*\r?(?=\n|$)/g, blank)
        .replace(/(`{3,}|~{3,})(?![`~])[^\n]*\n[\s\S]*$/g, blank)
        .replace(/(`+)(?!`)(?:(?!\1)[^\n])*\1/g, blank)
        .replace(/<!--[\s\S]*?(?:-->|$)/g, blank)
        .replace(/<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+(?:"[^"]*"|'[^']*'|[^>"'])*)?>/g, blank),
    ),
  )
    .replace(
      /(?<![\p{L}\p{N}_./-])(?:\.{0,2}\/)?(?:[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\/)+(?:[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*)?/gu,
      blank,
    )
    .replace(/(?<![\p{L}\p{N}_])[\p{L}\p{N}]+(?:_[\p{L}\p{N}]+)+(?![\p{L}\p{N}_])/gu, blank)
    .replace(/(?<![\p{L}\p{N}_.])[\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)+(?![\p{L}\p{N}_.])/gu, blank);

/** Every place where the mark stands and is not written as its owner writes it. */
function misspelled(text: string, spelling: string, mark: string): string[] {
  return findMark(withoutNonProse(text), mark)
    .map(({ words }) => words.replace(/['’]s?$/, ''))
    .filter((words) => {
      const isWithEnding = words.startsWith(spelling) && /^\p{Ll}*$/u.test(words.slice(spelling.length));
      return !isWithEnding && !isEverydayForm(words, spelling);
    });
}

const stopWords = new Set(['the', 'of', 'a', 'an', 'in', 'any', 'store', 'stores', 'field', 'and', 'or']);

/** Whether the words of the list, "the keyword field of a store", name the place where this text stands. */
export function isPlace(input: Pick<CheckInput, 'surface' | 'venue'>, field: string, place: string): boolean {
  const { surface, venue } = input;
  const words = fold(place)
    .split(' ')
    .filter((word) => !stopWords.has(word));
  const isStore = surface === 'store' || surface === 'store_reply';
  if (/\bstore\b/.test(fold(place)) && !isStore) return false;
  const names = fold(`${venue.network.replaceAll('_', ' ')} ${venue.community ?? ''} ${venue.name}`).split(
    ' ',
  );
  const here = new Set([
    ...fold(field.replaceAll('_', ' ')).split(' '),
    ...names,
    ...(field === 'name' ? ['title', 'app', 'name'] : []),
    ...(field === 'keywords' ? ['keyword'] : []),
    ...(field === 'title' && surface === 'mail' ? ['subject', 'mail', 'email'] : []),
    ...(isStore ? ['listing'] : []),
    ...(surface === 'mail' ? ['mail', 'email'] : []),
    ...(surface === 'post' ? ['post'] : []),
    ...(surface === 'site' ? ['site', 'website', 'page'] : []),
  ]);
  return words.every((word) => here.has(word) || here.has(word.replace(/s$/, '')));
}

function trademarkFlags(input: CheckInput, part: TextPart, nonPageFiles: ReadonlySet<string>): Flag[] {
  const flags: Flag[] = [];
  const marks: Trademark[] = [
    ...input.trademarks,
    ...input.names.own.map((spelling) => ({ mark: spelling, spelling, not_in: [] })),
  ];
  for (const { mark, spelling, not_in } of marks) {
    // The keyword field of a store is written in small letters by everyone; non-page files are not prose.
    if (part.field !== 'keywords' && !nonPageFiles.has(part.field)) {
      for (const words of misspelled(part.text, spelling, mark))
        flags.push(flag('trademark_spelling', words, `Written "${spelling}", as its owner writes it.`));
    }
    const forbidden = not_in.find((place) => isPlace(input, part.field, place));
    if (forbidden === undefined) continue;
    for (const { words } of findMark(part.text, mark))
      if (!isEverydayForm(words, spelling) || part.field === 'keywords')
        flags.push(flag('trademark_forbidden_here', words, `${spelling} may not be used in ${forbidden}.`));
  }
  if (input.surface === 'store' && part.field === 'keywords') {
    // Any mark of another party is out of place here, whatever its own row says (23 section 6).
    const own = ownNames(input).map(fold);
    for (const { mark, spelling, not_in } of input.trademarks) {
      if (own.includes(fold(spelling)) || not_in.some((place) => isPlace(input, part.field, place))) continue;
      for (const { words } of findMark(part.text, mark))
        flags.push(
          flag(
            'trademark_forbidden_here',
            words,
            `${spelling} belongs to another party, so it may not stand in a keyword field.`,
          ),
        );
    }
    for (const { name, aliases } of input.names.known.filter(({ is_ours }) => !is_ours))
      for (const one of [name, ...aliases])
        for (const { words } of findMark(part.text, one))
          flags.push(
            flag(
              'trademark_forbidden_here',
              words,
              `Another product's name may not stand in a keyword field: ${name}.`,
            ),
          );
  }
  return flags;
}

function namedProductFlags(input: CheckInput, part: TextPart): Flag[] {
  const may = new Set(input.names.may_name.map(fold));
  const own = ownNames(input).map(fold);
  return input.names.known
    .filter(({ is_ours, name, aliases }) => !is_ours && ![name, ...aliases].some((one) => may.has(fold(one))))
    .flatMap(({ name, aliases }) =>
      [name, ...aliases]
        .filter((one) => !own.includes(fold(one)))
        .flatMap((one) => findPhrase(part.text, one).filter(({ words }) => !isEverydayForm(words, one))),
    )
    .map(({ words }) =>
      flag('unlisted_product_named', words, `"${words}" is not on the list of products a draft may name.`),
    );
}

function customerFlags(input: CheckInput, part: TextPart): Flag[] {
  const own = ownNames(input).map(fold);
  return input.customers
    .filter(({ name, lead_id }) => lead_id !== input.mail?.lead?.id && !own.includes(fold(name)))
    .flatMap(({ name, permission }) => {
      const allowed =
        permission === 'case_study' ||
        permission === 'logo' ||
        (permission === 'named_in_mail' && input.surface === 'mail');
      if (allowed) return [];
      const text =
        permission === 'named_in_mail'
          ? `${name} may be named in mail only.`
          : `${name} is a customer who gave no permission to be named.`;
      return findPhrase(part.text, name).map(({ words }) => flag('customer_beyond_permission', words, text));
    });
}

/** A confirmed fact that the person marked "not public" is still a fact, and saying it is stopped here. */
function privateFactFlags(input: CheckInput): Flag[] {
  const text = partsOf(input);
  return input.facts
    .filter(({ is_public, state }) => !is_public && state === 'confirmed')
    .flatMap((fact) => {
      const claim = input.version.cited.find(({ fact_id }) => fact_id === fact.id)?.claim;
      const said = claim ?? text.flatMap((part) => findPhrase(part.text, fact.statement))[0]?.words;
      return said === undefined
        ? []
        : [flag('never_say_phrase', said, 'You marked this fact as not public, so no text may say it.')];
    });
}

export function checkNeverSay(input: CheckInput) {
  const parts = partsOf(input);
  const nonPageFiles = new Set(
    (input.version.change_set ?? []).filter((file) => !isPage(file)).map((file) => file.path),
  );
  const flags = parts.flatMap((part) => [
    ...input.never_say.flatMap((entry) => entryFlags(entry, part)),
    ...trademarkFlags(input, part, nonPageFiles),
    ...namedProductFlags(input, part),
    ...customerFlags(input, part),
  ]);
  const toReviewer = input.never_say
    .filter(
      ({ kind, value }) =>
        kind === 'topic' || kind === 'claim' || (kind === 'pattern' && !isReadPattern(value)),
    )
    .map(({ id }) => id);
  return finding('never_say', [...flags, ...privateFactFlags(input)], {
    entries: input.never_say.length,
    read_by_the_reviewer: toReviewer,
  });
}
