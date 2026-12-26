-- Tenancy and people: chapter 27 section 2, with the fields of chapter 27 section 19.
--
-- This file is the model for the other migrations. For each table: what one row is and where it is
-- specified, the columns, the constraints, the indexes, and last the line that gives it its shape.
-- The column conventions are in CLAUDE.md at the root of the repository.

-- ---------------------------------------------------------------------------------------------------
-- identities: one person who can sign in, to either app. 02 section 4, 24 section 4.
-- The person's own name, language and time zone are set with member.profile_update.
-- ---------------------------------------------------------------------------------------------------
create table identities (
  id uuid primary key default gen_random_uuid(),
  identity_id uuid not null generated always as (id) stored,
  email citext not null unique,
  email_verified_at timestamptz,
  -- The subject of the person's Google account. Empty for a person who only uses the emailed link.
  google_sub text unique,
  name text not null default '',
  -- Empty: the language of the device (05 section 7).
  locale text,
  -- Empty: not known, and the organization's is used (05 section 6.8).
  time_zone text,
  -- A disabled account has no session and no agent login (24 section 4).
  state text not null default 'active' constraint identities_state_check check (state in ('active', 'disabled')),
  disabled_at timestamptz,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint identities_disabled_check check ((state = 'disabled') = (disabled_at is not null))
);
select app.shape_person('identities');

-- ---------------------------------------------------------------------------------------------------
-- organizations: one customer. 02 section 4, 28 section 6.
-- A new one is made by choosing its id first and naming it as the caller's organization.
-- ---------------------------------------------------------------------------------------------------
create table organizations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null unique generated always as (id) stored,
  name text not null constraint organizations_name_check check (name <> ''),
  -- The key of a plan. Its limits are rows of plan_limits.
  plan text not null default 'internal',
  time_zone text not null default 'UTC',
  default_language text not null default 'en',
  other_languages text[] not null default '{}',
  -- The organization's customer id at the payment provider. Invoices are read from there.
  billing_ref text,
  -- Written by the job runway.compute. The latest of its products' dates, the earliest of them, and what
  -- stops first and why.
  runs_alone_until timestamptz,
  first_stop_at timestamptz,
  first_stop jsonb,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
);
select app.shape_org('organizations', admin_read => 'all', admin_write => 'named');

-- ---------------------------------------------------------------------------------------------------
-- memberships: one person in one organization. 02 section 2, 24 sections 3 and 4.
-- A removed member keeps the row, so that what they decided still has a name. Inviting the same person
-- again makes the same row active.
-- ---------------------------------------------------------------------------------------------------
create table memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  identity_id uuid not null references identities (id),
  role text not null constraint memberships_role_check check (role in ('owner', 'admin', 'member', 'viewer')),
  state text not null default 'active' constraint memberships_state_check check (state in ('active', 'removed')),
  joined_at timestamptz not null default app.now(),
  removed_at timestamptz,
  removed_by uuid,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint memberships_org_id_key unique (org_id, id),
  constraint memberships_person_key unique (org_id, identity_id),
  constraint memberships_removed_by_fkey foreign key (org_id, removed_by) references memberships (org_id, id)
    on delete set null (removed_by),
  constraint memberships_removed_check check ((state = 'removed') = (removed_at is not null))
);
create index memberships_identity_idx on memberships (identity_id) where state = 'active';
select app.shape_org('memberships', admin_read => 'all');

-- ---------------------------------------------------------------------------------------------------
-- org_settings: the settings of one organization, in one row. 02 section 4, 23 sections 15 and 20,
-- 24 section 3, 16 sections 4 and 13, 25 section 12, 28 sections 4 and 8.2.
-- ---------------------------------------------------------------------------------------------------
create table org_settings (
  org_id uuid primary key references organizations (id) on delete cascade,

  -- What the organization sees of the platform's own material (16 section 13). The platform sets the
  -- ceiling, and an override for one subject: {"shared_knowledge": "read"}. The organization sets its own
  -- level inside it. Empty: it follows the ceiling. A level above the ceiling is cut to the ceiling.
  level_ceiling text not null default 'summaries'
    constraint org_settings_level_ceiling_check check (level_ceiling in ('outcomes', 'summaries', 'read', 'full')),
  level_ceiling_overrides jsonb not null default '{}'
    constraint org_settings_level_ceiling_overrides_check check (jsonb_typeof(level_ceiling_overrides) = 'object'),
  level_own text
    constraint org_settings_level_own_check check (level_own in ('outcomes', 'summaries', 'read', 'full')),
  level_own_overrides jsonb not null default '{}'
    constraint org_settings_level_own_overrides_check check (jsonb_typeof(level_own_overrides) = 'object'),

  -- The rows of the autonomy table that an admin tightened. A row that is not here has its default.
  autonomy jsonb not null default '{}'
    constraint org_settings_autonomy_check check (jsonb_typeof(autonomy) = 'object'),
  -- The breakpoints that are set, each with its amount where it has one: {"spend_over": {...}}.
  breakpoints jsonb not null default '{}'
    constraint org_settings_breakpoints_check check (jsonb_typeof(breakpoints) = 'object'),

  -- Who may approve a release, and give, renew or resume a standing approval (D45).
  approver_rule text not null default 'any_member'
    constraint org_settings_approver_rule_check check (approver_rule in ('any_member', 'admins', 'account_owner')),
  approval_expiry_days integer not null default 7
    constraint org_settings_approval_expiry_days_check check (approval_expiry_days between 1 and 14),
  -- How long a decision waits for a person before the platform takes its own recommended option (D61).
  default_wait_hours integer not null default 24
    constraint org_settings_default_wait_hours_check check (default_wait_hours between 0 and 168),
  -- The member who is also told when a stop notice is not acted on in 4 hours.
  backup_person_id uuid,

  -- Whether the platform signs in from the vault and enters sign-in codes (D25, D62).
  signin_from_vault boolean not null default true,
  -- The times of day at which people are reminded, in the organization's time zone. Empty: the platform's.
  reminder_times time[] not null default '{}',

  lesson_review text not null default 'review'
    constraint org_settings_lesson_review_check check (lesson_review in ('review', 'auto')),
  share_lessons boolean not null default true,

  -- How long files and content are kept, where the organization shortened it. Empty: the platform's period.
  raw_files_kept_days integer
    constraint org_settings_raw_files_kept_days_check check (raw_files_kept_days > 0),
  recordings_kept_days integer
    constraint org_settings_recordings_kept_days_check check (recordings_kept_days > 0),
  run_content_kept_days integer
    constraint org_settings_run_content_kept_days_check check (run_content_kept_days > 0),

  -- The organization's own two pauses, each with who set or lifted it last and when. The platform's
  -- switches are rows of feature_switches.
  agents_paused boolean not null default false,
  agents_paused_at timestamptz,
  agents_paused_by uuid,
  agents_paused_via_login_id uuid,
  outbound_paused boolean not null default false,
  outbound_paused_at timestamptz,
  outbound_paused_by uuid,
  outbound_paused_via_login_id uuid,

  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint org_settings_backup_person_fkey foreign key (org_id, backup_person_id)
    references memberships (org_id, id) on delete set null (backup_person_id),
  constraint org_settings_agents_paused_by_fkey foreign key (org_id, agents_paused_by)
    references memberships (org_id, id) on delete set null (agents_paused_by),
  constraint org_settings_outbound_paused_by_fkey foreign key (org_id, outbound_paused_by)
    references memberships (org_id, id) on delete set null (outbound_paused_by),
  constraint org_settings_agents_paused_check check (not agents_paused or agents_paused_at is not null),
  constraint org_settings_outbound_paused_check check (not outbound_paused or outbound_paused_at is not null)
);
select app.shape_org('org_settings', admin_read => 'all', admin_write => 'named');

-- The ceiling is the platform's to set (level.set, level.override_set). The main app's role shares the
-- row and may not move it. The row it adds for a new organization gets the platform's start value, by
-- app.start_level_ceiling in 0160_mcp_events_platform.sql.
create function app.guard_level_ceiling() returns trigger
language plpgsql as $$
begin
  if current_user = 'superseo_api' then
    raise exception 'Only the platform sets the observability ceiling' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
create trigger guard_level_ceiling before update on org_settings for each row
  when (old.level_ceiling is distinct from new.level_ceiling
    or old.level_ceiling_overrides is distinct from new.level_ceiling_overrides)
  execute function app.guard_level_ceiling();

-- Nor may it take the row away and add it again. Deleting an organization takes the row along as the owner
-- of the table, whoever deletes it.
create function app.keep_org_settings() returns trigger
language plpgsql as $$
begin
  if current_user = 'superseo_api' then
    raise exception 'The settings of an organization go only with the organization'
      using errcode = 'insufficient_privilege';
  end if;
  return old;
end
$$;
create trigger keep_org_settings before delete on org_settings for each row
  execute function app.keep_org_settings();

-- ---------------------------------------------------------------------------------------------------
-- invitations: one invitation of one email address to one organization. 27 sections 2 and 22, 24 section 4.
-- ---------------------------------------------------------------------------------------------------
create table invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  email citext not null,
  role text not null constraint invitations_role_check check (role in ('owner', 'admin', 'member', 'viewer')),
  -- Empty when the platform invited the first owner, with customer.invite.
  invited_by uuid,
  -- Sending the invitation again replaces the hash, so the earlier link stops working.
  token_hash bytea not null unique,
  sent_at timestamptz not null default app.now(),
  state text not null default 'open'
    constraint invitations_state_check check (state in ('open', 'accepted', 'cancelled', 'expired')),
  expires_at timestamptz not null,
  -- The membership that accepting it made.
  accepted_as uuid,
  accepted_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint invitations_org_id_key unique (org_id, id),
  constraint invitations_invited_by_fkey foreign key (org_id, invited_by)
    references memberships (org_id, id) on delete set null (invited_by),
  constraint invitations_accepted_as_fkey foreign key (org_id, accepted_as)
    references memberships (org_id, id) on delete set null (accepted_as),
  constraint invitations_accepted_check check ((state = 'accepted') = (accepted_at is not null))
);
create unique index invitations_one_open_idx on invitations (org_id, email) where state = 'open';
create index invitations_due_idx on invitations (expires_at) where state = 'open';
select app.shape_org('invitations', admin_write => 'named');

-- ---------------------------------------------------------------------------------------------------
-- gui_prefs: one person's own settings in one app. 02 section 4, 20 section 3 (gui), 01 section 11.
-- ---------------------------------------------------------------------------------------------------
create table gui_prefs (
  id uuid primary key default gen_random_uuid(),
  identity_id uuid not null references identities (id) on delete cascade,
  app text not null constraint gui_prefs_app_check check (app in ('app', 'admin')),
  showing_level text not null default 'checkpoints'
    constraint gui_prefs_showing_level_check check (showing_level in ('off', 'result', 'checkpoints', 'steps')),
  -- The admin app has no mode.
  mode text constraint gui_prefs_mode_check check (mode in ('simple', 'power')),
  theme text not null default 'day' constraint gui_prefs_theme_check check (theme in ('day', 'night')),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint gui_prefs_app_key unique (identity_id, app),
  constraint gui_prefs_mode_app_check check ((app = 'app') = (mode is not null))
);
select app.shape_person('gui_prefs');

-- ---------------------------------------------------------------------------------------------------
-- notifications: one notice, however many people and channels it reaches. 21 section 27, 28 section 8.
-- ---------------------------------------------------------------------------------------------------
create table notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- The event that raised it, such as standing.paused.
  event text not null,
  -- The record it is about. record_key tells apart two things of one record: the streams of a product.
  record_kind text not null,
  record_id uuid not null,
  record_key text not null default '',
  -- The product of that record, where it has one.
  product_id uuid,
  urgency text not null constraint notifications_urgency_check check (urgency in ('stop', 'needs_you', 'fyi')),
  -- The membership it goes to first. Empty: whoever may approve by the approver rule.
  belongs_to uuid,
  -- The values that its sentences are filled with, in each reader's own language. Ids, names, dates and
  -- counts. Never a secret.
  params jsonb not null default '{}'
    constraint notifications_params_check check (jsonb_typeof(params) = 'object'),
  -- What one turn of a supervisor asks of one person goes out as one push and one email (05 section 6.4).
  batch_id uuid,
  state text not null default 'sent'
    constraint notifications_state_check
    check (state in ('sent', 'nudged', 'escalated', 'snoozed', 'acted', 'closed')),
  -- When the thing expires, or is decided without the person. It places the one nudge of a needs_you.
  ends_at timestamptz,
  next_nudge_at timestamptz,
  nudge_count integer not null default 0 constraint notifications_nudge_count_check check (nudge_count >= 0),
  told_backup_at timestamptz,
  told_owners_at timestamptz,
  -- "Leave it until": the date, the person, and the agent login where an agent asked for it.
  snoozed_until timestamptz,
  snoozed_by uuid,
  snoozed_via_login_id uuid,
  acted_at timestamptz,
  acted_by uuid,
  acted_via_login_id uuid,
  -- How it ended with nobody acting: the event that ended it, such as approval.expired.
  closed_at timestamptz,
  closed_event text,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint notifications_org_id_key unique (org_id, id),
  constraint notifications_belongs_to_fkey foreign key (org_id, belongs_to)
    references memberships (org_id, id) on delete set null (belongs_to),
  constraint notifications_snoozed_by_fkey foreign key (org_id, snoozed_by)
    references memberships (org_id, id) on delete set null (snoozed_by),
  constraint notifications_acted_by_fkey foreign key (org_id, acted_by)
    references memberships (org_id, id) on delete set null (acted_by),
  constraint notifications_snoozed_check
    check (state <> 'snoozed' or (snoozed_until is not null and urgency <> 'fyi')),
  constraint notifications_acted_check check ((state = 'acted') = (acted_at is not null)),
  constraint notifications_closed_check check ((state = 'closed') = (closed_at is not null)),
  constraint notifications_ended_check check (state not in ('acted', 'closed') or next_nudge_at is null)
);
create unique index notifications_one_open_idx on notifications (org_id, event, record_kind, record_id, record_key)
  where state not in ('acted', 'closed');
create index notifications_record_idx on notifications (org_id, record_kind, record_id);
create index notifications_newest_idx on notifications (org_id, created_at desc);
create index notifications_due_idx on notifications (next_nudge_at) where next_nudge_at is not null;
select app.shape_org('notifications', admin_read => 'all');

-- ---------------------------------------------------------------------------------------------------
-- notification_rules: the platform's rule for one event. 28 section 8.4, 05 section 6.1.
-- Changed with a release: the rows are part of the seed.
-- ---------------------------------------------------------------------------------------------------
create table notification_rules (
  id uuid primary key default gen_random_uuid(),
  event text not null unique,
  urgency text not null constraint notification_rules_urgency_check check (urgency in ('stop', 'needs_you', 'fyi')),
  channels text[] not null
    constraint notification_rules_channels_check
    check (cardinality(channels) > 0 and channels <@ array['in_app', 'push', 'email', 'digest']),
  -- Minutes after the notice, then every so many minutes until someone acts. Empty: no such nudge.
  nudge_after_minutes integer[] not null default '{}',
  nudge_every_minutes integer
    constraint notification_rules_nudge_every_minutes_check check (nudge_every_minutes > 0),
  -- One nudge this many minutes before the thing expires or is decided without the person.
  nudge_before_end_minutes integer
    constraint notification_rules_nudge_before_end_minutes_check check (nudge_before_end_minutes > 0),
  -- Who is told first (05 section 6.2): the owner of the account or the mailbox, the person who was asked,
  -- whoever may approve by the approver rule, or the mailbox's owner together with every owner.
  reaches text not null
    constraint notification_rules_reaches_check
    check (reaches in ('record_owner', 'asked_person', 'approvers', 'record_owner_and_owners')),
  -- When a stop that nobody acted on also goes to the backup person, and to every owner.
  backup_after_minutes integer
    constraint notification_rules_backup_after_minutes_check check (backup_after_minutes > 0),
  owners_after_minutes integer
    constraint notification_rules_owners_after_minutes_check check (owners_after_minutes > 0),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now()
);
select app.shape_platform('notification_rules');

-- ---------------------------------------------------------------------------------------------------
-- notification_deliveries: one send of one notice to one person on one channel. 28 section 8.4.
-- The row is written before the outside service is called. due_at is the key of the month as well as of
-- the step, so a job that runs twice meets its own row and sends once.
-- ---------------------------------------------------------------------------------------------------
create table notification_deliveries (
  id uuid not null default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  notification_id uuid not null,
  membership_id uuid not null,
  channel text not null
    constraint notification_deliveries_channel_check check (channel in ('in_app', 'push', 'email', 'digest')),
  step text not null
    constraint notification_deliveries_step_check check (step in ('first', 'nudge', 'escalation')),
  due_at timestamptz not null,
  -- The four below are filled once, by app.mark_delivery.
  sent_at timestamptz,
  opened_at timestamptz,
  failed_reason text,
  -- The mail or push service's own id of the message, by which it reports a bounce.
  provider_message_id text,
  created_at timestamptz not null default app.now(),
  primary key (id, due_at),
  constraint notification_deliveries_once_key unique (org_id, notification_id, membership_id, channel, due_at),
  constraint notification_deliveries_notification_fkey foreign key (org_id, notification_id)
    references notifications (org_id, id) on delete cascade,
  constraint notification_deliveries_membership_fkey foreign key (org_id, membership_id)
    references memberships (org_id, id) on delete cascade
) partition by range (due_at);
create index notification_deliveries_person_idx on notification_deliveries (org_id, membership_id, due_at desc);
create index notification_deliveries_message_idx on notification_deliveries (provider_message_id)
  where provider_message_id is not null;
select app.shape_log('notification_deliveries', admin_read => 'all');
select app.mark_monthly('notification_deliveries', kept_days => 90);

-- ---------------------------------------------------------------------------------------------------
-- notification_prefs: one person's switch for one event on one channel. 27 section 2, 05 section 6.5.
-- A missing row means the channels of the event's rule.
-- ---------------------------------------------------------------------------------------------------
create table notification_prefs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  membership_id uuid not null,
  event text not null,
  channel text not null
    constraint notification_prefs_channel_check check (channel in ('in_app', 'push', 'email')),
  is_on boolean not null,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint notification_prefs_org_id_key unique (org_id, id),
  constraint notification_prefs_switch_key unique (org_id, membership_id, event, channel),
  constraint notification_prefs_membership_fkey foreign key (org_id, membership_id)
    references memberships (org_id, id) on delete cascade
);
select app.shape_org('notification_prefs');

-- ---------------------------------------------------------------------------------------------------
-- notification_schedules: when notices may reach one person. 27 section 2, 05 section 6.4, 28 section 7.
-- ---------------------------------------------------------------------------------------------------
create table notification_schedules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  membership_id uuid not null,
  -- Quiet hours. Both empty: off. They may pass midnight, and they never hold a stop notice.
  quiet_from time,
  quiet_until time,
  -- Empty: the person's own, and then the organization's.
  time_zone text,
  -- The digest is sent until the person turns it off. An empty time is the platform's starting time.
  digest_on boolean not null default true,
  digest_at time,
  -- Empty: Monday, until the person chooses.
  review_day text
    constraint notification_schedules_review_day_check
    check (review_day in ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint notification_schedules_org_id_key unique (org_id, id),
  constraint notification_schedules_membership_key unique (org_id, membership_id),
  constraint notification_schedules_membership_fkey foreign key (org_id, membership_id)
    references memberships (org_id, id) on delete cascade,
  constraint notification_schedules_quiet_check check ((quiet_from is null) = (quiet_until is null))
);
select app.shape_org('notification_schedules');

-- ---------------------------------------------------------------------------------------------------
-- weekly_reviews: one person's weekly review of one week. 27 section 22, 28 section 7, 21 section 28.
-- ---------------------------------------------------------------------------------------------------
create table weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  membership_id uuid not null,
  week_start date not null
    constraint weekly_reviews_week_start_check check (extract(isodow from week_start) = 1),
  -- Set the first time the week is read in the person's own session. Empty on a week that was closed
  -- without it, by the person's coding agent.
  opened_at timestamptz,
  closed_at timestamptz,
  closed_by uuid,
  closed_via_login_id uuid,
  -- What it showed: what went out by itself, what was decided without the person, what is asked.
  went_out_count integer not null default 0
    constraint weekly_reviews_went_out_count_check check (went_out_count >= 0),
  decided_without_count integer not null default 0
    constraint weekly_reviews_decided_without_count_check check (decided_without_count >= 0),
  asked_count integer not null default 0
    constraint weekly_reviews_asked_count_check check (asked_count >= 0),
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint weekly_reviews_org_id_key unique (org_id, id),
  constraint weekly_reviews_week_key unique (org_id, membership_id, week_start),
  constraint weekly_reviews_membership_fkey foreign key (org_id, membership_id)
    references memberships (org_id, id) on delete cascade,
  constraint weekly_reviews_closed_by_fkey foreign key (org_id, closed_by)
    references memberships (org_id, id) on delete set null (closed_by),
  constraint weekly_reviews_closed_check
    check (closed_at is not null or (closed_by is null and closed_via_login_id is null))
);
select app.shape_org('weekly_reviews');

-- ---------------------------------------------------------------------------------------------------
-- devices: one phone registered for push, or one browser where the person allowed web push.
-- 02 section 4, 18b section 3.6.
-- ---------------------------------------------------------------------------------------------------
create table devices (
  id uuid primary key default gen_random_uuid(),
  identity_id uuid not null references identities (id) on delete cascade,
  kind text not null constraint devices_kind_check check (kind in ('ios', 'android', 'web')),
  name text not null default '',
  -- The phone's push token, or the address of the browser's push subscription with its two keys.
  push_address text not null,
  web_push_keys jsonb,
  -- Off when the device refuses push.
  push_on boolean not null default true,
  last_push_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default app.now(),
  updated_at timestamptz not null default app.now(),
  constraint devices_push_address_key unique (identity_id, push_address),
  constraint devices_web_push_keys_check check ((kind = 'web') = (web_push_keys is not null))
);
create index devices_push_address_idx on devices (push_address);
select app.shape_person('devices');

-- ---------------------------------------------------------------------------------------------------
-- What has to look past a policy. Each function does one thing, and is listed with its callers in
-- services/db/tenancy/0010_tenancy.ts.
-- ---------------------------------------------------------------------------------------------------

-- Sign-in, before there is a caller: which person this Google account or this address belongs to.
create function app.find_identity(wanted_google_sub text, wanted_email citext) returns uuid
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select id from identities
  where google_sub = wanted_google_sub or email = wanted_email
  order by (google_sub = wanted_google_sub) desc nulls last
  limit 1
$$;
select app.expose('app.find_identity(text, citext)', 'superseo_api', 'superseo_admin');

-- org.list, and the choice of an organization at sign-in: where the calling person is a member.
create function app.organizations_of_caller()
returns table (org_id uuid, org_name text, membership_id uuid, role text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select o.id, o.name, m.id, m.role
  from memberships m join organizations o on o.id = m.org_id
  where m.identity_id = app.identity_id() and m.state = 'active'
  order by o.name, o.id
$$;
select app.expose('app.organizations_of_caller()', 'superseo_api');

-- member.invite_accept: the person is not in the organization yet, and holds only the token.
create function app.invitation_by_token(wanted_hash bytea)
returns table (id uuid, org_id uuid, org_name text, email citext, role text, state text, expires_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select i.id, i.org_id, o.name, i.email, i.role, i.state, i.expires_at
  from invitations i join organizations o on o.id = i.org_id
  where i.token_hash = wanted_hash
$$;
select app.expose('app.invitation_by_token(bytea)', 'superseo_api');

-- member.list, and the notifier: the people of the caller's organization, whose own rows are behind the
-- policy of the shape person.
create function app.people_of_org()
returns table (
  membership_id uuid, identity_id uuid, role text, state text, joined_at timestamptz,
  name text, email citext, locale text, time_zone text, identity_state text, last_sign_in_at timestamptz
)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select m.id, i.id, m.role, m.state, m.joined_at,
    i.name, i.email, i.locale, i.time_zone, i.state, i.last_sign_in_at
  from memberships m join identities i on i.id = m.identity_id
  where m.org_id = app.org_id()
  order by m.joined_at, m.id
$$;
select app.expose('app.people_of_org()', 'superseo_api', 'superseo_admin');

-- What became of a delivery. The table is append-only, so the facts that arrive later come through here:
-- a time that is set stays as it was first set.
create function app.mark_delivery(
  delivery_id uuid,
  delivery_due_at timestamptz,
  was_sent_at timestamptz default null,
  was_opened_at timestamptz default null,
  why_failed text default null,
  message_id text default null
) returns boolean
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  with marked as (
    update notification_deliveries d set
      sent_at = coalesce(d.sent_at, was_sent_at),
      opened_at = coalesce(d.opened_at, was_opened_at),
      failed_reason = coalesce(why_failed, d.failed_reason),
      provider_message_id = coalesce(message_id, d.provider_message_id)
    where d.org_id = app.org_id() and d.id = delivery_id and d.due_at = delivery_due_at
    returning 1
  )
  select exists (select from marked)
$$;
select app.expose('app.mark_delivery(uuid, timestamptz, timestamptz, timestamptz, text, text)', 'superseo_api');

-- A bounce reported by the mail service names its own message id and no organization.
create function app.delivery_by_message(message_id text)
returns table (org_id uuid, delivery_id uuid, due_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select d.org_id, d.id, d.due_at from notification_deliveries d where d.provider_message_id = message_id
$$;
select app.expose('app.delivery_by_message(text)', 'superseo_api');

-- A phone or a browser belongs to whoever signed in on it last. Registering it takes it from anyone else,
-- so that no one's notices reach a device they left.
create function app.claim_device(address text) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  delete from devices d where d.push_address = address and d.identity_id is distinct from app.identity_id()
    and app.identity_id() is not null
$$;
select app.expose('app.claim_device(text)', 'superseo_api');

-- A job that goes round the organizations, one transaction for each.
create function app.organization_ids() returns setof uuid
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select id from organizations order by id
$$;
select app.expose('app.organization_ids()', 'superseo_system');
