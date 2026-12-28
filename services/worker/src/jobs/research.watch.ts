/** Watches a change that a provider announced for a day. ../research_jobs/watch.ts, chapter 16 section 5.4. */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { sayUnverified } from '../research_jobs/verify-item.ts';
import { watch } from '../research_jobs/watch.ts';

export default defineJob({
  kind: 'research.watch',
  payload: z.object({ knowledge_item_id: z.uuid() }),
  run: (ctx, { knowledge_item_id }) => watch(ctx, knowledge_item_id),
  gaveUp: async (ctx, about, error) => sayUnverified(ctx, about, error),
});
