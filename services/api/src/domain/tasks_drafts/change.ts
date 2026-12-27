/** Changes a task's date, owner or note, and checks its gates again. Chapter 21 sections 4 and 25. */
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/task';
import { isPersonGate, type TaskGate } from '@superseo/api-contract/ops/main/task';
import { json } from '@superseo/db';
import type { WriteContext } from '../../context.ts';
import { actOf, follow } from '../release/desk.ts';
import { zoneOf } from '../release/slots.ts';
import { addDays, localTime } from '../release/zone.ts';
import { runwayJob } from '../runway/index.ts';
import { assertFollows } from './create.ts';
import { gateReason, isHeldForGate, readGates, storedGates, takesTag, unmetOf } from './gates.ts';
import { assertDay, assertOwner, gateDeskOf, movableStates, openStates, type TaskRow } from './tasks.ts';

type Operations = (typeof contracts)['operations'];
export type UpdateInput = InputOf<Operations['task.update']>;
export type GateCheckInput = InputOf<Operations['task.gate_check']>;

function assertMovable(task: TaskRow): void {
  if (movableStates.includes(task.state)) return;
  const isOver = task.state !== 'sending';
  throw refuse.state(
    task.state,
    isOver ? 'It changes no more.' : 'It is on its way out.',
    ['skipped', 'not_posted'].includes(task.state) ? 'task.reopen' : undefined,
  );
}

export async function updateTask(ctx: WriteContext, task: TaskRow, input: UpdateInput): Promise<void> {
  assertMovable(task);
  const desk = await gateDeskOf(ctx);
  const set: Record<string, unknown> = {};

  const time = input.due_time === undefined ? undefined : input.due_time;
  if (time !== undefined && time !== (task.due_time?.slice(0, 5) ?? null)) set.due_time = time;
  if (input.due_date !== undefined && input.due_date !== task.due_date) {
    assertDay(input.due_date, desk.today, storedGates(task.gates));
    if (task.window_ends_at !== null) {
      const lastDay = localTime(task.window_ends_at, await zoneOf(ctx.trx, ctx.orgId)).date;
      if (input.due_date > lastDay) throw refuse.limit(`The window of its conversation ends on ${lastDay}.`);
    }
    await assertOrder(ctx, task, input.due_date);
    Object.assign(set, {
      due_date: input.due_date,
      moved_from: task.due_date,
      moved_at: ctx.now,
      moved_reason: input.reason ?? null,
    });
  }
  if (input.owner_id !== undefined && input.owner_id !== task.owner_id) {
    if (input.owner_id !== null) await assertOwner(ctx, input.owner_id);
    set.owner_id = input.owner_id;
  }
  const note = input.note === '' ? null : input.note;
  if (note !== undefined && note !== task.note) set.note = note;

  const holds = input.hold !== undefined && task.state !== 'held';
  // One that is held already waits for this too: it is what holds it now, and gates that open do not free it.
  if (input.hold !== undefined && !holds && input.hold !== task.held_reason) set.held_reason = input.hold;
  if (Object.keys(set).length === 0 && !holds) {
    ctx.unchanged();
    return;
  }
  if (Object.keys(set).length > 0) {
    await ctx.trx
      .updateTable('tasks')
      .set(set)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', task.id)
      .execute();
  }
  const followed =
    input.due_date === undefined || set.due_date === undefined
      ? []
      : await moveFollowers(ctx, task, input.due_date);
  if (holds) {
    await ctx.transition({
      table: 'tasks',
      id: task.id,
      from: ['scheduled', 'preparing'],
      to: 'held',
      set: { held_reason: input.hold },
    });
  }
  ctx.record({ kind: 'task', id: task.id, name: task.title, product_id: task.product_id });
  ctx.audit({
    ...(input.reason === undefined && input.hold === undefined ? {} : { reason: input.reason ?? input.hold }),
    details: {
      changed: Object.keys(set).filter((key) => !key.startsWith('moved_')),
      ...(set.due_date === undefined ? {} : { from: task.due_date, to: input.due_date }),
      ...(followed.length === 0 ? {} : { moved_with_it: followed }),
    },
  });
  // A new date writes no event of its own machine, and "Runs alone until" is counted from the dates.
  if (set.due_date !== undefined || set.due_time !== undefined) await ctx.enqueue(runwayJob(ctx.orgId));
}

/** A task that follows another is not due before it. */
async function assertOrder(ctx: WriteContext, task: TaskRow, day: string): Promise<void> {
  const before =
    task.after_task_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('tasks')
          .select(['title', 'due_date', 'state'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', task.after_task_id)
          .executeTakeFirst();
  if (before !== undefined && (openStates as readonly string[]).includes(before.state))
    assertFollows(day, before);
}

const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/**
 * When a launch moves, the posts that speak of it move with it, by as many days (13 section 5.11). What follows
 * another task moves only where it would otherwise be due before it. Answers the ids of those that moved.
 */
export async function moveFollowers(
  ctx: WriteContext,
  task: Pick<TaskRow, 'id' | 'kind' | 'title' | 'due_date'>,
  day: string,
): Promise<string[]> {
  const days = daysBetween(task.due_date, day);
  if (days <= 0) return [];
  const followers = await ctx.trx
    .selectFrom('tasks')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('after_task_id', '=', task.id)
    .where('state', 'in', [...movableStates])
    .$if(task.kind !== 'communities.launch_post', (query) => query.where('due_date', '<', day))
    .orderBy('due_date')
    .orderBy('id')
    .forUpdate()
    .execute();
  const moved: string[] = [];
  for (const follower of followers) {
    // One that was due too early as it was is not left before the task that it follows.
    const due_date = [addDays(follower.due_date, days), day].toSorted().at(-1) ?? day;
    if (follower.window_ends_at !== null) {
      const lastDay = localTime(follower.window_ends_at, await zoneOf(ctx.trx, ctx.orgId)).date;
      if (due_date > lastDay)
        throw refuse.limit(`"${follower.title}" follows it, and the window of that one ends on ${lastDay}.`);
    }
    await ctx.trx
      .updateTable('tasks')
      .set({
        due_date,
        moved_from: follower.due_date,
        moved_at: ctx.now,
        moved_reason: `It follows "${task.title}", which moved`,
      })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', follower.id)
      .execute();
    moved.push(follower.id, ...(await moveFollowers(ctx, follower, due_date)));
  }
  return moved;
}

/** Checks the gates again, takes the person's answers, and holds or frees the task by what they are now. */
export async function checkGates(ctx: WriteContext, task: TaskRow, input: GateCheckInput): Promise<void> {
  assertMovable(task);
  const gates = storedGates(task.gates);
  if (gates.length === 0) throw refuse.state(task.state, 'It has no gate.', 'task.get');
  if (input.answers.length > 0 && ctx.who.membership_id === null)
    throw refuse.role('member', 'Only a person can say what they saw.');
  const answers = new Map(input.answers.map((answer) => [answer.gate_id, answer]));
  for (const { gate_id, met, tag } of input.answers) {
    const gate = gates.find(({ id }) => id === gate_id);
    if (gate === undefined) throw refuse.notFound('gate');
    if (tag !== undefined && !takesTag(gate.key))
      throw refuse.invalid('answers', `"${gate.says}" is about no release, and takes no tag.`);
    if (met !== undefined && !isPersonGate(gate.key))
      throw refuse.invalid('answers', `"${gate.says}" is read by the platform, and takes no answer.`);
  }
  const answered = gates.map((gate): TaskGate => {
    const answer = answers.get(gate.id);
    if (answer === undefined) return gate;
    if (answer.tag !== undefined) return { ...gate, value: answer.tag };
    return {
      ...gate,
      state: answer.met ? 'met' : 'not_met',
      evidence: answer.note ?? null,
      checked_at: ctx.now.toISOString(),
      answered_by: ctx.who.membership_id,
    };
  });
  const checked = await readAgain(ctx, task, answered);
  ctx.record({ kind: 'task', id: task.id, name: task.title, product_id: task.product_id });
  const unmet = unmetOf(checked);
  ctx.audit({ details: { gates: checked.length, unmet: unmet.length, answered: input.answers.length } });
  await settleGates(ctx, task, unmet);
}

/** Reads the gates as they are now, and writes what was found. */
export async function readAgain(
  ctx: WriteContext,
  task: TaskRow,
  gates: readonly TaskGate[],
): Promise<TaskGate[]> {
  const checked = await readGates(await gateDeskOf(ctx), task, gates);
  await ctx.trx
    .updateTable('tasks')
    .set({ gates: json(checked), gates_checked_at: ctx.now })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', task.id)
    .execute();
  return checked;
}

/** While one gate is unmet the task is held. A task that something else holds stays held. */
export async function settleGates(
  ctx: WriteContext,
  task: TaskRow,
  unmet: readonly TaskGate[],
): Promise<void> {
  const act = actOf(ctx.port);
  if (task.state === 'held') {
    if (!isHeldForGate(task.held_reason)) return;
    if (unmet.length === 0) {
      await follow(act, 'tasks', task.id, { from: ['held'], to: 'scheduled', event: 'task.released' });
      // It was made for a group of the queue and a gate kept it from there: it goes on to the person now.
      if (task.queue_group !== null && task.needs_person_at === null) {
        await follow(act, 'tasks', task.id, { from: ['scheduled'], to: 'preparing' });
        await follow(act, 'tasks', task.id, {
          from: ['preparing'],
          to: 'needs_person',
          set: { queue_group: task.queue_group },
          event: 'task.needs_person',
        });
      }
    } else if (task.held_reason !== gateReason(unmet)) {
      await ctx.trx
        .updateTable('tasks')
        .set({ held_reason: gateReason(unmet) })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', task.id)
        .execute();
    }
    return;
  }
  if (unmet.length === 0) return;
  await follow(act, 'tasks', task.id, {
    from: ['scheduled', 'preparing'],
    to: 'held',
    set: { held_reason: gateReason(unmet) },
    event: 'task.held',
  });
}
