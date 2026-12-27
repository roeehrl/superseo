import { useEffect, useState } from 'react';
import type { Read } from '../data/read.ts';
import { addressOf } from '../define/address.ts';
import { screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { mostCounted, useMainRead } from '../shell/reads.ts';
import { type Step, stepsOfApprovals, stepsOfQueue, type Walk } from './steps.ts';

export interface WalkNow {
  /** The reading of the list, for its states. */
  readonly read: Read<unknown>;
  /** Where Next leads, with the same `walk`. Null: this was the last one, or the list was not read. */
  readonly next: string | null;
  /** How many come after this one. */
  readonly count: number;
  /** The list goes on past what was read. */
  readonly isMore: boolean;
  /** The list that the walk goes through. */
  readonly list: string;
}

const listOf = { queue: 'Main', approvals: 'Approvals' } as const;

/**
 * What comes after the record that is open. It leaves the list once a person decided on it, so what followed it is
 * remembered from before. `id` is the request or the draft in the address, and a null `walk` reads nothing.
 */
export function useWalk(walk: Walk | null, id: string): WalkNow | null {
  const { app } = useEngine();
  const queue = useMainRead('queue.get', walk === 'queue' ? {} : null, {
    events: ['task.*', 'draft.*', 'approval.*'],
  });
  const approvals = useMainRead(
    'approval.list',
    walk === 'approvals' ? { limit: mostCounted, states: ['pending'] } : null,
    { events: ['approval.*'] },
  );
  const read = walk === 'queue' ? queue : approvals;
  const steps: readonly Step[] =
    walk === 'queue'
      ? queue.state === 'ready'
        ? stepsOfQueue(queue.data)
        : []
      : approvals.state === 'ready'
        ? stepsOfApprovals(approvals.data)
        : [];
  const place = steps.findIndex((one) => one.of.includes(id));
  const following = place === -1 ? null : steps.slice(place + 1).map((one) => one.id);
  const [kept, setKept] = useState<{ readonly id: string; readonly ids: readonly string[] } | null>(null);
  const text = following?.join(' ') ?? null;
  useEffect(() => {
    if (text !== null) setKept({ id, ids: text === '' ? [] : text.split(' ') });
  }, [id, text]);
  if (walk === null) return null;

  // One that was decided before this page was loaded has no place any more, and the walk goes on from the first.
  const after =
    following === null && kept?.id === id
      ? steps.filter((one) => kept.ids.includes(one.id))
      : steps.slice(place + 1);
  const [first] = after;
  const screen = first === undefined ? undefined : screenOf(app, first.screen);
  const list = screenOf(app, listOf[walk]);
  return {
    read,
    next:
      first === undefined || screen === undefined
        ? null
        : addressOf(screen, {
            [first.screen === 'ApprovalDetail' ? 'approval' : 'draft']: first.id,
            walk,
          }),
    count: after.length,
    isMore: walk === 'approvals' && approvals.state === 'ready' && approvals.data.next_cursor !== null,
    list: list === undefined ? app.home : addressOf(list),
  };
}
