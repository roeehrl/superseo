/**
 * What stands in the jsonb columns of a mailbox and of a sequence. The jobs of the mailbox write them with these
 * shapes: `mail.check_sending` the checks, `mail.sync` a pause that a level made.
 */
import { sendingChecks } from '@superseo/api-contract/manifest/guardrails';
import type { Wire } from '@superseo/api-contract/ops';
import type { mailboxCheckSchema } from '@superseo/api-contract/ops/main/outreach';
import { z } from 'zod';

/** One result in `mailboxes.checks`, under the key of its check. */
export const storedCheckShape = z.object({
  result: z.enum(['passed', 'failed', 'warning', 'not_run']),
  /** What was found: the record as it stands, or the length of the key. */
  found: z.string().nullable().default(null),
  /** What is wrong, in one sentence. */
  problem: z.string().nullable().default(null),
  /** The DNS record to add, and where. */
  record_to_add: z.object({ type: z.string(), name: z.string(), value: z.string() }).nullable().default(null),
  at: z.iso.datetime(),
});
export type StoredCheck = z.input<typeof storedCheckShape>;
const storedChecksShape = z.partialRecord(z.enum(sendingChecks.map(({ key }) => key)), storedCheckShape);
export type StoredChecks = z.input<typeof storedChecksShape>;

type ShownCheck = Wire<z.output<typeof mailboxCheckSchema>>;

/** Every check in the order of chapter 14 section 4.2. One that never ran says so. */
export function checksOf(stored: unknown): ShownCheck[] {
  const results = storedChecksShape.parse(stored);
  return sendingChecks.map(({ key, gates }) => {
    const held = results[key];
    return held === undefined
      ? {
          check: key,
          gates,
          result: 'not_run',
          found: null,
          problem: null,
          record_to_add: null,
          checked_at: null,
        }
      : {
          check: key,
          gates,
          result: held.result,
          found: held.found,
          problem: held.problem,
          record_to_add: held.record_to_add,
          checked_at: new Date(held.at),
        };
  });
}

/** The checks that keep it from sending. */
export const failingOf = (checks: readonly ShownCheck[]) =>
  checks.filter(({ gates, result }) => gates && result === 'failed').map(({ check }) => check);

/** One entry of `mailboxes.pause_history`, the oldest first. The last one without `resumed_at` still holds. */
export const storedPauseShape = z.object({
  at: z.iso.datetime(),
  /** The key of `pauseSignals`. Null: a person paused it. */
  signal: z.string().nullable().default(null),
  why: z.string().default(''),
  by: z.uuid().nullable().default(null),
  via_login_id: z.uuid().nullable().default(null),
  /** The rows of `sequence_messages` behind it. */
  message_ids: z.array(z.uuid()).default([]),
  people_held: z.int().default(0),
  cap_before: z.int(),
  resumed_at: z.iso.datetime().nullable().default(null),
  resumed_by: z.uuid().nullable().default(null),
  cap_after: z.int().nullable().default(null),
});
export type StoredPause = z.output<typeof storedPauseShape>;
export const pausesOf = (stored: unknown): StoredPause[] => z.array(storedPauseShape).parse(stored);

/** `sequences.facts_used` and `sequences.claims_left_out`. */
export const factsUsedShape = z.array(z.object({ claim: z.string(), fact_id: z.uuid() }));
export const leftOutShape = z.array(z.object({ claim: z.string(), why: z.string() }));
