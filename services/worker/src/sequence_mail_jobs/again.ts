/**
 * A mail that came back for now: a full mailbox, a busy server. It is tried again up to three times in 72 hours, and
 * then its person is stopped and the address is marked risky. Chapter 14 section 4.4.
 *
 * Its row stays `sent`, because Gmail took it and the machine leaves that state only for a hard bounce (21 section 12).
 * `next_try_at` on such a row is the time of the next send, and the person stays where they are meanwhile, so that no
 * later step overtakes it. The approval let this mail go once already and counts its sends. So a send that is made
 * again asks for what can have changed since, and takes no second place in that count.
 */
import { suppressed } from '@superseo/api/domain/release/fit';
import { holdsMessage } from '@superseo/api/domain/release/payload';
import type { ApprovalRow } from '@superseo/api/release';
import { nextSendingTime } from '@superseo/guardrails/sending';
import { sql } from 'kysely';
import type { WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { HeldError } from '../gate.ts';
import { contextFor } from '../operation-context.ts';
import type { Sending } from '../sending/index.ts';
import { failedAs, writtenUnder } from '../sending/outcome.ts';
import { againCarrier, mailOf, payloadOf, writeKey } from './mail.ts';
import { moveOn } from './moved.ts';
import { type Message, markRisky, type Payload, type Place, readPlace, stopPerson } from './place.ts';
import { day, heldFor, type Trouble, triesAgain, troubleOf } from './trouble.ts';

export interface Returned {
  readonly message: Message;
  /** Which send it would be after the first. */
  readonly again: number;
}

/** The last mail of a person when the newest word about it is that it came back for now. */
export async function returnedMail(
  ctx: WriteContext,
  { enrollment, messages }: Place,
): Promise<Returned | null> {
  const message = messages.findLast(({ state }) => state === 'sent');
  if (message?.sent_at == null || enrollment.thread_id === null) return null;
  // A server that says it is still trying has not given the mail back.
  const { rows } = await sql<{ sends: number }>`
    select (select count(*)::int from mail_messages o
        where o.org_id = m.org_id and o.sequence_message_id = ${message.id}) as sends
    from mail_messages m
    where m.org_id = ${ctx.orgId} and m.thread_id = ${enrollment.thread_id} and m.direction = 'inbound'
      and m.reply_kind = 'bounce' and coalesce(m.reply_detail, 'soft') = 'soft'
      and coalesce(m.sort_words, '') not like 'delayed:%' and m.happened_at >= ${message.sent_at}
    limit 1`.execute(ctx.trx);
  const [report] = rows;
  return report === undefined ? null : { message, again: Math.max(1, report.sends) };
}

/** It is not tried any more: the person gets nothing further, and the address is marked risky, on no list. */
export async function endReturned(ctx: WriteContext, place: Place, why: string): Promise<void> {
  await markRisky(ctx, place.enrollment.lead_person_id);
  await stopPerson(ctx, place, 'bounce', why);
}

/** Moves the next send of it into the hours from `from` on. Undefined: the last day comes first, and it is over. */
export async function putOffAgain(
  ctx: WriteContext,
  place: Place,
  { id }: Message,
  from: Date,
  because: string,
  more: { readonly attempts?: number } = {},
): Promise<Later | undefined> {
  const at = nextSendingTime(from, place.zone, place.hours);
  const { not_after } = place.sequence;
  if (not_after !== null && at >= not_after) {
    await endReturned(
      ctx,
      place,
      'The mail came back, and the last day of the sequence comes before another try',
    );
    return undefined;
  }
  await ctx.trx
    .updateTable('sequence_messages')
    .set({ ...more, next_try_at: at, state_reason: because })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .execute();
  await ctx.trx
    .updateTable('sequence_enrollments')
    .set({ next_send_at: at })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', place.enrollment.id)
    .where('state', 'in', ['scheduled', 'waiting'])
    .execute();
  return later(at, because);
}

/** The approval that let it go, while it still covers the same words. */
async function approvalOf(ctx: WriteContext, place: Place, message: Message): Promise<ApprovalRow | null> {
  const rows = await ctx.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'sequence')
    .where('record_id', '=', place.sequence.id)
    .where('state', 'in', ['approved', 'used'])
    .where('sends_done', '>', 0)
    .orderBy('created_at', 'desc')
    .execute();
  const text = payloadOf(place, message);
  return (
    rows.find(({ payload }) => holdsMessage(payload as Parameters<typeof holdsMessage>[0], text)) ?? null
  );
}

export type WentAgain =
  | { readonly is: 'end' }
  | { readonly is: 'again' }
  | { readonly is: 'waits'; readonly until: Later }
  | { readonly is: 'trouble'; readonly trouble: Trouble };

/** Sends it once more. The key names the number of the send, so that a run that is cut finds this one and no other. */
export async function sendAgain(
  ctx: JobContext,
  payload: Payload,
  { message: { id }, again }: Returned,
): Promise<WentAgain> {
  const { org_id } = payload;
  const inCtx = <Result>(work: (own: WriteContext) => Promise<Result>) =>
    ctx.inOrg(org_id, (call) => work(contextFor(call, ctx)));

  const ready = await inCtx(async (own) => {
    const place = await readPlace(own, payload);
    const returned = place === null ? null : await returnedMail(own, place);
    if (place === null || returned?.message.id !== id || returned.again !== again) return 'moved' as const;
    const isOpen =
      place.sequence.state === 'running' && ['scheduled', 'waiting'].includes(place.enrollment.state);
    if (!isOpen) return 'moved' as const;
    if (!['ramping', 'sending'].includes(place.mailbox.state)) {
      return later(new Date(own.now.getTime() + heldFor), 'Its mailbox is not sending');
    }
    if ((await suppressed(own.trx, org_id, [place.to])).length > 0) {
      await stopPerson(own, place, 'suppressed', 'This person is on the do-not-contact list');
      return 'over' as const;
    }
    const row = await approvalOf(own, place, returned.message);
    if (row === null) {
      await endReturned(own, place, 'The mail came back, and what it was approved with has changed since');
      return 'over' as const;
    }
    const { product_id, campaign_id } = place.sequence;
    try {
      await ctx.checkLeaving(own.port, {
        product_id,
        campaign_id,
        mailbox_id: place.mailbox.id,
        route: 'api',
      });
    } catch (error) {
      if (!(error instanceof HeldError)) throw error;
      return later(new Date(own.now.getTime() + heldFor), error.message);
    }
    const key = writeKey(row.id, id, again);
    const carrier = againCarrier(mailOf(place, returned.message), place);
    const prepared = await carrier.prepare(own, row);
    return { row, key, carrier, prepared, place, before: await writtenUnder(own.trx, org_id, key) };
  });
  if (ready === 'moved') return { is: 'again' };
  if (ready === 'over') return { is: 'end' };
  if ('later' in ready) return { is: 'waits', until: ready };

  const { row, key, carrier, prepared, place, before } = ready;
  const sending: Sending = {
    ctx,
    row,
    before,
    write: async (asked) => (await ctx.ports.connectors.host.write(org_id, { ...asked, key })).answer,
  };
  let answer: Awaited<ReturnType<typeof carrier.send>>;
  try {
    answer = await carrier.send(sending, prepared);
  } catch (error) {
    const trouble = troubleOf(error);
    if (trouble !== null) return { is: 'trouble', trouble };
    const failed = failedAs(error, ctx.clock.now());
    if (failed.is === 'waiting') return { is: 'waits', until: failed.until };
    if (failed.is === 'unknown') {
      const words = `Nobody knows whether the retried mail left: ${failed.reason} Look at Gmail first.`;
      ctx.log.warn(
        { alert: 'send_unknown', level_of_alert: 'warn', org_id, approval_id: row.id, message_id: id },
        words,
      );
      await inCtx(async (own) => {
        const now = await readPlace(own, payload);
        if (now === null) return;
        const returned = await returnedMail(own, now);
        if (returned === null) return;
        await putOffAgain(own, now, returned.message, new Date(own.now.getTime() + day), words);
      });
      return { is: 'end' };
    }
    await inCtx(async (own) => {
      const now = await readPlace(own, payload);
      if (now !== null) await stopPerson(own, now, 'sequence_stopped', failed.reason);
    });
    return { is: 'end' };
  }
  if ('later' in answer) return { is: 'waits', until: answer };
  const sent = answer;
  await inCtx(async (own) => {
    await carrier.record(own, row, sent, prepared);
    await moveOn(own, payload, id, place.mailbox.id, sent.sent_at);
  });
  return { is: 'end' };
}

/** What the records say after a send of it that Gmail did not take. */
export async function writeAgainTrouble(
  ctx: WriteContext,
  place: Place,
  { message }: Returned,
  { error }: Trouble,
): Promise<Later | undefined> {
  const attempts = message.attempts + 1;
  // After the last of them one more run asks Gmail whether it is there after all, and sends nothing.
  const waits = triesAgain[attempts - 1] ?? heldFor;
  const from = new Date(ctx.now.getTime() + waits);
  return putOffAgain(ctx, place, message, from, error.message, { attempts });
}
