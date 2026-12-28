/** The webhooks: the list, adding or changing one, resuming and removing. Chapter 01 section 8, chapter 25 section 3.9. */

import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/event';
import { mainPart } from '../../../declare.ts';
import {
  findWebhook,
  hostOf,
  missedAfterOf,
  showWebhook,
  showWebhooks,
  webhookEventProblem,
} from '../../../domain/connected_events/index.ts';
import { makeSigningSecret, newestNumber, webhookAddressProblem } from '../../../hub/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

interface Wanted {
  readonly url: string;
  readonly events: readonly string[];
}

/** The address as it is stored, and each event once. Refuses what no webhook can have. */
function checkWanted(input: Wanted): { url: string; events: string[] } {
  const problem = webhookAddressProblem(input.url);
  if (problem !== null) throw refuse.invalid('url', problem);
  const events = [...new Set(input.events)];
  for (const event of events) {
    const wrong = webhookEventProblem(event);
    if (wrong !== null) throw refuse.invalid('events', wrong);
  }
  return { url: input.url, events };
}

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((value) => b.includes(value));

export default mainPart(contracts, {
  'event.webhook_list': {
    async run(ctx, input) {
      let query = ctx.trx.selectFrom('webhooks').selectAll().where('org_id', '=', ctx.orgId);
      if (input.states !== undefined) query = query.where('state', 'in', input.states);
      const rows = await query
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return { ...page, items: await showWebhooks(ctx, page.items) };
    },
  },

  'event.webhook_save': {
    async would(ctx, input) {
      const { url, events } = checkWanted(input);
      const goes = `Each event of ${events.join(', ')} would leave the platform for ${hostOf(url)}, with ids, names, dates and counts and never content.`;
      if (input.webhook_id === undefined) {
        return { what: `${goes} The signing secret would be shown once.` };
      }
      const before = await findWebhook(ctx, input.webhook_id);
      const secret = input.new_secret
        ? ' A new signing secret would be shown once, and the one before would end at once.'
        : '';
      const paused =
        before.state === 'paused' ? ' It is paused, and nothing is sent until it is resumed.' : '';
      return { what: `${goes}${secret}${paused}` };
    },

    async run(ctx, input) {
      const { trx, orgId, who } = ctx;
      const { url, events } = checkWanted(input);

      if (input.webhook_id === undefined) {
        const id = ctx.ids.next();
        const made = await makeSigningSecret(ctx.port, ctx.secrets, who.membership_id);
        await trx
          .insertInto('webhooks')
          .values({
            id,
            org_id: orgId,
            url,
            events,
            secret_id: made.id,
            state: 'active',
            // It gets what happens from now on, and nothing from before it was there.
            sends_after_number: await newestNumber(trx, orgId),
            made_by: who.membership_id,
            made_via_login_id: who.login_id,
          })
          .execute();
        await ctx.created({ table: 'webhooks', id, state: 'active' });
        ctx.record({ kind: 'webhook', id, name: hostOf(url) });
        return { webhook: await showWebhook(ctx, id), signing_secret: made.secret };
      }

      const before = await findWebhook(ctx, input.webhook_id, true);
      const isSame = before.url === url && sameList(before.events, events);
      if (isSame && !input.new_secret) {
        ctx.unchanged();
        return { webhook: await showWebhook(ctx, before.id) };
      }
      const made = input.new_secret
        ? await makeSigningSecret(ctx.port, ctx.secrets, who.membership_id)
        : null;
      // The state stays: only `event.webhook_resume` transitions a failing or paused webhook back to active.
      await trx
        .updateTable('webhooks')
        .set({ url, events, ...(made === null ? {} : { secret_id: made.id }) })
        .where('org_id', '=', orgId)
        .where('id', '=', before.id)
        .execute();
      if (made !== null && before.secret_id !== null) {
        await trx
          .deleteFrom('connection_secrets')
          .where('org_id', '=', orgId)
          .where('id', '=', before.secret_id)
          .execute();
      }
      ctx.record({ kind: 'webhook', id: before.id, name: hostOf(url) });
      return {
        webhook: await showWebhook(ctx, before.id),
        ...(made === null ? {} : { signing_secret: made.secret }),
      };
    },
  },

  'event.webhook_resume': {
    async run(ctx, { webhook_id }) {
      const { trx, orgId } = ctx;
      const before = await findWebhook(ctx, webhook_id, true);
      const missedAfter = (await missedAfterOf(ctx, [before]))(before);
      if (before.state === 'active') {
        ctx.unchanged();
        return {
          webhook: await showWebhook(ctx, before.id),
          read_missed_after: missedAfter,
          sends_after: before.sends_after_number,
        };
      }
      // It goes on with the next event. A try of an older one that still waits finds nothing to send.
      const sendsAfter = await newestNumber(trx, orgId);
      await ctx.transition({
        table: 'webhooks',
        id: before.id,
        to: 'active',
        set: {
          failing_since: null,
          paused_at: null,
          sends_after_number: sendsAfter,
          missed_after_number: missedAfter < sendsAfter ? missedAfter : null,
        },
      });
      ctx.record({ kind: 'webhook', id: before.id, name: hostOf(before.url) });
      ctx.audit({ details: { read_missed_after: missedAfter, sends_after: sendsAfter } });
      return {
        webhook: await showWebhook(ctx, before.id),
        read_missed_after: missedAfter,
        sends_after: sendsAfter,
      };
    },
  },

  'event.webhook_remove': {
    async would(ctx, { webhook_id }) {
      const { url, events } = await findWebhook(ctx, webhook_id);
      return {
        what: `Nothing more would be sent to ${hostOf(url)}, which gets ${events.join(', ')} now. Its signing secret and the list of its deliveries would be deleted.`,
      };
    },

    async run(ctx, { webhook_id }) {
      const { trx, orgId } = ctx;
      const webhook = await findWebhook(ctx, webhook_id, true);
      // Its deliveries go with it.
      await trx.deleteFrom('webhooks').where('org_id', '=', orgId).where('id', '=', webhook.id).execute();
      if (webhook.secret_id !== null) {
        await trx
          .deleteFrom('connection_secrets')
          .where('org_id', '=', orgId)
          .where('id', '=', webhook.secret_id)
          .execute();
      }
      ctx.record({ kind: 'webhook', id: webhook.id, name: hostOf(webhook.url) });
      return { webhook_id: webhook.id, removed: true as const };
    },
  },
});
