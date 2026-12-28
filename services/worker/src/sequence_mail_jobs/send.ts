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
import type { WriteContext } from '../api.ts';
import { stepCarrier } from '../approved_sends_jobs/sequence-messages.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { openMailbox, syncThread, whileReading } from '../mailbox_reading_jobs/index.ts';
import { contextFor } from '../operation-context.ts';
import { type Item, leave } from '../sending/index.ts';
import { writtenUnder } from '../sending/outcome.ts';
import {
  endReturned,
  putOffAgain,
  type Returned,
  returnedMail,
  sendAgain,
  writeAgainTrouble,
} from './again.ts';
import { type Cut, cutWrites, settleCut } from './cut.ts';
import { pauseAtLimit, pauseAtPolicy } from './health.ts';
import { mailOf, payloadOf, writeKey } from './mail.ts';
import { moveOn, wake } from './moved.ts';
import { unevenOf, waitsFor } from './pace.ts';
import {
  done,
  endSequence,
  finishWhenOver,
  type Message,
  type Payload,
  type Place,
  putOff,
  readPlace,
  skipMessage,
  skipRetried,
} from './place.ts';
import { day, heldFor, hour, minute, spent, type Trouble, triesAgain, troubleOf } from './trouble.ts';

type Judged =
  /** Nothing is left to do for this person now. */
  | { readonly is: 'over' }
  | { readonly is: 'waits'; readonly until: Later }
  | { readonly is: 'go'; readonly due: Due }
  /** Their last mail came back for now, and its time has come again. */
  | { readonly is: 'again'; readonly place: Place; readonly returned: Returned }
  /** An earlier run was cut while it sent. Gmail is asked before anything else. */
  | { readonly is: 'cut'; readonly cut: Cut };

interface Due {
  readonly place: Place;
  readonly message: Message;
  readonly approval_id: string;
}

const over: Judged = { is: 'over' };
const waits = (until: Later | undefined): Judged => (until === undefined ? over : { is: 'waits', until });

const itemOf = (org_id: string, { place, message, approval_id }: Due): Item => ({
  org_id,
  approval_id,
  message: { id: message.id, to: place.to, payload: payloadOf(place, message) },
});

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

/** What holds the next mail to a person back, whichever it is. Null: it may leave now. */
async function heldBack(
  ctx: WriteContext,
  place: Place,
  position: number,
): Promise<{ readonly at: Date; readonly because: string } | null> {
  const { now } = ctx;
  const { sequence, enrollment, mailbox } = place;
  const at = new Date(now.getTime() + heldFor);
  const above = await stoppedAbove(ctx, sequence);
  if (above !== null) return { at, because: above.text };
  if (!['ramping', 'sending'].includes(mailbox.state)) return { at, because: 'Its mailbox is not sending' };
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
    return { at, because: 'The mailbox was not read for hours' };
  }
  return waitsFor(ctx, {
    mailbox_id: mailbox.id,
    sequence_id: sequence.id,
    enrollment_id: enrollment.id,
    position,
    cap_today: mailbox.cap_today,
    cap_per_day: sequence.cap_per_day,
    zone: place.zone,
    org_zone: place.org_zone,
    hours: place.hours,
  });
}

/** A mail that came back comes before any later one: its next send, or the end after the third. */
async function judgeReturned(ctx: WriteContext, place: Place, returned: Returned): Promise<Judged> {
  const { now } = ctx;
  const { message, again } = returned;
  if (again > triesAgain.length) {
    await endReturned(ctx, place, 'The mail came back each time');
    return over;
  }
  if (message.next_try_at === null) {
    const from = new Date(now.getTime() + (triesAgain[again - 1] ?? day));
    return waits(
      await putOffAgain(ctx, place, message, from, 'It came back for now, and is sent again', {
        attempts: 0,
      }),
    );
  }
  if (message.next_try_at > now) return { is: 'waits', until: wake(place, message.next_try_at) };
  if (message.attempts > triesAgain.length) {
    await endReturned(ctx, place, spent().error.message);
    return over;
  }
  // It is no new person, so the limit of new people and the turn of the follow-ups do not hold it.
  const held = await heldBack(ctx, place, Math.max(2, message.position));
  if (held !== null) return waits(await putOffAgain(ctx, place, message, held.at, held.because));
  return { is: 'again', place, returned };
}

/** Why a mail that was being tried again is not sent any more, by how its person ended. */
const whyEnded: Readonly<Record<string, string>> = {
  replied: 'They replied',
  colleague_replied: 'A colleague replied',
  bounce: 'The address does not take mail',
  unsubscribe: 'They asked not to be written to',
  answered_by_hand: 'A person answered them by hand',
  removed: 'A person took them out of the sequence',
  stage_set: 'A person set the stage of their lead',
  suppressed: 'This person is on the do-not-contact list',
  sequence_stopped: 'A person ended the sequence',
  not_after: 'The last day of the sequence came first',
};

async function judge(ctx: WriteContext, payload: Payload, looked: ReadonlySet<string>): Promise<Judged> {
  const { now } = ctx;
  let place = await readPlace(ctx, payload);
  if (place === null) return over;
  const cut = (await cutWrites(ctx, place)).find(({ key }) => !looked.has(key));
  if (cut !== undefined) return { is: 'cut', cut };
  const { sequence } = place;
  const isRunning = sequence.state === 'running';
  if (['replied', 'stopped', 'done'].includes(place.enrollment.state)) {
    // It was looked up, and did not leave. Whoever ended leaves it to the sender to say so.
    const { state, stopped_reason } = place.enrollment;
    await skipRetried(
      ctx,
      place.enrollment.id,
      whyEnded[stopped_reason ?? state] ?? 'Nothing more is sent to them',
    );
  }
  if (isRunning && sequence.not_after !== null && sequence.not_after <= now) {
    await endSequence(ctx, sequence.id);
    return over;
  }
  if (place.enrollment.state === 'held' && place.next?.state === 'retrying') {
    // They keep their place. The sweep asks for every mail whose time came, so the time moves to when they are back.
    const { held_until } = place.enrollment;
    const back = held_until !== null && held_until > now ? held_until : new Date(now.getTime() + heldFor);
    await ctx.trx
      .updateTable('sequence_messages')
      .set({ next_try_at: back })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', place.next.id)
      .where('next_try_at', '<', back)
      .execute();
    return over;
  }
  if (isRunning && ['scheduled', 'waiting'].includes(place.enrollment.state)) {
    const returned = await returnedMail(ctx, place);
    if (returned !== null) return judgeReturned(ctx, place, returned);
  }
  if (place.enrollment.state === 'waiting') {
    const { next_send_at } = place.enrollment;
    if (next_send_at === null) return over;
    if (next_send_at > now) return { is: 'waits', until: wake(place, next_send_at) };
    place = await endWait(ctx, place, payload);
    if (place === null) return over;
  }
  const { enrollment, next } = place;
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
  const held = await heldBack(ctx, place, next.position);
  if (held !== null) return waits(await putOff(ctx, place, held.at, held.because));
  return { is: 'go', due: { place, message: next, approval_id: sequence.approval_id } };
}

/** What stood when the mail was judged stands no more. It is judged again, and nothing was marked. */
class MovedOnError extends Error {
  override name = 'MovedOnError';
}

type Went =
  | { readonly is: 'end' }
  | { readonly is: 'again' }
  | { readonly is: 'waits'; readonly until: Later }
  | { readonly is: 'trouble'; readonly trouble: Trouble };

/** Lets one mail leave. Every try before it was looked up, so what is begun and not answered is not at Gmail. */
async function send(ctx: JobContext, payload: Payload, due: Due): Promise<Went> {
  const { org_id } = payload;
  const { place, message, approval_id } = due;
  const base = stepCarrier(mailOf(place, message));
  const key = writeKey(approval_id, message.id);
  const isSpent = message.attempts > triesAgain.length;
  let trouble: Trouble | null = null;
  const inCtx = <Result>(work: (own: WriteContext) => Promise<Result>) =>
    ctx.inOrg(org_id, (call) => work(contextFor(call, ctx)));

  const carrier: ReturnType<typeof stepCarrier> = {
    ...base,
    async prepare(own, row) {
      const { state } = await writtenUnder(own.trx, own.orgId, key);
      const now = await readPlace(own, payload);
      const isDue =
        state !== 'done' &&
        now !== null &&
        now.sequence.state === 'running' &&
        now.sequence.approval_id === approval_id &&
        (now.sequence.not_after === null || now.sequence.not_after > own.now) &&
        now.enrollment.state === 'scheduled' &&
        now.next?.id === message.id;
      if (!isDue) throw new MovedOnError('It moved on while it was judged');
      return base.prepare(own, row);
    },
    look: () => Promise.resolve(null),
    async send(sending, prepared) {
      const soon = later(new Date(ctx.clock.now().getTime() + heldFor), 'Gmail did not take it');
      if (isSpent) {
        trouble = spent();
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
      await base.record(own, row, answer, prepared);
      await moveOn(own, payload, message.id, place.mailbox.id, answer.sent_at);
    },
  };

  let left: Awaited<ReturnType<typeof leave>>;
  try {
    left = await leave(ctx, itemOf(org_id, due), carrier);
  } catch (error) {
    if (!(error instanceof MovedOnError)) throw error;
    return { is: 'again' };
  }
  if (trouble !== null) return { is: 'trouble', trouble };
  if ('later' in left) return { is: 'waits', until: left };
  if (left.end === 'sent') return { is: 'end' };
  const { end, reason } = left;
  await inCtx(async (own) => {
    const now = await readPlace(own, payload);
    if (now === null) return;
    if (end === 'skip') return skipMessage(own, now, message, 'suppressed', reason);
    if (end === 'unknown') {
      // Leave the message un-skipped and the address unmarked so the next look checks Gmail or a person verifies it.
      const at = new Date(own.now.getTime() + day);
      await putOff(own, now, at, reason);
      return;
    }
    if (end === 'refused') return skipMessage(own, now, message, 'sequence_stopped', reason);
    const approval = await own.trx
      .selectFrom('approvals')
      .select('state')
      .where('org_id', '=', own.orgId)
      .where('id', '=', approval_id)
      .executeTakeFirst();
    // The approval ended with its sequence, which says why. A void approval (hash mismatch) still skips the altered mail.
    if (now.sequence.state !== 'running' && approval?.state !== 'void') return;
    const isOver = approval?.state === 'used' || approval?.state === 'expired';
    await skipMessage(own, now, message, isOver ? 'not_after' : 'sequence_stopped', reason);
  });
  return { is: 'end' };
}

/** What the records say after Gmail did not take a mail: the next one, or `returned`, which was to be sent again. */
async function writeTrouble(
  ctx: JobContext,
  payload: Payload,
  messageId: string,
  trouble: Trouble,
): Promise<Later | undefined> {
  const { is, error } = trouble;
  return ctx.inOrg(payload.org_id, async (call) => {
    const own = contextFor(call, ctx);
    const place = await readPlace(own, payload);
    const message = place?.messages.find(({ id }) => id === messageId);
    if (place === null || message === undefined) return undefined;
    const { mailbox } = place;
    if (is === 'limit' || is === 'policy') {
      // People are held with their mailbox, and the sweep queues them once a person started it again.
      await (is === 'limit'
        ? pauseAtLimit(own, mailbox.id, [messageId])
        : pauseAtPolicy(own, mailbox.id, error.message, [messageId]));
      return undefined;
    }
    if (message.state === 'sent') {
      const returned = await returnedMail(own, place);
      return returned === null ? undefined : writeAgainTrouble(own, place, returned, trouble);
    }
    if (place.next?.id !== messageId) return undefined;
    if (is === 'spent') {
      await skipMessage(own, place, message, 'bounce', error.message);
      return undefined;
    }
    const attempts = message.attempts + 1;
    // After the last of them one more run asks Gmail whether it is there after all, and sends nothing.
    const waits = triesAgain[attempts - 1] ?? heldFor;
    const set = { attempts, state_reason: error.message, next_try_at: new Date(own.now.getTime() + waits) };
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
  /** The time of the mail moves with that of the job. */
  const hold = (until: Later, messageId?: string) =>
    inCtx(async (own) => {
      const place = await readPlace(own, payload);
      if (place === null) return undefined;
      const { enrollment, messages, next } = place;
      const isOpen = ['scheduled', 'waiting'].includes(enrollment.state);
      const message = messages.find(({ id }) => id === messageId);
      if (isOpen && message?.state === 'sent') {
        return putOffAgain(own, place, message, until.later, until.because);
      }
      if (enrollment.state === 'scheduled' && next !== null) {
        return putOff(own, place, until.later, until.because);
      }
      // A mail to somebody who ended meanwhile is only looked up, and at that time.
      if (message?.state !== 'retrying') return message === undefined ? undefined : until;
      await own.trx
        .updateTable('sequence_messages')
        .set({ next_try_at: until.later })
        .where('org_id', '=', own.orgId)
        .where('id', '=', message.id)
        .execute();
      return until;
    });
  const looked = new Set<string>();
  let wasRead = false;
  for (let turn = 0; turn < turns; turn += 1) {
    const judged = await inCtx((own) => judge(own, payload, looked));
    if (judged.is === 'over') return undefined;
    if (judged.is === 'waits') return judged.until;
    if (judged.is === 'cut') {
      const held = await settleCut(ctx, payload, judged.cut);
      if (held !== null) return hold(held, judged.cut.message.id);
      looked.add(judged.cut.key);
      continue;
    }
    const { place, message } =
      judged.is === 'go' ? judged.due : { place: judged.place, message: judged.returned.message };
    const { thread_id } = place.enrollment;
    const mailbox_id = place.mailbox.id;
    if (thread_id !== null && !wasRead) {
      const box = await openMailbox(ctx, { org_id, mailbox_id });
      if (box === null) {
        return hold(later(new Date(ctx.clock.now().getTime() + heldFor), 'No access'), message.id);
      }
      const held = await whileReading(ctx, box, async () => {
        await syncThread(ctx, box, thread_id);
      });
      if (held !== undefined) return hold(held, message.id);
      wasRead = true;
      continue;
    }
    const went =
      judged.is === 'go'
        ? await send(ctx, payload, judged.due)
        : await sendAgain(ctx, payload, judged.returned);
    if (went.is === 'end') return undefined;
    if (went.is === 'waits') return hold(went.until, message.id);
    if (went.is === 'trouble') {
      const { trouble } = went;
      if (trouble.is !== 'access') return writeTrouble(ctx, payload, message.id, trouble);
      const box = await openMailbox(ctx, { org_id, mailbox_id });
      if (box === null) {
        return hold(later(new Date(ctx.clock.now().getTime() + heldFor), 'No access'), message.id);
      }
      const held = await whileReading(ctx, box, () => Promise.reject(trouble.error));
      return held === undefined ? undefined : hold(held, message.id);
    }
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
    if (place === null) return;
    const { enrollment, messages, next } = place;
    const uneven = unevenOf(`${payload.enrollment_id}:${own.now.toISOString()}`) * heldFor;
    const at = new Date(own.now.getTime() + day + uneven);
    const returned = messages.find(({ state, next_try_at }) => state === 'sent' && next_try_at !== null);
    if (returned !== undefined && ['scheduled', 'waiting'].includes(enrollment.state)) {
      await putOffAgain(own, place, returned, at, why);
      return;
    }
    const message = next ?? messages.find(({ state }) => state === 'retrying');
    if (message === undefined) return;
    // One that is tried again is asked for by the sweep, whatever became of its person.
    await own.trx
      .updateTable('sequence_messages')
      .set({ state_reason: why, ...(message.state === 'retrying' ? { next_try_at: at } : {}) })
      .where('org_id', '=', own.orgId)
      .where('id', '=', message.id)
      .execute();
    if (enrollment.state === 'scheduled') await putOff(own, place, at, why);
  });
}
