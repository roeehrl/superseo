/**
 * Looks for a post of ours where it was put. Chapter 13 section 5.9, chapter 21 section 9. By the timer 10 minutes, 2,
 * 24 and 48 hours, 7 and 28 days after it was recorded, and by `placement.check`. The work is in
 * src/placements_jobs/check.ts.
 */
import { z } from 'zod';
import { type AnyJob, defineJob } from '../define.ts';
import { orWait } from '../github_jobs/reading.ts';
import { checkGaveUp, checkLive } from '../placements_jobs/check.ts';

const job: AnyJob = defineJob({
  kind: 'placement.check_live',
  payload: z.object({ org_id: z.uuid(), placement_id: z.uuid() }),
  run: (ctx, payload) => orWait(ctx, () => checkLive(ctx, payload)),
  gaveUp: checkGaveUp,
});
export default job;
