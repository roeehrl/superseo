/**
 * What only a person can go on with goes to them once its text or its brief is ready: what is posted by hand (19
 * section 7, step 7), and a reply on the product's own repository, which the maintainer writes over (12 section 5.5).
 */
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
          .select(['draft_versions.check_state', 'draft_versions.author_kind'])
          .whereRef('draft_versions.org_id', '=', 'drafts.org_id')
          .whereRef('draft_versions.draft_id', '=', 'drafts.id')
          .orderBy('draft_versions.version', 'desc')
          .limit(1)
          .as('newest'),
      (join) => join.onTrue(),
    )
    .select(['drafts.task_id', 'drafts.kind', 'drafts.route', 'drafts.state', 'drafts.review_rounds'])
    .leftJoin('tasks', (join) =>
      join.onRef('tasks.id', '=', 'drafts.task_id').onRef('tasks.org_id', '=', 'drafts.org_id'),
    )
    .select(['newest.check_state', 'newest.author_kind', 'tasks.kind as task_kind', 'drafts.product_id'])
    .where('drafts.org_id', '=', act.orgId)
    .where('drafts.id', '=', draftId)
    .executeTakeFirst();
  if (draft === undefined || draft.task_id === null) return;
  const { task_id } = draft;
  const isReply = draft.task_kind === 'oss.issue_reply' && draft.author_kind !== 'person';
  if (isReply && draft.state === 'ready') {
    const waits = await follow(act, 'tasks', task_id, {
      from: ['preparing'],
      to: 'needs_person',
      set: { queue_group: 'unblock' },
      event: 'task.needs_person',
    });
    if (waits === null) return;
    await act.call.emit({
      name: 'issue_reply.prepared',
      record: { kind: 'task', id: task_id },
      product_id: draft.product_id,
      params: { draft_id: draftId },
    });
    return;
  }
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
