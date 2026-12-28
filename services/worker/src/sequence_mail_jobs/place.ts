/** One person in a sequence: what stands of them, where their next mail moves to, and how they end. Chapter 21 section 12. */
import { deskOf, follow } from '@superseo/api/domain/release/desk';
import { closeUsed } from '@superseo/api/domain/release/sender';
import { openStates, type StoppedReason, stopPeople } from '@superseo/api/outreach';
import { defaultHours, nextSendingTime, zoneOf } from '@superseo/guardrails/sending';
import { type SendingHours, sendingHoursShape } from '@superseo/guardrails/shapes';
import type { WriteContext } from '../api.ts';
import { type Later, later } from '../define.ts';

export interface Payload {
  readonly org_id: string;
  readonly sequence_id: string;
  readonly enrollment_id: string;
}

const isUnsent = (state: string) => state === 'planned' || state === 'retrying';

/** Reads and locks the sequence and the person. Null: one of them is gone. */
export async function readPlace(ctx: WriteContext, { sequence_id, enrollment_id }: Payload) {
  const { trx, orgId } = ctx;
  const sequence = await trx
    .selectFrom('sequences')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', sequence_id)
    .forUpdate()
    .executeTakeFirst();
  const enrollment = await trx
    .selectFrom('sequence_enrollments')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', enrollment_id)
    .where('sequence_id', '=', sequence_id)
    .forUpdate()
    .executeTakeFirst();
  if (sequence === undefined || enrollment === undefined || sequence.mailbox_id === null) return null;
  const mailbox = await trx
    .selectFrom('mailboxes')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', sequence.mailbox_id)
    .executeTakeFirstOrThrow();
  const person = await trx
    .selectFrom('lead_people as p')
    .innerJoin('organizations as o', 'o.id', 'p.org_id')
    .select(['p.email', 'p.timezone', 'o.time_zone'])
    .where('p.org_id', '=', orgId)
    .where('p.id', '=', enrollment.lead_person_id)
    .executeTakeFirstOrThrow();
  const messages = await trx
    .selectFrom('sequence_messages as m')
    .innerJoin('sequence_steps as t', (join) =>
      join.onRef('t.org_id', '=', 'm.org_id').onRef('t.id', '=', 'm.step_id'),
    )
    .select([
      'm.id',
      'm.position',
      'm.subject',
      'm.body',
      'm.state',
      'm.attempts',
      'm.scheduled_at',
      'm.next_try_at',
      'm.sent_at',
      'm.rfc_message_id',
      't.wait_days',
    ])
    .where('m.org_id', '=', orgId)
    .where('m.enrollment_id', '=', enrollment_id)
    .orderBy('m.position')
    .execute();
  const hours: SendingHours = sendingHoursShape
    .catch(defaultHours)
    .parse(sequence.sending_hours ?? mailbox.sending_hours);
  return {
    sequence,
    enrollment,
    mailbox,
    messages,
    next: messages.find(({ state }) => isUnsent(state)) ?? null,
    to: (person.email ?? '').toLowerCase(),
    org_zone: zoneOf(null, person.time_zone),
    zone: zoneOf(person.timezone, person.time_zone),
    hours,
  };
}
export type Place = NonNullable<Awaited<ReturnType<typeof readPlace>>>;
export type Message = Place['messages'][number];

/** Writes the time of the next mail on the person and on the mail, so that every reader sees the same one. */
export async function moveTo(ctx: WriteContext, { enrollment, next }: Place, at: Date): Promise<void> {
  await ctx.trx
    .updateTable('sequence_enrollments')
    .set({ next_send_at: at })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', enrollment.id)
    .where('state', 'in', openStates)
    .execute();
  if (next === null) return;
  await ctx.trx
    .updateTable('sequence_messages')
    .set({ scheduled_at: at, ...(next.state === 'retrying' ? { next_try_at: at } : {}) })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', next.id)
    .where('state', 'in', ['planned', 'retrying'])
    .execute();
}

/** Moves the next mail into the hours from `from` on. One that no longer fits before the last day is dropped. */
export async function putOff(
  ctx: WriteContext,
  place: Place,
  from: Date,
  because: string,
): Promise<Later | undefined> {
  const at = nextSendingTime(from, place.zone, place.hours);
  const { not_after } = place.sequence;
  if (not_after !== null && at >= not_after) {
    await stopPerson(ctx, place, 'not_after', 'The last day of the sequence came first');
    return undefined;
  }
  await moveTo(ctx, place, at);
  return later(at, because);
}

/** The stop of a person cancels what was planned. What is being tried again is skipped by the sender (21 section 12). */
export async function skipRetried(ctx: WriteContext, enrollmentId: string, why: string): Promise<void> {
  const rows = await ctx.trx
    .selectFrom('sequence_messages')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('enrollment_id', '=', enrollmentId)
    .where('state', '=', 'retrying')
    .execute();
  for (const { id } of rows) {
    await follow(deskOf(ctx), 'sequence_messages', id, {
      from: ['retrying'],
      to: 'skipped',
      set: { state_reason: why, next_try_at: null },
    });
  }
}

const touchLastWritten = async (ctx: WriteContext, enrollmentId: string) => {
  const row = await ctx.trx
    .selectFrom('sequence_enrollments')
    .select('lead_person_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', enrollmentId)
    .executeTakeFirst();
  if (row === undefined) return;
  await ctx.trx
    .updateTable('lead_people')
    .set({ last_written_at: ctx.now })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.lead_person_id)
    .execute();
};

/** Ends one person for good, and the sequence with them when they were the last. */
export async function stopPerson(
  ctx: WriteContext,
  { sequence, enrollment }: Pick<Place, 'sequence' | 'enrollment'>,
  reason: StoppedReason,
  why: string,
): Promise<void> {
  await stopPeople(deskOf(ctx), [enrollment.id], reason, why);
  await skipRetried(ctx, enrollment.id, why);
  await touchLastWritten(ctx, enrollment.id);
  await finishWhenOver(ctx, sequence.id);
}

/** The address did not take a mail, and nobody said that it does not exist. */
export async function markRisky(ctx: WriteContext, personId: string): Promise<void> {
  await ctx.trx
    .updateTable('lead_people')
    .set({ email_check: 'risky' })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', personId)
    .where('email_check', '<>', 'bad')
    .execute();
}

/** This mail never leaves, and nothing after it does. */
export async function skipMessage(
  ctx: WriteContext,
  place: Place,
  message: Message,
  reason: StoppedReason,
  why: string,
): Promise<void> {
  await follow(deskOf(ctx), 'sequence_messages', message.id, {
    from: ['planned', 'retrying'],
    to: 'skipped',
    set: { state_reason: why, next_try_at: null },
  });
  if (reason === 'bounce') await markRisky(ctx, place.enrollment.lead_person_id);
  await stopPerson(ctx, place, reason, why);
}

/** Every person reached an end (21 section 12 row 11). */
export async function finishWhenOver(ctx: WriteContext, sequenceId: string): Promise<void> {
  const open = await ctx.trx
    .selectFrom('sequence_enrollments')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('sequence_id', '=', sequenceId)
    .where('state', 'in', openStates)
    .limit(1)
    .executeTakeFirst();
  if (open === undefined) await finish(ctx, sequenceId);
}

/** The task of an approval whose sends are over. One that a person took back meanwhile stays with them. */
export async function endTask(ctx: WriteContext, taskId: string | null): Promise<void> {
  if (taskId === null) return;
  await follow(deskOf(ctx), 'tasks', taskId, { from: ['sending'], to: 'done', event: 'task.done' });
}

/**
 * The sequence is finished, and with it what was approved: nothing more leaves under it (19 section 9 step 14). While
 * a send of it is marked as under way nobody knows yet whether that one counts, and its last day closes it.
 */
async function finish(ctx: WriteContext, sequenceId: string): Promise<void> {
  const moved = await follow(deskOf(ctx), 'sequences', sequenceId, {
    from: ['running'],
    to: 'finished',
    event: 'sequence.finished',
  });
  if (typeof moved?.approval_id !== 'string') return;
  const approval = await ctx.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', moved.approval_id)
    .where('state', '=', 'approved')
    .where('sending_since', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (approval === undefined) return;
  await closeUsed(deskOf(ctx), approval);
  await endTask(ctx, approval.task_id);
}

/** The wait after a step is over, or the last day came: who had every step is done. */
export const done = async (ctx: WriteContext, enrollmentId: string) => {
  await follow(deskOf(ctx), 'sequence_enrollments', enrollmentId, { from: ['waiting'], to: 'done' });
  await touchLastWritten(ctx, enrollmentId);
};

/** Its last day passed: what was not sent is cancelled for good, and the sequence is finished. */
export async function endSequence(ctx: WriteContext, sequenceId: string): Promise<void> {
  const why = 'The last day of the sequence passed';
  const people = await ctx.trx
    .selectFrom('sequence_enrollments as e')
    .select((eb) => [
      'e.id',
      'e.state',
      eb
        .exists(
          eb
            .selectFrom('sequence_messages as m')
            .select('m.id')
            .whereRef('m.org_id', '=', 'e.org_id')
            .whereRef('m.enrollment_id', '=', 'e.id')
            .where('m.state', 'in', ['planned', 'retrying']),
        )
        .as('has_more'),
    ])
    .where('e.org_id', '=', ctx.orgId)
    .where('e.sequence_id', '=', sequenceId)
    .where('e.state', 'in', openStates)
    .orderBy('e.id')
    .execute();
  for (const { id, state, has_more } of people) {
    if (state === 'waiting' && has_more !== true) {
      await done(ctx, id);
      continue;
    }
    await stopPeople(deskOf(ctx), [id], 'not_after', why);
    await skipRetried(ctx, id, why);
    await touchLastWritten(ctx, id);
  }
  await finish(ctx, sequenceId);
}
