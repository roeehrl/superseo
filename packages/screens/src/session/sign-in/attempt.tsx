/** One step of a sign-in: on its way, refused, or with no answer. These routes are no operations, so no act has them. */
import { ApiFault } from '@superseo/api-client';
import type { Refusal } from '@superseo/api-contract/primitives';
import { useCallback, useRef, useState } from 'react';
import { FaultNote, RefusalNote } from '../../answer/refusal.tsx';
import type { AuthAnswer } from '../session.ts';

type Ended =
  | { readonly state: 'idle' | 'busy' }
  | { readonly state: 'refused'; readonly refusal: Refusal }
  | { readonly state: 'fault'; readonly fault: ApiFault; readonly again: () => void };

export interface Attempt {
  readonly now: Ended;
  /** `null`: the browser is leaving this page, or the person closed the window of a phone. */
  run<Data>(work: () => Promise<AuthAnswer<Data> | null>): Promise<AuthAnswer<Data> | null>;
  clear(): void;
}

export function useAttempt(): Attempt {
  const [now, setNow] = useState<Ended>({ state: 'idle' });
  const isBusy = useRef(false);
  const run = useCallback(async <Data,>(work: () => Promise<AuthAnswer<Data> | null>) => {
    if (isBusy.current) return null;
    isBusy.current = true;
    setNow({ state: 'busy' });
    try {
      const answer = await work();
      setNow(
        answer?.status === 'refused' ? { state: 'refused', refusal: answer.refusal } : { state: 'idle' },
      );
      return answer;
    } catch (fault) {
      if (!(fault instanceof ApiFault)) throw fault;
      setNow({ state: 'fault', fault, again: () => void run(work) });
      return null;
    } finally {
      isBusy.current = false;
    }
  }, []);
  const clear = useCallback(() => setNow({ state: 'idle' }), []);
  return { now, run, clear };
}

export function AttemptNote({ attempt, anchor }: { attempt: Attempt; anchor: string }) {
  const { now } = attempt;
  if (now.state === 'refused') return <RefusalNote refusal={now.refusal} anchor={anchor} />;
  if (now.state === 'fault') return <FaultNote fault={now.fault} onRetry={now.again} />;
  return null;
}
