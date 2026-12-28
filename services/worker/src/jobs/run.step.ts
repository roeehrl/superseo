/** Works one run of an agent until it ends, waits or is held. Chapter 22 sections 1.1 to 1.8. */
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'run.step',
  payload: z.object({ org_id: z.uuid(), run_id: z.uuid() }),
  async run({ engine, signal, log }, { org_id, run_id }) {
    // The engine queues the next look itself, so a run that waits or is held is not this job's to repeat.
    const { state } = await engine.work({ orgId: org_id, runId: run_id, signal });
    log.info({ run_id, state }, 'A run');
  },
});
