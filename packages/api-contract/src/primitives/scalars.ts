import { z } from 'zod';

/** The id of any record. */
export const idSchema = z.uuid();
export type Id = z.infer<typeof idSchema>;

/** A moment, as ISO 8601 text in UTC. */
export const timestampSchema = z.iso.datetime();
export type Timestamp = z.infer<typeof timestampSchema>;

/** A calendar day with no time zone: 2027-01-12. */
export const dateSchema = z.iso.date();

/** A time of day with no time zone: 08:00. */
export const timeOfDaySchema = z.iso.time({ precision: -1 });

/** Money: millionths of a dollar, in a whole number. A field that holds it ends in _micros. */
export const microsSchema = z.int();

/** The three urgencies of a notice (28 section 8.1). */
export const urgencySchema = z.enum(['stop', 'needs_you', 'fyi']);
export type Urgency = z.infer<typeof urgencySchema>;

/** The key a caller gives with every WRITE and DANGER call, so that a repeat acts once (01 section 9). */
export const idempotencyKeySchema = z.string().min(8).max(200);

/** One page of a list. The cursor comes from the answer before, and says nothing to the caller. */
export const pageInputSchema = z.object({
  cursor: z.string().optional(),
  limit: z.int().min(1).max(200).default(50),
});

/** The answer's side of a page: null when there is no more. */
export const nextCursorSchema = z.string().nullable();
