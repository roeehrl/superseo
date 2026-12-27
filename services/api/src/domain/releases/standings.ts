/** The rows of `standing_approvals` as a page and an agent read them. Chapter 18a sections 8.10 and 8.11. */
import type { TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { StandingApprovalState } from '@superseo/api-contract/manifest/machines/standing_approval';
import {
  type StandingKind,
  standingKind,
  standingLimits,
  standingTripRule,
  standingTripRules,
} from '@superseo/api-contract/manifest/standing-kinds';
import { RefusedError, refuse, type Wire } from '@superseo/api-contract/ops';
import type { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import type { Trx } from '@superseo/db';
import type { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { type Desk, describeStanding, type StandingRow, shownHash } from '../release/index.ts';
import type { Load } from '../release/payload.ts';
import { releasedUnder, zoneOf } from '../release/slots.ts';
import { addDays, localTime, weekdayOf, weekOf } from '../release/zone.ts';
import { isTold } from './approvals.ts';
import { callerMayApprove } from './approvers.ts';
import { checkPossible, heldBy } from './held-by.ts';
import { leftUntil, openNotices } from './left-until.ts';
import { namesOf } from './names.ts';
import { onlyTextKind, shownScope } from './scope-words.ts';
import { pointingOf, sentenceFor } from './standing-refs.ts';

export type ShownStanding = Wire<z.output<typeof standingApprovalSchema>>;
type Trip = NonNullable<NonNullable<ShownStanding['paused']>['trip']>;

const day = 86_400_000;

/** The desk of a call that only reads. The parts of the release rule that change a state are not for it. */
export const readingDesk = (ctx: ReadContext): Desk => ({
  call: ctx.port,
  trx: ctx.trx,
  orgId: ctx.orgId,
  now: ctx.now,
  hard: ctx.hard,
  transition: () => {
    throw new Error(`${ctx.operation} reads, and changes no state`);
  },
});

export const selectStandings = (trx: Trx, orgId: string) =>
  trx.selectFrom('standing_approvals').selectAll().where('org_id', '=', orgId);

export async function findStanding(ctx: ReadContext, id: string): Promise<StandingRow> {
  const row = await selectStandings(ctx.trx, ctx.orgId).where('id', '=', id).executeTakeFirst();
  if (row === undefined) throw refuse.notFound('standing approval');
  ctx.inScope(row.product_id);
  return row;
}

/** How many of a load leave on one day. New people start from Monday to Friday, as the release rule spreads them. */
function onDay(load: Load, first: string, date: string): number {
  let left = load.units;
  for (let at = first; left > 0 && at <= date; at = addDays(at, 1)) {
    if (load.units > 1 && weekdayOf(at) > 5) continue;
    const today = Math.min(left, load.per_day);
    if (at === date) return today;
    left -= today;
  }
  return 0;
}

/** What the caps have counted already, today and in this week, by the days of the organization. */
export function usedOf(released: Awaited<ReturnType<typeof releasedUnder>>, now: Date, zone: string) {
  const today = localTime(now, zone).date;
  const monday = weekOf(today);
  const on = (date: string) =>
    released.reduce(
      (sum, { load, leaves_at }) => sum + onDay(load, localTime(leaves_at, zone).date, date),
      0,
    );
  const week = Array.from({ length: 7 }, (_, index) => on(addDays(monday, index)));
  return { today: on(today), this_week: week.reduce((sum, count) => sum + count, 0) };
}

/** Of the requests that a standing approval covered, those that waited for a person. */
async function heldCounts(ctx: ReadContext, ids: readonly string[]): Promise<ReadonlyMap<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('approvals')
    .select(({ fn }) => ['held_under_id', fn.countAll<string>().as('count')])
    .where('org_id', '=', ctx.orgId)
    .where('held_under_id', 'in', [...ids])
    .where(isTold)
    .groupBy('held_under_id')
    .execute();
  return new Map(rows.map((row) => [row.held_under_id ?? '', Number(row.count)]));
}

/** Why nobody could give this scope as things are: what changed since it was proposed or given. */
async function noLongerPossible(ctx: ReadContext, row: StandingRow): Promise<string | null> {
  if (row.state === 'ended' || row.state === 'declined') return null;
  try {
    await checkPossible(ctx, row);
    if (row.product_id !== null) await describeStanding(readingDesk(ctx), row);
    return null;
  } catch (error) {
    if (error instanceof RefusedError) return error.message;
    throw error;
  }
}

const byAgent = (by: string | null, via: string | null = null): ActorRef => ({ by, via });

const actorsIn = (row: StandingRow): ActorRef[] => [
  { by: row.proposed_by, via: row.proposed_via_login_id, run: row.proposed_run_id },
  byAgent(row.given_by),
  byAgent(row.declined_by),
  byAgent(row.tightened_by, row.tightened_via_login_id),
  byAgent(row.renewed_by),
  byAgent(row.resumed_by),
  byAgent(row.paused_by, row.paused_via_login_id),
  byAgent(row.ended_by, row.ended_via_login_id),
  byAgent(row.rule_read_by),
];

export const capsOf = (caps: unknown): { per_day: number | null; per_week: number | null } => {
  const { per_day = null, per_week = null } = caps as { per_day?: number; per_week?: number };
  return { per_day, per_week };
};

export async function showStandings(
  ctx: ReadContext,
  rows: readonly StandingRow[],
): Promise<ShownStanding[]> {
  const ids = rows.map(({ id }) => id);
  const names = await namesOf(ctx, rows.map(pointingOf));
  const named = await actorsOf(ctx, rows.flatMap(actorsIn));
  const held = await heldCounts(ctx, ids);
  const left = await leftUntil(ctx, 'standing_approval', ids);
  const notices = await openNotices(ctx, 'standing_approval', ids);
  const mayApprove = callerMayApprove(ctx);
  const zone = await zoneOf(ctx.trx, ctx.orgId);
  const shown: ShownStanding[] = [];
  for (const row of rows) {
    const kind = row.kind as StandingKind;
    const pointing = pointingOf(row);
    const name = names(pointing, 'own_channel');
    const released = await releasedUnder(ctx.trx, ctx.orgId, row.id);
    const gone = released.filter((item) => item.left).map(({ leaves_at }) => leaves_at.getTime());
    const isActive = row.state === 'active';
    shown.push({
      id: row.id,
      state: row.state as StandingApprovalState,
      kind,
      ...pointing,
      product: name.product,
      place: name.place,
      text_tier: name.text_tier as TextTier | null,
      account: name.account,
      mailbox: name.mailbox,
      campaign: name.campaign,
      route: row.route as ShownStanding['route'],
      text_kind: onlyTextKind(row.scope),
      scope: shownScope(row.scope),
      sentence: sentenceFor(row, name),
      scope_hash: row.fingerprint,
      fingerprint: shownHash(row.fingerprint),
      caps: capsOf(row.caps),
      caps_count: standingKind(kind).caps_count,
      used: usedOf(released, ctx.now, zone),
      budget_cents: Number(row.budget_cents),
      spent_cents: Number(row.spent_cents),
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      ends_soon:
        isActive && row.ends_at.getTime() - ctx.now.getTime() <= standingLimits.ending_soon_days * day,
      hold_minutes: row.hold_minutes,
      proposed: {
        kind: row.proposed_by_kind as ShownStanding['proposed']['kind'],
        by: named({ by: row.proposed_by, via: row.proposed_via_login_id, run: row.proposed_run_id }),
        run_id: row.proposed_run_id,
        at: row.created_at,
        reason: row.proposed_reason,
      },
      given_at: row.given_at,
      given_by: named(byAgent(row.given_by)),
      declined_at: row.declined_at,
      declined_by: named(byAgent(row.declined_by)),
      decline_reason: row.decline_reason,
      tightened_at: row.tightened_at,
      tightened_by: named(byAgent(row.tightened_by, row.tightened_via_login_id)),
      renewed_at: row.renewed_at,
      renewed_by: named(byAgent(row.renewed_by)),
      resumed_at: row.resumed_at,
      resumed_by: named(byAgent(row.resumed_by)),
      paused:
        row.state !== 'paused' || row.paused_at === null
          ? null
          : {
              at: row.paused_at,
              by: named(byAgent(row.paused_by, row.paused_via_login_id)),
              reason: row.pause_reason,
              trip: row.trip as Trip | null,
              says: row.trip === null ? null : standingTripRule(row.trip as Trip).what,
              record:
                row.trip_record_kind === null || row.trip_record_id === null
                  ? null
                  : { kind: row.trip_record_kind, id: row.trip_record_id },
              resume_refused_while:
                row.trip === null ? null : standingTripRule(row.trip as Trip).resume_refused_while,
              rule_read_at: row.rule_read_at,
            },
      ended:
        row.ended_at === null
          ? null
          : {
              at: row.ended_at,
              by: named(byAgent(row.ended_by, row.ended_via_login_id)),
              reason: row.end_reason,
              replaced_by_id: row.replaced_by_id,
            },
      went_out: { count: gone.length, last_at: gone.length === 0 ? null : new Date(Math.max(...gone)) },
      leaves_later: released.length - gone.length,
      held: held.get(row.id) ?? 0,
      stopped_by: isActive ? await heldBy(ctx, row) : null,
      no_longer_possible: await noLongerPossible(ctx, row),
      left_until: left.get(row.id) ?? null,
      notice: notices.get(row.id) ?? null,
      may_approve: ['proposed', 'active', 'paused'].includes(row.state) ? await mayApprove(row) : null,
      created_at: row.created_at,
    });
  }
  return shown;
}

export async function showStanding(ctx: ReadContext, row: StandingRow): Promise<ShownStanding> {
  const [shown] = await showStandings(ctx, [row]);
  if (shown === undefined) throw new Error('A row that is shown has an answer');
  return shown;
}

/** What makes one of this kind stop itself. */
export const tripsOf = (kind: StandingKind) =>
  standingTripRules
    .filter(({ kinds }) => (kinds as readonly StandingKind[]).includes(kind))
    .map(({ key, what, also_pauses, resume_refused_while }) => ({
      key,
      what,
      also_pauses,
      resume_refused_while,
    }));

type Moment =
  | 'proposed'
  | 'given'
  | 'declined'
  | 'tightened'
  | 'renewed'
  | 'paused'
  | 'rule_read'
  | 'resumed'
  | 'left'
  | 'ended';

/**
 * What became of it, the earliest first. It is read from the row itself, which holds the last of each act: the
 * events are kept for 14 days, and a standing approval may work for 90.
 */
export async function historyOf(ctx: ReadContext, row: StandingRow) {
  const snoozed = await ctx.trx
    .selectFrom('notifications')
    .select(['updated_at', 'snoozed_until', 'snoozed_by', 'snoozed_via_login_id'])
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'standing_approval')
    .where('record_id', '=', row.id)
    .where('state', '=', 'snoozed')
    .where('snoozed_until', '>', ctx.now)
    .execute();
  const named = await actorsOf(ctx, [
    ...actorsIn(row),
    ...snoozed.map((one) => ({ by: one.snoozed_by, via: one.snoozed_via_login_id })),
  ]);
  const line = (what: Moment, at: Date | null, ref: ActorRef, reason: string | null = null) =>
    at === null ? [] : [{ at, what, by: named(ref), reason }];
  return [
    ...line(
      'proposed',
      row.created_at,
      { by: row.proposed_by, via: row.proposed_via_login_id, run: row.proposed_run_id },
      row.proposed_reason,
    ),
    ...line('given', row.given_at, byAgent(row.given_by)),
    ...line('declined', row.declined_at, byAgent(row.declined_by), row.decline_reason),
    ...line('tightened', row.tightened_at, byAgent(row.tightened_by, row.tightened_via_login_id)),
    ...line('renewed', row.renewed_at, byAgent(row.renewed_by)),
    ...line(
      'paused',
      row.paused_at,
      byAgent(row.paused_by, row.paused_via_login_id),
      row.pause_reason ?? (row.trip === null ? null : standingTripRule(row.trip as Trip).what),
    ),
    ...line('rule_read', row.rule_read_at, byAgent(row.rule_read_by)),
    ...line('resumed', row.resumed_at, byAgent(row.resumed_by)),
    ...snoozed.flatMap((one) =>
      one.snoozed_until === null
        ? []
        : line(
            'left',
            one.updated_at,
            { by: one.snoozed_by, via: one.snoozed_via_login_id },
            one.snoozed_until.toISOString(),
          ),
    ),
    ...line('ended', row.ended_at, byAgent(row.ended_by, row.ended_via_login_id), row.end_reason),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
}
