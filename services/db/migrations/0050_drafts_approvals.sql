-- Drafts, approvals and placements: chapter 27 section 5, with the fields of chapter 27 section 19 and
-- the standing approvals of chapter 28.
--
-- The keys to tables of other areas (products, campaigns, tasks, venues, accounts, mailboxes, runs and so
-- on) are in 0950_fks_drafts.sql.
--
-- product.delete removes a product with its drafts, and what went out stays (20 section 3). So a draft
-- needs its product, and an approval, a standing approval, a placement and a link outlive it.
--
-- Who did something is named in the words of app.caller_kind: person, person_agent (a person's coding
-- agent), platform_agent, job.

-- What a person approved, and what an agent wrote, may not be changed afterwards by the program that
-- serves requests. The triggers below name the columns. A key that is emptied when its record is deleted
-- is changed by the owner of the tables, and passes.
create function app.refuse_change() returns trigger
language plpgsql as $$
begin
  if current_user in ('superseo_api', 'superseo_admin') then
    raise exception '%', tg_argv[0]
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------------------------------
-- standing_approvals: one scope a person approved once (D59). 28 section 2, 21 section 8.1, 23 section
-- 12.1, 24 section 7.1, 18a sections 8.10 and 8.11.
-- ---------------------------------------------------------------------------------------------------
create table standing_approvals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- Empty only after the product was deleted. product.delete ends or declines the live ones first.
  product_id uuid,
  -- The closed list of 28 section 2.2.
  kind text not null
    constraint standing_approvals_kind_check check (kind in ('post_api', 'reply_api', 'review_reply',
      'email_first', 'email_answer', 'listing_change', 'directory_form', 'browser_post')),
  -- The place. For email it is the rulebook entry of the kind of lead. Empty only for directory_form,
  -- whose scope names a kind of directory and not one place.
  venue_id uuid,
  -- The one account it posts from. For email the account is the mailbox. An account that is removed
  -- leaves the field empty, and then no item is inside the scope.
  account_id uuid,
  mailbox_id uuid,
  route text not null constraint standing_approvals_route_check check (route in ('api', 'browser')),
  -- What the text may be: the text kinds, the campaign, for email the audience rule or the kinds of reply,
  -- for a review reply the star range, for a listing the fields that may change.
  scope jsonb not null
    constraint standing_approvals_scope_check check (jsonb_typeof(scope) = 'object'),
  -- The SHA-256 hash of product, kind, place, account, route and scope, in hexadecimal. The page shows the
  -- first 12 characters. Caps, budget, dates and the hold are not part of it: making one stricter does not
  -- change it (21 section 8.1).
  fingerprint text not null
    constraint standing_approvals_fingerprint_check check (fingerprint ~ '^[0-9a-f]{64}$'),

  -- At most so many a day and a week: {"per_day": 5, "per_week": 20}. One of the two may be left out.
  caps jsonb not null
    constraint standing_approvals_caps_check
    check (jsonb_typeof(caps) = 'object' and caps ?| array['per_day', 'per_week']),
  -- For models and paid sources over its whole period, the second reader included.
  budget_cents bigint not null
    constraint standing_approvals_budget_cents_check check (budget_cents >= 0),
  spent_cents bigint not null default 0
    constraint standing_approvals_spent_cents_check check (spent_cents >= 0),
  -- One call can cost less than a cent. This is what was spent beyond spent_cents and is not a cent yet.
  spent_part_micros bigint not null default 0
    constraint standing_approvals_spent_part_micros_check check (spent_part_micros between 0 and 9999),
  -- Set when it is given.
  starts_at timestamptz,
  ends_at timestamptz not null,
  -- Each item waits so long, visible, before it leaves.
  hold_minutes integer not null default 0
    constraint standing_approvals_hold_minutes_check check (hold_minutes >= 0),
  -- The three real drafts the person saw when giving it, each whole, with its checks.
  examples jsonb not null default '[]'
    constraint standing_approvals_examples_check check (jsonb_typeof(examples) = 'array'),

  state text not null default 'proposed'
    constraint standing_approvals_state_check
    check (state in ('proposed', 'active', 'paused', 'ended', 'declined')),

  -- Who asks, and why. The reason is shown apart, as the words of the one who asks.
  proposed_by_kind text not null
    constraint standing_approvals_proposed_by_kind_check
    check (proposed_by_kind in ('person', 'person_agent', 'platform_agent', 'job')),
  proposed_by uuid,
  proposed_via_login_id uuid,
  proposed_run_id uuid,
  proposed_reason text not null default '',

  -- The person, under their own signed-in session. The id of the session stays after the session is gone.
  given_by uuid,
  given_at timestamptz,
  given_session_id uuid,
  declined_by uuid,
  declined_at timestamptz,
  decline_reason text,
  tightened_by uuid,
  tightened_via_login_id uuid,
  tightened_at timestamptz,
  renewed_by uuid,
  renewed_at timestamptz,
  resumed_by uuid,
  resumed_at timestamptz,

  -- Which trip paused it. Empty when a person did, or when the one who gave it may no longer approve.
  trip text
    constraint standing_approvals_trip_check check (trip in ('removed', 'account_warning', 'complaint',
      'mail_health', 'sent_back', 'fact_changed', 'rule_changed', 'budget')),
  -- The record behind the trip: the placement, the account, the thread, the fact, the venue.
  trip_record_kind text,
  trip_record_id uuid,
  paused_at timestamptz,
  paused_by uuid,
  paused_via_login_id uuid,
  pause_reason text,
  -- The tightened rule was read by a person. Before that a rule_changed trip is not resumed.
  rule_read_at timestamptz,
  rule_read_by uuid,
  -- Items in a row that failed a check or that the second reader refused. A released item sets it to 0.
  miss_streak integer not null default 0
    constraint standing_approvals_miss_streak_check check (miss_streak >= 0),

  -- When standing.ending_soon was raised for this end date. Renewing empties it.
  ending_soon_at timestamptz,
  ended_at timestamptz,
  ended_by uuid,
  ended_via_login_id uuid,
  end_reason text,
  -- The newer one that took its scope.
  replaced_by_id uuid,

  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint standing_approvals_org_id_key unique (org_id, id),
  constraint standing_approvals_proposed_by_fkey foreign key (org_id, proposed_by)
    references memberships (org_id, id) on delete set null (proposed_by),
  -- A membership is kept when a member is removed, so who gave the yes always has a name.
  constraint standing_approvals_given_by_fkey foreign key (org_id, given_by)
    references memberships (org_id, id),
  constraint standing_approvals_declined_by_fkey foreign key (org_id, declined_by)
    references memberships (org_id, id) on delete set null (declined_by),
  constraint standing_approvals_tightened_by_fkey foreign key (org_id, tightened_by)
    references memberships (org_id, id) on delete set null (tightened_by),
  constraint standing_approvals_renewed_by_fkey foreign key (org_id, renewed_by)
    references memberships (org_id, id) on delete set null (renewed_by),
  constraint standing_approvals_resumed_by_fkey foreign key (org_id, resumed_by)
    references memberships (org_id, id) on delete set null (resumed_by),
  constraint standing_approvals_paused_by_fkey foreign key (org_id, paused_by)
    references memberships (org_id, id) on delete set null (paused_by),
  constraint standing_approvals_rule_read_by_fkey foreign key (org_id, rule_read_by)
    references memberships (org_id, id) on delete set null (rule_read_by),
  constraint standing_approvals_ended_by_fkey foreign key (org_id, ended_by)
    references memberships (org_id, id) on delete set null (ended_by),
  constraint standing_approvals_replaced_by_fkey foreign key (org_id, replaced_by_id)
    references standing_approvals (org_id, id) on delete set null (replaced_by_id),

  constraint standing_approvals_place_check check (venue_id is not null or kind = 'directory_form'),
  constraint standing_approvals_mailbox_check
    check (case when kind in ('email_first', 'email_answer') then account_id is null
      else mailbox_id is null end),
  constraint standing_approvals_kind_route_check
    check (case when kind in ('post_api', 'reply_api', 'email_first', 'email_answer') then route = 'api'
      when kind in ('browser_post', 'directory_form') then route = 'browser' else true end),
  constraint standing_approvals_given_check check ((given_by is null) = (given_at is null)),
  constraint standing_approvals_live_check
    check (state not in ('active', 'paused') or (given_at is not null and starts_at is not null
      and jsonb_array_length(examples) = 3)),
  constraint standing_approvals_never_given_check
    check (state not in ('proposed', 'declined') or given_at is null),
  -- It always ends: 90 days at most after it was given or renewed.
  constraint standing_approvals_length_check
    check (ends_at > coalesce(starts_at, created_at)
      and ends_at - greatest(created_at, starts_at, given_at, renewed_at) <= interval '90 days'),
  constraint standing_approvals_paused_check
    check ((state <> 'paused' or paused_at is not null) and (trip is null or paused_at is not null)),
  constraint standing_approvals_active_check
    check (state <> 'active' or (paused_at is null and trip is null)),
  constraint standing_approvals_trip_record_check
    check ((trip_record_kind is null) = (trip_record_id is null)),
  constraint standing_approvals_declined_check
    check ((state = 'declined') = (declined_at is not null)
      and (state <> 'declined' or coalesce(decline_reason, '') <> '')),
  constraint standing_approvals_ended_check
    check ((state = 'ended') = (ended_at is not null)
      and (state <> 'ended' or coalesce(end_reason, '') <> ''))
);
-- For one scope at most one is proposed, and at most one is active or paused.
create unique index standing_approvals_one_proposed_idx on standing_approvals (org_id, fingerprint)
  where state = 'proposed';
create unique index standing_approvals_one_live_idx on standing_approvals (org_id, fingerprint)
  where state in ('active', 'paused');
create index standing_approvals_product_idx on standing_approvals (org_id, product_id, state);
create index standing_approvals_state_idx on standing_approvals (org_id, state, ends_at);
-- What the release step and the trips look one up by.
create index standing_approvals_venue_idx on standing_approvals (venue_id, state);
create index standing_approvals_account_idx on standing_approvals (org_id, account_id, state);
create index standing_approvals_mailbox_idx on standing_approvals (org_id, mailbox_id, state);
create index standing_approvals_given_by_idx on standing_approvals (org_id, given_by);
create index standing_approvals_run_idx on standing_approvals (org_id, proposed_run_id);
create index standing_approvals_ends_due_idx on standing_approvals (ends_at)
  where state in ('active', 'paused');
create index standing_approvals_unanswered_due_idx on standing_approvals (created_at)
  where state = 'proposed';
-- The admin app shows counts by kind and state for each organization (27 section 20).
select app.shape_org('standing_approvals', admin_read => 'all');
comment on table standing_approvals is 'One scope that a person approved once, inside which items leave by themselves';

-- A changed scope is another standing approval, which a person gives (28 section 2.1).
create trigger refuse_change before update on standing_approvals for each row
  when ((old.product_id, old.kind, old.venue_id, old.account_id, old.mailbox_id, old.route, old.scope,
      old.fingerprint)
    is distinct from (new.product_id, new.kind, new.venue_id, new.account_id, new.mailbox_id, new.route,
      new.scope, new.fingerprint))
  execute function app.refuse_change('The scope of a standing approval is fixed: a changed one is given anew');

-- ---------------------------------------------------------------------------------------------------
-- drafts: text for one venue, in versions. For a Brief only place, a brief with no prose. 02 section 4,
-- 21 section 6, 11 section 3 (fields), 14 section 6.6 (a single note), 18a sections 8.4 and 8.5.
-- ---------------------------------------------------------------------------------------------------
create table drafts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  campaign_id uuid,
  task_id uuid,
  venue_id uuid not null,
  -- What it leaves from. For an email the mailbox.
  account_id uuid,
  mailbox_id uuid,
  route text
    constraint drafts_route_check check (route in ('api', 'browser', 'by_hand', 'pull_request')),
  kind text not null default 'text' constraint drafts_kind_check check (kind in ('text', 'brief')),
  -- The kind of text that the scope of a standing approval names, such as a reply or a weekly note.
  text_kind text,
  title text not null default '',
  language text,
  -- What it answers: the address in the place, or the thread in the mailbox. For a note: the person.
  answers_url text,
  mail_thread_id uuid,
  lead_person_id uuid,
  -- The one tagged link that it carries.
  link_id uuid,
  -- For a place with several fields: one value for each field, as in the newest version.
  fields jsonb constraint drafts_fields_check check (jsonb_typeof(fields) = 'object'),

  state text not null default 'drafting'
    constraint drafts_state_check check (state in ('drafting', 'flagged', 'ready', 'waiting_approval',
      'sent_back', 'approved', 'sent', 'stale', 'discarded')),
  -- What changed since it was checked: the thread, the venue's entry, a fact, a never-say entry.
  stale_reason text,
  stale_at timestamptz,
  -- How often the Drafter wrote again after the Reviewer sent it back. Two at most.
  review_rounds integer not null default 0
    constraint drafts_review_rounds_check check (review_rounds between 0 and 2),
  -- The second reader could not run: when it was first tried for this item, and when it is tried again.
  -- Every 5 minutes for an hour, then a task is queued (21 section 8.1).
  second_reader_since timestamptz,
  second_reader_retry_at timestamptz,
  sent_at timestamptz,
  discarded_at timestamptz,
  discarded_by uuid,
  discarded_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint drafts_org_id_key unique (org_id, id),
  constraint drafts_discarded_by_fkey foreign key (org_id, discarded_by)
    references memberships (org_id, id) on delete set null (discarded_by),
  constraint drafts_from_check check (account_id is null or mailbox_id is null),
  constraint drafts_stale_check check (state <> 'stale' or coalesce(stale_reason, '') <> ''),
  constraint drafts_second_reader_check
    check (second_reader_retry_at is null or second_reader_since is not null),
  constraint drafts_sent_check check ((state = 'sent') = (sent_at is not null)),
  constraint drafts_discarded_check check ((state = 'discarded') = (discarded_at is not null))
);
create index drafts_product_idx on drafts (org_id, product_id, state, created_at desc);
create index drafts_state_idx on drafts (org_id, state, created_at desc);
create index drafts_campaign_idx on drafts (org_id, campaign_id);
create index drafts_task_idx on drafts (org_id, task_id);
-- A change of a rulebook entry checks every draft that waits for that place, in every organization.
create index drafts_venue_idx on drafts (venue_id, state);
create index drafts_account_idx on drafts (org_id, account_id);
create index drafts_mailbox_idx on drafts (org_id, mailbox_id);
create index drafts_mail_thread_idx on drafts (org_id, mail_thread_id);
create index drafts_lead_person_idx on drafts (org_id, lead_person_id);
create index drafts_link_idx on drafts (org_id, link_id);
create index drafts_second_reader_due_idx on drafts (second_reader_retry_at)
  where second_reader_retry_at is not null;
select app.shape_org('drafts');
comment on table drafts is 'Text for one venue, or a brief with no prose for a Brief only place';

-- ---------------------------------------------------------------------------------------------------
-- draft_versions: one saved version. It never changes: only its checks finish. 21 section 6, 09
-- sections 3 and 5.3, 22 section 9, 23 sections 3, 4 and 9.
-- ---------------------------------------------------------------------------------------------------
create table draft_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  draft_id uuid not null,
  version integer not null constraint draft_versions_version_check check (version >= 1),

  -- The author is the caller that the pipeline recorded, never a field that the caller sends (24 section
  -- 7.1). For a text of a platform agent: which agent wrote it, in which run, on which provider's model.
  author_kind text not null
    constraint draft_versions_author_kind_check
    check (author_kind in ('person', 'person_agent', 'platform_agent')),
  author_id uuid,
  author_via_login_id uuid,
  author_agent_type text,
  author_provider text,
  run_id uuid,

  -- The content is one or more of these: the text, one value for each field, the files of a pull request
  -- with body as its description, or a brief (facts, structure, timing, what not to do).
  body text,
  fields jsonb constraint draft_versions_fields_check check (jsonb_typeof(fields) = 'object'),
  change_set jsonb
    constraint draft_versions_change_set_check check (jsonb_typeof(change_set) = 'array'),
  brief jsonb constraint draft_versions_brief_check check (jsonb_typeof(brief) = 'object'),
  language text,
  asset_ids uuid[] not null default '{}',
  -- The writer's notes for the person, and the note behind the version.
  note text,

  -- The claims of the text, each with the fact it rests on: [{"claim": .., "fact_id": ..}]. A claim about
  -- a recipient has lead_fact_id.
  facts_used jsonb not null default '[]'
    constraint draft_versions_facts_used_check check (jsonb_typeof(facts_used) = 'array'),
  -- The parts that only the person can supply. A draft with one cannot become a pull request.
  open_slots jsonb not null default '[]'
    constraint draft_versions_open_slots_check check (jsonb_typeof(open_slots) = 'array'),
  -- The open questions of the product's profile whose claim was left out (28 section 4).
  claims_left_out jsonb not null default '[]'
    constraint draft_versions_claims_left_out_check check (jsonb_typeof(claims_left_out) = 'array'),
  -- Whether the maker's disclosure is in the text.
  has_disclosure boolean,

  check_state text not null default 'checking'
    constraint draft_versions_check_state_check
    check (check_state in ('checking', 'passed', 'flagged', 'not_run')),
  checked_at timestamptz,
  -- Filled by the Near duplicate check, and compared only with vectors of the same model. Empty when no
  -- vector could be made: word overlap alone decides then.
  embedding vector,
  embedding_model text,

  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint draft_versions_org_id_key unique (org_id, id),
  constraint draft_versions_version_key unique (org_id, draft_id, version),
  constraint draft_versions_draft_fkey foreign key (org_id, draft_id)
    references drafts (org_id, id) on delete cascade,
  constraint draft_versions_author_fkey foreign key (org_id, author_id)
    references memberships (org_id, id) on delete set null (author_id),
  constraint draft_versions_content_check
    check (num_nonnulls(body, fields, change_set, brief) > 0
      and (brief is null or num_nonnulls(body, fields, change_set) = 0)),
  constraint draft_versions_agent_check
    check (author_kind <> 'platform_agent' or author_agent_type is not null),
  constraint draft_versions_embedding_check check ((embedding is null) = (embedding_model is null))
);
-- A fact that is retired finds the texts that rest on it: facts_used @> '[{"fact_id": ..}]'.
create index draft_versions_facts_used_idx on draft_versions using gin (facts_used jsonb_path_ops);
create index draft_versions_assets_idx on draft_versions using gin (asset_ids);
create index draft_versions_run_idx on draft_versions (org_id, run_id);
create index draft_versions_author_idx on draft_versions (org_id, author_id);
create index draft_versions_newest_idx on draft_versions (org_id, created_at desc);
select app.shape_org('draft_versions');
comment on table draft_versions is 'One saved version of a draft, with its author';

create trigger refuse_change before update on draft_versions for each row
  when ((old.draft_id, old.version, old.author_kind, old.author_id, old.author_via_login_id,
      old.author_agent_type, old.author_provider, old.run_id, old.body, old.fields, old.change_set,
      old.brief, old.language, old.asset_ids, old.note, old.facts_used, old.open_slots,
      old.claims_left_out, old.has_disclosure)
    is distinct from (new.draft_id, new.version, new.author_kind, new.author_id, new.author_via_login_id,
      new.author_agent_type, new.author_provider, new.run_id, new.body, new.fields, new.change_set,
      new.brief, new.language, new.asset_ids, new.note, new.facts_used, new.open_slots,
      new.claims_left_out, new.has_disclosure))
  execute function app.refuse_change('A saved version of a draft never changes: save a new one');

-- ---------------------------------------------------------------------------------------------------
-- guardrail_checks: one check on one version, or on one asset. 21 section 7, 23 sections 2 and 11, 11
-- section 5.5. The second reader is not a check and has no row here.
-- ---------------------------------------------------------------------------------------------------
create table guardrail_checks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  draft_version_id uuid,
  asset_id uuid,
  -- The eight checks in their order (23 section 2), and for an asset the demo-data check.
  check_key text not null
    constraint guardrail_checks_check_key_check check (check_key in ('text_tier', 'fact_sheet',
      'never_say', 'mechanical', 'rulebook', 'pacing', 'near_duplicate', 'reviewer', 'demo_data')),
  result text not null default 'pending'
    constraint guardrail_checks_result_check check (result in ('pending', 'pass', 'warn', 'fail',
      'not_run', 'overridden', 'stale')),
  -- What it flagged. Each flag has an id, the words, the rule, the reason, its level and whether a person
  -- may accept it. A flag that was accepted holds who, when and why.
  flags jsonb not null default '[]'
    constraint guardrail_checks_flags_check check (jsonb_typeof(flags) = 'array'),
  -- What it rested on: the distance, the other text, that word overlap decided alone.
  evidence jsonb not null default '{}'
    constraint guardrail_checks_evidence_check check (jsonb_typeof(evidence) = 'object'),
  ran_at timestamptz,
  -- For the Reviewer: its run, and whose model read the text.
  run_id uuid,
  provider text,
  not_run_reason text,
  -- A check that could not run is tried every 5 minutes for an hour, then a task is queued.
  not_run_since timestamptz,
  retry_at timestamptz,
  stale_reason text,
  -- The person whose acceptance made it overridden: the last of its flags.
  overridden_by uuid,
  overridden_via_login_id uuid,
  overridden_at timestamptz,
  override_reason text,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint guardrail_checks_org_id_key unique (org_id, id),
  constraint guardrail_checks_version_key unique (org_id, draft_version_id, check_key),
  constraint guardrail_checks_asset_key unique (org_id, asset_id, check_key),
  constraint guardrail_checks_draft_version_fkey foreign key (org_id, draft_version_id)
    references draft_versions (org_id, id) on delete cascade,
  constraint guardrail_checks_overridden_by_fkey foreign key (org_id, overridden_by)
    references memberships (org_id, id) on delete set null (overridden_by),
  constraint guardrail_checks_subject_check
    check (num_nonnulls(draft_version_id, asset_id) = 1
      and (asset_id is not null) = (check_key = 'demo_data')),
  constraint guardrail_checks_not_run_check
    check (result <> 'not_run' or coalesce(not_run_reason, '') <> ''),
  constraint guardrail_checks_retry_check check (retry_at is null or not_run_since is not null),
  -- Nobody can accept a flag of these checks (23 section 11).
  constraint guardrail_checks_overridden_check
    check (result <> 'overridden' or (overridden_at is not null and coalesce(override_reason, '') <> ''
      and check_key not in ('text_tier', 'fact_sheet', 'never_say', 'pacing', 'demo_data')))
);
create index guardrail_checks_product_idx on guardrail_checks (org_id, product_id, check_key, ran_at desc);
create index guardrail_checks_run_idx on guardrail_checks (org_id, run_id);
create index guardrail_checks_retry_due_idx on guardrail_checks (retry_at) where retry_at is not null;
create index guardrail_checks_waiting_idx on guardrail_checks (org_id, result)
  where result in ('pending', 'stale');
select app.shape_org('guardrail_checks');
comment on table guardrail_checks is 'One guardrail check on one version of a draft, or on one asset';

-- ---------------------------------------------------------------------------------------------------
-- approvals: one item that leaves in a person's name, or one request that waits for a person's yes to one
-- exact payload. 21 section 8, 24 section 7, 23 section 12, 28 section 2.1, 22 section 10.1.
-- ---------------------------------------------------------------------------------------------------
create table approvals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- Empty for a request of the organization itself, such as a billing change.
  product_id uuid,
  campaign_id uuid,
  task_id uuid,
  draft_version_id uuid,
  -- The record it is about when that is not a draft version: a sequence, a prompt set, an experiment.
  record_kind text,
  record_id uuid,

  kind text not null
    constraint approvals_kind_check check (kind in ('item', 'standing', 'breakpoint')),
  -- The standing approval it left under.
  standing_approval_id uuid,
  -- On a request: the active standing approval whose scope the item is inside, when a condition held it
  -- back. standing.release_list shows it as held for a person.
  held_under_id uuid,

  -- The operation that runs once it is approved, such as outreach.sequence_start.
  operation text not null constraint approvals_operation_check check (operation <> ''),
  -- Everything that decides what goes out, and its SHA-256 hash in hexadecimal: JSON with sorted keys and
  -- no spare spaces, text in one Unicode form (24 section 7).
  payload jsonb not null constraint approvals_payload_check check (jsonb_typeof(payload) = 'object'),
  payload_hash text not null
    constraint approvals_payload_hash_check check (payload_hash ~ '^[0-9a-f]{64}$'),
  -- What the release step compares with a scope, field by field.
  standing_kind text
    constraint approvals_standing_kind_check check (standing_kind in ('post_api', 'reply_api',
      'review_reply', 'email_first', 'email_answer', 'listing_change', 'directory_form', 'browser_post')),
  text_kind text,
  venue_id uuid,
  account_id uuid,
  mailbox_id uuid,
  route text constraint approvals_route_check check (route in ('api', 'browser', 'pull_request')),

  -- Who asked, and the agent's own words on why. The page shows them apart from the payload.
  asked_by_kind text not null
    constraint approvals_asked_by_kind_check
    check (asked_by_kind in ('person', 'person_agent', 'platform_agent', 'job')),
  asked_by uuid,
  asked_via_login_id uuid,
  asked_run_id uuid,
  asked_note text,

  state text not null default 'pending'
    constraint approvals_state_check check (state in ('pending', 'approved', 'used', 'sent_back',
      'expired', 'cancelled', 'void')),
  waits_because text
    constraint approvals_waits_because_check check (waits_because in ('no_standing', 'standing_paused',
      'never_standing', 'check', 'second_reader', 'agent_text', 'breakpoint', 'pause')),
  -- Which check flagged it, and which breakpoint or row of the autonomy table caught it.
  waits_check text
    constraint approvals_waits_check_check check (waits_check in ('text_tier', 'fact_sheet', 'never_say',
      'mechanical', 'rulebook', 'pacing', 'near_duplicate', 'reviewer')),
  breakpoint text,
  -- Empty when it was not asked.
  second_reader text
    constraint approvals_second_reader_check check (second_reader in ('agreed', 'disagreed', 'not_run')),
  second_reader_reason text,
  second_reader_words text[] not null default '{}',

  -- The request expires. An approved payload may be sent until use_by, and not before leaves_at.
  expires_at timestamptz,
  leaves_at timestamptz,
  use_by timestamptz,

  -- The person who approved it or sent it back, under which session and through which channel. The id of
  -- the session stays after the session is gone.
  decided_by uuid,
  decided_at timestamptz,
  decided_session_id uuid,
  decided_channel text
    constraint approvals_decided_channel_check
    check (decided_channel in ('app', 'phone', 'approval_page')),
  -- The note it was sent back with.
  decision_note text,

  -- The sender's work. A sequence's approval covers the sends that its payload lists, and they are counted.
  sends_total integer not null default 1
    constraint approvals_sends_total_check check (sends_total >= 1),
  sends_done integer not null default 0,
  -- Set before the provider is called, so that a send whose answer was lost is never made twice.
  sending_since timestamptz,
  refused_at timestamptz,
  refused_reason text,
  used_at timestamptz,

  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_via_login_id uuid,
  cancel_reason text,
  -- The row that made this one unnecessary: a request for a newer version, or the standing row.
  replaced_by_id uuid,
  -- What differed when the payload was built again at sending.
  voided_at timestamptz,
  void_detail jsonb constraint approvals_void_detail_check check (jsonb_typeof(void_detail) = 'object'),
  expired_at timestamptz,

  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint approvals_org_id_key unique (org_id, id),
  constraint approvals_draft_version_fkey foreign key (org_id, draft_version_id)
    references draft_versions (org_id, id) on delete set null (draft_version_id),
  constraint approvals_standing_approval_fkey foreign key (org_id, standing_approval_id)
    references standing_approvals (org_id, id),
  constraint approvals_held_under_fkey foreign key (org_id, held_under_id)
    references standing_approvals (org_id, id) on delete set null (held_under_id),
  constraint approvals_asked_by_fkey foreign key (org_id, asked_by)
    references memberships (org_id, id) on delete set null (asked_by),
  -- A membership is kept when a member is removed, so who gave the yes always has a name.
  constraint approvals_decided_by_fkey foreign key (org_id, decided_by)
    references memberships (org_id, id),
  constraint approvals_cancelled_by_fkey foreign key (org_id, cancelled_by)
    references memberships (org_id, id) on delete set null (cancelled_by),
  constraint approvals_replaced_by_fkey foreign key (org_id, replaced_by_id)
    references approvals (org_id, id) on delete set null (replaced_by_id),

  constraint approvals_record_check check ((record_kind is null) = (record_id is null)),
  constraint approvals_from_check check (account_id is null or mailbox_id is null),
  -- A standing row is born approved, names its standing approval and when it leaves, and nobody decided it.
  constraint approvals_standing_check
    check (case when kind = 'standing' then standing_approval_id is not null and leaves_at is not null
        and decided_by is null and waits_because is null and held_under_id is null
        and state not in ('pending', 'sent_back') and second_reader is not distinct from 'agreed'
      else standing_approval_id is null and expires_at is not null and waits_because is not null end),
  constraint approvals_breakpoint_check
    check ((kind = 'breakpoint') = (breakpoint is not null)
      and (kind = 'breakpoint') = (waits_because is not distinct from 'breakpoint')),
  constraint approvals_waits_check_named_check
    check ((waits_because is not distinct from 'check') = (waits_check is not null)),
  constraint approvals_second_reader_reason_check
    check (second_reader is distinct from 'disagreed' or coalesce(second_reader_reason, '') <> ''),
  constraint approvals_decided_check
    check ((decided_at is null) = (decided_by is null)
      and (decided_at is null) = (decided_channel is null)
      and (decided_at is null) = (decided_session_id is null)),
  -- No request becomes approved without a person (D59).
  constraint approvals_yes_check
    check (kind = 'standing' or state not in ('approved', 'used', 'void', 'sent_back')
      or decided_at is not null),
  constraint approvals_pending_check check (state <> 'pending' or decided_at is null),
  constraint approvals_use_by_check check (state not in ('approved', 'used') or use_by is not null),
  constraint approvals_sends_done_check check (sends_done between 0 and sends_total),
  constraint approvals_sent_back_check
    check (state <> 'sent_back' or coalesce(decision_note, '') <> ''),
  constraint approvals_used_check check ((state = 'used') = (used_at is not null)),
  constraint approvals_cancelled_check
    check ((state = 'cancelled') = (cancelled_at is not null)
      and (state <> 'cancelled' or coalesce(cancel_reason, '') <> '')),
  constraint approvals_void_check check ((state = 'void') = (voided_at is not null)),
  constraint approvals_expired_check check ((state = 'expired') = (expired_at is not null))
);
-- The same payload waits once, and is approved once until it is used: asking again returns that row.
create unique index approvals_one_open_payload_idx on approvals (org_id, payload_hash)
  where state in ('pending', 'approved');
create index approvals_state_idx on approvals (org_id, state, created_at desc);
create index approvals_product_idx on approvals (org_id, product_id, state, created_at desc);
create index approvals_campaign_idx on approvals (org_id, campaign_id);
create index approvals_task_idx on approvals (org_id, task_id);
create index approvals_draft_version_idx on approvals (org_id, draft_version_id);
create index approvals_record_idx on approvals (org_id, record_kind, record_id);
-- What left under a standing approval, and the count against its caps.
create index approvals_standing_idx on approvals (org_id, standing_approval_id, leaves_at);
create index approvals_held_under_idx on approvals (org_id, held_under_id);
-- The requests that a standing approval may cover once it is given or resumed (21 section 8.1).
create index approvals_wait_for_standing_idx on approvals (org_id, standing_kind, venue_id)
  where state = 'pending' and waits_because in ('no_standing', 'standing_paused');
create index approvals_venue_idx on approvals (venue_id);
create index approvals_account_idx on approvals (org_id, account_id);
create index approvals_mailbox_idx on approvals (org_id, mailbox_id);
create index approvals_run_idx on approvals (org_id, asked_run_id);
create index approvals_expires_due_idx on approvals (expires_at) where state = 'pending';
create index approvals_leaves_due_idx on approvals (leaves_at) where state = 'approved';
create index approvals_use_by_due_idx on approvals (use_by) where state = 'approved';
select app.shape_org('approvals');
comment on table approvals is 'One item that leaves in a person''s name, or one request that waits for a person''s yes';

-- A yes is bound to what was shown. Any change needs a new request (21 section 8).
create trigger refuse_change before update on approvals for each row
  when ((old.kind, old.standing_approval_id, old.operation, old.payload, old.payload_hash,
      old.draft_version_id, old.record_kind, old.record_id, old.account_id, old.mailbox_id, old.route,
      old.asked_by_kind, old.asked_by, old.asked_via_login_id)
    is distinct from (new.kind, new.standing_approval_id, new.operation, new.payload, new.payload_hash,
      new.draft_version_id, new.record_kind, new.record_id, new.account_id, new.mailbox_id, new.route,
      new.asked_by_kind, new.asked_by, new.asked_via_login_id))
  execute function app.refuse_change('The payload of an approval is fixed: a changed one needs a new request');

-- ---------------------------------------------------------------------------------------------------
-- placements: one thing that went out. 21 section 9, 09 section 3 (pull requests), 13 sections 3, 5.8 and
-- 5.9, 23 sections 3 and 8. An email is not a placement: it is a message of its thread.
-- ---------------------------------------------------------------------------------------------------
create table placements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- Empty only after the product was deleted.
  product_id uuid,
  campaign_id uuid,
  task_id uuid,
  draft_version_id uuid,
  -- Empty for a post by hand, a pull request, and a form outside a signed-in scope.
  approval_id uuid,
  venue_id uuid not null,
  account_id uuid,
  -- The placement in whose thread this one is a reply. It is not counted as a new promotional one.
  parent_placement_id uuid,
  route text not null
    constraint placements_route_check check (route in ('api', 'browser', 'by_hand', 'pull_request')),
  -- The address. A change to a store listing and a reply to a review share the address of the listing.
  url text not null constraint placements_url_check check (url <> ''),
  is_shared_url boolean not null default false,
  -- The provider's own id of the post, the reply or the change.
  provider_ref text,
  -- Its text names the product or carries its link.
  is_promotional boolean not null default true,

  -- Who posted it. A post by hand names the person. Who reported it is recorded_by.
  posted_by_kind text not null
    constraint placements_posted_by_kind_check check (posted_by_kind in ('person', 'platform')),
  posted_by uuid,
  posted_at timestamptz not null,
  -- Empty: the sender, or the Listener that found it.
  recorded_by uuid,
  recorded_via_login_id uuid,

  state text not null default 'recorded'
    constraint placements_state_check check (state in ('recorded', 'live', 'not_found', 'removed')),
  verified_by text
    constraint placements_verified_by_check check (verified_by in ('api', 'listener', 'person')),
  live_verified_at timestamptz,
  -- The member who said that it is there, and what the check or the person saw.
  verified_by_member uuid,
  verified_via_login_id uuid,
  evidence jsonb constraint placements_evidence_check check (jsonb_typeof(evidence) = 'object'),
  last_checked_at timestamptz,
  next_check_at timestamptz,
  -- The live checks that were made, oldest first, each with its time and its result.
  checks jsonb not null default '[]'
    constraint placements_checks_check check (jsonb_typeof(checks) = 'array'),
  -- Checks in a row that did not find it, and when the first of them was: the day it is counted as gone.
  missed_checks integer not null default 0
    constraint placements_missed_checks_check check (missed_checks >= 0),
  first_missed_at timestamptz,
  -- The text as found, whether it differs from what was approved, and the file of the captured page.
  live_text text,
  differs_from_approved boolean,
  capture uuid,
  -- For a post by hand: how far its text is from the suggestion, from 0 (the same) to 1.
  suggestion_distance numeric
    constraint placements_suggestion_distance_check check (suggestion_distance between 0 and 1),
  -- The thread under it is read for 14 days.
  replies_checked_at timestamptz,
  replies_until timestamptz,

  removed_at timestamptz,
  -- By whom, why and under which rule, as far as it is known.
  removed_by_whom text,
  removed_reason text,
  removed_rule text,
  removal_recorded_by uuid,
  removal_recorded_via_login_id uuid,

  -- A pull request of the platform, or one that a person opened from their own account, such as an entry on
  -- a curated list. That one has the route by_hand (12 section 5).
  pr_number integer constraint placements_pr_number_check check (pr_number > 0),
  pr_state text constraint placements_pr_state_check check (pr_state in ('open', 'merged', 'closed')),
  -- One that nobody merged is closed on this date, 30 days after it was opened.
  pr_close_at timestamptz,

  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint placements_org_id_key unique (org_id, id),
  constraint placements_draft_version_fkey foreign key (org_id, draft_version_id)
    references draft_versions (org_id, id) on delete set null (draft_version_id),
  constraint placements_approval_fkey foreign key (org_id, approval_id)
    references approvals (org_id, id) on delete set null (approval_id),
  constraint placements_parent_fkey foreign key (org_id, parent_placement_id)
    references placements (org_id, id) on delete set null (parent_placement_id),
  constraint placements_posted_by_fkey foreign key (org_id, posted_by)
    references memberships (org_id, id) on delete set null (posted_by),
  constraint placements_recorded_by_fkey foreign key (org_id, recorded_by)
    references memberships (org_id, id) on delete set null (recorded_by),
  constraint placements_verified_by_member_fkey foreign key (org_id, verified_by_member)
    references memberships (org_id, id) on delete set null (verified_by_member),
  constraint placements_removal_recorded_by_fkey foreign key (org_id, removal_recorded_by)
    references memberships (org_id, id) on delete set null (removal_recorded_by),
  constraint placements_by_hand_check check ((route = 'by_hand') = (posted_by_kind = 'person')),
  constraint placements_live_check
    check (state <> 'live' or (live_verified_at is not null and verified_by is not null)),
  constraint placements_removed_check check (state <> 'removed' or removed_at is not null),
  constraint placements_pr_check
    check ((pr_number is null) = (pr_state is null)
      and (route <> 'pull_request' or pr_number is not null)
      and (pr_number is null or route in ('pull_request', 'by_hand')))
);
-- An address is a placement once (21 section 9).
create unique index placements_url_idx on placements (org_id, url) where not is_shared_url;
create index placements_product_idx on placements (org_id, product_id, state, posted_at desc);
create index placements_state_idx on placements (org_id, state, posted_at desc);
create index placements_newest_idx on placements (org_id, posted_at desc);
create index placements_campaign_idx on placements (org_id, campaign_id);
create index placements_task_idx on placements (org_id, task_id);
create index placements_draft_version_idx on placements (org_id, draft_version_id);
create index placements_approval_idx on placements (org_id, approval_id);
create index placements_parent_idx on placements (org_id, parent_placement_id);
-- Pacing counts over sliding windows, for an account and for a community (23 section 8).
create index placements_account_idx on placements (org_id, account_id, posted_at desc);
create index placements_venue_idx on placements (org_id, venue_id, posted_at desc);
create index placements_check_due_idx on placements (next_check_at) where next_check_at is not null;
create index placements_replies_due_idx on placements (replies_until) where replies_until is not null;
create index placements_pr_close_due_idx on placements (pr_close_at) where pr_state = 'open';
select app.shape_org('placements');
comment on table placements is 'One thing that went out: where, by which route, who posted it, and whether it is still there';

-- ---------------------------------------------------------------------------------------------------
-- links: one tagged link of one placement, or one store campaign token of one channel. 15 sections 3
-- and 9, 11 section 4.4. It is made when the task is queued, so the draft carries it before it goes out.
-- ---------------------------------------------------------------------------------------------------
create table links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- Empty only after the product was deleted.
  product_id uuid,
  campaign_id uuid,
  task_id uuid,
  placement_id uuid,
  -- tagged: the real address with the parameters. short: an address on a subdomain that the organization
  -- points at the platform, which redirects once. store_token: one for a channel of a store listing.
  form text not null constraint links_form_check check (form in ('tagged', 'short', 'store_token')),
  -- The product's short name and five characters, never used twice. For a store token: the token itself.
  tag text not null constraint links_tag_check check (tag <> '' and tag = lower(tag)),
  destination text not null constraint links_destination_check check (destination <> ''),
  -- What is added to the destination: utm_source, utm_medium, utm_campaign, utm_content, or the store's own.
  parameters jsonb not null default '{}'
    constraint links_parameters_check
    check (jsonb_typeof(parameters) = 'object' and (parameters ->> 'utm_medium' is null
      or parameters ->> 'utm_medium' in ('community', 'social', 'email', 'directory', 'creator', 'press',
        'listing', 'docs'))),
  -- The link as it is written in a text.
  url text not null constraint links_url_check check (url <> ''),
  short_host text,
  store text
    constraint links_store_check check (store <> ''),
  channel text constraint links_channel_check check (channel <> ''),
  -- Empty: a supervisor made it, in the run named here.
  minted_by uuid,
  minted_via_login_id uuid,
  minted_run_id uuid,
  -- A short link that is retired no longer redirects.
  retired_at timestamptz,
  retired_by uuid,
  retired_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint links_org_id_key unique (org_id, id),
  constraint links_placement_fkey foreign key (org_id, placement_id)
    references placements (org_id, id) on delete set null (placement_id),
  constraint links_minted_by_fkey foreign key (org_id, minted_by)
    references memberships (org_id, id) on delete set null (minted_by),
  constraint links_retired_by_fkey foreign key (org_id, retired_by)
    references memberships (org_id, id) on delete set null (retired_by),
  constraint links_short_host_check
    check ((form = 'short') = (short_host is not null) and short_host = lower(short_host)),
  constraint links_store_token_check
    check ((form = 'store_token') = (store is not null) and (form = 'store_token') = (channel is not null)
      and (form <> 'store_token' or (placement_id is null and length(tag) <= 30)))
);
create unique index links_tag_idx on links (org_id, tag) where form <> 'store_token';
create unique index links_short_idx on links (short_host, tag) where form = 'short';
create unique index links_store_token_idx on links (org_id, product_id, store, channel)
  where form = 'store_token' and retired_at is null;
create unique index links_placement_idx on links (org_id, placement_id) where placement_id is not null;
create index links_product_idx on links (org_id, product_id, created_at desc);
create index links_campaign_idx on links (org_id, campaign_id);
create index links_task_idx on links (org_id, task_id);
create index links_run_idx on links (org_id, minted_run_id);
select app.shape_org('links');
comment on table links is 'One tagged link of one placement, or one store campaign token of one channel';

alter table drafts
  add constraint drafts_link_fkey foreign key (org_id, link_id)
    references links (org_id, id) on delete set null (link_id);

-- The redirect of a short link, before there is a caller: a visitor holds only the address (15 section 9.2).
create function app.short_link(wanted_host text, wanted_tag text)
returns table (org_id uuid, link_id uuid, redirect_to text, retired_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select l.org_id, l.id, l.destination, l.retired_at
  from links l
  where l.form = 'short' and l.short_host = lower(wanted_host) and l.tag = lower(wanted_tag)
$$;
select app.expose('app.short_link(text, text)', 'superseo_api');
