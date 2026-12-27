/**
 * Sends that were begun and that no row knows the end of. Chapter 14 section 6.5 step 4, chapter 21 section 12.
 *
 * The connector host keeps each write under the approval that let it go and the message, `<approval>:<message>`, with
 * `:again<n>` for the n-th time that a mail which came back was sent. A sequence that is changed gets another approval
 * and keeps its messages. So a send is looked for under every approval there was, with the text and the mailbox of
 * that one, before anything goes out under the present one.
 */
import { payloadHash } from '@superseo/api/domain/release/payload';
import { type ApprovalRow, deskOf } from '@superseo/api/release';
import type { sequencePayloadSchema } from '@superseo/api-contract/ops/main/outreach';
import { sql } from 'kysely';
import type { z } from 'zod';
import { markRefused, markSent, type WriteContext } from '../api.ts';
import { type DueMessage, stepCarrier } from '../approved_sends_jobs/sequence-messages.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { openMailbox, whileReading } from '../mailbox_reading_jobs/index.ts';
import { contextFor } from '../operation-context.ts';
import type { Mail, Sending } from '../sending/index.ts';
import type { Written } from '../sending/outcome.ts';
import { againCarrier, subjectOf } from './mail.ts';
import { moveOn } from './moved.ts';
import { endTask, type Message, type Payload, type Place, readPlace, skipMessage } from './place.ts';
import { heldFor } from './trouble.ts';

export interface Cut {
  readonly key: string;
  readonly approval_id: string;
  readonly message: Message;
  /** 0: the first send of the message. */
  readonly again: number;
  readonly before: Written;
}

/** The begun sends to a person that no mail of ours stands for, the oldest first. */
export async function cutWrites(ctx: WriteContext, { messages }: Place): Promise<Cut[]> {
  if (messages.length === 0) return [];
  const ids = messages.map(({ id }) => id);
  const { rows } = await sql<{
    key: string;
    state: string;
    answer: unknown;
    created_at: Date;
    approval_id: string;
    message_id: string;
    again: number;
    kept: number;
  }>`
    select k.key, k.answer ->> 'state' as state, k.answer -> 'answer' as answer, k.created_at,
      split_part(k.key, ':', 1) as approval_id, split_part(k.key, ':', 2) as message_id,
      coalesce(substring(k.key from ':again([0-9]+)$')::int, 0) as again,
      (select count(*)::int from mail_messages m
        where m.org_id = k.org_id and m.sequence_message_id::text = split_part(k.key, ':', 2)) as kept
    from idempotency_keys k
    where k.org_id = ${ctx.orgId} and k.caller like 'connector:%' and k.operation = 'send'
      and split_part(k.key, ':', 2) = any(${ids}::text[])
    order by k.created_at, k.key`.execute(ctx.trx);
  return rows.flatMap(({ key, state, answer, created_at, approval_id, message_id, again, kept }) => {
    const message = messages.find(({ id }) => id === message_id);
    // Each send that was written down has a mail of its own, the first as every later one.
    if (message === undefined || kept > again) return [];
    if (again === 0 && (message.state === 'sent' || message.state === 'bounced')) return [];
    const before: Written =
      state === 'done'
        ? { state: 'done', answer, since: created_at }
        : { state: 'started', since: created_at };
    return [{ key, approval_id, message, again, before }];
  });
}

type SequencePayload = z.output<typeof sequencePayloadSchema>;

/** The mail as that approval had it. Null: the approval is gone or never listed it. */
async function mailThen(
  ctx: WriteContext,
  { enrollment, messages }: Place,
  { approval_id, message }: Cut,
): Promise<{
  readonly row: ApprovalRow;
  readonly due: DueMessage;
  readonly text: SequencePayload['messages'][number];
} | null> {
  const row = await ctx.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', approval_id)
    .executeTakeFirst();
  if (row === undefined) return null;
  const payload = row.payload as unknown as SequencePayload;
  const text = payload.messages.find(
    (one) => one.enrollment_id === enrollment.id && one.position === message.position,
  );
  if (text === undefined) return null;
  const mail: Omit<Mail, 'thread_id'> = {
    mailbox_id: payload.mailbox.id,
    to: { name: '', address: text.to },
    subject: subjectOf(message.position, text.subject ?? messages[0]?.subject ?? ''),
    body: text.body,
    lead_id: enrollment.lead_id,
    lead_person_id: enrollment.lead_person_id,
    sequence_id: payload.sequence_id,
    sequence_message_id: message.id,
  };
  return { row, text, due: { id: message.id, position: message.position, mail } };
}

const stateOf = async ({ trx, orgId }: WriteContext, approvalId: string): Promise<string | undefined> =>
  (
    await trx
      .selectFrom('approvals')
      .select('state')
      .where('org_id', '=', orgId)
      .where('id', '=', approvalId)
      .forUpdate()
      .executeTakeFirst()
  )?.state;

type Answer = NonNullable<Awaited<ReturnType<NonNullable<ReturnType<typeof stepCarrier>['look']>>>>;

/** Never called: what is only looked up is not written. */
const writesNothing: Sending['write'] = () => Promise.reject(new Error('A look at Gmail sends nothing'));

/**
 * Asks Gmail what became of a send and writes it down where it left. Null: it is not there, or it is settled. A mailbox
 * that cannot be read now holds the person, because nobody knows whether they have the mail.
 */
export async function settleCut(ctx: JobContext, payload: Payload, cut: Cut): Promise<Later | null> {
  const { org_id } = payload;
  const { before, again, message } = cut;
  const inCtx = <Result>(work: (own: WriteContext) => Promise<Result>) =>
    ctx.inOrg(org_id, (call) => work(contextFor(call, ctx)));
  const skip = (why: string) =>
    inCtx(async (own) => {
      const now = await readPlace(own, payload);
      if (now !== null) await skipMessage(own, now, message, 'sequence_stopped', why);
      return null;
    });
  const found = await inCtx(async (own) => {
    const place = await readPlace(own, payload);
    const then = place === null ? null : await mailThen(own, place, cut);
    if (place === null || then === null) return null;
    const { state } = await own.trx
      .selectFrom('mailboxes')
      .select('state')
      .where('org_id', '=', org_id)
      .where('id', '=', then.due.mail.mailbox_id)
      .executeTakeFirstOrThrow();
    return { ...then, place, box_state: state };
  });
  if (found === null || found.box_state === 'removed') {
    return skip('Nobody knows whether an earlier try of it left, and its mailbox cannot be asked any more');
  }
  const { row, due, text, place } = found;
  const box = await openMailbox(ctx, { org_id, mailbox_id: due.mail.mailbox_id });
  if (box === null) return later(new Date(ctx.clock.now().getTime() + heldFor), 'No access');
  const carrier = again === 0 ? stepCarrier(due) : againCarrier(due, place);
  const prepared = await inCtx((own) => carrier.prepare(own, row));
  const sending: Sending = { ctx, row, before, write: writesNothing };
  const there: Answer[] = [];
  const held = await whileReading(ctx, box, async () => {
    const said = await (before.state === 'done'
      ? carrier.send(sending, prepared)
      : carrier.look?.(sending, prepared));
    if (said != null && !('later' in said)) there.push(said);
  });
  if (held !== undefined) return held;
  const [left] = there;
  if (left === undefined) {
    // A try that was cut left its mark, and the approval of everybody in the sequence with it.
    await inCtx((own) => markRefused(deskOf(own), row.id, 'It was looked up at Gmail, and did not leave'));
    return null;
  }
  await inCtx(async (own) => {
    const now = await readPlace(own, payload);
    if (now === null || !(await cutWrites(own, now)).some(({ key }) => key === cut.key)) return;
    if (again === 0) {
      // The row may hold the text of a later draft. What they have is the text that was approved then.
      await own.trx
        .updateTable('sequence_messages')
        .set({
          subject: text.subject,
          body: text.body,
          frozen_at: own.now,
          message_hash: Buffer.from(payloadHash({ ...text }), 'hex'),
        })
        .where('org_id', '=', org_id)
        .where('id', '=', message.id)
        .where('state', 'in', ['planned', 'retrying'])
        .execute();
    }
    // An approval that ended meanwhile counts nothing more, and the mail left all the same.
    const isCounted = again === 0 && (await stateOf(own, row.id)) === 'approved';
    if (isCounted && (await markSent(deskOf(own), row.id)).used) await endTask(own, row.task_id);
    await carrier.record(own, row, left, prepared);
    await moveOn(own, payload, message.id, due.mail.mailbox_id, left.sent_at);
  });
  return null;
}
