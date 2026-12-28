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

/** `connectionId` with every task that depends on it via an account, product source, metric source or mailbox. */
const tasksThrough = (desk: Act, connectionId: string) =>
  desk.trx
    .selectFrom('tasks as t')
    .select('t.id')
    .where('t.org_id', '=', desk.orgId)
    .where((eb) =>
      eb.or([
        eb.and([
          eb('t.route', '=', 'api'),
          eb.exists(
            eb
              .selectFrom('accounts as a')
              .select('a.id')
              .whereRef('a.org_id', '=', 't.org_id')
              .whereRef('a.id', '=', 't.account_id')
              .where('a.connection_id', '=', connectionId)
              .where('a.removed_at', 'is', null),
          ),
        ]),
        eb.and([
          eb('t.route', 'in', ['api', 'pull_request']),
          eb.or([
            eb.exists(
              eb
                .selectFrom('product_sources as ps')
                .select('ps.id')
                .whereRef('ps.org_id', '=', 't.org_id')
                .whereRef('ps.id', '=', 't.record_id')
                .where('t.record_kind', '=', 'product_source')
                .where('ps.connection_id', '=', connectionId)
                .where('ps.removed_at', 'is', null),
            ),
            eb.exists(
              eb
                .selectFrom('store_reviews as sr')
                .innerJoin('product_sources as ps', (join) =>
                  join.onRef('ps.org_id', '=', 'sr.org_id').onRef('ps.id', '=', 'sr.product_source_id'),
                )
                .select('sr.id')
                .whereRef('sr.org_id', '=', 't.org_id')
                .where('ps.connection_id', '=', connectionId)
                .where('ps.removed_at', 'is', null)
                .where((sub) =>
                  sub.or([
                    sub.and([
                      sub('t.record_kind', '=', 'store_review'),
                      sub('sr.id', '=', sub.ref('t.record_id')),
                    ]),
                    sub('sr.task_id', '=', sub.ref('t.id')),
                  ]),
                ),
            ),
            eb.exists(
              eb
                .selectFrom('store_listings as sl')
                .innerJoin('product_sources as ps', (join) =>
                  join.onRef('ps.org_id', '=', 'sl.org_id').onRef('ps.id', '=', 'sl.product_source_id'),
                )
                .select('sl.id')
                .whereRef('sl.org_id', '=', 't.org_id')
                .whereRef('sl.id', '=', 't.record_id')
                .where('t.record_kind', '=', 'store_listing')
                .where('ps.connection_id', '=', connectionId)
                .where('ps.removed_at', 'is', null),
            ),
            eb.exists(
              eb
                .selectFrom('store_experiments as se')
                .innerJoin('product_sources as ps', (join) =>
                  join.onRef('ps.org_id', '=', 'se.org_id').onRef('ps.id', '=', 'se.product_source_id'),
                )
                .select('se.id')
                .whereRef('se.org_id', '=', 't.org_id')
                .whereRef('se.id', '=', 't.record_id')
                .where('t.record_kind', '=', 'store_experiment')
                .where('ps.connection_id', '=', connectionId)
                .where('ps.removed_at', 'is', null),
            ),
          ]),
        ]),
        eb.and([
          eb.or([eb('t.route', 'is', null), eb('t.route', '=', 'api')]),
          eb.exists(
            eb
              .selectFrom('metric_sources as ms')
              .select('ms.id')
              .whereRef('ms.org_id', '=', 't.org_id')
              .whereRef('ms.id', '=', 't.record_id')
              .where('t.record_kind', '=', 'metric_source')
              .where('ms.connection_id', '=', connectionId),
          ),
        ]),
        eb.and([
          eb('t.route', '=', 'api'),
          eb.or([
            eb.exists(
              eb
                .selectFrom('mailboxes as m')
                .select('m.id')
                .whereRef('m.org_id', '=', 't.org_id')
                .whereRef('m.id', '=', 't.record_id')
                .where('t.record_kind', '=', 'mailbox')
                .where('m.connection_id', '=', connectionId)
                .where('m.state', '<>', 'removed'),
            ),
            eb.exists(
              eb
                .selectFrom('drafts as d')
                .innerJoin('mailboxes as m', (join) =>
                  join.onRef('m.org_id', '=', 'd.org_id').onRef('m.id', '=', 'd.mailbox_id'),
                )
                .select('d.id')
                .whereRef('d.org_id', '=', 't.org_id')
                .whereRef('d.task_id', '=', 't.id')
                .where('m.connection_id', '=', connectionId)
                .where('m.state', '<>', 'removed'),
            ),
            eb.exists(
              eb
                .selectFrom('sequences as s')
                .innerJoin('mailboxes as m', (join) =>
                  join.onRef('m.org_id', '=', 's.org_id').onRef('m.id', '=', 's.mailbox_id'),
                )
                .select('s.id')
                .whereRef('s.org_id', '=', 't.org_id')
                .whereRef('s.id', '=', 't.record_id')
                .where('t.record_kind', '=', 'sequence')
                .where('m.connection_id', '=', connectionId)
                .where('m.state', '<>', 'removed'),
            ),
          ]),
        ]),
      ]),
    )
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
