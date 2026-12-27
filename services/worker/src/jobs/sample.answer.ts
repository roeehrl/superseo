/**
 * Asks one prompt once on one engine, after the canary of the round, and stores what it answered. Chapter 10 sections
 * 4.2 and 4.3. The work is in src/sampling_round_jobs/ask.ts.
 */
import { z } from 'zod';
import { type AnyJob, defineJob } from '../define.ts';
import { askRun, giveUpRun } from '../sampling_round_jobs/ask.ts';

const job: AnyJob = defineJob({
  kind: 'sample.answer',
  payload: z.object({ org_id: z.uuid(), round_id: z.uuid(), prompt_id: z.uuid(), sample_id: z.uuid() }),
  // `kill.browser` ends the round, and the job sees it itself: held back here, the round would stay open.
  holds: {},
  run: askRun,
  gaveUp: giveUpRun,
});
export default job;
