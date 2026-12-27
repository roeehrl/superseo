/**
 * The tasks that wait for a connection: chapter 21 section 4 row 3, "a connection is missing" and "a pause is
 * on", and row 4, "the cause clears". They are those whose account posts through it, by the API of its network.
 *
 *   holdTasks(desk, connectionId, reason)   when it is paused, lost, removed or switched off
 *   releaseTasks(desk, connectionId)        when it works again
 *
 * It is the platform's own step after an act on the connection, whoever called, as `follow` says. A task that
 * waits for something else as well keeps waiting for that (`letGo`).
 */
import { type Act, follow } from '../release/desk.ts';
import { type ConnectionWait, connectionWaits } from '../tasks_drafts/hold-reasons.ts';
import { letGo } from '../tasks_drafts/let-go.ts';

export { type ConnectionWait, connectionWaits };

/** `connectionId` with every task of its accounts that goes out by the API. */
const tasksThrough = (desk: Act, connectionId: string) =>
  desk.trx
    .selectFrom('tasks as t')
    .innerJoin('accounts as a', (join) =>
      join.onRef('a.org_id', '=', 't.org_id').onRef('a.id', '=', 't.account_id'),
    )
    .select('t.id')
    .where('t.org_id', '=', desk.orgId)
    .where('a.connection_id', '=', connectionId)
    .where('a.removed_at', 'is', null)
    .where('t.route', '=', 'api')
    .orderBy('t.id');

/** Answers how many were held. */
export async function holdTasks(desk: Act, connectionId: string, why: ConnectionWait): Promise<number> {
  const tasks = await tasksThrough(desk, connectionId)
    .where('t.state', 'in', ['scheduled', 'preparing'])
    .execute();
  let held = 0;
  for (const { id } of tasks) {
    const moved = await follow(desk, 'tasks', id, {
      from: ['scheduled', 'preparing'],
      to: 'held',
      set: { held_reason: connectionWaits[why] },
      event: 'task.held',
    });
    if (moved !== null) held += 1;
  }
  return held;
}

/** Answers how many go on. */
export async function releaseTasks(desk: Act, connectionId: string): Promise<number> {
  const tasks = await tasksThrough(desk, connectionId)
    .where('t.state', '=', 'held')
    .where('t.held_reason', 'in', Object.values(connectionWaits))
    .execute();
  let released = 0;
  for (const { id } of tasks) if (await letGo(desk, id, Object.values(connectionWaits))) released += 1;
  return released;
}
