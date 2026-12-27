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
import { json, type Trx } from '@superseo/db';
import { z } from 'zod';
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { defineJob, GiveUpError } from '../define.ts';
import { asksOf, orWait } from '../github_jobs/reading.ts';
import { byItsPeople, type Comment, pullRequestAt, wholeShape } from '../github_jobs/threads.ts';

interface Payload {
  readonly org_id: string;
  readonly placement_id: string;
}

const wordsMost = 2_000;
const seenShape = z.object({ passage: z.object({ source: z.string() }) });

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

const evidenceOf = (entry: Entry, words: Comment | undefined, now: Date) =>
  json({
    url: words?.url ?? entry.url,
    run_id: null,
    passage:
      words === undefined || words.body.trim() === ''
        ? null
        : {
            quote: words.body.slice(0, wordsMost),
            from: words.author ?? 'unknown',
            source: words.url,
            read_at: now.toISOString(),
          },
  });

async function close(call: PortCall<Trx>, entry: Entry, words: Comment | undefined, why: string) {
  const now = call.clock.now();
  await setPlacement(call, entry.id, {
    pr_state: 'closed',
    pr_close_at: null,
    last_checked_at: now,
    evidence: evidenceOf(entry, words, now),
  });
  await follow(actOf(call), 'placements', entry.id, {
    from: ['recorded', 'live', 'not_found'],
    to: 'removed',
    set: { removed_reason: why, removed_by_whom: 'The maintainer of the list' },
    event: 'placement.removed',
  });
  const said = words === undefined || words.body.trim() === '' ? null : words.body.slice(0, wordsMost);
  await setListing(call, entry, 'rejected', { state_reason: said ?? why });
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
  if (found.connection === undefined) {
    ctx.log.info({ placement_id: payload.placement_id }, 'No connection of GitHub reads the list');
    return undefined;
  }
  const { ask } = asksOf(ctx, org_id, { provider: 'github', connection_id: found.connection.id });
  const whole = await ask('issue.get', at, wholeShape);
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
        evidence: evidenceOf(entry, said.at(-1), now),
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
      return;
    }
    if (thread.state === 'closed') {
      await close(call, entry, said.at(-1), 'It was closed without a merge.');
      return;
    }
    // The words that stand as evidence were read before, and what the person answered since asks for nothing.
    const { data: before } = seenShape.safeParse(entry.evidence);
    const answered = whole.comments
      .filter(({ author }) => author === thread.author)
      .map(({ created_at }) => created_at);
    const from = [
      ...answered,
      ...said.filter(({ url }) => url === before?.passage.source).map((one) => one.created_at),
    ]
      .map((moment) => Date.parse(moment))
      .reduce((latest, moment) => Math.max(latest, moment), 0);
    const news = said.filter(({ created_at }) => Date.parse(created_at) > from);
    const newest = news.at(-1);
    await setPlacement(call, entry.id, {
      last_checked_at: now,
      ...(newest === undefined ? {} : { evidence: evidenceOf(entry, newest, now) }),
    });
    if (newest === undefined || entry.product_id === null) return;
    const asks = news.some(({ decision }) => decision === 'changes_requested');
    await raiseTask(call, {
      product_id: entry.product_id,
      campaign_id: entry.campaign_id,
      kind: 'oss.list_submission',
      title: asks ? `Change your entry on ${entry.list}` : `Answer the maintainer of ${entry.list}`,
      reason: `${asks ? 'A maintainer asks for a change of' : 'A maintainer wrote on'} pull request ${at.number}. Their words stand with the placement. Only you can answer, from your own account.`,
      record: { kind: 'placement', id: entry.id },
      minutes: 10,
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
      if (entry !== undefined) await close(call, entry, undefined, `${gone}.`);
    });
  },
});
