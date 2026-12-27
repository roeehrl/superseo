/**
 * Looks for new conversations that a listening query asks for, one batch for each network, by its API, its feed or
 * the open web. Chapter 13 sections 4.1 and 5.1. Code leaves out what nobody would answer, and one run of the
 * Listener scores the rest. A network that cannot be read has its batch left out and its health shown, and one that
 * is paid by the read stops when the month's budget is spent.
 */
import { keepFound } from '@superseo/api/listening';
import { isConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { type AnyJob, defineJob, GiveUpError, type Later, later } from '../define.ts';
import { expireOld } from '../listening_jobs/expiring.ts';
import { isLost, skipBatch } from '../listening_jobs/failures.ts';
import { type Fetched, intervalOf, readPlace } from '../listening_jobs/places.ts';
import { endPoll, hour, minute, openPoll, type Poll } from '../listening_jobs/polls.ts';
import { handOver } from '../listening_jobs/scoring.ts';
import { isLater } from '../reading/index.ts';

const waitsAtMostMs = 24 * hour;
/** The rest of a batch that was larger than one reading is asked for so soon. */
const goesOnAfterMs = 10 * minute;

/** Reads the place and stores what is new. A `Later` where the provider names a time. */
async function readBatch(ctx: JobContext, poll: Poll): Promise<Later | undefined> {
  const { query, org_id } = poll;
  const began = ctx.clock.now();
  const next_at = new Date(began.getTime() + intervalOf(poll));
  const end = (more: Partial<Parameters<typeof endPoll>[3]>) =>
    ctx.inOrg(org_id, (call) => endPoll(call, query.id, 'search', { next_at, is_read: true, ...more }));
  let fetched: Fetched | Later;
  try {
    fetched = await readPlace(ctx, poll);
  } catch (error) {
    if (!isConnectorError(error)) throw error;
    if (isLost(error)) throw new GiveUpError(error.message);
    if (error.kind === 'budget_spent') {
      await end({ error: error.message });
      return undefined;
    }
    if (error.retry_at === null) {
      if (error.kind === 'rate_limited' || error.kind === 'quota_spent') {
        const at = new Date(began.getTime() + 10 * minute);
        await end({ next_at: at, is_read: false });
        return later(at, error.message);
      }
      throw error;
    }
    if (error.retry_at.getTime() - began.getTime() > waitsAtMostMs) throw new GiveUpError(error.message);
    // The row says it too, or the sweep of the next minute would ask the provider again.
    await end({ next_at: error.retry_at, is_read: false });
    return later(error.retry_at, error.message);
  }
  if (isLater(fetched)) {
    await end({ next_at: fetched.later, is_read: false });
    return fetched;
  }
  if ('missing' in fetched) {
    await end({ error: fetched.missing });
    return undefined;
  }
  const { found, are_extracts, reads, cost_micros, left, is_cut, feed } = fetched;
  const more = poll.part.more;
  // The feed was only now found, and a site with one is read more often.
  const after =
    left === null ? intervalOf({ ...poll, part: { ...poll.part, feed: feed ?? null } }) : goesOnAfterMs;
  await ctx.inOrg(org_id, async (call) => {
    const kept = await keepFound(call, query, found);
    if (are_extracts) {
      // What a search shows of a page is no conversation yet: each is read whole.
      for (const opportunity_id of kept) {
        await call.trx
          .updateTable('opportunities')
          .set({ extract: '' })
          .where('org_id', '=', org_id)
          .where('id', '=', opportunity_id)
          .execute();
        await call.enqueue({
          kind: 'listen.conversation',
          payload: { opportunity_id },
          key: `listen.conversation:${opportunity_id}`,
        });
      }
    }
    await endPoll(call, query.id, 'search', {
      next_at: new Date(began.getTime() + after),
      ...(left === null
        ? { since: more === null ? began : new Date(more.began), more: null }
        : { more: { since: left.since, began: more?.began ?? began.toISOString(), left: left.calls } }),
      ...(is_cut ? { cut_at: began } : {}),
      ...(feed === undefined ? {} : { feed }),
      error: null,
      is_read: true,
      reads,
      cost_micros,
    });
  });
  if (is_cut) ctx.log.info({ listening_query_id: query.id }, 'A batch was cut at the limit of its network');
  return undefined;
}

export default defineJob({
  kind: 'listen.search',
  payload: z.object({ org_id: z.uuid(), listening_query_id: z.uuid() }),
  async run(ctx, payload) {
    const { org_id, listening_query_id } = payload;
    const poll = await openPoll(ctx, payload, 'search');
    if (poll === null) return undefined;
    const { query } = poll;
    await expireOld(ctx, org_id, query.product_id);
    if (poll.is_due) {
      if (poll.is_shut || !['api', 'browser'].includes(poll.route)) {
        const next_at = new Date(ctx.clock.now().getTime() + intervalOf(poll));
        await ctx.inOrg(org_id, (call) => endPoll(call, query.id, 'search', { next_at, is_read: false }));
        return undefined;
      }
      const waits = await readBatch(ctx, poll);
      if (waits !== undefined) return waits;
    }
    if (poll.is_shut || (poll.route === 'browser' && query.network !== 'reddit')) return undefined;
    const handed = await handOver(ctx, {
      org_id,
      product_id: query.product_id,
      of: { listening_query_id },
    });
    if ('waits' in handed) return handed.waits;
    if ('refused' in handed) {
      ctx.log.info({ listening_query_id, why: handed.refused }, 'What was found waits for its score');
      return later(new Date(ctx.clock.now().getTime() + hour), handed.refused);
    }
    return undefined;
  },
  gaveUp: (ctx, payload, error) => skipBatch(ctx, payload, 'search', intervalOf, error),
}) satisfies AnyJob;
