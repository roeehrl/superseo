/** What goes out when, what each date waits for, and what was announced, by day. Chapter 18a section 8.7. */
import { type InputOf, refuse, type Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/queue';
import { type calendarDaySchema, calendarDaysMost } from '@superseo/api-contract/ops/main/queue';
import { sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { mustBeThere } from '../../named.ts';
import { appliesTo, traitsOf } from '../knowledge/search.ts';
import { zoneOf } from '../release/slots.ts';
import { addDays, localTime, momentOf, weekOf } from '../release/zone.ts';
import { storedGates, unmetOf } from './gates.ts';
import { howTasksLeave } from './leaves.ts';
import { openStates, ownersOf, placeOf, selectTasks, showTask } from './tasks.ts';

export type CalendarInput = InputOf<(typeof contracts)['operations']['queue.calendar']>;
type Day = Wire<z.output<typeof calendarDaySchema>>;
type Mutable<Of> = {
  -readonly [Key in keyof Of]: Of[Key] extends readonly (infer Item)[] ? Item[] : Of[Key];
};

const isOpen = (state: string): boolean => (openStates as readonly string[]).includes(state);

export async function readCalendar(ctx: ReadContext, input: CalendarInput) {
  await mustBeThere(ctx, { product_id: input.product_id });
  const zone = await zoneOf(ctx.trx, ctx.orgId);
  const today = localTime(ctx.now, zone).date;
  const from = input.from ?? weekOf(today);
  const to = input.to ?? addDays(from, 34);
  if (to < from) throw refuse.invalid('to', 'The last day comes after the first.');
  if (to >= addDays(from, calendarDaysMost))
    throw refuse.invalid('to', `Ask for at most ${calendarDaysMost} days at once.`);
  const productId = input.product_id ?? ctx.productId;
  const starts = momentOf({ date: from, minutes: 0 }, zone);
  const ends = momentOf({ date: addDays(to, 1), minutes: 0 }, zone);

  const days = new Map<string, Mutable<Day>>();
  for (let date = from; date <= to; date = addDays(date, 1)) {
    days.set(date, {
      date,
      tasks: [],
      leaving: [],
      gates: [],
      readings: [],
      moves: [],
      dated_changes: [],
    });
  }

  let query = selectTasks(ctx.trx, ctx.orgId).where((eb) =>
    eb.or([
      eb.and([eb('tasks.due_date', '>=', from), eb('tasks.due_date', '<=', to)]),
      eb.and([eb('tasks.moved_at', '>=', starts), eb('tasks.moved_at', '<', ends)]),
      // A gate may open on a day of the stretch while its task is due on another.
      eb.and([
        eb('tasks.state', 'in', [...openStates]),
        sql<boolean>`exists (select from jsonb_array_elements(tasks.gates) as gate
            where gate->>'opens_on' between ${from} and ${to})`,
      ]),
    ]),
  );
  if (productId !== null) query = query.where('tasks.product_id', '=', productId);
  const tasks = await query
    .orderBy('tasks.due_date')
    .orderBy(sql`tasks.due_time asc nulls last`)
    .orderBy('tasks.id')
    .execute();
  const named = await actorsOf(ctx, ownersOf(tasks));
  const leaves = await howTasksLeave(ctx, tasks);
  for (const task of tasks) {
    days.get(task.due_date)?.tasks.push({ ...showTask(task, named), leaves: leaves(task) });
    const isDropped = task.state === 'skipped' || task.state === 'cancelled';
    if (!isDropped && task.moved_at !== null && task.moved_from !== null) {
      days.get(localTime(task.moved_at, zone).date)?.moves.push({
        task_id: task.id,
        product_id: task.product_id,
        title: task.title,
        from: task.moved_from,
        to: task.due_date,
        at: task.moved_at,
        reason: task.moved_reason,
      });
    }
    if (!isOpen(task.state)) continue;
    for (const gate of unmetOf(storedGates(task.gates))) {
      days
        .get(gate.opens_on ?? task.due_date)
        ?.gates.push({ ...gate, task_id: task.id, product_id: task.product_id, holds: task.title });
    }
  }

  for (const row of await leavingBetween(ctx, productId, starts, ends)) {
    if (row.leaves_at === null) continue;
    days.get(localTime(row.leaves_at, zone).date)?.leaving.push({
      approval_id: row.id,
      title: row.draft_title || row.operation,
      product_id: row.product_id,
      task_id: row.task_id,
      venue: placeOf(row),
      leaves_at: row.leaves_at,
      standing_approval_id: row.standing_approval_id,
    });
  }
  for (const { due_on, state, ...reading } of await readingsBetween(ctx, productId, from, to)) {
    days.get(due_on)?.readings.push({ ...reading, state: state as 'due' | 'read' | 'read_again' });
  }
  for (const { effective_on, title, summary, in_plans, ...change } of await datedChanges(
    ctx,
    productId,
    from,
    to,
  )) {
    days
      .get(effective_on ?? '')
      ?.dated_changes.push({ ...change, in_plans, what: in_plans ? { title, summary } : null });
  }
  return { from, to, today, time_zone: zone, days: [...days.values()] };
}

function leavingBetween(ctx: ReadContext, productId: string | null, starts: Date, ends: Date) {
  let query = ctx.trx
    .selectFrom('approvals')
    .leftJoin('draft_versions', (join) =>
      join
        .onRef('draft_versions.id', '=', 'approvals.draft_version_id')
        .onRef('draft_versions.org_id', '=', 'approvals.org_id'),
    )
    .leftJoin('drafts', (join) =>
      join.onRef('drafts.id', '=', 'draft_versions.draft_id').onRef('drafts.org_id', '=', 'approvals.org_id'),
    )
    .leftJoin('venues', 'venues.id', 'approvals.venue_id')
    .select([
      'approvals.id',
      'approvals.operation',
      'approvals.product_id',
      'approvals.task_id',
      'approvals.venue_id',
      'approvals.leaves_at',
      'approvals.standing_approval_id',
      'drafts.title as draft_title',
      'venues.name as venue_name',
      'venues.network as venue_network',
      'venues.community as venue_community',
    ])
    .where('approvals.org_id', '=', ctx.orgId)
    .where('approvals.state', '=', 'approved')
    .where('approvals.leaves_at', '>=', starts)
    .where('approvals.leaves_at', '<', ends);
  if (productId !== null) query = query.where('approvals.product_id', '=', productId);
  return query.orderBy('approvals.leaves_at').orderBy('approvals.id').execute();
}

function readingsBetween(ctx: ReadContext, productId: string | null, from: string, to: string) {
  let query = ctx.trx
    .selectFrom('readings')
    .select(['id', 'product_id', 'block_start', 'block_end', 'due_on', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('due_on', '>=', from)
    .where('due_on', '<=', to);
  if (productId !== null) query = query.where('product_id', '=', productId);
  return query.orderBy('due_on').orderBy('product_id').orderBy('block_start').execute();
}

/** Those that fit a product that is looked at, by its type and its traits. Chapter 16 section 5.4. */
async function datedChanges(ctx: ReadContext, productId: string | null, from: string, to: string) {
  // A product that was not read yet has no type, and is no reason to show what may not concern it.
  const read = sql`from products p where p.org_id = ${ctx.orgId}::uuid and p.state <> 'archived'
    and p.type is not null and (${productId}::uuid is null or p.id = ${productId}::uuid)`;
  return ctx.trx
    .selectFrom('knowledge_items as k')
    .select((eb) => [
      'k.id',
      'k.surface',
      'k.title',
      'k.summary',
      'k.effective_on',
      eb
        .exists(
          eb
            .selectFrom('plan_items')
            .select('plan_items.id')
            .where('plan_items.org_id', '=', ctx.orgId)
            .where((where) =>
              productId === null ? where.val(true) : where('plan_items.product_id', '=', productId),
            )
            .where(sql<boolean>`k.id = any (plan_items.knowledge_item_ids)`),
        )
        .$castTo<boolean>()
        .as('in_plans'),
    ])
    .where('k.kind', '=', 'dated_change')
    .where('k.state', 'in', ['live', 'due'])
    .where('k.effective_on', '>=', from)
    .where('k.effective_on', '<=', to)
    .where(
      sql<boolean>`(exists (select ${read} and ${appliesTo(sql`p.type`, traitsOf)})
        or (k.product_types = '{}' and k.needs = '{}' and not exists (select ${read})))`,
    )
    .orderBy('k.effective_on')
    .orderBy('k.title')
    .execute();
}
