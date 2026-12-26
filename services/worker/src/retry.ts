/**
 * How often a failed job is tried, and when. The design gives a rule to some kinds, which each job's file
 * states. These are the rules of the rest.
 *
 * A job has failed for good after its last try. It stays in the queue's table, for AdminOperations
 * (18b section 5.1): `job.retry` queues it again, `job.ack` marks it as looked at, and a job that fails for
 * good once more loses the mark, so that the new failure is seen.
 */
import type { JobKind } from '@superseo/api-contract/manifest/jobs';

export interface RetryRule {
  /** The waits after the first failure, the second, and so on, in milliseconds. One more try than waits. */
  readonly waits: readonly number[];
}

const minute = 60_000;
const hour = 60 * minute;

export const never: RetryRule = { waits: [] };
/** For work that the design gives no rule: five tries inside three hours. */
export const usual: RetryRule = { waits: [minute, 5 * minute, 30 * minute, 2 * hour] };
/** A collector: growing waits, five tries in a day, then the next day's run (15 section 4.1). */
export const collector: RetryRule = { waits: [10 * minute, hour, 4 * hour, 12 * hour] };

export const retryOf = (kind: JobKind): RetryRule => (kind.startsWith('collect.') ? collector : usual);

/** The next try after the `attempt`th failed, or null when that was the last. */
export function nextTry(rule: RetryRule, attempt: number, now: Date): Date | null {
  const wait = rule.waits[attempt - 1];
  return wait === undefined ? null : new Date(now.getTime() + wait);
}
