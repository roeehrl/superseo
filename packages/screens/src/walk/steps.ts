/**
 * The records that a walk goes through, in the order of the list that it came from. Chapter 18a section 4: "`walk` is
 * `queue` or `approvals`: the screen then ends with "Next" and the count left, so a person can work a list in order."
 */
import type { DataOf } from '../define/types.ts';

export type Walk = 'queue' | 'approvals';

/** One page of a walk. Its screens are the ones whose address has `walk`. */
export interface Step {
  readonly screen: 'ApprovalDetail' | 'Draft' | 'Brief';
  /** The request or the draft that it is about. */
  readonly id: string;
  /** The request and the draft of the same item: any page of it stands at this place. */
  readonly of: readonly string[];
}

type Queue = DataOf<'main', 'queue.get'>;
type Approvals = DataOf<'main', 'approval.list'>;

const request = (id: string, draftId: string | null = null): Step => ({
  screen: 'ApprovalDetail',
  id,
  of: draftId === null ? [id] : [id, draftId],
});

/** A task has the request that waits, or else its draft or its brief. */
function stepOfTask({ approval, draft_id, draft_kind }: Queue['groups'][number]['tasks'][number]) {
  if (approval !== null) return [request(approval.id, draft_id)];
  if (draft_id === null || draft_kind === null) return [];
  return [
    { screen: draft_kind === 'brief' ? 'Brief' : 'Draft', id: draft_id, of: [draft_id] } satisfies Step,
  ];
}

/**
 * The queue from its first group to its last. A hand-off, a question and a gate have pages that take no `walk`: they
 * stay on the list, where the walk ends.
 */
export function stepsOfQueue({ groups }: Pick<Queue, 'groups'>): readonly Step[] {
  const steps = groups.flatMap(({ tasks, others }) => [
    ...tasks.flatMap(stepOfTask),
    ...others.flatMap((one) => (one.what === 'approval' ? [request(one.approval.id)] : [])),
  ]);
  return steps.filter(({ id }, place) => steps.findIndex((one) => one.id === id) === place);
}

export const stepsOfApprovals = ({ items }: Pick<Approvals, 'items'>): readonly Step[] =>
  items.map(({ id, draft_id }) => request(id, draft_id));
