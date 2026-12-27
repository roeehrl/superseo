/**
 * Sends the next due mail of one person in a running sequence, from its mailbox. Chapter 14 section 6.5, chapter 21
 * section 12.
 *
 * The sweep queues it at `sequence_enrollments.next_send_at` and at `sequence_messages.next_try_at`, on the queue of the
 * mailbox, where one job runs at a time. After a send it queues itself for the end of the wait. The mail is looked up at
 * Gmail when an earlier run was cut, so it leaves once.
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { putOffADay, sendNext } from '../sequence_mail_jobs/index.ts';

export default defineJob({
  kind: 'send.sequence_message',
  payload: z.object({ org_id: z.uuid(), sequence_id: z.uuid(), enrollment_id: z.uuid() }),
  run: sendNext,
  gaveUp: (ctx, payload, error) =>
    putOffADay(ctx, payload, error instanceof Error ? error.message : 'It failed for an unknown reason.'),
});
