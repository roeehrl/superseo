/**
 * Closes a round when its runs are over, at the latest after 48 hours, and works out what follows from its answers.
 * Chapter 10 sections 4.2 and 5.3. The work is in src/sampling_round_jobs/close.ts.
 */
import { z } from 'zod';
import { type AnyJob, defineJob } from '../define.ts';
import { closeRound } from '../sampling_round_jobs/close.ts';

const job: AnyJob = defineJob({
  kind: 'sample.round_close',
  payload: z.object({ org_id: z.uuid(), round_id: z.uuid() }),
  run: closeRound,
});
export default job;
