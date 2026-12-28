/**
 * The jobs that gave up, for the screen AdminJobs. The queue is no part of the database that the migrations make:
 * `prepareQueue` of `@superseo/db/queue` has to have run on it. No worker takes a job that has used up its tries.
 */
import { fixedId } from '../../ids.ts';
import { codonic, tidewater } from '../index.ts';
import { mailboxes } from './ids.ts';

/** What this needs of a pool of `pg`. */
interface Queries {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

const hour = 3_600_000;
const gaveUp = [
  {
    kind: 'collect.bing_webmaster',
    payload: { org_id: codonic.id, metric_source_id: fixedId('metric_source', 'mrfix_bing') },
    hours: 14,
    error: 'Bing answered 401: the key is not valid',
  },
  {
    kind: 'mail.sync',
    payload: { org_id: codonic.id, mailbox_id: mailboxes.omar_reach },
    hours: 5,
    error: 'The mailbox did not answer in 30 seconds',
  },
  {
    kind: 'mail.sync',
    payload: { org_id: tidewater.id, mailbox_id: mailboxes.ravi_harbour },
    hours: 27,
    error: 'invalid_grant: the access was taken back',
  },
] as const;

/** Done once, as `seedSample` is. */
export async function seedSampleJobs(pool: Queries, clock: { now(): Date }): Promise<void> {
  const { rows } = await pool.query(
    "select from graphile_worker._private_jobs where key like 'sample %' limit 1",
  );
  if (rows.length > 0) return;
  for (const [n, { kind, payload, hours, error }] of gaveUp.entries()) {
    const at = new Date(clock.now().getTime() - hours * hour);
    // A day ahead, so that no worker takes it before the next statement says that it gave up.
    await pool.query('select app.queue_job($1, $2, null, $3, $4)', [
      kind,
      payload,
      new Date(clock.now().getTime() + 24 * hour),
      `sample ${n}`,
    ]);
    await pool.query(
      `update graphile_worker._private_jobs
        set attempts = max_attempts, last_error = $2, created_at = $3, run_at = $3 where key = $1`,
      [`sample ${n}`, error, at],
    );
  }
}
