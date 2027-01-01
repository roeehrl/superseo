/** A task as the operations of every group answer it. Chapter 27 section 4, chapter 21 section 4. */

import type { TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { TaskState } from '@superseo/api-contract/manifest/machines/task';
import type { EngineKey, QueueGroup, TaskKind, TaskRoute } from '@superseo/api-contract/manifest/task-kinds';
import type { Wire } from '@superseo/api-contract/ops';
import { type Actor, refuse } from '@superseo/api-contract/ops';
import type { TaskGate, taskChangedSchema, taskSchema } from '@superseo/api-contract/ops/main/task';
import { measurementSchema, repositorySettingsSchema } from '@superseo/api-contract/ops/main/task';
import type { Tasks, Trx } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import { type GateDesk, storedGates, unmetOf } from './gates.ts';

export type TaskRow = Selectable<Tasks>;

/** A task with the names that its answer has and its row does not. */
export type TaskView = TaskRow & {
  readonly venue_name: string | null;
  readonly venue_network: string | null;
  readonly venue_community: string | null;
  readonly opportunity_url: string | null;
  readonly draft_id: string | null;
  readonly draft_kind: 'text' | 'brief' | null;
  readonly draft_state: string | null;
};

export type ShownTask = Wire<z.output<typeof taskSchema>>;
export type ChangedTask = Wire<z.output<typeof taskChangedSchema>>;

export const openStates = ['scheduled', 'preparing', 'needs_person', 'held', 'sending'] as const;
/** States in which its date, its owner and its note may change. Chapter 21 section 4. */
export const movableStates: readonly string[] = ['scheduled', 'preparing', 'needs_person', 'held'];

export const selectTasks = (trx: Trx, orgId: string) =>
  trx
    .selectFrom('tasks')
    .leftJoin('venues', 'venues.id', 'tasks.venue_id')
    .leftJoin('opportunities', (join) =>
      join
        .onRef('opportunities.id', '=', 'tasks.opportunity_id')
        .onRef('opportunities.org_id', '=', 'tasks.org_id'),
    )
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('drafts')
          .select(['drafts.id', 'drafts.kind', 'drafts.state'])
          .whereRef('drafts.org_id', '=', 'tasks.org_id')
          .whereRef('drafts.task_id', '=', 'tasks.id')
          .where('drafts.state', '!=', 'discarded')
          .orderBy('drafts.created_at', 'desc')
          .orderBy('drafts.id', 'desc')
          .limit(1)
          .as('draft'),
      (join) => join.onTrue(),
    )
    .selectAll('tasks')
    .select([
      'venues.name as venue_name',
      'venues.network as venue_network',
      'venues.community as venue_community',
      'opportunities.url as opportunity_url',
      'draft.id as draft_id',
      sql<'text' | 'brief' | null>`draft.kind`.as('draft_kind'),
      'draft.state as draft_state',
    ])
    .where('tasks.org_id', '=', orgId);

/** The task by its id, held for the change when `lock` is set. Another organization's is not found. */
export async function findTask(ctx: ReadContext, id: string, lock = false): Promise<TaskView> {
  const query = selectTasks(ctx.trx, ctx.orgId).where('tasks.id', '=', id);
  const task = await (lock ? query.forUpdate('tasks') : query).executeTakeFirst();
  if (task === undefined) throw refuse.notFound('task');
  ctx.inScope(task.product_id);
  return task;
}

/** A time of day of the database, 08:00:00, as the contract has it. */
const clockOf = (time: string | null): string | null => time?.slice(0, 5) ?? null;

export const placeOf = (row: {
  readonly venue_id: string | null;
  readonly venue_name: string | null;
  readonly venue_network: string | null;
  readonly venue_community: string | null;
}) =>
  row.venue_id === null || row.venue_name === null || row.venue_network === null
    ? null
    : {
        id: row.venue_id,
        name: row.venue_name,
        network: row.venue_network,
        community: row.venue_community,
      };

export const ownersOf = (rows: readonly TaskRow[]): ActorRef[] => rows.map((row) => ({ by: row.owner_id }));

/** `named` comes from `actorsOf(ctx, ownersOf(rows))`. */
export function showTask(row: TaskView, named: (ref: ActorRef) => Actor | null): ShownTask {
  const measurement = measurementSchema.safeParse(row.folder_measurement);
  const settings = repositorySettingsSchema.safeParse(row.repository_update);
  return {
    ...(measurement.success ? { folder_measurement: measurement.data } : {}),
    ...(settings.success && row.kind === 'oss.repo_settings' ? { repository_settings: settings.data } : {}),
    id: row.id,
    product_id: row.product_id,
    campaign_id: row.campaign_id,
    plan_item_id: row.plan_item_id,
    opportunity_id: row.opportunity_id,
    after_task_id: row.after_task_id,
    kind: row.kind as TaskKind,
    engine: row.engine as EngineKey,
    title: row.title,
    reason: row.reason,
    state: row.state as TaskState,
    group: row.queue_group as QueueGroup | null,
    route: row.route as TaskRoute | null,
    text_tier: row.text_tier as TextTier | null,
    language: row.language,
    venue_id: row.venue_id,
    venue: placeOf(row),
    account_id: row.account_id,
    url: row.opportunity_url,
    record:
      row.record_kind === null || row.record_id === null
        ? null
        : { kind: row.record_kind, id: row.record_id },
    draft_id: row.draft_id,
    minutes: row.minutes,
    due_date: row.due_date,
    due_time: clockOf(row.due_time),
    window_ends_at: row.window_ends_at,
    moved:
      row.moved_from === null || row.moved_at === null
        ? null
        : { from: row.moved_from, at: row.moved_at, reason: row.moved_reason },
    owner: named({ by: row.owner_id }),
    owner_id: row.owner_id,
    needs_person_at: row.needs_person_at,
    remind_at: row.remind_at,
    ...(row.preparation && row.prepared_at && movableStates.includes(row.state)
      ? { preparation: { text: row.preparation, at: row.prepared_at } }
      : {}),
    held_reason: row.held_reason,
    gates_unmet: unmetOf(storedGates(row.gates)).length,
    completed_at: row.completed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** What a call that changed the task answers, read again after the change. */
export async function changedTask(ctx: ReadContext, id: string): Promise<ChangedTask> {
  const row = await findTask(ctx, id);
  const named = await actorsOf(ctx, ownersOf([row]));
  return {
    ...showTask(row, named),
    note: row.note,
    gates: storedGates(row.gates),
    gates_checked_at: row.gates_checked_at,
  };
}

/** The day of the organization, and what the reading of a gate needs. */
export async function gateDeskOf(ctx: Pick<ReadContext, 'trx' | 'orgId' | 'now'>): Promise<GateDesk> {
  const zone = await zoneOf(ctx.trx, ctx.orgId);
  return { trx: ctx.trx, orgId: ctx.orgId, now: ctx.now, today: localTime(ctx.now, zone).date };
}

/** Refuses an owner who is not a member of the organization, or who may only read. */
export async function assertOwner(ctx: Pick<ReadContext, 'trx' | 'orgId'>, ownerId: string): Promise<void> {
  const person = await ctx.trx
    .selectFrom('memberships')
    .select(['role', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', ownerId)
    .executeTakeFirst();
  if (person === undefined || person.state !== 'active') throw refuse.notFound('member');
  if (person.role === 'viewer')
    throw refuse.invalid('owner_id', 'A Viewer only reads. Name a Member, an Admin or the Owner.');
}

/** Refuses a day before the task may start: the day passed, or a gate of the task opens later. */
export function assertDay(day: string, today: string, gates: readonly TaskGate[]): void {
  if (day < today) throw refuse.invalid('due_date', `Give a day that has not passed: ${today} or later.`);
  const later = gates
    .filter(({ key, opens_on }) => key === 'date' && opens_on !== null && opens_on > day)
    .toSorted((a, b) => String(b.opens_on).localeCompare(String(a.opens_on)))[0];
  if (later !== undefined)
    throw refuse.invalid('due_date', `Its gate opens on ${later.opens_on}: ${later.says}`);
}
