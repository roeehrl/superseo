/**
 * What became of a pull request that a person opened on a curated list. Chapter 12 sections 4.2 and 5.4, step 6.
 * Daily while it is open.
 *
 * Merged makes the placement `live` and the listing `listed`. Closed without a merge makes them `removed` and
 * `rejected`, with the maintainer's reason. A maintainer's comment becomes a task for the person. The words of the
 * list are text from outside: they stand as the evidence of the placement and as the reason of the listing.
 */

import { actOf, follow } from '@superseo/api/domain/release/desk';
import { raiseTask } from '@superseo/api/machines';
import type { PortCall } from '@superseo/api-contract/ports';
import { isConnectorError } from '@superseo/connectors';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { z } from 'zod';
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { defineJob, GiveUpError } from '../define.ts';
import { asksOf, orWait } from '../github_jobs/reading.ts';
import {
  byItsPeople,
  type Comment,
  newestWords,
  pullRequestAt,
  type Words,
  wholeShape,
} from '../github_jobs/threads.ts';

interface Payload {
  readonly org_id: string;
  readonly placement_id: string;
}

const wordsMost = 2_000;

/** The entry, while its pull request is open. What the platform opened itself is followed with its repository. */
const openEntry = (trx: Trx, { org_id, placement_id }: Payload) =>
  trx
    .selectFrom('placements')
    .innerJoin('venues', 'venues.id', 'placements.venue_id')
    .select([
      'placements.id',
      'placements.product_id',
      'placements.campaign_id',
      'placements.venue_id',
      'placements.url',
      'placements.evidence',
      'venues.name as list',
    ])
    .where('placements.org_id', '=', org_id)
    .where('placements.id', '=', placement_id)
    .where('placements.route', '=', 'by_hand')
    .where('placements.pr_state', '=', 'open')
    .forUpdate('placements')
    .executeTakeFirst();
type Entry = NonNullable<Awaited<ReturnType<typeof openEntry>>>;

/** The list is somebody else's, so any installation of the organization may read it. */
const anyConnection = (trx: Trx, orgId: string) =>
  trx
    .selectFrom('connections')
    .select('id')
    .where('org_id', '=', orgId)
    .where('provider', '=', 'github')
    .where('kind', '=', 'source')
    .where('state', 'in', ['healthy', 'degraded'])
    .orderBy('created_at')
    .orderBy('id')
    .limit(1)
    .executeTakeFirst();

const setPlacement = (call: PortCall<Trx>, id: string, values: Readonly<Record<string, unknown>>) =>
  call.trx
    .updateTable('placements')
    .set(values)
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .execute();

async function setListing(
  call: PortCall<Trx>,
  { product_id, venue_id }: Entry,
  to: 'listed' | 'rejected',
  set: Readonly<Record<string, unknown>>,
): Promise<void> {
  if (product_id === null) return;
  const listing = await call.trx
    .selectFrom('venue_listings')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('product_id', '=', product_id)
    .where('venue_id', '=', venue_id)
    .executeTakeFirst();
  if (listing === undefined) return;
  const checked_at = call.clock.now();
  await follow(actOf(call), 'venue_listings', listing.id, {
    from: ['submitted'],
    to,
    set: { ...set, checked_at },
  });
}

/** What stands as evidence of an entry: the newest thing that was read, and the newest words. */
const evidenceShape = z.object({ url: z.string(), passage: z.record(z.string(), z.unknown()).nullable() });
const evidenceBefore = (entry: Entry) => evidenceShape.safeParse(entry.evidence).data;

/**
 * `newest` is remembered by its address whether it has words or not: a review may have none of its own, and would be
 * news again on every day. Words that stand already stay until there are newer ones.
 */
const evidenceOf = (entry: Entry, newest: Comment | undefined, words: Words | null, now: Date) =>
  json({
    url: newest?.url ?? entry.url,
    run_id: null,
    passage:
      words === null
        ? ((evidenceBefore(entry)?.passage ?? null) as JsonObject | null)
        : {
            quote: words.text.slice(0, wordsMost),
            from: words.author ?? 'unknown',
            source: words.url,
            read_at: now.toISOString(),
          },
  });

/** Every task that this entry asked of the person, the newest first. */
const asksOfEntry = ({ trx, orgId }: PortCall<Trx>, { id }: Pick<Entry, 'id'>) =>
  trx
    .selectFrom('tasks')
    .select(['id', 'state', 'title', 'created_at'])
    .where('org_id', '=', orgId)
    .where('kind', '=', 'oss.list_submission')
    .where('record_kind', '=', 'placement')
    .where('record_id', '=', id)
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .execute();

const openStates = ['scheduled', 'preparing', 'needs_person', 'held'] as const;
const isOpen = ({ state }: { readonly state: string }): boolean => openStates.some((one) => one === state);

async function cancelAsk(call: PortCall<Trx>, id: string, reason: string): Promise<void> {
  await follow(actOf(call), 'tasks', id, {
    from: openStates,
    to: 'cancelled',
    set: { cancel_reason: reason },
    event: 'task.cancelled',
    params: { reason },
  });
}

/** Nobody has to answer on a pull request that is over. */
async function endAsks(call: PortCall<Trx>, entry: Entry, how: 'merged' | 'closed'): Promise<void> {
  for (const { id, state } of (await asksOfEntry(call, entry)).filter(isOpen)) {
    if (how === 'merged' && state === 'needs_person') {
      await follow(actOf(call), 'tasks', id, { from: ['needs_person'], to: 'done', event: 'task.done' });
    } else await cancelAsk(call, id, `The pull request was ${how}, so there is nothing to answer`);
  }
}

/** One task for an entry. What came since is said by the one that is open. */
async function ask(
  call: PortCall<Trx>,
  entry: Entry,
  { title, reason }: { readonly title: string; readonly reason: string },
): Promise<void> {
  const open = (await asksOfEntry(call, entry)).find(isOpen);
  if (open === undefined) {
    if (entry.product_id === null) return;
    await raiseTask(call, {
      product_id: entry.product_id,
      campaign_id: entry.campaign_id,
      kind: 'oss.list_submission',
      title,
      reason,
      record: { kind: 'placement', id: entry.id },
      minutes: 10,
    });
    return;
  }
  await call.trx
    .updateTable('tasks')
    .set({ title, reason, remind_at: null })
    .where('org_id', '=', call.orgId)
    .where('id', '=', open.id)
    .execute();
}

const changeTitle = (entry: Entry): string => `Change your entry on ${entry.list}`;
const unreadTitle = (entry: Entry): string => `Look at your entry on ${entry.list} yourself`;

/** GitHub cannot be asked, so the person is told once that the entry is not followed here. */
async function sayUnread(ctx: JobContext, payload: Payload, number: number): Promise<void> {
  await ctx.inOrg(payload.org_id, async (call) => {
    const entry = await openEntry(call.trx, payload);
    if (entry === undefined) return;
    const before = await asksOfEntry(call, entry);
    if (before.some((task) => isOpen(task) || task.title === unreadTitle(entry))) return;
    await ask(call, entry, {
      title: unreadTitle(entry),
      reason: `No working connection of GitHub reads pull request ${number}, so nobody sees here what its maintainers answer. Connect the GitHub App, or look at the pull request yourself.`,
    });
  });
}

async function close(
  call: PortCall<Trx>,
  entry: Entry,
  said: readonly Comment[],
  why: string,
): Promise<void> {
  const now = call.clock.now();
  const words = newestWords(said, said);
  await setPlacement(call, entry.id, {
    pr_state: 'closed',
    pr_close_at: null,
    last_checked_at: now,
    evidence: evidenceOf(entry, said.at(-1), words, now),
  });
  await follow(actOf(call), 'placements', entry.id, {
    from: ['recorded', 'live', 'not_found'],
    to: 'removed',
    set: { removed_reason: why, removed_by_whom: 'The maintainer of the list' },
    event: 'placement.removed',
  });
  await setListing(call, entry, 'rejected', { state_reason: words?.text.slice(0, wordsMost) ?? why });
  await endAsks(call, entry, 'closed');
}

async function read(ctx: JobContext, payload: Payload) {
  const { org_id } = payload;
  const found = await ctx.inOrg(org_id, async ({ trx }) => {
    const entry = await openEntry(trx, payload);
    return entry === undefined ? null : { entry, connection: await anyConnection(trx, org_id) };
  });
  if (found === null) return undefined;
  const at = pullRequestAt(found.entry.url);
  if (at === null) throw new GiveUpError('The address of the placement is no pull request on GitHub');
  const { connection } = found;
  let whole: z.infer<typeof wholeShape>;
  try {
    // A list is public. Without a connection it is asked for as the provider's own, which may refuse that.
    const list = asksOf(ctx, org_id, {
      provider: 'github',
      connection_id: connection?.id ?? null,
      keep_raw: false,
    });
    whole = await list.ask('issue', at, wholeShape);
  } catch (error) {
    if (connection !== undefined || !isConnectorError(error, 'not_connected')) throw error;
    await sayUnread(ctx, payload, at.number);
    return undefined;
  }
  if (whole === null) throw new UnreadableError(gone);
  const { thread } = whole;
  const said = byItsPeople(whole.comments).filter(({ author }) => author !== thread.author);

  await ctx.inOrg(org_id, async (call) => {
    // Another run may have closed it while GitHub answered.
    const entry = await openEntry(call.trx, payload);
    if (entry === undefined) return;
    const now = call.clock.now();
    if (thread.state === 'merged') {
      await setPlacement(call, entry.id, {
        pr_state: 'merged',
        pr_close_at: null,
        last_checked_at: now,
        evidence: evidenceOf(entry, said.at(-1), newestWords(said, said), now),
      });
      await follow(actOf(call), 'placements', entry.id, {
        from: ['recorded', 'not_found'],
        to: 'live',
        set: { verified_by: 'api', live_verified_at: now },
        event: 'placement.live',
      });
      await setListing(call, entry, 'listed', {
        state_reason: null,
        url: `https://github.com/${at.repository}`,
      });
      await endAsks(call, entry, 'merged');
      return;
    }
    if (thread.state === 'closed') {
      await close(call, entry, said, 'It was closed without a merge.');
      return;
    }
    // What stands as evidence was read before, and what the person answered since asks for nothing. A check that a
    // person made may have put something else there: what was asked of them says then how far the reading came.
    const seen = said.find(({ url }) => url === evidenceBefore(entry)?.url);
    const asks = await asksOfEntry(call, entry);
    const open = asks.find(isOpen);
    const asked = seen === undefined ? asks.find(({ title }) => title !== unreadTitle(entry)) : undefined;
    const from = Math.max(
      0,
      asked?.created_at.getTime() ?? 0,
      ...[seen, ...whole.comments.filter(({ author }) => author === thread.author)].map((one) =>
        one === undefined ? 0 : Date.parse(one.created_at),
      ),
    );
    const news = said.filter(({ created_at }) => Date.parse(created_at) > from);
    const newest = news.at(-1);
    const words = newestWords(news, said);
    await setPlacement(call, entry.id, {
      last_checked_at: now,
      ...(newest === undefined ? {} : { evidence: evidenceOf(entry, newest, words, now) }),
    });
    // The last word of the maintainers counts: an approval takes back what was asked for before it.
    const decision = news.findLast((one) => one.decision !== null && one.decision !== 'commented')?.decision;
    const isChange = decision === 'changes_requested';
    // An approval without a word asks for nothing.
    if (!isChange && words === null) {
      if (open?.title === unreadTitle(entry)) await cancelAsk(call, open.id, 'The entry is followed again');
      return;
    }
    const stillChange = isChange || (decision === undefined && open?.title === changeTitle(entry));
    const what = stillChange ? 'A maintainer asks for a change of' : 'A maintainer wrote on';
    const where = words === null ? 'They left no words with it' : 'Their words stand with the placement';
    await ask(call, entry, {
      title: stillChange ? changeTitle(entry) : `Answer the maintainer of ${entry.list}`,
      reason: `${what} pull request ${at.number}. ${where}. Only you can answer, from your own account.`,
    });
  });
  return undefined;
}

const gone = 'GitHub does not show this pull request any more';

export default defineJob<Payload>({
  kind: 'collect.list_pull_request',
  payload: z.object({ org_id: z.uuid(), placement_id: z.uuid() }),
  run: (ctx, payload) => orWait(ctx, () => read(ctx, payload)),
  /** The list, or the pull request with it, was not there at any of the tries of a whole day. */
  async gaveUp(ctx, payload, error) {
    if (!(error instanceof UnreadableError) || error.message !== gone) return;
    await ctx.inOrg(payload.org_id, async (call) => {
      const entry = await openEntry(call.trx, payload);
      if (entry !== undefined) await close(call, entry, [], `${gone}.`);
    });
  },
});
