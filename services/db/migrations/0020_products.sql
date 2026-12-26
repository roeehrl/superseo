-- Products, and what the platform knows of a product: chapter 27 section 3, with the fields of chapter 27
-- section 19. The columns follow the model of 0010_tenancy.sql.
--
-- All seven tables have the shape org. A table of shape Product names its product in product_id. facts,
-- never_say and name_rules are the organization's, or one product's where product_id is set.
-- References to tables of other areas are in 0920_fks_products.sql.

-- ---------------------------------------------------------------------------------------------------
-- products: one thing to be discovered. 02 section 4, 18a section 4, 21 section 2, 08 sections 1 and 2,
-- 25 section 12, 28 section 6.
-- ---------------------------------------------------------------------------------------------------
create table products (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- Used in addresses as /p/:product. Set at registration and never changed.
  key text not null constraint products_key_check check (key ~ '^[a-z0-9]+([_-][a-z0-9]+)*$'),
  name text not null constraint products_name_check check (name <> ''),
  -- Empty until the person picks it or the Learner proposes it (18a section 7.2).
  type text constraint products_type_check check (type in
    ('store_app', 'browser_extension', 'desktop_plugin', 'open_source', 'appliance', 'business_platform')),
  -- Empty: the organization's languages.
  languages text[] not null default '{}',
  state text not null default 'registered' constraint products_state_check check (state in
    ('registered', 'learning', 'profile_proposed', 'planning', 'plan_proposed', 'planned', 'archived')),
  -- Why the product is where it is: the agents are paused, or no source could be read (21 section 2).
  state_reason text,
  -- The minutes a week the person can give this product (08 section 2).
  weekly_minutes integer not null default 40
    constraint products_weekly_minutes_check check (weekly_minutes >= 0),

  -- The day of the week on which its sample rounds open, at 00:00 UTC (10 section 4.2, sample.schedule_set).
  sample_day text not null default 'monday'
    constraint products_sample_day_check
    check (sample_day in ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')),

  -- The two timers of a proposed profile: the reminder after 2 days while questions are open, and after 5
  -- days audits and a plan go on without a confirmation. Emptied when done or no longer due.
  profile_reminder_at timestamptz,
  profile_go_on_at timestamptz,

  -- The product's own pause (product.pause). A pause is not a state (21 section 1).
  paused boolean not null default false,
  paused_at timestamptz,
  paused_by uuid,
  paused_via_login_id uuid,

  -- Written by the job runway.compute, read with queue.runway_get (28 section 6, 21 section 28).
  runs_alone_until timestamptz,
  first_stop_at timestamptz,
  first_stop jsonb,
  -- One entry for each stream: its kind of work and place, its date or that it stopped, why, and who it
  -- waits for.
  streams jsonb not null default '[]' constraint products_streams_check check (jsonb_typeof(streams) = 'array'),

  created_by uuid,
  created_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint products_org_id_key unique (org_id, id),
  constraint products_key_key unique (org_id, key),
  constraint products_paused_by_fkey foreign key (org_id, paused_by)
    references memberships (org_id, id) on delete set null (paused_by),
  constraint products_created_by_fkey foreign key (org_id, created_by)
    references memberships (org_id, id) on delete set null (created_by),
  constraint products_paused_check check (not paused or paused_at is not null)
);
create index products_state_idx on products (org_id, state);
create index products_profile_reminder_idx on products (profile_reminder_at) where profile_reminder_at is not null;
create index products_profile_go_on_idx on products (profile_go_on_at) where profile_go_on_at is not null;
comment on table products is 'One thing to be discovered';

create function app.keep_product_key() returns trigger
language plpgsql as $$
begin
  raise exception 'The key of a product is set at registration and never changed' using errcode = 'check_violation';
end
$$;
create trigger keep_product_key before update on products for each row
  when (old.key is distinct from new.key) execute function app.keep_product_key();

select app.shape_org('products');

-- ---------------------------------------------------------------------------------------------------
-- product_sources: one link, repository or store page of a product. 02 section 4, 04 section 2,
-- 09 section 3, 11 section 3, 12 section 4, 18a sections 7.2 and 7.3.
-- A removed source keeps its row, so that what was learned from it can be marked (source.remove).
-- ---------------------------------------------------------------------------------------------------
create table product_sources (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  kind text not null constraint product_sources_kind_check
    check (kind in ('site', 'store_listing', 'repository', 'documents')),
  url text,
  -- Uploaded documents are a row of files.
  file_id uuid,

  -- How it is read, and how the last reading went.
  read_route text constraint product_sources_read_route_check
    check (read_route in ('api', 'fetch', 'github_app', 'browser')),
  read_state text not null default 'pending' constraint product_sources_read_state_check
    check (read_state in ('pending', 'reading', 'read', 'failed', 'needs_sign_in')),
  -- Why it could not be reached or read.
  read_error text,
  last_read_at timestamptz,
  -- How much was read, in pages or files.
  read_count integer not null default 0 constraint product_sources_read_count_check check (read_count >= 0),
  -- What was learned from it.
  learned jsonb not null default '{}'
    constraint product_sources_learned_check check (jsonb_typeof(learned) = 'object'),

  -- A repository: the connection of the GitHub App installation that reaches it, GitHub's number of that
  -- installation, the repository as owner/name, the folders a pull request may touch and the branch it
  -- targets (09 section 3).
  connection_id uuid,
  github_installation_id text,
  repository text,
  pr_paths text[] not null default '{}',
  pr_base_branch text,

  -- A store listing: the store, the item's id in it, the storefront (11 section 3).
  store text,
  store_item_id text,
  storefront text,

  -- A workspace, account or data set that holds demo data, for the asset rule (11 section 3).
  is_demo boolean not null default false,

  added_by uuid,
  added_via_login_id uuid,
  removed_at timestamptz,
  removed_by uuid,
  removed_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint product_sources_org_id_key unique (org_id, id),
  constraint product_sources_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  constraint product_sources_added_by_fkey foreign key (org_id, added_by)
    references memberships (org_id, id) on delete set null (added_by),
  constraint product_sources_removed_by_fkey foreign key (org_id, removed_by)
    references memberships (org_id, id) on delete set null (removed_by),
  constraint product_sources_link_check check (kind = 'documents' or url is not null or repository is not null or store_item_id is not null)
);
create index product_sources_product_idx on product_sources (org_id, product_id);
create index product_sources_connection_idx on product_sources (org_id, connection_id) where connection_id is not null;
create index product_sources_file_idx on product_sources (org_id, file_id) where file_id is not null;
create unique index product_sources_url_idx on product_sources (org_id, product_id, url)
  where removed_at is null and url is not null;
-- One row for each listing.
create unique index product_sources_listing_idx on product_sources (org_id, product_id, store, store_item_id, storefront)
  nulls not distinct where removed_at is null and store_item_id is not null;
comment on table product_sources is 'One link, repository or store page of a product';
select app.shape_org('product_sources');

-- ---------------------------------------------------------------------------------------------------
-- product_profile: one version of what the platform understands about a product. 02 section 4,
-- 21 sections 2 and 26, 22 section 4, 08 section 1, 18a section 7.4, 28 section 4.
-- The newest version is the one with the highest number. A save makes a new one, as proposed.
-- ---------------------------------------------------------------------------------------------------
create table product_profile (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  version integer not null constraint product_profile_version_check check (version > 0),
  state text not null default 'proposed'
    constraint product_profile_state_check check (state in ('proposed', 'confirmed')),

  one_line text not null default '',
  description text not null default '',
  proposed_type text constraint product_profile_proposed_type_check check (proposed_type in
    ('store_app', 'browser_extension', 'desktop_plugin', 'open_source', 'appliance', 'business_platform')),
  type_reasons text not null default '',
  -- The product's name is also an ordinary word, or sits inside another name. A match in an answer is then
  -- unclear, and the reader decides whether the product is named (10 section 5.2).
  name_is_ambiguous boolean not null default false,
  pricing text not null default '',
  surfaces text[] not null default '{}',
  -- Pricing, where it runs, how it is distributed, its licence, and what playbook rows name in needs.
  traits text[] not null default '{}',
  -- Each claim with its source and place.
  claims jsonb not null default '[]'
    constraint product_profile_claims_check check (jsonb_typeof(claims) = 'array'),
  gaps jsonb not null default '[]'
    constraint product_profile_gaps_check check (jsonb_typeof(gaps) = 'array'),
  -- Others in the same space: how each differs and how often public threads name it.
  alternatives jsonb not null default '[]'
    constraint product_profile_alternatives_check check (jsonb_typeof(alternatives) = 'array'),
  confidence numeric(4, 3)
    constraint product_profile_confidence_check check (confidence between 0 and 1),
  -- The open questions. Each: id, question, claim (the claim it would settle), evidence, place, choices,
  -- asked_at, answer_by, default_action (write_without), defaulted_at, answer, answered_at, answered_by.
  questions jsonb not null default '[]'
    constraint product_profile_questions_check check (jsonb_typeof(questions) = 'array'),
  -- The earliest answer_by of a question that is still to be taken by default. Kept by a trigger, so
  -- that the sweep does not read every question.
  next_answer_by timestamptz,

  -- The run that proposed it, or the person who saved it.
  run_id uuid,
  saved_by uuid,
  saved_via_login_id uuid,
  confirmed_at timestamptz,
  confirmed_by uuid,
  confirmed_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint product_profile_org_id_key unique (org_id, id),
  constraint product_profile_version_key unique (org_id, product_id, version),
  constraint product_profile_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  constraint product_profile_saved_by_fkey foreign key (org_id, saved_by)
    references memberships (org_id, id) on delete set null (saved_by),
  constraint product_profile_confirmed_by_fkey foreign key (org_id, confirmed_by)
    references memberships (org_id, id) on delete set null (confirmed_by),
  constraint product_profile_confirmed_check check ((state = 'confirmed') = (confirmed_at is not null))
);
create index product_profile_answer_idx on product_profile (next_answer_by) where next_answer_by is not null;
create index product_profile_run_idx on product_profile (org_id, run_id) where run_id is not null;
comment on table product_profile is 'One version of what the platform understands about a product';

create function app.set_next_answer_by() returns trigger
language plpgsql as $$
begin
  select min((q ->> 'answer_by')::timestamptz) into new.next_answer_by
  from jsonb_array_elements(new.questions) q
  where q ->> 'default_action' = 'write_without'
    and q ->> 'defaulted_at' is null
    and q ->> 'answered_at' is null;
  return new;
end
$$;
create trigger set_next_answer_by before insert or update on product_profile for each row
  execute function app.set_next_answer_by();

select app.shape_org('product_profile');

-- ---------------------------------------------------------------------------------------------------
-- facts: one true statement a draft may make. 02 section 4, 23 sections 4 and 13, 21 sections 2 and 25.
-- ---------------------------------------------------------------------------------------------------
create table facts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- Empty: a fact of the organization.
  product_id uuid,
  statement text not null constraint facts_statement_check check (statement <> ''),
  -- The source: one of the product's sources, or an address, and the place in it, such as a file and line.
  source_id uuid,
  source_url text,
  source_place text,
  -- The proposal rests on text from outside (23 section 13).
  from_outside boolean not null default false,
  -- When the source changed after the fact was read from it, or was removed.
  source_changed_at timestamptz,
  state text not null default 'proposed'
    constraint facts_state_check check (state in ('proposed', 'confirmed', 'rejected', 'retired')),
  -- False: a true statement that is not to be said. The never-say check stops it.
  is_public boolean not null default true,
  -- The fact's own end date. Past it, no draft may rest on it.
  valid_until date,
  -- A proposed change to a fact names the fact it would replace.
  replaces_fact_id uuid,

  proposed_by uuid,
  proposed_via_login_id uuid,
  -- The run of the platform agent that proposed it.
  proposed_run_id uuid,
  confirmed_at timestamptz,
  confirmed_by uuid,
  confirmed_via_login_id uuid,
  rejected_at timestamptz,
  rejected_by uuid,
  rejected_via_login_id uuid,
  reject_reason text,
  retired_at timestamptz,
  retired_by uuid,
  retired_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint facts_org_id_key unique (org_id, id),
  constraint facts_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  constraint facts_source_fkey foreign key (org_id, source_id)
    references product_sources (org_id, id) on delete set null (source_id),
  constraint facts_replaces_fkey foreign key (org_id, replaces_fact_id)
    references facts (org_id, id) on delete set null (replaces_fact_id),
  constraint facts_proposed_by_fkey foreign key (org_id, proposed_by)
    references memberships (org_id, id) on delete set null (proposed_by),
  constraint facts_confirmed_by_fkey foreign key (org_id, confirmed_by)
    references memberships (org_id, id) on delete set null (confirmed_by),
  constraint facts_rejected_by_fkey foreign key (org_id, rejected_by)
    references memberships (org_id, id) on delete set null (rejected_by),
  constraint facts_retired_by_fkey foreign key (org_id, retired_by)
    references memberships (org_id, id) on delete set null (retired_by),
  constraint facts_confirmed_check check (state <> 'confirmed' or confirmed_at is not null),
  constraint facts_proposed_check check (state <> 'proposed' or confirmed_at is null),
  constraint facts_rejected_check check ((state = 'rejected') = (rejected_at is not null)),
  constraint facts_retired_check check ((state = 'retired') = (retired_at is not null))
);
create index facts_product_idx on facts (org_id, product_id, state);
create index facts_source_idx on facts (org_id, source_id) where source_id is not null;
create index facts_replaces_idx on facts (org_id, replaces_fact_id) where replaces_fact_id is not null;
create index facts_run_idx on facts (org_id, proposed_run_id) where proposed_run_id is not null;
comment on table facts is 'One true statement a draft may make';
select app.shape_org('facts');

-- ---------------------------------------------------------------------------------------------------
-- never_say: one thing that is never said. 02 section 4, 23 section 5, 21 section 2.
-- fact.never_say_remove deletes the row, and the audit log keeps the reason.
-- ---------------------------------------------------------------------------------------------------
create table never_say (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- Empty: an entry of the organization.
  product_id uuid,
  kind text not null default 'phrase'
    constraint never_say_kind_check check (kind in ('phrase', 'pattern', 'topic', 'name', 'claim')),
  -- The words, the form, the subject, the name or the statement.
  value text not null constraint never_say_value_check check (value <> ''),
  reason text not null default '',
  state text not null default 'proposed'
    constraint never_say_state_check check (state in ('proposed', 'confirmed', 'rejected')),
  from_outside boolean not null default false,
  proposed_by uuid,
  proposed_via_login_id uuid,
  proposed_run_id uuid,
  -- Who added it, or confirmed the proposal, and when. A flagged draft names them.
  confirmed_at timestamptz,
  confirmed_by uuid,
  confirmed_via_login_id uuid,
  rejected_at timestamptz,
  rejected_by uuid,
  rejected_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint never_say_org_id_key unique (org_id, id),
  constraint never_say_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  constraint never_say_proposed_by_fkey foreign key (org_id, proposed_by)
    references memberships (org_id, id) on delete set null (proposed_by),
  constraint never_say_confirmed_by_fkey foreign key (org_id, confirmed_by)
    references memberships (org_id, id) on delete set null (confirmed_by),
  constraint never_say_rejected_by_fkey foreign key (org_id, rejected_by)
    references memberships (org_id, id) on delete set null (rejected_by),
  constraint never_say_confirmed_check check ((state = 'confirmed') = (confirmed_at is not null)),
  constraint never_say_rejected_check check ((state = 'rejected') = (rejected_at is not null))
);
create unique index never_say_entry_idx on never_say (org_id, product_id, kind, lower(value))
  nulls not distinct where state <> 'rejected';
create index never_say_product_idx on never_say (org_id, product_id, state);
create index never_say_run_idx on never_say (org_id, proposed_run_id) where proposed_run_id is not null;
comment on table never_say is 'One thing that is never said';
select app.shape_org('never_say');

-- ---------------------------------------------------------------------------------------------------
-- name_rules: one name and how a draft may use it. 23 section 5, 27 section 3.
-- ---------------------------------------------------------------------------------------------------
create table name_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- Empty: a rule of the organization.
  product_id uuid,
  kind text not null constraint name_rules_kind_check check (kind in ('own_name', 'other_product')),
  -- How the name is to be written.
  spelling text not null constraint name_rules_spelling_check check (spelling <> ''),
  set_by uuid,
  set_via_login_id uuid,
  set_at timestamptz not null default app.now(),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint name_rules_org_id_key unique (org_id, id),
  constraint name_rules_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  constraint name_rules_set_by_fkey foreign key (org_id, set_by)
    references memberships (org_id, id) on delete set null (set_by)
);
create unique index name_rules_name_idx on name_rules (org_id, product_id, kind, lower(spelling))
  nulls not distinct;
comment on table name_rules is 'One name and how a draft may use it';
select app.shape_org('name_rules');

-- ---------------------------------------------------------------------------------------------------
-- audiences: one defined group of people. 02 section 4, 14 sections 3.1 and 5, 21 sections 5 and 26,
-- 28 section 4.
-- ---------------------------------------------------------------------------------------------------
create table audiences (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  name text not null constraint audiences_name_check check (name <> ''),
  description text not null default '',
  -- Each entry is written so that a public fact can check it. The first three are the audience rule of
  -- an email_first standing approval.
  traits text[] not null default '{}',
  roles text[] not null default '{}',
  disqualifiers text[] not null default '{}',
  signals text[] not null default '{}',
  state text not null default 'proposed'
    constraint audiences_state_check check (state in ('proposed', 'confirmed')),
  -- A proposed audience does not wait for ever (21 section 26).
  answer_by timestamptz,
  default_action text
    constraint audiences_default_action_check check (default_action in ('accept', 'wait')),
  defaulted_at timestamptz,
  proposed_by uuid,
  proposed_via_login_id uuid,
  proposed_run_id uuid,
  confirmed_at timestamptz,
  confirmed_by uuid,
  confirmed_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint audiences_org_id_key unique (org_id, id),
  constraint audiences_product_fkey foreign key (org_id, product_id)
    references products (org_id, id) on delete cascade,
  constraint audiences_proposed_by_fkey foreign key (org_id, proposed_by)
    references memberships (org_id, id) on delete set null (proposed_by),
  constraint audiences_confirmed_by_fkey foreign key (org_id, confirmed_by)
    references memberships (org_id, id) on delete set null (confirmed_by),
  constraint audiences_confirmed_check check ((state = 'confirmed') = (confirmed_at is not null))
);
create index audiences_product_idx on audiences (org_id, product_id, state);
create index audiences_due_idx on audiences (answer_by) where state = 'proposed' and default_action = 'accept';
create index audiences_run_idx on audiences (org_id, proposed_run_id) where proposed_run_id is not null;
comment on table audiences is 'One defined group of people';
select app.shape_org('audiences');
