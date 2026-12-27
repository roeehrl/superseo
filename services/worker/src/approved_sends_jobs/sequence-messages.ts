/** Messages of a sequence that a restored database does not know as sent. Chapter 21 section 12, chapter 25 section 8. */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import type { ApprovalRow } from '@superseo/api/release';
import type { sequencePayloadSchema } from '@superseo/api-contract/ops/main/outreach';
import type { z } from 'zod';
import type { WriteContext } from '../api.ts';
import { type Mail, mailCarrier, type SentMail } from '../sending/index.ts';

type SequencePayload = z.output<typeof sequencePayloadSchema>;
const day = 86_400_000;
/** After 14 days without a reply a person is done (chapter 14 section 14). */
const closesAfterDays = 14;

export interface DueMessage {
  readonly id: string;
  readonly position: number;
  readonly mail: Omit<Mail, 'thread_id'>;
}

/** The messages of an approved payload whose time came and that did not leave as far as the rows say, in order. */
export async function dueMessages(ctx: WriteContext, row: ApprovalRow): Promise<DueMessage[]> {
  const payload = row.payload as unknown as SequencePayload;
  const rows = await ctx.trx
    .selectFrom('sequence_messages as m')
    .innerJoin('sequence_enrollments as e', (join) =>
      join.onRef('e.org_id', '=', 'm.org_id').onRef('e.id', '=', 'm.enrollment_id'),
    )
    .select(['m.id', 'm.position', 'm.enrollment_id', 'e.lead_id', 'e.lead_person_id'])
    .where('m.org_id', '=', ctx.orgId)
    .where('m.sequence_id', '=', payload.sequence_id)
    .where('m.state', 'in', ['planned', 'retrying'])
    // A request that waits has no times yet, and may have been approved after the backup.
    .where((eb) => (row.state === 'approved' ? eb('m.scheduled_at', '<=', ctx.now) : eb.val(true)))
    .orderBy('m.position')
    .orderBy('m.id')
    .execute();
  return rows.flatMap(({ id, position, enrollment_id, lead_id, lead_person_id }) => {
    const ofPerson = payload.messages.filter((one) => one.enrollment_id === enrollment_id);
    const message = ofPerson.find((one) => one.position === position);
    // A later step is a reply and keeps the subject of the first.
    const subject = message?.subject ?? ofPerson.find((one) => one.position === 1)?.subject;
    if (message === undefined || subject == null) return [];
    return {
      id,
      position,
      mail: {
        mailbox_id: payload.mailbox.id,
        to: { name: '', address: message.to },
        subject,
        body: message.body,
        lead_id,
        lead_person_id,
        sequence_id: payload.sequence_id,
        sequence_message_id: id,
      },
    };
  });
}

/** What the sender of a step writes: the message is sent, and its person waits for an answer or for the next step. */
async function recordStep(ctx: WriteContext, { id, position }: DueMessage, sent: SentMail): Promise<void> {
  const desk = actOf(ctx.port);
  const { trx, orgId } = ctx;
  const { gmail_message_id, rfc_message_id, thread_id, sent_at } = sent;
  const moved = await follow(desk, 'sequence_messages', id, {
    from: ['planned', 'retrying'],
    to: 'sent',
    set: { gmail_message_id, rfc_message_id, sent_at },
  });
  if (moved === null) return;
  const enrollment_id = String(moved.enrollment_id);
  const next = await trx
    .selectFrom('sequence_messages')
    .select('scheduled_at')
    .where('org_id', '=', orgId)
    .where('enrollment_id', '=', enrollment_id)
    .where('state', '=', 'planned')
    .where('position', '>', position)
    .orderBy('position')
    .limit(1)
    .executeTakeFirst();
  const next_send_at =
    next === undefined ? new Date(sent_at.getTime() + closesAfterDays * day) : next.scheduled_at;
  const set = { step_sent: position, thread_id, next_send_at };
  const isMoved = await follow(desk, 'sequence_enrollments', enrollment_id, {
    from: ['scheduled'],
    to: 'waiting',
    set,
  });
  if (isMoved !== null) return;
  await trx
    .updateTable('sequence_enrollments')
    .set({ step_sent: position, thread_id })
    .where('org_id', '=', orgId)
    .where('id', '=', enrollment_id)
    .execute();
}

/** The mail of a step, which stands in the thread that its person has by then. */
export const stepCarrier = (message: DueMessage) =>
  mailCarrier({
    async read(ctx) {
      const { thread_id } = await ctx.trx
        .selectFrom('sequence_messages as m')
        .innerJoin('sequence_enrollments as e', (join) =>
          join.onRef('e.org_id', '=', 'm.org_id').onRef('e.id', '=', 'm.enrollment_id'),
        )
        .select('e.thread_id')
        .where('m.org_id', '=', ctx.orgId)
        .where('m.id', '=', message.id)
        .executeTakeFirstOrThrow();
      return { ...message.mail, thread_id };
    },
    record: (ctx, _row, sent) => recordStep(ctx, message, sent),
  });

export const isSequence = ({ operation }: Pick<ApprovalRow, 'operation'>): boolean =>
  operation === 'outreach.sequence_start';
