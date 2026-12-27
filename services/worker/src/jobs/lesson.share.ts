/** Offers a lesson that held to the platform, without a name. ../research_jobs/share.ts, chapter 16 section 9. */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { share } from '../research_jobs/share.ts';

export default defineJob({
  kind: 'lesson.share',
  payload: z.object({ org_id: z.uuid(), org_lesson_id: z.uuid() }),
  run: share,
});
