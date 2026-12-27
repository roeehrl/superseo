/**
 * Reads one page that the answers cite. Chapter 10 section 5.3. The work is in src/sampling_round_jobs/source.ts.
 */
import { z } from 'zod';
import { type AnyJob, defineJob } from '../define.ts';
import { giveUpSource, readSource } from '../sampling_round_jobs/source.ts';

const job: AnyJob = defineJob({
  kind: 'sample.read_source',
  payload: z.object({ org_id: z.uuid(), cited_source_id: z.uuid() }),
  run: readSource,
  gaveUp: giveUpSource,
});
export default job;
