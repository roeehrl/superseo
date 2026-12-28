/**
 * The platform switched a connector off, or on again: `connector.hold_tasks` does what follows in every
 * organization. Chapter 19 section 20. These two operations leave an event of their own name.
 */
import { type EventConsumer, jobCall } from '../api.ts';
import { defineConsumer } from '../define.ts';

const switched: ReadonlySet<string> = new Set(['connector.disable', 'connector.enable']);

export default defineConsumer(
  ({ jobs, clock, ids }): EventConsumer => ({
    name: 'connector tasks',
    async take(trx, orgId, events) {
      // It is the platform's own event, and belongs to no organization.
      if (orgId !== null) return;
      const about = new Set(
        events.flatMap(({ name, record_id }) =>
          switched.has(name) && record_id !== null ? [record_id] : [],
        ),
      );
      const call = jobCall({ trx, jobKind: 'event.dispatch', orgId, clock, ids, jobs });
      for (const connector_id of about) {
        const key = `connector.hold_tasks:${connector_id}`;
        // One at a time: the run that comes last reads the switch as it stands, and has the last word.
        await call.enqueue({ kind: 'connector.hold_tasks', payload: { connector_id }, key, queue: key });
      }
    },
  }),
);
