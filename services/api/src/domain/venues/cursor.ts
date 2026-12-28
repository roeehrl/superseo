/** Cursors of the lists of the rulebook that are in another order than the newest first. */
import { refuse } from '@superseo/api-contract/ops';
import type { z } from 'zod';

export function readPlaceIn<Place>(shape: z.ZodType<Place>, cursor: string | undefined): Place | undefined {
  if (cursor === undefined) return undefined;
  try {
    return shape.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
  }
}

/** `rows` were read with one more than the page holds. */
export function pageIn<Row>(
  rows: readonly Row[],
  limit: number,
  placeOf: (row: Row) => readonly unknown[],
): { shown: Row[]; next_cursor: string | null } {
  const shown = rows.slice(0, limit);
  const last = shown.at(-1);
  const next_cursor =
    rows.length > limit && last !== undefined
      ? Buffer.from(JSON.stringify(placeOf(last))).toString('base64url')
      : null;
  return { shown, next_cursor };
}
