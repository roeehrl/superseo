/** `research` of the admin registry: Research runs started by hand. Chapter 16 section 5.4, chapter 18b section 5.12. */
import { z } from 'zod';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { knowledgeSurfaceSchema } from '../main/knowledge.ts';
import { productTypeSchema } from '../main/product.ts';

export const researchKindSchema = z.enum(['scan', 'verify', 'watch']);

export default adminContracts('research', {
  'research.run_start': operation({
    input: z.strictObject({
      /**
       * `scan`: what is new for one product type on one surface. `verify`: whether an item still holds. `watch`:
       * whether a dated change moved or happened.
       */
      kind: researchKindSchema,
      /** For a scan, both of them. */
      product_type: productTypeSchema.optional(),
      surface: knowledgeSurfaceSchema.optional(),
      /** For a verify and a watch. */
      knowledge_item_id: idSchema.optional(),
    }),
    output: z.strictObject({
      kind: researchKindSchema,
      /** What it reads about, in words. */
      about: z.string(),
      /** The run whose id the proposals of a scan name. Null for the others: their proposals name the item. */
      run_id: idSchema.nullable(),
      knowledge_item_id: idSchema.nullable(),
      queued_at: timestampSchema,
    }),
    show: { result: { screen: 'AdminKnowledge', params: {} } },
  }),
});
