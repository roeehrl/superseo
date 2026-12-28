/** What every part of the calendar needs beside its days. */
import { screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import type { Decision, How, Runway, Standing, Task } from './days.ts';

const { useGo } = screenHooks('Calendar');

export interface Beside {
  readonly zone: string;
  readonly today: string;
  readonly products: readonly Product[];
  /** Those that work today. */
  readonly standing: readonly Standing[];
  readonly decisions: readonly Decision[];
  readonly runway: Runway | null;
  readonly onMove: (task: Task) => void;
}

export const howWords = {
  by_itself: 'calendar.how.by_itself',
  waits: 'calendar.how.waits',
  approved: 'calendar.how.approved',
  by_hand: 'calendar.how.by_hand',
  nothing: 'calendar.how.nothing',
  done: 'calendar.how.done',
  closed: 'calendar.how.closed',
  held: 'calendar.how.held',
  not_posted: 'calendar.how.not_posted',
} as const satisfies Record<How, string>;

/** The screen of a task: its request, its brief or draft, its plan item, or its place in the queue. */
export function useTaskPage() {
  const go = useGo();
  return (task: Task, how: How, products: readonly Product[], approval: string | undefined): string => {
    const { draft_id: draft, plan_item_id: item, product_id, text_tier } = task;
    if (approval !== undefined) return go.to('ApprovalDetail', { approval });
    if (draft !== null) return go.to(text_tier === 'brief_only' ? 'Brief' : 'Draft', { draft });
    if (how === 'waits') return go.to('Approvals', {});
    const key = products.find(({ id }) => id === product_id)?.key;
    if (item !== null && key !== undefined) return go.to('ProductPlan', { product: key, item });
    return go.to('Main', {});
  };
}

/** Why a held task waits, or why one did not go out. */
export function useTaskDetail() {
  const { t } = useWords();
  return (task: Task, how: How): string | null => {
    if (how === 'held') return task.held_reason ?? t('calendar.item.gates', { count: task.gates_unmet });
    if (how === 'not_posted') return task.route === 'by_hand' ? t('calendar.item.blocked_nothing') : null;
    return null;
  };
}
