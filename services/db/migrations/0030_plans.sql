-- Plans, campaigns and tasks: chapter 27 section 4, with the fields of chapter 27 section 19.
--
-- All four tables are an organization's and name one product. The keys to tables of other areas
-- (products, audiences, venues, accounts, opportunities, runs, chat threads) are in 0930_fks_plans.sql.

-- ---------------------------------------------------------------------------------------------------
-- plans: the current plan of one product. 02 section 4, 07 section 2, 08 section 2, 18a sections 9.2
-- and 9.3. One row for a product. plan.version_list reads the earlier versions from the same row.
-- ---------------------------------------------------------------------------------------------------
create table plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  version integer not null default 1 constraint plans_version_check check (version >= 1),
  -- Earlier versions, oldest first, each with its number, when, who and what changed.
  earlier_versions jsonb not null default '[]'
    constraint plans_earlier_versions_check check (jsonb_typeof(earlier_versions) = 'array'),
  -- What changed from the version before this one.
  change_summary text,
  -- The tactics the Planner considered and did not propose, each with the reason.
  left_out jsonb not null default '[]'
    constraint plans_left_out_check check (jsonb_typeof(left_out) = 'array'),
  -- The run of the Planner that this version came from.
  run_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint plans_org_id_key unique (org_id, id),
  constraint plans_product_key unique (org_id, product_id)
);
select app.shape_org('plans');
comment on table plans is 'The current plan of one product';

-- ---------------------------------------------------------------------------------------------------
-- campaigns: a plan of action for one product and one audience (D7). 02 section 4, 21 sections 5 and
-- 26, 13 section 3 (kind), 18a section 9.4, 28 section 4.
-- ---------------------------------------------------------------------------------------------------
create table campaigns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  audience_id uuid not null,
  name text not null constraint campaigns_name_check check (name <> ''),
  -- The campaign's short name, which its tagged links carry (15 section 9).
  short_name text constraint campaigns_short_name_check check (short_name <> ''),
  -- The brief and the language are the campaign's layer of the instructions (22 section 1.3).
  brief text not null default '',
  language text,
  -- The outcome that makes a lead of this campaign won (14 section 3).
  goal text,
  -- The places it uses, each with the account and the route: [{"venue_id": .., "account_id": ..}].
  venues jsonb not null default '[]'
    constraint campaigns_venues_check check (jsonb_typeof(venues) = 'array'),
  kind text not null default 'ongoing'
    constraint campaigns_kind_check check (kind in ('ongoing', 'launch')),
  state text not null default 'proposed'
    constraint campaigns_state_check
    check (state in ('proposed', 'active', 'paused', 'finished', 'discarded')),
  answer_by timestamptz,
  default_action text
    constraint campaigns_default_action_check check (default_action in ('accept', 'wait')),
  defaulted_at timestamptz,
  -- Empty: the supervisor proposed it.
  proposed_by uuid,
  proposed_via_login_id uuid,
  confirmed_at timestamptz,
  confirmed_by uuid,
  confirmed_via_login_id uuid,
  paused_at timestamptz,
  paused_by uuid,
  paused_via_login_id uuid,
  finished_at timestamptz,
  discarded_at timestamptz,
  discarded_by uuid,
  discarded_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint campaigns_org_id_key unique (org_id, id),
  constraint campaigns_proposed_by_fkey foreign key (org_id, proposed_by)
    references memberships (org_id, id) on delete set null (proposed_by),
  constraint campaigns_confirmed_by_fkey foreign key (org_id, confirmed_by)
    references memberships (org_id, id) on delete set null (confirmed_by),
  constraint campaigns_paused_by_fkey foreign key (org_id, paused_by)
    references memberships (org_id, id) on delete set null (paused_by),
  constraint campaigns_discarded_by_fkey foreign key (org_id, discarded_by)
    references memberships (org_id, id) on delete set null (discarded_by),
  constraint campaigns_proposed_check
    check (state <> 'proposed' or (answer_by is not null and default_action is not null
      and defaulted_at is null))
);
-- A product has one campaign for an audience at a time (21 section 5).
create unique index campaigns_one_open_idx on campaigns (org_id, product_id, audience_id)
  where state not in ('finished', 'discarded');
create unique index campaigns_short_name_idx on campaigns (org_id, product_id, short_name)
  where short_name is not null;
create index campaigns_product_idx on campaigns (org_id, product_id, state);
create index campaigns_audience_idx on campaigns (org_id, audience_id);
create index campaigns_due_idx on campaigns (org_id, answer_by)
  where state = 'proposed' and default_action <> 'wait';
select app.shape_org('campaigns');
comment on table campaigns is 'A plan of action for one product and one audience';

-- ---------------------------------------------------------------------------------------------------
-- plan_items: one thing worth doing, with its decision record. 07 section 2, 08 section 2, 21
-- sections 3 and 26, 22 section 7, 16 section 4, 28 section 4.
-- ---------------------------------------------------------------------------------------------------
create table plan_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  plan_id uuid not null,
  -- The campaign the accepted item belongs to, and whom it is for.
  campaign_id uuid,
  audience_id uuid,
  venue_id uuid,
  -- The playbook row it comes from, by its key, such as store.reviews, and its version (08 section 1).
  playbook_key text,
  playbook_row_version integer
    constraint plan_items_playbook_row_version_check check (playbook_row_version > 0),
  surface text not null
    constraint plan_items_surface_check check (surface in
      ('search', 'answers', 'stores', 'oss', 'communities', 'outreach', 'measure', 'knowledge')),

  -- The decision record: what is proposed, why, what else, how sure, and what it takes.
  title text not null constraint plan_items_title_check check (title <> ''),
  detail text not null default '',
  reasoning text not null default '',
  -- Dated evidence: each entry names a knowledge item, a finding or a number, with its class and date.
  evidence jsonb not null default '[]'
    constraint plan_items_evidence_check check (jsonb_typeof(evidence) = 'array'),
  rejected_alternatives jsonb not null default '[]'
    constraint plan_items_rejected_alternatives_check
    check (jsonb_typeof(rejected_alternatives) = 'array'),
  confidence text not null
    constraint plan_items_confidence_check check (confidence in ('low', 'medium', 'high')),
  expected_effect text,
  risk text,
  facts_needed jsonb not null default '[]'
    constraint plan_items_facts_needed_check check (jsonb_typeof(facts_needed) = 'array'),
  mechanism text not null default '',
  how_we_will_know text not null default '',
  -- The person's minutes, for one time or for each week.
  effort_minutes integer not null default 0
    constraint plan_items_effort_minutes_check check (effort_minutes >= 0),
  -- A weekly item stays running until a revision ends it.
  is_weekly boolean not null default false,
  lead_time_days integer
    constraint plan_items_lead_time_days_check check (lead_time_days >= 0),

  -- How it leaves.
  route text
    constraint plan_items_route_check check (route in ('api', 'browser', 'by_hand', 'pull_request')),
  text_tier text
    constraint plan_items_text_tier_check
    check (text_tier in ('brief_only', 'assisted_draft', 'draft_ok')),
  runs_how text
    constraint plan_items_runs_how_check check (runs_how in ('alone', 'yes_each', 'by_hand')),
  -- The kind of standing approval that could cover it (28 section 2.2).
  standing_kind text
    constraint plan_items_standing_kind_check check (standing_kind in ('post_api', 'reply_api',
      'review_reply', 'email_first', 'email_answer', 'listing_change', 'directory_form',
      'browser_post')),
  -- What an item must not exceed to be accepted by default.
  cost_cents bigint constraint plan_items_cost_cents_check check (cost_cents >= 0),
  is_within_budget boolean not null default true,
  needs_new_connection boolean not null default false,

  -- The gates, each with what it checks. gate_state is what they come to together.
  gates jsonb not null default '[]'
    constraint plan_items_gates_check check (jsonb_typeof(gates) = 'array'),
  gate_state text not null default 'open'
    constraint plan_items_gate_state_check
    check (gate_state in ('open', 'blocked_until', 'blocked_on', 'unknown')),
  blocked_until date,
  blocked_on text,

  -- What it rests on (16 section 4).
  knowledge_item_ids uuid[] not null default '{}',
  lesson_ids uuid[] not null default '{}',

  state text not null default 'proposed'
    constraint plan_items_state_check
    check (state in ('proposed', 'accepted', 'running', 'done', 'disputed', 'withdrawn')),
  answer_by timestamptz,
  default_action text
    constraint plan_items_default_action_check check (default_action in ('accept', 'wait')),
  defaulted_at timestamptz,
  -- Empty: the Planner proposed it.
  proposed_by uuid,
  proposed_via_login_id uuid,
  accepted_at timestamptz,
  accepted_by uuid,
  accepted_via_login_id uuid,
  disputed_at timestamptz,
  disputed_by uuid,
  disputed_via_login_id uuid,
  dispute_reason text,
  -- The chat thread that a dispute opens.
  chat_thread_id uuid,
  withdrawn_at timestamptz,
  withdrawn_by uuid,
  withdrawn_via_login_id uuid,
  withdrawn_reason text,
  done_at timestamptz,
  -- What the proof showed.
  proof text,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint plan_items_org_id_key unique (org_id, id),
  constraint plan_items_plan_fkey foreign key (org_id, plan_id)
    references plans (org_id, id) on delete cascade,
  constraint plan_items_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete set null (campaign_id),
  constraint plan_items_proposed_by_fkey foreign key (org_id, proposed_by)
    references memberships (org_id, id) on delete set null (proposed_by),
  constraint plan_items_accepted_by_fkey foreign key (org_id, accepted_by)
    references memberships (org_id, id) on delete set null (accepted_by),
  constraint plan_items_disputed_by_fkey foreign key (org_id, disputed_by)
    references memberships (org_id, id) on delete set null (disputed_by),
  constraint plan_items_withdrawn_by_fkey foreign key (org_id, withdrawn_by)
    references memberships (org_id, id) on delete set null (withdrawn_by),
  constraint plan_items_playbook_row_check
    check ((playbook_key is null) = (playbook_row_version is null)),
  constraint plan_items_blocked_until_check
    check ((gate_state = 'blocked_until') = (blocked_until is not null)),
  constraint plan_items_blocked_on_check
    check ((gate_state = 'blocked_on') = (blocked_on is not null)),
  constraint plan_items_proposed_check
    check (state <> 'proposed' or (answer_by is not null and default_action is not null
      and defaulted_at is null)),
  constraint plan_items_disputed_check
    check (state <> 'disputed' or coalesce(dispute_reason, '') <> ''),
  constraint plan_items_withdrawn_check
    check (state <> 'withdrawn' or coalesce(withdrawn_reason, '') <> '')
);
create index plan_items_product_idx on plan_items (org_id, product_id, state);
create index plan_items_plan_idx on plan_items (org_id, plan_id);
create index plan_items_campaign_idx on plan_items (org_id, campaign_id);
create index plan_items_audience_idx on plan_items (org_id, audience_id);
create index plan_items_due_idx on plan_items (org_id, answer_by)
  where state = 'proposed' and default_action <> 'wait';
create index plan_items_gate_due_idx on plan_items (org_id, blocked_until)
  where gate_state = 'blocked_until';
create index plan_items_knowledge_idx on plan_items using gin (knowledge_item_ids);
create index plan_items_lessons_idx on plan_items using gin (lesson_ids);
select app.shape_org('plan_items');
comment on table plan_items is 'One thing worth doing for a product, with its decision record';

-- ---------------------------------------------------------------------------------------------------
-- tasks: one piece of work in the queue. 02 section 4, 07 sections 3 and 4, 21 section 4, 11 section
-- 3 (gates), 27 section 21 (kinds), 28 sections 3 and 4.
-- ---------------------------------------------------------------------------------------------------
create table tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  campaign_id uuid,
  plan_item_id uuid,
  -- The conversation it answers.
  opportunity_id uuid,
  venue_id uuid,
  account_id uuid,
  -- The launch post it follows: it is held while that one was not made (21 section 4).
  after_task_id uuid,
  -- Another record that the task is about, such as a list of leads or a connection.
  record_kind text,
  record_id uuid,

  kind text not null
    constraint tasks_kind_check check (kind in (
      'search.connect', 'search.site_fix', 'search.page_new', 'search.guide_new',
      'search.comparison_page', 'search.free_tool', 'search.page_set_pilot',
      'search.page_set_expand', 'search.page_refresh', 'search.page_merge', 'search.section_prune',
      'search.page_translate', 'search.journalist_request', 'search.data_study',
      'search.mention_reclaim',
      'answers.prompt_set_release', 'answers.crawler_access', 'answers.facts_page',
      'answers.listing_fix', 'answers.author_ask', 'answers.review_request', 'answers.demo_video',
      'answers.description_fix', 'answers.agent_docs_fix', 'answers.agent_install_fix',
      'answers.agent_directory_submission',
      'stores.connect', 'stores.listing_change', 'stores.listing_locale', 'stores.asset_capture',
      'stores.listing_experiment', 'stores.experiment_read', 'stores.review_reply',
      'stores.store_event', 'stores.featuring_nomination', 'stores.custom_page',
      'stores.marketplace_entry', 'stores.store_code_fix', 'stores.console_read',
      'oss.connect', 'oss.repo_fix', 'oss.repo_settings', 'oss.release_notes', 'oss.install_path',
      'oss.install_test', 'oss.list_submission', 'oss.issue_reply', 'oss.first_issues',
      'oss.docs_page', 'oss.registry_listing',
      'communities.community_reply', 'communities.community_post', 'communities.thread_reply',
      'communities.launch_post', 'communities.take_part', 'communities.account_setup',
      'communities.venue_review', 'communities.directory_submission',
      'communities.listening_setup', 'communities.standing_check',
      'outreach.audience', 'outreach.mailbox_setup', 'outreach.list_review', 'outreach.release',
      'outreach.reply', 'outreach.unsorted', 'outreach.offer', 'outreach.challenge',
      'outreach.outcome', 'outreach.reconnect',
      'measure.connect', 'measure.repair', 'measure.handoff', 'measure.enter', 'measure.reading',
      'knowledge.lesson_review', 'knowledge.lesson_rollback', 'knowledge.replan',
      'knowledge.override_review')),
  -- The part of the kind before the dot (07 section 4).
  engine text not null
    constraint tasks_engine_check check (engine in
      ('search', 'answers', 'stores', 'oss', 'communities', 'outreach', 'measure', 'knowledge')),
  title text not null constraint tasks_title_check check (title <> ''),
  -- Why the task exists. No task is made without a reason a person can open.
  reason text not null constraint tasks_reason_check check (reason <> ''),
  note text,
  language text,
  route text
    constraint tasks_route_check check (route in ('api', 'browser', 'by_hand', 'pull_request')),
  text_tier text
    constraint tasks_text_tier_check
    check (text_tier in ('brief_only', 'assisted_draft', 'draft_ok')),
  -- The person's minutes, shown in the queue.
  minutes integer not null default 0 constraint tasks_minutes_check check (minutes >= 0),

  due_date date not null,
  -- The time of that day, in the organization's time zone, where the hour matters: a launch post, whose
  -- time the person confirms (13 section 5.11). Empty: any time of the day.
  due_time time,
  -- After this the conversation or the window has passed: the task is not reopened.
  window_ends_at timestamptz,
  -- The last date the planner or a person moved it from, and why.
  moved_from date,
  moved_at timestamptz,
  moved_reason text,
  owner_id uuid,

  state text not null default 'scheduled'
    constraint tasks_state_check check (state in ('scheduled', 'preparing', 'needs_person', 'held',
      'sending', 'done', 'skipped', 'not_posted', 'cancelled')),
  queue_group text
    constraint tasks_queue_group_check
    check (queue_group in ('approve', 'post_by_hand', 'unblock')),
  -- When it last entered the queue. A by-hand task's one reminder counts from here.
  needs_person_at timestamptz,
  reminded_at timestamptz,
  remind_at timestamptz,
  held_reason text,
  -- Copied from the plan item, each an object with what it checks and its state (11 section 3).
  gates jsonb not null default '[]'
    constraint tasks_gates_check check (jsonb_typeof(gates) = 'array')
    constraint tasks_gates_state_check check (not jsonb_path_exists(gates, '$[*] ?
      (!(@.state == "met" || @.state == "not_met" || @.state == "failed" || @.state == "unknown"))')),
  gates_checked_at timestamptz,
  handoff_tries integer not null default 0
    constraint tasks_handoff_tries_check check (handoff_tries between 0 and 3),

  completed_at timestamptz,
  -- Who closed it: done, skipped or cancelled. Empty: the platform.
  completed_by uuid,
  completed_via_login_id uuid,
  -- What task.complete was given where the task asks for a proof.
  proof jsonb constraint tasks_proof_check check (jsonb_typeof(proof) = 'object'),
  skip_reason text,
  cancel_reason text,
  not_posted_reason text,

  -- Empty: a supervisor or a job made it.
  created_by uuid,
  created_via_login_id uuid,
  run_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint tasks_org_id_key unique (org_id, id),
  constraint tasks_campaign_fkey foreign key (org_id, campaign_id)
    references campaigns (org_id, id) on delete set null (campaign_id),
  constraint tasks_plan_item_fkey foreign key (org_id, plan_item_id)
    references plan_items (org_id, id) on delete set null (plan_item_id),
  constraint tasks_after_task_fkey foreign key (org_id, after_task_id)
    references tasks (org_id, id) on delete set null (after_task_id),
  constraint tasks_owner_fkey foreign key (org_id, owner_id)
    references memberships (org_id, id) on delete set null (owner_id),
  constraint tasks_completed_by_fkey foreign key (org_id, completed_by)
    references memberships (org_id, id) on delete set null (completed_by),
  constraint tasks_created_by_fkey foreign key (org_id, created_by)
    references memberships (org_id, id) on delete set null (created_by),
  constraint tasks_kind_engine_check check (engine = split_part(kind, '.', 1)),
  constraint tasks_record_check check ((record_kind is null) = (record_id is null)),
  constraint tasks_queue_check check (state <> 'needs_person' or queue_group is not null),
  constraint tasks_held_check check (state <> 'held' or coalesce(held_reason, '') <> ''),
  constraint tasks_skipped_check check (state <> 'skipped' or coalesce(skip_reason, '') <> ''),
  constraint tasks_cancelled_check check (state <> 'cancelled' or coalesce(cancel_reason, '') <> '')
);
-- One conversation has one open task.
create unique index tasks_one_open_per_opportunity_idx on tasks (org_id, opportunity_id)
  where opportunity_id is not null and state not in ('done', 'skipped', 'not_posted', 'cancelled');
create index tasks_product_idx on tasks (org_id, product_id, state, due_date);
create index tasks_state_due_idx on tasks (org_id, state, due_date);
create index tasks_calendar_idx on tasks (org_id, due_date);
create index tasks_campaign_idx on tasks (org_id, campaign_id);
create index tasks_plan_item_idx on tasks (org_id, plan_item_id);
create index tasks_opportunity_idx on tasks (org_id, opportunity_id);
create index tasks_venue_idx on tasks (org_id, venue_id);
create index tasks_account_idx on tasks (org_id, account_id);
create index tasks_after_task_idx on tasks (org_id, after_task_id);
create index tasks_owner_idx on tasks (org_id, owner_id, state);
create index tasks_record_idx on tasks (org_id, record_kind, record_id);
create index tasks_remind_due_idx on tasks (org_id, remind_at) where remind_at is not null;
create index tasks_by_hand_reminder_idx on tasks (org_id, needs_person_at)
  where state = 'needs_person' and queue_group = 'post_by_hand' and reminded_at is null;
select app.shape_org('tasks');
comment on table tasks is 'One piece of work in the queue';
