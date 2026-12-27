/** What a draft is to this page, and what is worked out from its text alone. Chapter 18a section 8.4. */
import type { DataOf } from '@superseo/screens/define';
import type { ChangedPart, State } from '@superseo/ui';

export type Draft = DataOf<'main', 'draft.get'>;
export type Version = Draft['versions'][number];
export type Check = Version['checks'][number];
export type Problem = Check['problems'][number];
export type Venue = DataOf<'main', 'venue.get'>;

export const draftEvents = ['draft.*', 'approval.*'] as const;
/** What a new version, a new check or a request makes old. */
export const draftReads = ['draft.get', 'approval.list'] as const;

export const checkLooks = {
  pending: 'plain',
  pass: 'fair',
  warn: 'watch',
  fail: 'foul',
  not_run: 'watch',
  overridden: 'watch',
  stale: 'plain',
} as const satisfies Record<Check['state'], State>;

/** The states in which nobody changes the text any more, or an agent has it. */
const closed: readonly Draft['state'][] = ['drafting', 'approved', 'sent', 'discarded'];
export const isClosed = ({ state }: Pick<Draft, 'state'>): boolean => closed.includes(state);

/**
 * The newest version. `is_current` of the contract is another one while a request waits: the version that it asks
 * for.
 */
export const newestOf = ({ versions }: Pick<Draft, 'versions'>): Version | null =>
  versions.reduce<Version | null>(
    (newest, one) => (newest === null || one.version > newest.version ? one : newest),
    null,
  );

/** The version in the address, or else the newest. */
export const versionOf = (draft: Draft, asked: string | null): Version | null =>
  draft.versions.find(({ version }) => String(version) === asked) ?? newestOf(draft);

export const waitingOf = (draft: Draft): Version | null => {
  const request = draft.requests.find(({ id }) => id === draft.waiting_approval_id);
  return draft.versions.find(({ id }) => id === request?.draft_version_id) ?? null;
};

export interface Found {
  readonly check: Check;
  readonly problem: Problem;
}

export const problemsOf = ({ checks }: Pick<Version, 'checks'>): readonly Found[] =>
  checks.flatMap((check) => check.problems.map((problem) => ({ check, problem })));

/** What stops the text: a warning lets it go, and so does a flag that a person accepted. */
export const stopsOf = (version: Pick<Version, 'checks'>): readonly Found[] =>
  problemsOf(version).filter(({ problem }) => problem.level === 'fail' && problem.accepted === null);

export const keyOf = ({ check, problem }: Found, at: number): string => problem.id ?? `${check.key}-${at}`;

export interface Piece {
  readonly text: string;
  /** The finding that these words are about. */
  readonly found: string | null;
}

/** The text with the first place of each flagged phrase. Two that overlap are marked once. */
export function piecesOf(text: string, problems: readonly Found[]): readonly Piece[] {
  const spots = problems
    .map((found, at) => ({ key: keyOf(found, at), words: found.problem.words }))
    .filter(({ words }) => words.trim() !== '')
    .map((one) => ({ ...one, start: text.indexOf(one.words) }))
    .filter(({ start }) => start >= 0)
    .sort((one, other) => one.start - other.start);
  const pieces: Piece[] = [];
  let at = 0;
  for (const { key, words, start } of spots) {
    if (start < at) continue;
    if (start > at) pieces.push({ text: text.slice(at, start), found: null });
    pieces.push({ text: words, found: key });
    at = start + words.length;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), found: null });
  return pieces;
}

/** The text without the phrase, and without the space or the comma that it leaves behind. */
export function without(text: string, words: string): string {
  const start = text.indexOf(words);
  if (start < 0) return text;
  const before = text.slice(0, start).replace(/(,?\s+(and|or|but))?[\s,]*$/u, (gap) =>
    // At the beginning of a line nothing stands before it that could go with it.
    gap.includes('\n') ? gap.slice(0, gap.lastIndexOf('\n') + 1) : '',
  );
  const after = text.slice(start + words.length);
  const joins = before === '' || before.endsWith('\n') || /^[\s.,;:!?)]/u.test(after) || after === '';
  return `${before}${joins ? '' : ' '}${before === '' ? after.trimStart() : after}`;
}

/** Each word and each mark after it with the space that follows, so that a space alone is never a change. */
const wordsOf = (text: string): readonly string[] =>
  text.match(/\s*(?:[.,;:!?]+(?=\s|$)|(?:(?![.,;:!?]+(?:\s|$))\S)+)\s*/gu) ?? [];
const isSame = (one: string | undefined, other: string | undefined): boolean => one?.trim() === other?.trim();
/** Over this many comparisons the middle is shown as one change: a page answers while a person reads it. */
const most = 4_000_000;

/** What the second text has and the first has not, word by word. */
export function compare(from: string, to: string): readonly ChangedPart[] {
  const a = wordsOf(from);
  const b = wordsOf(to);
  let head = 0;
  while (head < a.length && head < b.length && isSame(a[head], b[head])) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && isSame(a.at(-1 - tail), b.at(-1 - tail)))
    tail += 1;
  const old = a.slice(head, a.length - tail);
  const now = b.slice(head, b.length - tail);
  const parts: { change: ChangedPart['change']; text: string }[] = [];
  const add = (change: ChangedPart['change'], text: string) => {
    if (text === '') return;
    const last = parts.at(-1);
    if (last?.change === change) last.text += text;
    else parts.push({ change, text });
  };
  add('same', b.slice(0, head).join(''));
  if (old.length * now.length > most) {
    add('removed', old.join(''));
    add('added', now.join(''));
  } else {
    // The length of the longest run of words that both have, from each place to the end.
    const wide = now.length + 1;
    const common = new Uint32Array((old.length + 1) * wide);
    const at = (i: number, j: number) => common[i * wide + j] ?? 0;
    for (let i = old.length - 1; i >= 0; i -= 1)
      for (let j = now.length - 1; j >= 0; j -= 1)
        common[i * wide + j] = isSame(old[i], now[j])
          ? at(i + 1, j + 1) + 1
          : Math.max(at(i + 1, j), at(i, j + 1));
    let i = 0;
    let j = 0;
    while (i < old.length || j < now.length) {
      if (i < old.length && j < now.length && isSame(old[i], now[j])) {
        add('same', now[j] ?? '');
        i += 1;
        j += 1;
      } else if (i < old.length && (j >= now.length || at(i + 1, j) >= at(i, j + 1))) {
        add('removed', old[i] ?? '');
        i += 1;
      } else {
        add('added', now[j] ?? '');
        j += 1;
      }
    }
  }
  add('same', b.slice(b.length - tail).join(''));
  return parts;
}

export const countWords = (text: string): number => text.match(/[^\s]+/gu)?.length ?? 0;
export const countOf = (parts: readonly ChangedPart[], change: ChangedPart['change']): number =>
  parts
    .filter((part) => part.change === change)
    .reduce((sum, { text }) => sum + (text.match(/\S*[\p{L}\p{N}]\S*/gu)?.length ?? 0), 0);

export interface FileChange {
  readonly path: string;
  readonly before: string;
  readonly after: string;
}

/** The files of a pull request. The contract gives them as they were stored. */
export const filesOf = ({ change_set }: Pick<Version, 'change_set'>): readonly FileChange[] =>
  (change_set ?? []).flatMap((one) => {
    const { path, before, after } = (one ?? {}) as Partial<Record<'path' | 'before' | 'after', unknown>>;
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    return typeof path === 'string' ? [{ path, before: text(before), after: text(after) }] : [];
  });

/** The fields of a form or a store page that are text, such as `subtitle`. */
export const fieldsOf = ({ fields }: Pick<Version, 'fields'>): readonly (readonly [string, string])[] =>
  Object.entries(fields ?? {}).flatMap(([name, value]) =>
    typeof value === 'string' ? [[name, value] as const] : [],
  );

export interface ChangedText {
  /** `body`, the name of a field, or the path of a file. */
  readonly name: string;
  readonly parts: readonly ChangedPart[];
}

/** What changed in each text of a version: its body, its fields and its files. One that neither has is left out. */
export function compareVersions(from: Version, to: Version): readonly ChangedText[] {
  const textsOf = (version: Version) =>
    new Map([
      ...(version.body === null || version.body === '' ? [] : [['body', version.body] as const]),
      ...fieldsOf(version),
      ...filesOf(version).map(({ path, after }) => [path, after] as const),
    ]);
  const [before, after] = [textsOf(from), textsOf(to)];
  return [...new Set([...after.keys(), ...before.keys()])].map((name) => ({
    name,
    parts: compare(before.get(name) ?? '', after.get(name) ?? ''),
  }));
}

/** A fingerprint as a person compares it: its two ends. */
export function shortPrint(fingerprint: string): string {
  const print = fingerprint.replace(/^sha256:/, '');
  return print.length <= 12 ? print : `${print.slice(0, 4)}…${print.slice(-4)}`;
}
