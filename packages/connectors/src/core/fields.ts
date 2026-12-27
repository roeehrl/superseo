/**
 * What the arguments of many adapters have in common.
 *
 * A read that comes in pages takes `cursor`, which is what an earlier answer gave as `next_cursor`, and nobody but
 * the adapter knows what is in it. Null, or left out, is the first page. `next_cursor` is null after the last one.
 */
import { z } from 'zod';

/** With an offset, or in UTC. */
export const moment = z.iso.datetime({ offset: true });

/** For a provider whose places have a form of their own. */
export const cursorOf = <Place extends z.ZodType<string, string>>(place: Place) =>
  place.nullable().default(null);
export const cursor = cursorOf(z.string().min(1));

/** For a provider that counts its pages: the number of the page, or null. */
export const pageCursor = cursorOf(
  z.string().regex(/^[1-9]\d{0,6}$/, 'This is no place in a list'),
).transform((place) => (place === null ? null : Number(place)));
export const nextPageCursor = (page: number | null): string | null => (page === null ? null : String(page));

/** A moment as every answer has it: in UTC, with its milliseconds. */
export const inUtc = (at: string): string => new Date(at).toISOString();

export const isSince = (at: string, since: string | null | undefined): boolean =>
  since == null || Date.parse(at) >= Date.parse(since);
