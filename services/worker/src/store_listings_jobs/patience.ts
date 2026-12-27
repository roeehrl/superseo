/**
 * Waits inside a run for a store that takes calls again soon. A job that comes back begins from its start, so one with
 * more to ask than a store answers in a minute would ask the same first part for ever.
 */
import { isConnectorError } from '@superseo/connectors';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { isLater } from '../reading/index.ts';

const patienceMs = 10 * 60_000;

/** A `Later` is one that is too far off to stand and wait for. */
export function patientIn({ clock, signal }: Pick<JobContext, 'clock' | 'signal'>) {
  let waited = 0;
  return async function patiently<Result>(work: () => Promise<Result | Later>): Promise<Result | Later> {
    for (;;) {
      let until: Later;
      try {
        const answer = await work();
        if (!isLater(answer)) return answer;
        until = answer;
      } catch (error) {
        if (!isConnectorError(error, 'rate_limited') || error.retry_at === null) throw error;
        until = later(error.retry_at, error.message);
      }
      const wait = Math.max(1_000, until.later.getTime() - clock.now().getTime());
      waited += wait;
      if (waited > patienceMs) return until;
      await clock.wait(wait, signal);
    }
  };
}
