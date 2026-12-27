/**
 * The posts of an account in the last 30 days, the share that promotes a product, its score, its age and its
 * standing. Chapter 13 section 5.5. Daily, and by `account.standing_check`. The work is in
 * src/placements_jobs/activity.ts.
 */
import { z } from 'zod';
import { type AnyJob, defineJob } from '../define.ts';
import { orWait } from '../github_jobs/reading.ts';
import { activityGaveUp, readActivity } from '../placements_jobs/activity.ts';

const job: AnyJob = defineJob({
  kind: 'collect.account_activity',
  payload: z.object({ org_id: z.uuid(), account_id: z.uuid() }),
  run: (ctx, payload) => orWait(ctx, () => readActivity(ctx, payload)),
  gaveUp: activityGaveUp,
});
export default job;
