/** The mail of a step: its words, its key at the connector host, and the carriers that `leave` and a look at Gmail use. */

import type { DueMessage } from '../approved_sends_jobs/sequence-messages.ts';
import { mailCarrier, type Sending } from '../sending/index.ts';
import type { Message, Place } from './place.ts';

/** The key of a write. `again` counts the sends of a mail that came back, and 0 is its first send. */
export const writeKey = (approvalId: string, messageId: string, again = 0): string =>
  `${approvalId}:${messageId}${again === 0 ? '' : `:again${again}`}`;

/** A later step is a reply, and its subject says so (14 section 6.5). */
export const subjectOf = (position: number, first: string): string =>
  position === 1 || /^re:/i.test(first) ? first : `Re: ${first}`;

/** One message as the approved payload lists it. */
export const payloadOf = ({ enrollment, to }: Place, { position, subject, body }: Message) => ({
  enrollment_id: enrollment.id,
  position,
  to,
  subject,
  body,
});

/** The mail of a step as it was approved. */
export function mailOf({ sequence, enrollment, mailbox, messages, to }: Place, message: Message): DueMessage {
  const first = message.subject ?? messages.find(({ position }) => position === 1)?.subject ?? '';
  return {
    id: message.id,
    position: message.position,
    mail: {
      mailbox_id: mailbox.id,
      to: { name: '', address: to },
      subject: subjectOf(message.position, first),
      body: message.body,
      lead_id: enrollment.lead_id,
      lead_person_id: enrollment.lead_person_id,
      sequence_id: sequence.id,
      sequence_message_id: message.id,
    },
  };
}

const repliesTo = (args: unknown): { readonly thread_id: string } | null =>
  (args as { reply?: { thread_id: string } | null }).reply ?? null;

/**
 * A mail that came back and is sent once more. The first one opens a thread again, since the person never had it. A
 * later one answers the mails that they do have, and not the report about it that stands behind them in the thread.
 */
export function againCarrier({ id, position, mail }: DueMessage, { enrollment, messages }: Place) {
  const had = messages.flatMap((one) =>
    one.position < position && one.rfc_message_id !== null ? one.rfc_message_id : [],
  );
  const base = mailCarrier({
    read: () => Promise.resolve({ ...mail, thread_id: position === 1 ? null : enrollment.thread_id }),
    async record({ trx, orgId }, _row, { gmail_message_id, rfc_message_id, sent_at, thread_id }) {
      await trx
        .updateTable('sequence_messages')
        .set({ gmail_message_id, rfc_message_id, sent_at, attempts: 0 })
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .execute();
      await trx
        .updateTable('sequence_enrollments')
        .set({ thread_id })
        .where('org_id', '=', orgId)
        .where('id', '=', enrollment.id)
        .execute();
    },
  });
  const carrier: typeof base = {
    ...base,
    send(sending, prepared) {
      const write: Sending['write'] = (asked, step) => {
        const reply = repliesTo(asked.args);
        const answered = had.at(-1);
        if (reply === null || answered === undefined) return sending.write(asked, step);
        const args = {
          ...(asked.args as object),
          reply: { thread_id: reply.thread_id, in_reply_to: answered, references: had },
        };
        return sending.write({ ...asked, args }, step);
      };
      return base.send({ ...sending, write }, prepared);
    },
  };
  return carrier;
}
