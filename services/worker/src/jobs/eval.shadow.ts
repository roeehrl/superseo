/** Has a candidate answer what the live pair answered, and compares the two blind. Chapter 22 section 16.8. */
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'eval.shadow',
  payload: z.object({ org_id: z.uuid(), shadow_run_id: z.uuid(), model_call_id: z.uuid() }),
  async run({ shadows, log }, payload) {
    const compared = await shadows.run(payload);
    log.info({ shadow_run_id: payload.shadow_run_id, grade: compared?.grade ?? null }, 'A shadow call');
  },
});
