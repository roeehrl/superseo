/**
 * Reads one stored answer: who is named, in which order and how. Chapter 10 section 5.2. The work is in
 * src/sampling_round_jobs/read.ts.
 */
import { z } from 'zod';
import { type AnyJob, defineJob } from '../define.ts';
import { readAnswer } from '../sampling_round_jobs/read.ts';

const job: AnyJob = defineJob({
  kind: 'sample.read_answer',
  payload: z.object({ org_id: z.uuid(), sample_id: z.uuid() }),
  // The plain match needs no model, so the job looks at the switches of the agents itself, before it asks one.
  holds: {},
  run: readAnswer,
});
export default job;
