-- The admin app's AI screens: what a provider allows in a minute, which version of a route a rollback returns to,
-- the end of a shadow run by hand, and how the work of a model task turned out. Chapter 22 section 16.8,
-- chapter 18b sections 5.8 to 5.10.
-- destructive

-- What the provider lets the platform send in one minute. AdminAI shows the busiest minute of the day against
-- each (18b section 5.8 and its mockup). Empty: nobody wrote it down.
alter table ai_providers
  add column requests_per_minute integer
    constraint ai_providers_requests_per_minute_check check (requests_per_minute > 0),
  add column input_tokens_per_minute bigint
    constraint ai_providers_input_tokens_per_minute_check check (input_tokens_per_minute > 0),
  add column output_tokens_per_minute bigint
    constraint ai_providers_output_tokens_per_minute_check check (output_tokens_per_minute > 0),
  -- The platform's own ceilings there for a day and for a month, which hold at once: the smaller remainder is
  -- what is left. budget_period and budget_micros of 0160 can say only one of the two, and go.
  drop column budget_period,
  drop column budget_micros,
  add column day_budget_micros bigint
    constraint ai_providers_day_budget_micros_check check (day_budget_micros >= 0),
  add column month_budget_micros bigint
    constraint ai_providers_month_budget_micros_check check (month_budget_micros >= 0);

-- model.route_rollback returns to the version that served before this one. The numbers do not say which that was:
-- a draft can be made active after a later one, and a version that was rolled back is never what a later one
-- followed. Empty: nothing served before it.
alter table model_routes
  add constraint model_routes_org_id_key unique (org_id, id),
  add column previous_id uuid,
  add constraint model_routes_previous_fkey foreign key (previous_id) references model_routes (id)
    on delete set null,
  add constraint model_routes_previous_org_fkey foreign key (org_id, previous_id)
    references model_routes (org_id, id) on delete set null (previous_id);
create index model_routes_previous_idx on model_routes (previous_id) where previous_id is not null;

-- What a version keeps of its own story. A changed deadline makes a new version with the same pairs, which takes
-- the first two over: the watch of 28 days is counted from the promotion (16 section 11), and "not evaluated" is
-- shown until a run passes after the owner's override (26 section 7.4). The other three are on a version that
-- was rolled back, until it serves again.
alter table model_routes
  add column promoted_at timestamptz,
  add column gate_overridden_at timestamptz,
  add column rolled_back_at timestamptz,
  add column rolled_back_by uuid references identities (id),
  add column rolled_back_reason text,
  add constraint model_routes_rolled_back_check check (
    (rolled_back_at is null) = (rolled_back_by is null)
    and (rolled_back_at is null) = (rolled_back_reason is null)
    and not (active and rolled_back_at is not null)
  );

-- model.route_draft_save: the first own route of an organization starts from what serves it now, which is the
-- platform's. A call that names the organization does not see the platform's rows.
create function app.platform_route_limits(of_task text) returns table (deadline_ms integer, retries integer)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select r.deadline_ms, r.retries from model_routes r
  where app.is_admin_app() and r.task = of_task and r.org_id is null and r.active
$$;
select app.expose('app.platform_route_limits(text)', 'superseo_admin');

-- Which work came of which call, where the record did not say. The numbers of 22 section 16.8 are for each task
-- and pair. The run is the Sorter's or the Listener's, and stays when a person corrects what it said.
alter table mail_messages add column sorted_run_id uuid;
alter table opportunities add column scored_run_id uuid;
-- The second reader is a job and no run, so its answer names the row of model_calls.
alter table approvals add column second_reader_call_id uuid;

-- model.shadow_stop: what a shadow run kept to be graded goes when the run ends (22 section 16.8). It stands
-- behind the wall of each organization, where the admin app has no way in, so this removes it and shows nothing.
create function app.forget_shadow_answers(ended_run_id uuid) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  delete from run_content c using shadow_calls s, shadow_runs r
  where r.id = ended_run_id and r.ended_at is not null and s.shadow_run_id = r.id
    and c.org_id = s.org_id and c.shadow_call_id = s.id and c.is_shadow
$$;
select app.expose('app.forget_shadow_answers(uuid)', 'superseo_admin');

-- model.route_get: what became of the work of a task, as counts and nothing else (the table "What is watched"
-- of 22 section 16.8), for each pair that did it. The records behind them belong to the customers, and some are
-- walled, so the admin app gets numbers alone: how many, of how many, and for a rewritten draft the sum of the
-- distances from 0, the same, to 1. One organization that the call names is counted alone. The pair is that of
-- the last answer the run got for the task before the record was made. It is empty where the record names no run.
create function app.model_task_signals(of_task text, from_at timestamptz, until_at timestamptz)
returns table (signal text, provider text, model text, n bigint, of_all bigint, distance double precision)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with written as (
    select v.org_id, v.run_id, v.created_at, d.review_rounds > 0 as is_sent_back,
      edited.words is not null or coalesce(posted.distance, 0) > 0 as is_rewritten,
      greatest(
        case when edited.words is null or edited.words = v.words then 0
          else 1 - similarity(edited.words, v.words) end,
        coalesce(posted.distance, 0)
      )::double precision as distance
    from (
      select distinct on (org_id, draft_id) org_id, draft_id, version, run_id, created_at,
        concat_ws(' ', body, fields::text, change_set::text, brief::text) as words
      from draft_versions
      where of_task = 'drafter.write' and author_kind = 'platform_agent' and author_agent_type = 'drafter'
        and created_at >= from_at and created_at < until_at
        and (app.org_id() is null or org_id = app.org_id())
      order by org_id, draft_id, version desc
    ) v
    join drafts d on d.org_id = v.org_id and d.id = v.draft_id
    left join lateral (
      select concat_ws(' ', later.body, later.fields::text, later.change_set::text, later.brief::text) as words
      from draft_versions later
      where later.org_id = v.org_id and later.draft_id = v.draft_id and later.version > v.version
        and later.author_kind = 'person'
      order by later.version desc limit 1
    ) edited on true
    left join lateral (
      select p.suggestion_distance as distance from placements p
      join draft_versions suggested on suggested.org_id = p.org_id and suggested.id = p.draft_version_id
      where p.org_id = v.org_id and suggested.draft_id = v.draft_id and p.route = 'by_hand'
        and p.suggestion_distance is not null
      order by p.posted_at desc limit 1
    ) posted on true
  ), read_twice as (
    select a.org_id, a.second_reader_call_id, a.created_at, a.second_reader,
      a.decided_by is not null and a.state <> 'sent_back' as is_approved,
      a.standing_approval_id is not null and a.second_reader = 'agreed'
        and exists (select from placements p where p.org_id = a.org_id and p.approval_id = a.id) as is_out,
      exists (select from placements p
        where p.org_id = a.org_id and p.approval_id = a.id and p.state = 'removed') as is_taken_down
    from approvals a
    where of_task = 'reviewer.second' and a.second_reader is not null
      and a.created_at >= from_at and a.created_at < until_at
      and (app.org_id() is null or a.org_id = app.org_id())
  ), work (signal, org_id, run_id, call_id, at, is_so, distance) as (
    select 'sent_back', org_id, run_id, null::uuid, created_at, is_sent_back, null::double precision from written
    union all
    select 'rewritten', org_id, run_id, null, created_at, is_rewritten, distance from written
    union all
    select 'found_after', g.org_id, g.run_id, null, g.ran_at, exists (
        select from approvals a where a.org_id = g.org_id and a.draft_version_id = g.draft_version_id
          and a.state = 'sent_back' and a.decided_by is not null
      ), null
    from guardrail_checks g
    where of_task = 'reviewer.check' and g.check_key = 'reviewer' and g.result = 'pass'
      and g.ran_at >= from_at and g.ran_at < until_at and (app.org_id() is null or g.org_id = app.org_id())
    union all
    select 'disagreed', org_id, null, second_reader_call_id, created_at, second_reader = 'disagreed', null
    from read_twice where second_reader <> 'not_run'
    union all
    select 'approved_anyway', org_id, null, second_reader_call_id, created_at, is_approved, null
    from read_twice where second_reader = 'disagreed'
    union all
    select 'taken_down', org_id, null, second_reader_call_id, created_at, is_taken_down, null
    from read_twice where is_out
    union all
    select 'not_run', org_id, null, second_reader_call_id, created_at, second_reader = 'not_run', null
    from read_twice
    union all
    select 'corrected', org_id, sorted_run_id, null, sorted_at, sorted_by = 'person', null from mail_messages
    where of_task = 'sorter.classify' and sorted_by in ('model', 'person')
      and sorted_at >= from_at and sorted_at < until_at and (app.org_id() is null or org_id = app.org_id())
    union all
    select 'dismissed', org_id, scored_run_id, null, scored_at, dismissed_by is not null, null from opportunities
    where of_task = 'listener.score' and scored_at >= from_at and scored_at < until_at
      and (app.org_id() is null or org_id = app.org_id())
    union all
    select 'disputed', i.org_id, p.run_id, null, i.created_at, i.disputed_at is not null, null
    from plan_items i join plans p on p.org_id = i.org_id and p.id = i.plan_id
    where of_task = 'planner.plan' and i.proposed_by is null
      and i.created_at >= from_at and i.created_at < until_at
      and (app.org_id() is null or i.org_id = app.org_id())
    union all
    select 'changed', p.org_id, p.run_id, null, p.created_at, exists (
        select from product_profile next
        where next.org_id = p.org_id and next.product_id = p.product_id and next.version = p.version + 1
          and next.saved_by is not null
      ), null
    from product_profile p
    where of_task = 'learner.profile' and p.run_id is not null
      and p.created_at >= from_at and p.created_at < until_at
      and (app.org_id() is null or p.org_id = app.org_id())
    union all
    -- A post that the Operator reported as made, and that the live checks looked for (21 section 9).
    select 'not_there', s.org_id, s.run_id, null, s.ended_at, p.state = 'not_found', null
    from browser_sessions s
    join lateral (
      select state from placements
      where org_id = s.org_id and approval_id = s.approval_id and route = 'browser' and state <> 'recorded'
      order by posted_at desc limit 1
    ) p on true
    where of_task = 'operator.act' and s.state = 'finished' and s.end_reason = 'goal_met'
      and s.ended_at >= from_at and s.ended_at < until_at
      and (app.org_id() is null or s.org_id = app.org_id())
  )
  select w.signal, c.provider, c.model, count(*) filter (where w.is_so), count(*), sum(w.distance)
  from work w
  left join lateral (
    select m.provider, m.model from model_calls m
    where m.org_id = w.org_id and m.task = of_task and m.outcome = 'ok' and not m.is_shadow
      -- The ledger is kept by month, and no run waits for one.
      and m.created_at > w.at - interval '31 days'
      and (m.id = w.call_id or (m.run_id = w.run_id and m.created_at <= w.at))
    order by m.created_at desc limit 1
  ) c on w.run_id is not null or w.call_id is not null
  where app.is_admin_app()
  group by w.signal, c.provider, c.model
$$;
select app.expose('app.model_task_signals(text, timestamptz, timestamptz)', 'superseo_admin');
