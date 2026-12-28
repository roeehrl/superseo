/**
 * The replies under a placement, for 14 days. Chapter 13 section 5.10. Each is a row of `opportunities` with the
 * origin `reply`, and its words are text from outside. What it asks for is sorted in `sort.ts`.
 */

import { actOf, follow } from '@superseo/api/domain/release/desk';
import { cancelAbout } from '@superseo/api/domain/release/requests';
import { holdFollowers } from '@superseo/api/domain/tasks_drafts/let-go';
import { readAddress } from '@superseo/api/domain/venues/conversation';
import { keepReplies } from '@superseo/api/placements';
import { isConnectorError } from '@superseo/connectors';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { asksOf } from '../github_jobs/reading.ts';
import { isLater } from '../reading/session.ts';
import type { PlacementOf } from './check.ts';
import { isBy, type Post, readerFor, type ThreadRead } from './networks.ts';
import { sortReplies } from './sort.ts';
import { readThreadPage } from './thread-page.ts';

const hour = 3_600_000;
/** From then on it is read once a day, and whole. */
const quickFor = 24 * hour;

/** Bluesky and X give each reply an address of its own. Elsewhere the address is that of the thread. */
function keyOf(network: string, reply: Post): string {
  if ((network === 'bluesky' || network === 'x') && reply.url !== null) {
    try {
      return readAddress(reply.url).key;
    } catch {
      // The reference of the network tells it apart as well.
    }
  }
  return `${network}:reply:${reply.ref}`;
}

type Under = NonNullable<Awaited<ReturnType<typeof placementOf>>>;
const placementOf = (ctx: JobContext, { org_id, placement_id }: PlacementOf) =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const row = await trx
      .selectFrom('placements')
      .innerJoin('venues', 'venues.id', 'placements.venue_id')
      .leftJoin('accounts', 'accounts.id', 'placements.account_id')
      .leftJoin('draft_versions', 'draft_versions.id', 'placements.draft_version_id')
      .select([
        'placements.id',
        'placements.product_id',
        'placements.account_id',
        'placements.venue_id',
        'placements.url',
        'placements.provider_ref',
        'placements.posted_at',
        'placements.replies_until',
        'placements.replies_checked_at',
        'placements.is_shared_url',
        'placements.pr_state',
        'placements.live_text',
        'draft_versions.body as approved',
        'venues.network',
        'venues.stale_after_hours',
        'accounts.handle',
      ])
      .where('placements.org_id', '=', org_id)
      .where('placements.id', '=', placement_id)
      .where('placements.state', 'in', ['recorded', 'live'])
      .executeTakeFirst();
    if (row === undefined || row.product_id === null) return null;
    if (row.replies_until !== null && row.replies_until <= ctx.now) return null;
    const known = await trx
      .selectFrom('opportunities')
      .select(['id', 'conversation_key as key', 'url', 'state'])
      .where('org_id', '=', org_id)
      .where('placement_id', '=', placement_id)
      .where('origin', '=', 'reply')
      .execute();
    const reader = await readerFor(trx, org_id, row.network, row.account_id);
    return { ...row, product_id: row.product_id, known, reader };
  });

/** The numbers of X grow with time, so the greatest is the newest. */
const newestOf = (urls: readonly string[]): string | null =>
  urls
    .flatMap((url) => /\/status\/(\d+)/.exec(url)?.[1] ?? [])
    .toSorted((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))
    .at(-1) ?? null;

const checked = (ctx: JobContext, { org_id, placement_id }: PlacementOf) =>
  ctx.inOrg(org_id, ({ trx, clock }) =>
    trx
      .updateTable('placements')
      .set({ replies_checked_at: clock.now() })
      .where('org_id', '=', org_id)
      .where('id', '=', placement_id)
      .execute(),
  );

async function keep(ctx: JobContext, org_id: string, under: Under, replies: readonly Post[]): Promise<void> {
  await ctx.inOrg(org_id, async (call) => {
    const { trx, clock } = call;
    const now = clock.now();
    const added = await keepReplies(
      { trx, orgId: org_id, now },
      {
        id: under.id,
        product_id: under.product_id,
        venue_id: under.venue_id,
        url: under.url,
        stale_after_hours: under.stale_after_hours,
      },
      replies.map((reply) => ({
        key: keyOf(under.network, reply),
        url: reply.url,
        text: [reply.title, reply.text].filter((part) => part !== '').join('\n\n'),
        author_handle: reply.author?.handle ?? null,
        language: reply.language,
        posted_at: reply.posted_at === null ? null : new Date(reply.posted_at),
      })),
    );
    for (const id of added) {
      await call.emit({
        name: 'opportunity.found',
        record: { kind: 'opportunity', id },
        product_id: under.product_id,
        state_after: 'new',
      });
    }
    for (const reply of replies) {
      // Listening found it first, as a conversation of somebody else. It is an answer to us.
      await trx
        .updateTable('opportunities')
        .set({ origin: 'reply', placement_id: under.id, kind: null })
        .where('org_id', '=', org_id)
        .where('product_id', '=', under.product_id)
        .where('conversation_key', '=', keyOf(under.network, reply))
        .where('origin', '=', 'found')
        .where('state', '=', 'new')
        .execute();
    }
  });
}

const reason = 'The reply was taken away';
const openTasks = ['scheduled', 'preparing', 'needs_person', 'held'] as const;

/** Nobody can answer it any more. An answer that is on its way at this moment is left alone. */
async function takeAway(ctx: JobContext, org_id: string, id: string): Promise<void> {
  await ctx.inOrg(org_id, async (inner) => {
    const call = { ...inner, orgId: org_id };
    const { rows } = await sql<{ state: string }>`
      select state from opportunities where org_id = ${org_id} and id = ${id} for update`.execute(call.trx);
    const state = rows[0]?.state;
    if (state !== 'new' && state !== 'queued') return;
    const task = await call.trx
      .selectFrom('tasks')
      .select(['id', 'state'])
      .where('org_id', '=', org_id)
      .where('opportunity_id', '=', id)
      .where('state', 'in', [...openTasks, 'sending'])
      .forUpdate()
      .executeTakeFirst();
    if (task?.state === 'sending') return;
    if (task !== undefined) {
      await cancelAbout(actOf(call), { task_id: task.id }, { reason });
      await follow(actOf(call), 'tasks', task.id, {
        from: openTasks,
        to: 'cancelled',
        set: { cancel_reason: reason },
        event: 'task.cancelled',
        params: { reason },
      });
      await holdFollowers(actOf(call), [task.id]);
    }
    await ctx.ports.machines.transition(call, { table: 'opportunities', id, to: 'expired' });
  });
}

/** Null: the network gives no thread here, and its page may. `gone`: there is none. */
async function askNetwork(
  ctx: JobContext,
  org_id: string,
  under: Under,
): Promise<ThreadRead | 'gone' | null> {
  const { reader, url, provider_ref, handle, known } = under;
  if (reader === null) return null;
  const isQuick = ctx.now.getTime() - under.posted_at.getTime() < quickFor;
  const { is_own } = reader;
  try {
    return (
      (await reader.network.thread?.(
        { ...asksOf(ctx, org_id, reader), url, provider_ref, handle, is_own },
        isQuick ? newestOf(known.map((one) => one.url)) : null,
      )) ?? null
    );
  } catch (error) {
    if (!isConnectorError(error) || (error.kind !== 'not_found' && error.kind !== 'invalid')) throw error;
    // What the network refuses to this address it may still show to everybody.
    if (error.kind === 'invalid') return null;
    // Whether the post is gone is the check's to say, which looks twice.
    await ctx.inOrg(org_id, (call) =>
      call.enqueue({
        kind: 'placement.check_live',
        payload: { placement_id: under.id },
        key: `placement.check_live:${under.id}`,
      }),
    );
    return 'gone';
  }
}

export async function readReplies(ctx: JobContext, of: PlacementOf): Promise<Later | undefined> {
  const { org_id, placement_id } = of;
  const under = await placementOf(ctx, of);
  if (under === null) return undefined;
  const asked = await askNetwork(ctx, org_id, under);
  const thread = asked === null ? await readThreadPage(ctx, org_id, under) : asked;
  if (isLater(thread)) return thread;
  if (thread === null || thread === 'gone') {
    ctx.log.info({ placement_id, network: under.network }, 'Nobody can read the replies there');
    await checked(ctx, of);
    if (thread === null) return sortReplies(ctx, { org_id, placement_id, answered: [] });
    return undefined;
  }
  const isOurs = ({ author }: Post) => under.handle !== null && isBy(author, under.handle);
  const theirs = thread.replies.filter((reply) => reply.author !== null && !reply.is_bot && !isOurs(reply));
  await keep(ctx, org_id, under, theirs);
  const keys = new Set(theirs.map((reply) => keyOf(under.network, reply)));
  if (thread.is_whole) {
    // Re-read after `keep`: a reply that was stored by its words alone (`seen:`) has the network's key now.
    const current = await ctx.inOrg(org_id, ({ trx }) =>
      trx
        .selectFrom('opportunities')
        .select(['id', 'conversation_key as key', 'state'])
        .where('org_id', '=', org_id)
        .where('placement_id', '=', placement_id)
        .where('origin', '=', 'reply')
        .where('state', 'in', ['new', 'queued'])
        .execute(),
    );
    for (const one of current) {
      if (!keys.has(one.key)) await takeAway(ctx, org_id, one.id);
    }
  }
  await checked(ctx, of);
  // What the maker answered already needs no task.
  const answered = new Set(thread.replies.filter(isOurs).flatMap((reply) => reply.in_reply_to ?? []));
  const done = theirs.filter(({ ref }) => answered.has(ref)).map((reply) => keyOf(under.network, reply));
  return sortReplies(ctx, { org_id, placement_id, answered: done });
}

/** The next reading is the one of the schedule, and not one for each round of it. */
export const repliesGaveUp = async (ctx: JobContext, of: PlacementOf): Promise<void> => {
  await checked(ctx, of);
};
