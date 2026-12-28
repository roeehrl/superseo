/** Marks what went out after the backup that was restored. Chapter 25 section 8. The work is src/approved_sends_jobs/reconcile.ts. */
import { z } from 'zod';
import { reconcile } from '../approved_sends_jobs/reconcile.ts';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'restore.reconcile',
  payload: z.object({}),
  run: reconcile,
});
