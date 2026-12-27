/** The tries to deliver events to webhooks, and a test of one address. Chapter 01 section 8, chapter 18b section 3.5. */

import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/event';
import { mainPart } from '../../../declare.ts';
import { findWebhook, hostOf, showDeliveries } from '../../../domain/connected_events/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

export default mainPart(contracts, {
  'event.webhook_test': {
    async run(ctx, { webhook_id }) {
      const webhook = await findWebhook(ctx, webhook_id);
      if (webhook.secret_id === null) {
        throw refuse.state(
          'without a signing secret',
          'Save it with `new_secret: true` first, since every delivery is signed.',
          'event.webhook_save',
        );
      }
      await ctx.enqueue({
        kind: 'webhook.deliver',
        payload: { webhook_id: webhook.id, event_number: null },
        // Pressed twice before it went out, it is one test.
        key: `webhook:${webhook.id}:test`,
      });
      ctx.record({ kind: 'webhook', id: webhook.id, name: hostOf(webhook.url) });
      return { webhook_id: webhook.id, asked_at: ctx.now };
    },
  },

  'event.webhook_delivery_list': {
    async run(ctx, input) {
      const { trx, orgId } = ctx;
      let query = trx.selectFrom('webhook_deliveries').selectAll().where('org_id', '=', orgId);
      if (input.webhook_id !== undefined) {
        const { id } = await findWebhook(ctx, input.webhook_id);
        query = query.where('webhook_id', '=', id);
      }
      if (input.states !== undefined) query = query.where('state', 'in', input.states);
      if (input.is_test !== undefined)
        query = query.where('event_number', input.is_test ? 'is' : 'is not', null);
      if (input.event_number !== undefined) query = query.where('event_number', '=', input.event_number);
      const rows = await query
        .where(isAfter('at', 'id', readCursor(input.cursor)))
        .orderBy('at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.at, row.id],
        (row) => row,
      );
      return { ...page, items: await showDeliveries(ctx, page.items) };
    },
  },
});
