/**
 * The people in sequences while something stops: holding them, letting them go on, and stopping them for good.
 * Chapter 14 sections 4.4, 6.1 and 7, chapter 21 section 12.
 *
 * Each is a part of an act on another record, a mailbox or an entry of the do-not-contact list. So the platform
 * moves them by the machine, whoever called, as the release rule moves what follows an approval.
 */
import type {
  enrollmentStoppedReasonSchema,
  heldReasonSchema,
} from '@superseo/api-contract/ops/main/outreach';
import { defaultHours, nextSendingTime, zoneOf } from '@superseo/guardrails/sending';
import { sendingHoursShape } from '@superseo/guardrails/shapes';
import { sql } from 'kysely';
import type { z } from 'zod';
import { type Act, follow } from '../release/desk.ts';

export type HeldReason = z.infer<typeof heldReasonSchema>;
export type StoppedReason = z.infer<typeof enrollmentStoppedReasonSchema>;

const goingOn = ['scheduled', 'waiting'] as const;
/** The states in which a person can still be written to. */
export const openStates = [...goingOn, 'held'] as const;
/** The states of an email that has not left and may still. One that is tried again was not sent. */
export const unsentStates = ['planned', 'retrying'] as const;
/** The states of a sequence that was released and has not ended. */
export const releasedStates = ['running', 'paused_itself', 'paused'] as const;

/**
 * Holds everybody who has a step left in the released sequences of a mailbox. They keep their place. Somebody
 * who had the last step only waits for an answer, and an answer is read while the mailbox is stopped. When the
 * mailbox itself stopped, its running sequences pause themselves with it (chapter 21 section 12).
 */
export async function holdPeople(desk: Act, mailboxId: string, reason: HeldReason): Promise<number> {
  const people = await desk.trx
    .selectFrom('sequence_enrollments as e')
    .innerJoin('sequences as s', (join) =>
      join.onRef('s.org_id', '=', 'e.org_id').onRef('s.id', '=', 'e.sequence_id'),
    )
    .select('e.id')
    .where('e.org_id', '=', desk.orgId)
    .where('s.mailbox_id', '=', mailboxId)
    .where('s.state', 'in', releasedStates)
    .where('e.state', 'in', goingOn)
    .where((eb) =>
      eb(
        'e.step_sent',
        '<',
        eb
          .selectFrom('sequence_steps as t')
          .select(({ fn }) => fn.countAll<number>().as('steps'))
          .whereRef('t.org_id', '=', 'e.org_id')
          .whereRef('t.sequence_id', '=', 'e.sequence_id'),
      ),
    )
    .orderBy('e.id')
    .execute();
  let held = 0;
  for (const { id } of people) {
    const moved = await follow(desk, 'sequence_enrollments', id, {
      from: goingOn,
      to: 'held',
      set: { held_reason: reason, held_until: null },
    });
    if (moved !== null) held += 1;
  }
  if (reason === 'mailbox_stopped') await pauseSequences(desk, mailboxId);
  return held;
}

async function pauseSequences(desk: Act, mailboxId: string): Promise<void> {
  const running = await desk.trx
    .selectFrom('sequences as s')
    .innerJoin('mailboxes as m', (join) =>
      join.onRef('m.org_id', '=', 's.org_id').onRef('m.id', '=', 's.mailbox_id'),
    )
    .select(['s.id', 'm.address'])
    .where('s.org_id', '=', desk.orgId)
    .where('s.mailbox_id', '=', mailboxId)
    .where('s.state', '=', 'running')
    .orderBy('s.id')
    .execute();
  for (const { id, address } of running) {
    await follow(desk, 'sequences', id, {
      from: ['running'],
      to: 'paused_itself',
      set: { state_reason: `Its mailbox ${address} stopped sending.` },
      event: 'sequence.paused_itself',
      params: { mailbox_id: mailboxId },
    });
  }
}

/**
 * Lets go on whom `holdPeople` held. What fell due in the meantime is planned from now on and inside the hours,
 * because nothing is caught up. The day's cap spreads it when it is sent.
 */
export async function releasePeople(desk: Act, mailboxId: string, reason: HeldReason): Promise<number> {
  const people = await desk.trx
    .selectFrom('sequence_enrollments as e')
    .innerJoin('sequences as s', (join) =>
      join.onRef('s.org_id', '=', 'e.org_id').onRef('s.id', '=', 'e.sequence_id'),
    )
    .innerJoin('mailboxes as m', (join) =>
      join.onRef('m.org_id', '=', 's.org_id').onRef('m.id', '=', 's.mailbox_id'),
    )
    .innerJoin('lead_people as p', (join) =>
      join.onRef('p.org_id', '=', 'e.org_id').onRef('p.id', '=', 'e.lead_person_id'),
    )
    .innerJoin('organizations as o', 'o.id', 'e.org_id')
    .select((eb) => [
      'e.id',
      'e.next_send_at',
      'p.timezone',
      'o.time_zone',
      's.sending_hours',
      's.not_before',
      'm.sending_hours as mailbox_hours',
      // Who was held in the wait after a step still waits those days, counted from the send.
      eb
        .selectFrom('sequence_messages as x')
        .innerJoin('sequence_steps as t', (join) =>
          join
            .onRef('t.org_id', '=', 'x.org_id')
            .onRef('t.sequence_id', '=', 'x.sequence_id')
            .on('t.position', '=', sql<number>`x.position + 1`),
        )
        .select(sql<Date>`x.sent_at + make_interval(days => t.wait_days)`.as('due'))
        .whereRef('x.org_id', '=', 'e.org_id')
        .whereRef('x.enrollment_id', '=', 'e.id')
        .whereRef('x.position', '=', 'e.step_sent')
        .as('wait_over_at'),
    ])
    .where('e.org_id', '=', desk.orgId)
    .where('s.mailbox_id', '=', mailboxId)
    .where('e.state', '=', 'held')
    .where('e.held_reason', '=', reason)
    .orderBy('e.id')
    .execute();
  let gone = 0;
  for (const person of people) {
    const hours = sendingHoursShape.catch(defaultHours).parse(person.sending_hours ?? person.mailbox_hours);
    const due = Math.max(
      desk.now.getTime(),
      (person.next_send_at ?? person.wait_over_at)?.getTime() ?? 0,
      person.not_before?.getTime() ?? 0,
    );
    const zone = zoneOf(person.timezone, person.time_zone);
    const moved = await follow(desk, 'sequence_enrollments', person.id, {
      from: ['held'],
      to: 'scheduled',
      set: { held_reason: null, held_until: null, next_send_at: nextSendingTime(new Date(due), zone, hours) },
    });
    if (moved !== null) gone += 1;
  }
  return gone;
}

/** What a stop did: who gets no more, how many of their emails had not left, and in which sequences. */
export interface Stopped {
  readonly people: number;
  readonly messages: number;
  readonly sequence_ids: readonly string[];
}

/**
 * Stops these people for good, in every sequence they are in, and cancels what had not left. An email that is
 * being tried again is refused by the check before its send, because the person is stopped.
 */
export async function stopPeople(
  desk: Act,
  enrollmentIds: readonly string[],
  reason: StoppedReason,
  why: string,
): Promise<Stopped> {
  const sequences = new Set<string>();
  let people = 0;
  let messages = 0;
  for (const id of enrollmentIds) {
    const moved = await follow(desk, 'sequence_enrollments', id, {
      from: openStates,
      to: 'stopped',
      set: { stopped_reason: reason, held_reason: null },
    });
    if (moved === null) continue;
    people += 1;
    sequences.add(String(moved.sequence_id));
    const unsent = await desk.trx
      .selectFrom('sequence_messages')
      .select('id')
      .where('org_id', '=', desk.orgId)
      .where('enrollment_id', '=', id)
      .where('state', '=', 'planned')
      .execute();
    for (const message of unsent) {
      const cancelled = await follow(desk, 'sequence_messages', message.id, {
        from: ['planned'],
        to: 'cancelled',
        set: { state_reason: why },
      });
      if (cancelled !== null) messages += 1;
    }
  }
  return { people, messages, sequence_ids: [...sequences] };
}
