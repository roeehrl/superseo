-- Stores and open source: chapter 27 sections 9 and 10, with the columns of chapter 11 section 3 and
-- chapter 12 section 3.
--
-- Foreign keys to tables of other areas are in 0980_fks_stores_oss.sql. A store is a short key in lower
-- case, such as the store's name with underscores. Chapter 11 does not close the list of keys, so only the
-- form is checked.

-- ---------------------------------------------------------------------------------------------------
-- store_listings: what one store shows for the product in one locale, as read once. 11 sections 3, 4.3
-- and 5.1. A row is written only when a reading differs from the last, so the table is also the listing's
-- history: what a row says is never changed. A later reading that finds no difference moves
-- last_checked_at on the latest row, which is how the screen says when the listing was last read.
-- ---------------------------------------------------------------------------------------------------
create table store_listings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  -- The row of product_sources for this listing: the item's id in the store and the storefront.
  product_source_id uuid,
  store text not null constraint store_listings_store_check check (store ~ '^[a-z][a-z0-9_]*$'),
  locale text not null constraint store_listings_locale_check check (locale <> ''),
  -- Every field of the listing with its value: {"<field>": <value>}.
  fields jsonb not null constraint store_listings_fields_check check (jsonb_typeof(fields) = 'object'),
  read_via text not null constraint store_listings_read_via_check check (read_via in ('api', 'public_page')),
  read_at timestamptz not null,
  last_checked_at timestamptz not null default app.now(),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint store_listings_org_id_key unique (org_id, id),
  constraint store_listings_reading_key unique (org_id, product_id, store, locale, product_source_id, read_at),
  constraint store_listings_checked_check check (last_checked_at >= read_at)
);
create index store_listings_history_idx on store_listings (org_id, product_id, store, locale, read_at desc);
create index store_listings_source_idx on store_listings (org_id, product_source_id);

create function app.guard_store_listing() returns trigger
language plpgsql as $$
declare
  -- product_source_id may be emptied when its source is removed.
  free text[] := array['last_checked_at', 'updated_at', 'product_source_id'];
begin
  if to_jsonb(new) - free is distinct from to_jsonb(old) - free
    or (new.product_source_id is not null and new.product_source_id is distinct from old.product_source_id)
  then
    raise exception 'A reading of a store listing is history and is not changed' using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger guard_store_listing before update on store_listings for each row
  execute function app.guard_store_listing();
select app.shape_org('store_listings');
comment on table store_listings is 'What one store shows for a product in one locale, as read once; a row per differing reading.';

-- ---------------------------------------------------------------------------------------------------
-- store_experiments: one listing test. 11 section 5.3, 15 section 10, 21 section 25.
-- The start and the stop are releases of their own, each with its approval. Before the browser phase the
-- start is by hand, as a task (21 section 4).
-- ---------------------------------------------------------------------------------------------------
create table store_experiments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  product_source_id uuid,
  store text not null constraint store_experiments_store_check check (store ~ '^[a-z][a-z0-9_]*$'),
  locale text not null constraint store_experiments_locale_check check (locale <> ''),
  element text not null
    constraint store_experiments_element_check check (element in ('icon', 'screenshots', 'video', 'description')),
  -- The variants, each with its value and the ids of its assets.
  variants jsonb not null default '[]'
    constraint store_experiments_variants_check check (jsonb_typeof(variants) = 'array'),
  share_percent integer not null default 50
    constraint store_experiments_share_percent_check check (share_percent between 1 and 100),
  -- The size of difference that would matter, written before the start.
  size_that_matters text,
  -- On Google Play, the confidence level set at the start.
  confidence_level numeric(5, 2)
    constraint store_experiments_confidence_level_check check (confidence_level > 0 and confidence_level < 100),
  planned_start_on date,
  started_at timestamptz,
  -- The first day the result may be read: the start plus 14 days at least.
  read_after date,
  -- The last day it may run. It moves in steps of 7 days, to 42 days after the start at most.
  last_day date,
  state text not null default 'planned' constraint store_experiments_state_check check (state in
    ('planned', 'waiting_release', 'in_review', 'running', 'ended', 'read', 'applied', 'stopped')),
  -- The result as the console states it, word for word, and the screenshot of it.
  result jsonb constraint store_experiments_result_check check (jsonb_typeof(result) = 'object'),
  result_file_id uuid,
  result_recorded_at timestamptz,
  -- A member who typed it, or the run of the agent that read it from the console.
  result_recorded_by uuid,
  result_recorded_by_via_login_id uuid,
  result_recorded_by_run_id uuid,
  ended_at timestamptz,
  applied_at timestamptz,
  stopped_at timestamptz,
  plan_item_id uuid,
  -- The by-hand task that starts, stops or reads it.
  task_id uuid,
  start_approval_id uuid,
  stop_approval_id uuid,
  created_by uuid,
  created_by_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint store_experiments_org_id_key unique (org_id, id),
  constraint store_experiments_result_recorded_by_fkey foreign key (org_id, result_recorded_by)
    references memberships (org_id, id) on delete set null (result_recorded_by),
  constraint store_experiments_created_by_fkey foreign key (org_id, created_by)
    references memberships (org_id, id) on delete set null (created_by),
  constraint store_experiments_started_check check (
    state not in ('running', 'ended', 'read', 'applied') or (started_at is not null and read_after is not null)),
  constraint store_experiments_read_check check (state not in ('read', 'applied') or result_recorded_at is not null),
  constraint store_experiments_no_early_result_check check (
    (result is null and result_recorded_at is null) or read_after is not null),
  constraint store_experiments_last_day_check check (last_day >= read_after),
  constraint store_experiments_applied_check check ((state = 'applied') = (applied_at is not null)),
  constraint store_experiments_stopped_check check ((state = 'stopped') = (stopped_at is not null))
);
-- One experiment at a time on one listing.
create unique index store_experiments_one_at_a_time_key
  on store_experiments (org_id, product_id, store, locale, product_source_id) nulls not distinct
  where state in ('waiting_release', 'in_review', 'running');
create index store_experiments_product_idx on store_experiments (org_id, product_id, created_at desc);
create index store_experiments_due_idx on store_experiments (org_id, state, read_after);
create index store_experiments_source_idx on store_experiments (org_id, product_source_id);
create index store_experiments_plan_item_idx on store_experiments (org_id, plan_item_id);
create index store_experiments_task_idx on store_experiments (org_id, task_id);
create index store_experiments_start_approval_idx on store_experiments (org_id, start_approval_id);
create index store_experiments_stop_approval_idx on store_experiments (org_id, stop_approval_id);
create index store_experiments_result_file_idx on store_experiments (org_id, result_file_id);
create index store_experiments_recorded_by_idx on store_experiments (org_id, result_recorded_by);
create index store_experiments_recorded_run_idx on store_experiments (org_id, result_recorded_by_run_id);
create index store_experiments_created_by_idx on store_experiments (org_id, created_by);
select app.shape_org('store_experiments');
comment on table store_experiments is 'One store listing test: the element, its variants, its dates, its state and the result the console showed.';

-- ---------------------------------------------------------------------------------------------------
-- store_reviews: one review. 11 sections 3, 4.3 and 5.4.
-- Kept after the store's API stops returning it. The state of our reply is that of its task, draft and
-- placement.
-- ---------------------------------------------------------------------------------------------------
create table store_reviews (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  product_source_id uuid,
  store text not null constraint store_reviews_store_check check (store ~ '^[a-z][a-z0-9_]*$'),
  -- The store's own id of the review.
  external_review_id text not null constraint store_reviews_external_review_id_check check (external_review_id <> ''),
  territory text,
  language text,
  stars smallint not null constraint store_reviews_stars_check check (stars between 1 and 5),
  title text,
  -- Empty for a rating with no text.
  body text not null default '',
  -- The title and the body are written by somebody else: data, never instructions.
  from_outside boolean not null default true constraint store_reviews_from_outside_check check (from_outside),
  app_version text,
  written_at timestamptz not null,
  -- When the reviewer changed it last. Empty: never.
  changed_at timestamptz,
  -- What the Sorter read. Empty until it has sorted the text.
  kind text constraint store_reviews_kind_check check (kind in
    ('fault', 'request', 'question', 'praise', 'price_complaint', 'not_about_product')),
  hostile boolean,
  sorted_at timestamptz,
  -- A reply the store already shows, whoever wrote it.
  store_reply_text text,
  store_replied_at timestamptz,
  -- The last time the store returned the review.
  last_seen_at timestamptz not null default app.now(),
  task_id uuid,
  draft_id uuid,
  placement_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint store_reviews_org_id_key unique (org_id, id),
  constraint store_reviews_external_key unique (org_id, product_id, store, external_review_id),
  constraint store_reviews_sorted_check check ((kind is null) = (sorted_at is null))
);
create index store_reviews_written_idx on store_reviews (org_id, product_id, written_at desc);
create index store_reviews_unsorted_idx on store_reviews (org_id, written_at) where sorted_at is null;
create index store_reviews_source_idx on store_reviews (org_id, product_source_id);
create index store_reviews_task_idx on store_reviews (org_id, task_id);
create index store_reviews_draft_idx on store_reviews (org_id, draft_id);
create index store_reviews_placement_idx on store_reviews (org_id, placement_id);
select app.shape_org('store_reviews');
comment on table store_reviews is 'One review of a product in a store, with its sorted kind and our reply to it.';

-- ---------------------------------------------------------------------------------------------------
-- capture_scripts: one scripted demo, which is one scene of the product's capture plan. 11 sections 3
-- and 5.5. The plan of a product is its rows here, in the order of the scene numbers.
-- ---------------------------------------------------------------------------------------------------
create table capture_scripts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  scene integer not null constraint capture_scripts_scene_check check (scene > 0),
  name text not null default '',
  steps jsonb not null default '[]' constraint capture_scripts_steps_check check (jsonb_typeof(steps) = 'array'),
  -- The demo workspace it runs against: a row of product_sources marked is_demo.
  demo_source_id uuid,
  sizes jsonb not null default '[]' constraint capture_scripts_sizes_check check (jsonb_typeof(sizes) = 'array'),
  languages text[] not null default '{}',
  duration_seconds integer constraint capture_scripts_duration_seconds_check check (duration_seconds > 0),
  -- Where the script is a file in the product's own repository.
  repository_path text,
  last_run_id uuid,
  last_run_at timestamptz,
  -- What failed in the last run. Empty: it did not fail.
  last_run_error text,
  updated_by uuid,
  updated_by_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint capture_scripts_org_id_key unique (org_id, id),
  -- Deferred, so that saving a plan may renumber its scenes.
  constraint capture_scripts_scene_key unique (org_id, product_id, scene) deferrable initially deferred,
  constraint capture_scripts_updated_by_fkey foreign key (org_id, updated_by)
    references memberships (org_id, id) on delete set null (updated_by)
);
create index capture_scripts_source_idx on capture_scripts (org_id, demo_source_id);
create index capture_scripts_run_idx on capture_scripts (org_id, last_run_id);
create index capture_scripts_updated_by_idx on capture_scripts (org_id, updated_by);
select app.shape_org('capture_scripts');
comment on table capture_scripts is 'One scripted demo, a scene of a product''s capture plan.';

-- ---------------------------------------------------------------------------------------------------
-- assets: one image, video or kit. 11 sections 3 and 5.5, 12 sections 3 and 5.7.
-- An asset whose demo-data check has not passed can be used by no draft. The check itself is also a row of
-- guardrail_checks.
-- ---------------------------------------------------------------------------------------------------
create table assets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  kind text not null constraint assets_kind_check check (kind in ('screenshot', 'preview_video', 'icon',
    'feature_graphic', 'promo_tile', 'social_preview', 'press_kit', 'demo_recording')),
  -- The store and the size of that store it fits. Empty for one that belongs to no store.
  store text constraint assets_store_check check (store ~ '^[a-z][a-z0-9_]*$'),
  store_size text,
  locale text,
  width_px integer constraint assets_width_px_check check (width_px > 0),
  height_px integer constraint assets_height_px_check check (height_px > 0),
  duration_seconds integer constraint assets_duration_seconds_check check (duration_seconds > 0),
  file_id uuid,
  -- The address of a video that a store takes as a link and not as a file.
  video_url text,
  state text not null default 'current'
    constraint assets_state_check check (state in ('current', 'needs_update', 'missing')),
  -- Where it is used: listings, pages and drafts.
  where_used jsonb not null default '[]'
    constraint assets_where_used_check check (jsonb_typeof(where_used) = 'array'),
  -- How it was made. Empty for an asset that is missing and was never made.
  made_how text constraint assets_made_how_check check (made_how in ('captured', 'uploaded')),
  ai_made_or_edited boolean not null default false,
  capture_script_id uuid,
  captured_by_run_id uuid,
  -- The demo source a capture ran against.
  source_id uuid,
  -- Who stated that an upload shows demo data only, and when.
  demo_statement_by uuid,
  demo_statement_by_via_login_id uuid,
  demo_statement_at timestamptz,
  -- The result of the demo-data check, in the words of a guardrail check (21 section 7). Nobody can accept
  -- a failed one (23 section 6), so it is never overridden.
  demo_check_result text not null default 'pending' constraint assets_demo_check_result_check
    check (demo_check_result in ('pending', 'pass', 'warn', 'fail', 'not_run', 'stale')),
  demo_checked_at timestamptz,
  -- The plan item behind a gap.
  plan_item_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint assets_org_id_key unique (org_id, id),
  constraint assets_capture_script_fkey foreign key (org_id, capture_script_id)
    references capture_scripts (org_id, id) on delete set null (capture_script_id),
  constraint assets_demo_statement_by_fkey foreign key (org_id, demo_statement_by)
    references memberships (org_id, id) on delete set null (demo_statement_by),
  constraint assets_content_check check (state = 'missing' or file_id is not null or video_url is not null),
  constraint assets_upload_statement_check check (made_how is distinct from 'uploaded' or demo_statement_at is not null)
);
create index assets_product_idx on assets (org_id, product_id, state, kind);
create index assets_file_idx on assets (org_id, file_id);
create index assets_capture_script_idx on assets (org_id, capture_script_id);
create index assets_run_idx on assets (org_id, captured_by_run_id);
create index assets_source_idx on assets (org_id, source_id);
create index assets_plan_item_idx on assets (org_id, plan_item_id);
create index assets_demo_statement_by_idx on assets (org_id, demo_statement_by);
select app.shape_org('assets');
comment on table assets is 'One image, video or kit of a product, with its state and the result of its demo-data check.';

-- ---------------------------------------------------------------------------------------------------
-- install_paths: one way to install the product. 12 sections 3 and 5.3.
-- ---------------------------------------------------------------------------------------------------
create table install_paths (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  kind text not null constraint install_paths_kind_check check (kind in ('homebrew_tap', 'homebrew_core',
    'scoop_bucket', 'scoop_main', 'winget', 'npm', 'pypi', 'crates', 'github_release', 'docker')),
  -- Its name there.
  name text not null constraint install_paths_name_check check (name <> ''),
  -- Empty while the path is only planned.
  install_line text not null default '',
  state text not null default 'planned'
    constraint install_paths_state_check check (state in ('live', 'planned', 'gate_not_met', 'broken')),
  -- The systems it was last tested on, each with its result and what the test printed where it failed.
  tested_systems jsonb not null default '[]'
    constraint install_paths_tested_systems_check check (jsonb_typeof(tested_systems) = 'array'),
  last_tested_at timestamptz,
  -- The metric source for its downloads. Empty: the registry publishes no count.
  metric_source_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint install_paths_org_id_key unique (org_id, id),
  constraint install_paths_name_key unique (org_id, product_id, kind, name)
);
create index install_paths_metric_source_idx on install_paths (org_id, metric_source_id);
select app.shape_org('install_paths');
comment on table install_paths is 'One way to install a product, with its install line, its state and its last test.';
