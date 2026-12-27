/** A single note, and the answer in a thread, from the mailbox of a member. Chapter 14 sections 4.1, 8.3 and 17. */

import { actOf, follow } from '@superseo/api/domain/release/desk';
import type { AnswerPayload } from '@superseo/api/leads';
import type { MainData } from '@superseo/api-contract/ops';
import type { notePayloadSchema } from '@superseo/api-contract/ops/main/outreach';
import type { z } from 'zod';
import type { WriteContext } from '../api.ts';
import { mailCarrier } from '../sending/index.ts';

type NotePayload = z.output<typeof notePayloadSchema>;
type Payload = Omit<NotePayload | AnswerPayload, 'answers_message_id'>;

const mailOf = ({ mailbox, person, lead, to, subject, body, thread_id }: Payload) => ({
  mailbox_id: mailbox.id,
  to: { name: person?.name ?? '', address: to },
  subject,
  body,
  thread_id,
  lead_id: lead.id,
  lead_person_id: person?.id ?? null,
});

export const noteCarrier = mailCarrier({
  read: async (_ctx, row) => mailOf(row.payload as unknown as NotePayload),
});

type ThreadState = MainData<'thread.get'>['state'];
/** Where a message of each kind puts its thread (chapter 21 section 11). */
const placeOf = (kind: string | null): ThreadState =>
  kind === null ? 'needs_reading' : kind === 'interested' ? 'needs_answer' : 'handled';

/** What a person wrote while the answer left. It answers nothing of that, so the thread waits for a person again. */
async function cameMeanwhile({ trx, orgId }: WriteContext, { thread_id, answers_message_id }: AnswerPayload) {
  return trx
    .selectFrom('mail_messages as m')
    .innerJoin('mail_messages as old', (join) => join.onRef('old.org_id', '=', 'm.org_id'))
    .select('m.reply_kind')
    .where('m.org_id', '=', orgId)
    .where('m.thread_id', '=', thread_id)
    .where('m.direction', '=', 'inbound')
    .where('old.id', '=', answers_message_id)
    .whereRef('m.happened_at', '>', 'old.happened_at')
    .where((eb) =>
      eb.or([eb('m.reply_kind', 'is', null), eb('m.reply_kind', 'not in', ['bounce', 'out_of_office'])]),
    )
    .orderBy('m.happened_at', 'desc')
    .orderBy('m.id', 'desc')
    .limit(1)
    .executeTakeFirst();
}

export const answerCarrier = mailCarrier({
  read: async (_ctx, row) => mailOf(row.payload as unknown as AnswerPayload),
  async record(ctx, row) {
    const payload = row.payload as unknown as AnswerPayload;
    const desk = actOf(ctx.port);
    const { thread_id } = payload;
    const answered = { to: 'awaiting_reply', set: { approval_id: row.id } } as const;
    const waited = await follow(desk, 'mail_threads', thread_id, {
      ...answered,
      from: ['answer_waiting'],
      event: 'thread.answered',
    });
    // Its request had been withdrawn when the answer was found among the sent mail.
    if (waited === null) {
      await follow(desk, 'mail_threads', thread_id, {
        ...answered,
        from: ['needs_answer'],
        event: 'thread.answered_by_hand',
      });
    }
    const newer = await cameMeanwhile(ctx, payload);
    if (newer === undefined) return;
    await follow(desk, 'mail_threads', payload.thread_id, {
      from: ['awaiting_reply'],
      to: placeOf(newer.reply_kind),
    });
  },
});
