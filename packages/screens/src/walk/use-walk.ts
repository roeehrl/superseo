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
  /** Where Previous leads, with the same `walk`. Null: this was the first one, or the list was not read. */
  readonly previous: string | null;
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

interface KeptWalk {
  readonly id: string;
  readonly before: readonly string[];
  readonly ids: readonly string[];
}

/**
 * What comes before and after the record that is open. It leaves the list once a person decided on it, so what
 * surrounded it is remembered from before. `id` is the request or the draft in the address, and a null `walk` reads
 * nothing.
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
  const preceding = place === -1 ? null : steps.slice(0, place).map((one) => one.id);
  const following = place === -1 ? null : steps.slice(place + 1).map((one) => one.id);
  const [kept, setKept] = useState<KeptWalk | null>(null);
  const beforeText = preceding?.join(' ') ?? null;
  const afterText = following?.join(' ') ?? null;
  useEffect(() => {
    if (beforeText !== null && afterText !== null) {
      setKept({
        id,
        before: beforeText === '' ? [] : beforeText.split(' '),
        ids: afterText === '' ? [] : afterText.split(' '),
      });
    }
  }, [id, beforeText, afterText]);
  if (walk === null) return null;

  // One that was decided before this page was loaded has no place any more, and the walk goes on from the first.
  const isRemembered = following === null && kept?.id === id;
  const prior = isRemembered
    ? steps.filter((one) => kept.before.includes(one.id))
    : steps.slice(0, Math.max(0, place));
  const after = isRemembered ? steps.filter((one) => kept.ids.includes(one.id)) : steps.slice(place + 1);
  const before = prior.at(-1);
  const [first] = after;
  const stepAddress = (step: Step | undefined): string | null => {
    const screen = step === undefined ? undefined : screenOf(app, step.screen);
    return step === undefined || screen === undefined
      ? null
      : addressOf(screen, {
          [step.screen === 'ApprovalDetail' ? 'approval' : 'draft']: step.id,
          walk,
        });
  };
  const list = screenOf(app, listOf[walk]);
  return {
    read,
    previous: stepAddress(before),
    next: stepAddress(first),
    count: after.length,
    isMore: walk === 'approvals' && approvals.state === 'ready' && approvals.data.next_cursor !== null,
    list: list === undefined ? app.home : addressOf(list),
  };
}
