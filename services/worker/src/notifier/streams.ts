/**
 * "Runs alone until", as `runway.compute` leaves it on the product and on the organization. Chapter 21
 * section 28. The notifier reads these three columns here alone, and takes nothing for granted in them.
 */
import { streamStopSchema } from '@superseo/api-contract/manifest/machines/runway';
import { z } from 'zod';
import { dateOf } from './rows.ts';

const date = z.unknown().transform(dateOf);
const words = z.string().trim().min(1).nullable().catch(null);

const streamSchema = z.object({
  /** What `runway.low` names in its `stream`. */
  key: z.string().min(1),
  name: words,
  until: date,
  stopped: z.boolean().catch(false),
  why: words,
  waits_for: words,
});
export type Stream = z.output<typeof streamSchema>;

const firstStopSchema = z.object({ stream: words, name: words, why: words, move: words });
export type FirstStop = z.output<typeof firstStopSchema>;

export function streamsOf(value: unknown): readonly Stream[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const read = streamSchema.safeParse(entry);
    return read.success ? [read.data] : [];
  });
}

export function firstStopOf(value: unknown): FirstStop | null {
  const read = firstStopSchema.safeParse(value);
  return read.success ? read.data : null;
}

/** The kind of stop, for the wording. A reason that is no key of the manifest is not shown. */
export const stopKind = (why: string | null): string | null => {
  const read = streamStopSchema.safeParse(why);
  return read.success ? read.data : null;
};
