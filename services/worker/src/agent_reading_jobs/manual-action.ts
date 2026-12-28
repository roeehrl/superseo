/**
 * "All search tasks for the product pause" while Search Console shows a manual action or a security issue. Chapter 09
 * section 9. The last reading of the screen is kept in `metric_sources.settings.manual_actions` and is the cause: the
 * job that reads the screen holds what is there and lets it go, and the consumer holds each task that comes up
 * meanwhile, also one that another cause has just let go.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { letGo } from '@superseo/api/domain/tasks_drafts/let-go';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';

/** Why the tasks of search stand still, as the calendar shows it. */
export const actionReason = 'Search Console shows a manual action or a security issue.';
/** The events after which a task may go on. */
export const taskGoesOn: ReadonlySet<string> = new Set([
  'task.created',
  'task.released',
  'task.retried',
  'task.reopened',
  'task.returned',
]);
/** What the machine of a task lets a job hold. */
const goingOn = ['scheduled', 'preparing'] as const;

const shownSchema = z.object({
  manual_actions: z.object({ manual_actions: z.array(z.string()), security_issues: z.array(z.string()) }),
});
/** The titles in the settings of a source, and none where the screen was never read. */
export function shownActions(settings: unknown): string[] {
  const read = shownSchema.safeParse(settings);
  if (!read.success) return [];
  const { manual_actions, security_issues } = read.data.manual_actions;
  return [
    ...manual_actions.map((title) => `action ${title}`),
    ...security_issues.map((one) => `issue ${one}`),
  ];
}

const hold = (call: PortCall<Trx>, id: string) =>
  follow(actOf(call), 'tasks', id, {
    from: [...goingOn],
    to: 'held',
    set: { held_reason: actionReason },
    event: 'task.held',
    params: { reason: actionReason },
  });

const searchTasks = (call: PortCall<Trx>, product_id: string) =>
  call.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('product_id', '=', product_id)
    .where('engine', '=', 'search')
    .orderBy('id');

/** What a reading of the screen does to the tasks that are there. */
export async function holdSearch(call: PortCall<Trx>, product_id: string, isShown: boolean): Promise<void> {
  const tasks = searchTasks(call, product_id);
  if (isShown) {
    for (const { id } of await tasks.where('state', 'in', [...goingOn]).execute()) await hold(call, id);
    return;
  }
  const held = await tasks.where('state', '=', 'held').where('held_reason', '=', actionReason).execute();
  for (const { id } of held) await letGo(actOf(call), id, [actionReason]);
}

/** One task that came up, or that something else let go, while the action stands. */
export async function holdDuringAction(call: PortCall<Trx>, taskId: string): Promise<void> {
  const task = await call.trx
    .selectFrom('tasks')
    .select('product_id')
    .where('org_id', '=', call.orgId)
    .where('id', '=', taskId)
    .where('engine', '=', 'search')
    .where('state', 'in', [...goingOn])
    .executeTakeFirst();
  if (task === undefined) return;
  // Locked, so that a reading that is being stored now is waited for and its answer is the one that counts.
  const { rows } = await sql<{ settings: unknown }>`
    select settings from metric_sources
    where org_id = ${call.orgId} and product_id = ${task.product_id} and source = 'console_screen' and is_on
    order by id for share`.execute(call.trx);
  if (rows.some(({ settings }) => shownActions(settings).length > 0)) await hold(call, taskId);
}
