/**
 * What these jobs ask a model, and what each failure of it means for the job. A research run belongs to the platform
 * and to no organization, so it has no row in `runs`: its id stands in the ledger and in the rulebook's checks, and
 * its cost is the platform's own.
 */
import { createHash } from 'node:crypto';
import { type ModelAnswer, type ModelAsk, ModelError } from '@superseo/api-contract/ports';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later, later } from '../define.ts';

export const hour = 3_600_000;
export const day = 24 * hour;
/** The day of a moment, in UTC, as the schedules of the platform have it. */
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/** The same for every try of one job, so that a second try finds what the first one left. */
export function runIdOf({ kind, jobId }: Pick<JobContext, 'kind' | 'jobId'>): string {
  const hex = createHash('sha256').update(`${kind}:${jobId}`).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

/** Asks, or says when to come back. No transaction is open meanwhile. */
export async function ask<Output>(
  { ports, clock }: JobContext,
  request: ModelAsk<Output>,
): Promise<ModelAnswer<Output> | Later> {
  try {
    return await ports.model.ask(request);
  } catch (error) {
    if (!(error instanceof ModelError)) throw error;
    const { kind, message } = error;
    // No new try mends these: the text is what it is.
    if (kind === 'refused' || kind === 'too_long' || kind === 'bad_request') throw new GiveUpError(message);
    if (kind === 'rate_limited' || kind === 'overloaded') {
      return later(new Date(clock.now().getTime() + 10 * 60_000), `No model can be asked now: ${kind}`);
    }
    // A person mends these, or the next month, and no try is used up meanwhile.
    if (kind === 'budget' || kind === 'auth' || kind === 'no_route') {
      return later(new Date(clock.now().getTime() + hour), `No model can be asked now: ${kind}`);
    }
    throw error;
  }
}
