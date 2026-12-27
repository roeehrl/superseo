/**
 * What waits and what ends with a plan item or a campaign: their tasks, the requests under them and the sequences.
 * Chapter 21 sections 3, 4, 5 and 12, chapter 19 section 18.
 *
 *   holdTasks, releaseTasks             a dispute and a pause hold what is planned, and let go what waits for them alone
 *   withdrawRequests                    nothing of these tasks leaves
 *   endTasks                            what is still open is cancelled, with its requests
 *   openWork                            what the discard of a campaign would end
 *   pauseSequences, resumeSequences, stopSequences      those of a campaign
 *
 * All of it is the platform's own step after the act on the item or the campaign, as `follow` says.
 */
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { openStates as openEnrollments, type SequenceRow, stopPeople } from '../outreach/index.ts';
import { dropText } from '../outreach/text-draft.ts';
import { actOf, follow } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { campaignPaused, itemDisputed, productPaused } from '../tasks_drafts/hold-reasons.ts';
import { holdFollowers, letGo } from '../tasks_drafts/let-go.ts';

export { campaignPaused, itemDisputed };
export type Hold = typeof itemDisputed | typeof campaignPaused;

/** The task that asks a person about a revision that could not be applied has a kind of its own beside those it made. */
export const unblocksRevision = 'measure.reading';

export type TasksOf =
  | { readonly plan_item_id: string }
  | { readonly campaign_id: string }
  | { readonly unblocks_revision_id: string };

/** What a hold takes over. A task has one reason, and the narrower one is the last that lets it go. */
const takesOver: Readonly<Record<Hold, readonly string[]>> = {
  [itemDisputed]: [campaignPaused, productPaused],
  [campaignPaused]: [productPaused],
};

/**
 * What each hold takes. Every open task of a disputed item is held, one in the queue of a person included, as after a
 * veto. A pause leaves what a person was already asked, as the pause of a product does: an approval that was given stays
 * valid until its own time runs out, and nothing leaves under it while the campaign is paused.
 */
const holds: Readonly<Record<Hold, readonly ('scheduled' | 'preparing' | 'needs_person')[]>> = {
  [itemDisputed]: ['scheduled', 'preparing', 'needs_person'],
  [campaignPaused]: ['scheduled', 'preparing'],
};

export const openItems = ['proposed', 'disputed', 'accepted', 'running'] as const;
const openTasks = ['scheduled', 'preparing', 'needs_person', 'held'] as const;

const tasksOf = (ctx: WriteContext, of: TasksOf) =>
  ctx.trx
    .selectFrom('tasks')
    .where('tasks.org_id', '=', ctx.orgId)
    .where((eb) => {
      if ('plan_item_id' in of) return eb('tasks.plan_item_id', '=', of.plan_item_id);
      if ('campaign_id' in of) return eb('tasks.campaign_id', '=', of.campaign_id);
      return eb.and([
        eb('tasks.record_kind', '=', 'revision'),
        eb('tasks.record_id', '=', of.unblocks_revision_id),
        eb('tasks.kind', '=', unblocksRevision),
      ]);
    });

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

/** Lets go what waits for this reason. Where something else still holds a task, it goes on waiting for that. */
export async function releaseTasks(ctx: WriteContext, of: TasksOf, reason: Hold): Promise<number> {
  const waiting = await tasksOf(ctx, of)
    .select('tasks.id')
    .where('tasks.state', '=', 'held')
    .where('tasks.held_reason', '=', reason)
    .orderBy('tasks.id')
    .execute();
  let released = 0;
  for (const { id } of waiting) if (await letGo(actOf(ctx.port), id, [reason])) released += 1;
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

/** Cancels what is open. What is leaving at this moment cannot be called back, and closes by itself. */
export async function endTasks(
  ctx: WriteContext,
  of: TasksOf,
  reason: string,
): Promise<{ tasks: number; requests: number }> {
  const requests = await withdrawRequests(ctx, of, reason);
  const open = await tasksOf(ctx, of)
    .select('tasks.id')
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
  await holdFollowers(
    actOf(ctx.port),
    open.map(({ id }) => id),
  );
  return { tasks: open.length, requests };
}

interface Open {
  readonly tasks: number;
  readonly requests: number;
  readonly sequences: number;
  readonly items: number;
  readonly revisions: number;
}

/** What a cancel would end: the tasks that are open, and those whose request has not begun to leave. */
export async function openWork(
  ctx: Pick<WriteContext, 'trx' | 'orgId'>,
  campaignId: string,
  exceptRevision: string | null,
): Promise<Open> {
  const { rows } = await sql<Open>`
    with withdrawn as (select task_id from approvals where org_id = ${ctx.orgId} and state in ('pending', 'approved')
        and sends_done = 0 and sending_since is null
        and (campaign_id = ${campaignId} or task_id in
          (select id from tasks where org_id = ${ctx.orgId} and campaign_id = ${campaignId})))
    select (select count(*)::int from tasks t where t.org_id = ${ctx.orgId} and t.campaign_id = ${campaignId}
        and (t.state = any(${[...openTasks]}::text[])
          or (t.state = 'sending' and t.id in (select task_id from withdrawn)))) as tasks,
      (select count(*)::int from withdrawn) as requests,
      (select count(*)::int from sequences s where s.org_id = ${ctx.orgId} and s.campaign_id = ${campaignId}
        and s.state = any(${[...releasedSequences]}::text[])) as sequences,
      (select count(*)::int from plan_items i where i.org_id = ${ctx.orgId} and i.campaign_id = ${campaignId}
        and i.state = any(${[...openItems]}::text[])) as items,
      (select count(*)::int from revisions r where r.org_id = ${ctx.orgId} and r.campaign_id = ${campaignId}
        and r.state in ('proposed', 'in_discussion')
        and r.id is distinct from ${exceptRevision}::uuid) as revisions`.execute(ctx.trx);
  return rows[0] ?? { tasks: 0, requests: 0, sequences: 0, items: 0, revisions: 0 };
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

/** Those that send nothing now, and could go on. */
export const waitingSequences = ['paused', 'paused_itself'] as const;
export const releasedSequences = ['running', ...waitingSequences] as const;

/** Ends the sequences in these states for good, as `outreach.sequence_stop` does for one. */
export async function stopSequences(
  ctx: WriteContext,
  campaignId: string,
  live: readonly (typeof releasedSequences)[number][],
  reason: string,
): Promise<number> {
  const desk = actOf(ctx.port);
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
