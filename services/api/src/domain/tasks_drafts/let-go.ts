/**
 * How a held task goes on once what held it is over, and what the posts behind a launch wait for. Chapter 21
 * section 4, rows 3 and 4. A task shows one reason, and more than one thing may hold it. So whatever ends one of
 * them lets the task go here: where something else still stands, the task keeps waiting and says so.
 *
 *   letGo(desk, taskId, ended)       answers whether it goes on
 *   holdFollowers(desk, launchIds)   the posts that speak of a launch do not go out behind one that was not made
 *   releaseFollowers(desk, launchIds)   it was made after all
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
  productPaused,
} from './hold-reasons.ts';

const launchKind = 'communities.launch_post';

interface Stands {
  readonly item: string | null;
  readonly campaign: string | null;
  readonly product_paused: boolean;
  readonly account_id: string | null;
  readonly account_paused: boolean;
  readonly connection: string | null;
  readonly launch: string | null;
}

/** What holds the task still, the narrowest first. `ended`: what the caller has just ended. */
async function stillHeldBy(desk: Act, taskId: string, ended: ReadonlySet<string>): Promise<string | null> {
  const { rows } = await sql<Stands>`
    select i.state as item, c.state as campaign, (p.paused or p.state = 'archived') as product_paused,
      t.account_id, a.paused_at is not null as account_paused,
      case when t.route = 'api' then n.state end as connection,
      case when l.kind = ${launchKind} then l.state end as launch
    from tasks t join products p on p.org_id = t.org_id and p.id = t.product_id
      left join plan_items i on i.org_id = t.org_id and i.id = t.plan_item_id
      left join campaigns c on c.org_id = t.org_id and c.id = t.campaign_id
      left join accounts a on a.org_id = t.org_id and a.id = t.account_id
      left join connections n on n.org_id = a.org_id and n.id = a.connection_id
      left join tasks l on l.org_id = t.org_id and l.id = t.after_task_id
    where t.org_id = ${desk.orgId}::uuid and t.id = ${taskId}::uuid`.execute(desk.trx);
  const row = rows[0];
  if (row === undefined) return null;
  const stop =
    row.account_id === null
      ? undefined
      : (await stopsOf(desk.trx, desk.orgId, [row.account_id])).get(row.account_id);
  const reasons = [
    row.item === 'disputed' ? itemDisputed : null,
    ['skipped', 'cancelled', 'not_posted'].includes(row.launch ?? '') ? launchNotMade : null,
    stop === undefined ? null : accountWaits[stop.why === 'removal' ? 'removal' : 'warned'],
    row.account_paused ? accountWaits.paused : null,
    connectionWaits[row.connection as ConnectionWait] ?? null,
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

/** Of tasks that are no launch post nothing waits. Answers how many were held. */
export async function holdFollowers(desk: Act, launchIds: readonly string[]): Promise<number> {
  if (launchIds.length === 0) return 0;
  const followers = await followersOf(desk, launchIds)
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
