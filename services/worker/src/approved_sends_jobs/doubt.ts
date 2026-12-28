/**
 * An item that may be at its provider and that nobody could look up. It is marked as sending, so it is never sent
 * blindly, and carries the words of what is not known (chapter 25 section 6). Only the person who looks ends it:
 *
 *   it is there      they record its address with `placement.record`, or mark its task as done
 *   it is not there  they skip its task. The approval ends, and what it was about can be asked for again
 *
 * The consumer beside this file queues `send.approved` when one of these happens.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { cancelRow } from '@superseo/api/domain/release/rows';
import type { ApprovalRow } from '@superseo/api/release';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { deskFor, markRefused, markSent } from '../api.ts';
import type { JobContext } from '../context.ts';

const notThere = 'A person looked at the provider, and it is not there';

type Said = 'sent' | 'not_sent' | null;

/** What a person did since the words were put on the item. */
async function whatIsSaid({ trx }: PortCall<Trx>, row: ApprovalRow): Promise<Said> {
  const { rows } = await sql<{ said: Said }>`
    select 'sent' as said from placements p
      where p.org_id = ${row.org_id} and p.created_at >= ${row.sending_since}
        and (p.approval_id = ${row.id} or p.task_id = ${row.task_id}
          or p.draft_version_id in (select v.id from draft_versions v join draft_versions own
            on own.org_id = v.org_id and own.draft_id = v.draft_id
            where v.org_id = ${row.org_id} and own.id = ${row.draft_version_id}))
    union all
    select case t.state when 'done' then 'sent' else 'not_sent' end from tasks t
      where t.org_id = ${row.org_id} and t.state in ('done', 'skipped') and t.updated_at >= ${row.refused_at}
        and (t.id = ${row.task_id} or (t.record_kind = 'approval' and t.record_id = ${row.id}))
    order by said desc limit 1`.execute(trx);
  return rows[0]?.said ?? null;
}

/** Ends an item in doubt as the person said. False: it is none, or nobody has said anything yet. */
export async function endDoubt(
  ctx: JobContext,
  { org_id, id }: Pick<ApprovalRow, 'org_id' | 'id'>,
): Promise<boolean> {
  return ctx.inOrg(org_id, async (call) => {
    const row = await call.trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('id', '=', id)
      .where('state', '=', 'approved')
      .where('sending_since', 'is not', null)
      .where('refused_at', 'is not', null)
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) return false;
    const said = await whatIsSaid(call, row);
    if (said === null) return false;
    const desk = deskFor(call, ctx.ports.machines, ctx.hard);
    if (said === 'sent') {
      const { used } = await markSent(desk, id);
      if (used && row.task_id !== null) {
        const done = { from: ['sending', 'needs_person'], to: 'done', event: 'task.done' } as const;
        await follow(actOf(call), 'tasks', row.task_id, done);
      }
      return true;
    }
    // The mark comes off first: nothing that is on its way is withdrawn.
    await markRefused(desk, id, notThere);
    await cancelRow(actOf(call), { ...row, sending_since: null }, { reason: notThere });
    return true;
  });
}
