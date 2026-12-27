/** What is posted by hand goes to the person once its text or its brief is ready. Chapter 19 section 7, step 7. */
import { type Act, follow } from '../release/desk.ts';

const mostRounds = 2;

/**
 * Called in the transaction in which a draft became `ready` or `flagged`. By hand nothing is approved, so its
 * task asks the person then, and not before: a text that failed is written again first. After two rounds the
 * person decides on what is still flagged (21 section 6), and the task waits among what only they can finish.
 */
export async function offerByHand(act: Act, draftId: string): Promise<void> {
  const draft = await act.trx
    .selectFrom('drafts')
    .innerJoinLateral(
      (eb) =>
        eb
          .selectFrom('draft_versions')
          .select('draft_versions.check_state')
          .whereRef('draft_versions.org_id', '=', 'drafts.org_id')
          .whereRef('draft_versions.draft_id', '=', 'drafts.id')
          .orderBy('draft_versions.version', 'desc')
          .limit(1)
          .as('newest'),
      (join) => join.onTrue(),
    )
    .select(['drafts.task_id', 'drafts.kind', 'drafts.route', 'drafts.state', 'drafts.review_rounds'])
    .select('newest.check_state')
    .where('drafts.org_id', '=', act.orgId)
    .where('drafts.id', '=', draftId)
    .executeTakeFirst();
  if (draft === undefined || draft.task_id === null) return;
  if (draft.route !== 'by_hand' && draft.kind !== 'brief') return;
  // A check that could not run is tried again, and is no round.
  const isGivenUp =
    draft.state === 'flagged' && draft.check_state === 'flagged' && draft.review_rounds >= mostRounds;
  if (draft.state !== 'ready' && !isGivenUp) return;
  const queue_group = isGivenUp ? 'unblock' : 'post_by_hand';
  const moved = await follow(act, 'tasks', draft.task_id, {
    from: ['preparing'],
    to: 'needs_person',
    set: { queue_group },
    event: 'task.needs_person',
  });
  if (moved !== null || isGivenUp) return;
  // The person accepted what was flagged: what is left to do is the post.
  await act.trx
    .updateTable('tasks')
    .set({ queue_group })
    .where('org_id', '=', act.orgId)
    .where('id', '=', draft.task_id)
    .where('state', '=', 'needs_person')
    .where('queue_group', '=', 'unblock')
    .execute();
}
