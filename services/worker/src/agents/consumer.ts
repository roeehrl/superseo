/** What an event starts or wakes. It only queues jobs: the work is `run.trigger`. Chapter 22 section 1.2. */
import { takeEvents, wakeAfterPause } from '@superseo/agents';
import { type EventConsumer, jobCall } from '../api.ts';
import { organizationIds } from '../context.ts';
import { defineConsumer } from '../define.ts';

const jobKind = 'event.dispatch';

export default defineConsumer(
  ({ agents, jobs, clock, ids, system }): EventConsumer => ({
    name: 'agents',
    async take(trx, orgId, events) {
      // The turns that a pause held back are not lost: each agent with unread events is woken.
      const isLifted = events.some(({ name }) => name === 'pause.ended');
      if (orgId !== null) {
        const call = jobCall({ trx, jobKind, orgId, clock, ids, jobs });
        await takeEvents(call, agents, orgId, events);
        if (isLifted) await wakeAfterPause(call, agents, orgId);
      } else if (isLifted) {
        // A switch of the platform held them all. Each organization's rows are behind its own wall.
        for (const id of await organizationIds(system)) {
          await agents.asJob({ orgId: id, jobKind }, (call) => wakeAfterPause(call, agents, id));
        }
      }
    },
  }),
);
