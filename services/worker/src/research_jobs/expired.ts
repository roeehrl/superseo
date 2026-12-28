/**
 * A shared lesson about which nobody at the platform decided. Its proposal expires after 90 days (21 section 22 row
 * 27), and a lesson that waits for a review that is over would wait for ever. It is applied in its organization again,
 * as after every other end of the review, and what the platform decided stays empty, because it decided nothing.
 */
import { follow } from '@superseo/api/domain/release/desk';
import { deskFor } from '../api.ts';
import type { JobContext } from '../context.ts';

/** Answers whether a lesson of the organization was behind the proposal. */
export async function endExpired(ctx: JobContext, orgId: string, proposalId: string): Promise<boolean> {
  const proposal = await ctx.asPlatform(({ trx }) =>
    trx
      .selectFrom('learning_proposals')
      .select(['state', 'shared_ref'])
      .where('org_id', 'is', null)
      .where('id', '=', proposalId)
      .executeTakeFirst(),
  );
  const ref = proposal?.shared_ref ?? null;
  if (proposal?.state !== 'expired' || ref === null) return false;
  return ctx.inOrg(orgId, async (call) => {
    const lesson = await call.trx
      .selectFrom('org_lessons')
      .select('id')
      .where('org_id', '=', orgId)
      .where('shared_ref', '=', ref)
      .where('state', '=', 'waiting_review')
      .forUpdate()
      .executeTakeFirst();
    if (lesson === undefined) return false;
    // As `carryKnowledge` does after a decision: it follows the proposal, and no job decides about a lesson.
    await follow(deskFor(call, ctx.ports.machines, ctx.hard), 'org_lessons', lesson.id, {
      from: ['waiting_review'],
      to: 'applied',
      event: 'lesson.review_done',
    });
    return true;
  });
}
