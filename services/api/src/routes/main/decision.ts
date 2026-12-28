/** `decision`: what waits for a person, and what was decided without one. Chapter 28 section 4, 21 section 26. */
import contracts from '@superseo/api-contract/ops/main/decision';
import { mainRoutes } from '../../declare.ts';
import { pageOfDecisions, undo } from '../../domain/releases/index.ts';
import { mustBeThere } from '../../named.ts';

export default mainRoutes(contracts, {
  'decision.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      return pageOfDecisions(ctx, { ...input, product_id: input.product_id ?? ctx.productId ?? undefined });
    },
  },
  'decision.undo': { run: undo },
});
