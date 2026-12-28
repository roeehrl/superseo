-- Search and AI answers: chapter 27 sections 7 and 8, with the columns of chapter 9 section 3 and
-- chapter 10 section 3, and the states of chapter 21 sections 18, 25 and 26.
--
-- Every row carries org_id and product_id. The keys to tables of other areas, products among them, are in
-- 0960_fks_search_answers.sql. One answer and one reading of a results page are rows of samples.

-- ---------------------------------------------------------------------------------------------------
-- page_sets: one set of pages built from one template and one dataset. 09 sections 3 and 5.2.
-- A set leaves the pilot only after a person's review of it is recorded. That is never taken by default.
-- ---------------------------------------------------------------------------------------------------
create table page_sets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  name text not null default '',
  dataset_source text not null constraint page_sets_dataset_source_check check (dataset_source <> ''),
  required_fields text[] not null default '{}',
  -- The share of required_fields that a page must have filled to be rendered at all.
  completeness_min numeric(4, 3) not null
    constraint page_sets_completeness_min_check check (completeness_min between 0 and 1),
  intent text not null default '',
  pilot_size integer not null
    constraint page_sets_pilot_size_check check (pilot_size between 25 and 50),
  kill_rule text not null constraint page_sets_kill_rule_check check (kill_rule <> ''),
  state text not null default 'proposed'
    constraint page_sets_state_check check (state in ('proposed', 'pilot', 'expanding', 'frozen', 'retired')),
  pilot_started_at timestamptz,
  pilot_reviewed_at timestamptz,
  pilot_reviewed_by uuid,
  pilot_reviewed_via_login_id uuid,
  pilot_review text not null default '',
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint page_sets_org_id_key unique (org_id, id),
  constraint page_sets_pilot_reviewed_by_fkey foreign key (org_id, pilot_reviewed_by)
    references memberships (org_id, id) on delete set null (pilot_reviewed_by),
  constraint page_sets_expanding_check check (state <> 'expanding' or pilot_reviewed_at is not null)
);
create index page_sets_product_idx on page_sets (org_id, product_id, state);
comment on table page_sets is 'One set of pages built from one template and one dataset';
select app.shape_org('page_sets');

-- ---------------------------------------------------------------------------------------------------
-- site_pages: one page of the product's own site. 09 sections 3, 5.1 and 5.5.
-- ---------------------------------------------------------------------------------------------------
create table site_pages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  -- The source that is the site the page belongs to.
  source_id uuid,
  url text not null constraint site_pages_url_check check (url <> ''),
  canonical_url text,
  -- The canonical address that the search engine chose, and when it last crawled the page.
  google_canonical_url text,
  last_crawled_at timestamptz,
  kind text not null default 'other'
    constraint site_pages_kind_check
    check (kind in ('home', 'product', 'guide', 'comparison', 'tool', 'docs', 'glossary', 'set_member', 'other')),
  language text,
  title text not null default '',
  -- The file or template behind the page. Empty: a change to it is a written brief.
  repo_path text,
  query_group_id uuid,
  page_set_id uuid,
  content_hash text,
  content_changed_at timestamptz,
  lastmod_declared timestamptz,
  -- Indexed, or the reason the search engine states why not.
  index_state text,
  index_checked_at timestamptz,
  state text not null default 'new'
    constraint site_pages_state_check
    check (state in ('new', 'ok', 'needs_refresh', 'competing', 'weak', 'retired')),
  -- Why the page needs a refresh, competes or is weak.
  state_reason text not null default '',
  -- A person marked it to be left alone.
  left_alone boolean not null default false,
  last_fetched_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint site_pages_org_id_key unique (org_id, id),
  constraint site_pages_url_key unique (org_id, product_id, url),
  constraint site_pages_page_set_fkey foreign key (org_id, page_set_id)
    references page_sets (org_id, id) on delete set null (page_set_id)
);
create index site_pages_state_idx on site_pages (org_id, product_id, state);
create index site_pages_group_idx on site_pages (org_id, query_group_id) where query_group_id is not null;
create index site_pages_set_idx on site_pages (org_id, page_set_id) where page_set_id is not null;
create index site_pages_source_idx on site_pages (org_id, source_id) where source_id is not null;
comment on table site_pages is 'One page of the product''s own site';
select app.shape_org('site_pages');

-- ---------------------------------------------------------------------------------------------------
-- query_groups: one group of queries that want the same thing. 09 sections 3 and 5.2.
-- A group has at most one page meant to answer it.
-- ---------------------------------------------------------------------------------------------------
create table query_groups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  label text not null constraint query_groups_label_check check (label <> ''),
  intent text not null
    constraint query_groups_intent_check
    check (intent in ('task', 'how_to', 'problem', 'comparison', 'alternative', 'best_of', 'pricing',
      'definition', 'brand')),
  branded boolean not null default false,
  page_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint query_groups_org_id_key unique (org_id, id),
  constraint query_groups_page_fkey foreign key (org_id, page_id)
    references site_pages (org_id, id) on delete set null (page_id)
);
create index query_groups_product_idx on query_groups (org_id, product_id);
create index query_groups_page_idx on query_groups (org_id, page_id) where page_id is not null;
comment on table query_groups is 'One group of queries that want the same thing';
select app.shape_org('query_groups');

alter table site_pages add constraint site_pages_query_group_fkey foreign key (org_id, query_group_id)
  references query_groups (org_id, id) on delete set null (query_group_id);

-- ---------------------------------------------------------------------------------------------------
-- search_queries: one query, and the group it belongs to. 09 section 3.
-- ---------------------------------------------------------------------------------------------------
create table search_queries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  -- Text from outside.
  text text not null constraint search_queries_text_check check (text <> ''),
  group_id uuid,
  origin text not null
    constraint search_queries_origin_check check (origin in ('search_console', 'bing', 'keyword_data', 'person')),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint search_queries_org_id_key unique (org_id, id),
  constraint search_queries_text_key unique (org_id, product_id, text),
  constraint search_queries_group_fkey foreign key (org_id, group_id)
    references query_groups (org_id, id) on delete set null (group_id)
);
create index search_queries_group_idx on search_queries (org_id, group_id) where group_id is not null;
comment on table search_queries is 'One query';
select app.shape_org('search_queries');

-- ---------------------------------------------------------------------------------------------------
-- search_rows: one day's row from Search Console or Bing. 09 sections 3, 4 and 7.
-- The last days are read again every day, so a row is changed while its figures are fresh. The month of
-- the partition is that of day_starts_at, which is the start of date in UTC.
-- ---------------------------------------------------------------------------------------------------
create table search_rows (
  id uuid not null default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  source text not null constraint search_rows_source_check check (source in ('search_console', 'bing')),
  -- The source's own day.
  date date not null,
  day_starts_at timestamptz not null,
  search_type text not null default 'web',
  scope text not null default 'overall'
    constraint search_rows_scope_check check (scope in ('overall', 'generative_ai')),
  -- Empty where the breakdown that was read does not have the dimension. The query is text from outside.
  query text,
  page text,
  country text,
  device text,
  clicks bigint not null default 0 constraint search_rows_clicks_check check (clicks >= 0),
  impressions bigint not null default 0 constraint search_rows_impressions_check check (impressions >= 0),
  -- The average position. The generative AI scope has none.
  position numeric constraint search_rows_position_check check (position >= 0),
  data_state text not null
    constraint search_rows_data_state_check check (data_state in ('fresh', 'final')),
  -- The run that read it, and the row in that run's raw file.
  collector_run_id uuid,
  raw_row integer,
  fetched_at timestamptz not null default app.now(),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  primary key (id, day_starts_at),
  constraint search_rows_day_check check (day_starts_at = (date::timestamp at time zone 'UTC')),
  constraint search_rows_row_key unique nulls not distinct
    (org_id, product_id, source, day_starts_at, search_type, scope, query, page, country, device)
) partition by range (day_starts_at);
create index search_rows_day_idx on search_rows (org_id, product_id, day_starts_at);
create index search_rows_query_idx on search_rows (org_id, product_id, query, day_starts_at) where query is not null;
create index search_rows_page_idx on search_rows (org_id, product_id, page, day_starts_at) where page is not null;
create index search_rows_run_idx on search_rows (org_id, collector_run_id) where collector_run_id is not null;
comment on table search_rows is 'One day''s row from Search Console or Bing';
select app.shape_org('search_rows');
-- The first read after a connection takes whatever the source still holds, which is older than the platform.
select app.mark_monthly('search_rows', first_month => '2025-06-01');

-- ---------------------------------------------------------------------------------------------------
-- audits: one run of the Auditor on one source. 09 sections 3 and 5.1.
-- ---------------------------------------------------------------------------------------------------
create table audits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  source_id uuid,
  engine text not null
    constraint audits_engine_check check (engine in ('search', 'answers', 'oss', 'stores')),
  -- The run that source.audit_start answers with.
  run_id uuid,
  started_at timestamptz not null default app.now(),
  finished_at timestamptz,
  -- Why it stopped before its end, such as a budget.
  stopped_reason text,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint audits_org_id_key unique (org_id, id)
);
create index audits_newest_idx on audits (org_id, product_id, engine, started_at desc);
create index audits_source_idx on audits (org_id, source_id) where source_id is not null;
create index audits_run_idx on audits (org_id, run_id) where run_id is not null;
comment on table audits is 'One run of the Auditor on one source';
select app.shape_org('audits');

-- ---------------------------------------------------------------------------------------------------
-- audit_findings: one check of one audit, for a page or a template. 09 sections 3 and 5.1, 10 section
-- 5.6, 22 section 6. A finding is fixed only when a later audit passes its check.
-- ---------------------------------------------------------------------------------------------------
create table audit_findings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  audit_id uuid not null,
  engine text not null
    constraint audit_findings_engine_check check (engine in ('search', 'answers', 'oss', 'stores')),
  -- The key of the knowledge item that states the rule.
  "check" text not null constraint audit_findings_check_check check ("check" <> ''),
  page_id uuid,
  -- The template, where one row stands for every page built from it.
  template text,
  result text not null
    constraint audit_findings_result_check
    check (result in ('pass', 'fail', 'warn', 'not_applicable', 'could_not_check')),
  -- Why it could not be checked.
  result_reason text,
  severity text not null default '',
  -- The address with a passage, or the stored screenshot.
  evidence jsonb not null default '{}'
    constraint audit_findings_evidence_check check (jsonb_typeof(evidence) = 'object'),
  fix text constraint audit_findings_fix_check check (fix in ('pull_request', 'person', 'listing_edit')),
  first_failed_at timestamptz,
  state text not null default 'open'
    constraint audit_findings_state_check check (state in ('open', 'task_queued', 'fixed', 'dismissed')),
  dismissed_reason text,
  dismissed_at timestamptz,
  dismissed_by uuid,
  dismissed_via_login_id uuid,
  task_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint audit_findings_org_id_key unique (org_id, id),
  constraint audit_findings_once_key unique nulls not distinct (org_id, audit_id, "check", page_id, template),
  constraint audit_findings_audit_fkey foreign key (org_id, audit_id)
    references audits (org_id, id) on delete cascade,
  constraint audit_findings_page_fkey foreign key (org_id, page_id)
    references site_pages (org_id, id) on delete cascade,
  constraint audit_findings_dismissed_by_fkey foreign key (org_id, dismissed_by)
    references memberships (org_id, id) on delete set null (dismissed_by),
  constraint audit_findings_dismissed_check check (state <> 'dismissed' or dismissed_reason is not null)
);
create index audit_findings_state_idx on audit_findings (org_id, product_id, state, "check");
create index audit_findings_page_idx on audit_findings (org_id, page_id) where page_id is not null;
create index audit_findings_task_idx on audit_findings (org_id, task_id) where task_id is not null;
comment on table audit_findings is 'One check of one audit, for a page or a template';
select app.shape_org('audit_findings');

-- ---------------------------------------------------------------------------------------------------
-- tracked_queries: one query whose results page is sampled. 09 sections 3 and 4. A tracked term of a
-- store listing is a row too, with the store as its engine (11 section 5.2). Its readings are samples.
-- ---------------------------------------------------------------------------------------------------
create table tracked_queries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  text text not null constraint tracked_queries_text_check check (text <> ''),
  group_id uuid,
  engine text not null constraint tracked_queries_engine_check check (engine <> ''),
  -- Country, language and device.
  setting jsonb not null default '{}'
    constraint tracked_queries_setting_check check (jsonb_typeof(setting) = 'object'),
  -- The source that is the store listing, for a term of a store. The locale is in setting.
  source_id uuid,
  -- Removing a query keeps the row, so that its readings stay.
  state text not null default 'active'
    constraint tracked_queries_state_check check (state in ('active', 'removed')),
  added_by uuid,
  added_via_login_id uuid,
  removed_at timestamptz,
  removed_by uuid,
  removed_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint tracked_queries_org_id_key unique (org_id, id),
  constraint tracked_queries_group_fkey foreign key (org_id, group_id)
    references query_groups (org_id, id) on delete set null (group_id),
  constraint tracked_queries_added_by_fkey foreign key (org_id, added_by)
    references memberships (org_id, id) on delete set null (added_by),
  constraint tracked_queries_removed_by_fkey foreign key (org_id, removed_by)
    references memberships (org_id, id) on delete set null (removed_by),
  constraint tracked_queries_removed_check check ((state = 'removed') = (removed_at is not null))
);
create unique index tracked_queries_once_idx on tracked_queries (org_id, product_id, engine, text, setting, source_id)
  nulls not distinct where state = 'active';
create index tracked_queries_product_idx on tracked_queries (org_id, product_id, state);
create index tracked_queries_group_idx on tracked_queries (org_id, group_id) where group_id is not null;
create index tracked_queries_source_idx on tracked_queries (org_id, source_id) where source_id is not null;
comment on table tracked_queries is 'One query whose results page is sampled';
select app.shape_org('tracked_queries');

-- ---------------------------------------------------------------------------------------------------
-- earned_links: one link, or one mention with no link, on someone else's site. 09 sections 3 and 5.4.
-- ---------------------------------------------------------------------------------------------------
create table earned_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  from_url text not null constraint earned_links_from_url_check check (from_url <> ''),
  -- Empty for a mention with no link.
  to_url text,
  rel text,
  linked boolean not null,
  first_seen timestamptz not null default app.now(),
  last_seen timestamptz not null default app.now(),
  found_by text not null constraint earned_links_found_by_check check (found_by <> ''),
  -- The task that earned it.
  task_id uuid,
  -- A person's word on whether a mention is about this product. Empty: nobody has said.
  about_product boolean,
  marked_by uuid,
  marked_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint earned_links_org_id_key unique (org_id, id),
  constraint earned_links_once_key unique nulls not distinct (org_id, product_id, from_url, to_url),
  constraint earned_links_marked_by_fkey foreign key (org_id, marked_by)
    references memberships (org_id, id) on delete set null (marked_by),
  constraint earned_links_linked_check check (not linked or to_url is not null)
);
create index earned_links_newest_idx on earned_links (org_id, product_id, first_seen desc);
create index earned_links_task_idx on earned_links (org_id, task_id) where task_id is not null;
comment on table earned_links is 'One link, or one mention with no link, on someone else''s site';
select app.shape_org('earned_links');

-- ---------------------------------------------------------------------------------------------------
-- prompt_sets: one version of the set of prompts for one product in one setting. 10 sections 3 and 5.1,
-- 21 sections 18 and 26.
-- ---------------------------------------------------------------------------------------------------
create table prompt_sets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  version integer not null constraint prompt_sets_version_check check (version > 0),
  state text not null default 'draft'
    constraint prompt_sets_state_check check (state in ('draft', 'waiting_release', 'released', 'retired')),
  -- A version released by default carries the approval of the version before it.
  approval_id uuid,
  -- Country and language.
  setting jsonb not null default '{}'
    constraint prompt_sets_setting_check check (jsonb_typeof(setting) = 'object'),
  engines text[] not null default '{}',
  -- The engines that a person chose to read through the API, as a series of their own.
  api_engines text[] not null default '{}'
    constraint prompt_sets_api_engines_check check (api_engines <@ engines),
  runs_per_round integer not null default 2
    constraint prompt_sets_runs_per_round_check check (runs_per_round > 0),
  -- The prompts that have other runs a round, because their share sits near the middle (10 sections 4.2 and
  -- 7.3): {"<prompt id>": 4}. A prompt that is not here has runs_per_round.
  prompt_runs jsonb not null default '{}'
    constraint prompt_sets_prompt_runs_check check (jsonb_typeof(prompt_runs) = 'object')
    constraint prompt_sets_prompt_runs_count_check
    check (not jsonb_path_exists(prompt_runs, '$.* ? (@.type() != "number" || @ <= 0 || @ != @.floor())')),
  pacing jsonb not null default '{}'
    constraint prompt_sets_pacing_check check (jsonb_typeof(pacing) = 'object'),
  -- The prompts of exactly this version. The collector types no other text.
  prompt_ids uuid[] not null default '{}',
  ends_on date,
  answer_by timestamptz,
  default_action text not null default 'wait'
    constraint prompt_sets_default_action_check check (default_action in ('release', 'wait')),
  defaulted_at timestamptz,
  release_requested_at timestamptz,
  released_at timestamptz,
  -- The note with which a request was sent back.
  return_note text,
  created_by uuid,
  -- Set where a person's coding agent wrote the version. Such a version is never released by default.
  created_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint prompt_sets_org_id_key unique (org_id, id),
  constraint prompt_sets_version_key unique (org_id, product_id, setting, version),
  constraint prompt_sets_created_by_fkey foreign key (org_id, created_by)
    references memberships (org_id, id) on delete set null (created_by)
);
create unique index prompt_sets_one_draft_idx on prompt_sets (org_id, product_id, setting) where state = 'draft';
create index prompt_sets_state_idx on prompt_sets (org_id, product_id, state);
create index prompt_sets_answer_due_idx on prompt_sets (answer_by)
  where state = 'waiting_release' and default_action = 'release';
create index prompt_sets_ends_idx on prompt_sets (ends_on) where state = 'released';
create index prompt_sets_approval_idx on prompt_sets (org_id, approval_id) where approval_id is not null;
comment on table prompt_sets is 'One version of the set of prompts for one product in one setting';
select app.shape_org('prompt_sets');

-- ---------------------------------------------------------------------------------------------------
-- prompts: one question, as a person would type it. 10 sections 3 and 5.1. A wording is never edited:
-- it is retired, and a new one is added. A retired prompt keeps its answers.
-- ---------------------------------------------------------------------------------------------------
create table prompts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  text text not null constraint prompts_text_check check (text <> ''),
  -- What is wanted, shared by the wordings of one need.
  need text not null default '',
  kind text not null
    constraint prompts_kind_check
    check (kind in ('best_of', 'alternative', 'comparison', 'how_to', 'problem', 'feature', 'fit', 'brand')),
  origin text not null constraint prompts_origin_check check (origin <> ''),
  origin_ref text,
  state text not null default 'pilot'
    constraint prompts_state_check check (state in ('pilot', 'active', 'retired')),
  -- Empty: an agent of the platform added it.
  added_by uuid,
  added_via_login_id uuid,
  retired_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint prompts_org_id_key unique (org_id, id),
  constraint prompts_added_by_fkey foreign key (org_id, added_by)
    references memberships (org_id, id) on delete set null (added_by)
);
create unique index prompts_one_wording_idx on prompts (org_id, product_id, text) where state <> 'retired';
create index prompts_state_idx on prompts (org_id, product_id, state);
comment on table prompts is 'One question, as a person would type it';
select app.shape_org('prompts');

-- ---------------------------------------------------------------------------------------------------
-- sample_rounds: one weekly round of sampling, or one extra round. 10 section 4.2, 21 section 18.
-- ---------------------------------------------------------------------------------------------------
create table sample_rounds (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  prompt_set_id uuid not null,
  set_version integer not null constraint sample_rounds_set_version_check check (set_version > 0),
  trigger text not null constraint sample_rounds_trigger_check check (trigger in ('schedule', 'person')),
  -- An extra round may be for one kind of prompt or for one prompt. Both empty: the whole set.
  only_kind text
    constraint sample_rounds_only_kind_check
    check (only_kind in ('best_of', 'alternative', 'comparison', 'how_to', 'problem', 'feature', 'fit', 'brand')),
  only_prompt_id uuid,
  asked_by uuid,
  asked_via_login_id uuid,
  opens_at timestamptz not null,
  opened_at timestamptz,
  closed_at timestamptz,
  planned integer not null default 0 constraint sample_rounds_planned_check check (planned >= 0),
  read integer not null default 0 constraint sample_rounds_read_check check (read >= 0),
  failed integer not null default 0 constraint sample_rounds_failed_check check (failed >= 0),
  estimated_cost_micros bigint not null default 0
    constraint sample_rounds_estimated_cost_check check (estimated_cost_micros >= 0),
  cost_micros bigint not null default 0 constraint sample_rounds_cost_check check (cost_micros >= 0),
  state text not null default 'planned'
    constraint sample_rounds_state_check check (state in ('planned', 'open', 'closed', 'skipped', 'stopped')),
  -- Why it was skipped or stopped.
  state_reason text,
  -- The engines left out of this round, each with its reason: {"gemini": "interface_changed"}.
  skipped_engines jsonb not null default '{}'
    constraint sample_rounds_skipped_engines_check check (jsonb_typeof(skipped_engines) = 'object'),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint sample_rounds_org_id_key unique (org_id, id),
  constraint sample_rounds_prompt_set_fkey foreign key (org_id, prompt_set_id)
    references prompt_sets (org_id, id) on delete cascade,
  constraint sample_rounds_only_prompt_fkey foreign key (org_id, only_prompt_id)
    references prompts (org_id, id) on delete cascade,
  constraint sample_rounds_asked_by_fkey foreign key (org_id, asked_by)
    references memberships (org_id, id) on delete set null (asked_by),
  constraint sample_rounds_closed_check check (state <> 'closed' or closed_at is not null),
  constraint sample_rounds_skipped_check check (state not in ('skipped', 'stopped') or state_reason is not null)
);
create unique index sample_rounds_one_scheduled_idx on sample_rounds (org_id, prompt_set_id, opens_at)
  where trigger = 'schedule';
create index sample_rounds_newest_idx on sample_rounds (org_id, product_id, opens_at desc);
create index sample_rounds_due_idx on sample_rounds (state, opens_at) where state in ('planned', 'open');
create index sample_rounds_set_idx on sample_rounds (org_id, prompt_set_id);
create index sample_rounds_prompt_idx on sample_rounds (org_id, only_prompt_id) where only_prompt_id is not null;
comment on table sample_rounds is 'One weekly round of sampling, or one extra round';
select app.shape_org('sample_rounds');

-- ---------------------------------------------------------------------------------------------------
-- named_products: one product name seen in answers. 10 sections 3 and 5.2. A name the reader has not
-- seen before is unconfirmed until a person confirms it.
-- ---------------------------------------------------------------------------------------------------
create table named_products (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  name text not null constraint named_products_name_check check (name <> ''),
  aliases text[] not null default '{}',
  is_ours boolean not null default false,
  is_competitor boolean not null default false,
  confirmed_at timestamptz,
  confirmed_by uuid,
  confirmed_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint named_products_org_id_key unique (org_id, id),
  constraint named_products_confirmed_by_fkey foreign key (org_id, confirmed_by)
    references memberships (org_id, id) on delete set null (confirmed_by),
  constraint named_products_ours_check check (not (is_ours and is_competitor))
);
create unique index named_products_name_idx on named_products (org_id, product_id, lower(name));
comment on table named_products is 'One product name seen in answers';
select app.shape_org('named_products');

-- ---------------------------------------------------------------------------------------------------
-- answer_mentions: one product named in one answer. 10 sections 3 and 5.2. Kept as long as the product.
-- ---------------------------------------------------------------------------------------------------
create table answer_mentions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  sample_id uuid not null,
  -- The sampled_at of that sample. samples is partitioned by it, so a key to a sample carries it.
  sampled_at timestamptz not null,
  named_product_id uuid not null,
  "order" integer not null constraint answer_mentions_order_check check ("order" > 0),
  stance text not null
    constraint answer_mentions_stance_check
    check (stance in ('recommended', 'listed', 'in_passing', 'advised_against')),
  -- How the product is described, where the reader judged it.
  described text
    constraint answer_mentions_described_check
    check (described in ('accurate', 'incomplete', 'outdated', 'wrong', 'mixed_up')),
  -- The sentence itself. Text from outside.
  quote text not null default '',
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint answer_mentions_org_id_key unique (org_id, id),
  constraint answer_mentions_name_key unique (org_id, sample_id, named_product_id),
  constraint answer_mentions_order_key unique (org_id, sample_id, "order"),
  constraint answer_mentions_named_product_fkey foreign key (org_id, named_product_id)
    references named_products (org_id, id) on delete cascade
);
create index answer_mentions_product_idx on answer_mentions (org_id, product_id, sampled_at);
create index answer_mentions_named_idx on answer_mentions (org_id, named_product_id);
create index answer_mentions_sample_idx on answer_mentions (org_id, sample_id, sampled_at);
comment on table answer_mentions is 'One product named in one answer';
select app.shape_org('answer_mentions');

-- ---------------------------------------------------------------------------------------------------
-- cited_sources: one page that the engines cite for this product's prompts. 10 sections 3 and 5.3.
-- A page that could not be read is unknown, never no.
-- ---------------------------------------------------------------------------------------------------
create table cited_sources (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  url text not null constraint cited_sources_url_check check (url <> ''),
  host text not null constraint cited_sources_host_check check (host <> ''),
  kind text not null default 'other'
    constraint cited_sources_kind_check
    check (kind in ('own_page', 'review_directory', 'community_thread', 'comparison_article', 'list_article',
      'news', 'documentation', 'video', 'store_page', 'other_product', 'other')),
  names_us text not null default 'unknown'
    constraint cited_sources_names_us_check check (names_us in ('yes', 'no', 'unknown')),
  checked_at timestamptz,
  venue_id uuid,
  way_in text not null default 'none'
    constraint cited_sources_way_in_check
    check (way_in in ('form', 'author', 'thread', 'pull_request', 'ours', 'none')),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint cited_sources_org_id_key unique (org_id, id),
  constraint cited_sources_url_key unique (org_id, product_id, url)
);
create index cited_sources_host_idx on cited_sources (org_id, product_id, host);
create index cited_sources_venue_idx on cited_sources (venue_id) where venue_id is not null;
comment on table cited_sources is 'One page that the engines cite for this product''s prompts';
select app.shape_org('cited_sources');

-- ---------------------------------------------------------------------------------------------------
-- answer_citations: one source that one answer cited. 10 sections 3 and 4.3. Kept as long as the product.
-- ---------------------------------------------------------------------------------------------------
create table answer_citations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  sample_id uuid not null,
  -- The sampled_at of that sample. samples is partitioned by it, so a key to a sample carries it.
  sampled_at timestamptz not null,
  url text not null constraint answer_citations_url_check check (url <> ''),
  host text not null constraint answer_citations_host_check check (host <> ''),
  -- The title as the answer gave it. Text from outside.
  title text not null default '',
  position integer not null constraint answer_citations_position_check check (position > 0),
  -- Set when the Analyst folds the citation into the cited sources.
  cited_source_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint answer_citations_org_id_key unique (org_id, id),
  constraint answer_citations_position_key unique (org_id, sample_id, position),
  constraint answer_citations_source_fkey foreign key (org_id, cited_source_id)
    references cited_sources (org_id, id) on delete set null (cited_source_id)
);
create index answer_citations_product_idx on answer_citations (org_id, product_id, sampled_at);
create index answer_citations_source_idx on answer_citations (org_id, cited_source_id)
  where cited_source_id is not null;
create index answer_citations_sample_idx on answer_citations (org_id, sample_id, sampled_at);
comment on table answer_citations is 'One source that one answer cited';
select app.shape_org('answer_citations');

-- ---------------------------------------------------------------------------------------------------
-- venue_listings: the product's presence in one place: a directory, a review site, a registry, a curated
-- list, an assistant's directory. 10 section 3, 12 sections 3 and 5.
-- ---------------------------------------------------------------------------------------------------
create table venue_listings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  venue_id uuid not null,
  kind text not null
    constraint venue_listings_kind_check
    check (kind in ('directory', 'review_site', 'registry', 'curated_list', 'assistant_directory')),
  state text not null default 'absent'
    constraint venue_listings_state_check
    check (state in ('absent', 'submitted', 'listed', 'rejected', 'out_of_date')),
  -- Why it was refused. It is not sent again without a change.
  state_reason text,
  url text,
  -- The facts that the listing shows, to compare with the fact sheet.
  facts_shown jsonb not null default '{}'
    constraint venue_listings_facts_shown_check check (jsonb_typeof(facts_shown) = 'object'),
  checked_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint venue_listings_org_id_key unique (org_id, id),
  constraint venue_listings_venue_key unique (org_id, product_id, venue_id)
);
create index venue_listings_state_idx on venue_listings (org_id, product_id, state);
create index venue_listings_venue_idx on venue_listings (venue_id);
comment on table venue_listings is 'The product''s presence in one place';
select app.shape_org('venue_listings');

-- ---------------------------------------------------------------------------------------------------
-- agent_trials: one trial of one coding agent with the product. 10 section 5.6, read by 12.
-- ---------------------------------------------------------------------------------------------------
create table agent_trials (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  kind text not null constraint agent_trials_kind_check check (kind in ('install', 'pick')),
  agent text not null constraint agent_trials_agent_check check (agent <> ''),
  -- The model's name, since a new version can turn a pick over.
  model text not null default '',
  image text not null constraint agent_trials_image_check check (image <> ''),
  instruction text not null constraint agent_trials_instruction_check check (instruction <> ''),
  -- The release tag that started it, where one did.
  release_tag text,
  asked_by uuid,
  asked_via_login_id uuid,
  run_id uuid,
  started_at timestamptz,
  finished_at timestamptz,
  -- Empty while it runs.
  result text
    constraint agent_trials_result_check
    check (result in ('succeeded', 'stopped', 'picked', 'named_not_picked', 'built_own', 'picked_other')),
  -- The place where it stopped.
  stopped_at text,
  -- The file of the transcript: each command and each page fetched.
  transcript uuid,
  duration_ms bigint constraint agent_trials_duration_check check (duration_ms >= 0),
  cost_micros bigint not null default 0 constraint agent_trials_cost_check check (cost_micros >= 0),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint agent_trials_org_id_key unique (org_id, id),
  constraint agent_trials_asked_by_fkey foreign key (org_id, asked_by)
    references memberships (org_id, id) on delete set null (asked_by),
  constraint agent_trials_result_kind_check check (
    result is null or result = 'stopped'
    or (kind = 'install' and result = 'succeeded')
    or (kind = 'pick' and result in ('picked', 'named_not_picked', 'built_own', 'picked_other'))
  )
);
create index agent_trials_newest_idx on agent_trials (org_id, product_id, created_at desc);
create index agent_trials_run_idx on agent_trials (org_id, run_id) where run_id is not null;
create index agent_trials_transcript_idx on agent_trials (org_id, transcript) where transcript is not null;
comment on table agent_trials is 'One trial of one coding agent with the product';
select app.shape_org('agent_trials');
