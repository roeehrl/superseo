/** A task that a timer raises, for a person to unblock something. One for a record and a kind while it is open. */
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { dayOf } from './side-fields.ts';

export interface TaskToRaise {
  readonly product_id: string;
  readonly kind: TaskKind;
  readonly title: string;
  readonly reason: string;
  readonly record: { readonly kind: string; readonly id: string };
  readonly campaign_id?: string | null;
  readonly minutes?: number;
  /** The supervisor prepares it. Without this it waits for a person at once, in the group `unblock`. */
  readonly prepared?: true;
}

/** The kind of a task that unblocks a draft: that of the task it was written for, or a look at its place or mail. */
export function unblocking(about: Readonly<Record<string, unknown>>): TaskKind {
  if (typeof about.task_kind === 'string') return about.task_kind as TaskKind;
  return (about.mailbox_id ?? null) === null ? 'communities.venue_review' : 'outreach.unsorted';
}

export async function raiseTask(call: PortCall<Trx>, task: TaskToRaise): Promise<string | null> {
  const { rows } = await sql<{ id: string }>`
    select id from tasks where org_id = ${call.orgId} and record_kind = ${task.record.kind} and record_id = ${task.record.id}
      and kind = ${task.kind} and state in ('scheduled', 'preparing', 'needs_person', 'held', 'sending')
    limit 1`.execute(call.trx);
  if (rows.length > 0) return null;
  const now = call.clock.now();
  const state = task.prepared ? 'scheduled' : 'needs_person';
  const { id } = await call.trx
    .insertInto('tasks')
    .values({
      org_id: call.orgId ?? '',
      product_id: task.product_id,
      campaign_id: task.campaign_id ?? null,
      kind: task.kind,
      engine: task.kind.slice(0, task.kind.indexOf('.')),
      title: task.title,
      reason: task.reason,
      record_kind: task.record.kind,
      record_id: task.record.id,
      minutes: task.minutes ?? 5,
      due_date: dayOf(now),
      state,
      ...(task.prepared ? {} : { queue_group: 'unblock', needs_person_at: now }),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await call.emit({
    name: 'task.created',
    record: { kind: 'task', id },
    product_id: task.product_id,
    state_after: state,
  });
  return id;
}
