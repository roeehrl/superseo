/** The ways a task ends or waits without a post or a send, and the way back. Chapter 21 section 4. */
import { taskKind } from '@superseo/api-contract/manifest/task-kinds';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/task';
import { type JsonObject, json } from '@superseo/db';
import type { WriteContext } from '../../context.ts';
import { actOf } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import { moveFollowers, readAgain, settleGates } from './change.ts';
import { assertBefore, assertCampaign, assertFree, assertItem } from './create.ts';
import { storedGates, unmetOf } from './gates.ts';
import { holdFollowers, releaseFollowers } from './let-go.ts';
import { startExperiment } from './start-experiment.ts';
import { gateDeskOf, movableStates, type TaskRow, type TaskView } from './tasks.ts';

type Operations = (typeof contracts)['operations'];
type CompleteInput = InputOf<Operations['task.complete']>;

const recorded = (ctx: WriteContext, task: TaskRow) =>
  ctx.record({ kind: 'task', id: task.id, name: task.title, product_id: task.product_id });

const words = (state: string): string => state.replaceAll('_', ' ');
const mayReopen = (state: string) =>
  ['skipped', 'not_posted'].includes(state) ? ('task.reopen' as const) : undefined;

/** Only what is in the queue is answered there. */
function assertWaits(task: TaskRow, what: string): void {
  if (task.state === 'needs_person') return;
  throw refuse.state(
    words(task.state),
    `Only a task that waits for a person ${what}.`,
    mayReopen(task.state) ?? (movableStates.includes(task.state) ? 'task.update' : undefined),
  );
}

/** Whoever ended it. The stamps of `completed_at` are for a task that is done. */
const closedBy = (ctx: WriteContext) => ({
  completed_by: ctx.who.membership_id,
  completed_via_login_id: ctx.who.login_id,
});

export async function skipTask(ctx: WriteContext, task: TaskRow, reason: string): Promise<void> {
  assertWaits(task, 'can be skipped');
  recorded(ctx, task);
  const withdrawn = await cancelAbout(
    actOf(ctx.port),
    { task_id: task.id },
    { reason: `Its task was skipped: ${reason}` },
  );
  const held =
    task.kind === 'communities.launch_post' && task.route === 'by_hand'
      ? 0
      : await holdFollowers(actOf(ctx.port), [task.id]);
  await ctx.transition({
    table: 'tasks',
    id: task.id,
    from: ['needs_person'],
    to: 'skipped',
    set: { skip_reason: reason, ...closedBy(ctx) },
  });
  const closedPr = await ctx.trx
    .selectFrom('placements')
    .select(['id', 'url'])
    .where('org_id', '=', ctx.orgId)
    .where('task_id', '=', task.id)
    .where('route', '=', 'pull_request')
    .where('pr_state', '=', 'closed')
    .where('state', '<>', 'live')
    .executeTakeFirst();
  if (closedPr !== undefined) {
    await ctx.trx
      .insertInto('org_lessons')
      .values({
        org_id: ctx.orgId,
        product_id: task.product_id,
        scope: 'product',
        statement: `Do not re-propose changes like "${task.title}": ${reason}`,
        evidence: JSON.stringify([{ kind: 'placement', id: closedPr.id, url: closedPr.url }]),
        prediction: 'Skipping this closed-unmerged PR avoids repeating a rejected change.',
        state: 'applied',
        applied_at: ctx.now,
        applied_by: ctx.who.membership_id,
        applied_via_login_id: ctx.who.login_id,
        proposed_by: ctx.who.membership_id,
        proposed_via_login_id: ctx.who.login_id,
      })
      .execute();
  }
  ctx.audit({ reason, details: { requests_withdrawn: withdrawn.length, tasks_held: held } });
}

export async function cancelTask(ctx: WriteContext, task: TaskRow, reason: string): Promise<void> {
  if (task.state === 'sending')
    throw refuse.state('sending', 'It is on its way out. Stop its approval first.', 'approval.cancel');
  if (!movableStates.includes(task.state)) throw refuse.state(words(task.state), 'It is closed already.');
  recorded(ctx, task);
  const withdrawn = await cancelAbout(
    actOf(ctx.port),
    { task_id: task.id },
    { reason: `Its task was cancelled: ${reason}` },
  );
  const held =
    task.kind === 'communities.launch_post' && task.route === 'by_hand'
      ? 0
      : await holdFollowers(actOf(ctx.port), [task.id]);
  await ctx.transition({
    table: 'tasks',
    id: task.id,
    from: movableStates,
    to: 'cancelled',
    set: { cancel_reason: reason, ...closedBy(ctx) },
  });
  ctx.audit({ reason, details: { requests_withdrawn: withdrawn.length, tasks_held: held } });
}

/** The state stays, and the queue leaves it out until then. The sweep brings it back with `task.due`. */
export async function snoozeTask(ctx: WriteContext, task: TaskRow, until: string | null): Promise<void> {
  assertWaits(task, 'can be left until later');
  const at = until === null ? null : new Date(until);
  if (at !== null && at <= ctx.now) throw refuse.invalid('until', 'Give a time that has not passed.');
  if (at !== null && task.window_ends_at !== null && at >= task.window_ends_at)
    throw refuse.invalid(
      'until',
      `Its window ends at ${task.window_ends_at.toISOString()}. Come back before.`,
    );
  if (at?.getTime() === task.remind_at?.getTime()) {
    ctx.unchanged();
    return;
  }
  await ctx.trx
    .updateTable('tasks')
    .set({ remind_at: at })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', task.id)
    .execute();
  recorded(ctx, task);
  ctx.audit({ details: { until: at?.toISOString() ?? null } });
}

/** Posts and sends that no request for approval names, because a person makes them by hand. */
const postedByHand: ReadonlySet<string> = new Set([
  'search.journalist_request',
  'answers.agent_directory_submission',
  'stores.marketplace_entry',
  'oss.install_path',
  'oss.list_submission',
  'oss.registry_listing',
  'communities.take_part',
]);

/**
 * Whether its outward part is a post or a send. That one is closed by its placement. With a pull request the
 * outward part is the customer's merge. A task that only asks a person to clear something, about a record and
 * with no text of its own, has no outward part, whatever the work was for.
 */
export function isPosted(task: TaskView): boolean {
  if (task.route === 'pull_request') return false;
  if (task.queue_group === 'unblock' && task.record_kind !== null && task.draft_id === null) return false;
  if (postedByHand.has(task.kind)) return true;
  const { release, routes } = taskKind(task.kind as Parameters<typeof taskKind>[0]);
  return (release as readonly string[]).includes('person') && routes.length > 0;
}

/** Answers what is kept as the proof. A proof that the task does not ask for is refused. */
async function proofOf(ctx: WriteContext, task: TaskView, { proof }: CompleteInput) {
  if (task.kind === 'oss.first_issues') {
    if (proof === undefined || !('issues' in proof))
      throw refuse.invalid('proof', 'Give the list of issues, each with the labels you accept.');
    // The labels go into the customer's repository, and a person of the organization stands behind them.
    if (ctx.who.membership_id === null) throw refuse.role('member', 'A person accepts the labels.');
    return proof;
  }
  if (task.kind === 'stores.listing_experiment') {
    const started = await startExperiment(ctx, task, proof);
    if (started !== null) return started;
  }
  if (proof !== undefined && !('answer' in proof))
    throw refuse.invalid('proof', 'This task asks for no such proof. Say in `answer` what was done.');
  // Whoever reads the list answers for who stays on it. Chapter 14 sections 5 and 10.
  if (task.kind === 'outreach.list_review' && proof === undefined)
    throw refuse.invalid('proof', 'Say in `answer` that you read who qualified, and whom you removed.');
  return proof ?? null;
}

/** A request for a yes is answered or withdrawn. Closing its task would leave it open for work that is over. */
async function assertNothingAsked(ctx: WriteContext, task: TaskRow): Promise<void> {
  const open = await ctx.trx
    .selectFrom('approvals')
    .select(['id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('task_id', '=', task.id)
    .where('state', 'in', ['pending', 'approved'])
    .limit(1)
    .executeTakeFirst();
  if (open?.state === 'pending')
    throw refuse.state(
      'needs person',
      `Its request ${open.id} waits for a yes. Answer that.`,
      'approval.give',
    );
  if (open !== undefined)
    throw refuse.state('needs person', `Its request ${open.id} was approved and is leaving.`, 'approval.get');
}

export async function completeTask(ctx: WriteContext, task: TaskView, input: CompleteInput): Promise<void> {
  assertWaits(task, 'can be marked done');
  if (task.kind === 'answers.prompt_set_release')
    throw refuse.state('needs person', 'It is done once the prompt set is released.', 'sample.set_release');
  if (task.kind !== 'stores.listing_experiment' && isPosted(task))
    throw refuse.state(
      'needs person',
      'It is a post or a send, and is closed by recording where it went out.',
      'placement.record',
    );
  await assertNothingAsked(ctx, task);
  recorded(ctx, task);
  const proof = await proofOf(ctx, task, input);
  await ctx.transition({
    table: 'tasks',
    id: task.id,
    from: ['needs_person'],
    to: 'done',
    set: proof === null ? {} : { proof: json(proof as unknown as JsonObject) },
  });
  await releaseFollowers(actOf(ctx.port), [task.id]);
  ctx.audit({ details: { proof: proof === null ? null : Object.keys(proof)[0] } });
}

export async function reopenTask(ctx: WriteContext, task: TaskRow): Promise<void> {
  if (task.state === 'done' || task.state === 'cancelled')
    throw refuse.state(task.state, 'It does not open again. Make a new task.', 'task.create');
  if (task.state !== 'skipped' && task.state !== 'not_posted')
    throw refuse.state(words(task.state), 'It is open.', 'task.get');
  const passed = task.window_ends_at !== null && task.window_ends_at <= ctx.now;
  if (passed)
    throw refuse.state(words(task.state), 'The window of its conversation has passed.', 'task.create');
  const before = await assertWanted(ctx, task);

  const { today } = await gateDeskOf(ctx);
  const gates = storedGates(task.gates);
  const opens = gates.flatMap(({ key, opens_on }) => (key === 'date' && opens_on !== null ? [opens_on] : []));
  const follows = before === null ? [] : [before.due_date];
  const due_date = [task.due_date, today, ...opens, ...follows].toSorted().at(-1) ?? today;
  if (task.window_ends_at !== null) {
    const lastDay = localTime(task.window_ends_at, await zoneOf(ctx.trx, ctx.orgId)).date;
    if (due_date > lastDay)
      throw refuse.state(words(task.state), `Its window ends on ${lastDay}, before its gate opens.`);
  }
  recorded(ctx, task);
  await ctx.transition({
    table: 'tasks',
    id: task.id,
    from: ['skipped', 'not_posted'],
    to: 'scheduled',
    set: {
      due_date,
      ...(due_date === task.due_date
        ? {}
        : { moved_from: task.due_date, moved_at: ctx.now, moved_reason: 'It was opened again' }),
      queue_group: null,
      needs_person_at: null,
      completed_by: null,
      completed_via_login_id: null,
      handoff_tries: 0,
    },
  });
  const moved = await moveFollowers(ctx, task, due_date);
  ctx.audit({
    details: { was: task.state, due_date, ...(moved.length === 0 ? {} : { moved_with_it: moved }) },
  });
  if (gates.length > 0)
    await settleGates(ctx, { ...task, state: 'scheduled' }, unmetOf(await readAgain(ctx, task, gates)));
}

/** What it was made for is still wanted: the same that a new task is asked. Answers the task that it follows. */
async function assertWanted(ctx: WriteContext, task: TaskRow) {
  const product = await ctx.trx
    .selectFrom('products')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', task.product_id)
    .executeTakeFirstOrThrow();
  if (product.state === 'archived') throw refuse.state('archived', 'Its product takes no new work.');
  if (task.plan_item_id !== null) {
    const item = await ctx.trx
      .selectFrom('plan_items')
      .selectAll()
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', task.plan_item_id)
      .executeTakeFirst();
    if (item !== undefined) assertItem(item);
  }
  if (task.opportunity_id !== null) {
    const opportunity = await ctx.trx
      .selectFrom('opportunities')
      .selectAll()
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', task.opportunity_id)
      .executeTakeFirst();
    if (opportunity !== undefined) await assertFree(ctx, opportunity);
  }
  if (task.campaign_id !== null) await assertCampaign(ctx, task.campaign_id, task.product_id);
  if (task.record_kind === 'mail_thread' && task.record_id !== null) {
    const thread = await ctx.trx
      .selectFrom('mail_threads')
      .select('state')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', task.record_id)
      .executeTakeFirst();
    if (thread === undefined || thread.state === 'closed')
      throw refuse.state(words(task.state), 'Its conversation is closed.', 'task.create');
  }
  return task.after_task_id === null ? null : assertBefore(ctx, task.after_task_id, task.product_id);
}
