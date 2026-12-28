/**
 * Reads one conversation and has it scored: one that a member added, or one that was found with an address and few
 * words. Chapter 13 sections 4.1 and 5.1, chapter 21 section 25.1. Where a member pasted the words, nothing is read.
 * One that cannot be read keeps no score, and a person can still queue or dismiss it. What a search found by a few
 * words is held against the filter once more when its page was read, and ends there before a model reads it.
 */
import { actOf } from '@superseo/api/domain/release/desk';
import { releaseFollowers } from '@superseo/api/domain/tasks_drafts/let-go';
import { freshnessAt, languageOf, leavesOut } from '@superseo/api/listening';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { type AnyJob, defineJob, later } from '../define.ts';
import { asksOf, orWait } from '../github_jobs/reading.ts';
import { readConversation } from '../listening_jobs/conversation.ts';
import { hour } from '../listening_jobs/polls.ts';
import { handOver } from '../listening_jobs/scoring.ts';
import { networks, readerFor } from '../placements_jobs/networks.ts';
import { isLater } from '../reading/index.ts';

/** So long a conversation waits for a budget that is used up. */
const waitsMostMs = 7 * 24 * hour;

const normalizeHandle = (handle: string): string => handle.trim().replace(/^@/, '').toLowerCase();

/**
 * Checks a live thread for an unreported reply posted by a `post_by_hand` task's account before leaving the task
 * `not_posted` (13 §5.7). Also runs when `task_by_hand_stale` enqueues `listen.conversation` on an already-scored
 * opportunity so late-found live posts are still recorded as placements.
 */
export async function checkAccountReplyInThread(
  ctx: JobContext,
  org_id: string,
  opportunity_id: string,
): Promise<boolean> {
  const candidate = await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('tasks as t')
      .innerJoin('opportunities as o', (join) =>
        join.onRef('o.org_id', '=', 't.org_id').onRef('o.id', '=', 't.opportunity_id'),
      )
      .innerJoin('venues as v', 'v.id', 'o.venue_id')
      .innerJoin('accounts as a', (join) =>
        join.onRef('a.org_id', '=', 't.org_id').onRef('a.id', '=', 't.account_id'),
      )
      .select([
        't.id as task_id',
        't.state as task_state',
        't.product_id',
        't.campaign_id',
        'o.venue_id',
        't.account_id',
        'a.handle',
        'o.url',
        'v.network',
      ])
      .where('t.org_id', '=', org_id)
      .where('t.opportunity_id', '=', opportunity_id)
      .where('t.queue_group', '=', 'post_by_hand')
      .where('t.account_id', 'is not', null)
      .where((eb) =>
        eb.or([
          eb('t.state', '=', 'needs_person'),
          eb.and([
            eb('t.state', '=', 'not_posted'),
            eb('t.not_posted_reason', '=', 'Nobody posted it before the conversation went stale'),
          ]),
        ]),
      )
      .orderBy('t.created_at', 'desc')
      .limit(1)
      .executeTakeFirst(),
  );
  if (candidate === undefined || candidate.account_id === null || candidate.handle.trim() === '') {
    return false;
  }
  const reader = await ctx.inOrg(org_id, ({ trx }) =>
    readerFor(trx, org_id, candidate.network, candidate.account_id),
  );
  if (reader === null || reader.network.thread === undefined) return false;
  const { ask } = asksOf(ctx, org_id, { provider: reader.provider, connection_id: reader.connection_id });
  const wanted = normalizeHandle(candidate.handle);
  let found: { url: string; provider_ref: string | null } | null = null;
  await orWait(ctx, async () => {
    const read = await reader.network.thread?.(
      { ask, url: candidate.url, provider_ref: null, handle: candidate.handle, is_own: reader.is_own },
      null,
    );
    const match = read?.replies.find(
      (reply) => !reply.is_hidden && reply.author?.names.some((name) => normalizeHandle(name) === wanted),
    );
    if (match !== undefined) {
      found = { url: match.url ?? candidate.url, provider_ref: match.ref };
    }
    return undefined;
  });
  const matched = found as { url: string; provider_ref: string | null } | null;
  if (matched === null) return false;
  await ctx.inOrg(org_id, async (call) => {
    const now = call.clock.now();
    const placed = await call.trx
      .insertInto('placements')
      .values({
        org_id,
        product_id: candidate.product_id,
        campaign_id: candidate.campaign_id,
        task_id: candidate.task_id,
        venue_id: candidate.venue_id,
        account_id: candidate.account_id,
        route: 'by_hand',
        url: matched.url,
        provider_ref: matched.provider_ref,
        state: 'live',
        verified_by: 'listener',
        live_verified_at: now,
        posted_by_kind: 'person',
        posted_at: now,
      })
      .onConflict((oc) => oc.columns(['org_id', 'url']).where('is_shared_url', '=', false).doNothing())
      .returning('id')
      .executeTakeFirst();
    if (placed !== undefined) {
      await ctx.ports.machines.created(call, {
        table: 'placements',
        id: placed.id,
        state: 'live',
        product_id: candidate.product_id,
      });
    }
    if (candidate.task_state === 'needs_person') {
      await ctx.ports.machines.transition(call, {
        table: 'tasks',
        id: candidate.task_id,
        from: ['needs_person'],
        to: 'done',
      });
    } else if (candidate.task_state === 'not_posted') {
      await call.trx
        .updateTable('tasks')
        .set({ state: 'done', not_posted_reason: null })
        .where('org_id', '=', org_id)
        .where('id', '=', candidate.task_id)
        .where('state', '=', 'not_posted')
        .execute();
      await call.emit({
        name: 'task.done',
        record: { kind: 'task', id: candidate.task_id },
        product_id: candidate.product_id,
        state_before: 'not_posted',
        state_after: 'done',
      });
    }
    await releaseFollowers(actOf(call), [candidate.task_id]);
  });
  ctx.log.info(
    { opportunity_id, task_id: candidate.task_id, url: matched.url },
    'Detected a live reply posted by the account in the thread',
  );
  return true;
}

export default defineJob({
  kind: 'listen.conversation',
  payload: z.object({ org_id: z.uuid(), opportunity_id: z.uuid() }),
  async run(ctx, { org_id, opportunity_id }) {
    const row = await ctx.inOrg(org_id, ({ trx }) =>
      trx
        .selectFrom('opportunities as o')
        .innerJoin('venues as v', 'v.id', 'o.venue_id')
        .leftJoin('product_venues as tie', (join) =>
          join
            .onRef('tie.org_id', '=', 'o.org_id')
            .onRef('tie.product_id', '=', 'o.product_id')
            .onRef('tie.venue_id', '=', 'o.venue_id'),
        )
        .leftJoin('listening_queries as q', (join) =>
          join.onRef('q.org_id', '=', 'o.org_id').onRef('q.id', '=', 'o.listening_query_id'),
        )
        .selectAll('o')
        .select(['q.language as wanted_language', 'v.network', 'v.stale_after_hours', 'tie.account_id'])
        .where('o.org_id', '=', org_id)
        .where('o.id', '=', opportunity_id)
        .executeTakeFirst(),
    );
    // Somebody queued or dismissed it, or a run scores it already; still check live replies for stale by-hand tasks.
    if (row === undefined || row.state !== 'new' || row.scored_at !== null || row.scored_run_id !== null) {
      if (row !== undefined && networks[row.network] !== undefined) {
        await checkAccountReplyInThread(ctx, org_id, opportunity_id);
      }
      return undefined;
    }
    const now = ctx.clock.now();
    // Where nobody says when it was written, its window begins when it was seen, so that it does end.
    const staleAfter = (posted_at: Date | null) =>
      new Date((posted_at ?? row.seen_at).getTime() + row.stale_after_hours * hour);
    let whyOver: string | null = null;
    let read = {
      title: row.title,
      text: row.extract,
      author: row.author_handle,
      posted_at: row.posted_at,
      language: row.language,
    };
    if (row.extract === '') {
      const { id, product_id, venue_id, network, url, account_id } = row;
      const thread = await readConversation(ctx, {
        id,
        org_id,
        product_id,
        venue_id,
        network,
        url,
        account_id,
      });
      if (isLater(thread)) return thread;
      if ('unread' in thread) {
        ctx.log.info({ opportunity_id, why: thread.unread }, 'A conversation stays without a score');
        await ctx.inOrg(org_id, ({ trx }) =>
          trx
            .updateTable('opportunities')
            .set({ stale_at: staleAfter(row.posted_at) })
            .where('org_id', '=', org_id)
            .where('id', '=', opportunity_id)
            .where('stale_at', 'is', null)
            .execute(),
        );
        return undefined;
      }
      read = {
        title: row.title === '' ? thread.title.slice(0, 500) : row.title,
        text: thread.text,
        author: row.author_handle ?? thread.author[0] ?? null,
        posted_at: row.posted_at ?? thread.posted_at,
        // The language of the row is that of the query, as long as nobody had read the page.
        language: thread.language ?? row.language,
      };
      if (row.origin === 'found') {
        const whyNot = await ctx.inOrg(org_id, (call) =>
          leavesOut(call, { network, language: row.wanted_language }),
        );
        whyOver = whyNot({
          title: read.title,
          text: thread.text,
          author: [...(row.author_handle === null ? [] : [row.author_handle]), ...thread.author],
          language: thread.language,
          is_closed: thread.is_closed,
        });
      }
    }
    // No clock of another server puts a post into our future.
    const posted_at = read.posted_at === null || read.posted_at <= now ? read.posted_at : now;
    const from = posted_at ?? row.seen_at;
    const stale_at = staleAfter(posted_at);
    if (row.origin === 'found' && stale_at <= now) whyOver ??= 'It is too old to be answered.';
    const isOver = await ctx.inOrg(org_id, async (call) => {
      await call.trx
        .updateTable('opportunities')
        .set({
          title: read.title,
          extract: read.text,
          author_handle: read.author,
          language: languageOf(read),
          posted_at,
          stale_at,
          freshness: freshnessAt(from, stale_at, now),
          // On a repository of the product it is answered as an issue (12 section 5.5).
          ...(row.origin === 'own' && row.kind === null ? { kind: 'issue' } : {}),
        })
        .where('org_id', '=', org_id)
        .where('id', '=', opportunity_id)
        .where('state', '=', 'new')
        .execute();
      // One that a member added is scored all the same, and says that it is old.
      if (whyOver === null) return false;
      const { state } = await call.trx
        .selectFrom('opportunities')
        .select('state')
        .where('org_id', '=', org_id)
        .where('id', '=', opportunity_id)
        .forUpdate()
        .executeTakeFirstOrThrow();
      if (state === 'new') {
        await ctx.ports.machines.transition(call, {
          table: 'opportunities',
          id: opportunity_id,
          to: 'expired',
        });
      }
      return true;
    });
    if (isOver) {
      ctx.log.info({ opportunity_id, why: whyOver }, 'A conversation is over before it was scored');
      return undefined;
    }
    const handed = await handOver(ctx, { org_id, product_id: row.product_id, of: { opportunity_id } });
    if ('waits' in handed) return handed.waits;
    if ('refused' in handed) {
      if (now.getTime() - row.seen_at.getTime() < waitsMostMs)
        return later(new Date(now.getTime() + hour), handed.refused);
      ctx.log.info({ opportunity_id, why: handed.refused }, 'A conversation stays without a score');
    }
    return undefined;
  },
}) satisfies AnyJob;
