/**
 * The size of an answer to an agent: 20,000 characters unless it asks for more, 60,000 at most. Chapter 24
 * section 14.
 *
 * An answer over the limit comes in parts, of which the caller asks for the next. Its short fields are in every
 * part. Each long text and each long list, a place, is cut into pieces that follow each other, so each character
 * of it is in one part alone, and the number of parts grows with the sum of the places and not with their
 * product. A record that has too many fields is cut by its fields in the same way. Only the part that was asked
 * for is built: where the pieces end is worked out from their sizes.
 */
import { codingAgentRates } from '@superseo/api-contract/manifest/guardrails';
import type { Answer } from '@superseo/api-contract/primitives';

export interface AnswerSize {
  readonly characters?: number | undefined;
  /** Which part. 1 when it is left out. */
  readonly part?: number | undefined;
  /** For a caller over HTTP: the header that asks for a part. A tool of the connector has a field for it. */
  readonly partHeader?: string | undefined;
}

type Fields = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const sizeOf = (value: unknown): number => JSON.stringify(value)?.length ?? 0;
/** What a field of a record takes with its name, its colon and its comma. Nothing for one that is left out. */
const fieldSize = (key: string, size: number): number => (size === 0 ? 0 : sizeOf(key) + size + 2);

/** Below it a text or a list is a short field, which every part repeats. */
const shortest = 200;
/** What `part` itself takes, with its words. */
const margin = 450;

/** A piece of one value, built only when its part was asked for. */
interface Piece {
  readonly size: number;
  build(): unknown;
  /** The places that are empty in it because another piece holds them. */
  elsewhere?(): readonly string[];
}
/** The names on the way to a place, each after a character that no name has. */
const step = '\u0000';
const under = (path: string, key: string): string => `${path}${step}${key}`;

/** A piece of what a value holds, wrapped as the value. */
const wrapped = (piece: Piece, adds: number, build: () => unknown, path = ''): Piece => ({
  size: piece.size + adds,
  build,
  elsewhere: () => (piece.elsewhere?.() ?? []).map((place) => `${path}${place}`),
});

const wholeOf = (value: unknown, size: number): Piece => ({ size, build: () => value });

/** How many characters one code unit takes in JSON, inside its quotes. */
function characterSize(text: string, at: number): number {
  const code = text.charCodeAt(at);
  if (code === 0x22 || code === 0x5c) return 2;
  if (code >= 0x20 && (code < 0xd800 || code > 0xdfff)) return 1;
  // A control character, or half of a pair, which is written as an escape when it stands alone.
  return JSON.stringify(text.charAt(at)).length - 2;
}

/** `first` is the room of the first piece: what is left in the part before it. */
function textPieces(text: string, room: number, first = room): Piece[] {
  const pieces: Piece[] = [];
  let start = 0;
  let size = 2;
  let most = first;
  const close = (end: number): void => {
    const from = start;
    pieces.push({ size, build: () => text.slice(from, end) });
    start = end;
    size = 2;
    most = room;
  };
  for (let at = 0; at < text.length; ) {
    const pair = (text.codePointAt(at) ?? 0) > 0xffff;
    const adds = pair ? 2 : characterSize(text, at);
    if (size + adds > most) {
      if (at > start) close(at);
      most = room;
    }
    size += adds;
    at += pair ? 2 : 1;
  }
  close(text.length);
  return pieces;
}

/** Entries of a list or of a record, in groups that each fit. One that is too long alone is cut itself. */
function groups<Entry>(
  entries: readonly Entry[],
  room: number,
  of: {
    size(entry: Entry): number;
    build(from: number, to: number): unknown;
    cut(entry: Entry): Piece[];
  },
  first = room,
): Piece[] {
  const pieces: Piece[] = [];
  let start = 0;
  let size = 2;
  let most = first;
  const close = (end: number): void => {
    const from = start;
    if (end > from) pieces.push({ size, build: () => of.build(from, end) });
    start = end;
    size = 2;
    most = room;
  };
  for (const [at, entry] of entries.entries()) {
    const adds = of.size(entry);
    if (size + adds > most) close(at);
    if (2 + adds > room) {
      pieces.push(...of.cut(entry));
      start = at + 1;
    } else size += adds;
  }
  close(entries.length);
  return pieces;
}

const listPieces = (list: readonly unknown[], room: number, first = room): Piece[] =>
  groups(
    list,
    room,
    {
      size: (item) => sizeOf(item) + 1,
      build: (from, to) => list.slice(from, to),
      cut: (item) => piecesOf(item, room - 3).map((piece) => wrapped(piece, 3, () => [piece.build()])),
    },
    first,
  );

function fieldPieces(record: Fields, room: number, first = room): Piece[] {
  const entries = Object.entries(record);
  return groups(
    entries,
    room,
    {
      size: ([key, held]) => fieldSize(key, sizeOf(held)),
      build: (from, to) => Object.fromEntries(entries.slice(from, to)),
      cut: ([key, held]) =>
        piecesOf(held, room - fieldSize(key, 2)).map((piece) =>
          wrapped(piece, fieldSize(key, 2), () => ({ [key]: piece.build() }), under('', key)),
        ),
    },
    first,
  );
}

function piecesOf(value: unknown, room: number, first = room): Piece[] {
  const size = sizeOf(value);
  if (size <= room) return [wholeOf(value, size)];
  if (typeof value === 'string') return textPieces(value, room, first);
  if (Array.isArray(value)) return listPieces(value, room, first);
  if (isRecord(value)) return recordPieces(value, room);
  return [wholeOf(value, size)];
}

// ------------------------------------------------------------------------------- a record with long places

interface Place {
  readonly path: string;
  readonly value: string | readonly unknown[] | Fields;
  readonly size: number;
}

const emptyOf = (value: Place['value']): unknown =>
  typeof value === 'string' ? '' : Array.isArray(value) ? [] : {};

/** The texts and lists of a record that are in no list, in their order. In a list of one, those inside it. */
function placesIn(value: unknown, path = ''): Place[] {
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'object') {
    return placesIn(value[0], under(path, '0'));
  }
  if (typeof value === 'string' || Array.isArray(value)) {
    const size = sizeOf(value);
    return size > shortest ? [{ path, value, size }] : [];
  }
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([key, held]) => placesIn(held, under(path, key)));
}

/** The value once more, with what `at` holds in the place of each path. */
function filled(value: unknown, at: ReadonlyMap<string, () => unknown>, path = ''): unknown {
  const other = at.get(path);
  if (other !== undefined) return other();
  if (Array.isArray(value)) {
    return value.length === 1 && typeof value[0] === 'object'
      ? [filled(value[0], at, under(path, '0'))]
      : value;
  }
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, held]) => [key, filled(held, at, under(path, key))]),
  );
}

/**
 * The deepest record without which the rest is short enough: with its texts and lists emptied, the answer is
 * still too long, so it is cut by its fields. Undefined: only the whole value is so, and it cannot be left out.
 */
function widest(rest: unknown, most: number): string | undefined {
  const total = sizeOf(rest);
  let held = rest;
  let path: string | undefined;
  for (;;) {
    const inner = Array.isArray(held) ? held.slice(0, 1).entries() : Object.entries(held as Fields);
    let found: { key: string; value: unknown } | undefined;
    for (const [key, value] of inner) {
      const opens = isRecord(value) || (Array.isArray(value) && value.length === 1 && isRecord(value[0]));
      if (opens && total - sizeOf(value) + 2 <= most) found = { key: String(key), value };
    }
    if (found === undefined) return path;
    path = under(path ?? '', found.key);
    held = found.value;
  }
}

const at = (value: unknown, path: string): unknown =>
  path
    .split(step)
    .slice(1)
    .reduce<unknown>((held, key) => (held as Fields | undefined)?.[key], value);

/** The parts of a record: its short fields in each, and one after the other the pieces of its places. */
function recordPieces(record: Fields, room: number): Piece[] {
  const most = room / 2;
  let places = placesIn(record);
  const emptied = () =>
    filled(record, new Map(places.map(({ path, value }) => [path, () => emptyOf(value)])));
  let rest = places.reduce((size, place) => size - (place.size - 2), sizeOf(record));
  if (rest > most) {
    const path = widest(emptied(), most);
    if (path === undefined) return fieldPieces(record, room);
    const value = at(record, path) as Fields;
    const inside = (other: string) => other.startsWith(`${path}${step}`);
    const wide: Place = { path, value, size: sizeOf(value) };
    const first = places.findIndex((place) => inside(place.path));
    const before = places.slice(0, first < 0 ? places.length : first);
    places = [...before, wide, ...places.filter((place) => !inside(place.path) && !before.includes(place))];
    rest = sizeOf(emptied());
  }

  const space = room - rest;
  const parts: { size: number; holds: Map<string, Piece> }[] = [];
  for (const { path, value } of places) {
    const before = parts.at(-1);
    const left = before === undefined ? space + 2 : room - before.size + 2;
    const pieces = (isRecord(value) ? fieldPieces : piecesOf)(value as Fields, space + 2, left);
    for (const piece of pieces) {
      const adds = piece.size - 2;
      const last = parts.at(-1);
      // Two pieces of one place are never in one part: the second would stand in the place of the first.
      if (last !== undefined && last.size + adds <= room && !last.holds.has(path)) {
        last.size += adds;
        last.holds.set(path, piece);
      } else parts.push({ size: rest + adds, holds: new Map([[path, piece]]) });
    }
  }
  return parts.map(({ size, holds }) => ({
    size,
    build: () =>
      filled(
        record,
        new Map(places.map(({ path, value }) => [path, () => holds.get(path)?.build() ?? emptyOf(value)])),
      ),
    elsewhere: () =>
      places.flatMap(({ path }) => {
        const held = holds.get(path);
        return held === undefined ? [path] : (held.elsewhere?.() ?? []).map((inner) => `${path}${inner}`);
      }),
  }));
}

/** "Empty here, and in other parts: data.notes, data.items and 3 more." */
function elsewhereWords(paths: readonly string[]): string {
  const named: string[] = [];
  let length = 0;
  for (const path of paths) {
    const name = path.split(step).slice(1).join('.');
    length += sizeOf(name);
    if (length > 120) break;
    named.push(name);
  }
  if (paths.length === 0) return '';
  const more = paths.length - named.length;
  const names = [...(named.length === 0 ? [] : [named.join(', ')]), ...(more === 0 ? [] : [`${more} more`])];
  return ` Empty here, and in other parts: ${names.join(' and ')}.`;
}

export function cutAnswer(answer: Answer<unknown>, asked: AnswerSize = {}): Answer<unknown> {
  const limit = Math.min(
    Math.max(asked.characters ?? codingAgentRates.answer_characters_default, 1000),
    codingAgentRates.answer_characters_most,
  );
  if (sizeOf(answer) <= limit) return answer;
  const pieces = recordPieces(answer as unknown as Fields, limit - margin);
  const of = pieces.length;
  const n = Math.min(Math.max(asked.part ?? 1, 1), of);
  const piece = pieces[n - 1];
  const narrower = 'with a filter, a smaller limit or one record by its id.';
  if (piece !== undefined && piece.size <= limit - margin) {
    const header = asked.partHeader === undefined ? '' : ` and the header ${asked.partHeader}: ${n + 1}`;
    const more =
      n < of ? `Ask for part ${n + 1} with the same call${header}, or narrow it` : 'Narrow the call';
    const narrow = `${more} ${narrower}${elsewhereWords(piece.elsewhere?.() ?? [])}`;
    return { ...(piece.build() as Answer<unknown>), part: { n, of, narrow } };
  }
  // A single name or number of a field is longer than a part. The call itself ran.
  return {
    status: 'refused',
    refusal: {
      reason: 'limit',
      next: {
        text: `The call ran, and its answer is longer than ${limit} characters in a way that cannot be cut. Narrow it ${narrower}`,
      },
    },
  };
}
