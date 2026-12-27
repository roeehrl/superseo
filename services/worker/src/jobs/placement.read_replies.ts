/**
 * Reads what others wrote under a post of ours, for 14 days. Chapter 13 section 5.10. The work is in
 * src/placements_jobs/replies.ts, and what each reply is and asks for in sort.ts.
 */
import { z } from 'zod';
import { type AnyJob, defineJob } from '../define.ts';
import { orWait } from '../github_jobs/reading.ts';
import { readReplies, repliesGaveUp } from '../placements_jobs/replies.ts';

const job: AnyJob = defineJob({
  kind: 'placement.read_replies',
  payload: z.object({ org_id: z.uuid(), placement_id: z.uuid() }),
  // Reading needs no model, so the job looks at the switches of the agents itself, before it asks the Sorter.
  holds: {},
  run: (ctx, payload) => orWait(ctx, () => readReplies(ctx, payload)),
  gaveUp: repliesGaveUp,
});
export default job;
