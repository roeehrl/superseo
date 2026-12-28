/** Looks for what is new about one product type and one surface. ../research_jobs/scan.ts, chapter 16 section 5.4. */
import { knowledgeSurfaces, productTypes } from '@superseo/api/knowledge';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { scan } from '../research_jobs/scan.ts';
import { sayUnverified } from '../research_jobs/verify-item.ts';

export default defineJob({
  kind: 'research.scan',
  payload: z.object({
    product_type: z.enum(productTypes),
    surface: z.enum(knowledgeSurfaces),
    origin_run_id: z.uuid().optional(),
  }),
  run: scan,
  gaveUp: async (ctx, pair, error) => sayUnverified(ctx, { ...pair }, error),
});
