/** Reads whether the evidence of a proposed lesson supports it. ../research_jobs/grade.ts, chapter 16 section 7.3. */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { grade } from '../research_jobs/grade.ts';

export default defineJob({
  kind: 'lesson.grade',
  payload: z.object({ org_id: z.uuid(), org_lesson_id: z.uuid() }),
  run: grade,
});
