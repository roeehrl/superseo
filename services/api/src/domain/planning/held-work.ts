/**
 * What waits and what ends with a plan item or a campaign: their tasks, the requests under them and the sequences.
 * Chapter 21 sections 3, 4, 5 and 12, chapter 19 section 18.
 *
 *   holdTasks, releaseTasks             a dispute and a pause hold what is planned, and let go what waits for them alone
 *   withdrawRequests                    nothing of these tasks leaves
 *   endTasks                            what is still open is cancelled, with its requests
 *   pauseSequences, resumeSequences, stopSequences      those of a campaign
 *
 * All of it is the platform's own step after the act on the item or the campaign, as `follow` says.
 */
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { openStates as openEnrollments, type SequenceRow, stopPeople } from '../outreach/index.ts';
import { dropText } from '../outreach/text-draft.ts';
import { pausedReason as productPaused } from '../products/stop.ts';
import { actOf, follow } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';

/** Shown on the calendar as "held: the plan item is disputed". */
export const itemDisputed = 'the plan item is disputed';
export const campaignPaused = 'the campaign is paused';
export type Hold = typeof itemDisputed | typeof campaignPaused;

export type TasksOf = { readonly plan_item_id: string } | { readonly campaign_id: string };

/** What a hold takes over. A task has one reason, and the narrower one is the last that lets it go. */
const takesOver: Readonly<Record<Hold, readonly string[]>> = {
  [itemDisputed]: [campaignPaused, productPaused],
  [campaignPaused]: [productPaused],
};

/**
 * What each hold takes. Every open task of a disputed item is held, one in the queue of a person included, as after a
 * veto. A pause leaves what a person was already asked, as the pause of a product does: what was approved stays valid.
 */
const holds: Readonly<Record<Hold, readonly ('scheduled' | 'preparing' | 'needs_person')[]>> = {
  [itemDisputed]: ['scheduled', 'preparing', 'needs_person'],
  [campaignPaused]: ['scheduled', 'preparing'],
};

const openTasks = ['scheduled', 'preparing', 'needs_person', 'held'] as const;

const tasksOf = (ctx: WriteContext, of: TasksOf) =>
  ctx.trx
    .selectFrom('tasks')
    .where('tasks.org_id', '=', ctx.orgId)
    .where((eb) =>
      'plan_item_id' in of
        ? eb('tasks.plan_item_id', '=', of.plan_item_id)
        : eb('tasks.campaign_id', '=', of.campaign_id),
    );

/** Holds the tasks, and answers how many. One that is held for something else keeps that reason. */
export async function holdTasks(ctx: WriteContext, of: TasksOf, reason: Hold): Promise<number> {
  const taken = await ctx.trx
    .updateTable('tasks')
    .set({ held_reason: reason })
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', tasksOf(ctx, of).select('tasks.id'))
    .where('state', '=', 'held')
    .where('held_reason', 'in', [...takesOver[reason]])
    .returning('id')
    .execute();
  const planned = await tasksOf(ctx, of)
    .select('tasks.id')
    .where('tasks.state', 'in', [...holds[reason]])
    .orderBy('tasks.id')
    .execute();
  for (const { id } of planned) {
    await follow(actOf(ctx.port), 'tasks', id, {
      from: holds[reason],
      to: 'held',
      set: { held_reason: reason },
      event: 'task.held',
      params: { reason },
    });
  }
  return taken.length + planned.length;
}

/** Lets go what waits for this reason. Where a wider pause is on, the task goes on waiting for that one. */
export async function releaseTasks(ctx: WriteContext, of: TasksOf, reason: Hold): Promise<number> {
  const waiting = await tasksOf(ctx, of)
    .innerJoin('products as p', (join) =>
      join.onRef('p.org_id', '=', 'tasks.org_id').onRef('p.id', '=', 'tasks.product_id'),
    )
    .leftJoin('campaigns as c', (join) =>
      join.onRef('c.org_id', '=', 'tasks.org_id').onRef('c.id', '=', 'tasks.campaign_id'),
    )
    .select(['tasks.id', 'p.paused', 'c.state as campaign_state'])
    .where('tasks.state', '=', 'held')
    .where('tasks.held_reason', '=', reason)
    .orderBy('tasks.id')
    .execute();
  let released = 0;
  for (const { id, paused, campaign_state } of waiting) {
    const wider =
      reason === itemDisputed && campaign_state === 'paused' ? campaignPaused : paused ? productPaused : null;
    if (wider !== null) {
      await ctx.trx
        .updateTable('tasks')
        .set({ held_reason: wider })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', id)
        .execute();
      continue;
    }
    await follow(actOf(ctx.port), 'tasks', id, { from: ['held'], to: 'scheduled', event: 'task.released' });
    released += 1;
  }
  return released;
}

/** Withdraws each request of the tasks of which nothing left yet, approved ones included. */
export async function withdrawRequests(ctx: WriteContext, of: TasksOf, reason: string): Promise<number> {
  const tasks = await tasksOf(ctx, of).select('tasks.id').orderBy('tasks.id').execute();
  let withdrawn = 0;
  for (const { id } of tasks) {
    withdrawn += (await cancelAbout(actOf(ctx.port), { task_id: id }, { reason })).length;
  }
  return withdrawn;
}

const launchNotMade = 'the launch post was not made';

/** The later posts that speak of a launch do not go out behind one that was not made. Chapter 21 section 4. */
async function holdFollowers(ctx: WriteContext, launchId: string): Promise<void> {
  const followers = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('after_task_id', '=', launchId)
    .where('state', 'in', ['scheduled', 'preparing'])
    .orderBy('id')
    .execute();
  for (const { id } of followers) {
    await follow(actOf(ctx.port), 'tasks', id, {
      from: ['scheduled', 'preparing'],
      to: 'held',
      set: { held_reason: launchNotMade },
      event: 'task.held',
      params: { reason: launchNotMade },
    });
  }
}

/** Cancels what is open. What is leaving at this moment cannot be called back, and closes by itself. */
export async function endTasks(
  ctx: WriteContext,
  of: TasksOf,
  reason: string,
): Promise<{ tasks: number; requests: number }> {
  const requests = await withdrawRequests(ctx, of, reason);
  const open = await tasksOf(ctx, of)
    .select(['tasks.id', 'tasks.kind'])
    .where('tasks.state', 'in', [...openTasks])
    .orderBy('tasks.id')
    .execute();
  for (const { id } of open) {
    await follow(actOf(ctx.port), 'tasks', id, {
      from: openTasks,
      to: 'cancelled',
      set: {
        cancel_reason: reason,
        completed_by: ctx.who.membership_id,
        completed_via_login_id: ctx.who.login_id,
      },
      event: 'task.cancelled',
      params: { reason },
    });
  }
  for (const { id, kind } of open) if (kind === 'communities.launch_post') await holdFollowers(ctx, id);
  return { tasks: open.length, requests };
}

/** What a cancel would end: the tasks that are open, and those whose request has not begun to leave. */
export async function openWork(
  ctx: Pick<WriteContext, 'trx' | 'orgId'>,
  campaignId: string,
): Promise<{ tasks: number; requests: number; sequences: number }> {
  const { rows } = await sql<{ tasks: number; requests: number; sequences: number }>`
    with withdrawn as (select task_id from approvals where org_id = ${ctx.orgId} and state in ('pending', 'approved')
        and sends_done = 0 and sending_since is null
        and (campaign_id = ${campaignId} or task_id in
          (select id from tasks where org_id = ${ctx.orgId} and campaign_id = ${campaignId})))
    select (select count(*)::int from tasks t where t.org_id = ${ctx.orgId} and t.campaign_id = ${campaignId}
        and (t.state = any(${[...openTasks]}::text[])
          or (t.state = 'sending' and t.id in (select task_id from withdrawn)))) as tasks,
      (select count(*)::int from withdrawn) as requests,
      (select count(*)::int from sequences s where s.org_id = ${ctx.orgId} and s.campaign_id = ${campaignId}
        and s.state in ('running', 'paused', 'paused_itself')) as sequences`.execute(ctx.trx);
  return rows[0] ?? { tasks: 0, requests: 0, sequences: 0 };
}

const sequencesOf = (ctx: WriteContext, campaignId: string, states: readonly SequenceRow['state'][]) =>
  ctx.trx
    .selectFrom('sequences')
    .select(['id', 'name', 'text_draft_id', 'state_reason'])
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', '=', campaignId)
    .where('state', 'in', [...states])
    .orderBy('created_at')
    .orderBy('id')
    .forUpdate();

/** Its reason says that the campaign paused it, so that the campaign alone wakes it, and no other. */
export async function pauseSequences(ctx: WriteContext, campaignId: string): Promise<number> {
  const running = await sequencesOf(ctx, campaignId, ['running']).execute();
  for (const { id } of running) {
    await follow(actOf(ctx.port), 'sequences', id, {
      from: ['running'],
      to: 'paused',
      set: { state_reason: campaignPaused },
      event: 'sequence.paused',
      params: { reason: campaignPaused },
    });
  }
  return running.length;
}

/**
 * Resumes those that the pause of the campaign paused, each inside its own release. One that cannot go on, because its
 * dates no longer fit or its mailbox is not sending, stays paused and says why.
 */
export async function resumeSequences(ctx: WriteContext, campaignId: string) {
  const paused = (await sequencesOf(ctx, campaignId, ['paused']).execute()).filter(
    ({ state_reason }) => state_reason === campaignPaused,
  );
  const still_paused: { id: string; name: string; why: string }[] = [];
  for (const { id, name } of paused) {
    const answer = await ctx.call('outreach.sequence_resume', { sequence_id: id }, { confirm: true });
    if (answer.status === 'ok') continue;
    const why =
      answer.status === 'refused' ? (answer.refusal.next?.text ?? 'It cannot go on.') : 'It waits for a yes.';
    await ctx.trx
      .updateTable('sequences')
      .set({ state_reason: why })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .execute();
    still_paused.push({ id, name, why });
  }
  return { resumed: paused.length - still_paused.length, still_paused };
}

/** Ends every sequence that was released, for good, as `outreach.sequence_stop` does for one. */
export async function stopSequences(ctx: WriteContext, campaignId: string, reason: string): Promise<number> {
  const desk = actOf(ctx.port);
  const live = ['running', 'paused', 'paused_itself'] as const;
  const rows = await sequencesOf(ctx, campaignId, live).execute();
  for (const { id, text_draft_id } of rows) {
    const people = await ctx.trx
      .selectFrom('sequence_enrollments')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('sequence_id', '=', id)
      .where('state', 'in', openEnrollments)
      .orderBy('id')
      .execute();
    await follow(desk, 'sequences', id, {
      from: live,
      to: 'stopped',
      set: { state_reason: reason },
      event: 'sequence.stopped',
      params: { reason },
    });
    await stopPeople(
      desk,
      people.map((one) => one.id),
      'sequence_stopped',
      'The sequence was stopped',
    );
    await cancelAbout(desk, { record: { kind: 'sequence', id } }, { reason, keepsRecords: true });
    await dropText(ctx, text_draft_id);
  }
  return rows.length;
}
