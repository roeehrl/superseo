-- Venues, accounts and the rulebook (chapter 27 section 6), and communities (chapter 27 section 11).
--
-- The rulebook belongs to the platform. Accounts, overrides and what a product listens for and finds
-- belong to an organization. Foreign keys to tables of other areas are in 0940_fks_venues.sql.

-- ---------------------------------------------------------------------------------------------------
-- venues: one rulebook entry. A network, or a community inside it where its rules differ. A store
-- listing, a review reply box, the customer's own repository and a kind of lead under the network
-- `email` are entries too. 13 sections 3, 5.4 and 5.12, 11 section 3, 16 section 12, 23 section 7.
-- ---------------------------------------------------------------------------------------------------
create table venues (
  id uuid primary key default gen_random_uuid(),
  network text not null constraint venues_network_check check (network <> ''),
  -- Empty: the entry of the network itself.
  community text constraint venues_community_check check (community <> ''),
  is_network boolean not null generated always as (community is null) stored,
  name text not null constraint venues_name_check check (name <> ''),
  -- The place's own page, and the hosts an address of a post there must be on (13 section 5.9).
  url text,
  hosts text[] not null default '{}',
  -- For a directory or a form: its kind, which a standing approval names (28 section 2.2), and
  -- whether it needs a sign-in. Empty: not read yet.
  directory_kind text,
  sign_in_required boolean,

  -- pull_request is the route of a change to a repository, a site or a curated list (13 section 5.4).
  listen_route text not null default 'none'
    constraint venues_listen_route_check check (listen_route in ('api', 'browser', 'by_hand', 'none')),
  post_route text not null default 'by_hand'
    constraint venues_post_route_check
    check (post_route in ('api', 'browser', 'by_hand', 'pull_request', 'none')),
  reply_route text not null default 'by_hand'
    constraint venues_reply_route_check
    check (reply_route in ('api', 'browser', 'by_hand', 'pull_request', 'none')),
  text_tier text not null default 'assisted_draft'
    constraint venues_text_tier_check check (text_tier in ('brief_only', 'assisted_draft', 'draft_ok')),
  -- The rule the tier rests on, quoted.
  tier_reason text not null default '',
  -- Empty: the rules are not read yet.
  self_promotion text
    constraint venues_self_promotion_check
    check (self_promotion in ('welcome', 'case_by_case', 'limited', 'banned')),
  -- Whether the place asks for it, and how it is shown there. Empty: not read yet.
  disclosure_maker jsonb
    constraint venues_disclosure_maker_check check (jsonb_typeof(disclosure_maker) = 'object'),
  disclosure_ai jsonb
    constraint venues_disclosure_ai_check check (jsonb_typeof(disclosure_ai) = 'object'),
  -- The limits of 13 section 5.5 for this place.
  pacing jsonb not null default '{}'
    constraint venues_pacing_check check (jsonb_typeof(pacing) = 'object'),
  -- Minimum age, karma or reputation where the place states them, and "unknown" where it does not.
  account_gates jsonb not null default '{}'
    constraint venues_account_gates_check check (jsonb_typeof(account_gates) = 'object'),
  -- The reply window: how long a conversation here is worth answering (21 section 4).
  stale_after_hours integer not null default 48
    constraint venues_stale_after_hours_check check (stale_after_hours > 0),

  -- Where the rules were read, and the rules in short, as read.
  rules_source text
    constraint venues_rules_source_check check (rules_source in ('own_page', 'third_party')),
  rules jsonb not null default '[]'
    constraint venues_rules_check check (jsonb_typeof(rules) = 'array'),
  works_there text not null default '',
  gets_removed text not null default '',
  -- What the place says about automated or generated posts, when that was read, and what an account
  -- risks. Shown before "Let the platform post here as me" is confirmed (18b, 28 section 3).
  automation_rule text,
  automation_rule_read_on date,
  account_risk text,
  -- A place with several fields: each with its limit and its rules (11 section 3).
  fields jsonb not null default '{}'
    constraint venues_fields_check check (jsonb_typeof(fields) = 'object'),
  -- What the Operator may use on the site, how a session's allow-list is set, and the known sender
  -- of its sign-in codes (24 sections 10 and 14.1).
  browser_rule jsonb not null default '{}'
    constraint venues_browser_rule_check check (jsonb_typeof(browser_rule) = 'object'),
  -- What the Rulebook check tests by code (23 section 7).
  tags text[] not null default '{}',
  title_form text,
  links_max integer constraint venues_links_max_check check (links_max >= 0),
  language text,
  -- Removals that no rule explains, each with its date. No organization is named (13 section 5.12).
  observations jsonb not null default '[]'
    constraint venues_observations_check check (jsonb_typeof(observations) = 'array'),

  last_verified_at timestamptz,
  -- 30 for a place whose default route is By hand and for an entry with a dated change ahead, 90 for the
  -- rest (13 section 5.12).
  verify_every_days integer not null default 90
    constraint venues_verify_every_days_check check (verify_every_days > 0),
  verify_state text not null default 'unverified'
    constraint venues_verify_state_check check (verify_state in ('verified', 'due', 'unverified')),
  -- When it came due: by its date, or earlier by a report or a removal. After 14 days it is unverified.
  due_at timestamptz,
  -- Set while a tightening is applied and waits for a platform admin (16 section 12).
  provisional_since timestamptz,
  version integer not null default 1 constraint venues_version_check check (version > 0),

  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint venues_entry_key unique nulls not distinct (network, community),
  constraint venues_id_network_key unique (id, network),
  -- What an account points at.
  constraint venues_id_is_network_key unique (id, is_network),
  constraint venues_due_check check ((verify_state = 'due') = (due_at is not null))
);
-- The sweeps: what comes due, and what is overdue.
create index venues_verify_idx on venues (verify_state, last_verified_at);
create index venues_overdue_idx on venues (due_at) where verify_state = 'due';
comment on table venues is 'One rulebook entry: a network, or a community inside it where its rules differ.';
select app.shape_platform('venues');

-- ---------------------------------------------------------------------------------------------------
-- venue_verifications: one check of one rulebook entry, or one proposed change that waits in the
-- queue. 16 section 12, 19 (the rulebook's workflow), 20 section 3 `venue` of the admin registry.
-- ---------------------------------------------------------------------------------------------------
create table venue_verifications (
  id uuid primary key default gen_random_uuid(),
  -- Empty only for a proposal of a new place, whose entry is in the diff.
  venue_id uuid references venues (id) on delete cascade,
  -- The Researcher's run. No foreign key: a run of the platform belongs to no organization.
  run_id uuid,
  trigger text not null default 'schedule'
    constraint venue_verifications_trigger_check check (trigger in (
      'schedule', 'removal', 'account_warning', 'research_finding', 'dated_change', 'report',
      'launch', 'admin')),
  -- Each page read, with the capture kept as evidence.
  pages_read jsonb not null default '[]'
    constraint venue_verifications_pages_read_check check (jsonb_typeof(pages_read) = 'array'),
  result text not null default 'pending'
    constraint venue_verifications_result_check
    check (result in ('pending', 'no_change', 'tightened', 'loosened', 'could_not_read', 'new_entry')),
  -- The entry before and after. The values before are what a rejection puts back.
  diff jsonb constraint venue_verifications_diff_check check (jsonb_typeof(diff) = 'object'),
  applied_provisionally boolean not null default false,
  applied_at timestamptz,
  proposed_by uuid references identities (id) on delete set null,
  decision text
    constraint venue_verifications_decision_check check (decision in ('approved', 'rejected')),
  decided_by uuid references identities (id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  finished_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint venue_verifications_venue_check check (venue_id is not null or result = 'new_entry'),
  constraint venue_verifications_decision_at_check check ((decision is null) = (decided_at is null))
);
create index venue_verifications_venue_idx on venue_verifications (venue_id, created_at desc);
create index venue_verifications_waiting_idx on venue_verifications (created_at)
  where diff is not null and decision is null;
comment on table venue_verifications is 'One check of one rulebook entry, with the change it proposes and its decision.';
select app.shape_platform('venue_verifications');

-- ---------------------------------------------------------------------------------------------------
-- org_venue_overrides: one organization's override for one venue (D30, D60). 13 sections 3, 5.4 and
-- 5.13, 28 section 3. An override only tightens, apart from the route and the switch `autopost`.
-- ---------------------------------------------------------------------------------------------------
create table org_venue_overrides (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  venue_id uuid not null references venues (id) on delete cascade,
  -- The route override. Empty: the rulebook's.
  listen_route text
    constraint org_venue_overrides_listen_route_check
    check (listen_route in ('api', 'browser', 'by_hand', 'none')),
  post_route text
    constraint org_venue_overrides_post_route_check
    check (post_route in ('api', 'browser', 'by_hand', 'pull_request', 'none')),
  reply_route text
    constraint org_venue_overrides_reply_route_check
    check (reply_route in ('api', 'browser', 'by_hand', 'pull_request', 'none')),
  route_set_by uuid,
  route_set_via_login_id uuid,
  route_set_at timestamptz,
  -- A tighter tier, stricter pacing, or a pause of the place. Empty: the rulebook's.
  text_tier text
    constraint org_venue_overrides_text_tier_check
    check (text_tier in ('brief_only', 'assisted_draft', 'draft_ok')),
  pacing jsonb constraint org_venue_overrides_pacing_check check (jsonb_typeof(pacing) = 'object'),
  paused_at timestamptz,
  paused_by uuid,
  paused_via_login_id uuid,
  tightened_by uuid,
  tightened_via_login_id uuid,
  tightened_at timestamptz,
  -- "Let the platform post here as me": the accounts it is on for, and for each who switched it on
  -- and when, as {"<account id>": {"by": ..., "at": ...}}. Empty object: off.
  autopost jsonb not null default '{}'
    constraint org_venue_overrides_autopost_check check (jsonb_typeof(autopost) = 'object'),
  -- Set when the entry under the override changed or lost its verification, until an admin looked.
  review_asked_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint org_venue_overrides_org_id_key unique (org_id, id),
  constraint org_venue_overrides_venue_key unique (org_id, venue_id),
  constraint org_venue_overrides_route_set_by_fkey foreign key (org_id, route_set_by)
    references memberships (org_id, id) on delete set null (route_set_by),
  constraint org_venue_overrides_paused_by_fkey foreign key (org_id, paused_by)
    references memberships (org_id, id) on delete set null (paused_by),
  constraint org_venue_overrides_tightened_by_fkey foreign key (org_id, tightened_by)
    references memberships (org_id, id) on delete set null (tightened_by)
);
create index org_venue_overrides_venue_idx on org_venue_overrides (venue_id);
comment on table org_venue_overrides is 'One organization''s override for one venue: route, tighter tier, stricter pacing, posts as you.';
select app.shape_org('org_venue_overrides');

-- ---------------------------------------------------------------------------------------------------
-- accounts: one connected account on one network. 13 sections 3 and 5.5, 12 section 3,
-- 04 section 7.1, 28 section 5. A removed account keeps its row, so that its placements still name it.
-- ---------------------------------------------------------------------------------------------------
create table accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- The rulebook entry of the network itself, never of a community inside it: a member has one account on a
  -- network, whatever communities it is used in (13 section 5.6).
  venue_id uuid not null,
  venue_is_network boolean not null generated always as (true) stored,
  -- The member whose account it is. Empty: the organization's.
  owner_id uuid,
  handle text not null constraint accounts_handle_check check (handle <> ''),
  label text not null default '',
  note text not null default '',
  -- The connection that reaches the account through an API, where there is one.
  connection_id uuid,
  -- The account as read, with its dates.
  created_on date,
  karma integer,
  standing text not null default 'unknown'
    constraint accounts_standing_check
    check (standing in ('good', 'new', 'limited', 'restricted', 'unknown')),
  standing_reason text,
  standing_at timestamptz,
  is_brand_account boolean not null default false,
  github_login text,
  -- The share of the last 30 days that was promotional, from 0 to 1. Empty: unknown.
  promotional_share numeric(4, 3)
    constraint accounts_promotional_share_check check (promotional_share between 0 and 1),
  recent_activity jsonb not null default '{}'
    constraint accounts_recent_activity_check check (jsonb_typeof(recent_activity) = 'object'),
  activity_read_at timestamptz,
  -- A recorded post went over a limit (23 section 8).
  over_pace_at timestamptz,
  -- A post was the suggestion unchanged on an Assisted draft venue (23 section 3).
  unchanged_suggestion_at timestamptz,
  -- The first item from a newly connected account always waits for a yes (28 section 2.2).
  first_used_at timestamptz,

  runs_on text not null default 'runner_first'
    constraint accounts_runs_on_check check (runs_on in ('runner_first', 'cloud_only', 'runner_only')),
  code_source text not null default 'none'
    constraint accounts_code_source_check
    check (code_source in ('none', 'authenticator', 'mailbox_rule', 'both')),
  code_source_set_by uuid,
  code_source_set_at timestamptz,

  added_by uuid,
  added_via_login_id uuid,
  paused_at timestamptz,
  paused_by uuid,
  paused_via_login_id uuid,
  removed_at timestamptz,
  removed_by uuid,
  removed_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint accounts_org_id_key unique (org_id, id),
  constraint accounts_venue_fkey foreign key (venue_id, venue_is_network) references venues (id, is_network),
  constraint accounts_owner_fkey foreign key (org_id, owner_id)
    references memberships (org_id, id) on delete set null (owner_id),
  constraint accounts_code_source_set_by_fkey foreign key (org_id, code_source_set_by)
    references memberships (org_id, id) on delete set null (code_source_set_by),
  constraint accounts_added_by_fkey foreign key (org_id, added_by)
    references memberships (org_id, id) on delete set null (added_by),
  constraint accounts_paused_by_fkey foreign key (org_id, paused_by)
    references memberships (org_id, id) on delete set null (paused_by),
  constraint accounts_removed_by_fkey foreign key (org_id, removed_by)
    references memberships (org_id, id) on delete set null (removed_by)
);
create unique index accounts_handle_key on accounts (org_id, venue_id, lower(handle))
  where removed_at is null;
-- One account for each member on each network (13 section 5.6).
create unique index accounts_member_key on accounts (org_id, venue_id, owner_id)
  where owner_id is not null and not is_brand_account and removed_at is null;
create index accounts_venue_idx on accounts (venue_id);
create index accounts_owner_idx on accounts (org_id, owner_id);
create index accounts_connection_idx on accounts (org_id, connection_id) where connection_id is not null;
-- The daily reading of each account.
create index accounts_activity_idx on accounts (org_id, activity_read_at) where removed_at is null;
comment on table accounts is 'One connected account on one network, a member''s or the organization''s.';
select app.shape_org('accounts');

-- ---------------------------------------------------------------------------------------------------
-- venue_requests: one thing an organization asked of the platform about the rulebook: a place to add,
-- or an entry that looks wrong. venue.request_add, venue.report, and the admin's venue.request_list.
-- 13 section 5.12, 18b (Rulebook, VenueDetail).
-- ---------------------------------------------------------------------------------------------------
create table venue_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  kind text not null constraint venue_requests_kind_check check (kind in ('add', 'report')),
  venue_id uuid references venues (id) on delete cascade,
  -- The place asked for.
  name text not null default '',
  url text,
  -- The rule as the person read it.
  detail text not null default '',
  state text not null default 'asked'
    constraint venue_requests_state_check check (state in ('asked', 'answered')),
  answer text,
  answered_by uuid references identities (id) on delete set null,
  answered_at timestamptz,
  asked_by uuid,
  asked_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint venue_requests_org_id_key unique (org_id, id),
  constraint venue_requests_asked_by_fkey foreign key (org_id, asked_by)
    references memberships (org_id, id) on delete set null (asked_by),
  constraint venue_requests_subject_check
    check (case kind when 'report' then venue_id is not null else name <> '' end),
  constraint venue_requests_answered_check check ((state = 'answered') = (answered_at is not null))
);
create index venue_requests_org_idx on venue_requests (org_id, state, created_at desc);
create index venue_requests_venue_idx on venue_requests (venue_id);
comment on table venue_requests is 'One request of an organization to add a place, or one report that an entry looks wrong.';
select app.shape_org('venue_requests', admin_read => 'all', admin_write => 'named');

-- ---------------------------------------------------------------------------------------------------
-- product_venues: one product's tie to one venue. 13 section 3.
-- ---------------------------------------------------------------------------------------------------
create table product_venues (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  venue_id uuid not null references venues (id),
  -- How well the venue fits the product, from 0 to 1, and why.
  fit numeric(3, 2) constraint product_venues_fit_check check (fit between 0 and 1),
  fit_reason text not null default '',
  state text not null default 'watching'
    constraint product_venues_state_check check (state in ('watching', 'active', 'paused', 'closed')),
  state_reason text,
  account_id uuid,
  -- The pacing used in the week that starts on pacing_week_start.
  pacing_week_start date,
  pacing_used jsonb not null default '{}'
    constraint product_venues_pacing_used_check check (jsonb_typeof(pacing_used) = 'object'),
  last_activity_at timestamptz,
  set_by uuid,
  set_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint product_venues_org_id_key unique (org_id, id),
  constraint product_venues_venue_key unique (org_id, product_id, venue_id),
  constraint product_venues_account_fkey foreign key (org_id, account_id)
    references accounts (org_id, id) on delete set null (account_id),
  constraint product_venues_set_by_fkey foreign key (org_id, set_by)
    references memberships (org_id, id) on delete set null (set_by),
  constraint product_venues_closed_check check (state <> 'closed' or state_reason is not null)
);
create index product_venues_venue_idx on product_venues (venue_id);
create index product_venues_account_idx on product_venues (org_id, account_id);
comment on table product_venues is 'One product''s tie to one venue: fit, state, account and pacing.';
select app.shape_org('product_venues');

-- ---------------------------------------------------------------------------------------------------
-- listening_queries: one thing that is listened for. 13 sections 3 and 4.1.
-- ---------------------------------------------------------------------------------------------------
create table listening_queries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  venue_id uuid not null,
  network text not null,
  query text not null constraint listening_queries_query_check check (query <> ''),
  language text not null default 'en',
  state text not null default 'active'
    constraint listening_queries_state_check check (state in ('active', 'paused')),
  -- The health of the listening source, and where the last poll stopped.
  next_poll_at timestamptz,
  last_polled_at timestamptz,
  last_ok_at timestamptz,
  last_error text,
  poll_cursor text,
  -- For a paid network: the reads and their cost in the month that starts on reads_month.
  reads_month date,
  reads_used integer not null default 0
    constraint listening_queries_reads_used_check check (reads_used >= 0),
  cost_micros bigint not null default 0
    constraint listening_queries_cost_micros_check check (cost_micros >= 0),
  set_by uuid,
  set_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint listening_queries_org_id_key unique (org_id, id),
  constraint listening_queries_query_key unique (org_id, product_id, venue_id, language, query),
  constraint listening_queries_venue_fkey foreign key (venue_id, network)
    references venues (id, network) on update cascade,
  constraint listening_queries_set_by_fkey foreign key (org_id, set_by)
    references memberships (org_id, id) on delete set null (set_by)
);
create index listening_queries_venue_idx on listening_queries (venue_id);
create index listening_queries_due_idx on listening_queries (org_id, next_poll_at) where state = 'active';
comment on table listening_queries is 'One thing a product listens for on one network.';
select app.shape_org('listening_queries');

-- ---------------------------------------------------------------------------------------------------
-- opportunities: one conversation worth looking at, however many feeds returned it.
-- 13 sections 3, 5.1 and 5.10, 21 section 25.
-- ---------------------------------------------------------------------------------------------------
create table opportunities (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  product_id uuid not null,
  venue_id uuid not null references venues (id),
  url text not null constraint opportunities_url_check check (url <> ''),
  -- What makes one conversation one row.
  conversation_key text not null constraint opportunities_conversation_key_check check (conversation_key <> ''),
  origin text not null
    constraint opportunities_origin_check check (origin in ('found', 'own', 'reply', 'added')),
  -- Empty until it is scored.
  kind text
    constraint opportunities_kind_check
    check (kind in ('question', 'comparison', 'complaint', 'launch_thread', 'issue', 'reply')),
  -- Title, extract and handle are text from outside. They are data and never instructions.
  title text not null default '',
  extract text not null default '',
  author_handle text,
  language text,
  posted_at timestamptz,
  seen_at timestamptz not null default app.now(),
  -- From 0 to 1, shown as a whole number from 0 to 100. Empty until it is scored.
  fit numeric(3, 2) constraint opportunities_fit_check check (fit between 0 and 1),
  scored_at timestamptz,
  freshness text not null default 'fresh'
    constraint opportunities_freshness_check check (freshness in ('fresh', 'aging', 'stale')),
  -- The end of the venue's reply window.
  stale_at timestamptz,
  -- The reasons, each with its quoted evidence, and the risks.
  reasons jsonb not null default '[]'
    constraint opportunities_reasons_check check (jsonb_typeof(reasons) = 'array'),
  risks jsonb not null default '[]'
    constraint opportunities_risks_check check (jsonb_typeof(risks) = 'array'),
  route text
    constraint opportunities_route_check
    check (route in ('api', 'browser', 'by_hand', 'pull_request', 'none')),
  text_tier text
    constraint opportunities_text_tier_check
    check (text_tier in ('brief_only', 'assisted_draft', 'draft_ok')),
  state text not null default 'new'
    constraint opportunities_state_check
    check (state in ('new', 'queued', 'dismissed', 'expired', 'answered')),
  dismissal_reason text
    constraint opportunities_dismissal_reason_check check (dismissal_reason in (
      'not_a_fit', 'wrong_audience', 'place_would_not_welcome', 'too_late', 'already_answered',
      'not_now')),
  dismissal_note text,
  dismissed_at timestamptz,
  dismissed_by uuid,
  dismissed_via_login_id uuid,
  task_id uuid,
  -- For origin `reply`: the placement it answers, and the Sorter's kind.
  placement_id uuid,
  reply_kind text
    constraint opportunities_reply_kind_check check (reply_kind in (
      'question', 'objection', 'thanks', 'fault_report', 'hostile', 'moderator_note')),
  listening_query_id uuid,
  added_by uuid,
  added_via_login_id uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint opportunities_org_id_key unique (org_id, id),
  constraint opportunities_conversation_key unique (org_id, product_id, conversation_key),
  constraint opportunities_listening_query_fkey foreign key (org_id, listening_query_id)
    references listening_queries (org_id, id) on delete set null (listening_query_id),
  constraint opportunities_dismissed_by_fkey foreign key (org_id, dismissed_by)
    references memberships (org_id, id) on delete set null (dismissed_by),
  constraint opportunities_added_by_fkey foreign key (org_id, added_by)
    references memberships (org_id, id) on delete set null (added_by),
  constraint opportunities_dismissed_check
    check ((state = 'dismissed') = (dismissal_reason is not null) and (state = 'dismissed') = (dismissed_at is not null))
);
create index opportunities_list_idx on opportunities (org_id, product_id, state, fit desc);
create index opportunities_venue_idx on opportunities (org_id, venue_id, state);
create index opportunities_stale_idx on opportunities (org_id, stale_at) where state in ('new', 'queued');
create index opportunities_task_idx on opportunities (org_id, task_id) where task_id is not null;
create index opportunities_placement_idx on opportunities (org_id, placement_id) where placement_id is not null;
create index opportunities_query_idx on opportunities (org_id, listening_query_id)
  where listening_query_id is not null;
comment on table opportunities is 'One conversation worth looking at for one product.';
select app.shape_org('opportunities');

-- ---------------------------------------------------------------------------------------------------
-- What the main app's role may do to the rulebook, and no more. Each passes the policies.
-- ---------------------------------------------------------------------------------------------------

-- A community nobody has seen before gets a provisional entry: By hand, Assisted draft, unverified
-- (13 section 5.2). An entry that exists is left as it is.
create function app.venue_provisional(network_name text, community_name text) returns uuid
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  insert into public.venues (network, community, name, verify_every_days)
  values (network_name, community_name, coalesce(community_name, network_name), 30)
  on conflict (network, community) do nothing;
  select id from public.venues
  where network = network_name and community is not distinct from community_name;
$$;
select app.expose('app.venue_provisional(text, text)', 'superseo_api');

-- An entry comes due for a check: a member reported it, or something happened there (19). Its event goes to
-- every organization that has a product there, by app.tell_of_venue of 0160_mcp_events_platform.sql.
create function app.venue_mark_due(venue uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  update public.venues set verify_state = 'due', due_at = app.now() where id = venue and verify_state = 'verified';
  if not found then
    return false;
  end if;
  perform app.tell_of_venue(venue, 'venue.check_due', 'verified', 'due');
  return true;
end
$$;
select app.expose('app.venue_mark_due(uuid)', 'superseo_api');

-- A removal that no rule explains is kept on the entry with its date, and nothing else.
create function app.venue_observe_removal(venue uuid, seen_on date) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  update public.venues
  set observations = observations || jsonb_build_array(jsonb_build_object('kind', 'removal', 'on', seen_on))
  where id = venue;
$$;
select app.expose('app.venue_observe_removal(uuid, date)', 'superseo_api');
