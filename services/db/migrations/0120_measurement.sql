-- Measurement: chapter 27 section 13, with the fields of chapter 15 sections 3 to 6, 8, 9 and 12, of
-- chapter 10 section 3 and chapter 09 section 3 for the samples, and the states of chapter 21 sections 18,
-- 19 and 25.
--
-- Foreign keys to tables of other areas are in 0992_fks_measurement.sql.

-- ---------------------------------------------------------------------------------------------------
-- metric_defs: one metric of the catalog. 15 sections 3 and 7. The rows are part of the seed.
-- ---------------------------------------------------------------------------------------------------
create table metric_defs (
  id uuid primary key default gen_random_uuid(),
  key text not null unique constraint metric_defs_key_check check (key <> ''),
  name text not null default '',
  surface text not null constraint metric_defs_surface_check check (surface <> ''),
  unit text not null constraint metric_defs_unit_check check (unit <> ''),
  -- How days are added up, and over what (the definition that lineage shows).
  aggregation text not null constraint metric_defs_aggregation_check check (aggregation <> ''),
  definition text not null default '',
  -- Which sources can supply it. Empty for a number counted from the platform's own records.
  sources text[] not null default '{}',
  -- Under this base a value or a rate is not shown (15 section 7). Empty: no floor.
  floor numeric constraint metric_defs_floor_check check (floor >= 0),
  -- How many days behind its source runs. Empty: not a matter of days.
  fresh_days integer constraint metric_defs_fresh_days_check check (fresh_days >= 0),
  how_to_read text not null default '',
  never_conclude text not null default '',
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
);
comment on table metric_defs is 'One metric of the catalog';
select app.shape_platform('metric_defs');

-- ---------------------------------------------------------------------------------------------------
-- metric_sources: one thing that is collected for a product. 15 sections 3 and 4, 21 section 25.
-- ---------------------------------------------------------------------------------------------------
create table metric_sources (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  -- Empty for a source that needs no sign-in, such as a package counter.
  connection_id uuid,
  -- The kind of source: search_console, ga4, github_traffic and so on.
  source text not null constraint metric_sources_source_check check (source <> ''),
  -- The property, app, repository or package.
  target text not null default '',
  settings jsonb not null default '{}'
    constraint metric_sources_settings_check check (jsonb_typeof(settings) = 'object'),
  schedule jsonb not null default '{}'
    constraint metric_sources_schedule_check check (jsonb_typeof(schedule) = 'object'),
  is_on boolean not null default true,
  is_paid boolean not null default false,
  -- A schedule of paid readings is confirmed once, when it is set (15 section 4.2).
  paid_confirmed_at timestamptz,
  paid_confirmed_by uuid,
  paid_confirmed_via_login_id uuid,
  state text not null default 'ok'
    constraint metric_sources_state_check check (state in ('ok', 'late', 'at_risk')),
  state_reason text,
  state_changed_at timestamptz not null default app.now(),
  last_ok_at timestamptz,
  next_run_at timestamptz,
  -- How long the source itself remembers. Empty: it does not forget, or it is not stated.
  expires_after_days integer
    constraint metric_sources_expires_after_days_check check (expires_after_days > 0),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint metric_sources_org_id_key unique (org_id, id),
  constraint metric_sources_target_key unique (org_id, product_id, source, target),
  constraint metric_sources_paid_confirmed_by_fkey foreign key (org_id, paid_confirmed_by)
    references memberships (org_id, id) on delete set null (paid_confirmed_by)
);
create index metric_sources_connection_idx on metric_sources (org_id, connection_id);
create index metric_sources_due_idx on metric_sources (next_run_at) where is_on;
create index metric_sources_state_idx on metric_sources (state, last_ok_at) where is_on;
comment on table metric_sources is 'One thing that is collected for a product';
select app.shape_org('metric_sources', admin_read => 'all');

-- ---------------------------------------------------------------------------------------------------
-- collector_runs: one run of one collector. 15 sections 3 and 4.1.
-- ---------------------------------------------------------------------------------------------------
create table collector_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  metric_source_id uuid not null,
  state text not null default 'queued'
    constraint collector_runs_state_check check (state in ('queued', 'running', 'ok', 'failed')),
  -- Which try of the day this is. A failed run is tried five times in a day.
  attempt integer not null default 1 constraint collector_runs_attempt_check check (attempt >= 1),
  -- Empty for a run that the schedule started.
  requested_by uuid,
  requested_via_login_id uuid,
  started_at timestamptz,
  ended_at timestamptz,
  covered_from date,
  covered_to date,
  rows_read integer not null default 0 constraint collector_runs_rows_read_check check (rows_read >= 0),
  -- The raw response in object storage. It is kept for 13 months, or less where the organization says.
  raw_file_key text,
  raw_file_bytes bigint constraint collector_runs_raw_file_bytes_check check (raw_file_bytes >= 0),
  raw_file_deleted_at timestamptz,
  cost_micros bigint not null default 0 constraint collector_runs_cost_micros_check check (cost_micros >= 0),
  error text,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint collector_runs_org_id_key unique (org_id, id),
  constraint collector_runs_source_fkey foreign key (org_id, metric_source_id)
    references metric_sources (org_id, id) on delete cascade,
  constraint collector_runs_requested_by_fkey foreign key (org_id, requested_by)
    references memberships (org_id, id) on delete set null (requested_by),
  constraint collector_runs_ended_check check ((state in ('ok', 'failed')) = (ended_at is not null)),
  constraint collector_runs_error_check check (state <> 'failed' or error is not null),
  constraint collector_runs_covered_check check (covered_to >= covered_from)
);
create index collector_runs_source_idx on collector_runs (org_id, metric_source_id, created_at desc);
create index collector_runs_product_idx on collector_runs (org_id, product_id, created_at desc);
create index collector_runs_open_idx on collector_runs (state, created_at) where state in ('queued', 'running');
create index collector_runs_raw_kept_idx on collector_runs (created_at)
  where raw_file_key is not null and raw_file_deleted_at is null;
comment on table collector_runs is 'One run of one collector';
select app.shape_org('collector_runs', admin_read => 'all');

-- ---------------------------------------------------------------------------------------------------
-- metric_snapshots: one collected value. 15 sections 3, 6, 7.8 and 7.9. Only ever added to: a
-- corrected value is a new row that names the one it replaces.
-- ---------------------------------------------------------------------------------------------------
create table metric_snapshots (
  id uuid not null default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- Empty only for a value of the whole organization, such as ops.runway_days.
  product_id uuid,
  metric_key text not null constraint metric_snapshots_metric_key_check check (metric_key <> ''),
  -- The row of the catalog: that of outcome.* for each type of outcome.
  metric_def_key text not null
    generated always as (case when metric_key like 'outcome.%' then 'outcome.*' else metric_key end) stored
    references metric_defs (key),
  -- Which part of the value this is: the source that reported it, or "person" or "platform".
  source text not null constraint metric_snapshots_source_check check (source <> ''),
  -- The source's own day, in the source's own zone. Days are never converted.
  day date not null,
  time_zone text not null,
  dimensions jsonb not null default '{}'
    constraint metric_snapshots_dimensions_check check (jsonb_typeof(dimensions) = 'object'),
  -- Empty when the source withheld it, which is never a zero, or when the value is words.
  value numeric,
  -- An answer to "how did you hear about us", kept word for word (selfreport.source).
  text_value text,
  withheld boolean not null default false,
  -- The source may still revise this day.
  provisional boolean not null default false,
  fetched_at timestamptz not null default app.now(),
  -- The lineage: the run, the raw file and the row in it. All empty for what a person entered and for
  -- what the platform counted from its own records.
  collector_run_id uuid,
  raw_file_key text,
  raw_row bigint constraint metric_snapshots_raw_row_check check (raw_row >= 0),
  -- The row this one replaces. A partitioned table cannot be referred to by id alone.
  supersedes uuid,
  entered_by uuid,
  entered_via_login_id uuid,
  note text,
  created_at timestamptz not null default app.now(),
  primary key (id, fetched_at),
  constraint metric_snapshots_org_id_key unique (org_id, id, fetched_at),
  constraint metric_snapshots_run_fkey foreign key (org_id, collector_run_id)
    references collector_runs (org_id, id) on delete cascade,
  constraint metric_snapshots_entered_by_fkey foreign key (org_id, entered_by)
    references memberships (org_id, id) on delete set null (entered_by),
  constraint metric_snapshots_withheld_check check (not withheld or (value is null and text_value is null)),
  constraint metric_snapshots_value_check check (withheld or value is not null or text_value is not null),
  constraint metric_snapshots_supersedes_check check (supersedes <> id)
) partition by range (fetched_at);
create index metric_snapshots_series_idx on metric_snapshots (org_id, product_id, metric_key, day desc);
create index metric_snapshots_run_idx on metric_snapshots (org_id, collector_run_id);
create index metric_snapshots_supersedes_idx on metric_snapshots (org_id, supersedes) where supersedes is not null;
comment on table metric_snapshots is 'One collected value';
select app.shape_log('metric_snapshots');
select app.mark_monthly('metric_snapshots');

-- ---------------------------------------------------------------------------------------------------
-- samples: one repeated observation: an AI answer, a web results page or a store results page.
-- 15 sections 3 and 8, 10 sections 3 and 4, 09 section 3, 21 section 18. A row is planned first and
-- filled when the run is made. sampled_at is when the row was planned and never changes; asked_at is
-- when the question was asked or the page was read.
-- ---------------------------------------------------------------------------------------------------
create table samples (
  id uuid not null default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  sampled_at timestamptz not null default app.now(),
  kind text not null constraint samples_kind_check check (kind in ('ai_answer', 'web_rank', 'store_rank')),
  engine text not null constraint samples_engine_check check (engine <> ''),
  -- Country and language, and for an answer also signed in or not, the plan and the model's name as the
  -- interface showed it. For a rank the device.
  setting jsonb not null default '{}'
    constraint samples_setting_check check (jsonb_typeof(setting) = 'object'),
  state text not null default 'planned'
    constraint samples_state_check check (state in ('planned', 'ok', 'retrying', 'failed')),
  failed_reason text
    constraint samples_failed_reason_check check (failed_reason in
      ('challenged', 'signed_out', 'rate_limited', 'timeout', 'interface_changed', 'setting_mismatch')),
  asked_at timestamptz,

  -- An AI answer.
  prompt_id uuid,
  round_id uuid,
  run_no integer constraint samples_run_no_check check (run_no >= 1),
  interface text constraint samples_interface_check check (interface in ('consumer', 'api')),
  searched text constraint samples_searched_check check (searched in ('yes', 'no', 'unknown')),
  fanout_queries jsonb not null default '[]'
    constraint samples_fanout_queries_check check (jsonb_typeof(fanout_queries) = 'array'),
  named boolean,
  named_first boolean,
  named_by text constraint samples_named_by_check check (named_by in ('match', 'reader', 'person')),
  -- Whether it counts in the window's figure. False for an extra round.
  in_headline boolean,
  -- The key of the file with the full text of the answer, or of the results page as captured.
  raw text,
  reader_version text,
  adapter_version text,
  duration_ms integer constraint samples_duration_ms_check check (duration_ms >= 0),
  browser_session_id uuid,

  -- A rank reading.
  tracked_query_id uuid,
  in_top10 boolean,
  position integer constraint samples_position_check check (position >= 1),
  result_url text,
  ai_overview_shown boolean,
  -- A change is reported only after it was seen on two separate days (15 section 8.2).
  confirmed boolean not null default false,
  -- The reading that this one takes again. A partitioned table cannot be referred to by id alone.
  rechecks_sample_id uuid,
  -- A place below 10 is kept as low confidence.
  low_confidence boolean not null default false,
  -- A reading from a source that only approximates the store's own order.
  approximate boolean not null default false,
  -- The reading disagrees with Search Console in direction.
  flagged boolean not null default false,

  -- The raw files: screenshot and accessibility tree. Kept 13 months, then removed.
  screenshot_key text,
  tree_key text,
  files_deleted_at timestamptz,
  cost_micros bigint not null default 0 constraint samples_cost_micros_check check (cost_micros >= 0),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  primary key (id, sampled_at),
  constraint samples_org_id_key unique (org_id, id, sampled_at),
  -- A partitioned table has its time in every key, so app.plan_run_once holds the rule that one run of a round
  -- is planned once. This is the index it looks in.
  constraint samples_run_key unique (org_id, round_id, prompt_id, engine, run_no, sampled_at),
  constraint samples_answer_check
    check (kind <> 'ai_answer' or (prompt_id is not null and round_id is not null and run_no is not null
      and interface is not null and tracked_query_id is null)),
  constraint samples_rank_check check (kind = 'ai_answer' or tracked_query_id is not null),
  constraint samples_reason_check
    check ((state <> 'failed' or failed_reason is not null) and (state not in ('planned', 'ok') or failed_reason is null))
) partition by range (sampled_at);
create index samples_product_idx on samples (org_id, product_id, kind, sampled_at desc);
create index samples_prompt_idx on samples (org_id, prompt_id, engine, sampled_at desc) where prompt_id is not null;
create index samples_round_idx on samples (org_id, round_id) where round_id is not null;
create index samples_query_idx on samples (org_id, tracked_query_id, sampled_at desc)
  where tracked_query_id is not null;
create index samples_session_idx on samples (org_id, browser_session_id) where browser_session_id is not null;
create index samples_due_idx on samples (sampled_at) where state in ('planned', 'retrying');
comment on table samples is 'One repeated observation: an AI answer, a web results page or a store results page';
create index samples_files_kept_idx on samples (sampled_at)
  where (screenshot_key is not null or tree_key is not null) and files_deleted_at is null;
select app.shape_org('samples');
select app.mark_monthly('samples');

-- One run of a round is planned once, also when the job that plans the round is tried again at a later
-- moment. The lock makes two jobs that plan the same round take turns.
create function app.plan_run_once() returns trigger
language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('samples of round ' || new.round_id, 0));
  if exists (
    select from public.samples s
    where s.org_id = new.org_id and s.round_id = new.round_id and s.prompt_id = new.prompt_id
      and s.engine = new.engine and s.run_no = new.run_no and s.id <> new.id
  ) then
    raise exception 'This run of the round is planned already'
      using errcode = 'unique_violation', table = 'samples', constraint = 'samples_run_key';
  end if;
  return new;
end
$$;
create trigger plan_run_once before insert or update of round_id, prompt_id, engine, run_no on samples
  for each row when (new.round_id is not null) execute function app.plan_run_once();

-- ---------------------------------------------------------------------------------------------------
-- link_clicks: one day of one short link. 15 sections 3 and 9.2. Nothing about the visitor.
-- ---------------------------------------------------------------------------------------------------
create table link_clicks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  link_id uuid not null,
  day date not null,
  clicks integer not null default 0 constraint link_clicks_clicks_check check (clicks >= 0),
  clicks_automatic integer not null default 0
    constraint link_clicks_clicks_automatic_check check (clicks_automatic >= 0),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint link_clicks_day_key unique (org_id, link_id, day),
  constraint link_clicks_automatic_of_clicks_check check (clicks_automatic <= clicks)
);
create index link_clicks_product_idx on link_clicks (org_id, product_id, day desc);
comment on table link_clicks is 'One day of one short link';
select app.shape_org('link_clicks');

-- ---------------------------------------------------------------------------------------------------
-- annotations: one dated mark that numbers are read against. 15 sections 3 and 5. A mark for an
-- outside event of the platform carries no organization. Each engine names the kinds it writes.
-- ---------------------------------------------------------------------------------------------------
create table annotations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  product_id uuid,
  -- What the mark is on: a page, a listing in one language, a repository. Empty: everything.
  subject text not null default '',
  kind text not null constraint annotations_kind_check check (kind ~ '^[a-z][a-z0-9_]*$'),
  starts_on date not null,
  -- Empty: still running.
  ends_on date,
  -- Who or what wrote the mark: an engine, a collector, a person.
  source text not null constraint annotations_source_check check (source <> ''),
  note text not null default '',
  -- Changes that are judged together (15 section 5).
  bundle_id uuid,
  created_by uuid,
  created_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint annotations_created_by_fkey foreign key (org_id, created_by)
    references memberships (org_id, id) on delete set null (created_by),
  constraint annotations_dates_check check (ends_on >= starts_on),
  constraint annotations_platform_check
    check (org_id is not null or (product_id is null and created_by is null and created_via_login_id is null))
);
create index annotations_product_idx on annotations (org_id, product_id, starts_on desc);
create index annotations_subject_idx on annotations (org_id, subject, starts_on desc);
-- The daily reading of an outside event finds the mark it made before.
create unique index annotations_platform_key on annotations (source, kind, subject, starts_on)
  where org_id is null;
create index annotations_bundle_idx on annotations (org_id, bundle_id) where bundle_id is not null;
comment on table annotations is 'One dated mark that numbers are read against';
select app.shape_org('annotations', admin_write => 'named', platform_rows => 'shared');

-- A mark for an outside event that a job read, such as a ranking update: made, or brought up to date.
create function app.save_platform_annotation(
  mark_kind text, mark_source text, mark_subject text, mark_starts_on date, mark_ends_on date, mark_note text
) returns uuid
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  insert into annotations (org_id, kind, source, subject, starts_on, ends_on, note)
  values (null, mark_kind, mark_source, mark_subject, mark_starts_on, mark_ends_on, mark_note)
  on conflict (source, kind, subject, starts_on) where org_id is null
  do update set ends_on = excluded.ends_on, note = excluded.note
  returning id
$$;
select app.expose('app.save_platform_annotation(text, text, text, date, date, text)', 'superseo_api', 'superseo_system');

-- ---------------------------------------------------------------------------------------------------
-- mechanism_checks: one check that a task or a placement did what it must do first. 15 section 11.2.
-- ---------------------------------------------------------------------------------------------------
create table mechanism_checks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  task_id uuid,
  placement_id uuid,
  -- What proves it: search.indexed, placement.live, placement.visits and so on.
  check_key text not null constraint mechanism_checks_check_key_check check (check_key <> ''),
  -- The same in words, with what counts as fired.
  description text not null default '',
  due_by date not null,
  result text not null default 'unknown'
    constraint mechanism_checks_result_check check (result in ('fired', 'did_not_fire', 'unknown')),
  -- Empty until it was looked at.
  checked_at timestamptz,
  evidence jsonb not null default '[]'
    constraint mechanism_checks_evidence_check check (jsonb_typeof(evidence) = 'array'),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint mechanism_checks_org_id_key unique (org_id, id),
  constraint mechanism_checks_target_check check (task_id is not null or placement_id is not null),
  constraint mechanism_checks_result_read_check check (result = 'unknown' or checked_at is not null)
);
create unique index mechanism_checks_task_idx on mechanism_checks (org_id, task_id, check_key)
  where task_id is not null and placement_id is null;
create unique index mechanism_checks_placement_idx on mechanism_checks (org_id, placement_id, check_key)
  where placement_id is not null;
create index mechanism_checks_task_all_idx on mechanism_checks (org_id, task_id);
create index mechanism_checks_product_idx on mechanism_checks (org_id, product_id, due_by);
create index mechanism_checks_due_idx on mechanism_checks (due_by) where checked_at is null;
comment on table mechanism_checks is 'One check that a task or placement did what it must do first';
select app.shape_org('mechanism_checks');

-- ---------------------------------------------------------------------------------------------------
-- readings: one product's reading of one 28-day block. 15 sections 3 and 5, 21 section 25.
-- ---------------------------------------------------------------------------------------------------
create table readings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  block_start date not null,
  block_end date not null,
  -- Seven days after the block closes. A late source may hold the reading up to 7 days more.
  due_on date not null,
  state text not null default 'due'
    constraint readings_state_check check (state in ('due', 'read', 'read_again')),
  read_at timestamptz,
  read_again_at timestamptz,
  -- The metrics that were missing when the reading was made without a late source.
  missing_metrics text[] not null default '{}',
  -- The Analyst's run, and the run that read the block once more.
  run_id uuid,
  read_again_run_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint readings_org_id_key unique (org_id, id),
  constraint readings_block_key unique (org_id, product_id, block_start),
  constraint readings_block_check check (block_end = block_start + 27 and due_on > block_end),
  constraint readings_read_check check ((state = 'due') = (read_at is null)),
  constraint readings_read_again_check check ((state = 'read_again') = (read_again_at is not null))
);
create index readings_due_idx on readings (due_on) where state = 'due';
create index readings_run_idx on readings (org_id, run_id) where run_id is not null;
comment on table readings is 'One product''s reading of one 28-day block';
select app.shape_org('readings');

-- ---------------------------------------------------------------------------------------------------
-- revisions: one proposed change to a campaign, as a diff. 15 sections 3 and 12.3, 21 sections 19
-- and 26.
-- ---------------------------------------------------------------------------------------------------
create table revisions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  campaign_id uuid not null,
  -- The reading that proposed it. Empty: a person or an agent proposed it between readings.
  reading_id uuid,
  -- What it changes: a page, a listing, a setting of the campaign. One open revision for each.
  subject text not null constraint revisions_subject_check check (subject <> ''),
  -- The insights behind it. A revision with none is refused.
  insight_ids uuid[] not null constraint revisions_insight_ids_check check (cardinality(insight_ids) > 0),
  diff jsonb not null constraint revisions_diff_check check (jsonb_typeof(diff) in ('object', 'array')),
  reasoning text not null,
  expected_effect text not null,
  risk text not null default '',
  -- It discards a whole campaign, which cannot be undone and is never decided by default.
  discards_campaign boolean not null default false,
  -- The default takes only the platform's own recommendation (15 section 12.3).
  origin text not null default 'platform'
    constraint revisions_origin_check check (origin in ('platform', 'person', 'coding_agent')),
  proposed_by uuid,
  proposed_via_login_id uuid,
  run_id uuid,
  state text not null default 'proposed'
    constraint revisions_state_check
    check (state in ('proposed', 'in_discussion', 'accepted', 'applied', 'rejected', 'expired')),
  -- Who decided and when. Both empty on a decision taken by default.
  decided_by uuid,
  decided_via_login_id uuid,
  decided_at timestamptz,
  rejected_reason text,
  answer_by timestamptz not null,
  default_action text not null
    constraint revisions_default_action_check check (default_action in ('accept', 'wait')),
  defaulted_at timestamptz,
  undone_at timestamptz,
  undone_by uuid,
  undone_via_login_id uuid,
  undo_reason text,
  applied_at timestamptz,
  -- Why an accepted revision could not be applied yet.
  not_applied_reason text,
  -- The open revision on the same subject that this one replaced.
  replaces_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint revisions_org_id_key unique (org_id, id),
  constraint revisions_reading_fkey foreign key (org_id, reading_id)
    references readings (org_id, id) on delete set null (reading_id),
  constraint revisions_replaces_fkey foreign key (org_id, replaces_id)
    references revisions (org_id, id) on delete set null (replaces_id),
  constraint revisions_proposed_by_fkey foreign key (org_id, proposed_by)
    references memberships (org_id, id) on delete set null (proposed_by),
  constraint revisions_decided_by_fkey foreign key (org_id, decided_by)
    references memberships (org_id, id) on delete set null (decided_by),
  constraint revisions_undone_by_fkey foreign key (org_id, undone_by)
    references memberships (org_id, id) on delete set null (undone_by),
  constraint revisions_wait_check
    check (default_action = 'wait'
      or (not discards_campaign and origin = 'platform' and state <> 'in_discussion')),
  constraint revisions_rejected_check check (state <> 'rejected' or coalesce(rejected_reason, '') <> ''),
  constraint revisions_applied_check check ((state = 'applied') = (applied_at is not null)),
  constraint revisions_defaulted_check check (defaulted_at is null or state in ('accepted', 'applied'))
);
create unique index revisions_one_open_idx on revisions (org_id, campaign_id, subject)
  where state in ('proposed', 'in_discussion');
create index revisions_campaign_idx on revisions (org_id, campaign_id, created_at desc);
create index revisions_product_idx on revisions (org_id, product_id, state);
create index revisions_reading_idx on revisions (org_id, reading_id);
create index revisions_answer_idx on revisions (answer_by) where state = 'proposed' and default_action = 'accept';
comment on table revisions is 'One proposed change to a campaign, as a diff';
select app.shape_org('revisions');

-- ---------------------------------------------------------------------------------------------------
-- insights: one thing the numbers show. 15 sections 3 and 12, 21 section 19, 10 section 5.7.
-- ---------------------------------------------------------------------------------------------------
create table insights (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  campaign_id uuid,
  -- Empty for an insight that no 28-day reading wrote, such as one of a sampling round.
  reading_id uuid,
  surface text not null constraint insights_surface_check check (surface <> ''),
  -- Such as answer_gap or source_lost. Each engine names its own.
  kind text not null constraint insights_kind_check check (kind <> ''),
  -- The sentence holds slots. Each is bound to a lineage reference, so no number is typed.
  sentence text not null constraint insights_sentence_check check (sentence <> ''),
  slots jsonb not null default '{}'
    constraint insights_slots_check check (jsonb_typeof(slots) = 'object'),
  evidence jsonb not null default '[]'
    constraint insights_evidence_check check (jsonb_typeof(evidence) = 'array'),
  confidence text not null
    constraint insights_confidence_check
    check (confidence in ('fact', 'measured', 'likely', 'possible', 'too_few_to_tell')),
  confidence_reason text not null,
  mechanism text not null default '',
  other_explanations text[] not null default '{}',
  state text not null default 'new'
    constraint insights_state_check check (state in ('new', 'disputed', 'dismissed', 'acted', 'superseded')),
  revision_id uuid,
  run_id uuid,
  objection text,
  disputed_by uuid,
  disputed_via_login_id uuid,
  disputed_at timestamptz,
  dismissed_by uuid,
  dismissed_via_login_id uuid,
  dismissed_at timestamptz,
  superseded_by uuid,
  superseded_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint insights_org_id_key unique (org_id, id),
  constraint insights_reading_fkey foreign key (org_id, reading_id)
    references readings (org_id, id) on delete set null (reading_id),
  constraint insights_revision_fkey foreign key (org_id, revision_id)
    references revisions (org_id, id) on delete set null (revision_id),
  constraint insights_superseded_by_fkey foreign key (org_id, superseded_by)
    references insights (org_id, id) on delete set null (superseded_by),
  constraint insights_disputed_by_fkey foreign key (org_id, disputed_by)
    references memberships (org_id, id) on delete set null (disputed_by),
  constraint insights_dismissed_by_fkey foreign key (org_id, dismissed_by)
    references memberships (org_id, id) on delete set null (dismissed_by),
  constraint insights_disputed_check check (state <> 'disputed' or coalesce(objection, '') <> '')
);
create index insights_product_idx on insights (org_id, product_id, state, created_at desc);
create index insights_campaign_idx on insights (org_id, campaign_id);
create index insights_reading_idx on insights (org_id, reading_id);
create index insights_revision_idx on insights (org_id, revision_id);
comment on table insights is 'One thing the numbers show';
select app.shape_org('insights');
