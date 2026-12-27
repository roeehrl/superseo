/** Whether a placement is there: what was seen, and the asking for a look. Chapter 13 section 5.9. */
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/placement';
import { type JsonObject, json } from '@superseo/db';
import type { WriteContext } from '../../context.ts';
import { runOfProduct } from '../runs/of-product.ts';
import { addressKey, postAddress } from './address.ts';
import { findPlacement, type PlacementView } from './placements.ts';
import { isOneName, keepReplies } from './seen-replies.ts';

type VerifyInput = InputOf<(typeof contracts)['operations']['placement.verify']>;

/** The run that looked: the agent's own, or the one it names, which works for the same product. */
async function runOf(ctx: WriteContext, named: string | undefined, productId: string | null) {
  const { caller } = ctx;
  if (caller.kind !== 'platform_agent') {
    if (named !== undefined)
      throw refuse.invalid('run_id', 'Only an agent of the platform names the run that looked.');
    return null;
  }
  if (named === undefined || named === caller.runId) return caller.runId;
  return (await runOfProduct(ctx, named, productId)).id;
}

/** The address read back has to be the one of the placement. */
async function assertEvidence(ctx: WriteContext, row: PlacementView, evidence: VerifyInput['evidence']) {
  if (evidence === undefined) return;
  if (addressKey(postAddress(evidence.url)) !== addressKey(postAddress(row.url)))
    throw refuse.invalid('evidence', `Give what was read at ${row.url}.`);
  if (evidence.capture_id === undefined) return;
  const file = await ctx.trx
    .selectFrom('files')
    .select(['kind', 'state', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', evidence.capture_id)
    .executeTakeFirst();
  if (file === undefined || (file.product_id !== null && file.product_id !== row.product_id))
    throw refuse.notFound('file');
  if (file.kind !== 'capture' && file.kind !== 'upload')
    throw refuse.invalid(
      'evidence.capture_id',
      'Give a picture of the page: a capture, or an uploaded file.',
    );
  if (file.state !== 'ready') throw refuse.state(file.state, 'Give a picture that is there.', 'file.get');
}

/** The replies that stood there. Ours are not kept, and each new one is found and goes to the Sorter. */
async function keepSeen(
  ctx: WriteContext,
  row: PlacementView,
  given: VerifyInput['replies'],
): Promise<number> {
  if (given === undefined || given.length === 0) return 0;
  if (ctx.caller.kind !== 'platform_agent')
    throw refuse.invalid('replies', 'Only an agent of the platform brings the replies that it read.');
  if (row.product_id === null) return 0;
  const { stale_after_hours } = await ctx.trx
    .selectFrom('venues')
    .select('stale_after_hours')
    .where('id', '=', row.venue_id)
    .executeTakeFirstOrThrow();
  const added = await keepReplies(
    ctx,
    { ...row, product_id: row.product_id, stale_after_hours },
    given
      .filter(
        ({ author }) =>
          author == null || row.account_handle === null || !isOneName(author, row.account_handle),
      )
      .map(({ quote, author }) => ({
        key: null,
        url: null,
        text: quote,
        author_handle: author ?? null,
        language: null,
        posted_at: null,
      })),
  );
  for (const id of added)
    await ctx.created({ table: 'opportunities', id, state: 'new', product_id: row.product_id });
  if (added.length > 0)
    await ctx.enqueue({
      kind: 'placement.read_replies',
      payload: { placement_id: row.id },
      key: `placement.read_replies:${row.id}`,
    });
  return added.length;
}

export async function verifyPlacement(ctx: WriteContext, input: VerifyInput): Promise<void> {
  const row = await findPlacement(ctx, input.placement_id, true);
  const { evidence } = input;
  const run_id = await runOf(ctx, input.run_id, row.product_id);
  const isAgent = ctx.caller.kind === 'platform_agent';
  if (isAgent && evidence?.passage === undefined && evidence?.capture_id === undefined)
    throw refuse.invalid('evidence', 'Give what was seen: a capture, or the words read at the address.');
  if (row.state === 'removed')
    throw refuse.state('removed', 'A new check says whether it is back.', 'placement.check');
  if (row.pr_state === 'open' || row.pr_state === 'closed')
    throw refuse.state(
      row.pr_state === 'open' ? 'not merged' : 'closed',
      'An entry by pull request is live once it was merged.',
      'placement.check',
    );
  await assertEvidence(ctx, row, evidence);
  const replies = await keepSeen(ctx, row, input.replies);
  // Whoever brings what was read there has looked. A person's bare word is no look.
  const found = {
    ...(evidence === undefined ? {} : { last_checked_at: ctx.now }),
    ...(evidence?.capture_id === undefined ? {} : { capture: evidence.capture_id }),
    ...(evidence?.passage === undefined && evidence?.capture_id === undefined
      ? {}
      : {
          evidence: json({
            url: evidence.url,
            run_id,
            passage: evidence.passage ?? null,
          } as unknown as JsonObject),
        }),
  };
  const seen = {
    verified_by: isAgent ? 'listener' : 'person',
    live_verified_at: ctx.now,
    verified_by_member: ctx.who.membership_id,
    verified_via_login_id: ctx.who.login_id,
  };
  if (row.state !== 'live') {
    await ctx.transition({
      table: 'placements',
      id: row.id,
      from: ['recorded', 'not_found'],
      to: 'live',
      set: { ...seen, evidence: null, ...found },
    });
    ctx.audit({ details: { verified_by: seen.verified_by, run_id, replies } });
    return;
  }
  if (evidence === undefined && row.missed_checks === 0 && replies === 0) {
    ctx.unchanged();
    return;
  }
  // "You said so, then it was seen": what the platform saw is worth more than what somebody said. Nothing that
  // is said later takes that back.
  const isFirstSeen = isAgent && row.verified_by === 'person';
  await ctx.trx
    .updateTable('placements')
    // It was found, so the misses before are no longer "in a row", and one more does not make it removed.
    .set({ ...(isFirstSeen ? seen : {}), ...found, missed_checks: 0, first_missed_at: null })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.id)
    .execute();
  ctx.record({ kind: 'placement', id: row.id, product_id: row.product_id });
  ctx.audit({ details: { verified_by: isFirstSeen ? seen.verified_by : row.verified_by, run_id, replies } });
}

/** A look now, in any state. The state is the check's to change. One look waits at a time. */
export async function askForCheck(ctx: WriteContext, id: string): Promise<PlacementView> {
  const row = await findPlacement(ctx, id, true);
  ctx.record({ kind: 'placement', id: row.id, product_id: row.product_id });
  await ctx.enqueue({
    kind: 'placement.check_live',
    payload: { placement_id: row.id },
    key: `placement.check_live:${row.id}`,
  });
  return row;
}
