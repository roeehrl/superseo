/** The end of a notice: someone acted on the thing, or it ended with nobody acting. Chapter 21 section 27. */
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { EventRow } from './api.ts';
import type { Rule } from './people.ts';
import { isRecord, type NoticeRow } from './rows.ts';
import { type About, readThing, type Thing, waitingStates } from './things.ts';
import { nudgeNow, startOf } from './timing.ts';

export const openStates = ['sent', 'nudged', 'escalated', 'snoozed'] as const;
export const isOpen = (notice: Pick<NoticeRow, 'state'>): boolean =>
  (openStates as readonly string[]).includes(notice.state);

/** Marks an open notice, by who changed its record. Without an event nobody is known to have acted. */
export async function endNotice(
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  notice: Pick<NoticeRow, 'id'>,
  by: Pick<EventRow, 'name' | 'caller_kind' | 'membership_id' | 'login_id'> | null,
): Promise<void> {
  const person =
    by !== null && (by.caller_kind === 'person' || by.caller_kind === 'person_agent') ? by : null;
  if (person !== null && person.membership_id !== null) {
    await machines.transition(call, {
      table: 'notifications',
      id: notice.id,
      to: 'acted',
      set: {
        acted_by: person.membership_id,
        acted_via_login_id: person.login_id,
        closed_event: person.name,
      },
      params: { acted_by: person.membership_id },
    });
    return;
  }
  await machines.transition(call, {
    table: 'notifications',
    id: notice.id,
    to: 'closed',
    set: { closed_event: by?.name ?? null },
  });
}

/** The number of the event that a notice was made from. */
const madeAt = (notice: Pick<NoticeRow, 'params'>): number =>
  isRecord(notice.params) ? Number(notice.params.event_number ?? 0) : 0;

/**
 * Ends the open notices about the record of an event, where the event says that it waits no more. One that
 * still waits may end at another time now: a dispute or a discussion is an answer, and nothing is decided
 * without the person after it. The nudge that was planned for that time goes with it.
 */
export async function settleBy(
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  rules: ReadonlyMap<string, Rule>,
  event: EventRow,
): Promise<void> {
  const notices = await call.trx
    .selectFrom('notifications')
    .selectAll()
    .where('state', 'in', openStates)
    .where((e) =>
      event.name === 'pause.ended'
        ? e('event', '=', 'pause.started')
        : e.and([e('record_kind', '=', event.record_kind), e('record_id', '=', event.record_id)]),
    )
    .orderBy('created_at')
    .execute();
  for (const notice of notices) {
    // An event that is handed on twice, or late, does not end a notice that was made after it.
    if (event.org_id !== null && event.number <= madeAt(notice)) continue;
    if (await isOver(call.trx, notice, event)) {
      await endNotice(call, machines, notice, event);
      continue;
    }
    const rule = rules.get(notice.event);
    if (rule === undefined || notice.urgency === 'fyi' || notice.state === 'snoozed') continue;
    const thing = await readThing(call.trx, notice);
    if (thing !== null) await keepTimes(call.trx, notice, rule, thing, call.clock.now());
  }
}

/** Puts the stored times of an open notice right, where its thing ends at another time than it was told. */
export async function keepTimes(
  trx: Trx,
  notice: NoticeRow,
  rule: Rule,
  thing: Pick<Thing, 'ends_at'>,
  now: Date,
): Promise<NoticeRow> {
  if (thing.ends_at?.getTime() === notice.ends_at?.getTime()) return notice;
  const set = {
    ends_at: thing.ends_at,
    next_nudge_at: nudgeNow(rule, startOf(notice, now), thing.ends_at, notice.next_nudge_at, now),
  };
  await trx.updateTable('notifications').set(set).where('id', '=', notice.id).execute();
  return { ...notice, ...set };
}

async function isOver(trx: Trx, notice: NoticeRow, event: EventRow): Promise<boolean> {
  const states = waitingStates[notice.event as keyof typeof waitingStates];
  if (states !== undefined && event.state_after !== null && !states.includes(event.state_after)) return true;
  // The state is the same, or the event names none: the record says what became of it.
  return notice.urgency !== 'fyi' && !(await stillWaits(trx, notice));
}

export const stillWaits = async (trx: Trx, notice: About): Promise<boolean> =>
  (await readThing(trx, notice))?.waits ?? false;
