/** What a person says of an item that nobody knew the end of: `doubt.ts` tells how. The sender then ends it. */
import { sql } from 'kysely';
import { type EventConsumer, jobCall } from '../api.ts';
import { defineConsumer } from '../define.ts';

export default defineConsumer(
  ({ jobs, clock, ids }): EventConsumer => ({
    name: 'approved_sends',
    async take(trx, orgId, events) {
      if (orgId === null) return;
      const call = jobCall({ trx, jobKind: 'event.dispatch', orgId, clock, ids, jobs });
      for (const { name, record_id } of events) {
        const isPost = name === 'placement.recorded';
        if (!isPost && name !== 'task.done' && name !== 'task.skipped') continue;
        const { rows } = await sql<{ id: string; account_id: string | null; mailbox_id: string | null }>`
          select a.id, a.account_id, a.mailbox_id from approvals a
          where a.org_id = ${orgId} and a.state = 'approved' and a.sending_since is not null
            and a.refused_at is not null
            and case when ${isPost} then exists (
              select from placements p left join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
                left join draft_versions own on own.org_id = a.org_id and own.id = a.draft_version_id
              where p.org_id = a.org_id and p.id = ${record_id}
                and (p.task_id = a.task_id or v.draft_id = own.draft_id))
            else a.task_id = ${record_id} or exists (
              select from tasks t where t.org_id = a.org_id and t.id = ${record_id}
                and t.record_kind = 'approval' and t.record_id = a.id) end
          order by a.id`.execute(trx);
        for (const { id, account_id, mailbox_id } of rows) {
          const queue =
            account_id !== null
              ? `account:${account_id}`
              : mailbox_id !== null
                ? `mailbox:${mailbox_id}`
                : null;
          await call.enqueue({
            kind: 'send.approved',
            payload: { approval_id: id },
            key: `send.approved:${id}`,
            ...(queue === null ? {} : { queue }),
          });
        }
      }
    },
  }),
);
