/** Cursors of lists that are not in the order of a time: they hold the place of the last row as it was sorted. */
import { refuse } from '@superseo/api-contract/ops';
import type { z } from 'zod';

export const cursorOf = (place: unknown): string => Buffer.from(JSON.stringify(place)).toString('base64url');

export function readPlace<Place>(schema: z.ZodType<Place>, cursor: string | undefined): Place | undefined {
  if (cursor === undefined) return undefined;
  try {
    return schema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
  }
}

/** The page of rows that were read with one more than it holds. */
export function pageOf<Row>(
  rows: readonly Row[],
  limit: number,
  placeOf: (row: Row) => unknown,
): { shown: Row[]; next_cursor: string | null } {
  const shown = rows.slice(0, limit);
  const last = shown.at(-1);
  const isMore = rows.length > limit && last !== undefined;
  return { shown, next_cursor: isMore ? cursorOf(placeOf(last)) : null };
}
