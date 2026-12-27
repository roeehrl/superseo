/** `decision`: what waits for a person, and what was decided without one. Chapter 28 section 4, 21 section 26. */
import contracts from '@superseo/api-contract/ops/main/decision';
import { mainRoutes } from '../../declare.ts';
import { pageOfDecisions, undo } from '../../domain/releases/index.ts';

export default mainRoutes(contracts, {
  'decision.list': {
    run: (ctx, input) =>
      pageOfDecisions(ctx, { ...input, product_id: input.product_id ?? ctx.productId ?? undefined }),
  },
  'decision.undo': { run: undo },
});
