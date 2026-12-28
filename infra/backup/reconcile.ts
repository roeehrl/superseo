/**
 * Starts the job `restore.reconcile` after a restore and waits for its end (chapter 25 section 8). It pauses every
 * standing approval, and marks what the providers say went out already. Sending stays off until it has run.
 */
import type { Clock } from '../../packages/api-contract/src/primitives/clock.ts';
import { withClient } from '../../services/db/src/connection.ts';

const kind = 'restore.reconcile';
const longest = 3 * 3_600_000;

export async function reconcile(address: string, clock: Clock, tell: (line: string) => void): Promise<void> {
  await withClient(address, async (client) => {
    // One at a time, by its key: started again, it is the same job.
    await client.query(
      `select app.queue_job(kind => $1, payload => '{}', key => $1, queue => null, run_at => null)`,
      [kind],
    );
    tell(`${kind} is queued. The worker has to run for it`);
    const until = clock.now().getTime() + longest;
    let tried = 0;
    while (clock.now().getTime() < until) {
      await clock.wait(3_000);
      const { rows } = await client.query<{
        attempts: number;
        max_attempts: number;
        last_error: string | null;
      }>('select attempts, max_attempts, last_error from graphile_worker.jobs where key = $1', [kind]);
      const [job] = rows;
      // The queue forgets a job that is done.
      if (job === undefined) return tell(`${kind} is done`);
      if (job.last_error !== null && job.attempts >= job.max_attempts) {
        throw new Error(`${kind} failed for good: ${job.last_error}`);
      }
      if (job.attempts > tried) {
        tried = job.attempts;
        tell(`Try ${tried}${job.last_error === null ? '' : `, after: ${job.last_error}`}`);
      }
    }
    throw new Error(`${kind} is not done after 3 hours. Look at it with: ops read job.list`);
  });
}
