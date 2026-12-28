/**
 * The job `notify.send`: what is due to one person on one channel. Chapter 28 section 8, chapter 05
 * sections 6.4 and 6.8. No transaction is open while a service outside answers.
 */
import { createHash } from 'node:crypto';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Devices, Trx } from '@superseo/db';
import type { Selectable } from 'kysely';
import { processCommsTracker } from '../health/comms.ts';
import { isWorthRetry } from './api.ts';
import {
  addressFails,
  type Delivery,
  type DropReason,
  fallBack,
  mark,
  plan,
  type SentChannel,
  type Step,
} from './deliveries.ts';
import { pageUrl } from './links.ts';
import { type Letter, letterHtml, letterText } from './mail/letter.ts';
import { type Item, noticeLetter, pushLine } from './mail/notice.ts';
import { isNudgeOver, ruleOf } from './nudge.ts';
import { inOrg, type NotifierParts } from './parts.ts';
import { listPeople, type Person, type Settings, settingsOf } from './people.ts';
import type { PushMessage, PushOutcome } from './push/port.ts';
import type { NoticeRow } from './rows.ts';
import { isOpen } from './settle.ts';
import { readThing } from './things.ts';
import { afterQuiet, emailTime, hour, minute, nextTry } from './timing.ts';
import { wordsFor } from './words/index.ts';

export interface SendAsked {
  readonly notification_id: string;
  readonly membership_id: string;
  readonly channel: SentChannel;
}

/** How long the notices of one turn wait for the turn to end, so that they go out as one. */
const turnLasts = 10 * minute;
const lookAgain = minute;

interface Due {
  readonly row: Delivery;
  readonly item: Item;
}
interface Ready {
  readonly person: Person;
  readonly settings: Settings;
  readonly due: readonly Due[];
  readonly letter: Letter | null;
  readonly push: Pick<PushMessage, 'title' | 'body'> | null;
}
/** What is to be sent now, and when there is more. */
interface Gathered {
  readonly ready: Ready | null;
  readonly next: Date | null;
}

const earliest = (dates: readonly (Date | null)[]): Date | null => {
  const times = dates.flatMap((date) => (date === null ? [] : [date.getTime()]));
  return times.length === 0 ? null : new Date(Math.min(...times));
};

/** Answers when the job has to run again: for a row that is due later, or one that a service did not take. */
export async function send(parts: NotifierParts, orgId: string, asked: SendAsked): Promise<Date | null> {
  const { ready, next } = await inOrg(parts, 'notify.send', orgId, (call) => gather(call, parts, asked));
  if (ready === null) return next;
  const again =
    asked.channel === 'email' ? await sendMail(parts, orgId, ready) : await sendPush(parts, orgId, ready);
  return earliest([next, again]);
}

async function gather(call: PortCall<Trx>, parts: NotifierParts, asked: SendAsked): Promise<Gathered> {
  const { trx } = call;
  const now = call.clock.now();
  const { notification_id, membership_id, channel } = asked;
  const notice = await trx
    .selectFrom('notifications')
    .select(['id', 'org_id', 'batch_id', 'urgency'])
    .where('id', '=', notification_id)
    .executeTakeFirst();
  if (notice === undefined) return { ready: null, next: null };
  const rows = await waitingRows(trx, notice, membership_id, channel, now);
  const later = earliest(rows.filter(({ due_at }) => due_at > now).map(({ due_at }) => due_at));
  const person = (await listPeople(trx)).find((one) => one.membership_id === membership_id);
  const current = rows.filter(({ due_at }) => due_at <= now);
  if (person === undefined) {
    for (const row of current) await mark(trx, row, { failed_reason: 'left' satisfies DropReason });
    return { ready: null, next: null };
  }
  const settings = await settingsOf(trx, notice.org_id, person);

  if (notice.urgency !== 'stop' && current.length > 0) {
    // The hours may have been set, or a try may have failed, since the row was planned.
    const quiet = afterQuiet(now, settings);
    if (quiet > now) return { ready: null, next: earliest([later, quiet]) };
    if (await turnGoesOn(trx, notice.batch_id, current, now)) {
      return { ready: null, next: earliest([later, new Date(now.getTime() + lookAgain)]) };
    }
  }

  const due: Due[] = [];
  let moved: Date | null = null;
  for (const row of current) {
    const checked = await check(trx, row, now);
    if ('drop' in checked) {
      await mark(trx, row, { failed_reason: checked.drop });
      if (checked.moved_to !== undefined) {
        const { id, org_id } = checked.notice;
        await plan(trx, {
          notice: { id, org_id },
          membership_id,
          channel,
          step: 'first',
          due_at: checked.moved_to,
        });
        moved = earliest([moved, checked.moved_to]);
      }
    } else due.push({ row, item: checked.item });
  }
  const next = earliest([later, moved]);
  if (due.length === 0) return { ready: null, next };

  if (channel === 'email' && (await addressFails(trx, membership_id, now))) {
    for (const { row, item } of due) {
      await mark(trx, row, { failed_reason: 'address_fails' satisfies DropReason });
      await fallBack(call, item.notice, row);
    }
    return { ready: null, next };
  }
  // Two steps of one notice that are due together are one message, told as the later step.
  const items = [...new Map(due.map(({ item }) => [item.notice.id, item])).values()];
  const writing = { trx, now, appOrigin: parts.appOrigin, person, settings };
  return {
    next,
    ready: {
      person,
      settings,
      due,
      letter: channel === 'email' ? await noticeLetter(writing, items) : null,
      push: channel === 'push' ? pushLine(wordsFor(settings), items) : null,
    },
  };
}

/** The rows of this notice that nothing was done with, and those that one turn asked with it. */
async function waitingRows(
  trx: Trx,
  notice: Pick<NoticeRow, 'id' | 'batch_id' | 'urgency'>,
  membershipId: string,
  channel: SentChannel,
  now: Date,
): Promise<readonly Delivery[]> {
  return trx
    .selectFrom('notification_deliveries as d')
    .innerJoin('notifications as n', (join) =>
      join.onRef('n.org_id', '=', 'd.org_id').onRef('n.id', '=', 'd.notification_id'),
    )
    .selectAll('d')
    .where('d.membership_id', '=', membershipId)
    .where('d.channel', '=', channel)
    .where('d.sent_at', 'is', null)
    .where('d.failed_reason', 'is', null)
    .where('d.due_at', '>', new Date(now.getTime() - 35 * 24 * hour))
    .where((e) =>
      notice.batch_id === null
        ? e('n.id', '=', notice.id)
        : e.or([
            e('n.id', '=', notice.id),
            e.and([e('n.batch_id', '=', notice.batch_id), e('n.urgency', '=', notice.urgency)]),
          ]),
    )
    .orderBy('d.due_at')
    .orderBy('n.created_at')
    .orderBy('d.id')
    .execute();
}

/** Whether the turn that asked is still at work, and may ask more in the same sitting. */
async function turnGoesOn(
  trx: Trx,
  runId: string | null,
  rows: readonly Delivery[],
  now: Date,
): Promise<boolean> {
  if (runId === null || rows.some(({ step }) => step !== 'first')) return false;
  if (rows.some(({ due_at }) => now.getTime() - due_at.getTime() >= turnLasts)) return false;
  const run = await trx.selectFrom('runs').select('state').where('id', '=', runId).executeTakeFirst();
  return run?.state === 'running' || run?.state === 'queued';
}

type Checked =
  | { readonly item: Item }
  | { readonly drop: DropReason; readonly notice: NoticeRow; readonly moved_to?: Date };

/** Looks at the notice and at its record once more, just before it is sent. */
async function check(trx: Trx, row: Delivery, now: Date): Promise<Checked> {
  const notice = await trx
    .selectFrom('notifications')
    .selectAll()
    .where('id', '=', row.notification_id)
    .executeTakeFirstOrThrow();
  if (!isOpen(notice)) return { drop: 'ended', notice };
  if (notice.state === 'snoozed') return { drop: 'snoozed', notice };
  const rule = await ruleOf(trx, notice.event);
  const thing = await readThing(trx, notice);
  if (rule === undefined || thing === null || !thing.waits) return { drop: 'ended', notice };
  if (thing.ends_at !== null && thing.ends_at <= now && notice.urgency === 'needs_you') {
    return { drop: 'ended', notice };
  }
  if (isNudgeOver(row, notice, rule, thing, now)) return { drop: 'moved', notice };
  if (row.channel === 'email' && row.step === 'first' && notice.urgency === 'needs_you') {
    // Its email is for the last 48 hours. What a digest told already is not mailed again.
    const at = emailTime(now, thing.ends_at);
    if (at === null) return { drop: 'moved', notice };
    if (at > now) return { drop: 'moved', notice, moved_to: at };
    if (await wasInDigest(trx, row)) return { drop: 'in_digest', notice };
  }
  return { item: { notice, rule, thing, step: row.step as Step } };
}

const wasInDigest = async (trx: Trx, row: Delivery): Promise<boolean> =>
  (await trx
    .selectFrom('notification_deliveries')
    .select('id')
    .where('notification_id', '=', row.notification_id)
    .where('membership_id', '=', row.membership_id)
    .where('channel', '=', 'digest')
    .where('sent_at', 'is not', null)
    .where('failed_reason', 'is', null)
    .executeTakeFirst()) !== undefined;

/** The same rows are the same mail, however often the job is tried. */
const mailKey = (due: readonly Due[]): string =>
  `notice-${createHash('sha256')
    .update(
      due
        .map(({ row }) => row.id)
        .sort()
        .join(' '),
    )
    .digest('hex')}`;

async function sendMail(parts: NotifierParts, orgId: string, ready: Ready): Promise<Date | null> {
  const { letter, person, due } = ready;
  if (letter === null) return null;
  try {
    const { message_id } = await parts.mailer.send({
      kind: 'notice',
      to: person.email,
      subject: letter.subject,
      text: letterText(letter),
      html: letterHtml(letter),
      key: mailKey(due),
    });
    await inOrg(parts, 'notify.send', orgId, async ({ trx, clock }) => {
      for (const { row } of due) await mark(trx, row, { sent_at: clock.now(), message_id });
    });
    return null;
  } catch (error) {
    if (!isMailFailure(error)) throw error;
    return missed(parts, orgId, due, 'email', isWorthRetry(error));
  }
}

const isMailFailure = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && typeof (error as { retry?: unknown }).retry === 'boolean';

/** A service did not take it. A stop takes the other channel at once, and this one is tried again. */
async function missed(
  parts: NotifierParts,
  orgId: string,
  due: readonly Due[],
  channel: SentChannel,
  isWorthIt: boolean,
): Promise<Date | null> {
  return inOrg(parts, 'notify.send', orgId, async (call) => {
    const now = call.clock.now();
    const tries: (Date | null)[] = [];
    for (const { row, item } of due) {
      const at = isWorthIt ? nextTry(channel, row.due_at, now) : null;
      if (at === null) await mark(call.trx, row, { failed_reason: 'not_sent' satisfies DropReason });
      tries.push(at);
      await fallBack(call, item.notice, row);
    }
    return earliest(tries);
  });
}

// ------------------------------------------------------------------------------------------------------ push

type Device = Pick<Selectable<Devices>, 'id' | 'kind' | 'push_address' | 'web_push_keys'>;

/** The devices belong to the person and not to the organization, so the person is the caller here. */
const asPerson = <Result>(
  parts: NotifierParts,
  identityId: string,
  work: (trx: Trx) => Promise<Result>,
): Promise<Result> => parts.app.transaction({ kind: 'job', app: 'app', identityId }, work);

const devicesOf = (parts: NotifierParts, identityId: string): Promise<Device[]> =>
  asPerson(parts, identityId, (trx) =>
    trx
      .selectFrom('devices')
      .select(['id', 'kind', 'push_address', 'web_push_keys'])
      .where('identity_id', '=', identityId)
      .where('push_on', '=', true)
      .orderBy('created_at')
      .execute(),
  );

async function removeDevices(
  parts: NotifierParts,
  identityId: string,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  await asPerson(parts, identityId, (trx) =>
    trx.deleteFrom('devices').where('identity_id', '=', identityId).where('id', 'in', ids).execute(),
  );
  processCommsTracker.recordPushTokenRefused(ids.length, parts.clock.now());
  parts.log.warn({ devices: ids.length }, 'A push service refused a device, and it was removed');
}

/** Sends to every device of one person. A device that is refused is removed. */
async function pushTo(
  parts: NotifierParts,
  identityId: string,
  devices: readonly Device[],
  message: PushMessage,
): Promise<readonly (readonly [Device, PushOutcome])[]> {
  const known = devices.map((device) => ({ ...device, kind: device.kind as 'ios' | 'android' | 'web' }));
  const outcomes = await parts.push.send(known, message);
  const answered = devices.map(
    (device, n) => [device, outcomes[n] ?? { state: 'later', why: 'No answer' }] as const,
  );
  for (const [device, outcome] of answered) {
    if (outcome.state === 'failed' || outcome.state === 'later') {
      parts.log.warn({ device: device.id, state: outcome.state, why: outcome.why }, 'A push was not taken');
    }
  }
  const which = (state: PushOutcome['state']) =>
    answered.filter(([, outcome]) => outcome.state === state).map(([{ id }]) => id);
  await removeDevices(parts, identityId, which('refused'));
  const sent = which('sent');
  if (sent.length > 0) {
    const now = parts.clock.now();
    await asPerson(parts, identityId, (trx) =>
      trx.updateTable('devices').set({ last_push_at: now }).where('id', 'in', sent).execute(),
    );
  }
  return answered;
}

/**
 * Push delivery is at-least-once because push services take no provider idempotency key; a retry after a DB
 * mark failure relies on the shared `tag` for UI collapse on the device.
 */
async function sendPush(parts: NotifierParts, orgId: string, ready: Ready): Promise<Date | null> {
  const { person, push, due } = ready;
  const [first] = due;
  if (push === null || first === undefined) return null;
  const { notice, thing } = first.item;
  const devices = await devicesOf(parts, person.identity_id);
  if (devices.length === 0) {
    await inOrg(parts, 'notify.send', orgId, async (call) => {
      for (const { row, item } of due) {
        await mark(call.trx, row, { failed_reason: 'no_device' satisfies DropReason });
        await fallBack(call, item.notice, row);
      }
    });
    return null;
  }
  const isOne = due.every(({ item }) => item.notice.id === notice.id);
  const now = parts.clock.now();
  const left = thing.ends_at === null ? 24 * hour : thing.ends_at.getTime() - now.getTime();
  const answered = await pushTo(parts, person.identity_id, devices, {
    ...push,
    url: pageUrl(parts.appOrigin, isOne ? thing.page : { name: 'Main', params: {} }),
    notification_id: isOne ? notice.id : null,
    event: isOne ? notice.event : null,
    tag: isOne ? notice.id : (notice.batch_id ?? notice.id),
    urgent: notice.urgency === 'stop',
    lasts_seconds: Math.round(Math.min(24 * hour, Math.max(minute, left)) / 1000),
    // A standing approval is never given from a notice (05 section 6.3).
    category: isOne && notice.event === 'approval.requested' ? 'approval' : null,
  });
  const taken = answered.flatMap(([device, outcome]) =>
    outcome.state === 'sent' ? [`${device.id}=${outcome.ticket ?? taker}`] : [],
  );
  if (taken.length === 0) {
    const isWorthIt = answered.some(([, outcome]) => outcome.state === 'later');
    return missed(parts, orgId, due, 'push', isWorthIt);
  }
  await inOrg(parts, 'notify.send', orgId, async (call) => {
    const at = call.clock.now();
    for (const { row } of due) {
      await mark(call.trx, row, { sent_at: at, message_id: `${ticketMark}${taken.join(',')}` });
    }
    if (!taken.some((entry) => !entry.endsWith(`=${taker}`))) return;
    const membership_id = person.membership_id;
    await call.enqueue({
      kind: 'notify.send',
      payload: { notification_id: notice.id, membership_id, channel: 'push', receipts: true },
      key: `notify.send:${notice.id}:${membership_id}:receipts`,
      // Before it is seen, 5 minutes after the step, whether a stop reached anybody.
      run_at: new Date(at.getTime() + 4 * minute),
    });
  });
  return null;
}

// -------------------------------------------------------------------------------------------------- receipts

const ticketMark = 'push:';
/** In place of a ticket, where the push service of a browser took it: it says nothing more. */
const taker = 'taken';

/**
 * Asks Expo what became of its tickets. A phone that is gone is removed, and a push that reached no device
 * counts as failed. Receipts are there after some minutes, and for a day.
 */
export async function readReceipts(
  parts: NotifierParts,
  orgId: string,
  asked: Omit<SendAsked, 'channel'>,
): Promise<Date | null> {
  const now = parts.clock.now();
  const found = await inOrg(parts, 'notify.send', orgId, async ({ trx }) => ({
    person: (await listPeople(trx)).find(({ membership_id }) => membership_id === asked.membership_id),
    rows: await trx
      .selectFrom('notification_deliveries')
      .selectAll()
      .where('notification_id', '=', asked.notification_id)
      .where('membership_id', '=', asked.membership_id)
      .where('channel', '=', 'push')
      .where('failed_reason', 'is', null)
      .where('sent_at', '>', new Date(now.getTime() - hour))
      .execute(),
  }));
  const pushes = found.rows.map((row) => ({ row, tickets: ticketsOf(row.provider_message_id) }));
  const asking = [
    ...new Set(
      pushes
        .flatMap(({ tickets }) => tickets.map(([, ticket]) => ticket))
        .filter((ticket) => ticket !== taker),
    ),
  ];
  if (asking.length === 0 || found.person === undefined) return null;
  const receipts = await parts.push.receipts(asking);
  const said = (ticket: string) => (ticket === taker ? 'delivered' : (receipts.get(ticket) ?? 'unknown'));

  const gone = pushes.flatMap(({ tickets }) =>
    tickets.filter(([, ticket]) => said(ticket) === 'refused').map(([device]) => device),
  );
  await removeDevices(parts, found.person.identity_id, [...new Set(gone)]);
  const lost = pushes.filter(({ tickets }) =>
    tickets.every(([, ticket]) => ['refused', 'failed'].includes(said(ticket))),
  );
  if (lost.length > 0) {
    await inOrg(parts, 'notify.send', orgId, async (call) => {
      const notice = await call.trx
        .selectFrom('notifications')
        .select(['id', 'org_id', 'urgency'])
        .where('id', '=', asked.notification_id)
        .executeTakeFirst();
      for (const { row } of lost) {
        await mark(call.trx, row, { failed_reason: 'not_sent' satisfies DropReason });
        if (notice !== undefined) await fallBack(call, notice, row);
      }
    });
  }
  return asking.some((ticket) => said(ticket) === 'unknown') ? new Date(now.getTime() + 15 * minute) : null;
}

function ticketsOf(stored: string | null): readonly (readonly [device: string, ticket: string])[] {
  if (stored === null || !stored.startsWith(ticketMark)) return [];
  return stored
    .slice(ticketMark.length)
    .split(',')
    .map((entry) => {
      const at = entry.indexOf('=');
      return [entry.slice(0, at), entry.slice(at + 1)] as const;
    });
}

// ------------------------------------------------------------------------------------------------------ test

/** `notification.test_send`: to the caller's own devices, and to nobody else. */
export async function sendTest(parts: NotifierParts, orgId: string, membershipId: string): Promise<void> {
  const found = await inOrg(parts, 'notify.send', orgId, async ({ trx }) => {
    const person = (await listPeople(trx)).find(({ membership_id }) => membership_id === membershipId);
    return person === undefined ? null : { person, settings: await settingsOf(trx, orgId, person) };
  });
  if (found === null) return;
  const { identity_id } = found.person;
  const devices = await devicesOf(parts, identity_id);
  if (devices.length === 0) return;
  const words = wordsFor(found.settings);
  await pushTo(parts, identity_id, devices, {
    title: words('push.test.title'),
    body: words('push.test.line'),
    url: pageUrl(parts.appOrigin, { name: 'Notifications', params: {} }),
    notification_id: null,
    event: null,
    tag: 'test',
    urgent: false,
    lasts_seconds: 300,
    category: null,
  });
}
