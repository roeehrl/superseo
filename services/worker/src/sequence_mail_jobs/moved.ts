/** What follows for the person, the mailbox and the next look at them, once a mail is written down as sent. */
import { nextSendingTime } from '@superseo/guardrails/sending';
import type { WriteContext } from '../api.ts';
import { type Later, later } from '../define.ts';
import { settleOutreachDelivered } from '../mechanism_checks.ts';
import { countSent } from './health.ts';
import { moveTo, type Payload, type Place, readPlace } from './place.ts';
import { day } from './trouble.ts';

/** After 14 days without a reply a person is done (chapter 14 section 14). */
const closesAfter = 14 * day;

export const keyOf = ({ enrollment_id }: Pick<Payload, 'enrollment_id'>) =>
  `send.sequence_message:${enrollment_id}`;

/** The next look at a person: when their wait ends, or on the last day of the sequence when that comes first. */
export function wake({ sequence }: Pick<Place, 'sequence'>, at: Date): Later {
  const { not_after } = sequence;
  return later(not_after !== null && not_after < at ? not_after : at, 'Their time has not come');
}

/** `mailboxId` is the mailbox that it left from, which a change of the sequence since may have replaced. */
export async function moveOn(
  ctx: WriteContext,
  payload: Payload,
  messageId: string,
  mailboxId: string,
  sentAt: Date,
): Promise<void> {
  const { trx, orgId } = ctx;
  await trx
    .updateTable('sequence_messages')
    .set({ state_reason: null, next_try_at: null })
    .where('org_id', '=', orgId)
    .where('id', '=', messageId)
    .execute();
  const now = await readPlace(ctx, payload);
  if (now !== null && ['scheduled', 'waiting', 'held'].includes(now.enrollment.state)) {
    const { next, zone, hours, sequence, mailbox } = now;
    const at =
      next === null
        ? new Date(sentAt.getTime() + closesAfter)
        : nextSendingTime(
            // The wait is counted from the send, and a day that was planned is not moved to the front.
            new Date(Math.max(sentAt.getTime() + next.wait_days * day, next.scheduled_at?.getTime() ?? 0)),
            zone,
            hours,
          );
    await moveTo(ctx, now, at);
    const until = wake({ sequence }, at);
    await ctx.enqueue({
      kind: 'send.sequence_message',
      payload: { sequence_id: payload.sequence_id, enrollment_id: payload.enrollment_id },
      key: keyOf(payload),
      queue: `mailbox:${mailbox.id}`,
      run_at: until.later,
    });
  }
  await countSent(ctx, mailboxId, sentAt);
  await settleOutreachDelivered(ctx, {
    sequence_id: payload.sequence_id,
    delivered: true,
    message_id: messageId,
  });
}
