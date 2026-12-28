/** What the parts of Today on the phone share: the records, the reads an act makes old, and the pages of an item. */
import type { Read, ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';

export { dayIn } from '@superseo/screens/records';
export { noonOf } from '../../../daily/ApprovalDetail/parts/request.ts';
export { startOfYesterday } from '../../../daily/Main/parts/today.ts';

/** Presents a paginated read as a single `Read` combining all loaded items with the first page's summary fields. */
export function asRead<
  Data extends { readonly items: readonly unknown[]; readonly next_cursor: string | null },
>(pages: ReadPages<Data>): Read<Data> {
  if (pages.state === 'idle' || pages.state === 'loading') {
    return {
      state: pages.state,
      data: null,
      refusal: null,
      fault: null,
      readAt: pages.readAt,
      placeholder: pages.placeholder,
      outside: pages.outside,
      part: pages.part,
      isKept: pages.isKept,
      notRefreshed: pages.notRefreshed,
      retry: pages.retry,
    };
  }
  if (pages.state === 'refused' && pages.refusal !== null) {
    return {
      state: 'refused',
      data: null,
      refusal: pages.refusal,
      fault: null,
      readAt: pages.readAt,
      placeholder: pages.placeholder,
      outside: pages.outside,
      part: pages.part,
      isKept: pages.isKept,
      notRefreshed: pages.notRefreshed,
      retry: pages.retry,
    };
  }
  if (pages.state === 'failed' && pages.fault !== null) {
    return {
      state: 'failed',
      data: null,
      refusal: null,
      fault: pages.fault,
      readAt: pages.readAt,
      placeholder: pages.placeholder,
      outside: pages.outside,
      part: pages.part,
      isKept: pages.isKept,
      notRefreshed: pages.notRefreshed,
      retry: pages.retry,
    };
  }
  if (pages.state !== 'ready') {
    return {
      state: 'loading',
      data: null,
      refusal: null,
      fault: null,
      readAt: pages.readAt,
      placeholder: pages.placeholder,
      outside: pages.outside,
      part: pages.part,
      isKept: pages.isKept,
      notRefreshed: pages.notRefreshed,
      retry: pages.retry,
    };
  }
  return {
    state: 'ready',
    data: {
      ...(pages.beside as Omit<Data, 'items' | 'next_cursor'>),
      items: pages.items,
      next_cursor: pages.hasMore ? '' : null,
    } as Data,
    refusal: null,
    fault: null,
    readAt: pages.readAt,
    placeholder: pages.placeholder,
    outside: pages.outside,
    part: pages.part,
    isKept: pages.isKept,
    notRefreshed: pages.notRefreshed,
    retry: pages.retry,
  };
}

const { useGo } = screenHooks('PhoneToday');

export type Runway = DataOf<'main', 'queue.runway_get'>;
export type Stream = Runway['products'][number]['streams'][number];
export type Queue = DataOf<'main', 'queue.get'>;
export type Group = Queue['groups'][number];
export type Task = Group['tasks'][number];
export type Other = Group['others'][number];
export type OtherOf<What extends Other['what']> = Extract<Other, { what: What }>;
export type Standings = DataOf<'main', 'standing.list'>;
export type Notice = DataOf<'main', 'notification.list'>['items'][number];

export const separator = ' · ';

/** Of each group, its word in the address (18a section 8.1). */
export const groupOf = {
  approve: 'approve',
  by_hand: 'post_by_hand',
  unblock: 'unblock',
} as const satisfies Record<string, Group['key']>;
export type GroupWord = keyof typeof groupOf;

export const productOf = (products: readonly Product[], id: string | null) =>
  products.find((one) => one.id === id);

/** The screen for the kind of an item. Null: it has none, and what it asks stands on this page. */
export function usePageOf() {
  const go = useGo();
  return {
    ofTask({ approval, handoff, draft_id }: Task, walks: boolean): string | null {
      const walk = walks ? ({ walk: 'queue' } as const) : {};
      if (handoff !== null) return go.to('PhoneHandoff', { session: handoff.session_id });
      if (approval !== null) return go.to('PhoneApproval', { approval: approval.id, ...walk });
      return draft_id === null ? null : go.to('PhonePostByHand', { draft: draft_id, ...walk });
    },
    ofOther(other: Other, walks: boolean): string | null {
      switch (other.what) {
        case 'approval':
          return go.to('PhoneApproval', {
            approval: other.approval.id,
            ...(walks ? ({ walk: 'queue' } as const) : {}),
          });
        case 'handoff':
          return go.to('PhoneHandoff', { session: other.handoff.session_id });
        case 'question':
          return go.to('Chats', {
            ...(other.id ? { q: other.title } : {}),
            ...('thread_id' in other && typeof other.thread_id === 'string'
              ? { thread: other.thread_id }
              : {}),
            ...('agent_id' in other && typeof other.agent_id === 'string' ? { agent: other.agent_id } : {}),
          });
        case 'gate':
          return null;
      }
    },
  };
}

/** The first item with a screen of its own. After it the walk goes on by itself (18a section 4). */
export function useStartOf() {
  const pageOf = usePageOf();
  return (groups: readonly Group[]): string | null => {
    for (const { tasks, others } of groups) {
      for (const task of tasks) {
        const page = pageOf.ofTask(task, true);
        if (page !== null) return page;
      }
      for (const other of others) {
        const page = pageOf.ofOther(other, true);
        if (page !== null) return page;
      }
    }
    return null;
  };
}

/** What a person sets right on a computer: the phone has no setup (18b section 6.0). */
const onComputer = new Set(['mailbox', 'connection', 'account', 'pause', 'organization']);

interface Moved {
  readonly kind: string;
  readonly id: string;
}

/**
 * The page where a stop is moved: the standing approval, the request, the hand-off. For what is repaired on a computer
 * it is the notice, which says so.
 */
export function useMovePage() {
  const go = useGo();
  return (
    { operation, record }: { operation: string | null; record: Moved | null },
    notices: readonly Notice[],
  ): string | null => {
    if (record === null) return operation === 'standing.propose' ? go.to('StandingApprovals', {}) : null;
    const { kind, id } = record;
    switch (kind) {
      case 'standing_approval':
        return go.to('StandingApprovalDetail', { standing: id });
      case 'approval':
        return go.to('PhoneApproval', { approval: id });
      default: {
        const notice = notices.find((one) => one.record.id === id);
        return notice === undefined
          ? onComputer.has(kind)
            ? go.to('PhoneNotifications', {})
            : null
          : go.to('PhoneNotifications', { notice: notice.id });
      }
    }
  };
}
