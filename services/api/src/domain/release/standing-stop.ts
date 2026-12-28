/** How a standing approval stops: by a trip, by a person, by its end. What has not left does not leave. */
import { standingLimits, standingTripRule } from '@superseo/api-contract/manifest/standing-kinds';
import { refuse } from '@superseo/api-contract/ops';
import type { RecordRef, ReleasePayload, StandingTripKey } from '@superseo/api-contract/ports';
import type { StandingApprovals } from '@superseo/db';
import type { Selectable } from 'kysely';
import { type Act, follow } from './desk.ts';
import { timesOf } from './payload.ts';
import { type ApprovalRow, cancelRow } from './rows.ts';

export type StandingRow = Selectable<StandingApprovals>;

export async function lockStanding(desk: Act, id: string): Promise<StandingRow> {
  const row = await desk.trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('standing approval');
  return row;
}

/**
 * Cancels the rows of a standing approval of which nothing left, and that are not leaving at this moment.
 * Answers how many. A sequence that already wrote to somebody goes on: that yes is part of the history.
 */
export async function stopUnsent(
  desk: Act,
  standingId: string,
  reason: string,
  which: (row: ApprovalRow) => boolean = () => true,
): Promise<number> {
  const found = await desk.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('standing_approval_id', '=', standingId)
    .where('state', '=', 'approved')
    .where('sends_done', '=', 0)
    .where('sending_since', 'is', null)
    .forUpdate()
    .execute();
  const rows = found.filter(which);
  for (const row of rows) await cancelRow(desk, row, { reason });
  return rows.length;
}

/** After an earlier end was set: what would leave, or go on, past it is outside the scope now. */
export const stopPastEnd = (desk: Act, standingId: string, endsAt: Date): Promise<number> =>
  stopUnsent(desk, standingId, 'Its standing approval now ends before it', ({ leaves_at, payload }) => {
    const last = timesOf(payload as ReleasePayload).ends_at;
    return (leaves_at !== null && leaves_at >= endsAt) || (last !== null && last > endsAt);
  });

export interface PauseCause {
  /** Null when a person paused it, or when the person who gave it may no longer approve. */
  readonly trip: StandingTripKey | null;
  readonly record: RecordRef | null;
  readonly reason: string;
}

/** Pauses it, and cancels its unsent items. False when it was not active. */
export async function pauseItself(desk: Act, id: string, cause: PauseCause): Promise<boolean> {
  const paused = await follow(desk, 'standing_approvals', id, {
    from: ['active'],
    to: 'paused',
    set: {
      trip: cause.trip,
      trip_record_kind: cause.record?.kind ?? null,
      trip_record_id: cause.record?.id ?? null,
      pause_reason: cause.reason,
      // The platform paused it, inside whoever's call it was.
      paused_by: null,
      paused_via_login_id: null,
      ...(cause.trip === 'rule_changed' ? { rule_read_at: null, rule_read_by: null } : {}),
    },
    event: 'standing.paused',
    params: { trip: cause.trip, reason: cause.reason },
  });
  if (paused === null) return false;
  await stopUnsent(desk, id, `Its standing approval was paused: ${cause.reason}`);
  return true;
}

export const tripIt = (desk: Act, id: string, trip: StandingTripKey, record: RecordRef): Promise<boolean> =>
  pauseItself(desk, id, { trip, record, reason: standingTripRule(trip).what });

const ruleChangedText = () => standingTripRule('rule_changed').what;

/** Whether a paused standing approval still requires a person to read a tightened rule before resuming. */
export const hasUnreadRuleChange = (
  row: Pick<StandingRow, 'state' | 'trip' | 'pause_reason' | 'rule_read_at'>,
): boolean =>
  row.state === 'paused' &&
  row.rule_read_at === null &&
  (row.trip === 'rule_changed' || (row.pause_reason?.includes(ruleChangedText()) ?? false));

/**
 * The rule of its place was tightened while it was paused already. It stays paused, and from now on a person
 * has to read this change before it is resumed, whatever paused it and whatever they read before. When it was
 * already paused for another structured trip, preserve that trip and its record metadata.
 */
export async function noteRuleChange(desk: Act, id: string, record: RecordRef): Promise<void> {
  const row = await lockStanding(desk, id);
  if (row.state !== 'paused') return;
  const what = ruleChangedText();
  const hasOtherTrip = row.trip !== null && row.trip !== 'rule_changed';
  const before = row.trip === 'rule_changed' ? null : row.pause_reason;
  const pause_reason = before === null ? what : before.includes(what) ? before : `${before}. ${what}`;
  await desk.trx
    .updateTable('standing_approvals')
    .set({
      ...(hasOtherTrip
        ? {}
        : {
            trip: 'rule_changed',
            trip_record_kind: record.kind,
            trip_record_id: record.id,
          }),
      pause_reason,
      rule_read_at: null,
      rule_read_by: null,
    })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .execute();
}

/** Ends it. `replaced_by_id` is the newer one that takes its scope. */
export async function endItself(
  desk: Act,
  id: string,
  why: { reason: string; replaced_by_id?: string },
): Promise<boolean> {
  const ended = await follow(desk, 'standing_approvals', id, {
    from: ['proposed', 'active', 'paused'],
    to: 'ended',
    set: { end_reason: why.reason, replaced_by_id: why.replaced_by_id ?? null },
    event: 'standing.ended',
    params: { reason: why.reason },
  });
  if (ended === null) return false;
  await stopUnsent(desk, id, `Its standing approval ended: ${why.reason}`);
  return true;
}

/** A model call and a paid source under a standing approval count against its budget. 1 cent is 10,000 micros. */
export async function spend(desk: Act, id: string, micros: number): Promise<{ spent: boolean }> {
  if (!Number.isSafeInteger(micros) || micros < 0) throw new Error(`Not a cost: ${micros}`);
  const row = await lockStanding(desk, id);
  const part = Number(row.spent_part_micros) + micros;
  const cents = Number(row.spent_cents) + Math.floor(part / 10_000);
  await desk.trx
    .updateTable('standing_approvals')
    .set({ spent_cents: cents, spent_part_micros: part % 10_000 })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .execute();
  const spent = cents >= Number(row.budget_cents);
  if (spent) await tripIt(desk, id, 'budget', { kind: 'standing_approval', id });
  return { spent };
}

export const budgetSpent = (row: StandingRow): boolean => Number(row.spent_cents) >= Number(row.budget_cents);

/** One more item in a row that failed a check or that the second reader refused. The third pauses it. */
export async function countOneMiss(desk: Act, id: string, record: RecordRef): Promise<number> {
  const row = await desk.trx
    .updateTable('standing_approvals')
    .set((eb) => ({ miss_streak: eb('miss_streak', '+', 1) }))
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .where('state', '=', 'active')
    .returning('miss_streak')
    .executeTakeFirst();
  if (row === undefined) return 0;
  if (row.miss_streak >= standingLimits.sent_back_after_misses) await tripIt(desk, id, 'sent_back', record);
  return row.miss_streak;
}
