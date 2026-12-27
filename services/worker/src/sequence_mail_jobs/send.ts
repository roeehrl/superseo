/**
 * The next mail of one person in a running sequence. Chapter 14 sections 4.3, 6.1 to 6.5 and 17, chapter 21 section 12,
 * chapter 23 sections 17, 18 and 21.
 *
 *   1. What stands is read and judged in one transaction: the end of a wait, the last day, the hours, the cap, the gap.
 *   2. Their thread is read at Gmail. What they wrote is stored, and stops them there and then.
 *   3. `leave` asks the release rule and sends, with the text that was approved and one key for each mail.
 *   4. The answer moves the person on, counts the mail, and queues the next look at them.
 *
 * Whatever holds a mail moves its time on the records too. The sweep queues whoever is due each minute, so a time that
 * only the queue knew would be lost.
 */
import { readSendingLevels } from '@superseo/api/domain/controls/levels';
import { deskOf, follow } from '@superseo/api/domain/release/desk';
import { stoppedAbove } from '@superseo/api/outreach';
import { ConnectorError, isConnectorError } from '@superseo/connectors';
import { nextSendingTime } from '@superseo/guardrails/sending';
import { deskFor, markRefused, type WriteContext } from '../api.ts';
import { type DueMessage, stepCarrier } from '../approved_sends_jobs/sequence-messages.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { openMailbox, syncThread, whileReading } from '../mailbox_reading_jobs/index.ts';
import { contextFor } from '../operation-context.ts';
import { type Item, leave } from '../sending/index.ts';
import { writtenUnder } from '../sending/outcome.ts';
import { countSent, isSendingLimit, pauseAtLimit, pauseAtPolicy } from './health.ts';
import { unevenOf, waitsFor } from './pace.ts';
import {
  done,
  endSequence,
  finishWhenOver,
  type Message,
  moveTo,
  type Payload,
  type Place,
  putOff,
  readPlace,
  skipMessage,
} from './place.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
/** How long something that is no fault of the mail holds it before it is looked at again. */
const heldFor = 10 * minute;
/** After a refusal that passes, it is tried again three times in 72 hours, each time later. */
const triesAgain = [hour, 8 * hour, 24 * hour] as const;
/** After 14 days without a reply a person is done (chapter 14 section 14). */
const closesAfter = 14 * day;

type Judged =
  /** Nothing is left to do for this person now. */
  | { readonly is: 'over' }
  | { readonly is: 'waits'; readonly until: Later }
  | { readonly is: 'go'; readonly due: Due }
  /** An earlier run was cut while it sent. Gmail is asked before anything else. */
  | { readonly is: 'cut'; readonly due: Due };

interface Due {
  readonly place: Place;
  readonly message: Message;
  readonly approval_id: string;
}

const over: Judged = { is: 'over' };
const waits = (until: Later | undefined): Judged => (until === undefined ? over : { is: 'waits', until });

/** The mail of a step as it was approved. A later one is a reply, and its subject says so (14 section 6.5). */
function mailOf({ place, message }: Due): DueMessage {
  const { sequence, enrollment, mailbox, messages, to } = place;
  const first = message.subject ?? messages.find(({ position }) => position === 1)?.subject ?? '';
  return {
    id: message.id,
    position: message.position,
    mail: {
      mailbox_id: mailbox.id,
      to: { name: '', address: to },
      subject: message.position === 1 || /^re:/i.test(first) ? first : `Re: ${first}`,
      body: message.body,
      lead_id: enrollment.lead_id,
      lead_person_id: enrollment.lead_person_id,
      sequence_id: sequence.id,
      sequence_message_id: message.id,
    },
  };
}

const itemOf = (org_id: string, { place, message, approval_id }: Due): Item => ({
  org_id,
  approval_id,
  message: {
    id: message.id,
    to: place.to,
    payload: {
      enrollment_id: place.enrollment.id,
      position: message.position,
      to: place.to,
      subject: message.subject,
      body: message.body,
    },
  },
});

/** A mail whose write was begun and that no row knows as sent. */
async function cutMail(ctx: WriteContext, place: Place): Promise<Due | null> {
  const { approval_id } = place.sequence;
  if (approval_id === null) return null;
  for (const message of place.messages) {
    if (message.state === 'sent' || message.state === 'bounced') continue;
    const { state } = await writtenUnder(ctx.trx, ctx.orgId, `${approval_id}:${message.id}`);
    if (state === 'none') continue;
    const kept = await ctx.trx
      .selectFrom('mail_messages')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('sequence_message_id', '=', message.id)
      .executeTakeFirst();
    if (kept === undefined) return { place, message, approval_id };
  }
  return null;
}

/** What stands of a person whose wait after a step is over. Null: they are done. */
async function endWait(ctx: WriteContext, place: Place, payload: Payload): Promise<Place | null> {
  if (place.next === null) {
    await done(ctx, place.enrollment.id);
    await finishWhenOver(ctx, place.sequence.id);
    return null;
  }
  await follow(deskOf(ctx), 'sequence_enrollments', place.enrollment.id, {
    from: ['waiting'],
    to: 'scheduled',
  });
  return readPlace(ctx, payload);
}

async function judge(ctx: WriteContext, payload: Payload, wasLookedUp: boolean): Promise<Judged> {
  const { now } = ctx;
  let place = await readPlace(ctx, payload);
  if (place === null) return over;
  if (!wasLookedUp) {
    const due = await cutMail(ctx, place);
    if (due !== null) return { is: 'cut', due };
  }
  const { sequence } = place;
  const isRunning = sequence.state === 'running';
  if (isRunning && sequence.not_after !== null && sequence.not_after <= now) {
    await endSequence(ctx, sequence.id);
    return over;
  }
  if (place.enrollment.state === 'waiting') {
    const { next_send_at } = place.enrollment;
    if (next_send_at === null) return over;
    if (next_send_at > now) return { is: 'waits', until: wake(place, next_send_at) };
    place = await endWait(ctx, place, payload);
    if (place === null) return over;
  }
  const { enrollment, mailbox, next } = place;
  if (enrollment.state !== 'scheduled') {
    if (isRunning) await finishWhenOver(ctx, sequence.id);
    return over;
  }
  // One that is paused goes on by the sweep, once a person resumed it.
  if (!isRunning || sequence.approval_id === null) return over;
  if (next === null) {
    // What was left for them was cancelled. They wait for nothing more.
    await follow(deskOf(ctx), 'sequence_enrollments', enrollment.id, { from: ['scheduled'], to: 'waiting' });
    await done(ctx, enrollment.id);
    await finishWhenOver(ctx, sequence.id);
    return over;
  }
  const time = next.state === 'retrying' ? next.next_try_at : enrollment.next_send_at;
  if (time !== null && time > now) return { is: 'waits', until: wake(place, time) };

  const again = new Date(now.getTime() + heldFor);
  const above = await stoppedAbove(ctx, sequence);
  if (above !== null) return waits(await putOff(ctx, place, again, above.text));
  if (!['ramping', 'sending'].includes(mailbox.state)) {
    return waits(await putOff(ctx, place, again, 'Its mailbox is not sending'));
  }
  const { no_sync_unhealthy_after_hours: silentHours } = await readSendingLevels(ctx);
  const isSilent =
    mailbox.last_synced_at === null || now.getTime() - mailbox.last_synced_at.getTime() > silentHours * hour;
  if (isSilent) {
    // Who does not read what came does not know whom to stop.
    await ctx.enqueue({
      kind: 'mail.sync',
      payload: { mailbox_id: mailbox.id },
      key: `mail.sync:${mailbox.id}`,
      queue: `mailbox:${mailbox.id}`,
    });
    return waits(await putOff(ctx, place, again, 'The mailbox was not read for hours'));
  }
  const held = await waitsFor(ctx, {
    mailbox_id: mailbox.id,
    sequence_id: sequence.id,
    enrollment_id: enrollment.id,
    position: next.position,
    cap_today: mailbox.cap_today,
    cap_per_day: sequence.cap_per_day,
    zone: place.zone,
    org_zone: place.org_zone,
    hours: place.hours,
  });
  if (held !== null) return waits(await putOff(ctx, place, held.at, held.because));
  return { is: 'go', due: { place, message: next, approval_id: sequence.approval_id } };
}

/** The next look at a person: when their wait ends, or on the last day of the sequence when that comes first. */
function wake({ sequence }: Pick<Place, 'sequence'>, at: Date): Later {
  const { not_after } = sequence;
  return later(not_after !== null && not_after < at ? not_after : at, 'Their time has not come');
}

/** What stood when the mail was judged stands no more. It is judged again, and nothing was marked. */
class MovedOnError extends Error {
  override name = 'MovedOnError';
}

/** What Gmail said to the send, for the records after `leave` took the mark off. */
interface Trouble {
  readonly is: 'access' | 'limit' | 'policy' | 'passes' | 'spent';
  readonly error: ConnectorError;
}

const lostAccess = ['credential_refused', 'connection_lost', 'not_connected'];

function troubleOf(error: unknown): Trouble | null {
  if (!isConnectorError(error)) return null;
  if (isSendingLimit(error)) return { is: 'limit', error };
  if (lostAccess.includes(error.kind)) return { is: 'access', error };
  if (error.kind === 'forbidden' || error.kind === 'read_only') return { is: 'policy', error };
  if (error.kind === 'unavailable' || error.kind === 'timeout') return { is: 'passes', error };
  return null;
}

/** The mail is written down as sent. What follows for the person, the mailbox and the next look at them. */
async function moveOn(
  ctx: WriteContext,
  payload: Payload,
  { place, message }: Due,
  sentAt: Date,
): Promise<void> {
  const { trx, orgId } = ctx;
  await trx
    .updateTable('sequence_messages')
    .set({ state_reason: null, next_try_at: null })
    .where('org_id', '=', orgId)
    .where('id', '=', message.id)
    .execute();
  const now = await readPlace(ctx, payload);
  if (now !== null && ['scheduled', 'waiting', 'held'].includes(now.enrollment.state)) {
    const { next, zone, hours, sequence } = now;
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
      queue: `mailbox:${place.mailbox.id}`,
      run_at: until.later,
    });
  }
  await countSent(ctx, place.mailbox.id, sentAt);
}

const keyOf = ({ enrollment_id }: Payload) => `send.sequence_message:${enrollment_id}`;

type Went =
  | { readonly is: 'end' }
  | { readonly is: 'again' }
  | { readonly is: 'waits'; readonly until: Later }
  | { readonly is: 'trouble'; readonly trouble: Trouble };

/** Lets one mail leave. With `looksOnly` it asks Gmail what became of a try that was cut, and sends nothing. */
async function send(ctx: JobContext, payload: Payload, due: Due, looksOnly: boolean): Promise<Went> {
  const { org_id } = payload;
  const { message, approval_id } = due;
  const base = stepCarrier(mailOf(due));
  const key = `${approval_id}:${message.id}`;
  const isSpent = message.attempts > triesAgain.length;
  let trouble: Trouble | null = null;
  let wasLookedUp = false;
  const inCtx = <Result>(work: (own: WriteContext) => Promise<Result>) =>
    ctx.inOrg(org_id, (call) => work(contextFor(call, ctx)));

  const carrier: ReturnType<typeof stepCarrier> = {
    ...base,
    async prepare(own, row) {
      const { state } = await writtenUnder(own.trx, own.orgId, key);
      const isLookedFor = state === 'done' || (state === 'started' && !wasLookedUp);
      if (!isLookedFor) {
        if (looksOnly) throw new MovedOnError('It did not leave');
        const now = await readPlace(own, payload);
        const isDue =
          now !== null &&
          now.sequence.state === 'running' &&
          now.sequence.approval_id === approval_id &&
          (now.sequence.not_after === null || now.sequence.not_after > own.now) &&
          now.enrollment.state === 'scheduled' &&
          now.next?.id === message.id;
        if (!isDue) throw new MovedOnError('It moved on while it was judged');
      }
      return base.prepare(own, row);
    },
    async look(sending, prepared) {
      try {
        const found = (await base.look?.(sending, prepared)) ?? null;
        wasLookedUp = true;
        return found;
      } catch (error) {
        const met = troubleOf(error);
        if (met?.is !== 'access') throw error;
        trouble = met;
        throw new MovedOnError(met.error.message);
      }
    },
    async send(sending, prepared) {
      const soon = later(new Date(ctx.clock.now().getTime() + heldFor), 'Gmail did not take it');
      if (isSpent && sending.before.state !== 'done') {
        const error = new ConnectorError('unavailable', 'Gmail did not take it in three more tries', {
          provider: 'gmail',
        });
        trouble = { is: 'spent', error };
        return soon;
      }
      try {
        return await base.send(sending, prepared);
      } catch (error) {
        trouble = troubleOf(error);
        if (trouble === null) throw error;
        return soon;
      }
    },
    async record(own, row, answer, prepared) {
      const before = await own.trx
        .selectFrom('mail_messages')
        .select('id')
        .where('org_id', '=', own.orgId)
        .where('sequence_message_id', '=', message.id)
        .executeTakeFirst();
      if (before !== undefined) return;
      await base.record(own, row, answer, prepared);
      await moveOn(own, payload, due, answer.sent_at);
    },
  };

  let left: Awaited<ReturnType<typeof leave>>;
  try {
    left = await leave(ctx, itemOf(org_id, due), carrier);
  } catch (error) {
    if (!(error instanceof MovedOnError)) throw error;
    // A try that was cut left its mark, and the approval of everybody in the sequence with it.
    if (wasLookedUp) {
      await inCtx((own) =>
        markRefused(deskFor(own.port, ctx.ports.machines, ctx.hard), approval_id, error.message),
      );
    }
    return trouble === null ? { is: 'again' } : { is: 'trouble', trouble };
  }
  if (trouble !== null) return { is: 'trouble', trouble };
  if ('later' in left) return { is: 'waits', until: left };
  if (left.end === 'sent') return { is: 'end' };
  const { end, reason } = left;
  await inCtx(async (own) => {
    const now = await readPlace(own, payload);
    if (now === null) return;
    if (end === 'skip') return skipMessage(own, now, message, 'suppressed', reason);
    if (end === 'refused' || end === 'unknown') return skipMessage(own, now, message, 'bounce', reason);
    // The approval ended with its sequence, which says why. Else this mail alone may not leave.
    if (now.sequence.state !== 'running') return;
    const approval = await own.trx
      .selectFrom('approvals')
      .select('state')
      .where('org_id', '=', own.orgId)
      .where('id', '=', approval_id)
      .executeTakeFirst();
    const isOver = approval?.state !== 'approved';
    await skipMessage(own, now, message, isOver ? 'not_after' : 'sequence_stopped', reason);
  });
  return { is: 'end' };
}

/** What the records say after Gmail did not take a mail. */
async function writeTrouble(
  ctx: JobContext,
  payload: Payload,
  { message }: Due,
  { is, error }: Trouble,
): Promise<Later | undefined> {
  return ctx.inOrg(payload.org_id, async (call) => {
    const own = contextFor(call, ctx);
    const place = await readPlace(own, payload);
    if (place === null || place.next?.id !== message.id) return undefined;
    const { mailbox } = place;
    if (is === 'limit' || is === 'policy') {
      // People are held with their mailbox, and the sweep queues them once a person started it again.
      await (is === 'limit'
        ? pauseAtLimit(own, mailbox.id, [message.id])
        : pauseAtPolicy(own, mailbox.id, error.message, [message.id]));
      return undefined;
    }
    if (is === 'spent') {
      await skipMessage(own, place, message, 'bounce', error.message);
      return undefined;
    }
    const attempts = message.attempts + 1;
    // After the last of them one more run asks Gmail whether it is there after all, and sends nothing.
    const waitsFor = triesAgain[attempts - 1] ?? heldFor;
    const set = {
      attempts,
      state_reason: error.message,
      next_try_at: new Date(own.now.getTime() + waitsFor),
    };
    if (message.state === 'planned') {
      await follow(deskOf(own), 'sequence_messages', message.id, { from: ['planned'], to: 'retrying', set });
    } else {
      await own.trx
        .updateTable('sequence_messages')
        .set(set)
        .where('org_id', '=', own.orgId)
        .where('id', '=', message.id)
        .execute();
    }
    const now = await readPlace(own, payload);
    return now === null ? undefined : putOff(own, now, set.next_try_at, error.message);
  });
}

/** How often what was judged may have moved on before the job lets the next run see to it. */
const turns = 6;

export async function sendNext(ctx: JobContext, payload: Payload): Promise<Later | undefined> {
  const { org_id } = payload;
  const inCtx = <Result>(work: (own: WriteContext) => Promise<Result>) =>
    ctx.inOrg(org_id, (call) => work(contextFor(call, ctx)));
  /** The time of the mail moves with that of the job. A mail that is on its way or over keeps what it has. */
  const hold = (until: Later) =>
    inCtx(async (own) => {
      const place = await readPlace(own, payload);
      return place === null || place.enrollment.state !== 'scheduled' || place.next === null
        ? undefined
        : putOff(own, place, until.later, until.because);
    });
  let wasLookedUp = false;
  let wasRead = false;
  for (let turn = 0; turn < turns; turn += 1) {
    const judged = await inCtx((own) => judge(own, payload, wasLookedUp));
    if (judged.is === 'over') return undefined;
    if (judged.is === 'waits') return judged.until;
    const { due } = judged;
    const looksOnly = judged.is === 'cut';
    const { thread_id } = due.place.enrollment;
    const mailbox_id = due.place.mailbox.id;
    if (!looksOnly && thread_id !== null && !wasRead) {
      const box = await openMailbox(ctx, { org_id, mailbox_id });
      if (box === null) return hold(later(new Date(ctx.clock.now().getTime() + heldFor), 'No access'));
      const held = await whileReading(ctx, box, async () => {
        await syncThread(ctx, box, thread_id);
      });
      if (held !== undefined) return hold(held);
      wasRead = true;
      continue;
    }
    const went = await send(ctx, payload, due, looksOnly);
    if (went.is === 'end') return undefined;
    if (went.is === 'waits') return looksOnly ? went.until : hold(went.until);
    if (went.is === 'trouble') {
      const { trouble } = went;
      if (trouble.is !== 'access') return writeTrouble(ctx, payload, due, trouble);
      const box = await openMailbox(ctx, { org_id, mailbox_id });
      if (box === null) return hold(later(new Date(ctx.clock.now().getTime() + heldFor), 'No access'));
      const held = await whileReading(ctx, box, () => Promise.reject(trouble.error));
      return held === undefined ? undefined : hold(held);
    }
    if (looksOnly) wasLookedUp = true;
  }
  return hold(later(new Date(ctx.clock.now().getTime() + minute), 'It moved on while it was judged'));
}

/**
 * After the last try of a fault that nobody expected: the mail did not leave as far as anybody knows, it says why, and
 * it moves to the next day, where Gmail is asked for it before it is sent. People whom the job held stay held.
 */
export async function putOffADay(ctx: JobContext, payload: Payload, why: string): Promise<void> {
  await ctx.inOrg(payload.org_id, async (call) => {
    const own = contextFor(call, ctx);
    const place = await readPlace(own, payload);
    if (place?.next == null || place.enrollment.state !== 'scheduled') return;
    await own.trx
      .updateTable('sequence_messages')
      .set({ state_reason: why })
      .where('org_id', '=', own.orgId)
      .where('id', '=', place.next.id)
      .execute();
    const uneven = unevenOf(`${payload.enrollment_id}:${own.now.toISOString()}`) * heldFor;
    await putOff(own, place, new Date(own.now.getTime() + day + uneven), why);
  });
}
