/** Starts a Drafter for each example that a proposal lacks. Chapter 21 section 8.1, chapter 28 section 2.5. */
import { type StandingKind, standingKind } from '@superseo/api-contract/manifest/standing-kinds';
import type { WriteContext } from '../../context.ts';
import { deskOf, follow } from '../release/desk.ts';
import type { StandingRow } from '../release/index.ts';
import { covers } from '../runway/covers.ts';
import { readRows } from '../runway/rows.ts';

/** The planned work that a scope would let out, the earliest first. */
export async function plannedUnder(
  ctx: Pick<WriteContext, 'trx' | 'orgId' | 'now' | 'hard'>,
  row: StandingRow,
) {
  const rows = await readRows(ctx.trx, { orgId: ctx.orgId, now: ctx.now, hard: ctx.hard });
  const under = {
    ...row,
    product_id: row.product_id ?? '',
    budget_micros: Number(row.budget_cents) * 10_000,
    spent_micros: 0,
  };
  return { rows, tasks: rows.tasks.filter((task) => covers(under, task, rows)) };
}

/**
 * The drafts are those of the next tasks inside the scope, made ahead of their day: a text without a task would be
 * written for nothing. A task that is being prepared has its Drafter already, so proposing twice starts none twice.
 * A start that is refused, by a budget or a pause, keeps nobody from proposing. Answers how many were started.
 */
export async function startExamples(ctx: WriteContext, row: StandingRow, missing: number): Promise<number> {
  // An email is written by the agent that knows its reader, and is no draft for a place.
  if (missing === 0 || standingKind(row.kind as StandingKind).from === 'mailbox') return 0;
  const { tasks } = await plannedUnder(ctx, row);
  if (tasks.length === 0) return 0;
  const drafted = await ctx.trx
    .selectFrom('drafts')
    .select('task_id')
    .where('org_id', '=', ctx.orgId)
    .where(
      'task_id',
      'in',
      tasks.map(({ id }) => id),
    )
    .where('state', '!=', 'discarded')
    .execute();
  const bare = tasks.filter(({ id }) => drafted.every(({ task_id }) => task_id !== id));
  const underway = bare.filter(({ state }) => state === 'preparing').length;
  const next = bare.filter(({ state }) => state === 'scheduled').slice(0, Math.max(0, missing - underway));
  let started = 0;
  for (const task of next) {
    const answer = await ctx.call('run.start', {
      agent_type: 'drafter',
      product_id: task.product_id,
      ...(task.campaign_id === null ? {} : { campaign_id: task.campaign_id }),
      brief: { task_id: task.id },
    });
    if (answer.status !== 'ok') continue;
    started += 1;
    // The task follows its Drafter. The Supervisor's own start has moved it already, and then nothing is left to move.
    await follow(deskOf(ctx), 'tasks', task.id, {
      from: ['scheduled'],
      to: 'preparing',
      event: 'task.preparing',
    });
  }
  return started;
}
