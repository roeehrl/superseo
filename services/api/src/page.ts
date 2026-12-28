/**
 * Lists in pages, newest first, by a cursor that holds the place of the last row.
 *
 *   const after = readCursor(input.cursor);
 *   const rows = await ctx.trx.selectFrom('facts').selectAll()
 *     .where(isAfter('facts.created_at', 'facts.id', after))
 *     .orderBy('facts.created_at', 'desc').orderBy('facts.id', 'desc').limit(input.limit + 1).execute();
 *   return toPage(rows, input.limit, (row) => [row.created_at, row.id], (row) => ...);
 */
import { refuse } from '@superseo/api-contract/ops';
import { type RawBuilder, sql } from 'kysely';
import { z } from 'zod';

const placeSchema = z.tuple([z.iso.datetime(), z.string()]);
export type Place = z.infer<typeof placeSchema>;

export function readCursor(cursor: string | undefined): Place | undefined {
  if (cursor === undefined) return undefined;
  try {
    return placeSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
  }
}

/** The rows that come after the place in a list with the newest first. `at` and `id` are column names. */
export function isAfter(at: string, id: string, place: Place | undefined): RawBuilder<boolean> {
  if (place === undefined) return sql<boolean>`true`;
  return sql<boolean>`(${sql.ref(at)}, ${sql.ref(id)}) < (${place[0]}::timestamptz, ${place[1]}::uuid)`;
}

/** `rows` were read with a limit of one more than the page holds. */
export function toPage<Row, Item>(
  rows: readonly Row[],
  limit: number,
  placeOf: (row: Row) => readonly [Date, string],
  itemOf: (row: Row) => Item,
): { items: Item[]; next_cursor: string | null } {
  const shown = rows.slice(0, limit);
  const last = shown.at(-1);
  let next: string | null = null;
  if (rows.length > limit && last !== undefined) {
    const [at, id] = placeOf(last);
    next = Buffer.from(JSON.stringify([at.toISOString(), id])).toString('base64url');
  }
  return { items: shown.map(itemOf), next_cursor: next };
}
