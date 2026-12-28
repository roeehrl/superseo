/** Events become notices, by the rows of `notification_rules`. Chapter 28 section 8, chapter 21 section 27. */
import { createHash } from 'node:crypto';
import { unnamedNotices } from '@superseo/api-contract/manifest/notices';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import type { EventConsumer } from '../api.ts';
import { organizationIds } from '../context.ts';
import type { EventRow } from './api.ts';
import { tell } from './deliveries.ts';
import { callOf, inOrg, type NotifierParts } from './parts.ts';
import { firstToTell, listPeople, type Rule } from './people.ts';
import { find, isRecord } from './rows.ts';
import { openStates, settleBy } from './settle.ts';
import { type About, isNoticeEvent, readThing } from './things.ts';
import { nextNudge } from './timing.ts';

const paramOf = (event: EventRow, key: string): unknown =>
  isRecord(event.params) ? event.params[key] : undefined;

/** The case of an event that is told: the column `when` of the manifest, which holds for these alone. */
const isTold: Readonly<Record<string, (trx: Trx, event: EventRow) => Promise<boolean> | boolean>> = {
  // It paused itself. A pause that a person pressed is not told.
  'standing.paused': async (trx, event) =>
    (await find(trx, 'standing_approvals', event.record_id))?.paused_by === null,
  'thread.reply_sorted': (_trx, event) => event.state_after === 'needs_answer',
  // All outbound work, by the organization's own pause or by a switch of the platform. The switch of one
  // mailbox stops that mailbox alone.
  'pause.started': async (trx, event) => {
    if (paramOf(event, 'paused') === 'outbound') return true;
    const work = paramOf(event, 'kind_of_work');
    if (paramOf(event, 'paused') !== 'platform' || (work !== 'outbound' && work !== 'everything'))
      return false;
    return (await find(trx, 'feature_switches', event.record_id))?.mailbox_id == null;
  },
  'task.needs_person': async (trx, event) => {
    const task = await find(trx, 'tasks', event.record_id);
    if (task === undefined) return false;
    return (
      task.queue_group === 'post_by_hand' ||
      (task.queue_group === 'unblock' && task.record_kind === 'approval')
    );
  },
  'task.due': async (trx, event) =>
    (await find(trx, 'tasks', event.record_id))?.queue_group === 'post_by_hand',
};

/** `handoff_tries` starts at 0 and increments on retry (0 -> 1 -> 2 -> 3); stops under Unblock after the fourth lapse (once all 3 retries are used, when `handoff_tries` is 3) (19 §10). */
const mostHandoffs = 3;

/** The record a notice is about. Null: this event is not told. */
async function aboutOf(trx: Trx, orgId: string, event: EventRow): Promise<About | null> {
  const about: About = {
    org_id: orgId,
    event: event.name,
    record_kind: event.record_kind,
    record_id: event.record_id,
    record_key: '',
    product_id: event.product_id,
    ends_at: null,
    params: event.params,
    created_at: event.at,
  };
  if (event.name === 'runway.low') {
    const stream = paramOf(event, 'stream');
    const key = isRecord(stream) ? stream.key : stream;
    return { ...about, record_key: typeof key === 'string' ? key : '' };
  }
  if (event.name === 'budget.warned') {
    // One for each period of a budget.
    const start = paramOf(event, 'period_start');
    return { ...about, record_key: typeof start === 'string' ? start : '' };
  }
  if (event.name !== 'handoff.lapsed') return about;
  const handoff = await find(trx, 'handoffs', event.record_id);
  const session = await find(trx, 'browser_sessions', handoff?.session_id ?? null);
  const task = await find(trx, 'tasks', session?.task_id ?? null);
  if (task === undefined || task.handoff_tries < mostHandoffs) return null;
  return { ...about, record_kind: 'task', record_id: task.id, product_id: task.product_id };
}

/** An event of the platform is told in each organization, so each gets an id of its own from the event's. */
function noticeId(event: EventRow, orgId: string): string {
  if (event.org_id !== null) return event.id;
  const bytes = createHash('sha256').update(`${event.id} ${orgId}`).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x80;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** Makes the notice of an event with its first deliveries. An open one for the same thing stays the one. */
async function make(
  call: PortCall<Trx>,
  parts: NotifierParts,
  rules: ReadonlyMap<string, Rule>,
  event: EventRow,
  orgId: string,
): Promise<void> {
  const { trx } = call;
  const rule = rules.get(event.name);
  if (rule === undefined || !isNoticeEvent(event.name)) return;
  if (!((await isTold[event.name]?.(trx, event)) ?? true)) return;
  const about = await aboutOf(trx, orgId, event);
  const thing = about === null ? null : await readThing(trx, about);
  if (about === null || thing === null || !thing.waits) return;

  const people = await firstToTell(trx, orgId, rule, thing);
  const now = call.clock.now();
  const belongs = people.find(({ membership_id }) => membership_id === thing.owner);
  const { created_at: _, ...record } = about;
  const notice = await trx
    .insertInto('notifications')
    .values({
      ...record,
      id: noticeId(event, orgId),
      urgency: rule.urgency,
      belongs_to: belongs?.membership_id ?? null,
      ends_at: thing.ends_at,
      batch_id: event.run_id,
      next_nudge_at: nextNudge(rule, now, thing.ends_at, now),
      params: json({
        ...(isRecord(event.params) ? event.params : {}),
        ...thing.values,
        event_number: event.org_id === null ? 0 : event.number,
      } as JsonObject),
      created_at: now,
    })
    .onConflict((conflict) => conflict.doNothing())
    .returning(['id', 'org_id', 'urgency', 'ends_at'])
    .executeTakeFirst();
  if (notice === undefined) return;
  await parts.machines.created(call, {
    table: 'notifications',
    id: notice.id,
    state: 'sent',
    product_id: about.product_id,
  });
  await tell(call, { notice, rule, step: 'first', due_at: now }, people);
}

/** A hand-off that was given to a member belongs to them from then on, and they are told at once. */
async function handOver(
  call: PortCall<Trx>,
  rules: ReadonlyMap<string, Rule>,
  event: EventRow,
): Promise<void> {
  const { trx } = call;
  const rule = rules.get('handoff.opened');
  const handoff = await find(trx, 'handoffs', event.record_id);
  const notice = await trx
    .selectFrom('notifications')
    .selectAll()
    .where('event', '=', 'handoff.opened')
    .where('record_id', '=', event.record_id)
    .where('state', 'in', openStates)
    .executeTakeFirst();
  const to = (await listPeople(trx)).find(({ membership_id }) => membership_id === handoff?.assigned_to);
  if (rule === undefined || notice === undefined || to === undefined) return;
  if (notice.belongs_to === to.membership_id) return;
  await trx
    .updateTable('notifications')
    .set({ belongs_to: to.membership_id })
    .where('id', '=', notice.id)
    .execute();
  await tell(call, { notice, rule, step: 'first', due_at: call.clock.now() }, [to]);
}

const epoch = new Date(0);
/** In-memory rules for Ch 28 section 8.1 `unnamedNotices`, which are intentionally absent from `notification_rules`. */
const unnamedRules: ReadonlyMap<string, Rule> = new Map(
  unnamedNotices.map((entry) => {
    const isStop = entry.urgency === 'stop';
    return [
      entry.event,
      {
        id: `unnamed:${entry.event}`,
        event: entry.event,
        urgency: entry.urgency,
        channels: isStop ? ['in_app', 'push', 'email'] : ['in_app', 'push', 'email', 'digest'],
        nudge_after_minutes: isStop ? [60, 240] : [],
        nudge_every_minutes: isStop ? 1440 : null,
        nudge_before_end_minutes: isStop ? null : 1440,
        reaches: isStop ? 'approvers' : 'record_owner',
        backup_after_minutes: isStop ? 240 : null,
        owners_after_minutes: isStop ? 1440 : null,
        created_at: epoch,
        updated_at: epoch,
      },
    ];
  }),
);

export const unnamedRule = (event: string): Rule | undefined => unnamedRules.get(event);

export function createNoticeConsumer(parts: NotifierParts): EventConsumer {
  const rulesOf = async (trx: Trx): Promise<ReadonlyMap<string, Rule>> => {
    const rules = new Map<string, Rule>(unnamedRules);
    for (const rule of await trx.selectFrom('notification_rules').selectAll().execute()) {
      rules.set(rule.event, rule);
    }
    return rules;
  };

  async function takeIn(call: PortCall<Trx>, orgId: string, events: readonly EventRow[]): Promise<void> {
    const rules = await rulesOf(call.trx);
    for (const event of events) {
      if (event.name.startsWith('notice.')) continue;
      await settleBy(call, parts.machines, rules, event);
      if (event.name === 'handoff.assigned') await handOver(call, rules, event);
      await make(call, parts, rules, event, orgId);
    }
  }

  return {
    name: 'notifier',
    async take(trx, orgId, events) {
      if (orgId !== null) return takeIn(callOf(parts, trx, 'notify.send', orgId), orgId, events);
      // Only a pause of the whole platform is told to its organizations, each in a transaction of its own.
      const pauses = events.filter(({ name }) => name === 'pause.started' || name === 'pause.ended');
      if (pauses.length === 0) return;
      for (const id of await organizationIds(parts.system)) {
        await inOrg(parts, 'notify.send', id, (call) => takeIn(call, id, pauses));
      }
    },
  };
}
