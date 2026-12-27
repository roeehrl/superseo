/**
 * Reads the spam rate that Google reports for the sending domain of a mailbox, once a day. Chapter 14 sections 4.4
 * and 12. An organization that did not connect Postmaster Tools, or a domain that Google reports nothing on, has no
 * figure, and that is normal.
 *
 * After the last try no figure is written, which reads as a day without one. The next day's run reads the same days.
 */
import { isConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import { addDays, isUsable, localTime } from '../api.ts';
import type { JobContext } from '../context.ts';
import { defineJob, GiveUpError, later } from '../define.ts';
import { judgeSpamRate, type SpamDay, writeSpamRates } from '../mailbox_reading_jobs/index.ts';
import { contextFor } from '../operation-context.ts';

/** Google reports a day some days later, and a run may have failed since. */
const readsDays = 14;

const answerShape = z.object({
  state: z.enum(['reported', 'nothing_reported', 'no_access']),
  days: z.array(z.object({ day: z.iso.date(), spam_rate: z.number().min(0).max(1) })),
});
const waits: readonly string[] = ['rate_limited', 'quota_spent', 'paused', 'connector_off'];
const ends: readonly string[] = ['connection_lost', 'not_connected', 'forbidden'];

/** The mailbox's domain, and the connections of the organization that may know it. */
const find = (ctx: JobContext, { org_id, mailbox_id }: { org_id: string; mailbox_id: string }) =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const mailbox = await trx
      .selectFrom('mailboxes')
      .select(['domain', 'is_free_address'])
      .where('org_id', '=', org_id)
      .where('id', '=', mailbox_id)
      .where('state', '<>', 'removed')
      .executeTakeFirst();
    // Nobody proves that gmail.com is theirs.
    if (mailbox === undefined || mailbox.is_free_address) return null;
    const connections = await trx
      .selectFrom('connections')
      .select(['id', 'state'])
      .where('org_id', '=', org_id)
      .where('provider', '=', 'google_postmaster')
      .orderBy('connected_at', 'desc')
      .orderBy('id')
      .execute();
    return {
      domain: mailbox.domain,
      ids: connections.filter(({ state }) => isUsable(state)).map(({ id }) => id),
    };
  });

export default defineJob({
  kind: 'collect.google_postmaster',
  payload: z.object({ org_id: z.uuid(), mailbox_id: z.uuid() }),
  async run(ctx, { org_id, mailbox_id }) {
    const found = await find(ctx, { org_id, mailbox_id });
    if (found === null) return undefined;
    const to = localTime(ctx.now, 'UTC').date;
    const args = { domain: found.domain, from: addDays(to, 1 - readsDays), to };
    let days: readonly SpamDay[] = [];
    for (const connection_id of found.ids) {
      try {
        const { answer } = await ctx.ports.connectors.host.read(org_id, {
          provider: 'google_postmaster',
          connection_id,
          method: 'spam_rate',
          args,
          keep_raw: true,
          signal: ctx.signal,
        });
        const read = answerShape.parse(answer);
        // Another account of the organization may have proved the domain.
        if (read.state === 'no_access') continue;
        days = read.days;
        break;
      } catch (error) {
        if (!isConnectorError(error)) throw error;
        const { kind, message, retry_at } = error;
        const now = ctx.clock.now().getTime();
        // The host asks twice, 5 minutes apart, before a credential counts as lost.
        if (kind === 'credential_refused') {
          const state = await ctx.inOrg(org_id, ({ trx }) =>
            trx.selectFrom('connections').select('state').where('id', '=', connection_id).executeTakeFirst(),
          );
          if (isUsable(state?.state ?? '')) return later(new Date(now + 5 * 60_000), message);
          throw new GiveUpError(message);
        }
        if (waits.includes(kind)) {
          return later(new Date(Math.max(retry_at?.getTime() ?? 0, now + 10 * 60_000)), message);
        }
        if (ends.includes(kind)) throw new GiveUpError(message);
        throw error;
      }
    }
    if (days.length === 0) return undefined;
    await ctx.inOrg(org_id, async (call) => {
      const context = contextFor(call, ctx);
      await judgeSpamRate(context, mailbox_id, await writeSpamRates(context, mailbox_id, days));
    });
    return undefined;
  },
});
