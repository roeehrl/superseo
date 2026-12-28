/**
 * The rows of `notification_deliveries`. A row is written before anything is sent, and its key is notice,
 * member, channel and due time: a job that runs twice finds it sent. Chapter 25 section 2, chapter 27 section 2.
 */
import type { NoticeChannel } from '@superseo/api-contract/manifest/notices';
import type { PortCall } from '@superseo/api-contract/ports';
import type { NotificationDeliveries, Trx } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { endsMailTo } from './api.ts';
import { channelsFor, type Person, type Rule, settingsOf } from './people.ts';
import type { NoticeRow } from './rows.ts';
import { afterQuiet, emailTime, minute } from './timing.ts';
import { minutesOf, nextTime } from './zone.ts';

export type Delivery = Selectable<NotificationDeliveries>;
export type Step = 'first' | 'nudge' | 'escalation';
export type SentChannel = 'push' | 'email';

/** `failed_reason` of a row that was not sent, beside those of the mail service. */
export type DropReason =
  'ended' | 'snoozed' | 'in_digest' | 'moved' | 'no_device' | 'address_fails' | 'not_sent' | 'left';

export interface Mark {
  readonly sent_at?: Date;
  readonly failed_reason?: string;
  readonly message_id?: string;
}

export async function mark(trx: Trx, row: Pick<Delivery, 'id' | 'due_at'>, now: Mark): Promise<void> {
  await sql`select app.mark_delivery(${row.id}::uuid, ${row.due_at}::timestamptz,
    was_sent_at => ${now.sent_at ?? null}::timestamptz, why_failed => ${now.failed_reason ?? null}::text,
    message_id => ${now.message_id ?? null}::text)`.execute(trx);
}

export interface Plan {
  readonly notice: Pick<NoticeRow, 'id' | 'org_id'>;
  readonly membership_id: string;
  readonly channel: NoticeChannel;
  readonly step: Step;
  readonly due_at: Date;
  readonly sent_at?: Date;
}

/** False when the row was there already. */
export async function plan(trx: Trx, given: Plan): Promise<boolean> {
  const { notice, ...row } = given;
  const made = await trx
    .insertInto('notification_deliveries')
    .values({ ...row, org_id: notice.org_id, notification_id: notice.id })
    .onConflict((conflict) =>
      conflict.columns(['org_id', 'notification_id', 'membership_id', 'channel', 'due_at']).doNothing(),
    )
    .returning('id')
    .executeTakeFirst();
  return made !== undefined;
}

/** One person's sends on one channel go one after the other, so that no two jobs send the same thing. */
export const sendJob = (
  notificationId: string,
  membershipId: string,
  channel: SentChannel,
  runAt?: Date,
) => ({
  kind: 'notify.send' as const,
  payload: { notification_id: notificationId, membership_id: membershipId, channel },
  key: `notify.send:${notificationId}:${membershipId}:${channel}`,
  queue: `notify:${membershipId}:${channel}`,
  ...(runAt === undefined ? {} : { run_at: runAt }),
});

export interface Telling {
  readonly notice: Pick<NoticeRow, 'id' | 'org_id' | 'urgency' | 'ends_at'>;
  readonly rule: Rule;
  readonly step: Step;
  /** The moment the step was due. It is the key of its rows, so a step that runs twice is one. */
  readonly due_at: Date;
}

/**
 * Plans one step for some people, on the channels of each. A stop goes out at once on all of them. The push
 * of a needs_you waits for the end of quiet hours, and so does its email, which goes out by itself only
 * within 48 hours of the end.
 */
export async function tell(call: PortCall<Trx>, telling: Telling, people: readonly Person[]): Promise<void> {
  const { trx } = call;
  const { notice, rule, step, due_at } = telling;
  const now = call.clock.now();
  for (const person of people) {
    const { membership_id } = person;
    const settings = await settingsOf(trx, notice.org_id, person);
    const quiet = (at: Date) => (notice.urgency === 'stop' ? at : afterQuiet(at, settings));
    for (const channel of await channelsFor(trx, rule, membership_id)) {
      if (channel === 'digest') {
        // It waits for the person's next digest. What is still open then is a line in each later one.
        if (step !== 'first' || !settings.digest_on) continue;
        const next = nextTime(now, settings.zone, minutesOf(settings.digest_at));
        await plan(trx, { notice, membership_id, channel, step, due_at: next });
        continue;
      }
      if (channel === 'in_app') {
        await plan(trx, { notice, membership_id, channel, step, due_at, sent_at: now });
        continue;
      }
      const from =
        channel === 'push' || notice.urgency === 'stop' ? due_at : emailTime(due_at, notice.ends_at);
      if (from === null) continue;
      const due = quiet(from);
      if (await plan(trx, { notice, membership_id, channel, step, due_at: due })) {
        await call.enqueue(sendJob(notice.id, membership_id, channel, due > now ? due : undefined));
      }
    }
  }
  if (notice.urgency === 'stop' && people.length > 0) await call.enqueue(reachedJob(notice.id, now));
}

/** 5 minutes after each step of a stop it is seen whether it reached anybody (25 section 9.1). */
export const reachedAfter = 5 * minute;
const reachedJob = (id: string, now: Date) => ({
  kind: 'notify.settle' as const,
  payload: { notification_id: id },
  key: `notify.settle:${id}`,
  run_at: new Date(now.getTime() + reachedAfter),
});

const failsFor = 90;
/**
 * Whether the mail service said that this person's address takes no mail from us: it does not exist, or the
 * person marked us as spam. It is tried again after 90 days.
 */
export async function addressFails(trx: Trx, membershipId: string, now: Date): Promise<boolean> {
  const rows = await trx
    .selectFrom('notification_deliveries')
    .select('failed_reason')
    .distinct()
    .where('membership_id', '=', membershipId)
    .where('channel', 'in', ['email', 'digest'])
    .where('failed_reason', 'is not', null)
    .where('due_at', '>', new Date(now.getTime() - failsFor * 24 * 60 * minute))
    .execute();
  return rows.some(({ failed_reason }) => endsMailTo(failed_reason));
}

/** Whether a row carried its notice to the person: a service took it, and no report says that it failed. */
export const wasSent = (row: Pick<Delivery, 'sent_at' | 'failed_reason'>): boolean =>
  row.sent_at !== null && row.failed_reason === null;

/**
 * A stop that one channel cannot carry goes by the other one, also when the person switched that off. False:
 * it went there already.
 */
export async function fallBack(
  call: PortCall<Trx>,
  notice: Pick<NoticeRow, 'id' | 'org_id' | 'urgency'>,
  row: Pick<Delivery, 'membership_id' | 'channel' | 'step' | 'due_at'>,
): Promise<boolean> {
  if (notice.urgency !== 'stop') return false;
  const channel = row.channel === 'push' ? 'email' : 'push';
  const { membership_id, step, due_at } = row;
  const isNew = await plan(call.trx, { notice, membership_id, channel, step: step as Step, due_at });
  if (isNew) await call.enqueue(sendJob(notice.id, membership_id, channel));
  return isNew;
}
