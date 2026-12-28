/** The answers to a revision. Chapter 21 section 19, chapter 15 section 12.3, chapter 19 section 17. */
import { refuse } from '@superseo/api-contract/ops';
import type { WriteContext } from '../../context.ts';
import { findProduct, mustBeInUse } from '../products/index.ts';
import { actOf, follow } from '../release/desk.ts';
import { findCampaign } from './campaigns.ts';
import { changedLately, judgedDays } from './revision-checks.ts';
import { aboutRevision, findRevision, type RevisionRow } from './revisions.ts';
import { openThread } from './threads.ts';

export const openRevisionStates: readonly string[] = ['proposed', 'in_discussion'];

/** The revision, held for an answer while it can have one. */
async function heldRevision(ctx: WriteContext, id: string): Promise<RevisionRow> {
  const revision = await findRevision(ctx, id, true);
  mustBeInUse(await findProduct(ctx, revision.product_id));
  if (!openRevisionStates.includes(revision.state)) {
    throw refuse.state(
      revision.state,
      revision.state === 'expired'
        ? 'A newer reading or a newer revision took its place.'
        : 'It was decided already. Propose another change.',
      'revision.propose',
    );
  }
  return revision;
}

/** The insights behind an accepted revision were acted on. The event is that of the revision. */
export async function insightsActed(ctx: WriteContext, revision: RevisionRow): Promise<void> {
  for (const id of revision.insight_ids) {
    await follow(actOf(ctx.port), 'insights', id, { from: ['new'], to: 'acted' });
  }
}

/** The supervisor reads the event and applies the diff. A person may accept what lacks a fact or a budget: it waits. */
export async function acceptRevision(ctx: WriteContext, id: string): Promise<void> {
  const revision = await heldRevision(ctx, id);
  const now = revision.state.replaceAll('_', ' ');
  if (revision.discards_campaign) {
    throw refuse.state(
      now,
      'It ends the campaign, so it is accepted with the discard itself.',
      'campaign.discard',
    );
  }
  const campaign = await findCampaign(ctx, revision.campaign_id, true);
  if (campaign.state !== 'active' && campaign.state !== 'paused') {
    throw refuse.state(campaign.state, 'Nothing about its campaign changes any more.', 'campaign.get');
  }
  // Another one on the same page may have been accepted while this one waited.
  const [lately] = await changedLately(ctx, revision);
  if (lately !== undefined) {
    const until = new Date(lately.at.getTime() + judgedDays * 86_400_000);
    throw refuse.limit(
      `The revision ${lately.id} changed "${revision.subject}" on ${lately.at.toISOString().slice(0, 10)}. A change is judged for ${judgedDays} days, and nothing else changes there meanwhile.`,
      until,
    );
  }
  await insightsActed(ctx, revision);
  await ctx.transition({ table: 'revisions', id: revision.id, from: openRevisionStates, to: 'accepted' });
  ctx.record(aboutRevision(revision));
}

/** The reason stays with the revision, where a lesson can rest on it. */
export async function rejectRevision(ctx: WriteContext, id: string, reason: string): Promise<void> {
  const revision = await heldRevision(ctx, id);
  await ctx.transition({
    table: 'revisions',
    id: revision.id,
    from: openRevisionStates,
    to: 'rejected',
    set: { rejected_reason: reason },
  });
  ctx.record(aboutRevision(revision));
  ctx.audit({ reason });
}

/**
 * Opening a discussion is an answer, so nothing is decided by default any more. Answers the thread of the person: a
 * newer one that somebody shared is not theirs.
 */
export async function discussRevision(ctx: WriteContext, id: string): Promise<string> {
  const revision = await heldRevision(ctx, id);
  const { thread_id, is_new } = await openThread(ctx, 'revision', revision.id);
  ctx.record(aboutRevision(revision));
  if (revision.state === 'proposed') {
    await ctx.transition({ table: 'revisions', id: revision.id, from: ['proposed'], to: 'in_discussion' });
  } else if (!is_new) ctx.unchanged();
  ctx.audit({ details: { thread_id } });
  return thread_id;
}
