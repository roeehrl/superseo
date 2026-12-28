-- Knowledge and learning: chapter 27 section 14. Agents, runs and traces: chapter 27 section 15. With the
-- fields of chapter 27 section 19. The columns follow the model of 0010_tenancy.sql; the owning chapters
-- are 16, 22, 03, 08 and 21 sections 15, 20 and 21.
--
-- The tables are in the order in which they can point at each other, so the two areas are interleaved.
-- References to tables of other areas (products, campaigns, connections, shadow calls) are in
-- 0993_fks_knowledge_agents.sql. A step or a run that is named without a foreign key is one of run_steps,
-- which is partitioned: its key holds the time as well.

-- ---------------------------------------------------------------------------------------------------
-- evaluations: the suite of saved cases for one model task. 16 section 11.1, 22 section 1.7,
-- 26 section 7. Loaded from knowledge/evaluations/<task>/ by the seed and changed with
-- evaluation.case_save, evaluation.case_remove and evaluation.gate_set.
-- ---------------------------------------------------------------------------------------------------
create table evaluations (
  id uuid primary key default gen_random_uuid(),
  task text not null constraint evaluations_task_check check (task <> ''),
  -- Each case: its input, what is expected, its graders and its tags (must_pass, injection, the product
  -- type, where it came from). Never from a customer's run.
  cases jsonb not null default '[]'
    constraint evaluations_cases_check check (jsonb_typeof(cases) = 'array'),
  -- The written rubric of the judge, where code cannot grade.
  rubric text,
  pass_bar numeric(5, 4) not null default 0.85
    constraint evaluations_pass_bar_check check (pass_bar between 0 and 1),
  -- How far under the current version's score a candidate may be (26 section 7.4).
  max_drop numeric(5, 4) not null default 0.03
    constraint evaluations_max_drop_check check (max_drop between 0 and 1),
  updated_by_identity_id uuid references identities (id) on delete set null,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint evaluations_task_key unique (task)
);
create index evaluations_updated_by_idx on evaluations (updated_by_identity_id);
comment on table evaluations is 'A suite of saved cases for one model task';
select app.shape_platform('evaluations');

-- ---------------------------------------------------------------------------------------------------
-- eval_runs: one comparison of a candidate with the current version, on one suite. 16 section 11.2,
-- 26 sections 7.1 and 7.4. A passing run is what model.route_set and the two promotions ask for.
-- ---------------------------------------------------------------------------------------------------
create table eval_runs (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references evaluations (id) on delete cascade,
  task text not null constraint eval_runs_task_check check (task <> ''),
  -- What was compared: the pair, the route version and the instruction version on each side.
  candidate jsonb not null constraint eval_runs_candidate_check check (jsonb_typeof(candidate) = 'object'),
  baseline jsonb constraint eval_runs_baseline_check check (jsonb_typeof(baseline) = 'object'),
  -- Each case's result, repeat by repeat.
  case_results jsonb not null default '[]'
    constraint eval_runs_case_results_check check (jsonb_typeof(case_results) = 'array'),
  score numeric(5, 4) constraint eval_runs_score_check check (score between 0 and 1),
  baseline_score numeric(5, 4) constraint eval_runs_baseline_score_check check (baseline_score between 0 and 1),
  must_pass_failures integer not null default 0
    constraint eval_runs_must_pass_check check (must_pass_failures >= 0),
  wins integer not null default 0 constraint eval_runs_wins_check check (wins >= 0),
  losses integer not null default 0 constraint eval_runs_losses_check check (losses >= 0),
  ties integer not null default 0 constraint eval_runs_ties_check check (ties >= 0),
  -- The gate of 26 section 7.4, and the stricter comparison of 16 section 11.2. Empty while it runs.
  passed boolean,
  won boolean,
  cost_micros bigint not null default 0 constraint eval_runs_cost_check check (cost_micros >= 0),
  duration_ms bigint constraint eval_runs_duration_check check (duration_ms >= 0),
  -- Why it could not finish, such as a grader's provider that is down.
  failed_reason text,
  started_by_identity_id uuid references identities (id) on delete set null,
  finished_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
);
create index eval_runs_evaluation_idx on eval_runs (evaluation_id, created_at desc);
create index eval_runs_task_idx on eval_runs (task, created_at desc);
create index eval_runs_started_by_idx on eval_runs (started_by_identity_id);
comment on table eval_runs is 'One comparison of a candidate with the current version';
select app.shape_platform('eval_runs');

-- ---------------------------------------------------------------------------------------------------
-- knowledge_items: one tactic, fact, warning or dated change of the shared knowledge base. 16 sections 4
-- and 5, 08 section 1, 21 section 21. A row of a playbook's catalog is an item of the kind tactic.
-- ---------------------------------------------------------------------------------------------------
create table knowledge_items (
  id uuid primary key default gen_random_uuid(),
  -- The stable name of a catalog row, such as store.test.
  key text constraint knowledge_items_key_check check (key <> ''),
  kind text not null
    constraint knowledge_items_kind_check check (kind in ('tactic', 'fact', 'warning', 'dated_change')),
  title text not null constraint knowledge_items_title_check check (title <> ''),
  -- What an organization at the Summaries level sees. Written and reviewed with the item.
  summary text not null default '',
  statement text not null default '',
  works_when text not null default '',
  fails_when text not null default '',
  surface text not null
    constraint knowledge_items_surface_check check (surface in
      ('search', 'answers', 'stores', 'oss', 'communities', 'outreach', 'measure', 'knowledge')),
  product_types text[] not null default '{}'
    constraint knowledge_items_product_types_check check (product_types <@ array['store_app',
      'browser_extension', 'desktop_plugin', 'open_source', 'appliance', 'business_platform']),
  -- Catalog fields (08 section 1).
  also_for text[] not null default '{}',
  needs text[] not null default '{}',
  phase text constraint knowledge_items_phase_check check (phase in ('before_launch', 'launch', 'weekly')),
  route text constraint knowledge_items_route_check check (route in ('api', 'browser', 'by_hand', 'pull_request')),
  text_tier text
    constraint knowledge_items_text_tier_check check (text_tier in ('brief_only', 'assisted_draft', 'draft_ok')),
  -- What it must cause first, and the check that shows it worked (15 section 11.2).
  mechanism text not null default '',
  mechanism_check text not null default '',
  -- The cost to the person.
  effort_minutes integer constraint knowledge_items_effort_check check (effort_minutes >= 0),
  lead_time_days integer constraint knowledge_items_lead_time_check check (lead_time_days >= 0),
  gates jsonb not null default '[]' constraint knowledge_items_gates_check check (jsonb_typeof(gates) = 'array'),
  evidence_strength text not null
    constraint knowledge_items_evidence_strength_check check (evidence_strength in
      ('documented', 'measured', 'vendor_published', 'practitioner', 'own_results')),
  confidence text not null
    constraint knowledge_items_confidence_check check (confidence in ('high', 'medium', 'low')),
  state text not null default 'live'
    constraint knowledge_items_state_check check (state in ('live', 'due', 'retired')),
  last_verified_at timestamptz,
  verify_every_days integer not null default 90
    constraint knowledge_items_verify_every_check check (verify_every_days > 0),
  -- When the job makes it due: the last verification plus verify_every_days.
  verify_due_at timestamptz,
  -- The day of a dated change.
  effective_on date,
  version integer not null default 1 constraint knowledge_items_version_check check (version > 0),
  superseded_by uuid references knowledge_items (id),
  retired_at timestamptz,
  retired_reason text
    constraint knowledge_items_retired_reason_check check (retired_reason in
      ('contradicted', 'rule_changed', 'dated_change_arrived', 'results_contradict', 'merged')),
  -- The typed reason of knowledge.retire_now.
  retired_note text,
  -- For knowledge.search by nearness of meaning. One embedding pair exists (22 section 16.2).
  embedding public.vector,
  embedding_model text,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint knowledge_items_key_key unique (key),
  constraint knowledge_items_retired_check check ((state = 'retired') = (retired_at is not null))
);
create index knowledge_items_surface_idx on knowledge_items (surface, state);
create index knowledge_items_product_types_idx on knowledge_items using gin (product_types);
create index knowledge_items_due_idx on knowledge_items (verify_due_at) where state = 'live';
create index knowledge_items_dated_idx on knowledge_items (effective_on) where effective_on is not null;
create index knowledge_items_changed_idx on knowledge_items (updated_at desc);
create index knowledge_items_superseded_by_idx on knowledge_items (superseded_by);
comment on table knowledge_items is 'One tactic, fact, warning or dated change of the shared knowledge base';
select app.shape_platform('knowledge_items');

-- ---------------------------------------------------------------------------------------------------
-- learning_proposals: the ledger of proposed changes to knowledge or instructions. 16 sections 4, 10 and
-- 11, 21 section 21. A row for the platform carries no organization, and the main app does not read it: it
-- may come from another organization's lesson. A job may add one.
-- ---------------------------------------------------------------------------------------------------
create table learning_proposals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  product_id uuid,
  kind text not null
    constraint learning_proposals_kind_check check (kind in
      ('add', 'edit', 'merge', 'retire', 'dated_change', 'lesson_record')),
  target text not null default 'knowledge'
    constraint learning_proposals_target_check check (target in ('knowledge', 'instruction', 'playbook')),
  scope text not null default 'platform'
    constraint learning_proposals_scope_check check (scope in ('product', 'organization', 'platform')),
  -- Where it came from.
  origin text not null
    constraint learning_proposals_origin_check check (origin in
      ('scan', 'verify', 'watch', 'triggered', 'lesson', 'admin')),
  -- The Researcher's run. No foreign key: a proposal of the platform belongs to no organization.
  origin_run_id uuid,
  -- The random reference under which a lesson's record arrived. It names no organization.
  shared_ref uuid,
  knowledge_item_id uuid references knowledge_items (id),
  instruction_id uuid,
  diff jsonb not null default '{}' constraint learning_proposals_diff_check check (jsonb_typeof(diff) = 'object'),
  -- Each source or result with its date and kind, quoted.
  evidence jsonb not null default '[]'
    constraint learning_proposals_evidence_check check (jsonb_typeof(evidence) = 'array'),
  eval_run_id uuid references eval_runs (id),
  state text not null default 'proposed'
    constraint learning_proposals_state_check check (state in
      ('proposed', 'comparing', 'compared', 'approved', 'rejected', 'rolled_back', 'expired')),
  -- Stored with "compared": only a won comparison offers Approve.
  comparison_won boolean,
  -- The question of review.ask, which queues a Verify run.
  question text,
  asked_at timestamptz,
  -- Who decided: a member for an organization's own, a person of the platform otherwise.
  decided_by uuid,
  decided_via_login_id uuid,
  decided_by_identity_id uuid references identities (id) on delete set null,
  decided_at timestamptz,
  decision_reason text,
  -- The version it produced.
  knowledge_version_id uuid,
  instruction_version_id uuid,
  rolled_back_at timestamptz,
  rolled_back_by_identity_id uuid references identities (id) on delete set null,
  proposed_by uuid,
  proposed_via_login_id uuid,
  proposed_by_identity_id uuid references identities (id) on delete set null,
  -- 90 days after it was proposed.
  expires_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint learning_proposals_org_id_key unique (org_id, id),
  constraint learning_proposals_decided_by_fkey foreign key (org_id, decided_by)
    references memberships (org_id, id) on delete set null (decided_by),
  constraint learning_proposals_proposed_by_fkey foreign key (org_id, proposed_by)
    references memberships (org_id, id) on delete set null (proposed_by),
  constraint learning_proposals_scope_org_check check ((scope = 'platform') = (org_id is null)),
  constraint learning_proposals_rejected_check
    check (state <> 'rejected' or coalesce(decision_reason, '') <> '')
);
create unique index learning_proposals_shared_ref_idx on learning_proposals (shared_ref) where shared_ref is not null;
create index learning_proposals_org_idx on learning_proposals (org_id, state, created_at desc);
create index learning_proposals_queue_idx on learning_proposals (state, created_at);
create index learning_proposals_due_idx on learning_proposals (expires_at) where state in ('proposed', 'compared');
create index learning_proposals_product_idx on learning_proposals (org_id, product_id);
create index learning_proposals_item_idx on learning_proposals (knowledge_item_id);
create index learning_proposals_instruction_idx on learning_proposals (instruction_id);
create index learning_proposals_eval_run_idx on learning_proposals (eval_run_id);
create index learning_proposals_knowledge_version_idx on learning_proposals (knowledge_version_id);
create index learning_proposals_instruction_version_idx on learning_proposals (instruction_version_id);
create index learning_proposals_decided_by_idx on learning_proposals (org_id, decided_by);
create index learning_proposals_decided_identity_idx on learning_proposals (decided_by_identity_id);
create index learning_proposals_rolled_back_by_idx on learning_proposals (rolled_back_by_identity_id);
create index learning_proposals_proposed_by_idx on learning_proposals (org_id, proposed_by);
create index learning_proposals_proposed_identity_idx on learning_proposals (proposed_by_identity_id);
comment on table learning_proposals is 'One proposed change to knowledge or instructions, in the ledger';
select app.shape_org('learning_proposals', admin_write => 'named', platform_rows => 'hidden');

-- ---------------------------------------------------------------------------------------------------
-- knowledge_sources: one source of one item. 16 section 4.
-- ---------------------------------------------------------------------------------------------------
create table knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references knowledge_items (id) on delete cascade,
  url text not null constraint knowledge_sources_url_check check (url <> ''),
  publisher text not null default '',
  source_kind text not null
    constraint knowledge_sources_kind_check check (source_kind in
      ('documented', 'measured', 'vendor_published', 'practitioner', 'own_results')),
  -- The source's own date, where it states one.
  source_date date,
  read_on date not null,
  -- False: only seen in a search result, which caps the item at practitioner.
  opened boolean not null default false,
  quote text not null default '',
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint knowledge_sources_item_url_key unique (item_id, url)
);
comment on table knowledge_sources is 'One source of one knowledge item';
select app.shape_platform('knowledge_sources');

-- ---------------------------------------------------------------------------------------------------
-- knowledge_versions: one version of one item. 16 section 4.
-- ---------------------------------------------------------------------------------------------------
create table knowledge_versions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references knowledge_items (id) on delete cascade,
  version integer not null constraint knowledge_versions_version_check check (version > 0),
  diff jsonb not null default '{}' constraint knowledge_versions_diff_check check (jsonb_typeof(diff) = 'object'),
  -- The item as this version left it, which is what a rollback restores.
  content jsonb not null default '{}'
    constraint knowledge_versions_content_check check (jsonb_typeof(content) = 'object'),
  -- Empty for the seed.
  proposal_id uuid references learning_proposals (id),
  created_at timestamptz not null default app.now(),
  constraint knowledge_versions_item_version_key unique (item_id, version)
);
create index knowledge_versions_proposal_idx on knowledge_versions (proposal_id);
comment on table knowledge_versions is 'One version of one knowledge item';
select app.shape_platform('knowledge_versions');
select app.mark_append_only('knowledge_versions');

alter table learning_proposals
  add constraint learning_proposals_knowledge_version_fkey foreign key (knowledge_version_id)
    references knowledge_versions (id);

-- ---------------------------------------------------------------------------------------------------
-- knowledge_support: how many organizations' results support or contradict an item. 16 sections 4 and 9.4.
-- One row for each organization and item, and the organization only as a hash salted per item.
-- ---------------------------------------------------------------------------------------------------
create table knowledge_support (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references knowledge_items (id) on delete cascade,
  org_hash bytea not null,
  direction text not null
    constraint knowledge_support_direction_check check (direction in ('supports', 'contradicts')),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint knowledge_support_item_org_key unique (item_id, org_hash)
);
comment on table knowledge_support is 'One organization counted once, unnamed, for or against one knowledge item';
select app.shape_platform('knowledge_support');

-- ---------------------------------------------------------------------------------------------------
-- org_knowledge_prefs: an organization's pin or veto of one item. 16 sections 4 and 6. The admin app reads
-- them to count, per item, and shows no names.
-- ---------------------------------------------------------------------------------------------------
create table org_knowledge_prefs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  item_id uuid not null references knowledge_items (id) on delete cascade,
  -- Empty: for the whole organization.
  product_id uuid,
  kind text not null constraint org_knowledge_prefs_kind_check check (kind in ('pin', 'veto')),
  reason text,
  set_by uuid,
  set_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint org_knowledge_prefs_one_key unique nulls not distinct (org_id, item_id, product_id),
  constraint org_knowledge_prefs_set_by_fkey foreign key (org_id, set_by)
    references memberships (org_id, id) on delete set null (set_by),
  constraint org_knowledge_prefs_reason_check check (kind <> 'veto' or coalesce(reason, '') <> '')
);
create index org_knowledge_prefs_item_idx on org_knowledge_prefs (item_id);
create index org_knowledge_prefs_product_idx on org_knowledge_prefs (org_id, product_id);
create index org_knowledge_prefs_set_by_idx on org_knowledge_prefs (org_id, set_by);
comment on table org_knowledge_prefs is 'One organization''s pin or veto of one knowledge item';
select app.shape_org('org_knowledge_prefs', admin_read => 'all');

-- ---------------------------------------------------------------------------------------------------
-- agent_types: one role an agent can have, with the fixed list of operations it may call. 22 sections 1.1,
-- 1.5, 1.6 and 17. The Orchestrator, the supervisor and the eleven subagents.
-- ---------------------------------------------------------------------------------------------------
create table agent_types (
  key text primary key
    constraint agent_types_key_check check (key in ('orchestrator', 'supervisor', 'learner', 'researcher',
      'auditor', 'planner', 'listener', 'drafter', 'reviewer', 'outreach', 'sorter', 'analyst', 'operator')),
  name text not null constraint agent_types_name_check check (name <> ''),
  description text not null default '',
  operations text[] not null default '{}',
  -- The three flags of 22 section 1.5: reads private data, holds text from outside, can reach outward.
  safety jsonb not null default '{}' constraint agent_types_safety_check check (jsonb_typeof(safety) = 'object'),
  model_tasks text[] not null default '{}',
  -- The layers of 22 section 1.3 that the type is given.
  instruction_layers integer[] not null default '{}',
  -- The defaults of one run (22 section 1.6).
  budget_micros bigint not null default 0 constraint agent_types_budget_check check (budget_micros >= 0),
  max_steps integer not null default 1 constraint agent_types_max_steps_check check (max_steps > 0),
  deadline_seconds integer not null default 60
    constraint agent_types_deadline_check check (deadline_seconds > 0),
  result_schema jsonb constraint agent_types_result_schema_check check (jsonb_typeof(result_schema) = 'object'),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
);
comment on table agent_types is 'One role an agent can have, with its fixed list of operations';
select app.shape_platform('agent_types');

-- ---------------------------------------------------------------------------------------------------
-- agents: the organization's orchestrator, one supervisor for each product, and its own subagent
-- definitions (kind custom). 02 section 4, 22 sections 1.2, 15 and 17.
-- ---------------------------------------------------------------------------------------------------
create table agents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  kind text not null constraint agents_kind_check check (kind in ('orchestrator', 'supervisor', 'custom')),
  -- A row of agent_types. For an own subagent type: the one whose permission set it was built from, which
  -- is never the Operator's.
  agent_type text not null
    constraint agents_agent_type_check check (agent_type in ('orchestrator', 'supervisor', 'learner',
      'researcher', 'auditor', 'planner', 'listener', 'drafter', 'reviewer', 'outreach', 'sorter', 'analyst')),
  product_id uuid,
  -- The name, the result schema and the own MCP server of an own subagent type. Its role layer is a row of
  -- instructions.
  name text,
  result_schema jsonb constraint agents_result_schema_check check (jsonb_typeof(result_schema) = 'object'),
  mcp_server_url text,
  -- The last event an Orchestrator or a supervisor has read: the number of events in the organization.
  event_cursor bigint not null default 0 constraint agents_event_cursor_check check (event_cursor >= 0),
  listens_to text[] not null default '{}',
  -- The pending wake, 30 seconds after the first event of a burst, and the next daily turn.
  wake_at timestamptz,
  next_turn_at timestamptz,
  -- Two failed turns in a row raise an alert.
  failed_turns integer not null default 0 constraint agents_failed_turns_check check (failed_turns >= 0),
  -- agent.pause and agent.resume. A pause is not a state.
  paused boolean not null default false,
  paused_at timestamptz,
  paused_by uuid,
  paused_via_login_id uuid,
  -- agent.type_remove. The row stays for the runs that name it.
  removed_at timestamptz,
  created_by uuid,
  created_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint agents_org_id_key unique (org_id, id),
  constraint agents_paused_by_fkey foreign key (org_id, paused_by)
    references memberships (org_id, id) on delete set null (paused_by),
  constraint agents_created_by_fkey foreign key (org_id, created_by)
    references memberships (org_id, id) on delete set null (created_by),
  constraint agents_product_check check ((kind = 'supervisor') = (product_id is not null)),
  constraint agents_kind_type_check check (case kind
    when 'custom' then agent_type not in ('orchestrator', 'supervisor') and coalesce(name, '') <> ''
    else agent_type = kind end),
  constraint agents_paused_check check (not paused or paused_at is not null)
);
create unique index agents_one_orchestrator_idx on agents (org_id) where kind = 'orchestrator';
create unique index agents_one_supervisor_idx on agents (org_id, product_id) where kind = 'supervisor';
create unique index agents_custom_name_idx on agents (org_id, lower(name))
  where kind = 'custom' and removed_at is null;
create index agents_product_idx on agents (org_id, product_id);
create index agents_wake_idx on agents (org_id, wake_at) where wake_at is not null;
create index agents_next_turn_idx on agents (org_id, next_turn_at) where next_turn_at is not null;
create index agents_paused_by_idx on agents (org_id, paused_by);
create index agents_created_by_idx on agents (org_id, created_by);
comment on table agents is 'The orchestrator, a product''s supervisor, or an own subagent definition';
select app.shape_org('agents');

-- ---------------------------------------------------------------------------------------------------
-- instructions: one layer of instructions. 16 sections 3, 4 and 8, 22 section 1.3. A platform layer and a
-- playbook carry no organization. The items of a layer are in its versions.
-- ---------------------------------------------------------------------------------------------------
create table instructions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  layer text not null
    constraint instructions_layer_check check (layer in
      ('platform', 'playbook', 'organization', 'product', 'campaign', 'role')),
  -- The locked safety layers of the platform, readable at every level and never switched off.
  locked boolean not null default false,
  -- The role of a platform base, or of an organization's additions for one agent type.
  agent_type text
    constraint instructions_agent_type_check check (agent_type in ('orchestrator', 'supervisor', 'learner',
      'researcher', 'auditor', 'planner', 'listener', 'drafter', 'reviewer', 'outreach', 'sorter', 'analyst',
      'operator')),
  -- The role layer of an own subagent type.
  agent_id uuid,
  product_type text
    constraint instructions_product_type_check check (product_type in ('store_app', 'browser_extension',
      'desktop_plugin', 'open_source', 'appliance', 'business_platform')),
  product_id uuid,
  campaign_id uuid,
  -- The version that runs which start now use.
  current_version_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint instructions_org_id_key unique (org_id, id),
  constraint instructions_one_key unique nulls not distinct
    (org_id, layer, locked, agent_type, agent_id, product_type, product_id, campaign_id),
  constraint instructions_agent_fkey foreign key (org_id, agent_id)
    references agents (org_id, id) on delete cascade,
  constraint instructions_owner_check check ((org_id is null) = (layer in ('platform', 'playbook'))),
  constraint instructions_locked_check check (not locked or layer = 'platform'),
  constraint instructions_subject_check check (
    (layer = 'playbook') = (product_type is not null)
    and (layer <> 'product' or product_id is not null)
    and (layer <> 'campaign' or campaign_id is not null)
    and (layer <> 'role' or agent_type is not null or agent_id is not null))
);
create index instructions_agent_idx on instructions (org_id, agent_id);
create index instructions_product_idx on instructions (org_id, product_id);
create index instructions_campaign_idx on instructions (org_id, campaign_id);
create index instructions_current_version_idx on instructions (current_version_id);
comment on table instructions is 'One layer of instructions';
select app.shape_org('instructions', admin_write => 'named', platform_rows => 'shared');

alter table learning_proposals
  add constraint learning_proposals_instruction_fkey foreign key (instruction_id) references instructions (id),
  -- With the key before it: an organization's proposal is about its own layer.
  add constraint learning_proposals_own_instruction_fkey foreign key (org_id, instruction_id)
    references instructions (org_id, id);

-- ---------------------------------------------------------------------------------------------------
-- instruction_versions: one version of a layer, as a list of items. 16 sections 4 and 8, 21 section 25.
-- ---------------------------------------------------------------------------------------------------
create table instruction_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  instruction_id uuid not null references instructions (id) on delete cascade,
  version integer not null constraint instruction_versions_version_check check (version > 0),
  state text not null default 'draft'
    constraint instruction_versions_state_check check (state in ('draft', 'current', 'superseded')),
  -- One short rule each, with its id, its version and where it came from.
  items jsonb not null default '[]'
    constraint instruction_versions_items_check check (jsonb_typeof(items) = 'array'),
  -- What a caller at the Summaries level sees. Written and reviewed with the version.
  summary text not null default '',
  diff jsonb not null default '{}'
    constraint instruction_versions_diff_check check (jsonb_typeof(diff) = 'object'),
  author_kind text not null
    constraint instruction_versions_author_check check (author_kind in
      ('person', 'coding_agent', 'lesson', 'platform_admin')),
  created_by uuid,
  created_via_login_id uuid,
  author_identity_id uuid references identities (id) on delete set null,
  lesson_id uuid,
  proposal_id uuid references learning_proposals (id),
  -- What the conflict check found against the locked layers and the rulebook.
  conflicts jsonb not null default '[]'
    constraint instruction_versions_conflicts_check check (jsonb_typeof(conflicts) = 'array'),
  -- The last run on the organization's saved cases.
  test_result jsonb
    constraint instruction_versions_test_result_check check (jsonb_typeof(test_result) = 'object'),
  tested_at timestamptz,
  -- The platform's comparison, for a platform layer. It passed when eval_runs says so, or the owner
  -- overrode the gate with a typed reason.
  eval_run_id uuid references eval_runs (id),
  override_reason text,
  -- Set the last time it became current. Only such a version can be rolled back to.
  made_current_at timestamptz,
  made_current_by uuid,
  made_current_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint instruction_versions_org_id_key unique (org_id, id),
  constraint instruction_versions_number_key unique (instruction_id, version),
  -- With the key above to instructions: an organization's version is of its own layer.
  constraint instruction_versions_own_layer_fkey foreign key (org_id, instruction_id)
    references instructions (org_id, id) on delete cascade,
  constraint instruction_versions_own_proposal_fkey foreign key (org_id, proposal_id)
    references learning_proposals (org_id, id),
  constraint instruction_versions_created_by_fkey foreign key (org_id, created_by)
    references memberships (org_id, id) on delete set null (created_by),
  constraint instruction_versions_made_current_by_fkey foreign key (org_id, made_current_by)
    references memberships (org_id, id) on delete set null (made_current_by)
);
create unique index instruction_versions_one_current_idx on instruction_versions (instruction_id)
  where state = 'current';
create index instruction_versions_layer_idx on instruction_versions (org_id, instruction_id, version desc);
create index instruction_versions_lesson_idx on instruction_versions (org_id, lesson_id);
create index instruction_versions_proposal_idx on instruction_versions (proposal_id);
create index instruction_versions_eval_run_idx on instruction_versions (eval_run_id);
create index instruction_versions_created_by_idx on instruction_versions (org_id, created_by);
create index instruction_versions_current_by_idx on instruction_versions (org_id, made_current_by);
create index instruction_versions_author_idx on instruction_versions (author_identity_id);
comment on table instruction_versions is 'One version of a layer of instructions';
select app.shape_org('instruction_versions', admin_write => 'named', platform_rows => 'shared');

alter table instructions
  add constraint instructions_current_version_fkey foreign key (current_version_id)
    references instruction_versions (id) on delete set null,
  add constraint instructions_own_version_fkey foreign key (org_id, current_version_id)
    references instruction_versions (org_id, id) on delete set null (current_version_id);
alter table learning_proposals
  add constraint learning_proposals_instruction_version_fkey foreign key (instruction_version_id)
    references instruction_versions (id) on delete set null,
  add constraint learning_proposals_own_instruction_version_fkey foreign key (org_id, instruction_version_id)
    references instruction_versions (org_id, id) on delete set null (instruction_version_id);

-- ---------------------------------------------------------------------------------------------------
-- instruction_cases: one saved case of an organization's test bench. 16 sections 8 and 11.1.
-- ---------------------------------------------------------------------------------------------------
create table instruction_cases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  task text not null constraint instruction_cases_task_check check (task <> ''),
  name text not null default '',
  -- The frozen inputs, and what is expected.
  inputs jsonb not null constraint instruction_cases_inputs_check check (jsonb_typeof(inputs) = 'object'),
  expected jsonb not null constraint instruction_cases_expected_check check (jsonb_typeof(expected) = 'object'),
  saved_by uuid,
  saved_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint instruction_cases_org_id_key unique (org_id, id),
  constraint instruction_cases_saved_by_fkey foreign key (org_id, saved_by)
    references memberships (org_id, id) on delete set null (saved_by)
);
create index instruction_cases_task_idx on instruction_cases (org_id, task);
create index instruction_cases_saved_by_idx on instruction_cases (org_id, saved_by);
comment on table instruction_cases is 'One saved case of an organization''s test bench';
select app.shape_org('instruction_cases');

-- ---------------------------------------------------------------------------------------------------
-- playbook_versions: one numbered version of one playbook. 16 section 11.3, 21 section 25, 27 section 22.
-- ---------------------------------------------------------------------------------------------------
create table playbook_versions (
  id uuid primary key default gen_random_uuid(),
  product_type text not null
    constraint playbook_versions_product_type_check check (product_type in ('store_app', 'browser_extension',
      'desktop_plugin', 'open_source', 'appliance', 'business_platform')),
  version integer not null constraint playbook_versions_version_check check (version > 0),
  -- The instruction layer, with its item versions.
  instruction_version_id uuid references instruction_versions (id),
  -- The catalog rows, each with the version it had: knowledge_item_id and version.
  catalog_rows jsonb not null default '[]'
    constraint playbook_versions_catalog_rows_check check (jsonb_typeof(catalog_rows) = 'array'),
  state text not null default 'draft'
    constraint playbook_versions_state_check check (state in
      ('draft', 'in_evaluation', 'in_shadow', 'live', 'retired')),
  eval_run_id uuid references eval_runs (id),
  -- The owner's typed reason for a version that went live without a won comparison: "not evaluated".
  override_reason text,
  shadow_ends_at timestamptz,
  promoted_at timestamptz,
  promoted_by_identity_id uuid references identities (id) on delete set null,
  retired_at timestamptz,
  created_by_identity_id uuid references identities (id) on delete set null,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint playbook_versions_number_key unique (product_type, version)
);
create unique index playbook_versions_one_live_idx on playbook_versions (product_type) where state = 'live';
create index playbook_versions_shadow_idx on playbook_versions (shadow_ends_at) where state = 'in_shadow';
create index playbook_versions_instruction_version_idx on playbook_versions (instruction_version_id);
create index playbook_versions_eval_run_idx on playbook_versions (eval_run_id);
create index playbook_versions_promoted_by_idx on playbook_versions (promoted_by_identity_id);
create index playbook_versions_created_by_idx on playbook_versions (created_by_identity_id);
comment on table playbook_versions is 'One numbered version of one playbook';
select app.shape_platform('playbook_versions');

-- ---------------------------------------------------------------------------------------------------
-- org_lessons: one thing this organization's results taught. 16 sections 7 to 9, 21 section 20,
-- 28 section 4.
-- ---------------------------------------------------------------------------------------------------
create table org_lessons (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid,
  statement text not null constraint org_lessons_statement_check check (statement <> ''),
  -- platform: proposed for the platform.
  scope text not null
    constraint org_lessons_scope_check check (scope in ('product', 'organization', 'platform')),
  state text not null default 'proposed'
    constraint org_lessons_state_check check (state in
      ('proposed', 'applied', 'waiting_review', 'rejected', 'rolled_back', 'expired')),
  -- References to insights, mechanism checks, readings and decisions, slots bound to values.
  evidence jsonb not null default '[]'
    constraint org_lessons_evidence_check check (jsonb_typeof(evidence) = 'array'),
  -- Decided by code from the evidence. Where the code cannot tell, true.
  rests_on_outside_text boolean not null default true,
  -- The source that such a lesson names.
  outside_source text,
  -- What should be seen if it is right, and the reading that will check it.
  prediction text not null default '',
  prediction_reading jsonb
    constraint org_lessons_prediction_reading_check check (jsonb_typeof(prediction_reading) = 'object'),
  -- Failing twice puts it up for rollback.
  prediction_failures integer not null default 0
    constraint org_lessons_prediction_failures_check check (prediction_failures >= 0),
  prediction_checked_at timestamptz,
  prediction_held boolean,
  -- The one item it adds, edits or retires, in one layer.
  change jsonb not null default '{}' constraint org_lessons_change_check check (jsonb_typeof(change) = 'object'),
  instruction_version_id uuid,
  knowledge_item_id uuid references knowledge_items (id),
  -- The exact record that left the organization, the random reference it left under, and what the platform
  -- did with it.
  shared_payload jsonb
    constraint org_lessons_shared_payload_check check (jsonb_typeof(shared_payload) = 'object'),
  shared_ref uuid,
  shared_at timestamptz,
  platform_decision text
    constraint org_lessons_platform_decision_check check (platform_decision in
      ('applied', 'rejected', 'rolled_back')),
  answer_by timestamptz,
  default_action text
    constraint org_lessons_default_action_check check (default_action in ('apply', 'wait')),
  defaulted_at timestamptz,
  -- 28 days, for one that keeps waiting.
  expires_at timestamptz,
  -- Empty with no run either: the platform proposed it.
  proposed_by uuid,
  proposed_via_login_id uuid,
  proposed_run_id uuid,
  applied_at timestamptz,
  applied_by uuid,
  applied_via_login_id uuid,
  rejected_at timestamptz,
  rejected_by uuid,
  rejected_via_login_id uuid,
  rejected_reason text,
  rolled_back_at timestamptz,
  rolled_back_by uuid,
  rolled_back_via_login_id uuid,
  rolled_back_reason text,
  expired_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint org_lessons_org_id_key unique (org_id, id),
  constraint org_lessons_shared_ref_key unique (shared_ref),
  constraint org_lessons_instruction_version_fkey foreign key (org_id, instruction_version_id)
    references instruction_versions (org_id, id) on delete set null (instruction_version_id),
  constraint org_lessons_proposed_by_fkey foreign key (org_id, proposed_by)
    references memberships (org_id, id) on delete set null (proposed_by),
  constraint org_lessons_applied_by_fkey foreign key (org_id, applied_by)
    references memberships (org_id, id) on delete set null (applied_by),
  constraint org_lessons_rejected_by_fkey foreign key (org_id, rejected_by)
    references memberships (org_id, id) on delete set null (rejected_by),
  constraint org_lessons_rolled_back_by_fkey foreign key (org_id, rolled_back_by)
    references memberships (org_id, id) on delete set null (rolled_back_by),
  constraint org_lessons_product_check check (scope <> 'product' or product_id is not null),
  constraint org_lessons_proposed_check
    check (state <> 'proposed' or (answer_by is not null and default_action is not null
      and defaulted_at is null)),
  -- A lesson that rests on text from outside is never taken by default (16 section 7.3).
  constraint org_lessons_outside_check
    check (not rests_on_outside_text or default_action is distinct from 'apply')
);
create index org_lessons_state_idx on org_lessons (org_id, state, created_at desc);
create index org_lessons_product_idx on org_lessons (org_id, product_id, state);
create index org_lessons_due_idx on org_lessons (org_id, answer_by)
  where state = 'proposed' and default_action <> 'wait';
create index org_lessons_expiry_idx on org_lessons (org_id, expires_at) where state = 'proposed';
create index org_lessons_instruction_version_idx on org_lessons (org_id, instruction_version_id);
create index org_lessons_knowledge_item_idx on org_lessons (knowledge_item_id);
create index org_lessons_proposed_by_idx on org_lessons (org_id, proposed_by);
create index org_lessons_proposed_run_idx on org_lessons (org_id, proposed_run_id);
create index org_lessons_applied_by_idx on org_lessons (org_id, applied_by);
create index org_lessons_rejected_by_idx on org_lessons (org_id, rejected_by);
create index org_lessons_rolled_back_by_idx on org_lessons (org_id, rolled_back_by);
comment on table org_lessons is 'One thing this organization''s results taught';
select app.shape_org('org_lessons');

-- What the platform decided about the records that this organization's lessons left as. The state travels back
-- by the reference, and nothing else of the platform's proposal does (16 section 9.4).
create function app.decisions_on_shared_lessons()
returns table (lesson_id uuid, decision text, decided_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select l.id, case p.state when 'approved' then 'applied' else p.state end,
    case p.state when 'rolled_back' then p.rolled_back_at else p.decided_at end
  from org_lessons l join learning_proposals p on p.shared_ref = l.shared_ref and p.org_id is null
  where l.org_id = app.org_id() and p.state in ('approved', 'rejected', 'rolled_back')
$$;
select app.expose('app.decisions_on_shared_lessons()', 'superseo_api');

alter table instruction_versions
  add constraint instruction_versions_lesson_fkey foreign key (org_id, lesson_id)
    references org_lessons (org_id, id) on delete set null (lesson_id);

-- ---------------------------------------------------------------------------------------------------
-- runs: one run of an agent. 02 section 4, 22 sections 1 and 17, 21 section 15. A supervisor's runs and
-- its subagents' name a product. What goes in and comes out is in run_content.
-- ---------------------------------------------------------------------------------------------------
create table runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- The orchestrator, the supervisor or the own subagent type. Empty for a platform subagent, which exists
  -- only as a run.
  agent_id uuid,
  agent_type text not null
    constraint runs_agent_type_check check (agent_type in ('orchestrator', 'supervisor', 'learner',
      'researcher', 'auditor', 'planner', 'listener', 'drafter', 'reviewer', 'outreach', 'sorter', 'analyst',
      'operator', 'custom')),
  product_id uuid,
  parent_run_id uuid,
  trigger text not null
    constraint runs_trigger_check check (trigger in ('event', 'schedule', 'person', 'parent', 'rule')),
  -- What started it: the event, the schedule or the message. Ids only.
  trigger_detail jsonb not null default '{}'
    constraint runs_trigger_detail_check check (jsonb_typeof(trigger_detail) = 'object'),
  -- A run made from an earlier one by run.retry, run.replay or run.fork. A replay cannot reach outward.
  source_run_id uuid,
  source_kind text constraint runs_source_kind_check check (source_kind in ('retry', 'replay', 'fork')),
  source_step_seq integer,
  state text not null default 'queued'
    constraint runs_state_check check (state in
      ('queued', 'running', 'waiting', 'done', 'failed', 'stopped_budget', 'stopped')),
  -- Why it failed or stopped, or "no model".
  state_reason text,
  -- What a waiting run waits for, the events that satisfy it, and until when.
  waits_for jsonb constraint runs_waits_for_check check (jsonb_typeof(waits_for) = 'object'),
  wait_until timestamptz,
  budget_micros bigint not null constraint runs_budget_check check (budget_micros >= 0),
  spent_micros bigint not null default 0 constraint runs_spent_check check (spent_micros >= 0),
  max_steps integer not null constraint runs_max_steps_check check (max_steps > 0),
  steps_used integer not null default 0 constraint runs_steps_used_check check (steps_used >= 0),
  -- The wall-clock deadline. Time spent waiting does not count.
  deadline_at timestamptz,
  waited_seconds bigint not null default 0 constraint runs_waited_check check (waited_seconds >= 0),
  -- The safety flags in force. A child is never wider than its parent.
  safety jsonb not null default '{}' constraint runs_safety_check check (jsonb_typeof(safety) = 'object'),
  -- The versions it started with and used (16 section 4).
  instruction_version_ids uuid[] not null default '{}',
  knowledge_item_versions jsonb not null default '[]'
    constraint runs_knowledge_versions_check check (jsonb_typeof(knowledge_item_versions) = 'array'),
  -- The pair chosen for each task, which the run keeps (22 section 16.4).
  model_pairs jsonb not null default '{}'
    constraint runs_model_pairs_check check (jsonb_typeof(model_pairs) = 'object'),
  -- The trace context that MCP carries (03 section 8).
  trace_context text,
  -- The result was returned as it stood when the budget or a limit ended the run.
  partial boolean not null default false,
  started_by uuid,
  started_via_login_id uuid,
  started_at timestamptz,
  finished_at timestamptz,
  stopped_by uuid,
  stopped_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint runs_org_id_key unique (org_id, id),
  constraint runs_agent_fkey foreign key (org_id, agent_id) references agents (org_id, id)
    on delete set null (agent_id),
  constraint runs_parent_fkey foreign key (org_id, parent_run_id) references runs (org_id, id)
    on delete set null (parent_run_id),
  constraint runs_source_fkey foreign key (org_id, source_run_id) references runs (org_id, id)
    on delete set null (source_run_id),
  constraint runs_started_by_fkey foreign key (org_id, started_by)
    references memberships (org_id, id) on delete set null (started_by),
  constraint runs_stopped_by_fkey foreign key (org_id, stopped_by)
    references memberships (org_id, id) on delete set null (stopped_by),
  constraint runs_waiting_check check (state <> 'waiting' or wait_until is not null),
  constraint runs_finished_check
    check ((state in ('done', 'failed', 'stopped_budget', 'stopped')) = (finished_at is not null))
);
create index runs_state_idx on runs (org_id, state, created_at desc);
create index runs_newest_idx on runs (org_id, created_at desc);
create index runs_product_idx on runs (org_id, product_id, created_at desc);
create index runs_agent_idx on runs (org_id, agent_id, created_at desc);
create index runs_parent_idx on runs (org_id, parent_run_id);
create index runs_source_idx on runs (org_id, source_run_id);
create index runs_started_by_idx on runs (org_id, started_by);
create index runs_stopped_by_idx on runs (org_id, stopped_by);
create index runs_wait_due_idx on runs (org_id, wait_until) where state = 'waiting';
create index runs_deadline_idx on runs (org_id, deadline_at) where state = 'running';
create index runs_instruction_versions_idx on runs using gin (instruction_version_ids);
comment on table runs is 'One run of an agent';
select app.shape_org('runs');

alter table org_lessons
  add constraint org_lessons_proposed_run_fkey foreign key (org_id, proposed_run_id)
    references runs (org_id, id) on delete set null (proposed_run_id);

-- ---------------------------------------------------------------------------------------------------
-- agent_directives: what the Orchestrator tells one supervisor. 22 sections 2 and 17. A directive lasts
-- until it is replaced or expires.
-- ---------------------------------------------------------------------------------------------------
create table agent_directives (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  kind text not null
    constraint agent_directives_kind_check check (kind in ('budget_share', 'focus', 'hold', 'ask')),
  payload jsonb not null default '{}'
    constraint agent_directives_payload_check check (jsonb_typeof(payload) = 'object'),
  expires_at timestamptz,
  replaced_at timestamptz,
  run_id uuid,
  set_by uuid,
  set_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint agent_directives_org_id_key unique (org_id, id),
  constraint agent_directives_run_fkey foreign key (org_id, run_id) references runs (org_id, id)
    on delete set null (run_id),
  constraint agent_directives_set_by_fkey foreign key (org_id, set_by)
    references memberships (org_id, id) on delete set null (set_by)
);
-- One share and one focus stand at a time. Holds and questions can be several.
create unique index agent_directives_one_standing_idx on agent_directives (org_id, product_id, kind)
  where replaced_at is null and kind in ('budget_share', 'focus');
create index agent_directives_product_idx on agent_directives (org_id, product_id, created_at desc);
create index agent_directives_expiry_idx on agent_directives (org_id, expires_at)
  where replaced_at is null and expires_at is not null;
create index agent_directives_run_idx on agent_directives (org_id, run_id);
create index agent_directives_set_by_idx on agent_directives (org_id, set_by);
comment on table agent_directives is 'What the Orchestrator tells one supervisor';
select app.shape_org('agent_directives');

-- ---------------------------------------------------------------------------------------------------
-- chat_threads: one conversation with the orchestrator, a supervisor or a subagent. 05 section 5,
-- 24 section 2. The owner's only, unless shared (D48).
-- ---------------------------------------------------------------------------------------------------
create table chat_threads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  owner_identity_id uuid not null references identities (id),
  is_shared boolean not null default false,
  -- The orchestrator, the supervisor or the own subagent type. A platform subagent has a type only.
  agent_id uuid,
  agent_type text not null
    constraint chat_threads_agent_type_check check (agent_type in ('orchestrator', 'supervisor', 'learner',
      'researcher', 'auditor', 'planner', 'listener', 'drafter', 'reviewer', 'outreach', 'sorter', 'analyst',
      'operator', 'custom')),
  product_id uuid,
  -- The record it is about: its kind, such as draft or plan_item, and its id.
  anchor_kind text,
  anchor_id uuid,
  title text not null default '',
  -- What the platform needs, when it opened the thread. One open thread for each subject (22 section 2).
  subject text,
  -- The summary of a long history (chat.summarize).
  summary text,
  opened_by_agent boolean not null default false,
  opened_via_login_id uuid,
  last_message_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint chat_threads_org_id_key unique (org_id, id),
  -- What a message copies, so that the policy of chat_messages needs no join.
  constraint chat_threads_sharing_key unique (org_id, id, owner_identity_id, is_shared),
  constraint chat_threads_agent_fkey foreign key (org_id, agent_id) references agents (org_id, id)
    on delete set null (agent_id),
  constraint chat_threads_anchor_check check ((anchor_kind is null) = (anchor_id is null)),
  constraint chat_threads_subject_check check (subject is null or (subject <> '' and opened_by_agent))
);
create index chat_threads_owner_idx on chat_threads (org_id, owner_identity_id, last_message_at desc);
create index chat_threads_shared_idx on chat_threads (org_id, last_message_at desc) where is_shared;
create index chat_threads_owner_identity_idx on chat_threads (owner_identity_id);
create index chat_threads_agent_idx on chat_threads (org_id, agent_id);
create index chat_threads_product_idx on chat_threads (org_id, product_id);
create index chat_threads_anchor_idx on chat_threads (org_id, anchor_kind, anchor_id);
create unique index chat_threads_subject_idx on chat_threads (org_id, subject)
  where subject is not null and archived_at is null;
comment on table chat_threads is 'One conversation with the orchestrator, a supervisor or a subagent';
select app.shape_org_private('chat_threads');
select app.mark_walled('chat_threads');

-- A new need joins the open thread on its subject, which may be the private one of another person than the
-- agent would ask. It gives the thread and whose it is, and nothing that was said.
create function app.open_thread_on(wanted_subject text)
returns table (thread_id uuid, owner_identity_id uuid)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select t.id, t.owner_identity_id from chat_threads t
  where t.org_id = app.org_id() and t.subject = wanted_subject and t.archived_at is null
$$;
select app.expose('app.open_thread_on(text)', 'superseo_api');

-- ---------------------------------------------------------------------------------------------------
-- chat_messages: one message of a chat thread. 02 section 4. owner_identity_id and is_shared are the
-- thread's, and the key to the thread keeps them so: sharing a thread changes them with it.
-- ---------------------------------------------------------------------------------------------------
create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  thread_id uuid not null,
  owner_identity_id uuid not null references identities (id),
  is_shared boolean not null default false,
  author text not null constraint chat_messages_author_check check (author in ('person', 'agent', 'system')),
  sent_by uuid,
  sent_via_login_id uuid,
  agent_id uuid,
  -- The run that answers, or that wrote it.
  run_id uuid,
  body text not null default '',
  -- The records the message names or links to.
  refs jsonb not null default '[]' constraint chat_messages_refs_check check (jsonb_typeof(refs) = 'array'),
  created_at timestamptz not null default app.now(),
  constraint chat_messages_org_id_key unique (org_id, id),
  constraint chat_messages_thread_fkey foreign key (org_id, thread_id, owner_identity_id, is_shared)
    references chat_threads (org_id, id, owner_identity_id, is_shared) on update cascade on delete cascade,
  constraint chat_messages_sent_by_fkey foreign key (org_id, sent_by)
    references memberships (org_id, id) on delete set null (sent_by),
  constraint chat_messages_agent_fkey foreign key (org_id, agent_id) references agents (org_id, id)
    on delete set null (agent_id),
  constraint chat_messages_run_fkey foreign key (org_id, run_id) references runs (org_id, id)
    on delete set null (run_id)
);
create index chat_messages_thread_idx on chat_messages (org_id, thread_id, created_at);
create index chat_messages_owner_idx on chat_messages (owner_identity_id);
create index chat_messages_sent_by_idx on chat_messages (org_id, sent_by);
create index chat_messages_agent_idx on chat_messages (org_id, agent_id);
create index chat_messages_run_idx on chat_messages (org_id, run_id);
comment on table chat_messages is 'One message of a chat thread';
select app.shape_org_private('chat_messages');
select app.mark_walled('chat_messages');

-- ---------------------------------------------------------------------------------------------------
-- agent_notes: one version of one note in the working memory of the Orchestrator or a supervisor,
-- with the editable notes saved from chats. 05 section 5, 22 section 17.
-- ---------------------------------------------------------------------------------------------------
create table agent_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  agent_id uuid not null,
  -- The note, the same through all of its versions.
  note_id uuid not null default gen_random_uuid(),
  version integer not null default 1 constraint agent_notes_version_check check (version > 0),
  body text not null constraint agent_notes_body_check check (body <> ''),
  source text not null default 'agent'
    constraint agent_notes_source_check check (source in ('agent', 'chat', 'person')),
  source_thread_id uuid,
  run_id uuid,
  written_by uuid,
  written_via_login_id uuid,
  -- agent.note_remove.
  removed_at timestamptz,
  removed_by uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint agent_notes_org_id_key unique (org_id, id),
  constraint agent_notes_version_key unique (org_id, note_id, version),
  constraint agent_notes_agent_fkey foreign key (org_id, agent_id) references agents (org_id, id)
    on delete cascade,
  constraint agent_notes_thread_fkey foreign key (org_id, source_thread_id)
    references chat_threads (org_id, id) on delete set null (source_thread_id),
  constraint agent_notes_run_fkey foreign key (org_id, run_id) references runs (org_id, id)
    on delete set null (run_id),
  constraint agent_notes_written_by_fkey foreign key (org_id, written_by)
    references memberships (org_id, id) on delete set null (written_by),
  constraint agent_notes_removed_by_fkey foreign key (org_id, removed_by)
    references memberships (org_id, id) on delete set null (removed_by)
);
create index agent_notes_agent_idx on agent_notes (org_id, agent_id, created_at desc);
create index agent_notes_thread_idx on agent_notes (org_id, source_thread_id);
create index agent_notes_run_idx on agent_notes (org_id, run_id);
create index agent_notes_written_by_idx on agent_notes (org_id, written_by);
create index agent_notes_removed_by_idx on agent_notes (org_id, removed_by);
comment on table agent_notes is 'One note in the working memory of the Orchestrator or a supervisor';
select app.shape_org('agent_notes');

-- ---------------------------------------------------------------------------------------------------
-- run_steps: one step of a run. 21 section 15, 03 section 4. A retry is a new attempt on the same step.
-- ---------------------------------------------------------------------------------------------------
create table run_steps (
  id uuid not null default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  run_id uuid not null,
  seq integer not null constraint run_steps_seq_check check (seq >= 0),
  attempt integer not null default 1 constraint run_steps_attempt_check check (attempt > 0),
  kind text not null
    constraint run_steps_kind_check check (kind in ('model_call', 'tool_call', 'handoff', 'wait')),
  state text not null default 'running'
    constraint run_steps_state_check check (state in ('running', 'done', 'failed', 'waiting')),
  -- The model task, the operation or the subagent's type.
  name text not null default '',
  task text,
  operation text,
  child_run_id uuid,
  provider text,
  tier text,
  input_tokens bigint not null default 0 constraint run_steps_input_tokens_check check (input_tokens >= 0),
  output_tokens bigint not null default 0 constraint run_steps_output_tokens_check check (output_tokens >= 0),
  cost_micros bigint not null default 0 constraint run_steps_cost_check check (cost_micros >= 0),
  duration_ms bigint constraint run_steps_duration_check check (duration_ms >= 0),
  waits_for jsonb constraint run_steps_waits_for_check check (jsonb_typeof(waits_for) = 'object'),
  wait_until timestamptz,
  failed_reason text,
  -- A detector's mark. It informs and never gates.
  possible_injection boolean not null default false,
  finished_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  primary key (id, created_at),
  constraint run_steps_run_fkey foreign key (org_id, run_id) references runs (org_id, id) on delete cascade,
  constraint run_steps_child_run_fkey foreign key (org_id, child_run_id) references runs (org_id, id)
    on delete set null (child_run_id),
  constraint run_steps_waiting_check check (state <> 'waiting' or kind = 'wait')
) partition by range (created_at);
create index run_steps_run_idx on run_steps (org_id, run_id, seq);
create index run_steps_child_run_idx on run_steps (org_id, child_run_id);
create index run_steps_newest_idx on run_steps (org_id, created_at desc);
create index run_steps_wait_due_idx on run_steps (org_id, wait_until) where state = 'waiting';
comment on table run_steps is 'One step of a run: a model call, a tool call, a hand-off or a wait';
select app.shape_org('run_steps');
select app.mark_monthly('run_steps');

-- ---------------------------------------------------------------------------------------------------
-- run_content: what went into and came out of one step, apart from the trace so that levels can be
-- enforced. 03 section 8, 16 section 13.3, 22 sections 1.3 and 16.8. Walled. A shadow answer is removed
-- once it is graded, and at the latest when its shadow run ends.
-- ---------------------------------------------------------------------------------------------------
create table run_content (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  run_id uuid not null,
  -- The row of run_steps. Empty for what belongs to the whole run, such as the job.
  step_id uuid,
  direction text not null constraint run_content_direction_check check (direction in ('input', 'output')),
  kind text not null
    constraint run_content_kind_check check (kind in ('job', 'instructions', 'reference', 'outside_text',
      'message', 'tool_input', 'tool_output', 'model_output', 'result')),
  -- The layer of 22 section 1.3.
  layer integer constraint run_content_layer_check check (layer between 1 and 11),
  -- The subject of the platform's own material, which the level filters by (16 section 13.2). Empty: the
  -- organization's own, always shown.
  subject text
    constraint run_content_subject_check check (subject in ('safety_layers', 'run_trace',
      'base_instructions', 'playbooks', 'shared_knowledge', 'platform_learning', 'evaluations',
      'model_routes')),
  seq integer not null default 0,
  content jsonb not null,
  is_shadow boolean not null default false,
  -- The row of shadow_calls, and when the shadow run ends.
  shadow_call_id uuid,
  shadow_expires_at timestamptz,
  created_at timestamptz not null default app.now(),
  constraint run_content_org_id_key unique (org_id, id),
  constraint run_content_run_fkey foreign key (org_id, run_id) references runs (org_id, id) on delete cascade,
  constraint run_content_shadow_check check (not is_shadow or shadow_expires_at is not null)
);
create index run_content_run_idx on run_content (org_id, run_id, seq);
create index run_content_step_idx on run_content (org_id, step_id, seq);
create index run_content_shadow_idx on run_content (org_id, shadow_expires_at) where is_shadow;
create index run_content_shadow_call_idx on run_content (shadow_call_id) where shadow_call_id is not null;
comment on table run_content is 'What went into and came out of one step of a run';
select app.shape_org('run_content', admin_read => 'none');
select app.mark_walled('run_content');

-- ---------------------------------------------------------------------------------------------------
-- model_calls: one call of a model, the cost ledger. 22 section 16.7. A row of platform spending carries
-- no organization.
-- ---------------------------------------------------------------------------------------------------
create table model_calls (
  id uuid not null default gen_random_uuid(),
  org_id uuid references organizations (id) on delete cascade,
  run_id uuid,
  run_step_id uuid,
  -- What the ledger is summed by, copied so that it outlives the run.
  agent_type text,
  product_id uuid,
  campaign_id uuid,
  task text not null constraint model_calls_task_check check (task <> ''),
  provider text not null constraint model_calls_provider_check check (provider <> ''),
  model text not null constraint model_calls_model_check check (model <> ''),
  tier text,
  route_version integer,
  route_kind text constraint model_calls_route_kind_check check (route_kind in ('fixed', 'rule', 'decision')),
  -- The decision model's stated reason.
  route_reason text,
  attempt integer not null default 1 constraint model_calls_attempt_check check (attempt > 0),
  input_tokens bigint not null default 0 constraint model_calls_input_check check (input_tokens >= 0),
  output_tokens bigint not null default 0 constraint model_calls_output_check check (output_tokens >= 0),
  cache_read_tokens bigint not null default 0
    constraint model_calls_cache_read_check check (cache_read_tokens >= 0),
  cache_write_tokens bigint not null default 0
    constraint model_calls_cache_write_check check (cache_write_tokens >= 0),
  reasoning_tokens bigint not null default 0
    constraint model_calls_reasoning_check check (reasoning_tokens >= 0),
  cost_micros bigint not null default 0 constraint model_calls_cost_check check (cost_micros >= 0),
  duration_ms bigint constraint model_calls_duration_check check (duration_ms >= 0),
  outcome text not null
    constraint model_calls_outcome_check check (outcome in ('ok', 'rate_limited', 'overloaded', 'refused',
      'too_long', 'bad_request', 'auth', 'timeout', 'invalid_output', 'cancelled')),
  error_detail text,
  provider_request_id text,
  is_shadow boolean not null default false,
  is_batch boolean not null default false,
  created_at timestamptz not null default app.now(),
  primary key (id, created_at),
  constraint model_calls_run_fkey foreign key (org_id, run_id) references runs (org_id, id)
    on delete set null (run_id)
) partition by range (created_at);
create index model_calls_org_idx on model_calls (org_id, created_at desc);
create index model_calls_run_idx on model_calls (org_id, run_id);
create index model_calls_step_idx on model_calls (run_step_id);
create index model_calls_product_idx on model_calls (org_id, product_id, created_at);
create index model_calls_campaign_idx on model_calls (org_id, campaign_id, created_at);
create index model_calls_task_idx on model_calls (task, created_at desc);
comment on table model_calls is 'One call of a model, with its tokens and cost';
select app.shape_org('model_calls', admin_read => 'all', admin_write => 'named', platform_rows => 'hidden');
select app.mark_monthly('model_calls');

-- ---------------------------------------------------------------------------------------------------
-- budgets: one budget. 22 section 16.7, 23 section 16, 13 section 3. For the organization, a product, a
-- campaign or an agent by day or by month, and the monthly budget for paid reads of one connection.
-- ---------------------------------------------------------------------------------------------------
create table budgets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  subject text not null
    constraint budgets_subject_check check (subject in
      ('organization', 'product', 'campaign', 'agent', 'connection')),
  product_id uuid,
  campaign_id uuid,
  agent_id uuid,
  connection_id uuid,
  period text not null constraint budgets_period_check check (period in ('day', 'month')),
  amount_micros bigint not null constraint budgets_amount_check check (amount_micros >= 0),
  -- The first day of the period for which the event at 80% and at 100% was raised, so each is raised once.
  warned_period date,
  spent_period date,
  set_by uuid,
  set_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint budgets_org_id_key unique (org_id, id),
  constraint budgets_one_key unique nulls not distinct
    (org_id, subject, period, product_id, campaign_id, agent_id, connection_id),
  constraint budgets_agent_fkey foreign key (org_id, agent_id) references agents (org_id, id)
    on delete cascade,
  constraint budgets_set_by_fkey foreign key (org_id, set_by)
    references memberships (org_id, id) on delete set null (set_by),
  constraint budgets_subject_id_check check (
    num_nonnulls(product_id, campaign_id, agent_id, connection_id)
      = case when subject = 'organization' then 0 else 1 end
    and (subject <> 'product' or product_id is not null)
    and (subject <> 'campaign' or campaign_id is not null)
    and (subject <> 'agent' or agent_id is not null)
    and (subject <> 'connection' or (connection_id is not null and period = 'month')))
);
create index budgets_product_idx on budgets (org_id, product_id);
create index budgets_campaign_idx on budgets (org_id, campaign_id);
create index budgets_agent_idx on budgets (org_id, agent_id);
create index budgets_connection_idx on budgets (org_id, connection_id);
create index budgets_set_by_idx on budgets (org_id, set_by);
comment on table budgets is 'One budget, for one subject, by day or by month';
select app.shape_org('budgets');
