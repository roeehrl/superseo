/**
 * How a held task goes on once what held it is over, and what the posts behind a launch wait for. Chapter 21
 * section 4, rows 3 and 4. A task shows one reason, and more than one thing may hold it. So whatever ends one of
 * them lets the task go here: where something else still stands, the task keeps waiting and says so.
 *
 *   letGo(desk, taskId, ended)       answers whether it goes on
 *   holdFollowers(desk, launchIds)   the posts that speak of a launch do not go out behind one that was not made
 *   releaseFollowers(desk, launchIds)   it was made after all
 *   waitsForReading(desk, { kind, venue_id, due_date })   whether the rules of the place of a launch are read again first
 *   holdUnreadLaunches(desk)         the launches that come near, while the rules of their place are not read again
 *   releaseReadLaunches(desk, venueId)   they were
 *   launchesNotMade(desk, { product_id, venue_id })   those that a post recorded without its task may be
 */
import { sql } from 'kysely';
import { holdVetoed } from '../knowledge/plans.ts';
import { stopsOf } from '../placements/stopped.ts';
import { type Act, follow } from '../release/desk.ts';
import {
  accountWaits,
  type ConnectionWait,
  campaignPaused,
  connectionWaits,
  itemDisputed,
  launchNotMade,
  launchUnread,
  productPaused,
} from './hold-reasons.ts';

const launchKind = 'communities.launch_post';

/** How long before its date a launch is looked at, and how old the last reading of its place may be on that date. */
export const launchAheadDays = 10;
const launchFreshDays = 14;

/**
 * "The entry must have been verified within 14 days of the launch date. A run reads it again ahead of the date, and the
 * launch task waits for that run" (13 section 5.12). Before that the work on it goes on: `t` is the task, `v` its place.
 */
export const isLaunchUnread = (now: Date) => sql<boolean>`(t.kind = ${launchKind} and v.id is not null
  and t.due_date <= (${now}::timestamptz at time zone 'UTC')::date + ${launchAheadDays}::int
  and (v.verify_state <> 'verified' or v.last_verified_at is null
    or (v.last_verified_at at time zone 'UTC')::date < t.due_date - ${launchFreshDays}::int))`;

/** Whether a launch post for that place and day waits for the reading of it. */
export async function waitsForReading(
  desk: Pick<Act, 'trx' | 'now'>,
  task: { readonly kind: string; readonly venue_id: string | null; readonly due_date: string },
): Promise<boolean> {
  if (task.kind !== launchKind || task.venue_id === null) return false;
  const { rows } = await sql<{ waits: boolean }>`
    select ${isLaunchUnread(desk.now)} as waits
    from (select ${task.kind}::text as kind, ${task.due_date}::date as due_date) t, venues v
    where v.id = ${task.venue_id}::uuid`.execute(desk.trx);
  return rows[0]?.waits === true;
}

interface Stands {
  readonly item: string | null;
  readonly campaign: string | null;
  readonly product_paused: boolean;
  readonly account_id: string | null;
  readonly account_paused: boolean;
  readonly connection: string | null;
  readonly launch: string | null;
  readonly launch_route: string | null;
  readonly unread: boolean | null;
}

/** What holds the task still, the narrowest first. `ended`: what the caller has just ended. */
async function stillHeldBy(desk: Act, taskId: string, ended: ReadonlySet<string>): Promise<string | null> {
  const { rows } = await sql<Stands>`
    select i.state as item, c.state as campaign, (p.paused or p.state = 'archived') as product_paused,
      t.account_id, a.paused_at is not null as account_paused,
      case when t.route = 'api' then n.state end as connection,
      case when l.kind = ${launchKind} then l.state end as launch,
      case when l.kind = ${launchKind} then l.route end as launch_route,
      ${isLaunchUnread(desk.now)} as unread
    from tasks t join products p on p.org_id = t.org_id and p.id = t.product_id
      left join plan_items i on i.org_id = t.org_id and i.id = t.plan_item_id
      left join campaigns c on c.org_id = t.org_id and c.id = t.campaign_id
      left join accounts a on a.org_id = t.org_id and a.id = t.account_id
      left join connections n on n.org_id = a.org_id and n.id = a.connection_id
      left join tasks l on l.org_id = t.org_id and l.id = t.after_task_id
      left join venues v on v.id = t.venue_id
    where t.org_id = ${desk.orgId}::uuid and t.id = ${taskId}::uuid`.execute(desk.trx);
  const row = rows[0];
  if (row === undefined) return null;
  const stop =
    row.account_id === null
      ? undefined
      : (await stopsOf(desk.trx, desk.orgId, [row.account_id])).get(row.account_id);
  const reasons = [
    row.item === 'disputed' ? itemDisputed : null,
    row.launch_route !== 'by_hand' && ['skipped', 'cancelled', 'not_posted'].includes(row.launch ?? '')
      ? launchNotMade
      : null,
    stop === undefined ? null : accountWaits[stop.why === 'removal' ? 'removal' : 'warned'],
    row.account_paused ? accountWaits.paused : null,
    connectionWaits[row.connection as ConnectionWait] ?? null,
    row.unread === true ? launchUnread : null,
    row.campaign === 'paused' ? campaignPaused : null,
    row.product_paused ? productPaused : null,
  ];
  return reasons.find((reason) => reason !== null && !ended.has(reason)) ?? null;
}

export async function letGo(desk: Act, taskId: string, ended: readonly string[] = []): Promise<boolean> {
  const held_reason = await stillHeldBy(desk, taskId, new Set(ended));
  if (held_reason !== null) {
    await desk.trx
      .updateTable('tasks')
      .set({ held_reason })
      .where('org_id', '=', desk.orgId)
      .where('id', '=', taskId)
      .where('state', '=', 'held')
      .execute();
    return false;
  }
  const moved = await follow(desk, 'tasks', taskId, {
    from: ['held'],
    to: 'scheduled',
    event: 'task.released',
  });
  // A veto that was made while something else held it takes over (16 section 20).
  return moved !== null && !(await holdVetoed(desk, taskId));
}

/** A task that was made for a group of the queue and was held before it got there goes on to the person now. */
export async function goOnToPerson(
  desk: Act,
  task: {
    readonly id: string;
    readonly queue_group: string | null;
    readonly needs_person_at: Date | null;
  },
): Promise<void> {
  if (task.queue_group === null || task.needs_person_at !== null) return;
  await follow(desk, 'tasks', task.id, { from: ['scheduled'], to: 'preparing' });
  await follow(desk, 'tasks', task.id, {
    from: ['preparing'],
    to: 'needs_person',
    set: { queue_group: task.queue_group },
    event: 'task.needs_person',
  });
}

/** Holds the launches of the organization that come near. Answers how many. */
export async function holdUnreadLaunches(desk: Act): Promise<number> {
  const { rows } = await sql<{ id: string }>`
    select t.id from tasks t join venues v on v.id = t.venue_id
    where t.org_id = ${desk.orgId}::uuid and t.state in ('scheduled', 'preparing') and ${isLaunchUnread(desk.now)}
    order by t.id`.execute(desk.trx);
  for (const { id } of rows)
    await follow(desk, 'tasks', id, {
      from: ['scheduled', 'preparing'],
      to: 'held',
      set: { held_reason: launchUnread },
      event: 'task.held',
      params: { reason: launchUnread },
    });
  return rows.length;
}

/** The entry is verified. Answers how many of the launches there go on. */
export async function releaseReadLaunches(desk: Act, venueId: string): Promise<number> {
  const waiting = await desk.trx
    .selectFrom('tasks')
    .select(['id', 'queue_group', 'needs_person_at'])
    .where('org_id', '=', desk.orgId)
    .where('venue_id', '=', venueId)
    .where('state', '=', 'held')
    .where('held_reason', '=', launchUnread)
    .orderBy('id')
    .execute();
  let released = 0;
  for (const task of waiting) {
    // The entry itself says whether it was read late enough for the date of this one.
    if (!(await letGo(desk, task.id))) continue;
    await goOnToPerson(desk, task);
    released += 1;
  }
  return released;
}

const followersOf = (desk: Act, launchIds: readonly string[]) =>
  desk.trx
    .selectFrom('tasks as t')
    .innerJoin('tasks as l', (join) =>
      join.onRef('l.org_id', '=', 't.org_id').onRef('l.id', '=', 't.after_task_id'),
    )
    .select('t.id')
    .where('t.org_id', '=', desk.orgId)
    .where('l.id', 'in', [...launchIds])
    .where('l.kind', '=', launchKind)
    .orderBy('t.due_date')
    .orderBy('t.id');

/** Of tasks that are no launch post nothing waits. Optional by-hand launches block nothing (19 §16). Answers how many were held. */
export async function holdFollowers(desk: Act, launchIds: readonly string[]): Promise<number> {
  if (launchIds.length === 0) return 0;
  const followers = await followersOf(desk, launchIds)
    .where((eb) => eb.or([eb('l.route', 'is', null), eb('l.route', '!=', 'by_hand')]))
    .where('t.state', 'in', ['scheduled', 'preparing'])
    .execute();
  for (const { id } of followers)
    await follow(desk, 'tasks', id, {
      from: ['scheduled', 'preparing'],
      to: 'held',
      set: { held_reason: launchNotMade },
      event: 'task.held',
      params: { reason: launchNotMade },
    });
  return followers.length;
}

/** The launches of a product in a place that were given up or missed. */
export async function launchesNotMade(
  desk: Act,
  of: { readonly product_id: string; readonly venue_id: string },
): Promise<string[]> {
  const rows = await desk.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', desk.orgId)
    .where('product_id', '=', of.product_id)
    .where('venue_id', '=', of.venue_id)
    .where('kind', '=', launchKind)
    .where('state', 'in', ['skipped', 'not_posted', 'cancelled'])
    .execute();
  return rows.map(({ id }) => id);
}

/** Answers how many go on. */
export async function releaseFollowers(desk: Act, launchIds: readonly string[]): Promise<number> {
  if (launchIds.length === 0) return 0;
  const waiting = await followersOf(desk, launchIds)
    .where('t.state', '=', 'held')
    .where('t.held_reason', '=', launchNotMade)
    .execute();
  let released = 0;
  for (const { id } of waiting) if (await letGo(desk, id, [launchNotMade])) released += 1;
  return released;
}
