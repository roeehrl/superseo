/** What the parts of Today share: the records they show, the days they go back to, and the pages they lead to. */

import { type DataOf, screenHooks } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';

const { useGo } = screenHooks('Main');

export type Runway = DataOf<'main', 'queue.runway_get'>;
export type Queue = DataOf<'main', 'queue.get'>;
export type Group = Queue['groups'][number];
export type Task = Group['tasks'][number];
export type Other = Group['others'][number];
export type OtherOf<What extends Other['what']> = Extract<Other, { what: What }>;
export type Standing = DataOf<'main', 'standing.list'>['items'][number];
export type Handoff = DataOf<'main', 'browser.handoff_list'>['items'][number];
export type Calendar = DataOf<'main', 'queue.calendar'>;
type FirstStop = NonNullable<Runway['first_stop']>;

/** The reads that an act on a task makes old. */
export const refresh = ['queue.get', 'queue.calendar', 'queue.runway_get'] as const;

export const separator = ' · ';
const dayMs = 86_400_000;

/** Midnight at the beginning of yesterday, in the time zone of the organization. */
export function startOfYesterday(now: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(now);
  const of = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const past = ((of('hour') * 60 + of('minute')) * 60 + of('second')) * 1000 + now.getUTCMilliseconds();
  return new Date(now.getTime() - past - dayMs).toISOString();
}

/** The page of a task: its request, its brief or its draft. Null: it has none, and is done from its row. */
export function usePageOf() {
  const go = useGo();
  return (task: Task, walks: boolean): string | null => {
    const walk = walks ? ({ walk: 'queue' } as const) : {};
    if (task.approval !== null) return go.to('ApprovalDetail', { approval: task.approval.id, ...walk });
    if (task.draft_id === null) return null;
    return go.to(task.draft_kind === 'brief' ? 'Brief' : 'Draft', { draft: task.draft_id, ...walk });
  };
}

/** The first page of the queue that a person can work through in order. */
export function useStartOf() {
  const go = useGo();
  const pageOf = usePageOf();
  return (groups: readonly Group[]): string | null => {
    for (const { tasks, others } of groups) {
      for (const task of tasks) {
        const page = pageOf(task, true);
        if (page !== null) return page;
      }
      const request = others.find((one): one is OtherOf<'approval'> => one.what === 'approval');
      if (request !== undefined)
        return go.to('ApprovalDetail', { approval: request.approval.id, walk: 'queue' });
    }
    return null;
  };
}

/** Where the one thing is done that moves a stop. Null: it is done here, or nobody in the organization can. */
export function useMovePage() {
  const go = useGo();
  return ({ move, product_id }: Pick<FirstStop, 'move' | 'product_id'>, products: readonly Product[]) => {
    const { operation, record } = move;
    const product = products.find(({ id }) => id === product_id)?.key;
    if (record === null) {
      if (operation === 'standing.propose') return go.to('StandingApprovals', {});
      if (operation === 'connection.connect') return go.to('Connections', {});
      return operation === null ? null : go.to('Control', {});
    }
    const { kind, id } = record;
    switch (kind) {
      case 'standing_approval':
        return go.to('StandingApprovalDetail', { standing: id });
      case 'approval':
        return go.to('ApprovalDetail', { approval: id });
      case 'mailbox':
        return go.to('Mailboxes', { mailbox: id });
      case 'connection':
        return go.to('Connections', { connection: id });
      case 'account':
        return go.to('Accounts', { account: id });
      case 'sequence':
        return go.to('SequenceDetail', { sequence: id });
      case 'venue':
        return go.to('VenueDetail', { venue: id });
      case 'product':
      case 'budget':
        return go.to('Control', {});
      case 'plan_item':
      case 'campaign':
        return product === undefined ? null : go.to('ProductPlan', { product });
      case 'audience':
        return product === undefined ? null : go.to('ProductProfile', { product });
      case 'prompt_set':
        return product === undefined ? null : go.to('ProductAIAnswers', { product });
      default:
        return null;
    }
  };
}
