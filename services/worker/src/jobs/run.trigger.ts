/** Starts and wakes what a rule with no model gives an event. Chapter 22 section 1.2. */
import { trigger } from '@superseo/agents';
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'run.trigger',
  payload: z.object({ org_id: z.uuid(), event_number: z.int().positive() }),
  async run({ agents, log }, { org_id, event_number }) {
    const started = await trigger(agents, org_id, event_number);
    log.info({ event_number, started: started.length }, 'An event reached the agents');
  },
});
