/** How tasks get out, or got out: by themselves, after a yes, or by a person's hand. Chapter 18a section 8.7. */
import type { Wire } from '@superseo/api-contract/ops';
import type { leavesSchema } from '@superseo/api-contract/ops/main/task';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { localTime } from '../release/zone.ts';
import { covers } from '../runway/covers.ts';
import { readRows } from '../runway/index.ts';
import { openStates, type TaskView } from './tasks.ts';

export type Leaves = Wire<z.output<typeof leavesSchema>>;

const isOpen = ({ state }: TaskView): boolean => (openStates as readonly string[]).includes(state);

/** The newest request or release of each task. One under a standing approval is an approval too (19 section 7). */
async function releasesOf(ctx: ReadContext, tasks: readonly TaskView[]) {
  const rows = await ctx.trx
    .selectFrom('approvals')
    .select(['task_id', 'state', 'standing_approval_id'])
    .distinctOn('task_id')
    .where('org_id', '=', ctx.orgId)
    .where(
      'task_id',
      'in',
      tasks.map(({ id }) => id),
    )
    .where('state', 'in', ['pending', 'approved', 'used'])
    .orderBy('task_id')
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .execute();
  return new Map(rows.map((row) => [row.task_id, row]));
}

/** Reads it for these tasks at once. The release step asks the same again with the text in hand. */
export async function howTasksLeave(
  ctx: ReadContext,
  tasks: readonly TaskView[],
): Promise<(task: TaskView) => Leaves> {
  const sent = tasks.filter(({ route }) => route !== null && route !== 'by_hand');
  const released = sent.length === 0 ? null : await releasesOf(ctx, sent);
  // What standing approvals cover is only asked for work that is still to leave.
  const rows = sent.some(isOpen)
    ? await readRows(ctx.trx, { orgId: ctx.orgId, now: ctx.now, hard: ctx.hard })
    : null;
  const planned = new Map(rows?.tasks.map((task) => [task.id, task]));
  const active = rows?.standing.filter(({ state }) => state === 'active') ?? [];

  return (task) => {
    if (!isOpen(task) && task.state !== 'done') return null;
    if (task.route === null) return { how: 'nothing', standing_approval_id: null };
    if (task.route === 'by_hand') return { how: 'by_hand', standing_approval_id: null };
    const release = released?.get(task.id);
    // A yes that was used belongs to what left. A task that was opened again needs its own.
    const isGiven =
      release?.state === 'approved' ||
      (release?.state === 'used' && (task.state === 'done' || task.state === 'sending'));
    if (release !== undefined && isGiven) {
      const { standing_approval_id } = release;
      return { how: standing_approval_id === null ? 'approved' : 'by_itself', standing_approval_id };
    }
    // The person who closed it did it.
    if (task.state === 'done') return { how: 'by_hand', standing_approval_id: null };
    const plan = planned.get(task.id);
    // One that ends before the day of the task lets it out no more.
    const under =
      rows === null || plan === undefined || release?.state === 'pending'
        ? undefined
        : active.find(
            (standing) =>
              localTime(standing.ends_at, rows.time_zone).date > task.due_date &&
              (standing.starts_at === null ||
                localTime(standing.starts_at, rows.time_zone).date <= task.due_date) &&
              covers(standing, plan, rows),
          );
    return under === undefined
      ? { how: 'needs_yes', standing_approval_id: null }
      : { how: 'by_itself', standing_approval_id: under.id };
  };
}
