/** A single note, and the answer in a thread, from the mailbox of a member. Chapter 14 sections 4.1, 8.3 and 17. */

import { readSendingLevels } from '@superseo/api/domain/controls/levels';
import { actOf, follow } from '@superseo/api/domain/release/desk';
import type { AnswerPayload } from '@superseo/api/leads';
import type { MainData } from '@superseo/api-contract/ops';
import type { notePayloadSchema } from '@superseo/api-contract/ops/main/outreach';
import { zoneOf } from '@superseo/guardrails/sending';
import { sendingHoursShape } from '@superseo/guardrails/shapes';
import type { z } from 'zod';
import type { WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { type Carrier, mailCarrier } from '../sending/index.ts';
import { countSent, pauseAtLimit, pauseAtPolicy } from '../sequence_mail_jobs/health.ts';
import { waitsFor } from '../sequence_mail_jobs/pace.ts';
import { heldFor, hour, troubleOf } from '../sequence_mail_jobs/trouble.ts';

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

/** Shared Gmail limit/policy self-pause and `mail_health` counting for single notes and reply answers. */
function withMailboxGuards<Prepared, Answer>(
  base: Carrier<Prepared, Answer>,
  mailboxIdOf: (rowPayload: unknown) => string,
  { checkPace }: { readonly checkPace: boolean },
): Carrier<Prepared, Answer> {
  const checkNotePace = async (
    ctx: JobContext,
    orgId: string,
    approvalId: string,
    mailboxId: string,
    personId: string | null,
  ) =>
    ctx.inOrg(orgId, async (call): Promise<Later | null> => {
      const own = contextFor(call, ctx);
      const mailbox = await own.trx
        .selectFrom('mailboxes as m')
        .innerJoin('organizations as o', 'o.id', 'm.org_id')
        .select([
          'm.id',
          'm.state',
          'm.cap_today',
          'm.sending_hours',
          'm.last_synced_at',
          'o.time_zone as org_zone',
        ])
        .where('m.org_id', '=', own.orgId)
        .where('m.id', '=', mailboxId)
        .executeTakeFirst();
      if (mailbox === undefined) return null;
      const person =
        personId === null
          ? undefined
          : await own.trx
              .selectFrom('lead_people')
              .select('timezone')
              .where('org_id', '=', own.orgId)
              .where('id', '=', personId)
              .executeTakeFirst();
      const at = new Date(own.now.getTime() + heldFor);
      if (!['ramping', 'sending'].includes(mailbox.state)) {
        return later(at, 'Its mailbox is not sending');
      }
      const { no_sync_unhealthy_after_hours: silentHours } = await readSendingLevels(own);
      const isSilent =
        mailbox.last_synced_at === null ||
        own.now.getTime() - mailbox.last_synced_at.getTime() > silentHours * hour;
      if (isSilent) {
        await own.enqueue({
          kind: 'mail.sync',
          payload: { mailbox_id: mailbox.id },
          key: `mail.sync:${mailbox.id}`,
          queue: `mailbox:${mailbox.id}`,
        });
        return later(at, 'The mailbox was not read for hours');
      }
      const hours = sendingHoursShape.parse(mailbox.sending_hours);
      const wait = await waitsFor(own, {
        mailbox_id: mailbox.id,
        sequence_id: null,
        enrollment_id: approvalId,
        position: 1,
        cap_today: mailbox.cap_today,
        zone: zoneOf(person?.timezone ?? null, mailbox.org_zone),
        org_zone: mailbox.org_zone,
        hours,
      });
      return wait === null ? null : later(wait.at, wait.because);
    });

  return {
    ...base,
    async send(sending, prepared) {
      const mailboxId = mailboxIdOf(sending.row.payload);
      if (checkPace) {
        const personId = (sending.row.payload as NotePayload).person?.id ?? null;
        const wait = await checkNotePace(
          sending.ctx,
          sending.row.org_id,
          sending.row.id,
          mailboxId,
          personId,
        );
        if (wait !== null) return wait;
      }
      try {
        return await base.send(sending, prepared);
      } catch (error) {
        const trouble = troubleOf(error);
        if (trouble?.is === 'limit' || trouble?.is === 'policy') {
          await sending.ctx.inOrg(sending.row.org_id, (call) => {
            const own = contextFor(call, sending.ctx);
            return trouble.is === 'limit'
              ? pauseAtLimit(own, mailboxId, [])
              : pauseAtPolicy(own, mailboxId, trouble.error.message, []);
          });
          return later(new Date(sending.ctx.clock.now().getTime() + heldFor), trouble.error.message);
        }
        throw error;
      }
    },
  };
}

const baseNote = mailCarrier({
  read: async (_ctx, row) => mailOf(row.payload as unknown as NotePayload),
  record: (ctx, row, sent) =>
    countSent(ctx, (row.payload as unknown as NotePayload).mailbox.id, sent.sent_at),
});

export const noteCarrier = withMailboxGuards(baseNote, (payload) => (payload as NotePayload).mailbox.id, {
  checkPace: true,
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

const baseAnswer = mailCarrier({
  read: async (_ctx, row) => mailOf(row.payload as unknown as AnswerPayload),
  async record(ctx, row, sent) {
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
    await countSent(ctx, payload.mailbox.id, sent.sent_at);
    const newer = await cameMeanwhile(ctx, payload);
    if (newer === undefined) return;
    await follow(desk, 'mail_threads', payload.thread_id, {
      from: ['awaiting_reply'],
      to: placeOf(newer.reply_kind),
    });
  },
});

export const answerCarrier = withMailboxGuards(
  baseAnswer,
  (payload) => (payload as AnswerPayload).mailbox.id,
  { checkPace: false },
);
