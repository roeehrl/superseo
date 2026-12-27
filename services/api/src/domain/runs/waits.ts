/** What a waiting run waits for, in the words of the screens. Chapter 21 section 15.1. */
import type { runWaitKindSchema } from '@superseo/api-contract/ops/main/run';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';

export type WaitKind = z.infer<typeof runWaitKindSchema>;

export interface Waiting {
  readonly for: WaitKind;
  readonly record: { kind: string; id: string } | null;
  readonly since: Date;
  readonly until: Date | null;
  readonly ends: string;
}

const kindOfRecord: Readonly<Record<string, WaitKind>> = {
  approval: 'approval',
  handoff: 'handoff',
  browser_session: 'handoff',
  fact: 'question',
  task: 'post_by_hand',
  run: 'subagent',
};

/** The records for which a person has to act. Every hand-off to a subagent is a wait too, and is none of them. */
const recordsOfAPerson = Object.keys(kindOfRecord).filter((kind) => kindOfRecord[kind] !== 'subagent');

/** Whether a wait stands before a person, as a condition on a column `waits_for`: what `waitOf` says of it. */
export const waitsForAPerson = (stored: RawBuilder<unknown>): RawBuilder<boolean> =>
  sql<boolean>`(${stored}->>'what' is distinct from 'no_model'
    and ${stored}#>>'{record,id}' is not null
    and ${stored}#>>'{record,kind}' = any(${recordsOfAPerson}::text[]))`;

const ends: Readonly<Record<WaitKind, string>> = {
  approval: 'It goes on once a person has decided, or without a yes when the time has passed.',
  handoff: 'It goes on once the browser is handed back, or ends the session when the time has passed.',
  question: 'It goes on once the question is answered, or without the answer when the time has passed.',
  post_by_hand: 'It goes on once the post is marked as made or as not made, or when the time has passed.',
  subagent: 'It goes on once the run that it started has ended.',
  no_model: 'No model answers now. It is tried again by itself.',
  event: 'It goes on once what it waits for has happened, or when the time has passed.',
};

/** `waits_for` of a run or of a step. */
export function waitOf(stored: unknown, since: Date, until: Date | null): Waiting | null {
  if (typeof stored !== 'object' || stored === null) return null;
  const { what, record } = stored as { what?: unknown; record?: { kind?: unknown; id?: unknown } | null };
  const named =
    typeof record?.kind === 'string' && typeof record.id === 'string'
      ? { kind: record.kind, id: record.id }
      : null;
  const kind = what === 'no_model' ? 'no_model' : (kindOfRecord[named?.kind ?? ''] ?? 'event');
  return { for: kind, record: named, since, until, ends: ends[kind] };
}
