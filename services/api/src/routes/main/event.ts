/** `event` of the main registry: The event cursor and webhooks */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/event';
import { mainRoutes } from '../../declare.ts';
import { eventNameProblem } from '../../domain/connected_events/index.ts';
import { missedText, newestNumber, readEvents, readerOf } from '../../hub/index.ts';
import { mustBeThere } from '../../named.ts';
import deliveries from './event/deliveries.ts';
import webhooks from './event/webhooks.ts';

export default mainRoutes(contracts, {
  'event.cursor_get': {
    async run(ctx) {
      return { cursor: await newestNumber(ctx.trx, ctx.orgId) };
    },
  },

  'event.list': {
    async run(ctx, { after, limit, names, records, product_id }) {
      await mustBeThere(ctx, { product_id });
      for (const name of names ?? []) {
        const wrong = eventNameProblem(name);
        if (wrong !== null) throw refuse.invalid('names', wrong);
      }
      const page = await readEvents(ctx.trx, readerOf(ctx.caller), ctx.now, {
        after,
        limit,
        ...(names === undefined ? {} : { names }),
        ...(records === undefined ? {} : { records }),
        ...(product_id === undefined ? {} : { productId: product_id }),
      });
      return { ...page, text: page.missed ? missedText : null };
    },
  },

  ...webhooks,
  ...deliveries,
});
