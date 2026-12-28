/**
 * The queue's own part of the database: graphile-worker's schema, and the functions through which the servers
 * reach it. graphile-worker's tables have row-level security and no policy, so only their owner reads or
 * writes them. The functions run as that owner, and hold what a caller may ask for: to queue, to look, to
 * queue again and to cancel. None of them answers a payload (24 section 13, 18b section 5.1).
 *
 * `migrate` prepares it after the migrations, so that a server can queue before the first worker starts. The
 * worker does it again at each start (25 section 7), because the functions are written against the schema of
 * the release of graphile-worker that it runs. Whoever connects has to own that schema, be a member of
 * superseo_api, superseo_admin and superseo_system, and may create in the database and in the schema `app`.
 */
import { type Logger, makeWorkerUtils } from 'graphile-worker';
import type pg from 'pg';

const functions = [
  {
    signature: 'app.queue_job(text, jsonb, text, timestamptz, text)',
    roles: ['superseo_api', 'superseo_admin', 'superseo_system'],
    // The same work that failed and waits for its next try keeps its tries and its time: the sweep asks for a
    // record every minute for as long as it is due. Without this, no job of the sweep would ever give up.
    // What waits for a clock goes before a reading that nobody waits for.
    body: `(kind text, payload jsonb, queue text, run_at timestamptz, key text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $body$
begin
  if queue_job.key is not null and exists (
    select from graphile_worker._private_jobs j join graphile_worker._private_tasks t on t.id = j.task_id
    where j.key = queue_job.key and t.identifier = queue_job.kind
      and (j.payload::jsonb - '_traceparent') = (queue_job.payload - '_traceparent')
      and j.locked_at is null and j.attempts > 0 and j.attempts < j.max_attempts
  ) then
    return;
  end if;
  perform graphile_worker.add_job(
    identifier => queue_job.kind,
    payload => queue_job.payload::json,
    queue_name => queue_job.queue,
    run_at => coalesce(queue_job.run_at, app.now()),
    job_key => queue_job.key,
    priority => case
      when split_part(queue_job.kind, '.', 1) in ('sweep', 'event', 'notify', 'decision', 'standing', 'worker') then -10
      when split_part(queue_job.kind, '.', 1) in ('collect', 'research', 'eval', 'retention') then 10
      else 0
    end
  );
end
$body$`,
  },
  {
    signature: 'app.queue_sweep_job(text, jsonb, text, timestamptz, text)',
    roles: ['superseo_api', 'superseo_admin', 'superseo_system'],
    // Used by sweep.timers so a minute tick never pulls forward a job waiting on a retry or a Later backoff.
    body: `(kind text, payload jsonb, queue text, run_at timestamptz, key text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $body$
begin
  if queue_sweep_job.key is not null and exists (
    select from graphile_worker._private_jobs j join graphile_worker._private_tasks t on t.id = j.task_id
    where j.key = queue_sweep_job.key and t.identifier = queue_sweep_job.kind
      and (j.payload::jsonb - '_traceparent') = (queue_sweep_job.payload - '_traceparent')
      and j.locked_at is null and (
        (j.attempts > 0 and j.attempts < j.max_attempts)
        or j.run_at > coalesce(queue_sweep_job.run_at, app.now())
      )
  ) then
    return;
  end if;
  perform app.queue_job(
    queue_sweep_job.kind,
    queue_sweep_job.payload,
    queue_sweep_job.queue,
    queue_sweep_job.run_at,
    queue_sweep_job.key
  );
end
$body$`,
  },
  {
    signature: 'app.queue_wake(text, text)',
    roles: ['superseo_api', 'superseo_admin', 'superseo_system'],
    // Moves a waiting retry of the same key to now, keeping its attempt count, for an on-demand request.
    body: `(kind text, key text) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $body$
  select graphile_worker.reschedule_jobs(
    array(
      select j.id from graphile_worker._private_jobs j
      join graphile_worker._private_tasks t on t.id = j.task_id
      where j.key = queue_wake.key and t.identifier = queue_wake.kind
        and j.locked_at is null and j.attempts > 0 and j.attempts < j.max_attempts
        and j.run_at > app.now()
    ),
    run_at => app.now()
  );
$body$`,
  },
  {
    signature: 'app.queue_rows()',
    roles: ['superseo_admin'],
    body: `() returns table (id bigint, kind text, org_id uuid, queue text, state text, attempts integer,
  max_attempts integer, last_error text, run_at timestamptz, queued_at timestamptz, started_at timestamptz,
  worker text, key text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $body$
  select j.id, t.identifier, (j.payload ->> 'org_id')::uuid, q.queue_name,
    case
      when j.locked_at is not null then 'running'
      when j.attempts >= j.max_attempts then 'failed'
      when j.attempts > 0 and j.run_at > app.now() then 'retrying'
      when j.run_at > app.now() then 'scheduled'
      else 'waiting'
    end,
    j.attempts::integer, j.max_attempts::integer, j.last_error, j.run_at, j.created_at, j.locked_at,
    j.locked_by, j.key
  from graphile_worker._private_jobs j
  join graphile_worker._private_tasks t on t.id = j.task_id
  left join graphile_worker._private_job_queues q on q.id = j.job_queue_id
$body$`,
  },
  {
    signature: 'app.queue_retry(bigint)',
    roles: ['superseo_admin'],
    body: `(job_id bigint) returns boolean
language sql security definer set search_path = pg_catalog, pg_temp as $body$
  select exists (
    select from graphile_worker.reschedule_jobs(array[queue_retry.job_id], run_at => app.now(), attempts => 0)
  )
$body$`,
  },
  {
    signature: 'app.queue_cancel(bigint)',
    roles: ['superseo_admin'],
    body: `(job_id bigint) returns boolean
language sql security definer set search_path = pg_catalog, pg_temp as $body$
  select exists (
    select from graphile_worker.complete_jobs(
      array(select j.id from graphile_worker._private_jobs j where j.id = queue_cancel.job_id and j.locked_at is null)
    )
  )
$body$`,
  },
] as const;

const queueFunctions: readonly string[] = functions.map(({ signature, roles, body }) => {
  const name = signature.slice(0, signature.indexOf('('));
  return `create or replace function ${name}${body};
revoke execute on function ${signature} from public;
grant execute on function ${signature} to ${roles.join(', ')};`;
});

const lock = 7_201_002;

/** Brings the schema and the functions up to date. Programs that start together may all do it. */
export async function prepareQueue(pool: pg.Pool, logger?: Logger): Promise<void> {
  const utils = await makeWorkerUtils({ pgPool: pool, ...(logger === undefined ? {} : { logger }) });
  try {
    await utils.migrate();
  } finally {
    await utils.release();
  }
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock($1)', [lock]);
    for (const text of queueFunctions) await client.query(text);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
