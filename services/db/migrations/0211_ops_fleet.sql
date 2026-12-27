-- The queues over time, the failed notices a person of the platform looked at, and what the platform may know
-- of the sessions on a runner. Chapter 18b sections 5.1 and 5.6, chapter 25 section 9.

-- job.ack: a stop that reached nobody is marked as looked at in the same way as a failed job (18b section 5.1).
alter table job_acks
  alter column job_id drop not null,
  add column notification_id uuid unique references notifications (id) on delete cascade,
  add constraint job_acks_of_check check (num_nonnulls(job_id, notification_id) = 1);

-- job.stats: a job leaves the queue when it is done, so its depth over time is known only from samples. The
-- worker keeps the row worker.schedule of platform_settings at every sweep, once a minute, and each time the
-- queue is counted. A row of the same table holds one UTC day, for 8 days:
--
--   job.depths.2027-01-12  {"09:40": {"n": 14, "kinds": {"mail.sync": [waiting, running, failed, oldest]}}}
--
-- `n` is what waits in all, and `oldest` how long the oldest of the waiting ones was due, in seconds. Of the
-- samples of 5 minutes the one with the most waiting is kept, so that a burst is not missed. A stretch with no
-- worker has no samples. Kinds and counts, never a payload.
create function app.sample_queue_depth() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  sampled_at constant timestamp := app.now() at time zone 'UTC';
  day_key constant text := 'job.depths.' || to_char(sampled_at, 'YYYY-MM-DD');
  slot constant text := to_char(date_bin('5 minutes', sampled_at, 'epoch'::timestamp), 'HH24:MI');
  sample jsonb;
begin
  -- The functions of the queue are made after the migrations, and for the roles of the servers alone.
  if to_regprocedure('app.queue_rows()') is null
    or not has_function_privilege(to_regprocedure('app.queue_rows()'), 'execute') then
    return null;
  end if;
  select jsonb_build_object(
      'n', coalesce(sum(c.waiting), 0),
      'kinds', coalesce(jsonb_object_agg(c.kind, jsonb_build_array(c.waiting, c.running, c.failed, c.oldest))
        filter (where c.kind is not null), '{}'))
    into sample
  from (
    select q.kind,
      count(*) filter (where q.state = 'waiting') as waiting,
      count(*) filter (where q.state = 'running') as running,
      count(*) filter (where q.state = 'failed') as failed,
      coalesce(floor(extract(epoch from app.now() - min(q.run_at) filter (where q.state = 'waiting'))), 0)::bigint
        as oldest
    from app.queue_rows() q
    where q.state in ('waiting', 'running', 'failed')
    group by q.kind
  ) c;
  insert into public.platform_settings as s (key, value, changed_at)
    values (day_key, jsonb_build_object(slot, sample), app.now())
  on conflict (key) do update set value = s.value || excluded.value, changed_at = excluded.changed_at
    where coalesce((s.value -> slot ->> 'n')::bigint, -1) <= (sample ->> 'n')::bigint;
  delete from public.platform_settings
    where key like 'job.depths.%' and key < 'job.depths.' || to_char(sampled_at - interval '8 days', 'YYYY-MM-DD');
  return null;
exception when others then
  -- The sweep acts on every stored time of the platform. A count for a chart never stops it.
  raise warning 'The queue was not counted: %', sqlerrm;
  return null;
end
$$;
create trigger sample_queue_depth after insert or update on platform_settings for each row
  when (new.key = 'worker.schedule') execute function app.sample_queue_depth();

-- runner.list and runner.get of the admin app: the sessions of these runners as counts and times. Which site
-- and which account a session used are the customer's to see (18b section 5.6), so neither is here. A session
-- that waits for its runner has no place yet: it is counted to each runner that holds a sign-in of its account.
-- A sign-in names its place from the start, and waits for that one alone.
create function app.runner_sessions(of_runners uuid[], from_at timestamptz, until_at timestamptz)
returns table (
  runner_id uuid, session_id uuid, kind text, state text, waits_for text, queued_at timestamptz,
  starting_at timestamptz, ended_at timestamptz, challenge_count integer
)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select s.runner_id, s.id, s.kind, s.state, s.waits_for, s.queued_at, s.starting_at, s.ended_at, s.challenge_count
  from browser_sessions s
  where app.is_admin_app() and s.runner_id = any (of_runners) and s.starting_at is not null
    and (s.ended_at is null or (s.starting_at >= from_at and s.starting_at < until_at))
  union all
  select p.runner_id, s.id, s.kind, s.state, s.waits_for, s.queued_at, s.starting_at, s.ended_at, s.challenge_count
  from browser_sessions s
  join browser_profiles p on p.org_id = s.org_id and p.account_id = s.account_id and p.place = 'runner'
  where app.is_admin_app() and p.runner_id = any (of_runners)
    and s.state = 'queued' and s.waits_for = 'runner' and (s.runner_id is null or s.runner_id = p.runner_id)
$$;
select app.expose('app.runner_sessions(uuid[], timestamptz, timestamptz)', 'superseo_admin');
