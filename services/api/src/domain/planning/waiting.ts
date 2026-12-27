/**
 * What a decision that waits says about itself: until when, what is done then, and why it needs the person.
 * Chapter 21 section 26, chapter 28 section 4.
 */
import type { WaitsBecause } from '@superseo/api-contract/ops/main/plan';
import type { ReadContext } from '../../context.ts';
import { canUndo } from '../machines/index.ts';

interface Decision {
  readonly id: string;
  readonly state: string;
  readonly answer_by: Date | null;
  readonly default_action: string | null;
  readonly defaulted_at: Date | null;
}

const waitingStates: readonly string[] = ['proposed', 'in_discussion'];

/** `why` reads the conditions of the record. It is asked only for one that waits for a person. */
export async function showWaiting(
  ctx: ReadContext,
  kind: 'plan_item' | 'campaign' | 'revision',
  row: Decision,
  why: () => Promise<WaitsBecause[]>,
) {
  const defaulted_at = row.defaulted_at?.toISOString() ?? null;
  const can_undo = defaulted_at !== null && (await canUndo(ctx.trx, kind, { ...row }));
  if (!waitingStates.includes(row.state)) {
    return { answer_by: null, default_action: null, waits_because: [], defaulted_at, can_undo };
  }
  const waits = row.default_action !== 'accept';
  const because = waits ? await why() : [];
  return {
    answer_by: row.answer_by?.toISOString() ?? null,
    default_action: waits ? ('wait' as const) : ('accept' as const),
    // With nothing left that speaks against it, a person's own answer is what holds it back.
    waits_because: waits && because.length === 0 ? (['answered'] as WaitsBecause[]) : because,
    defaulted_at,
    can_undo,
  };
}

/** Whether a person took the default back, so that a later change of the record does not start it again. */
export async function wasUndone(ctx: ReadContext, kind: string, id: string): Promise<boolean> {
  const event = await ctx.trx
    .selectFrom('events')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', kind)
    .where('record_id', '=', id)
    .where('name', '=', 'decision.undone')
    .limit(1)
    .executeTakeFirst();
  return event !== undefined;
}

/** Texts that say the same, whatever their case, their spaces and the marks at their end. */
export const sameWords = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{Pd}]+/gu, ' ')
    .replace(/^[\s"'.,;:!?]+|[\s"'.,;:!?]+$/gu, '');
