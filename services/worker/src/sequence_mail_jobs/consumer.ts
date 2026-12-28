/**
 * A mail that came back for now is tried again (chapter 14 section 4.4). The Sorter says so in an event, and the sender
 * then plans the next try, which nobody else would look at before the next step is due.
 */
import { sql } from 'kysely';
import { type EventConsumer, jobCall } from '../api.ts';
import { defineConsumer } from '../define.ts';
import { keyOf } from './moved.ts';

const cameBack = (params: unknown): boolean => {
  const { kind, detail = null } = (params ?? {}) as { kind?: unknown; detail?: unknown };
  return kind === 'bounce' && (detail === 'soft' || detail === null);
};

export default defineConsumer(
  ({ jobs, clock, ids }): EventConsumer => ({
    name: 'sequence_mail',
    async take(trx, orgId, events) {
      if (orgId === null) return;
      const call = jobCall({ trx, jobKind: 'event.dispatch', orgId, clock, ids, jobs });
      for (const { name, record_id, params } of events) {
        if (name !== 'thread.reply_sorted' || !cameBack(params)) continue;
        const { rows } = await sql<{ id: string; sequence_id: string; mailbox_id: string }>`
          select e.id, e.sequence_id, s.mailbox_id from sequence_enrollments e
            join sequences s on s.org_id = e.org_id and s.id = e.sequence_id
          where e.org_id = ${orgId} and e.thread_id = ${record_id} and e.state in ('scheduled', 'waiting')
            and s.state = 'running' and s.mailbox_id is not null
          order by e.id`.execute(trx);
        for (const { id, sequence_id, mailbox_id } of rows) {
          await call.enqueue({
            kind: 'send.sequence_message',
            payload: { sequence_id, enrollment_id: id },
            key: keyOf({ enrollment_id: id }),
            queue: `mailbox:${mailbox_id}`,
          });
        }
      }
    },
  }),
);
